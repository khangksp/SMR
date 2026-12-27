/**
 * Nội dung HƯỚNG DẪN TỪNG BƯỚC cho từng trang (nút "?" trên thanh đầu trang).
 *
 * Mỗi bước khoanh sáng một chỗ trên trang và giải thích bằng văn nói, ngắn. Chỗ cần khoanh tìm bằng bộ chọn CSS
 * (`sel`), thêm `text` khi cần lọc theo chữ trên nút. Bước nào không tìm thấy chỗ của nó (không có quyền, tab chưa
 * mở…) thì tự bỏ qua — nên cứ liệt kê đủ, người dùng nào thấy gì thì được hướng dẫn cái đó.
 */

export interface GuideStep {
  sel: string;
  /** Chỉ lấy phần tử có chữ này (không phân biệt hoa thường). */
  text?: string;
  title: string;
  body: string;
  placement?: "top" | "bottom" | "left" | "right" | "topLeft" | "bottomLeft" | "bottomRight" | "leftTop" | "rightTop";
}

export interface Guide {
  id: string;
  /** Tên hiện trên nút / tiêu đề. */
  name: string;
  match: (pathname: string, search: URLSearchParams) => boolean;
  steps: GuideStep[];
}

const menu = (path: string) => `.app-sider [data-menu-id$="-${path}"]`;

/** Bước chung về thanh đầu trang — gắn vào cuối hướng dẫn trang Tổng quan. */
const HEADER_STEPS: GuideStep[] = [
  {
    sel: '[data-tour="bell"]',
    title: "Thông báo",
    body: "Thư mời, tài liệu chờ duyệt, biên bản mới hay việc được giao đều báo ở chuông này. Bấm lần nữa là quay lại đúng chỗ đang xem.",
    placement: "bottomRight",
  },
  {
    sel: '[data-tour="user"]',
    title: "Tài khoản",
    body: "Xem thông tin cá nhân, chức vụ, đơn vị và đăng xuất ở đây.",
    placement: "bottomRight",
  },
  {
    sel: '[data-tour="help"]',
    title: "Xem lại hướng dẫn",
    body: "Hướng dẫn chỉ tự hiện lần đầu. Sau này quên cách dùng trang nào thì mở trang đó rồi bấm dấu hỏi này.",
    placement: "bottom",
  },
];

