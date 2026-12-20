import { useState } from "react";
import { QrcodeOutlined } from "@ant-design/icons";
import { Button, Modal, Spin, Typography } from "antd";
import { useQuery } from "@tanstack/react-query";

import { attendanceService } from "@/services/attendanceService";

const { Text } = Typography;

/**
 * Thẻ điểm danh của chính mình — cùng mã QR gửi kèm thư mời. Lỡ xoá thư thì mở ở đây (trên điện thoại)
 * rồi đưa Thư ký quét bằng app. BE trả sẵn ảnh PNG.
 */
export function MyPassButton({ meetingId }: { meetingId: number }) {
  const [open, setOpen] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ["my-pass", meetingId],
    queryFn: () => attendanceService.getMyPass(meetingId),
    enabled: open,
    staleTime: Infinity, // mã cố định theo cuộc họp + người, không đổi
  });

  return (
    <>
      <Button icon={<QrcodeOutlined />} onClick={() => setOpen(true)}>
        Thẻ điểm danh
      </Button>
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} title="Thẻ điểm danh" width={360} centered>
        <Text type="secondary">
          Đến phòng họp, đưa mã này cho Thư ký (hoặc người hỗ trợ) quét bằng app để điểm danh có mặt.
        </Text>
        <div style={{ display: "flex", justifyContent: "center", minHeight: 240, alignItems: "center", margin: "16px 0 8px" }}>
          {isLoading ? (
            <Spin />
          ) : error ? (
            <Text type="danger">Không tải được thẻ điểm danh.</Text>
          ) : data ? (
            <img src={`data:image/png;base64,${data.png_base64}`} alt="Mã QR thẻ điểm danh" width={240} height={240} />
          ) : null}
        </div>
        <Text type="secondary" style={{ fontSize: 12 }}>
          Mã là của riêng bạn — không chuyển cho người khác.
        </Text>
      </Modal>
    </>
  );
}
