/**
 * Nội dung hướng dẫn từng màn. `target` là id đã gắn bằng guideTarget(...) trong màn hình; bỏ trống = thẻ giải
 * thích nằm giữa màn, không khoanh chỗ nào. `scroll` = id ScrollView (useGuideScroll) để cuộn tới chỗ đó trước.
 * Màn hình không có chỗ nào (vd không phải Thư ký, cuộc họp chưa diễn ra) thì bước đó tự bỏ qua.
 */
export interface GuideStep {
  target?: string;
  scroll?: string;
  title: string;
  body: string;
}
export interface GuideDef {
  id: string;
  steps: GuideStep[];
}

const HELP = (screen: string): GuideStep => ({
  target: `${screen}.help`,
  title: 'Xem lại hướng dẫn',
  body: 'Hướng dẫn chỉ tự hiện lần đầu. Sau này quên cách dùng thì bấm dấu hỏi này để xem lại.',
});

export const APP_GUIDES: Record<string, GuideDef> = {
  home: {
    id: 'home',
    steps: [
      {
        title: 'Xem nhanh cách dùng app',
        body: 'Chừng nửa phút thôi. Bấm Tiếp theo để xem từng phần, hoặc Bỏ qua nếu bạn đã quen.',
      },
      {
        target: 'home.search',
        title: 'Tìm cuộc họp',
        body: 'Gõ tên cuộc họp hoặc tên phòng để tìm nhanh.',
      },
      {
        target: 'home.modes',
        title: 'Sắp tới và Đã qua',
        body: 'Cuộc họp được xếp theo ngày. Chấm đỏ cạnh chữ Sắp tới nghĩa là đang có cuộc họp diễn ra.',
      },
      {
        target: 'home.create',
        title: 'Tạo cuộc họp',
        body: 'Tạo nhanh cuộc họp ngay trên điện thoại: tên, giờ họp, phòng và người tham dự.',
      },
      {
        target: 'tab.tasks',
        title: 'Công việc',
        body: 'Việc được giao cho bạn sau mỗi cuộc họp. Con số trên biểu tượng là số việc chưa xong, chuyển màu đỏ khi có việc quá hạn.',
      },
      {
        target: 'tab.rooms',
        title: 'Phòng họp',
        body: 'Lịch và tình trạng các phòng họp. Mục này chỉ hiện với người quản lý phòng.',
      },
      {
        target: 'tab.notifications',
        title: 'Thông báo',
        body: 'Thư mời họp, tài liệu cần duyệt, biên bản mới hay việc được giao đều báo ở đây.',
      },
      {
        target: 'tab.profile',
        title: 'Cá nhân',
        body: 'Thông tin của bạn, Tài liệu của tôi, Lấy ý kiến và phần cài đặt app.',
      },
      HELP('home'),
    ],
  },

  meeting: {
    id: 'meeting',
    steps: [
      {
        target: 'meeting.overview',
        scroll: 'meeting',
        title: 'Thông tin cuộc họp',
        body: 'Tình trạng cuộc họp, giờ họp, phòng họp và người chủ trì.',
      },
      {
        target: 'meeting.start',
        scroll: 'meeting',
        title: 'Bắt đầu cuộc họp',
        body: 'Đến giờ thì Chủ trì hoặc Thư ký bấm đây để mở cuộc họp cho mọi người vào.',
      },
      {
        target: 'meeting.join',
        scroll: 'meeting',
        title: 'Vào họp',
        body: 'Cuộc họp đang diễn ra thì bấm Vào họp để vào phòng họp 3D, nghe và nói trực tuyến.',
      },
      {
        target: 'meeting.tabs',
        scroll: 'meeting',
        title: 'Các mục của cuộc họp',
        body: 'Vuốt ngang để chọn Tài liệu, Thành viên, Phát biểu, Biểu quyết, Biên bản, Công việc và các mục khác.',
      },
      {
        target: 'meeting.qr',
        title: 'Điểm danh bằng mã QR',
        body: 'Người dự bấm đây để mở thẻ QR của mình cho Thư ký quét. Nếu bạn là Thư ký, nút này mở màn quét thẻ.',
      },
      {
        target: 'meeting.support',
        title: 'Cần hỗ trợ',
        body: 'Micro, máy chiếu hay mạng gặp trục trặc thì bấm đây để báo bộ phận hỗ trợ đến giúp.',
      },
      HELP('meeting'),
    ],
  },

  tasks: {
    id: 'tasks',
    steps: [
      {
        target: 'tasks.scopes',
        title: 'Việc của tôi và việc tôi theo dõi',
        body: 'Nếu bạn chủ trì hay làm thư ký, chuyển sang Tôi theo dõi để xem việc đã giao cho người khác.',
      },
      {
        target: 'tasks.tabs',
        title: 'Cần làm và Hoàn thành',
        body: 'Việc chưa xong nằm ở Cần làm. Bấm vào một việc để xem nội dung, đổi trạng thái hoặc gửi ảnh minh chứng.',
      },
      HELP('tasks'),
    ],
  },

  profile: {
    id: 'profile',
    steps: [
      {
        target: 'profile.card',
        scroll: 'profile',
        title: 'Thông tin của bạn',
        body: 'Tên, email và đơn vị. Đơn vị chưa đúng thì bấm vào để đổi.',
      },
      {
        target: 'profile.tools',
        scroll: 'profile',
        title: 'Tiện ích',
        body: 'Lấy ý kiến là các phiếu xin ý kiến ngoài cuộc họp. Tài liệu của tôi là kho tài liệu riêng, đưa vào cuộc họp được khi cần.',
      },
      {
        target: 'profile.settings',
        scroll: 'profile',
        title: 'Cài đặt app',
        body: 'Bật hoặc tắt rung khi chạm, cập nhật tức thì và thông báo đẩy trên máy này.',
      },
      HELP('profile'),
    ],
  },

  'my-documents': {
    id: 'my-documents',
    steps: [
      {
        target: 'my-documents.upload',
        title: 'Tải tài liệu lên',
        body: 'Chọn file trong điện thoại để cất vào kho. Kho này chỉ mình bạn xem được.',
      },
      {
        target: 'my-documents.search',
        title: 'Tìm nhanh',
        body: 'Gõ một phần tên để lọc. Bên dưới là dung lượng kho đã dùng.',
      },
      {
        target: 'my-documents.list',
        title: 'Tài liệu đã lưu',
        body: 'Chạm để xem. Giữ lâu hoặc bấm dấu ba chấm để đổi tên, mở bằng app khác hay xoá. Thư ký có thể đưa tài liệu trong kho vào cuộc họp ở mục Tài liệu.',
      },
      HELP('my-documents'),
    ],
  },

  polls: {
    id: 'polls',
    steps: [
      {
        target: 'polls.filters',
        title: 'Cần trả lời và Tất cả',
        body: 'Mặc định chỉ hiện phiếu đang chờ bạn. Chuyển sang Tất cả để xem cả những phiếu đã trả lời.',
      },
      {
        target: 'polls.list',
        title: 'Phiếu lấy ý kiến',
        body: 'Chạm vào một phiếu để xem nội dung và trả lời.',
      },
      HELP('polls'),
    ],
  },
};