export const GUIDES: Guide[] = [
  {
    id: "tong-quan",
    name: "Tổng quan",
    match: (p) => p === "/",
    steps: [
      {
        sel: ".app-sider",
        title: "Menu chính",
        body: "Mọi chức năng đều nằm ở menu bên trái. Nút ba gạch ở góc trên dùng để thu gọn hoặc mở rộng menu.",
        placement: "right",
      },
      {
        sel: menu("/meetings"),
        title: "Cuộc họp",
        body: "Danh sách các cuộc họp của bạn, xem dạng bảng hoặc theo lịch tuần. Thư ký tạo cuộc họp mới ở đây.",
        placement: "right",
      },
      {
        sel: menu("/tasks"),
        title: "Công việc",
        body: "Những việc được giao sau cuộc họp, kèm hạn chót và tiến độ. Con số đỏ là số việc đang chờ bạn.",
        placement: "right",
      },
      {
        sel: menu("/opinion-polls"),
        title: "Lấy ý kiến",
        body: "Có việc chỉ cần hỏi ý kiến mà không cần họp thì tạo phiếu ở đây, kết quả tự tổng hợp.",
        placement: "right",
      },
      {
        sel: menu("/my-documents"),
        title: "Tài liệu của tôi",
        body: "Kho tài liệu riêng của bạn. Thư ký để sẵn quy chế, kế hoạch ở đây, khi cần thì đưa thẳng vào cuộc họp.",
        placement: "right",
      },
      {
        sel: menu("/rooms"),
        title: "Quản lý phòng",
        body: "Thông tin các phòng họp, sơ đồ chỗ ngồi và lịch sử dụng phòng.",
        placement: "right",
      },
      {
        sel: menu("/admin"),
        title: "Quản trị",
        body: "Khu dành cho quản trị viên: tài khoản, đơn vị, phòng họp, mẫu thư mời và nhật ký hệ thống.",
        placement: "right",
      },
      ...HEADER_STEPS,
    ],
  },
  {
    id: "danh-sach-cuoc-hop",
    name: "Danh sách cuộc họp",
    match: (p) => p === "/meetings",
    steps: [
      {
        sel: "button",
        text: "Tạo cuộc họp",
        title: "Tạo cuộc họp",
        body: "Thư ký bấm vào đây để tạo một cuộc họp mới: đặt tên, chọn giờ, chọn phòng và mời người tham dự.",
        placement: "bottomRight",
      },
      {
        sel: '[data-tour="meetings-view"]',
        title: "Bảng hoặc lịch tuần",
        body: "Chuyển qua lại giữa dạng bảng và dạng lịch tuần. Lịch tuần giúp nhìn nhanh tuần này họp những gì.",
        placement: "bottom",
      },
      {
        sel: '[data-tour="meetings-filter"]',
        title: "Tìm và lọc",
        body: "Gõ tên cuộc họp để tìm, hoặc lọc theo trạng thái như đang chuẩn bị, đã lên lịch, đang diễn ra.",
        placement: "bottom",
      },
      {
        sel: '[data-tour="meetings-list"] .ant-table-tbody > tr:not(.ant-table-placeholder)',
        title: "Mở một cuộc họp",
        body: "Bấm vào một dòng để xem chi tiết: tài liệu, người tham dự, điểm danh, biên bản và công việc.",
        placement: "bottom",
      },
    ],
  },
  {
    id: "tao-cuoc-hop",
    name: "Tạo cuộc họp",
    match: (p) => p === "/meetings/new",
    steps: [
      {
        sel: ".ant-form-item:has(#tieu_de)",
        title: "Tên cuộc họp",
        body: "Đặt tên ngắn gọn, đúng nội dung. Tên này hiện trong thư mời và biên bản.",
        placement: "bottom",
      },
      {
        sel: ".ant-form-item:has(#thoi_gian_bat_dau)",
        title: "Giờ họp",
        body: "Bấm chọn ngày rồi chọn giờ, phút là xong, không cần bấm OK. Hạn nộp và hạn duyệt tài liệu được tính sẵn theo giờ này.",
        placement: "bottom",
      },
      {
        sel: ".ant-form-item:has(#room_id)",
        title: "Phòng họp",
        body: "Hệ thống cho biết phòng nào còn trống trong khung giờ đã chọn, phòng bận thì không chọn được.",
        placement: "bottom",
      },
      {
        sel: ".ant-form-item:has(#loai_cuoc_hop)",
        title: "Loại cuộc họp",
        body: "Chọn có biểu quyết nếu cuộc họp cần bỏ phiếu thông qua.",
        placement: "bottom",
      },
      {
        sel: ".ant-form-item:has(#tai_lieu)",
        title: "Tài liệu họp",
        body: "Có tài liệu thì thư mời chỉ gửi đi sau khi tài liệu được duyệt xong. Không có tài liệu thì thư mời gửi ngay khi tạo.",
        placement: "bottom",
      },
      {
        sel: ".ant-form-item:has(#don_vi_tham_van_user_ids)",
        title: "Đơn vị tham vấn",
        body: "Người hoặc đơn vị được mời góp ý tài liệu trước khi Chủ trì chốt. Có thể bỏ trống.",
        placement: "top",
      },
      {
        sel: ".tour-participants",
        title: "Người tham dự",
        body: "Tìm theo tên hoặc email để thêm người. Bấm ngôi sao cạnh một người để chọn Chủ trì, bấm cây bút để giao vai Thư ký.",
        placement: "top",
      },
      {
        sel: "button[type=submit]",
        text: "Tạo cuộc họp",
        title: "Tạo",
        body: "Kiểm tra lại rồi bấm Tạo cuộc họp. Cuộc họp bắt đầu ở bước chuẩn bị tài liệu.",
        placement: "top",
      },
    ],
  },
  {
    id: "trong-cuoc-hop",
    name: "Trong cuộc họp",
    match: (p, q) => /^\/meetings\/\d+$/.test(p) && q.get("tab") === "in-meeting",
    steps: [
      {
        sel: ".meeting-stage",
        title: "Phòng họp 3D",
        body: "Ai đã điểm danh sẽ ngồi đúng ghế của mình. Người đang nói có ghế sáng lên, cả phòng quay về phía người đó. Kéo chuột để xoay, lăn chuột để phóng to.",
        placement: "right",
      },
      {
        sel: '[data-tour="stage-controls"]',
        title: "Mic, chia sẻ, phát biểu",
        body: "Bấm Phát biểu để xin nói. Chủ trì hoặc Thư ký đồng ý và tới lượt bạn thì nút mic, chia sẻ màn hình mới hiện ra; nói xong bấm Nói xong. Màn hình chia sẻ chiếu lên TV trong phòng, bấm vào TV để xem lớn.",
        placement: "top",
      },
      {
        sel: '.meeting-stage [aria-label="Tài liệu"]',
        title: "Kẹp tài liệu",
        body: "Mở tài liệu của cuộc họp ngay trong phòng, lật từng trang để cùng theo dõi.",
        placement: "right",
      },
      {
        sel: ".stage-panel",
        title: "Mọi người và lượt phát biểu",
        body: "Danh sách người dự, ai đang bật mic. Thẻ Phát biểu là hàng chờ, Chủ trì hoặc Thư ký bấm Cho phép để mời người nói, bấm Đã xong để chuyển sang người kế tiếp.",
        placement: "left",
      },
    ],
  },
  {
    id: "chi-tiet-cuoc-hop",
    name: "Chi tiết cuộc họp",
    match: (p, q) => /^\/meetings\/\d+$/.test(p) && q.get("tab") !== "in-meeting",
    steps: [
      {
        sel: ".tour-meeting-actions",
        title: "Thao tác",
        body: "Thư ký và Chủ trì điều hành cuộc họp ở đây: bắt đầu, kết thúc, chỉnh sửa, nhân bản hay tải giấy mời.",
        placement: "bottomRight",
      },
      {
        sel: '.ant-tabs-tab[data-node-key="documents"]',
        title: "Tài liệu",
        body: "Thư ký tải tài liệu lên hoặc lấy từ kho của mình, gửi Chủ trì duyệt. Tài liệu được duyệt xong thì thư mời tự gửi đi.",
        placement: "bottom",
      },
      {
        sel: '.ant-tabs-tab[data-node-key="attendance"]',
        title: "Điểm danh",
        body: "Thư ký quét mã trong thẻ điểm danh của từng người, hoặc điểm danh giúp. Sĩ số cập nhật ngay.",
        placement: "bottom",
      },
      {
        sel: '.ant-tabs-tab[data-node-key="seating"]',
        title: "Sơ đồ chỗ ngồi",
        body: "Xem ai ngồi ghế nào, dạng sơ đồ phẳng hoặc phòng 3D.",
        placement: "bottom",
      },
      {
        sel: '.ant-tabs-tab[data-node-key="in-meeting"]',
        title: "Vào phòng họp",
        body: "Khi cuộc họp đang diễn ra, mở thẻ này để vào phòng: nghe mọi người nói, xem chia sẻ màn hình và đăng ký phát biểu.",
        placement: "bottom",
      },
      {
        sel: '.ant-tabs-tab[data-node-key="minutes"]',
        title: "Biên bản",
        body: "Họp xong, Thư ký soạn biên bản từ bản nháp AI viết sẵn rồi gửi Chủ trì duyệt.",
        placement: "bottom",
      },
      {
        sel: '.ant-tabs-tab[data-node-key="tasks"]',
        title: "Công việc",
        body: "Những việc được giao từ cuộc họp này, ai làm, hạn bao giờ và đã làm tới đâu.",
        placement: "bottom",
      },
    ],
  },
  {
    id: "cong-viec",
    name: "Công việc",
    match: (p) => p === "/tasks",
    steps: [
      {
        sel: ".tkp-head",
        title: "Tiến độ của bạn",
        body: "Vòng tròn cho biết bạn đã xong bao nhiêu việc, bên cạnh là số việc còn lại và số việc quá hạn.",
        placement: "bottom",
      },
      {
        sel: ".tkp-head .ant-segmented",
        title: "Việc của tôi và việc tôi theo dõi",
        body: "Nếu bạn chủ trì hay làm thư ký, chuyển sang Tôi theo dõi để xem việc đã giao cho người khác.",
        placement: "bottomRight",
      },
      {
        sel: ".tkp-meet",
        title: "Việc theo từng cuộc họp",
        body: "Mỗi thẻ là một cuộc họp, số ở góc phải là số việc còn phải làm. Bấm vào thẻ để xem các việc của cuộc họp đó.",
        placement: "bottom",
      },
      {
        sel: ".tk-board .tk-card",
        title: "Bảng công việc",
        body: "Mỗi thẻ là một việc, nằm ở cột Chưa làm, Đang làm hoặc Hoàn thành. Kéo thẻ sang cột khác để đổi trạng thái, bấm vào thẻ để xem nội dung và người cùng làm.",
        placement: "bottom",
      },
    ],
  },
  {
    id: "lay-y-kien",
    name: "Lấy ý kiến",
    match: (p) => p === "/opinion-polls",
    steps: [
      {
        sel: "button",
        text: "Tạo nội dung lấy ý kiến",
        title: "Tạo nội dung lấy ý kiến",
        body: "Soạn câu hỏi, đính kèm tài liệu, chọn người cần cho ý kiến và hạn trả lời. Không cần mở cuộc họp.",
        placement: "bottomRight",
      },
      {
        sel: ".ant-card-head .ant-segmented",
        title: "Cần tôi trả lời",
        body: "Mặc định chỉ hiện những nội dung đang chờ bạn. Chuyển sang Tất cả hoặc Tôi tạo để xem những cái khác.",
        placement: "bottom",
      },
      {
        sel: ".ant-card .ant-table-tbody > tr > td:first-child",
        title: "Danh sách",
        body: "Bấm vào một dòng để trả lời hoặc xem kết quả.",
        placement: "bottom",
      },
    ],
  },
  {
    id: "tai-lieu-cua-toi",
    name: "Tài liệu của tôi",
    match: (p) => p === "/my-documents",
    steps: [
      {
        sel: "button, .ant-upload-drag",
        text: "tài liệu",
        title: "Thêm tài liệu vào kho",
        body: "Chọn một hay nhiều file từ máy. Kho này chỉ mình bạn xem được.",
        placement: "bottom",
      },
      {
        sel: ".ant-card .ant-input-search",
        title: "Tìm nhanh",
        body: "Gõ một phần tên để lọc. Bên phải là dung lượng kho đã dùng.",
        placement: "bottom",
      },
      {
        sel: ".ant-card .ant-table",
        title: "Tài liệu đã lưu",
        body: "Bấm vào tên để đổi tên, dùng các nút bên phải để xem, tải về hoặc xoá. Ở thẻ Tài liệu của cuộc họp, Thư ký bấm Từ kho của tôi để đưa file vào cuộc họp.",
        placement: "top",
      },
    ],
  },
  {
    id: "quan-tri",
    name: "Trang quản trị",
    match: (p) => p === "/admin",
    steps: [
      {
        sel: '.app-sider [data-menu-id$="-back"]',
        title: "Về trang chính",
        body: "Trang quản trị có menu riêng. Muốn quay lại họp, xem việc như bình thường thì bấm đây.",
        placement: "right",
      },
      {
        sel: menu("/admin/access"),
        title: "Truy cập",
        body: "Ai đang trực tuyến, lượt đăng nhập, các phiên đang mở và tình trạng máy chủ.",
        placement: "right",
      },
      {
        sel: menu("/admin/users"),
        title: "Người dùng",
        body: "Thêm, sửa, khoá tài khoản, gán đơn vị và quyền quản trị.",
        placement: "right",
      },
      {
        sel: menu("/admin/units"),
        title: "Đơn vị",
        body: "Danh sách khoa, phòng ban. Đơn vị còn người thì phải chuyển người đi trước khi xoá.",
        placement: "right",
      },
      {
        sel: menu("/admin/rooms"),
        title: "Phòng họp",
        body: "Khai báo phòng họp, sức chứa và thiết bị trong phòng.",
        placement: "right",
      },
      {
        sel: menu("/admin/invitation"),
        title: "Mẫu thư mời",
        body: "Sửa phần đầu, nội dung, người ký của giấy mời và thư điện tử mời họp, xem trước ngay bên cạnh.",
        placement: "right",
      },
      {
        sel: menu("/admin/logs"),
        title: "Nhật ký hệ thống",
        body: "Ghi lại ai đã làm gì, lúc nào, để tra lại khi cần. Tải về được dạng Excel.",
        placement: "right",
      },
      {
        sel: menu("/admin/security"),
        title: "Bảo mật",
        body: "Xem ai đang làm gì, ở trang nào. Dòng tô vàng là việc cần để mắt (hệ thống vừa tự chặn một IP, có người dò quét, có thao tác nhạy cảm); xem xong bấm Đã xem. Thấy lạ thì bấm Chặn ngay trên dòng đó, chặn nhầm thì Gỡ chặn.",
        placement: "right",
      },
      {
        sel: menu("/admin/backups"),
        title: "Sao lưu",
        body: "Cơ sở dữ liệu được tự sao lưu mỗi ngày. Ở đây có thể chọn giờ sao lưu, sao lưu ngay, tải về, khôi phục khi có sự cố, và xem nhật ký truy cập máy chủ web.",
        placement: "right",
      },
    ],
  },
];

export function findGuide(pathname: string, search: string): Guide | undefined {
  const q = new URLSearchParams(search);
  return GUIDES.find((g) => g.match(pathname, q));
}
