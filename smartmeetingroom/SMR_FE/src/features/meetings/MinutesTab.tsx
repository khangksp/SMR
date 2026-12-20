import { useMemo, useState } from "react";
import {
  CheckOutlined,
  CommentOutlined,
  DownloadOutlined,
  EditOutlined,
  FilePdfOutlined,
  FileWordOutlined,
  FullscreenOutlined,
  PaperClipOutlined,
  RollbackOutlined,
  SendOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Alert, App, Button, Card, Collapse, Dropdown, Empty, Modal, Skeleton, Space, Steps, Tag, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { MINUTES_STATUS_COLOR, MINUTES_STATUS_LABEL } from "@/constants/enumLabels";
import { ROUTES } from "@/constants/routes";
import { useMeetingMinutes } from "@/hooks/useMeetingMinutes";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { meetingMinutesService } from "@/services/meetingMinutesService";
import { TrangThaiBienBan, VaiTro, type AssignmentProblem, type MinutesBlock } from "@/types";
import { suggestTaskName } from "@/utils/taskText";
import { MinutesDocView } from "./MinutesDocView";

const { Text, Paragraph } = Typography;

interface MinutesTabProps {
  meetingId: number;
}

const STEP: Record<string, number> = { DU_THAO: 0, CHO_DUYET: 1, DA_DUYET: 2 };

function names(b: MinutesBlock, role: string) {
  return [...new Set(b.assignees.filter((a) => a.vai_tro === role).map((a) => a.ho_va_ten))].join(", ");
}

/** Tab Biên bản: tình trạng duyệt, tóm tắt cho Chủ trì (kết luận, việc giao, ý kiến) và toàn văn biên bản.
 * Sửa biên bản, ghi chú, duyệt chi tiết làm ở trang Soạn biên bản. */
export function MinutesTab({ meetingId }: MinutesTabProps) {
  const { data, isLoading } = useMeetingMinutes(meetingId);
  const { hasRole } = useMyMeetingRoles(meetingId);
  const isSecretary = hasRole(VaiTro.THU_KY);
  const isChair = hasRole(VaiTro.CHU_TRI);
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const focusBlock = params.get("blk");
  const [exporting, setExporting] = useState<string | null>(null);
  const [reading, setReading] = useState(false); // đọc toàn văn trong cửa sổ lớn

  useSocketEvent<{ meeting_id: number }>("minutes_comments_updated", (e) => {
    if (e?.meeting_id === meetingId) queryClient.invalidateQueries({ queryKey: ["minutes", meetingId] });
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["minutes", meetingId] });
    queryClient.invalidateQueries({ queryKey: ["meeting", meetingId] });
    queryClient.invalidateQueries({ queryKey: ["meeting-tasks", meetingId] });
  };
  const errMsg = (err: unknown, fb: string) => (err instanceof ApiClientError ? err.message : fb);

  const createMutation = useMutation({
    mutationFn: () => meetingMinutesService.create(meetingId),
    onSuccess: () => invalidate(),
    onError: (err) => messageApi.error(errMsg(err, "Tạo thất bại.")),
  });
  const reviewMutation = useMutation({
    mutationFn: (act: "submit" | "approve" | "return") =>
      act === "submit" ? meetingMinutesService.submit(meetingId) : meetingMinutesService.chairReview(meetingId, act === "approve"),
    onSuccess: (_, act) => {
      messageApi.success(
        act === "submit"
          ? "Đã gửi biên bản cho Chủ trì duyệt."
          : act === "approve"
            ? "Đã duyệt biên bản. Các việc đã gửi tới người được giao."
            : "Đã trả lại biên bản cho Thư ký.",
      );
      invalidate();
    },
    onError: (err) => messageApi.error(errMsg(err, "Thao tác thất bại.")),
  });

  const minutes = data?.minutes;
  const doc = data?.document ?? null;
  const blocks = useMemo(() => doc?.blocks ?? [], [doc]);

  const summary = useMemo(() => {
    const content = blocks.filter((b) => !b.trong_ket_luan && b.loai === "noi_dung" && !/^(I|II)\./.test(b.section ?? ""));
    const opinions = blocks.filter((b) => b.y_kien_id != null);
    const tasks = blocks.filter((b) => b.loai === "noi_dung" && b.assignees.length > 0);
    const conclusion = blocks.filter((b) => b.trong_ket_luan && b.loai === "noi_dung" && !b.assignees.length);
    return { content, opinions, tasks, conclusion };
  }, [blocks]);

  if (isLoading) {
    return (
      <Card title="Biên bản cuộc họp">
        <Skeleton active />
      </Card>
    );
  }

  const editorLink = ROUTES.MINUTES_EDITOR(meetingId);
  const legacy = minutes && !minutes.has_blocks && (minutes.noi_dung_chinh || minutes.y_kien_thao_luan || minutes.ket_luan_chu_tri || minutes.file_path);

  if (!minutes || (!minutes.has_blocks && !legacy)) {
    return (
      <Card title="Biên bản cuộc họp">
        <Empty
          description={
            isSecretary
              ? "Chưa có biên bản. Soạn biên bản trên trang Soạn biên bản (AI soạn sẵn từ các lượt nói, bạn sửa lại và giao việc)."
              : "Thư ký chưa soạn biên bản. Khi Chủ trì duyệt, toàn văn biên bản sẽ hiện ở đây."
          }
        >
          {isSecretary && (
            <Space wrap style={{ justifyContent: "center" }}>
              <Link to={editorLink}>
                <Button type="primary" icon={<EditOutlined />}>
                  Soạn biên bản
                </Button>
              </Link>
              {!minutes && (
                <Button loading={createMutation.isPending} onClick={() => createMutation.mutate()}>
                  Tạo bản nháp trống
                </Button>
              )}
            </Space>
          )}
        </Empty>
      </Card>
    );
  }

  const status = minutes.trang_thai;
  const isDraft = status === TrangThaiBienBan.DU_THAO;
  const isPending = status === TrangThaiBienBan.CHO_DUYET;
  const isApproved = status === TrangThaiBienBan.DA_DUYET;
  const manager = isSecretary || isChair;
  const problems: AssignmentProblem[] = doc?.loi_giao_viec ?? [];
  const openNotes = doc?.ghi_chu_chua_xu_ly ?? 0;

  const showProblems = (title: string) =>
    modal.warning({
      title,
      width: 560,
      content: (
        <div className="me-problems">
          <p>Mỗi việc cần đúng 1 người chịu trách nhiệm (A) và ít nhất 1 người thực hiện (R):</p>
          <ul>
            {problems.map((p) => (
              <li key={p.block_id}>
                {p.doan}
                <div className="me-problems__why">{p.loi}</div>
              </li>
            ))}
          </ul>
        </div>
      ),
      okText: "Mở trang Soạn biên bản",
      onOk: () => navigate(editorLink),
    });
  const submit = () => {
    if (problems.length) return showProblems("Chưa gửi duyệt được");
    modal.confirm({
      title: "Gửi biên bản cho Chủ trì duyệt?",
      content: "Chủ trì nhận thông báo và email. Sau khi gửi, biên bản chỉ xem được cho tới khi Chủ trì duyệt hoặc trả lại.",
      okText: "Gửi duyệt",
      cancelText: "Đóng",
      onOk: () => reviewMutation.mutateAsync("submit"),
    });
  };
  const review = (approve: boolean) => {
    if (approve && problems.length) return showProblems("Chưa duyệt được: việc giao chưa đủ người");
    modal.confirm({
      title: approve ? "Duyệt và công bố biên bản?" : "Trả lại biên bản cho Thư ký?",
      content: approve
        ? "Biên bản được công bố cho mọi người dự họp, cuộc họp chuyển sang đã kết thúc và các việc giao được gửi tới người thực hiện."
        : openNotes
          ? `Thư ký nhận thông báo kèm ${openNotes} ghi chú của bạn.`
          : "Bạn chưa ghi chú đoạn nào. Nên mở biên bản và ghi chú vào đúng đoạn cần sửa để Thư ký biết sửa gì.",
      okText: approve ? "Duyệt" : "Trả lại",
      okButtonProps: approve ? undefined : { danger: true },
      cancelText: "Đóng",
      onOk: () => reviewMutation.mutateAsync(approve ? "approve" : "return"),
    });
  };
  const exportAs = async (format: "docx" | "pdf") => {
    setExporting(format);
    try {
      await meetingMinutesService.exportEditor(meetingId, format);
    } catch (err) {
      messageApi.error(errMsg(err, "Không xuất được biên bản."));
    } finally {
      setExporting(null);
    }
  };

  const actions = (
    <Space wrap size={6}>
      {manager && minutes.has_blocks && (
        <Link to={editorLink}>
          <Button
            size="small"
            type={(isSecretary && isDraft) || (isChair && isPending) ? "primary" : "default"}
            icon={isChair && isPending ? <CommentOutlined /> : <EditOutlined />}
          >
            {isChair && isPending ? "Mở biên bản để duyệt, ghi chú" : isSecretary && isDraft ? "Mở trang Soạn biên bản" : "Xem trên trang soạn"}
          </Button>
        </Link>
      )}
      {isSecretary && isDraft && minutes.has_blocks && (
        <Button size="small" icon={<SendOutlined />} loading={reviewMutation.isPending} onClick={submit}>
          Gửi duyệt
        </Button>
      )}
      {isChair && isPending && (
        <>
          <Button size="small" danger icon={<RollbackOutlined />} onClick={() => review(false)}>
            Trả lại
          </Button>
          <Button size="small" type="primary" ghost icon={<CheckOutlined />} onClick={() => review(true)}>
            Duyệt
          </Button>
        </>
      )}
      {doc?.blocks && (manager || isApproved) && (
        <Dropdown
          trigger={["click"]}
          menu={{
            items: [
              { key: "docx", icon: <FileWordOutlined style={{ color: "#2b579a" }} />, label: "Tải Word (.docx)" },
              { key: "pdf", icon: <FilePdfOutlined style={{ color: "#c00000" }} />, label: "Tải PDF" },
            ],
            onClick: ({ key }) => exportAs(key as "docx" | "pdf"),
          }}
        >
          <Button size="small" icon={<DownloadOutlined />} loading={exporting !== null}>
            Tải về
          </Button>
        </Dropdown>
      )}
    </Space>
  );

  return (
    <Card
      className="mt-card"
      title={
        <Space size={8} wrap>
          <span>Biên bản cuộc họp</span>
          <Tag color={MINUTES_STATUS_COLOR[status]}>{MINUTES_STATUS_LABEL[status]}</Tag>
        </Space>
      }
      extra={actions}
    >
      <Steps
        size="small"
        className="mt-steps"
        current={STEP[status] ?? 0}
        items={[
          { title: "Thư ký soạn", description: isDraft && openNotes ? `${openNotes} ghi chú cần sửa` : undefined },
          { title: "Chủ trì duyệt" },
          { title: "Công bố, gửi việc" },
        ]}
      />

      {manager && isDraft && openNotes > 0 && (
        <Alert
          type="warning"
          showIcon
          icon={<CommentOutlined />}
          className="mt-alert"
          message={`Chủ trì để lại ${openNotes} ghi chú cần sửa`}
          description="Mở trang Soạn biên bản: ghi chú nằm ngay cạnh đoạn cần sửa."
        />
      )}
      {manager && !isApproved && problems.length > 0 && (
        <Alert
          type="error"
          showIcon
          icon={<WarningOutlined />}
          className="mt-alert"
          message={`${problems.length} việc giao chưa đủ người`}
          description="Mỗi việc cần đúng 1 người chịu trách nhiệm (A) và ít nhất 1 người thực hiện (R). Sửa ở trang Soạn biên bản trước khi gửi duyệt."
        />
      )}
      {!manager && !isApproved && (
        <Alert
          type="info"
          showIcon
          className="mt-alert"
          message={isPending ? "Biên bản đang chờ Chủ trì duyệt." : "Thư ký đang soạn biên bản."}
          description="Khi Chủ trì duyệt, toàn văn biên bản và các việc được giao sẽ hiện ở đây và trên điện thoại."
        />
      )}

      {doc?.blocks && (
        <>
          {/* Tóm tắt cho Chủ trì: đọc nhanh trước khi mở toàn văn */}
          <div className="mt-stats">
            <div className="mt-stat">
              <b>{summary.content.length}</b>
              <span>đoạn nội dung</span>
            </div>
            <div className="mt-stat">
              <b>{summary.opinions.length}</b>
              <span>ý kiến thành viên</span>
            </div>
            <div className="mt-stat">
              <b>{summary.conclusion.length}</b>
              <span>đoạn kết luận</span>
            </div>
            <div className={`mt-stat${problems.length && manager ? " is-bad" : ""}`}>
              <b>{summary.tasks.length}</b>
              <span>việc giao</span>
            </div>
          </div>

          <div className="mt-sum">
            <section>
              <h4>Kết luận</h4>
              {summary.conclusion.length ? (
                <ul className="mt-list">
                  {summary.conclusion.slice(0, 6).map((b) => (
                    <li key={b.id}>{b.text}</li>
                  ))}
                  {summary.conclusion.length > 6 && <li className="mt-more">… và {summary.conclusion.length - 6} đoạn nữa trong toàn văn</li>}
                </ul>
              ) : (
                <Text type="secondary">Chưa có đoạn kết luận.</Text>
              )}
            </section>
            <section>
              <h4>Việc giao ({summary.tasks.length})</h4>
              {summary.tasks.length ? (
                <ul className="mt-tasks">
                  {summary.tasks.map((b) => {
                    const bad = problems.find((p) => p.block_id === b.id);
                    return (
                      <li key={b.id} className={bad && manager ? "is-bad" : ""}>
                        <div className="mt-tasks__name">{b.cong_viec?.trim() || suggestTaskName(b.text)}</div>
                        <div className="mt-tasks__meta">
                          {names(b, "R") && <span>R: {names(b, "R")}</span>}
                          {names(b, "A") && <span>A: {names(b, "A")}</span>}
                          {b.thoi_han && <span>Hạn {b.thoi_han.split("-").reverse().join("/")}</span>}
                          {bad && manager && <span className="mt-bad">{bad.loi}</span>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Text type="secondary">Chưa giao việc cho ai.</Text>
              )}
            </section>
          </div>

          {/* Đã duyệt: ai cũng mở sẵn toàn văn để xem lại; đang soạn/duyệt thì Chủ trì, Thư ký xem tóm tắt trước */}
          <Collapse
            className="mt-full"
            defaultActiveKey={!manager || isApproved || focusBlock ? ["doc"] : []}
            items={[
              {
                key: "doc",
                label: "Toàn văn biên bản",
                extra: (
                  <Button
                    size="small"
                    type="text"
                    icon={<FullscreenOutlined />}
                    onClick={(e) => {
                      e.stopPropagation();
                      setReading(true);
                    }}
                  >
                    Toàn màn hình
                  </Button>
                ),
                children: <MinutesDocView meta={doc.meta} blocks={doc.blocks} focusBlock={focusBlock} />,
              },
            ]}
          />
          <Modal
            open={reading}
            onCancel={() => setReading(false)}
            footer={null}
            width={1000}
            style={{ top: 16 }}
            title="Biên bản cuộc họp"
            styles={{ body: { maxHeight: "calc(100vh - 110px)", overflowY: "auto" } }}
          >
            <MinutesDocView meta={doc.meta} blocks={doc.blocks} />
          </Modal>
        </>
      )}

      {legacy && (
        <div className="mt-legacy">
          <Paragraph type="secondary" style={{ marginBottom: 8 }}>
            Biên bản này soạn theo cách cũ (trước khi có trang Soạn biên bản).
          </Paragraph>
          {(
            [
              ["Nội dung chính", minutes.noi_dung_chinh],
              ["Ý kiến thảo luận", minutes.y_kien_thao_luan],
              ["Kết luận của Chủ trì", minutes.ket_luan_chu_tri],
            ] as const
          ).map(([title, text]) =>
            text ? (
              <div key={title} className="mt-legacy__part">
                <h4>{title}</h4>
                <div className="mt-legacy__text">{text}</div>
              </div>
            ) : null,
          )}
          {minutes.file_path && (
            <Button
              type="link"
              icon={<PaperClipOutlined />}
              style={{ padding: 0 }}
              onClick={() => meetingMinutesService.downloadFile(meetingId).catch((err) => messageApi.error(errMsg(err, "Tải file thất bại.")))}
            >
              Tải file biên bản đính kèm
            </Button>
          )}
          {isSecretary && isDraft && (
            <div style={{ marginTop: 8 }}>
              <Link to={editorLink}>
                <Button type="primary" icon={<EditOutlined />}>
                  Soạn lại trên trang Soạn biên bản
                </Button>
              </Link>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
