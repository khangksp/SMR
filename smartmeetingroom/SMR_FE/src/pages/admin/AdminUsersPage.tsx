import { useEffect, useState } from "react";
import { LockOutlined, SearchOutlined, UnlockOutlined, UserAddOutlined } from "@ant-design/icons";
import { App, Button, Card, Input, Popconfirm, Segmented, Select, Space, Table, Tag, Tooltip, Typography } from "antd";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useNavigate, useSearchParams } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { ROUTES } from "@/constants/routes";
import { UserPicker } from "@/features/admin/UserPicker";
import { ago, LiveDot } from "@/features/admin/access/parts";
import { useAuth } from "@/hooks/useAuth";
import { adminService, type ManagedUser, type UserStatusFilter } from "@/services/adminService";

const { Title, Text } = Typography;
const PAGE_SIZE = 20;

const STATUS_OPTIONS: { value: UserStatusFilter | "all"; label: string }[] = [
  { value: "all", label: "Tất cả" },
  { value: "active", label: "Đang hoạt động" },
  { value: "locked", label: "Đã khoá" },
  { value: "admin", label: "Quản trị viên" },
  { value: "guest", label: "Khách" },
];

/** Người dùng: tìm, lọc theo đơn vị / trạng thái; khoá-mở khoá, đổi đơn vị, cấp-gỡ quyền quản trị. */
export function AdminUsersPage() {
  const { user: me } = useAuth();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const unitParam = params.get("don_vi_id");
  const unitFilter: number | "none" | undefined =
    unitParam === "none" ? "none" : unitParam ? Number(unitParam) : undefined;
  const [status, setStatus] = useState<UserStatusFilter | "all">("all");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => setPage(1), [q, status, unitParam]);

  const query = {
    q: q || undefined,
    trang_thai: status === "all" ? undefined : status,
    don_vi_id: unitFilter,
    page,
    page_size: PAGE_SIZE,
  };
  const { data, isFetching } = useQuery({
    queryKey: ["admin", "users", query],
    queryFn: () => adminService.listUsers(query),
    placeholderData: keepPreviousData,
  });
  const { data: units } = useQuery({ queryKey: ["admin", "units"], queryFn: () => adminService.listUnits() });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin"] });
    qc.invalidateQueries({ queryKey: ["admins"] });
  };
  const onError = (err: unknown) => message.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");

  const update = useMutation({
    mutationFn: ({ id, data }: { id: number; data: { is_active?: boolean; don_vi_id?: number | null } }) =>
      adminService.updateUser(id, data),
    onSuccess: (u, v) => {
      if ("is_active" in v.data) message.success(u.is_active ? `Đã mở khoá ${u.ho_va_ten}.` : `Đã khoá ${u.ho_va_ten}.`);
      else message.success(`Đã chuyển ${u.ho_va_ten} sang ${u.don_vi?.ten_don_vi ?? "chưa có đơn vị"}.`);
      refresh();
    },
    onError,
  });
  const setAdmin = useMutation({
    mutationFn: ({ id, on }: { id: number; on: boolean }) => (on ? adminService.addAdmin(id) : adminService.removeAdmin(id)),
    onSuccess: (u, v) => {
      message.success(v.on ? `Đã cấp quyền quản trị cho ${u.ho_va_ten}.` : `Đã gỡ quyền quản trị của ${u.ho_va_ten}.`);
      refresh();
    },
    onError,
  });

  const unitOptions = [
    { value: "none", label: "Chưa có đơn vị" },
    ...(units ?? []).map((d) => ({ value: String(d.id), label: `${d.ten_don_vi} (${d.so_nguoi})` })),
  ];

  return (
    <div>
      <Title level={4} style={{ marginTop: 0, marginBottom: 14 }}>
        Người dùng
      </Title>
      <Card size="small" styles={{ body: { padding: 14 } }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, minWidth: 0, maxWidth: "100%" }}>
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder="Tên, email hoặc số điện thoại"
              value={text}
              onChange={(e) => setText(e.target.value)}
              style={{ width: 260, maxWidth: "100%" }}
            />
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Mọi đơn vị"
              value={unitParam ?? undefined}
              onChange={(v) => setParams(v ? { don_vi_id: v } : {}, { replace: true })}
              options={unitOptions}
              style={{ width: 240, maxWidth: "100%" }}
            />
            {/* màn hẹp: dải lọc tự cuộn ngang trong khung của nó, không đẩy cả trang tràn ra */}
            <div style={{ maxWidth: "100%", overflowX: "auto" }}>
              <Segmented value={status} onChange={(v) => setStatus(v as UserStatusFilter | "all")} options={STATUS_OPTIONS} />
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, maxWidth: "100%" }}>
            <UserAddOutlined style={{ color: "#6B7280" }} />
            <div style={{ width: "min(280px, calc(100vw - 150px))" }}>
              <UserPicker
                key={data?.total ?? 0}
                placeholder="Thêm quản trị viên: gõ tên hoặc email"
                loading={setAdmin.isPending}
                onChange={(id) => id && setAdmin.mutate({ id, on: true })}
              />
            </div>
          </div>
        </div>

        <Table<ManagedUser>
          rowKey="id"
          size="small"
          loading={isFetching && !data}
          dataSource={data?.items}
          scroll={{ x: "max-content" }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: data?.total ?? 0,
            showSizeChanger: false,
            onChange: setPage,
            showTotal: (t) => `${t} người`,
            hideOnSinglePage: true,
          }}
          columns={[
            {
              title: "Họ tên",
              render: (_, u) => (
                <div style={{ opacity: u.is_active ? 1 : 0.55 }}>
                  <div style={{ fontWeight: 500 }}>{u.ho_va_ten}</div>
                  <Text type="secondary" style={{ fontSize: 12.5 }}>
                    {u.email}
                    {u.so_dien_thoai ? ` · ${u.so_dien_thoai}` : ""}
                  </Text>
                </div>
              ),
            },
            {
              title: "Đơn vị",
              width: 250,
              render: (_, u) => (
                <Select
                  size="small"
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="Chưa có đơn vị"
                  value={u.don_vi_id ?? undefined}
                  style={{ width: 230 }}
                  loading={update.isPending && update.variables?.id === u.id && "don_vi_id" in update.variables.data}
                  options={(units ?? []).map((d) => ({ value: d.id, label: d.ten_don_vi }))}
                  onChange={(v) => update.mutate({ id: u.id, data: { don_vi_id: v ?? null } })}
                />
              ),
            },
            {
              title: "Trạng thái",
              render: (_, u) => (
                <Space size={4} wrap>
                  {u.is_active ? <Tag color="green">Hoạt động</Tag> : <Tag color="red">Đã khoá</Tag>}
                  {u.is_admin && <Tag color="volcano">Quản trị{u.admin_from_config ? " (cấu hình)" : ""}</Tag>}
                  {u.is_guest && <Tag color="gold">Khách</Tag>}
                </Space>
              ),
            },
            {
              title: "Hoạt động gần nhất",
              render: (_, u) =>
                u.dang_truc_tuyen ? (
                  <LiveDot on label="Đang trực tuyến" />
                ) : u.hoat_dong_gan_nhat ? (
                  <Tooltip title={dayjs(u.hoat_dong_gan_nhat).format("HH:mm DD/MM/YYYY")}>
                    <span style={{ whiteSpace: "nowrap" }}>{ago(u.hoat_dong_gan_nhat)}</span>
                  </Tooltip>
                ) : (
                  <Text type="secondary">Chưa ghi nhận</Text>
                ),
            },
            {
              title: "Ngày tạo",
              dataIndex: "created_at",
              responsive: ["xl"],
              render: (v: string) => <span style={{ whiteSpace: "nowrap" }}>{dayjs(v).format("DD/MM/YYYY")}</span>,
            },
            {
              title: "Thao tác",
              render: (_, u) => {
                const self = u.id === me?.id;
                return (
                  <Space size={0} wrap>
                    {u.is_active ? (
                      <Popconfirm
                        title={`Khoá tài khoản ${u.ho_va_ten}?`}
                        description="Người này bị đăng xuất ngay và không đăng nhập lại được cho tới khi mở khoá."
                        okText="Khoá"
                        okButtonProps={{ danger: true }}
                        cancelText="Đóng"
                        disabled={self || u.admin_from_config}
                        onConfirm={() => update.mutate({ id: u.id, data: { is_active: false } })}
                      >
                        <Tooltip title={self ? "Không tự khoá chính mình" : u.admin_from_config ? "Quản trị viên trong cấu hình hệ thống" : undefined}>
                          <Button type="link" danger size="small" icon={<LockOutlined />} disabled={self || u.admin_from_config}>
                            Khoá
                          </Button>
                        </Tooltip>
                      </Popconfirm>
                    ) : (
                      <Button
                        type="link"
                        size="small"
                        icon={<UnlockOutlined />}
                        onClick={() => update.mutate({ id: u.id, data: { is_active: true } })}
                      >
                        Mở khoá
                      </Button>
                    )}
                    {!u.is_guest && u.is_active && !u.admin_from_config && !self && (
                      u.is_admin ? (
                        <Popconfirm
                          title={`Gỡ quyền quản trị của ${u.ho_va_ten}?`}
                          okText="Gỡ quyền"
                          cancelText="Đóng"
                          onConfirm={() => setAdmin.mutate({ id: u.id, on: false })}
                        >
                          <Button type="link" size="small">
                            Gỡ quản trị
                          </Button>
                        </Popconfirm>
                      ) : (
                        <Popconfirm
                          title={`Cấp quyền quản trị cho ${u.ho_va_ten}?`}
                          description="Quản trị viên vào được trang quản trị, quản lý phòng và huỷ cuộc họp bất kỳ."
                          okText="Cấp quyền"
                          cancelText="Đóng"
                          onConfirm={() => setAdmin.mutate({ id: u.id, on: true })}
                        >
                          <Button type="link" size="small">
                            Cấp quản trị
                          </Button>
                        </Popconfirm>
                      )
                    )}
                    <Button
                      type="link"
                      size="small"
                      onClick={() =>
                        navigate(`${ROUTES.ADMIN_LOGS}?user_id=${u.id}&ten=${encodeURIComponent(u.ho_va_ten)}`)
                      }
                    >
                      Nhật ký
                    </Button>
                  </Space>
                );
              },
            },
          ]}
        />
      </Card>
    </div>
  );
}
