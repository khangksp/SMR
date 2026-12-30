import { apiClient, downloadFile, request } from "@/api/client";
import type { DonVi, Paginated } from "@/types";

export interface AdminUser {
  id: number;
  ho_va_ten: string;
  email: string;
  don_vi: DonVi | null;
  /** Khai báo trong cấu hình hệ thống: không gỡ được trên web. */
  from_config: boolean;
}

/** Một dòng trong danh sách người dùng của khu quản trị (có cả tài khoản đã khoá). */
export interface ManagedUser {
  id: number;
  email: string;
  ho_va_ten: string;
  so_dien_thoai: string | null;
  don_vi_id: number | null;
  don_vi: { id: number; ten_don_vi: string } | null;
  is_active: boolean;
  is_guest: boolean;
  is_admin: boolean;
  /** Quản trị viên khai báo trong cấu hình: không gỡ quyền, không khoá được trên web. */
  admin_from_config: boolean;
  created_at: string;
  /** Lần cuối dùng hệ thống (web hoặc app) — null nếu chưa từng ghi nhận. */
  hoat_dong_gan_nhat?: string | null;
  dang_truc_tuyen?: boolean;
}

export type UserStatusFilter = "active" | "locked" | "guest" | "admin";

export interface UnitRow extends DonVi {
  so_nguoi: number;
}

export interface AuditLogRow {
  id: number;
  user_id: number | null;
  ten_nguoi: string | null;
  meeting_id: number | null;
  meeting_title?: string;
  nhom: string;
  hanh_dong: string;
  mo_ta: string;
  ip: string | null;
  created_at: string;
}

export interface AuditLogPage extends Paginated<AuditLogRow> {
  /** Mã nhóm → tên hiển thị, để dựng bộ lọc */
  nhom: Record<string, string>;
}

export interface AuditLogQuery {
  page?: number;
  page_size?: number;
  q?: string;
  nhom?: string;
  user_id?: number;
  meeting_id?: number;
  /** YYYY-MM-DD, theo giờ Việt Nam */
  tu_ngay?: string;
  den_ngay?: string;
}

export interface SecurityBan {
  ip: string;
  reason: string;
  at: string;
  until: string;
  /** Tên quản trị viên chặn tay; null = hệ thống tự chặn */
  by: string | null;
  kind: "BAN" | "MANUAL_BAN";
}

/** Một trình duyệt của quản trị viên đã bật thông báo đẩy bảo mật. */
export interface PushDevice {
  id: number;
  ten_thiet_bi: string | null;
  /** Mấy ký tự cuối địa chỉ nhận thông báo — để biết dòng nào là trình duyệt đang dùng */
  endpoint_tail: string;
  created_at: string;
  last_seen_at: string;
  last_ok_at: string | null;
}

export interface PushStatus {
  /** Khoá công khai VAPID (base64url) để trình duyệt đăng ký */
  public_key: string;
  devices: PushDevice[];
  batch_seconds: number;
  max_per_hour: number;
  /** Máy chủ có cấu hình Firebase (gửi thêm tới app điện thoại) */
  mobile_push: boolean;
}

export interface SecurityEvent {
  at: string;
  kind: string;
  ip: string;
  detail: string;
  path: string;
  ua: string;
  until?: string;
  by?: string | null;
}

export interface SecurityOverview {
  enabled: boolean;
  your_ip: string;
  /** Máy chủ có khai địa chỉ nhận thư cảnh báo (SECURITY_ALERT_EMAILS) chưa */
  alert_configured: boolean;
  bans: SecurityBan[];
  events: SecurityEvent[];
  labels: Record<string, string>;
  /** Ngưỡng tự chặn (cố định trong cấu hình máy chủ) */
  rules: { ban_hours: number; attack_limit: number; trap_limit: number; fail_limit: number; fail_window_minutes: number };
}

/** Trạng thái một IP với người đang xem: self = máy bạn đang dùng, protected = nằm trong danh sách miễn chặn. */
export type IpState = "ok" | "banned" | "self" | "protected";

