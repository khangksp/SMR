import { useState } from "react";
import {
  CommentOutlined,
  DownloadOutlined,
  EyeOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  HistoryOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import { Alert, App, Button, Card, Collapse, Empty, List, Skeleton, Space, Tag, Timeline, Tooltip, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";

import { ApiClientError } from "@/api/client";
import { DOCUMENT_STATUS_COLOR, DOCUMENT_STATUS_LABEL } from "@/constants/documentStatus";
import { useDocuments } from "@/hooks/useDocuments";
import { useMeeting } from "@/hooks/useMeeting";
import { useNow } from "@/hooks/useNow";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { documentService } from "@/services/documentService";
import { personalDocService, PERSONAL_DOCS_KEY } from "@/services/personalDocService";
import { TrangThaiTaiLieu, VaiTro, type DocumentItem, type DocumentReviewLog } from "@/types";
import { documentWindow } from "@/utils/documentDeadline";

import { DocumentAnnotationViewer } from "./DocumentAnnotationViewer";
import { DocumentDeadlinePanel } from "./DocumentDeadlinePanel";
import { DocumentFeedbackModal } from "./DocumentFeedbackModal";
import { PickPersonalDocModal } from "./PickPersonalDocModal";
import { ReviewNoteModal, type ReviewNoteRequest } from "./ReviewNoteModal";
import { ReviseDocumentModal } from "./ReviseDocumentModal";
import { UploadDocumentModal } from "./UploadDocumentModal";

const isPdf = (doc: DocumentItem) => doc.file_path.toLowerCase().endsWith(".pdf");

const { Text } = Typography;

/** Cách đọc từng bước trong "Trao đổi khi duyệt". Mã màu cụ thể — tên như "blue" bị antd đổi thành màu chủ đạo (đỏ BDU). */
const REVIEW_ACTION: Record<DocumentReviewLog["hanh_dong"], { label: string; color: string }> = {
  GUI_DUYET: { label: "gửi Chủ trì duyệt", color: "#1677ff" },
  TRA_VE: { label: "trả về soạn lại", color: "#ff4d4f" },
  DUYET_THAM_VAN: { label: "duyệt, chuyển tham vấn", color: "#52c41a" },
  DUYET_CHOT: { label: "duyệt và chốt", color: "#52c41a" },
  GOP_Y: { label: "gửi góp ý", color: "#faad14" },
  HOAN_THIEN: { label: "nộp bản hoàn thiện", color: "#1677ff" },
  DUYET_CUOI: { label: "duyệt lần cuối, chốt", color: "#52c41a" },
};

const REJECT_SUGGESTIONS = ["Bổ sung số liệu", "Sửa lại hình thức trình bày", "Thiếu căn cứ, tài liệu kèm theo"];

/** "Trao đổi khi duyệt": chuỗi gửi — trả về — gửi lại… kèm lời nhắn, ai trong cuộc họp cũng xem được. */
function ReviewThread({ logs }: { logs: DocumentReviewLog[] }) {
  const [showAll, setShowAll] = useState(false);
  if (!logs.length) return null;
  const visible = showAll ? logs : logs.slice(-3);
  return (
    <div style={{ width: "100%", background: "#fafafa", border: "1px solid #f0f0f0", borderRadius: 8, padding: "10px 12px 0" }}>
      <Space size={6} style={{ marginBottom: 10 }}>
        <CommentOutlined />
        <Text strong style={{ fontSize: 13 }}>
          Trao đổi khi duyệt ({logs.length})
        </Text>
        {logs.length > 3 && (
          <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setShowAll((v) => !v)}>
            {showAll ? "Thu gọn" : "Xem tất cả"}
          </Button>
        )}
      </Space>
      <Timeline
        items={visible.map((log) => ({
          key: log.id,
          color: REVIEW_ACTION[log.hanh_dong]?.color ?? "gray",
          children: (
            <div style={{ fontSize: 13 }}>
              <Text strong>{log.nguoi_thuc_hien ?? "Ai đó"}</Text> {REVIEW_ACTION[log.hanh_dong]?.label ?? log.hanh_dong}
              <Text type="secondary"> · {dayjs(log.created_at).format("HH:mm DD/MM")}{log.version ? ` · v${log.version}` : ""}</Text>
              {log.noi_dung && (
                <div
                  style={{
                    marginTop: 4,
                    padding: "6px 10px",
                    background: "#fff",
                    borderLeft: `3px solid ${log.hanh_dong === "TRA_VE" ? "#ff4d4f" : "#d9d9d9"}`,
                    borderRadius: 4,
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {log.noi_dung}
                </div>
              )}
            </div>
          ),
        }))}
      />
    </div>
  );
}

interface DocumentsTabProps {
  meetingId: number;
}

export function DocumentsTab({ meetingId }: DocumentsTabProps) {
  const { data: documents, isLoading, isError } = useDocuments(meetingId);
  const { data: meeting } = useMeeting(meetingId);
  const { hasRole } = useMyMeetingRoles(meetingId);
  const now = useNow();
  // Quá hạn nộp: không tải tài liệu MỚI. Quá hạn duyệt: khoá mọi bước duyệt (BE cũng chặn).
  const { submitOpen, reviewOpen } = documentWindow(meeting, now);
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();

  const [uploadOpen, setUploadOpen] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [feedbackDoc, setFeedbackDoc] = useState<DocumentItem | null>(null);
  const [reviseDoc, setReviseDoc] = useState<DocumentItem | null>(null);
  const [viewDoc, setViewDoc] = useState<DocumentItem | null>(null);
  // Mọi bước duyệt đi qua một hộp lời nhắn (trả về thì bắt buộc lý do)
  const [noteRequest, setNoteRequest] = useState<ReviewNoteRequest | null>(null);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["documents", meetingId] });
    // final-approve có thể khiến BE tự chuyển Meeting.trang_thai -> DA_LEN_LICH (mục 7 API_DOCS).
    queryClient.invalidateQueries({ queryKey: ["meeting", meetingId] });
  };

  const submitMutation = useMutation({
    mutationFn: ({ documentId, note }: { documentId: number; note?: string }) =>
      documentService.submitForReview(meetingId, documentId, note),
    onSuccess: () => {
      messageApi.success("Đã gửi tài liệu cho Chủ trì duyệt.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  const chairReviewMutation = useMutation({
    mutationFn: ({
      documentId,
      approved,
      skipConsultation,
      note,
    }: {
      documentId: number;
      approved: boolean;
      skipConsultation?: boolean;
      note?: string;
    }) => documentService.chairReview(meetingId, documentId, approved, note || undefined, skipConsultation),
    onSuccess: (_, variables) => {
      messageApi.success(
        !variables.approved
          ? "Đã trả về cho Thư ký kèm lý do."
          : variables.skipConsultation
            ? "Đã duyệt và chốt luôn, bỏ qua tham vấn."
            : "Đã duyệt, chuyển sang giai đoạn tham vấn.",
      );
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  const finalApproveMutation = useMutation({
    mutationFn: ({ documentId, note }: { documentId: number; note?: string }) =>
      documentService.finalApprove(meetingId, documentId, note),
    onSuccess: () => {
      messageApi.success("Đã chốt tài liệu.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  const forceFinalizeMutation = useMutation({
    mutationFn: (documentId: number) => documentService.forceFinalize(meetingId, documentId),
    onSuccess: () => {
      messageApi.success("Đã chốt ngay tài liệu.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  const lastReturn = (doc: DocumentItem) =>
    doc.chair_comment ? { title: "Lý do Chủ trì trả về lần trước", text: doc.chair_comment } : null;

  const openSubmit = (doc: DocumentItem) =>
    setNoteRequest({
      title: `Gửi Chủ trì duyệt: ${doc.tieu_de}`,
      label: doc.chair_comment ? "Đã sửa gì theo yêu cầu" : "Lời nhắn cho Chủ trì",
      placeholder: doc.chair_comment ? "VD: Đã bổ sung bảng số liệu quý 3 ở trang 4" : "VD: Nhờ Chủ trì xem kỹ mục 2",
      okText: "Gửi duyệt",
      context: lastReturn(doc),
      onSubmit: (note) => submitMutation.mutateAsync({ documentId: doc.id, note }),
    });

  const openChairReview = (doc: DocumentItem, approved: boolean, skipConsultation = false) =>
    setNoteRequest(
      !approved
        ? {
            title: `Trả về soạn lại: ${doc.tieu_de}`,
            description: "Thư ký sẽ thấy lý do này ngay trong thẻ tài liệu và trong email.",
            label: "Lý do trả về / cần sửa gì",
            placeholder: "VD: Bổ sung số liệu doanh thu quý 3, sửa lại phần kết luận",
            required: true,
            danger: true,
            okText: "Trả về",
            suggestions: REJECT_SUGGESTIONS,
            onSubmit: (note) => chairReviewMutation.mutateAsync({ documentId: doc.id, approved, skipConsultation, note }),
          }
        : {
            title: skipConsultation ? `Duyệt và chốt ngay: ${doc.tieu_de}` : `Duyệt: ${doc.tieu_de}`,
            description: skipConsultation
              ? "Chốt luôn, bỏ qua giai đoạn tham vấn. Chủ trì có toàn quyền quyết định việc này với cuộc họp của mình."
              : "Tài liệu chuyển sang giai đoạn tham vấn — đơn vị tham vấn sẽ được mời góp ý.",
            label: "Nhận xét",
            placeholder: "VD: Đồng ý, lưu ý cập nhật số liệu trước giờ họp",
            okText: skipConsultation ? "Duyệt & chốt ngay" : "Duyệt",
            onSubmit: (note) => chairReviewMutation.mutateAsync({ documentId: doc.id, approved, skipConsultation, note }),
          },
    );

  const openFinalApprove = (doc: DocumentItem) =>
    setNoteRequest({
      title: `Duyệt lần cuối: ${doc.tieu_de}`,
      description: "Chốt tài liệu. Khi toàn bộ tài liệu đã chốt, hệ thống tự gửi thư mời họp.",
      label: "Nhận xét",
      placeholder: "VD: Đồng ý bản hoàn thiện",
      okText: "Chốt tài liệu",
      onSubmit: (note) => finalApproveMutation.mutateAsync({ documentId: doc.id, note }),
    });

  const confirmForceFinalize = (doc: DocumentItem) => {
    modal.confirm({
      title: "Chốt ngay tài liệu?",
      content: `Chốt "${doc.tieu_de}" NGAY LẬP TỨC, bỏ qua phần còn lại của quy trình tham vấn/hoàn thiện? Chủ trì có toàn quyền với cuộc họp của mình.`,
      okText: "Chốt ngay",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      onOk: () => forceFinalizeMutation.mutateAsync(doc.id),
    });
  };

  const handleDownload = (doc: DocumentItem) => {
    documentService
      .downloadFile(meetingId, doc.id, doc.tieu_de)
      .catch(() => messageApi.error("Tải file thất bại."));
  };

  const saveToStore = useMutation({
    mutationFn: (doc: DocumentItem) => personalDocService.saveFromMeeting(meetingId, doc.id),
    onSuccess: (saved) => {
      messageApi.success(`Đã lưu "${saved.tieu_de}" vào Tài liệu của tôi.`);
      queryClient.invalidateQueries({ queryKey: PERSONAL_DOCS_KEY });
    },
    onError: (err: unknown) =>
      messageApi.error(err instanceof ApiClientError ? err.message : "Không lưu được vào kho."),
  });

  const handleDownloadFeedback = (doc: DocumentItem, feedbackId: number) => {
    documentService
      .downloadFeedbackFile(meetingId, doc.id, feedbackId)
      .catch(() => messageApi.error("Tải file thất bại."));
  };

  const handleDownloadVersion = (doc: DocumentItem, versionId: number, versionNo: number) => {
    documentService
      .downloadVersionFile(meetingId, doc.id, versionId, `${doc.tieu_de} (v${versionNo})`)
      .catch(() => messageApi.error("Tải file thất bại."));
  };

  const isSecretary = hasRole(VaiTro.THU_KY);
  const isChair = hasRole(VaiTro.CHU_TRI);
  const isConsultant = hasRole(VaiTro.DON_VI_THAM_VAN);

  // Chủ trì có toàn quyền với tài liệu của cuộc họp mình — ngoài luồng chuẩn (duyệt sơ bộ → tham
  // vấn → hoàn thiện → duyệt cuối), chủ trì có thể: (1) duyệt sơ bộ mà CHỐT LUÔN, bỏ qua tham vấn;
  // (2) ở BẤT KỲ giai đoạn nào sau đó (đang tham vấn/đã nhận góp ý/chờ duyệt cuối) đều chốt ngay
  // được, không cần chờ đơn vị tham vấn phản hồi hay Thư ký hoàn thiện lại.
  const renderActions = (doc: DocumentItem): React.ReactNode[] => {
    if (!reviewOpen) return [];
    switch (doc.trang_thai) {
      case TrangThaiTaiLieu.DANG_SOAN:
        return [
          isSecretary && (
            <Button
              key="submit"
              type="link"
              onClick={() => openSubmit(doc)}
            >
              Gửi duyệt
            </Button>
          ),
        ];
      case TrangThaiTaiLieu.CHO_CHU_TRI_DUYET:
        return [
          isChair && (
            <Button key="approve" type="link" onClick={() => openChairReview(doc, true)}>
              Duyệt
            </Button>
          ),
          isChair && (
            <Button
              key="approve-skip"
              type="link"
              onClick={() => openChairReview(doc, true, true)}
            >
              Duyệt & chốt ngay
            </Button>
          ),
          isChair && (
            <Button key="reject" type="link" danger onClick={() => openChairReview(doc, false)}>
              Trả về
            </Button>
          ),
        ];
      case TrangThaiTaiLieu.DANG_THAM_VAN:
        return [
          isConsultant && (
            <Button key="feedback" type="link" onClick={() => setFeedbackDoc(doc)}>
              Gửi góp ý
            </Button>
          ),
          isChair && (
            <Button key="force" type="link" danger onClick={() => confirmForceFinalize(doc)}>
              Chốt ngay
            </Button>
          ),
        ];
      case TrangThaiTaiLieu.DA_NHAN_GOP_Y:
        return [
          isSecretary && (
            <Button key="revise" type="link" onClick={() => setReviseDoc(doc)}>
              Hoàn thiện
            </Button>
          ),
          isChair && (
            <Button key="force" type="link" danger onClick={() => confirmForceFinalize(doc)}>
              Chốt ngay
            </Button>
          ),
        ];
      case TrangThaiTaiLieu.CHO_DUYET_CUOI:
        return [
          isChair && (
            <Button key="final" type="link" onClick={() => openFinalApprove(doc)}>
              Duyệt lần cuối
            </Button>
          ),
        ];
      default:
        return [];
    }
  };

  return (
    <Card
      title="Tài liệu"
      extra={
        isSecretary && (
          <Tooltip title={submitOpen ? undefined : "Đã hết hạn nộp tài liệu — Chủ trì có thể gia hạn."}>
            <span style={{ display: "inline-flex", flexWrap: "wrap", justifyContent: "flex-end" }}>
              <Button
                type="link"
                icon={<PlusOutlined />}
                disabled={!submitOpen}
                onClick={() => setUploadOpen(true)}
                style={{ paddingInline: 6 }}
              >
                Tải lên
              </Button>
              <Button
                type="link"
                icon={<FolderOpenOutlined />}
                disabled={!submitOpen}
                onClick={() => setPickOpen(true)}
                style={{ paddingInline: 6 }}
              >
                Từ kho của tôi
              </Button>
            </span>
          </Tooltip>
        )
      }
    >
      {meeting && <DocumentDeadlinePanel meeting={meeting} isChair={isChair} />}

      {isError && <Text type="danger">Không tải được danh sách tài liệu.</Text>}

      {isLoading ? (
        <Skeleton active />
      ) : !documents || documents.length === 0 ? (
        <Empty description="Chưa có tài liệu nào." />
      ) : (
        <List
          dataSource={documents}
          renderItem={(doc) => (
            <List.Item
              actions={[
                isPdf(doc) && (
                  <Button key="view" type="link" icon={<EyeOutlined />} onClick={() => setViewDoc(doc)}>
                    Xem & ghi chú
                  </Button>
                ),
                <Button key="download" type="link" icon={<DownloadOutlined />} onClick={() => handleDownload(doc)}>
                  Tải file
                </Button>,
                <Tooltip key="save" title="Lưu một bản vào Tài liệu của tôi để đọc lại sau">
                  <Button
                    type="link"
                    icon={<FolderAddOutlined />}
                    loading={saveToStore.isPending && saveToStore.variables?.id === doc.id}
                    onClick={() => saveToStore.mutate(doc)}
                  >
                    Lưu vào kho
                  </Button>
                </Tooltip>,
                ...renderActions(doc),
              ].filter(Boolean)}
            >
              <List.Item.Meta
                title={doc.tieu_de}
                description={
                  <Space orientation="vertical" size={4} style={{ width: "100%" }}>
                    <Space>
                      <Tag color={DOCUMENT_STATUS_COLOR[doc.trang_thai]}>
                        {DOCUMENT_STATUS_LABEL[doc.trang_thai]}
                      </Tag>
                      <Text type="secondary">v{doc.version}</Text>
                    </Space>
                    {doc.trang_thai === TrangThaiTaiLieu.DANG_SOAN && doc.chair_comment && (
                      <Alert
                        type="warning"
                        showIcon
                        message="Chủ trì đã trả về — lý do:"
                        description={doc.chair_comment}
                      />
                    )}
                    <ReviewThread logs={doc.lich_su_duyet ?? []} />
                    {doc.previous_versions.length > 0 && (
                      <Collapse
                        size="small"
                        style={{ width: "100%" }}
                        items={[
                          {
                            key: "versions",
                            label: (
                              <Space>
                                <HistoryOutlined />
                                <Text>Lịch sử phiên bản ({doc.previous_versions.length})</Text>
                              </Space>
                            ),
                            children: (
                              <List
                                size="small"
                                dataSource={[...doc.previous_versions].reverse()}
                                renderItem={(v) => (
                                  <List.Item
                                    actions={[
                                      <Button
                                        key="dl"
                                        type="link"
                                        size="small"
                                        icon={<DownloadOutlined />}
                                        onClick={() => handleDownloadVersion(doc, v.id, v.version)}
                                      >
                                        Tải
                                      </Button>,
                                    ]}
                                  >
                                    <List.Item.Meta
                                      title={`v${v.version} — ${v.tieu_de}`}
                                      description={dayjs(v.created_at).format("DD/MM/YYYY HH:mm")}
                                    />
                                  </List.Item>
                                )}
                              />
                            ),
                          },
                        ]}
                      />
                    )}
                    {doc.feedbacks.length > 0 && (
                      <Space orientation="vertical" size={2} style={{ width: "100%" }}>
                        {doc.feedbacks.map((fb) => (
                          <Alert
                            key={fb.id}
                            type="info"
                            message={`Góp ý từ ${fb.don_vi_tham_van?.ho_va_ten ?? `đơn vị tham vấn #${fb.don_vi_tham_van_id ?? "?"}`}`}
                            description={
                              <Space orientation="vertical" size={4}>
                                <Text>{fb.noi_dung}</Text>
                                {fb.file_path && (
                                  <Button
                                    type="link"
                                    size="small"
                                    icon={<DownloadOutlined />}
                                    style={{ padding: 0 }}
                                    onClick={() => handleDownloadFeedback(doc, fb.id)}
                                  >
                                    Tải file đính kèm
                                  </Button>
                                )}
                              </Space>
                            }
                          />
                        ))}
                      </Space>
                    )}
                  </Space>
                }
              />
            </List.Item>
          )}
        />
      )}

      <UploadDocumentModal
        open={uploadOpen}
        meetingId={meetingId}
        onClose={() => setUploadOpen(false)}
      />
      <PickPersonalDocModal open={pickOpen} meetingId={meetingId} onClose={() => setPickOpen(false)} />
      <DocumentFeedbackModal
        open={!!feedbackDoc}
        meetingId={meetingId}
        document={feedbackDoc}
        onClose={() => setFeedbackDoc(null)}
      />
      <ReviseDocumentModal
        open={!!reviseDoc}
        meetingId={meetingId}
        document={reviseDoc}
        onClose={() => setReviseDoc(null)}
      />
      <ReviewNoteModal request={noteRequest} onClose={() => setNoteRequest(null)} />
      <DocumentAnnotationViewer
        open={!!viewDoc}
        meetingId={meetingId}
        document={viewDoc}
        onClose={() => setViewDoc(null)}
      />
    </Card>
  );
}
