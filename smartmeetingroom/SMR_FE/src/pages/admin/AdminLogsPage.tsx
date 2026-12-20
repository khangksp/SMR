import { Card, Typography } from "antd";
import { useSearchParams } from "react-router-dom";

import { AuditLogTable } from "@/features/admin/AuditLogTable";
import { adminService } from "@/services/adminService";

const { Title, Text } = Typography;

/** Nhật ký hệ thống: mọi thao tác thay đổi dữ liệu trên toàn hệ thống. ?user_id=&ten= lọc sẵn theo một người. */
export function AdminLogsPage() {
  const [params, setParams] = useSearchParams();
  const userId = Number(params.get("user_id")) || undefined;
  const meetingId = Number(params.get("meeting_id")) || undefined;
  const label = userId
    ? `Do ${params.get("ten") ?? `người #${userId}`} thực hiện`
    : meetingId
      ? `Cuộc họp #${meetingId}`
      : undefined;

  return (
    <div>
      <Title level={4} style={{ marginTop: 0, marginBottom: 4 }}>
        Nhật ký hệ thống
      </Title>
      <Text type="secondary" style={{ display: "block", marginBottom: 14 }}>
        Ghi tự động mọi thao tác thay đổi dữ liệu: ai làm gì, lúc nào, từ đâu. Không ghi nội dung phiếu biểu quyết, ghi
        chú cá nhân.
      </Text>
      <Card size="small" styles={{ body: { padding: 14 } }}>
        <AuditLogTable
          system
          queryKey={["admin", "audit"]}
          fetcher={(p) => adminService.auditLogs(p)}
          exporter={(p) => adminService.exportAuditLogs(p)}
          preset={{ user_id: userId, meeting_id: meetingId, label }}
          onClearPreset={() => setParams({}, { replace: true })}
        />
      </Card>
    </div>
  );
}