/** Một dòng ở Bảo mật → Hoạt động: thao tác của người dùng (audit) hoặc nhóm dấu hiệu tấn công (signal). */
export interface ActivityItem {
  /** "a<id>" (nhật ký) hoặc "s<mã>" (nhóm dấu hiệu) */
  id: string;
  source: "audit" | "signal";
  at: string;
  /** Nhóm dấu hiệu: lúc dấu hiệu đầu tiên, số lần */
  first_at: string | null;
  count: number;
  kind: string | null;
  nhom: string;
  hanh_dong: string;
  action: string;
  /** Vài đường dẫn / chuỗi khác nhau trong nhóm dấu hiệu */
  samples: string[];
  ua: string | null;
  user_id: number | null;
  who: string | null;
  meeting_id: number | null;
  meeting_title: string | null;
  method: string | null;
  path: string | null;
  /** IP của máy thực hiện */
  ip: string | null;
  /** IP bị chặn / gỡ chặn (dòng chặn IP), IP tấn công (dòng dấu hiệu) */
  target_ip: string | null;
  notable: boolean;
  acked: boolean;
}

export type ActivityFilter = "all" | "notable" | "users" | "attacks";

export interface ActivityQuery {
  only?: ActivityFilter;
  q?: string;
  ip?: string;
  before?: string;
  limit?: number;
}

export interface ActivityPage {
  items: ActivityItem[];
  next_before: string | null;
  online: OnlineUser[];
  ips: Record<string, IpState>;
  your_ip: string;
  /** Số dòng cần lưu ý chưa bấm "đã xem" (7 ngày gần nhất) */
  unacked: number;
  bans: number;
  enabled: boolean;
  /** Mã nhóm → tên hiển thị */
  nhom: Record<string, string>;
}

/** Cài đặt vận hành đổi được trên trang — hiện chỉ lịch sao lưu (BE: services/opsSettings.py). */
export interface OpsSettings {
  enabled: boolean;
  ban_hours: number;
  attack_limit: number;
  trap_limit: number;
  fail_limit: number;
  fail_window_minutes: number;
  ban_private: boolean;
  whitelist: string[];
  alert_emails: string[];
  alert_max_per_hour: number;
  digest_enabled: boolean;
  digest_hour: number;
  digest_min_events: number;
  rate_api_per_sec: number;
  burst_api: number;
  rate_web_per_sec: number;
  burst_web: number;
  rate_auth_per_min: number;
  burst_auth: number;
  conn_per_ip: number;
  backup_enabled: boolean;
  backup_hour: number;
  backup_keep_days: number;
  log_keep_days: number;
}

export type OpsSettingName = keyof OpsSettings;

export interface OpsField {
  name: OpsSettingName;
  type: "bool" | "int" | "ip_list" | "email_list";
  min: number | null;
  max: number | null;
  group: string;
  label: string;
}

/** Trạng thái áp cài đặt sang gateway nginx: off = chưa nối (chạy dev), pending = đang chờ nạp lại. */
export interface GatewayStatus {
  state: "off" | "unknown" | "pending" | "ok" | "error";
  message?: string;
  at?: string | null;
}

export interface BackupStatus {
  state: "off" | "down" | "idle" | "running";
  alive?: boolean;
  action?: "backup" | "restore" | null;
  detail?: string;
  at?: string | null;
  last_ok_at?: string | null;
  last_ok_file?: string | null;
  last_error_at?: string | null;
  last_error?: string | null;
  pending_backup?: boolean;
  pending_restore?: string | null;
  message?: string;
}

export interface OpsSettingsPayload {
  values: OpsSettings;
  defaults: OpsSettings;
  /** Các mục quản trị viên đã đổi (còn lại theo mặc định trong SMR_BE/.env) */
  overridden: OpsSettingName[];
  fields: OpsField[];
  updated: { at: string; by: string | null } | null;
  gateway: GatewayStatus;
  backup: BackupStatus;
  your_ip: string;
  changed?: OpsSettingName[];
  apply_errors?: string[];
}

export interface BackupItem {
  /** Dùng trên đường dẫn API (tên tệp bỏ đuôi .sql.gz) */
  id: string;
  name: string;
  size: number;
  created_at: string;
  kind: "thuong" | "truoc_khoi_phuc";
}

export interface ServerLogFile {
  name: string;
  size: number;
  updated_at: string;
}

export interface BackupsOverview {
  /** null = chưa nối thư mục sao lưu (chạy dev không Docker) */
  backups: BackupItem[] | null;
  status: BackupStatus;
  settings: Pick<OpsSettings, "backup_enabled" | "backup_hour" | "backup_keep_days" | "log_keep_days">;
  logs: ServerLogFile[] | null;
}

export interface ServerLogTail {
  name: string;
  size: number;
  /** Tệp lớn: chỉ đọc phần cuối */
  truncated: boolean;
  lines: string[];
}

export interface ServiceStatus {
  key: string;
  ten: string;
  ok: boolean;
  mo_ta: string;
}

