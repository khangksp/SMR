import { useEffect, useState } from "react";
import { Alert, Input, Modal, Space, Tag, Typography } from "antd";

const { Text } = Typography;

export interface ReviewNoteRequest {
  title: string;
  /** Một câu giải thích bước này làm gì. */
  description?: string;
  label: string;
  placeholder: string;
  /** Bắt buộc nhập (vd lý do trả về). */
  required?: boolean;
  okText: string;
  danger?: boolean;
  /** Bấm là điền — đỡ gõ cho các câu hay dùng. */
  suggestions?: string[];
  /** Thông tin bên kia đã nhắn, hiện phía trên ô nhập (vd lý do bị trả về lần trước). */
  context?: { title: string; text: string } | null;
  onSubmit: (note: string) => Promise<unknown>;
}

/**
 * Hộp nhập lời nhắn cho mọi bước duyệt tài liệu: Thư ký gửi duyệt (nhắn đã sửa gì), Chủ trì trả về
 * (BẮT BUỘC lý do), Chủ trì duyệt (nhận xét tuỳ chọn). Lời nhắn vào mục "Trao đổi khi duyệt" của tài
 * liệu — ai trong cuộc họp cũng xem được, khác ghi chú cá nhân.
 */
export function ReviewNoteModal({ request, onClose }: { request: ReviewNoteRequest | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (request) {
      setNote("");
      setTouched(false);
    }
  }, [request]);

  if (!request) return null;
  const missing = !!request.required && !note.trim();

  const submit = async () => {
    setTouched(true);
    if (missing) return;
    setLoading(true);
    try {
      await request.onSubmit(note.trim());
      onClose();
    } catch {
      // lỗi đã được báo bằng message ở nơi gọi
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open
      title={request.title}
      okText={request.okText}
      okButtonProps={{ danger: request.danger }}
      cancelText="Đóng"
      confirmLoading={loading}
      onOk={submit}
      onCancel={onClose}
      destroyOnHidden
    >
      {request.description && (
        <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
          {request.description}
        </Text>
      )}
      {request.context && (
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={request.context.title} description={request.context.text} />
      )}
      <Text strong>
        {request.label}
        {!request.required && <Text type="secondary"> (tuỳ chọn)</Text>}
      </Text>
      {request.suggestions && request.suggestions.length > 0 && (
        <Space size={6} wrap style={{ display: "flex", margin: "6px 0 8px" }}>
          {request.suggestions.map((s) => (
            <Tag.CheckableTag
              key={s}
              checked={note.trim() === s}
              onChange={() => setNote(s)}
              style={{ border: "1px solid #d9d9d9", fontSize: 12.5 }}
            >
              {s}
            </Tag.CheckableTag>
          ))}
        </Space>
      )}
      <Input.TextArea
        rows={3}
        maxLength={1000}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={request.placeholder}
        status={touched && missing ? "error" : undefined}
        style={{ marginTop: request.suggestions?.length ? 0 : 6 }}
      />
      {touched && missing && (
        <Text type="danger" style={{ fontSize: 13 }}>
          Vui lòng ghi lý do để người kia biết cần sửa gì.
        </Text>
      )}
    </Modal>
  );
}
