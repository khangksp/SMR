import { useEffect, useState, type ReactNode } from "react";
import { AudioOutlined, CheckSquareOutlined, FileProtectOutlined, TeamOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import "dayjs/locale/vi";

import { BrandMark } from "@/components/common/BrandMark";
import { DotGrid } from "@/components/common/DotGrid";

dayjs.locale("vi");

interface AuthShellProps {
  children: ReactNode;
}

const FEATURES = [
  { icon: <TeamOutlined />, label: "Điều hành phiên họp" },
  { icon: <CheckSquareOutlined />, label: "Biểu quyết điện tử" },
  { icon: <FileProtectOutlined />, label: "Tài liệu & biên bản" },
  { icon: <AudioOutlined />, label: "Ghi âm & tra cứu" },
];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function greeting(hour: number) {
  if (hour < 11) return "Chào buổi sáng";
  if (hour < 14) return "Chào buổi trưa";
  if (hour < 18) return "Chào buổi chiều";
  return "Chào buổi tối";
}

/** Khung trang Login: dải đỏ BDU gradient chiếm nửa trên với các vòng tròn trôi nhẹ, logo + tên hệ
 * thống, đồng hồ/ngày thật; card nội dung nổi đè lên ranh giới đỏ/xám; footer mảnh. Cao đúng
 * 100dvh, không cuộn (CSS .auth-* trong index.css). */
export function AuthShell({ children }: AuthShellProps) {
  const [now, setNow] = useState(() => dayjs());
  useEffect(() => {
    const t = setInterval(() => setNow(dayjs()), 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="auth-shell">
      {/* nền đỏ toàn trang + vòng tròn trôi + lưới chấm sáng theo con trỏ */}
      <div className="auth-band" aria-hidden>
        <span className="auth-orb auth-orb-1" />
        <span className="auth-orb auth-orb-2" />
        <span className="auth-orb auth-orb-3" />
      </div>
      <DotGrid className="auth-dots" spacing={26} radius={160} />

      <header className="auth-top">
        <div className="auth-logo-box">
          <BrandMark size={44} />
        </div>
        <div className="auth-title">BDU SMART MEETING ROOM</div>
        <div className="auth-subtitle">Hệ thống phòng họp thông minh — Trường Đại học Bình Dương</div>
        <div className="auth-clock">
          <span className="auth-clock-time">{now.format("HH:mm")}</span>
          <span className="auth-clock-date">
            {greeting(now.hour())} · {capitalize(now.format("dddd"))}, {now.format("DD/MM/YYYY")}
          </span>
        </div>
      </header>

      <main className="auth-main">
        <div className="auth-card-wrap">{children}</div>
        <ul className="auth-features">
          {FEATURES.map((f) => (
            <li key={f.label}>
              <span className="auth-feature-icon">{f.icon}</span>
              {f.label}
            </li>
          ))}
        </ul>
      </main>

      <footer className="auth-footer">
        © {new Date().getFullYear()} Trường Đại học Bình Dương · Trung tâm Chuyển đổi số
      </footer>
    </div>
  );
}