export interface AdminOverview {
  nguoi_dung: { tong: number; hoat_dong: number; bi_khoa: number; khach: number; quan_tri: number; co_app: number };
  don_vi: number;
  phong_hop: number;
  cuoc_hop: { tong: number; thang_nay: number; theo_trang_thai: Record<string, number> };
  tai_lieu: number;
  cong_viec: { tong: number; chua_xong: number; qua_han: number };
  thao_tac_hom_nay: number;
  /** Số người đang mở web / app lúc này */
  truc_tuyen: number;
  dich_vu: ServiceStatus[];
  gan_day: AuditLogRow[];
}

/** Mẫu thư mời: phần đầu văn bản, nội dung, ký, nơi nhận của GIẤY MỜI + tiêu đề, câu mời, ghi chú của thư điện tử. */
export interface InvitationTemplate {
  co_quan: string;
  don_vi: string;
  ky_hieu: string;
  dia_danh: string;
  loi_moi: string;
  ket_thu: string;
  chuc_vu_ky: string;
  nguoi_ky: string;
  noi_nhan: string;
  tieu_de_thu: string;
  loi_moi_thu: string;
  ghi_chu_thu: string;
}

export interface InvitationTemplatePayload {
  value: InvitationTemplate;
  defaults: InvitationTemplate;
  placeholders: string[];
  updated_at: string | null;
}

// ---------------- Trang Truy cập ----------------

export type ClientKind = "web" | "app";
export type DeviceKind = "desktop" | "phone" | "tablet";

export interface OnlineConnection {
  client: ClientKind;
  thiet_bi: DeviceKind | null;
  trinh_duyet: string | null;
  he_dieu_hanh: string | null;
  ip: string | null;
  tu_luc: string;
  hoat_dong: string;
  trang: string | null;
  trang_key: string | null;
  cuoc_hop: string | null;
  dang_hien: boolean;
}

export interface OnlineUser {
  user_id: number;
  ho_va_ten: string;
  email: string;
  don_vi: string | null;
  is_guest: boolean;
  tu_luc: string;
  hoat_dong: string;
  /** Có ít nhất một tab / app đang mở trên màn hình (không bị ẩn) */
  dang_hien: boolean;
  ket_noi: OnlineConnection[];
}

export interface AccessDay {
  ngay: string;
  nguoi_dung: number;
  luot_truy_cap: number;
  dang_nhap: number;
  dang_nhap_loi: number;
  luot_xem: number;
  nguoi_moi: number;
  cao_nhat: number;
}

export interface NamedCount {
  ten: string;
  so: number;
}

export interface AccessSummary {
  so_ngay: number;
  tu_ngay: string;
  den_ngay: string;
  truc_tuyen: { nguoi: number; web: number; app: number; danh_sach: OnlineUser[] };
  hom_nay: {
    nguoi_dung: number;
    luot_truy_cap: number;
    dang_nhap: number;
    dang_nhap_loi: number;
    luot_xem: number;
    cao_nhat: number;
    cao_nhat_luc: string | null;
  };
  ky: {
    nguoi_dung: number;
    nguoi_dung_ky_truoc: number;
    luot_truy_cap: number;
    luot_xem: number;
    nguoi_moi: number;
    tb_phut_phien: number | null;
    trung_vi_phut_phien: number | null;
    tong_nguoi_dung: number;
  };
  theo_ngay: AccessDay[];
  /** [thứ: 0 = Thứ Hai][giờ 0–23] = số lượt truy cập bắt đầu */
  gio_cao_diem: number[][];
  nen_tang: NamedCount[];
  thiet_bi: NamedCount[];
  trinh_duyet: NamedCount[];
  he_dieu_hanh: NamedCount[];
  trang_xem_nhieu: { trang: string; so: number; nguoi: number }[];
  nguoi_dung_tich_cuc: {
    user_id: number;
    ho_va_ten: string;
    don_vi: string | null;
    so_phien: number;
    so_phut: number;
    so_trang: number;
    lan_cuoi: string;
    dang_truc_tuyen: boolean;
  }[];
}

export interface LoginRow {
  id: number;
  user_id: number | null;
  ho_va_ten: string | null;
  email: string | null;
  thanh_cong: boolean;
  ly_do: string | null;
  client: ClientKind;
  thiet_bi: DeviceKind | null;
  trinh_duyet: string | null;
  he_dieu_hanh: string | null;
  ip: string | null;
  created_at: string;
}

