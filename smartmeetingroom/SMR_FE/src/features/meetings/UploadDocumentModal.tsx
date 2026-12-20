import { useState } from "react";
import { DeleteOutlined, InboxOutlined } from "@ant-design/icons";
import { App, Button, Input, List, Modal, Progress, Typography, Upload, type UploadFile } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { documentService } from "@/services/documentService";

const { Text } = Typography;

interface UploadDocumentModalProps {
  open: boolean;
  meetingId: number;
  onClose: () => void;
}

/** 1 file được chọn = 1 tài liệu sẽ tạo, tiêu đề mặc định lấy từ tên file (bỏ đuôi), sửa được. */
interface PendingDocument {
  uid: string;
  file: File;
  tieuDe: string;
}

const stripExtension = (name: string) => name.replace(/\.[^.]+$/, "");

export function UploadDocumentModal({ open, meetingId, onClose }: UploadDocumentModalProps) {
  const [items, setItems] = useState<PendingDocument[]>([]);
  const [doneCount, setDoneCount] = useState(0);
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();

  // BE nhận 1 file / request — gửi tuần tự từng file (giữ đúng thứ tự người dùng chọn, tránh dội
  // nhiều request multipart lớn cùng lúc). Nếu 1 file lỗi thì dừng, giữ lại các file chưa gửi để
  // người dùng sửa/thử lại — các file đã lên vẫn là tài liệu hợp lệ trong cuộc họp.
  const mutation = useMutation({
    mutationFn: async (pending: PendingDocument[]) => {
      setDoneCount(0);
      for (let i = 0; i < pending.length; i++) {
        try {
          await documentService.upload(meetingId, pending[i].tieuDe.trim(), pending[i].file);
        } catch (err) {
          throw { err, failedAt: i };
        }
        setDoneCount(i + 1);
      }
    },
    onSuccess: (_data, pending) => {
      messageApi.success(
        pending.length === 1 ? "Tải tài liệu lên thành công." : `Đã tải lên ${pending.length} tài liệu.`,
      );
      queryClient.invalidateQueries({ queryKey: ["documents", meetingId] });
      setItems([]);
      onClose();
    },
    onError: (raw: unknown, pending) => {
      const { err, failedAt } = raw as { err: unknown; failedAt: number };
      const reason = err instanceof ApiClientError ? err.message : "Tải lên thất bại.";
      if (failedAt > 0) {
        queryClient.invalidateQueries({ queryKey: ["documents", meetingId] });
      }
      messageApi.error(
        pending.length === 1
          ? reason
          : `Lỗi ở file "${pending[failedAt].file.name}" (${reason}). Đã tải lên ${failedAt}/${pending.length} file.`,
      );
      // giữ lại file lỗi + các file chưa gửi
      setItems(pending.slice(failedAt));
    },
  });

  const handleFilesChange = (fileList: UploadFile[]) => {
    setItems((prev) => {
      const known = new Set(prev.map((p) => p.uid));
      const added = fileList
        .filter((f) => f.originFileObj && !known.has(f.uid))
        .map<PendingDocument>((f) => ({
          uid: f.uid,
          file: f.originFileObj as File,
          tieuDe: stripExtension(f.name),
        }));
      return [...prev, ...added];
    });
  };

  const handleSubmit = () => {
    if (items.length === 0) {
      messageApi.error("Vui lòng chọn ít nhất 1 file.");
      return;
    }
    const missingTitle = items.find((it) => !it.tieuDe.trim());
    if (missingTitle) {
      messageApi.error(`Vui lòng nhập tiêu đề cho file "${missingTitle.file.name}".`);
      return;
    }
    mutation.mutate(items);
  };

  const handleClose = () => {
    if (mutation.isPending) return;
    setItems([]);
    onClose();
  };

  return (
    <Modal
      title="Tải tài liệu lên"
      open={open}
      onCancel={handleClose}
      onOk={handleSubmit}
      confirmLoading={mutation.isPending}
      okText={items.length > 1 ? `Tải lên ${items.length} tài liệu` : "Tải lên"}
      cancelText="Huỷ"
      destroyOnHidden
    >
      <Upload.Dragger
        multiple
        fileList={[]}
        beforeUpload={() => false}
        onChange={({ fileList }) => handleFilesChange(fileList)}
        disabled={mutation.isPending}
        style={{ marginBottom: 12 }}
      >
        <p className="ant-upload-drag-icon">
          <InboxOutlined />
        </p>
        <p>Kéo thả hoặc bấm để chọn file — chọn được nhiều file cùng lúc</p>
        <p className="ant-upload-hint">Mỗi file sẽ thành 1 tài liệu riêng, tiêu đề lấy theo tên file (sửa được).</p>
      </Upload.Dragger>

      {items.length > 0 && (
        <List
          size="small"
          dataSource={items}
          renderItem={(it, index) => (
            <List.Item
              actions={[
                <Button
                  key="remove"
                  type="text"
                  danger
                  size="small"
                  icon={<DeleteOutlined />}
                  disabled={mutation.isPending}
                  onClick={() => setItems((prev) => prev.filter((p) => p.uid !== it.uid))}
                />,
              ]}
            >
              <div style={{ flex: "1 1 auto", minWidth: 0 }}>
                <Input
                  value={it.tieuDe}
                  placeholder="Tiêu đề tài liệu"
                  disabled={mutation.isPending}
                  status={it.tieuDe.trim() ? undefined : "error"}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((p) => (p.uid === it.uid ? { ...p, tieuDe: e.target.value } : p)),
                    )
                  }
                />
                <Text type="secondary" ellipsis style={{ display: "block", fontSize: 12, marginTop: 2 }}>
                  {index + 1}. {it.file.name} · {(it.file.size / 1024 / 1024).toFixed(2)} MB
                </Text>
              </div>
            </List.Item>
          )}
        />
      )}

      {mutation.isPending && items.length > 1 && (
        <Progress
          percent={Math.round((doneCount / items.length) * 100)}
          format={() => `${doneCount}/${items.length}`}
          style={{ marginTop: 8 }}
        />
      )}
    </Modal>
  );
}
