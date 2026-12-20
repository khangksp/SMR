import { useMemo, useState } from "react";
import { App, Checkbox, Empty, Input, List, Modal, Progress, Skeleton, Typography } from "antd";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { ROUTES } from "@/constants/routes";
import { FileTypeIcon } from "@/features/personalDocs/PersonalDocParts";
import { formatBytes, personalDocService, PERSONAL_DOCS_KEY } from "@/services/personalDocService";

const { Text } = Typography;

interface Props {
  open: boolean;
  meetingId: number;
  onClose: () => void;
}

/** Thư ký chọn tài liệu trong kho cá nhân để đưa vào cuộc họp (máy chủ chép file sang, vào vòng duyệt như tải lên). */
export function PickPersonalDocModal({ open, meetingId, onClose }: Props) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<number[]>([]);
  const [q, setQ] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: PERSONAL_DOCS_KEY,
    queryFn: () => personalDocService.list(),
    enabled: open,
  });

  const items = useMemo(() => {
    const all = data?.items ?? [];
    const k = q.trim().toLowerCase();
    return k ? all.filter((d) => `${d.tieu_de} ${d.ten_file}`.toLowerCase().includes(k)) : all;
  }, [data, q]);

  const close = () => {
    if (progress) return;
    setSelected([]);
    setQ("");
    onClose();
  };

  const submit = async () => {
    if (!selected.length) {
      message.error("Chọn ít nhất 1 tài liệu.");
      return;
    }
    // giữ thứ tự như trong kho
    const ids = (data?.items ?? []).filter((d) => selected.includes(d.id)).map((d) => d.id);
    setProgress({ done: 0, total: ids.length });
    let ok = 0;
    for (let i = 0; i < ids.length; i++) {
      try {
        await personalDocService.attachToMeeting(meetingId, ids[i]);
        ok++;
      } catch (err) {
        message.error(err instanceof ApiClientError ? err.message : "Không đưa được tài liệu vào cuộc họp.");
        break; // hết hạn nộp / mất quyền... thì các file sau cũng lỗi y vậy
      }
      setProgress({ done: i + 1, total: ids.length });
    }
    setProgress(null);
    qc.invalidateQueries({ queryKey: ["documents", meetingId] });
    if (ok) {
      message.success(ok === 1 ? "Đã đưa tài liệu vào cuộc họp." : `Đã đưa ${ok} tài liệu vào cuộc họp.`);
      setSelected([]);
      setQ("");
      onClose();
    }
  };

  return (
    <Modal
      title="Chọn từ Tài liệu của tôi"
      open={open}
      onCancel={close}
      onOk={submit}
      okText={selected.length > 1 ? `Đưa ${selected.length} tài liệu vào cuộc họp` : "Đưa vào cuộc họp"}
      okButtonProps={{ disabled: !selected.length }}
      confirmLoading={!!progress}
      cancelText="Huỷ"
      destroyOnHidden
    >
      <Text type="secondary" style={{ display: "block", marginBottom: 10 }}>
        Tài liệu được chép sang cuộc họp và vào vòng duyệt như tải lên. Sửa, xoá trong kho sau đó không ảnh hưởng bản
        trong cuộc họp.
      </Text>
      {isLoading ? (
        <Skeleton active />
      ) : !data?.items.length ? (
        <Empty
          description={
            <>
              Kho của bạn chưa có tài liệu. Thêm ở <Link to={ROUTES.MY_DOCUMENTS}>Tài liệu của tôi</Link>.
            </>
          }
        />
      ) : (
        <>
          {data.items.length > 6 && (
            <Input.Search
              allowClear
              placeholder="Tìm theo tên"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              style={{ marginBottom: 8 }}
            />
          )}
          <Checkbox.Group
            value={selected}
            onChange={(v) => setSelected(v as number[])}
            style={{ display: "block", maxHeight: 360, overflowY: "auto" }}
          >
            <List
              size="small"
              dataSource={items}
              locale={{ emptyText: "Không có tài liệu nào khớp." }}
              renderItem={(d) => (
                <List.Item style={{ paddingInline: 4 }}>
                  <Checkbox value={d.id} style={{ width: "100%" }}>
                    <span style={{ display: "inline-flex", gap: 8, alignItems: "flex-start", minWidth: 0 }}>
                      <FileTypeIcon ext={d.dinh_dang} size={16} />
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: "block", fontWeight: 500 }}>{d.tieu_de}</span>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {d.ten_file} · {formatBytes(d.kich_thuoc)}
                        </Text>
                      </span>
                    </span>
                  </Checkbox>
                </List.Item>
              )}
            />
          </Checkbox.Group>
        </>
      )}
      {progress && progress.total > 1 && (
        <Progress
          percent={Math.round((progress.done / progress.total) * 100)}
          format={() => `${progress.done}/${progress.total}`}
          style={{ marginTop: 8 }}
        />
      )}
    </Modal>
  );
}