export interface SessionRow {
  id: number;
  user_id: number;
  ho_va_ten: string | null;
  email: string | null;
  client: ClientKind;
  thiet_bi: DeviceKind | null;
  trinh_duyet: string | null;
  he_dieu_hanh: string | null;
  ip: string | null;
  bat_dau: string;
  ket_thuc: string | null;
  dang_mo: boolean;
  so_phut: number;
  so_trang: number;
  trang_cuoi: string | null;
}

export interface ApiStat {
  api: string;
  so: number;
  loi: number;
  tb_ms: number;
  max_ms?: number;
}

export interface ServerStats {
  khoi_dong_luc: string;
  tong_yeu_cau: number;
  loi_4xx: number;
  loi_5xx: number;
  yeu_cau_60_phut: number;
  loi_60_phut: number;
  yeu_cau_24_gio: number;
  tb_ms: number | null;
  p95_ms: number | null;
  theo_phut: { luc: string; so: number; loi: number; tb_ms: number | null }[];
  cham_nhat: ApiStat[];
  goi_nhieu: ApiStat[];
  loi_gan_day: { luc: string; api: string; duong_dan: string; ma: number }[];
  ket_noi_socket: number;
  luu_tru: { tai_len: number; so_file: number; o_dia: { tong: number; trong: number } | null };
}

export interface AccessListQuery {
  page?: number;
  page_size?: number;
  q?: string;
  client?: ClientKind;
  ket_qua?: "ok" | "fail";
  user_id?: number;
  tu_ngay?: string;
  den_ngay?: string;
}

