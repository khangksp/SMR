// Bảng màu thương hiệu — đỏ BDU #AD171C làm gốc (đo trực tiếp trên UI reference cds.bdu.edu.vn/bctm).
// Quy ước: header đỏ đậm; sidebar NỀN TRẮNG (đổi từ đỏ-cam trước đây — đỏ trên đỏ khó đọc, icon
// không nổi) với mục đang chọn tô đỏ nhạt + chữ đỏ; vùng nội dung xám rất nhạt để card trắng nổi.
export const BRAND_COLORS = {
  primary: "#AD171C", // đỏ BDU — nút chính, link, mục menu đang chọn
  primaryDark: "#8E1216", // hover/active của nút chính
  primaryLight: "#C42328",
  primarySoft: "#FDECEC", // nền đỏ rất nhạt: mục menu đang chọn, tag, highlight
  primarySoftBorder: "#F5C6C8",
  headerBg: "#AD171C", // thanh header trên cùng
  headerBgDark: "#8E1216", // gradient cuối header / dải login
  siderBg: "#FFFFFF",
  siderBorder: "#EDE9E9",
  siderItemColor: "#3F3F46",
  siderHoverBg: "#FAF5F5",
  siderActiveBg: "#FDECEC",
  contentBg: "#F5F5F7", // nền vùng nội dung
  cardBorder: "#ECECEF", // viền card trắng
  headerActionBg: "rgba(255, 255, 255, 0.14)", // nút chuông / pill người dùng trên nền đỏ
  headerActionHoverBg: "rgba(255, 255, 255, 0.24)",
  headerActionBorder: "rgba(255, 255, 255, 0.28)",
  // giữ tên cũ để không phải sửa nơi khác đang dùng
  userPillBg: "rgba(255, 255, 255, 0.14)",
  userPillHoverBg: "rgba(255, 255, 255, 0.24)",
} as const;
