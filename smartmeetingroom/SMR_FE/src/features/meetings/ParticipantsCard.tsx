import { useState } from "react";
import { DeleteOutlined, DownOutlined, GlobalOutlined, IdcardOutlined, PlusOutlined } from "@ant-design/icons";
import { App, Avatar, Button, Card, Dropdown, Empty, List, Skeleton, Space, Tag, Tooltip, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import {
  ATTENDANCE_STATUS_COLOR,
  ATTENDANCE_STATUS_LABEL,
  HINH_THUC_COLOR,
  HINH_THUC_LABEL,
  INVITE_STATUS_COLOR,
  INVITE_STATUS_LABEL,
  VAI_TRO_LABEL,
} from "@/constants/enumLabels";
import { useAuth } from "@/hooks/useAuth";
import { useMeeting } from "@/hooks/useMeeting";
import { invalidateAttendanceViews, useMeetingParticipants } from "@/hooks/useMeetingParticipants";
import { useMyMeetingRoles } from "@/hooks/useMyMeetingRoles";
import { meetingParticipantService } from "@/services/meetingParticipantService";
import {
  HinhThucThamDu,
  TrangThaiCuocHop,
  TrangThaiDiemDanh,
  TrangThaiMoiHop,
  VaiTro,
  type MeetingParticipant,
} from "@/types";

import { AddParticipantModal } from "./AddParticipantModal";
import { DeclineInviteModal } from "./DeclineInviteModal";

interface ParticipantsCardProps {
  meetingId: number;
}

/** Chức danh trong cuộc họp, dòng riêng dưới tên — chỉ hiện khi đã có hoặc đang sửa (nút mở sửa nằm cạnh tên,
 * khỏi thêm một dòng "+ Chức danh" ở mọi người). Enter lưu, Esc huỷ, xoá hết = bỏ chức danh. */
function ParticipantTitle({
  value,
  canEdit,
  editing,
  setEditing,
  onSave,
}: {
  value?: string | null;
  canEdit: boolean;
  editing: boolean;
  setEditing: (v: boolean) => void;
  onSave: (v: string) => void;
}) {
  if (!value && !editing) return null;
  return (
    <Typography.Text
      style={{ color: "#374151", fontWeight: 500 }}
      editable={
        canEdit
          ? {
              editing,
              maxLength: 150,
              tooltip: "Sửa chức danh trong cuộc họp",
              onStart: () => setEditing(true),
              onCancel: () => setEditing(false),
              onEnd: () => setEditing(false),
              onChange: (next) => {
                setEditing(false);
                if (next.trim() !== (value ?? "")) onSave(next.trim());
              },
            }
          : false
      }
    >
      {value ?? ""}
    </Typography.Text>
  );
}

export function ParticipantsCard({ meetingId }: ParticipantsCardProps) {
  const { data: participants, isLoading } = useMeetingParticipants(meetingId);
  const { data: meeting } = useMeeting(meetingId);
  const { user } = useAuth();
  // Đổi phản hồi lời mời được cho tới khi cuộc họp kết thúc/huỷ (nhận rồi bận, hoặc từ chối rồi
  // sắp xếp được) — BE respond_invite không khoá theo lần bấm đầu.
  const meetingOpen =
    !!meeting && meeting.trang_thai !== TrangThaiCuocHop.DA_KET_THUC && meeting.trang_thai !== TrangThaiCuocHop.DA_HUY;
  const { hasRole } = useMyMeetingRoles(meetingId);
  const canManage = hasRole(VaiTro.THU_KY, VaiTro.CHU_TRI);
  const isChair = hasRole(VaiTro.CHU_TRI);
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  // Từ chối phải kèm lý do nên không bấm cái là gửi luôn — mở hộp nhập trước.
  const [declineOpen, setDeclineOpen] = useState(false);
  // Dòng đang sửa chức danh (mỗi lúc một dòng)
  const [editingTitle, setEditingTitle] = useState<number | null>(null);
  const canEditTitle = canManage && meeting?.trang_thai !== TrangThaiCuocHop.DA_HUY;

  const invalidate = () => invalidateAttendanceViews(queryClient, meetingId);

  const removeMutation = useMutation({
    mutationFn: (participantId: number) =>
      meetingParticipantService.remove(meetingId, participantId),
    onSuccess: () => {
      messageApi.success("Đã xoá người tham dự.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Xoá thất bại.");
    },
  });

  const respondMutation = useMutation({
    mutationFn: ({ status, lyDo, hinhThuc }: { status: TrangThaiMoiHop; lyDo?: string; hinhThuc?: HinhThucThamDu }) =>
      meetingParticipantService.respond(meetingId, status, lyDo, hinhThuc),
    onSuccess: (_data, { status, hinhThuc }) => {
      messageApi.success(
        status === TrangThaiMoiHop.TU_CHOI
          ? "Đã khai báo vắng mặt."
          : hinhThuc === HinhThucThamDu.TRUC_TUYEN
            ? "Đã nhận lời — bạn sẽ tham dự trực tuyến."
            : "Đã ghi nhận phản hồi lời mời.",
      );
      setDeclineOpen(false);
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Phản hồi thất bại.");
    },
  });

  // Người đi công tác: chuyển qua lại giữa dự tại phòng và dự từ xa.
  const modeMutation = useMutation({
    mutationFn: (hinhThuc: HinhThucThamDu) => meetingParticipantService.setMyAttendanceMode(meetingId, hinhThuc),
    onSuccess: (p) => {
      messageApi.success(
        p.hinh_thuc_tham_du === HinhThucThamDu.TRUC_TUYEN
          ? "Đã chuyển sang tham dự trực tuyến."
          : "Đã chuyển sang tham dự trực tiếp tại phòng.",
      );
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Đổi hình thức thất bại.");
    },
  });

  const removeRoleMutation = useMutation({
    mutationFn: ({ participantId, role }: { participantId: number; role: VaiTro }) =>
      meetingParticipantService.removeRole(meetingId, participantId, role),
    onSuccess: () => {
      messageApi.success("Đã bỏ vai trò.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Bỏ vai trò thất bại.");
    },
  });

  const assistRoleMutation = useMutation({
    mutationFn: ({ participantId, granted }: { participantId: number; granted: boolean }) =>
      meetingParticipantService.setAssistRole(meetingId, participantId, granted),
    onSuccess: () => {
      messageApi.success("Đã cập nhật vai trò hỗ trợ điều hành.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
    },
  });

  const titleMutation = useMutation({
    mutationFn: ({ participantId, chucDanh }: { participantId: number; chucDanh: string }) =>
      meetingParticipantService.setTitle(meetingId, participantId, chucDanh),
    onSuccess: () => invalidate(),
    onError: (err) => messageApi.error(err instanceof ApiClientError ? err.message : "Lưu chức danh thất bại."),
  });

  const transferRoleMutation = useMutation({
    mutationFn: ({ participantId, role }: { participantId: number; role: VaiTro }) =>
      meetingParticipantService.transferRole(meetingId, participantId, role),
    onSuccess: (_, { role }) => {
      messageApi.success(`Đã giao vai ${VAI_TRO_LABEL[role]}.`);
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Giao vai thất bại.");
    },
  });

  /** Mỗi cuộc họp đúng một Chủ trì và một Thư ký — đổi người thì Chủ trì giao vai, người cũ lùi về Thành viên. */
  const handleTransfer = (p: MeetingParticipant, role: VaiTro) => {
    const name = p.user?.ho_va_ten ?? `#${p.user_id}`;
    const current = participants?.find((x) => x.roles.includes(role));
    const isChairRole = role === VaiTro.CHU_TRI;
    modal.confirm({
      title: isChairRole ? `Chuyển quyền Chủ trì cho ${name}?` : `Giao vai Thư ký cho ${name}?`,
      content: isChairRole
        ? "Bạn sẽ lùi về Thành viên và không còn quyền điều hành cuộc họp này (bắt đầu/kết thúc họp, đổi Thư ký…)."
        : `${current?.user?.ho_va_ten ?? "Thư ký hiện tại"} sẽ lùi về Thành viên. Mỗi cuộc họp chỉ có một Thư ký.`,
      okText: isChairRole ? "Chuyển quyền" : "Giao vai",
      okButtonProps: isChairRole ? { danger: true } : undefined,
      cancelText: "Đóng",
      onOk: () => transferRoleMutation.mutateAsync({ participantId: p.id, role }),
    });
  };

  const handleRemoveRole = (p: MeetingParticipant, role: VaiTro) => {
    modal.confirm({
      title: `Bỏ vai trò ${VAI_TRO_LABEL[role]}?`,
      content: `"${p.user?.ho_va_ten ?? p.user_id}" vẫn ở lại cuộc họp, chỉ không còn vai trò ${VAI_TRO_LABEL[role]} nữa.`,
      okText: "Bỏ vai trò",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      onOk: () => removeRoleMutation.mutateAsync({ participantId: p.id, role }),
    });
  };

  const handleRemove = (p: MeetingParticipant) => {
    modal.confirm({
      title: "Xoá người tham dự?",
      content: `Bạn có chắc chắn muốn xoá "${p.user?.ho_va_ten ?? p.user_id}" khỏi cuộc họp?`,
      okText: "Xoá",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      onOk: () => removeMutation.mutateAsync(p.id),
    });
  };

  return (
    <Card
      title="Người tham dự"
      extra={
        canManage && (
          <Button type="link" icon={<PlusOutlined />} onClick={() => setAddOpen(true)}>
            Thêm
          </Button>
        )
      }
    >
      {isLoading ? (
        <Skeleton active />
      ) : !participants || participants.length === 0 ? (
        <Empty description="Chưa có người tham dự." />
      ) : (
        <List
          // Mình chưa phản hồi thư mời → đẩy hàng của mình lên đầu để thấy nút Chấp nhận/Từ chối ngay,
          // khỏi kéo tìm trong danh sách dài.
          dataSource={[...participants].sort((a, b) => {
            const pending = (p: MeetingParticipant) =>
              p.user_id === user?.id && p.invite_status === TrangThaiMoiHop.CHO_PHAN_HOI ? 0 : 1;
            return pending(a) - pending(b);
          })}
          renderItem={(p) => {
            const isMe = p.user_id === user?.id;
            const canRespond = isMe && p.invite_status === TrangThaiMoiHop.CHO_PHAN_HOI;
            const canChangeResponse = isMe && !canRespond && meetingOpen;
            const isAssist = p.roles.includes(VaiTro.HO_TRO_DIEU_HANH);
            // Tài khoản khách không được gán vai trò hỗ trợ điều hành (xem BE
            // services/meetingParticipant.py::set_assist_role) — ẩn nút thay vì để bấm rồi báo lỗi.
            const canToggleAssist =
              isChair && !isMe && !p.roles.includes(VaiTro.CHU_TRI) && !p.user?.is_guest;
            // Chủ trì giao vai Thư ký / chuyển quyền Chủ trì cho người khác (không cho khách)
            const roleMenu = [
              ...(!p.roles.includes(VaiTro.THU_KY) ? [{ key: VaiTro.THU_KY, label: "Giao vai Thư ký" }] : []),
              ...(!isMe ? [{ key: VaiTro.CHU_TRI, label: "Chuyển quyền Chủ trì", danger: true }] : []),
            ];
            const canTransfer = isChair && meetingOpen && !p.user?.is_guest && roleMenu.length > 0;
            // Nút thao tác gom vào CỘT BÊN PHẢI cố định (không dùng `actions` của List.Item — chật là rớt
            // xuống dòng dưới, mỗi hàng một kiểu). Trái: tên + vai trò; phải: các nút xếp dọc, canh phải.
            const actions = [
              ...(canRespond
                ? [
                    // Nhận lời kèm chọn luôn dự tại phòng hay từ xa (đi công tác vẫn tham gia được).
                    <Button
                      key="accept"
                      type="link"
                      loading={respondMutation.isPending}
                      onClick={() =>
                        respondMutation.mutate({
                          status: TrangThaiMoiHop.DA_CHAP_NHAN,
                          hinhThuc: HinhThucThamDu.TRUC_TIEP,
                        })
                      }
                    >
                      Dự trực tiếp
                    </Button>,
                    <Button
                      key="accept-online"
                      type="link"
                      icon={<GlobalOutlined />}
                      loading={respondMutation.isPending}
                      onClick={() =>
                        respondMutation.mutate({
                          status: TrangThaiMoiHop.DA_CHAP_NHAN,
                          hinhThuc: HinhThucThamDu.TRUC_TUYEN,
                        })
                      }
                    >
                      Dự trực tuyến
                    </Button>,
                    <Button
                      key="decline"
                      type="link"
                      danger
                      loading={respondMutation.isPending}
                      onClick={() => setDeclineOpen(true)}
                    >
                      Từ chối
                    </Button>,
                  ]
                : []),
              // Đã điểm danh trực tuyến thì muốn tính tại phòng phải đưa thẻ cho Thư ký quét.
              ...(canChangeResponse &&
              p.invite_status === TrangThaiMoiHop.DA_CHAP_NHAN &&
              (hasRole(VaiTro.CHU_TRI, VaiTro.THU_KY, VaiTro.HO_TRO_DIEU_HANH) ||
                !(p.attendance_status === TrangThaiDiemDanh.CO_MAT && p.hinh_thuc_tham_du === HinhThucThamDu.TRUC_TUYEN))
                ? [
                    <Button
                      key="switch-mode"
                      type="link"
                      loading={modeMutation.isPending}
                      onClick={() =>
                        modeMutation.mutate(
                          p.hinh_thuc_tham_du === HinhThucThamDu.TRUC_TUYEN
                            ? HinhThucThamDu.TRUC_TIEP
                            : HinhThucThamDu.TRUC_TUYEN,
                        )
                      }
                    >
                      {p.hinh_thuc_tham_du === HinhThucThamDu.TRUC_TUYEN
                        ? "Chuyển sang dự trực tiếp"
                        : "Chuyển sang dự trực tuyến"}
                    </Button>,
                  ]
                : []),
              ...(canChangeResponse
                ? [
                    p.invite_status === TrangThaiMoiHop.DA_CHAP_NHAN ? (
                      <Button
                        key="change-decline"
                        type="link"
                        danger
                        loading={respondMutation.isPending}
                        onClick={() => setDeclineOpen(true)}
                      >
                        Đổi thành từ chối
                      </Button>
                    ) : (
                      <Button
                        key="change-accept"
                        type="link"
                        loading={respondMutation.isPending}
                        onClick={() => respondMutation.mutate({ status: TrangThaiMoiHop.DA_CHAP_NHAN })}
                      >
                        Đổi thành chấp nhận
                      </Button>
                    ),
                  ]
                : []),
              ...(canTransfer
                ? [
                    <Dropdown
                      key="transfer"
                      trigger={["click"]}
                      menu={{
                        items: roleMenu,
                        onClick: ({ key }) => handleTransfer(p, key as VaiTro),
                      }}
                    >
                      <Button type="link" loading={transferRoleMutation.isPending}>
                        Giao vai <DownOutlined />
                      </Button>
                    </Dropdown>,
                  ]
                : []),
              // Quyền tạm thời "Hỗ trợ điều hành" — Chủ trì gán/bỏ cho người đang tham dự, không
              // đụng tới các vai trò gốc của họ (xem app/services/meetingParticipant.py set_assist_role()).
              ...(canToggleAssist
                ? [
                    <Button
                      key="assist"
                      type="link"
                      loading={assistRoleMutation.isPending}
                      onClick={() =>
                        assistRoleMutation.mutate({ participantId: p.id, granted: !isAssist })
                      }
                    >
                      {isAssist ? "Bỏ hỗ trợ điều hành" : "Gán hỗ trợ điều hành"}
                    </Button>,
                  ]
                : []),
              // Đã phản hồi lời mời (chấp nhận/từ chối) rồi thì giữ lại làm dữ liệu — chỉ xoá
              // thẳng được khi lời mời còn đang chờ phản hồi (khớp ràng buộc ở BE
              // services/meetingParticipant.py remove_participant()).
              ...(canManage && p.invite_status === TrangThaiMoiHop.CHO_PHAN_HOI
                ? [
                    <Button
                      key="remove"
                      type="text"
                      size="large"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => handleRemove(p)}
                    />,
                  ]
                : []),
            ];
            return (
              <List.Item
                style={canRespond ? { background: "#FFF7E6", borderRadius: 8, padding: "8px 12px" } : undefined}
              >
                <div className="participant-row">
                  <div className="participant-info">
                    <List.Item.Meta
                      avatar={<Avatar>{(p.user?.ho_va_ten ?? "?").charAt(0)}</Avatar>}
                      title={
                        <span>
                          {p.user?.ho_va_ten ?? `User #${p.user_id}`}
                          {canEditTitle && !p.chuc_danh && editingTitle !== p.id && (
                            <Tooltip title="Thêm chức danh trong cuộc họp">
                              <Button
                                type="text"
                                size="small"
                                aria-label="Thêm chức danh trong cuộc họp"
                                icon={<IdcardOutlined style={{ color: "#9CA3AF" }} />}
                                onClick={() => setEditingTitle(p.id)}
                                style={{ marginInlineStart: 4, height: 22, width: 22, minWidth: 22 }}
                              />
                            </Tooltip>
                          )}
                        </span>
                      }
                      description={
                        <Space orientation="vertical" size={4} style={{ width: "100%" }}>
                          <ParticipantTitle
                            value={p.chuc_danh}
                            canEdit={canEditTitle}
                            editing={editingTitle === p.id}
                            setEditing={(v) => setEditingTitle(v ? p.id : null)}
                            onSave={(chucDanh) => titleMutation.mutate({ participantId: p.id, chucDanh })}
                          />
                          <span>{p.user?.email}</span>
                          <Space size={4} wrap>
                            {/* Bỏ vai trò ngay tại chính cái thẻ vai trò đó. Chủ trì/Thư ký thì không bỏ được
                                (luôn đúng một người mỗi vai — đổi người qua nút "Giao vai" của Chủ trì).
                                HO_TRO_DIEU_HANH đã có nút riêng của Chủ trì nên không nhân đôi ở đây;
                                THANH_VIEN đứng một mình cũng không bỏ được (bỏ hết vai thì BE trả họ về
                                đúng THANH_VIEN). */}
                            {p.roles.map((role) => {
                              const closable =
                                canManage &&
                                role !== VaiTro.HO_TRO_DIEU_HANH &&
                                role !== VaiTro.CHU_TRI &&
                                role !== VaiTro.THU_KY &&
                                !(role === VaiTro.THANH_VIEN && p.roles.length === 1);
                              return (
                                <Tag
                                  key={role}
                                  closable={closable}
                                  onClose={(e) => {
                                    e.preventDefault(); // giữ thẻ lại cho tới khi BE xác nhận
                                    handleRemoveRole(p, role);
                                  }}
                                >
                                  {VAI_TRO_LABEL[role]}
                                </Tag>
                              );
                            })}
                            {p.user?.is_guest && <Tag color="orange">Khách</Tag>}
                            <Tag color={INVITE_STATUS_COLOR[p.invite_status]}>
                              {INVITE_STATUS_LABEL[p.invite_status]}
                            </Tag>
                            <Tag color={ATTENDANCE_STATUS_COLOR[p.attendance_status]}>
                              {ATTENDANCE_STATUS_LABEL[p.attendance_status]}
                            </Tag>
                            {/* Hiện khi đã nhận lời hoặc đã có mặt — trước đó họ chưa chọn hình thức nào. */}
                            {(p.invite_status === TrangThaiMoiHop.DA_CHAP_NHAN ||
                              p.attendance_status === TrangThaiDiemDanh.CO_MAT) && (
                              <Tag
                                color={HINH_THUC_COLOR[p.hinh_thuc_tham_du]}
                                icon={p.hinh_thuc_tham_du === HinhThucThamDu.TRUC_TUYEN ? <GlobalOutlined /> : undefined}
                              >
                                {HINH_THUC_LABEL[p.hinh_thuc_tham_du]}
                              </Tag>
                            )}
                          </Space>
                          {/* Vắng thì phải thấy ngay vì sao, không bắt mở thêm màn khác. */}
                          {p.ly_do_vang_mat && (
                            <span style={{ color: "#cf1322", fontSize: 12 }}>
                              Lý do vắng: {p.ly_do_vang_mat}
                            </span>
                          )}
                        </Space>
                      }
                    />
                  </div>
                  {actions.length > 0 && <div className="participant-actions">{actions}</div>}
                </div>
              </List.Item>
            );
          }}
        />
      )}

      {canManage && (
        <AddParticipantModal open={addOpen} meetingId={meetingId} onClose={() => setAddOpen(false)} />
      )}

      <DeclineInviteModal
        open={declineOpen}
        initialReason={participants?.find((p) => p.user_id === user?.id)?.ly_do_vang_mat}
        loading={respondMutation.isPending}
        onCancel={() => setDeclineOpen(false)}
        onSubmit={(lyDo) => respondMutation.mutate({ status: TrangThaiMoiHop.TU_CHOI, lyDo })}
      />
    </Card>
  );
}
