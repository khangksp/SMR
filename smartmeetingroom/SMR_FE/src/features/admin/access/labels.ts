/** Tên dễ đọc cho đường dẫn trang (web) / màn hình (app) mà máy chủ gộp lại, vd "/meetings/:id?tab=documents". */

const PAGES: Record<string, string> = {
  "/": "Trang chủ",
  "/login": "Đăng nhập",
  "/meetings": "Danh sách cuộc họp",
  "/meetings/new": "Tạo cuộc họp",
  "/meetings/:id": "Cuộc họp",
  "/meetings/:id/minutes-editor": "Soạn biên bản",
  "/meetings/:id/call": "Phòng họp trên điện thoại",
  "/rooms": "Phòng họp",
  "/opinion-polls": "Lấy ý kiến",
  "/opinion-polls/:id": "Phiếu lấy ý kiến",
  "/notifications": "Thông báo",
  "/tasks": "Công việc",
  "/my-documents": "Tài liệu của tôi",
  "/admin": "Quản trị · Tổng quan",
  "/admin/users": "Quản trị · Người dùng",
  "/admin/units": "Quản trị · Đơn vị",
  "/admin/rooms": "Quản trị · Phòng họp",
  "/admin/invitation": "Quản trị · Mẫu thư mời",
  "/admin/logs": "Quản trị · Nhật ký",
  "/admin/access": "Quản trị · Truy cập",
  "/admin/security": "Quản trị · Bảo mật",
  "/admin/backups": "Quản trị · Sao lưu",
  // màn hình của app
  "/home": "Trang chủ (app)",
  "/profile": "Cá nhân (app)",
  "/meeting/:id": "Cuộc họp (app)",
  "/minutes/:id": "Biên bản (app)",
  "/polls": "Lấy ý kiến (app)",
  "/polls/:id": "Phiếu lấy ý kiến (app)",
};

const MEETING_TABS: Record<string, string> = {
  overview: "Tổng quan",
  documents: "Tài liệu",
  attendance: "Điểm danh",
  seating: "Sơ đồ chỗ ngồi",
  "in-meeting": "Trong cuộc họp",
  voting: "Biểu quyết",
  recordings: "Ghi âm",
  support: "Hỗ trợ",
  notes: "Ghi chú",
  opinions: "Ý kiến",
  minutes: "Biên bản",
  tasks: "Công việc",
  ai: "AI Meeting",
  log: "Nhật ký",
};

/** "/meetings/84?tab=documents" hoặc "/meetings/:id?tab=documents" → "Cuộc họp › Tài liệu". */
export function pageLabel(path: string | null | undefined) {
  if (!path) return "—";
  const [base, query = ""] = path.split("?");
  const key = (base.replace(/\/\d+(?=\/|$)/g, "/:id").replace(/\/$/, "") || "/") as string;
  // ?tab= chỉ đặt tên theo thẻ của trang cuộc họp; trang khác (vd Quản trị → Bảo mật ?tab=bans) bỏ qua
  const tab = key.startsWith("/meetings/:id") ? new URLSearchParams(query).get("tab") : null;
  const name = PAGES[key] ?? key;
  return tab ? `${name} › ${MEETING_TABS[tab] ?? tab}` : name;
}

export const DEVICE_LABEL: Record<string, string> = { desktop: "Máy tính", phone: "Điện thoại", tablet: "Máy tính bảng" };
export const CLIENT_LABEL: Record<string, string> = { web: "Web", app: "App" };

/** "5 phút", "1 giờ 20 phút", "2 ngày 3 giờ". */
export function formatMinutes(min: number | null | undefined) {
  if (min === null || min === undefined) return "—";
  if (min < 1) return "< 1 phút";
  const m = Math.round(min);
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} giờ ${m % 60} phút` : `${h} giờ`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} ngày ${h % 24} giờ` : `${d} ngày`;
}

export function formatBytesShort(n: number) {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, "")} ${units[i]}`;
}