export const adminService = {
  listAdmins() {
    return request<AdminUser[]>({ method: "GET", url: "/admin/admins" });
  },
  addAdmin(userId: number) {
    return request<AdminUser>({ method: "PUT", url: `/admin/admins/${userId}` });
  },
  removeAdmin(userId: number) {
    return request<AdminUser>({ method: "DELETE", url: `/admin/admins/${userId}` });
  },
  setUnitHead(donViId: number, userId: number | null) {
    return request<DonVi>({ method: "PUT", url: `/admin/don-vi/${donViId}/head`, data: { user_id: userId } });
  },
  overview() {
    return request<AdminOverview>({ method: "GET", url: "/admin/overview" });
  },
  listUsers(params: { q?: string; don_vi_id?: number | "none"; trang_thai?: UserStatusFilter; page: number; page_size: number }) {
    return request<Paginated<ManagedUser>>({ method: "GET", url: "/admin/users", params });
  },
  updateUser(userId: number, data: { is_active?: boolean; don_vi_id?: number | null }) {
    return request<ManagedUser>({ method: "PATCH", url: `/admin/users/${userId}`, data });
  },
  listUnits() {
    return request<UnitRow[]>({ method: "GET", url: "/admin/don-vi" });
  },
  createUnit(ten_don_vi: string) {
    return request<UnitRow>({ method: "POST", url: "/admin/don-vi", data: { ten_don_vi } });
  },
  renameUnit(id: number, ten_don_vi: string) {
    return request<UnitRow>({ method: "PATCH", url: `/admin/don-vi/${id}`, data: { ten_don_vi } });
  },
  deleteUnit(id: number) {
    return request<{ id: number }>({ method: "DELETE", url: `/admin/don-vi/${id}` });
  },
  auditLogs(params: AuditLogQuery) {
    return request<AuditLogPage>({ method: "GET", url: "/admin/audit-logs", params });
  },
  /** Nhật ký hệ thống ra Excel theo đúng bộ lọc đang xem (thao tác này được ghi nhật ký và gửi cảnh báo). */
  exportAuditLogs(params: AuditLogQuery) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "" && k !== "page" && k !== "page_size") qs.set(k, String(v));
    });
    return downloadFile(`/admin/audit-logs/export?${qs.toString()}`, "NhatKyHeThong.xlsx");
  },
  securityOverview(limit = 300) {
    return request<SecurityOverview>({ method: "GET", url: "/admin/security", params: { limit } });
  },
  banIp(payload: { ip: string; hours?: number; reason?: string }) {
    return request<SecurityBan>({ method: "POST", url: "/admin/security/bans", data: payload });
  },
  unbanIp(ip: string) {
    return request<{ ip: string }>({ method: "DELETE", url: `/admin/security/bans/${encodeURIComponent(ip)}` });
  },
  opsSettings() {
    return request<OpsSettingsPayload>({ method: "GET", url: "/admin/security/settings" });
  },
  saveOpsSettings(values: Partial<OpsSettings>) {
    return request<OpsSettingsPayload>({ method: "PUT", url: "/admin/security/settings", data: { values } });
  },
  resetOpsSettings(names?: OpsSettingName[]) {
    return request<OpsSettingsPayload>({ method: "POST", url: "/admin/security/settings/reset", data: names ? { names } : {} });
  },
  pushStatus() {
    return request<PushStatus>({ method: "GET", url: "/admin/security/push" });
  },
  pushSubscribe(subscription: PushSubscriptionJSON) {
    return request<PushDevice>({ method: "POST", url: "/admin/security/push/subscriptions", data: { subscription } });
  },
  pushUnsubscribe(target: { endpoint: string } | { id: number }) {
    return request<{ removed: number }>({ method: "DELETE", url: "/admin/security/push/subscriptions", data: target });
  },
  pushTest() {
    return request<{ devices: number; ok: number; gone: number; error: number }>({
      method: "POST",
      url: "/admin/security/push/test",
    });
  },
  securityActivity(params: ActivityQuery) {
    return request<ActivityPage>({ method: "GET", url: "/admin/security/activity", params });
  },
  ackActivity(payload: { ids: string[] } | { all: true }) {
    return request<{ acked: number }>({ method: "POST", url: "/admin/security/activity/ack", data: payload });
  },
  ipStates(ips: string[]) {
    return request<{ your_ip: string; states: Record<string, IpState> }>({
      method: "GET",
      url: "/admin/security/ip-states",
      params: { ips: ips.join(",") },
    });
  },
  backups() {
    return request<BackupsOverview>({ method: "GET", url: "/admin/backups" });
  },
  runBackup() {
    return request<BackupStatus>({ method: "POST", url: "/admin/backups" });
  },
  /** Tải cả CSDL về máy — được ghi nhật ký và gửi thư cảnh báo. */
  downloadBackup(item: BackupItem) {
    return downloadFile(`/admin/backups/${encodeURIComponent(item.id)}`, item.name);
  },
  deleteBackup(id: string) {
    return request<{ id: string }>({ method: "DELETE", url: `/admin/backups/${encodeURIComponent(id)}` });
  },
  restoreBackup(id: string, confirm: string) {
    return request<BackupStatus>({
      method: "POST",
      url: `/admin/backups/${encodeURIComponent(id)}/restore`,
      data: { confirm },
    });
  },
  serverLogTail(name: string, params: { lines?: number; q?: string }) {
    return request<ServerLogTail>({
      method: "GET",
      url: `/admin/server-logs/${encodeURIComponent(name)}/tail`,
      params,
    });
  },
  downloadServerLog(name: string) {
    return downloadFile(`/admin/server-logs/${encodeURIComponent(name)}`, name);
  },
  invitationTemplate() {
    return request<InvitationTemplatePayload>({ method: "GET", url: "/admin/invitation-template" });
  },
  saveInvitationTemplate(data: Partial<InvitationTemplate>) {
    return request<InvitationTemplatePayload>({ method: "PUT", url: "/admin/invitation-template", data });
  },
  /** Xem thử mẫu (chưa cần lưu) trên cuộc họp mẫu → blob URL của PDF; nhớ revokeObjectURL khi đóng. */
  async previewInvitation(data: Partial<InvitationTemplate>) {
    const res = await apiClient.post("/admin/invitation-template/preview", data, {
      params: { format: "pdf" },
      responseType: "blob",
    });
    return window.URL.createObjectURL(res.data as Blob);
  },
  /** Tải giấy mời của cuộc họp (người điều hành: bản chung; người dự: bản riêng của mình). */
  downloadInvitation(meetingId: number, format: "docx" | "pdf") {
    return downloadFile(`/meetings/${meetingId}/invitation?format=${format}`, `giay-moi-hop-${meetingId}.${format}`);
  },
  accessSummary(days: number) {
    return request<AccessSummary>({ method: "GET", url: "/admin/access/summary", params: { days } });
  },
  accessServer() {
    return request<ServerStats>({ method: "GET", url: "/admin/access/server" });
  },
  accessLogins(params: AccessListQuery) {
    return request<Paginated<LoginRow>>({ method: "GET", url: "/admin/access/logins", params });
  },
  accessSessions(params: AccessListQuery) {
    return request<Paginated<SessionRow>>({ method: "GET", url: "/admin/access/sessions", params });
  },
  /** Nhật ký xử lý của một phiên họp (Chủ trì, Thư ký, Hỗ trợ điều hành, quản trị viên). */
  meetingAuditLogs(meetingId: number, params: AuditLogQuery) {
    return request<AuditLogPage>({ method: "GET", url: `/meetings/${meetingId}/audit-logs`, params });
  },
};
