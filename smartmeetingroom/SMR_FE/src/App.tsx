import { useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";

import { onAuthBroadcast, useAuthStore } from "@/app/authStore";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { AppLayout } from "@/components/layout/AppLayout";
import { ProtectedRoute } from "@/components/layout/ProtectedRoute";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/hooks/useAuth";
import { useNewVersion } from "@/hooks/useNewVersion";
import { DashboardPage } from "@/pages/DashboardPage";
import { LoginPage } from "@/pages/auth/LoginPage";
import { CreateMeetingPage } from "@/pages/meetings/CreateMeetingPage";
import { MeetingDetailPage } from "@/pages/meetings/MeetingDetailPage";
import { MeetingCallPage } from "@/pages/meetings/MeetingCallPage";
import { MeetingListPage } from "@/pages/meetings/MeetingListPage";
import { MinutesEditorPage } from "@/pages/meetings/MinutesEditorPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { NotificationsPage } from "@/pages/notifications/NotificationsPage";
import { AdminAccessPage } from "@/pages/admin/AdminAccessPage";
import { AdminInvitationPage } from "@/pages/admin/AdminInvitationPage";
import { AdminLogsPage } from "@/pages/admin/AdminLogsPage";
import { AdminOverviewPage } from "@/pages/admin/AdminOverviewPage";
import { AdminBackupsPage } from "@/pages/admin/AdminBackupsPage";
import { AdminSecurityPage } from "@/pages/admin/AdminSecurityPage";
import { AdminUnitsPage } from "@/pages/admin/AdminUnitsPage";
import { AdminUsersPage } from "@/pages/admin/AdminUsersPage";
import { RoomsPage } from "@/pages/rooms/RoomsPage";
import { OpinionPollDetailPage } from "@/pages/opinionPolls/OpinionPollDetailPage";
import { OpinionPollListPage } from "@/pages/opinionPolls/OpinionPollListPage";
import { TasksPage } from "@/pages/tasks/TasksPage";
import { PersonalDocsPage } from "@/pages/personalDocs/PersonalDocsPage";
import { connectSocket, disconnectSocket, reportPresence } from "@/services/socketClient";

function App() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const { isAuthenticated } = useAuth();
  useNewVersion();

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Cookie phiên dùng chung MỌI tab cùng trình duyệt. Tab khác đăng nhập tài khoản khác (hoặc đăng xuất) thì tab
  // này không được tiếp tục hiển thị tên/dữ liệu của người cũ mà gửi request bằng phiên của người mới — tải lại
  // để khớp với tài khoản thật đang đăng nhập.
  useEffect(
    () =>
      onAuthBroadcast((msg) => {
        const { user, isInitializing } = useAuthStore.getState();
        if (isInitializing) return;
        const next = msg.type === "login" ? msg.uid : null;
        if ((user?.id ?? null) !== next) window.location.reload();
      }),
    [],
  );

  useEffect(() => {
    if (isAuthenticated) {
      connectSocket();
    } else {
      disconnectSocket();
    }
  }, [isAuthenticated]);

  // Báo máy chủ đang ở trang nào (trang Truy cập của quản trị). Chỉ gửi đường dẫn + tab, không gửi tham số khác.
  const { pathname, search } = useLocation();
  const tab = new URLSearchParams(search).get("tab");
  const page = tab ? `${pathname}?tab=${tab}` : pathname;
  useEffect(() => {
    if (isAuthenticated) reportPresence(page);
  }, [isAuthenticated, page]);
  useEffect(() => {
    if (!isAuthenticated) return;
    const onVisibility = () => reportPresence();
    document.addEventListener("visibilitychange", onVisibility);
    // nhịp 4 phút: máy chủ biết phiên còn sống (nếu máy chủ khởi động lại, giờ kết thúc phiên vẫn sát thực tế)
    const beat = window.setInterval(() => reportPresence(), 4 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(beat);
    };
  }, [isAuthenticated]);

  return (
    <Routes>
      <Route path={ROUTES.LOGIN} element={<LoginPage />} />

      <Route element={<ProtectedRoute />}>
        {/* phòng nghe gọn cho điện thoại (app nhúng vào WebView) — không khung web, không phòng 3D */}
        <Route path="/meetings/:id/call" element={<MeetingCallPage />} />
        <Route element={<AppLayout />}>
          <Route path={ROUTES.DASHBOARD} element={<DashboardPage />} />
          <Route path={ROUTES.MEETINGS} element={<MeetingListPage />} />
          <Route path={ROUTES.MEETING_CREATE} element={<CreateMeetingPage />} />
          <Route path="/meetings/:id" element={<MeetingDetailPage />} />
          <Route path="/meetings/:id/minutes-editor" element={<MinutesEditorPage />} />
          <Route path={ROUTES.ROOMS} element={<RoomsPage />} />
          <Route path={ROUTES.OPINION_POLLS} element={<OpinionPollListPage />} />
          <Route path="/opinion-polls/:id" element={<OpinionPollDetailPage />} />
          <Route path={ROUTES.NOTIFICATIONS} element={<NotificationsPage />} />
          <Route path={ROUTES.TASKS} element={<TasksPage />} />
          <Route path={ROUTES.MY_DOCUMENTS} element={<PersonalDocsPage />} />
        </Route>
        {/* Khu quản trị: header chung, menu riêng (AdminLayout tự chặn người không phải quản trị viên) */}
        <Route element={<AdminLayout />}>
          <Route path={ROUTES.ADMIN} element={<AdminOverviewPage />} />
          <Route path={ROUTES.ADMIN_USERS} element={<AdminUsersPage />} />
          <Route path={ROUTES.ADMIN_UNITS} element={<AdminUnitsPage />} />
          <Route path={ROUTES.ADMIN_ROOMS} element={<RoomsPage />} />
          <Route path={ROUTES.ADMIN_INVITATION} element={<AdminInvitationPage />} />
          <Route path={ROUTES.ADMIN_LOGS} element={<AdminLogsPage />} />
          <Route path={ROUTES.ADMIN_ACCESS} element={<AdminAccessPage />} />
          <Route path={ROUTES.ADMIN_SECURITY} element={<AdminSecurityPage />} />
          <Route path={ROUTES.ADMIN_BACKUPS} element={<AdminBackupsPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export default App;
