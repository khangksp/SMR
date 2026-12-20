import { useEffect, useState } from "react";
import { GoogleLogin } from "@react-oauth/google";
import { Alert, Card, Typography } from "antd";
import { Navigate, useLocation, useNavigate } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { AuthShell } from "@/components/layout/AuthShell";
import { BRAND_COLORS } from "@/constants/brand";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/hooks/useAuth";

const { Title, Text } = Typography;

// Khớp Config.GOOGLE_ALLOWED_DOMAINS bên BE — chỉ dùng để hiển thị. Đăng nhập bằng email ngoài
// các domain này vẫn được (tài khoản khách, is_guest=true — BE giới hạn thật ở đó): chỉ tham dự
// được cuộc họp khi được mời, không tự tạo cuộc họp hay giữ vai trò Chủ trì/Thư ký.
const GOOGLE_INTERNAL_DOMAINS = ["bdu.edu.vn", "student.bdu.edu.vn"];

export function LoginPage() {
  const { isAuthenticated, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const backTo = (location.state as { from?: string } | null)?.from ?? ROUTES.DASHBOARD;
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Nút Google là iframe có bề rộng cố định (không co theo CSS) → tính theo bề rộng màn hình để
  // không tràn ngang trên mobile (tối đa 400px, trừ padding 2 bên).
  const [buttonWidth, setButtonWidth] = useState(() => Math.min(340, window.innerWidth - 96));
  useEffect(() => {
    const onResize = () => setButtonWidth(Math.min(340, window.innerWidth - 96));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  if (isAuthenticated) {
    return <Navigate to={backTo} replace />;
  }

  const handleSuccess = async (credential: string | undefined) => {
    if (!credential) {
      setError("Không nhận được thông tin đăng nhập từ Google.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await loginWithGoogle({ id_token: credential });
      navigate(backTo, { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Đăng nhập thất bại.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell>
      <Card
        style={{ borderRadius: 16, boxShadow: "0 18px 48px rgba(16, 24, 40, 0.18)", border: "none" }}
        styles={{ body: { padding: "28px 28px 24px" } }}
      >
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <Title level={4} style={{ color: "#1F1F23", margin: 0, fontWeight: 800 }}>
            Đăng nhập
          </Title>
          <Text type="secondary" style={{ display: "block", marginTop: 6 }}>
            Dùng tài khoản Google của trường để tiếp tục
          </Text>
        </div>

        {error && (
          <Alert type="error" message={error} showIcon closable style={{ marginBottom: 16 }} />
        )}

        <div
          style={{
            display: "flex",
            justifyContent: "center",
            opacity: submitting ? 0.6 : 1,
            pointerEvents: submitting ? "none" : "auto",
          }}
        >
          <GoogleLogin
            onSuccess={(res) => handleSuccess(res.credential)}
            onError={() => setError("Đăng nhập Google thất bại. Vui lòng thử lại.")}
            text="signin_with"
            shape="pill"
            size="large"
            width={buttonWidth}
          />
        </div>

        <div
          style={{
            marginTop: 20,
            padding: "10px 12px",
            background: BRAND_COLORS.primarySoft,
            border: `1px solid ${BRAND_COLORS.primarySoftBorder}`,
            borderRadius: 10,
            fontSize: 12.5,
            color: "#6B7280",
            lineHeight: 1.5,
          }}
        >
          <Text strong style={{ color: BRAND_COLORS.primary, fontSize: 12.5 }}>
            {GOOGLE_INTERNAL_DOMAINS.map((d) => `@${d}`).join(" · ")}
          </Text>{" "}
          được dùng đầy đủ hệ thống. Email khác vẫn đăng nhập được nhưng chỉ tham dự cuộc họp khi có
          lời mời (tài khoản khách).
        </div>
      </Card>
    </AuthShell>
  );
}
