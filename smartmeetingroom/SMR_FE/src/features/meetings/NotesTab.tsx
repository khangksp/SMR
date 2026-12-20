import { useState } from "react";
import { DeleteOutlined, EditOutlined, FileSearchOutlined, PlusOutlined, SaveOutlined } from "@ant-design/icons";
import { App, Button, Card, Empty, Input, List, Select, Skeleton, Space, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { useDocuments } from "@/hooks/useDocuments";
import { useMyNotes } from "@/hooks/useMyNotes";
import { personalNoteService } from "@/services/personalNoteService";
import type { PersonalNote } from "@/types";

import { DocumentAnnotationViewer } from "./DocumentAnnotationViewer";

const { Text } = Typography;
const { TextArea } = Input;

interface NotesTabProps {
  meetingId: number;
}

export function NotesTab({ meetingId }: NotesTabProps) {
  const { data: documents } = useDocuments(meetingId);
  // 0 = "ghi chú chung" (không gắn tài liệu) — antd Select coi value=undefined là "chưa chọn gì"
  // nên không dùng undefined làm giá trị lựa chọn mặc định được.
  const [documentSelection, setDocumentSelection] = useState<number>(0);
  const documentId = documentSelection || undefined;
  const { data: notes, isLoading } = useMyNotes(meetingId, documentId);
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [newContent, setNewContent] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingContent, setEditingContent] = useState("");
  const [viewingNoteId, setViewingNoteId] = useState<number | null>(null);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["notes", meetingId, documentId ?? null] });

  const createMutation = useMutation({
    mutationFn: (content: string) => personalNoteService.create(meetingId, content, documentId),
    onSuccess: () => {
      messageApi.success("Đã lưu ghi chú.");
      setNewContent("");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Lưu thất bại.");
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, content }: { id: number; content: string }) =>
      personalNoteService.update(meetingId, id, content),
    onSuccess: () => {
      messageApi.success("Đã cập nhật.");
      setEditingId(null);
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Cập nhật thất bại.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => personalNoteService.remove(meetingId, id),
    onSuccess: () => {
      messageApi.success("Đã xoá.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Xoá thất bại.");
    },
  });

  const handleDelete = (note: PersonalNote) => {
    modal.confirm({
      title: "Xoá ghi chú?",
      content: "Bạn có chắc chắn muốn xoá ghi chú này?",
      okText: "Xoá",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      onOk: () => deleteMutation.mutateAsync(note.id),
    });
  };

  const viewingNote = viewingNoteId != null ? notes?.find((n) => n.id === viewingNoteId) : undefined;
  const viewingDocument =
    viewingNote?.document_id != null
      ? ((documents ?? []).find((d) => d.id === viewingNote.document_id) ?? null)
      : null;

  return (
    <Card title="Ghi chú cá nhân">
      <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
        Chỉ mình bạn xem được các ghi chú này.
      </Text>

      <Select<number>
        value={documentSelection}
        onChange={setDocumentSelection}
        style={{ width: "100%", marginBottom: 12 }}
        options={[
          { value: 0, label: "Ghi chú chung (không gắn tài liệu)" },
          ...(documents ?? []).map((d) => ({ value: d.id, label: `Tài liệu: ${d.tieu_de}` })),
        ]}
      />

      <TextArea
        rows={2}
        value={newContent}
        onChange={(e) => setNewContent(e.target.value)}
        placeholder="Viết ghi chú..."
        style={{ marginBottom: 12 }}
      />
      <Button
        type="primary"
        icon={<PlusOutlined />}
        disabled={!newContent.trim()}
        loading={createMutation.isPending}
        onClick={() => createMutation.mutate(newContent.trim())}
        style={{ marginBottom: 16 }}
      >
        Thêm ghi chú
      </Button>

      {isLoading ? (
        <Skeleton active />
      ) : !notes || notes.length === 0 ? (
        <Empty description="Chưa có ghi chú nào." />
      ) : (
        <List
          dataSource={notes}
          renderItem={(note) =>
            editingId === note.id ? (
              <List.Item
                actions={[
                  <Button
                    key="save"
                    type="text"
                    size="large"
                    icon={<SaveOutlined />}
                    loading={updateMutation.isPending}
                    onClick={() => updateMutation.mutate({ id: note.id, content: editingContent })}
                  />,
                ]}
              >
                <TextArea
                  rows={2}
                  value={editingContent}
                  onChange={(e) => setEditingContent(e.target.value)}
                />
              </List.Item>
            ) : (
              <List.Item
                actions={[
                  note.document_id != null && note.page_number != null && (
                    <Button
                      key="view"
                      type="link"
                      icon={<FileSearchOutlined />}
                      onClick={() => setViewingNoteId(note.id)}
                    >
                      Xem trên tài liệu
                    </Button>
                  ),
                  <Button
                    key="edit"
                    type="text"
                    size="large"
                    icon={<EditOutlined />}
                    onClick={() => {
                      setEditingId(note.id);
                      setEditingContent(note.noi_dung);
                    }}
                  />,
                  <Button
                    key="delete"
                    type="text"
                    size="large"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => handleDelete(note)}
                  />,
                ].filter(Boolean)}
              >
                <Space orientation="vertical" size={0} style={{ width: "100%" }}>
                  {note.page_number != null && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Đã ghim — trang {note.page_number}
                    </Text>
                  )}
                  <span>{note.noi_dung}</span>
                </Space>
              </List.Item>
            )
          }
        />
      )}

      <DocumentAnnotationViewer
        open={viewingNote != null}
        meetingId={meetingId}
        document={viewingDocument}
        focusNoteId={viewingNoteId ?? undefined}
        onClose={() => setViewingNoteId(null)}
      />
    </Card>
  );
}
