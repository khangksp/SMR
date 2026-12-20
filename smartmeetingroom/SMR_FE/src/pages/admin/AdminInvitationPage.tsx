import { useEffect, useState } from "react";
import { EyeOutlined, SaveOutlined, UndoOutlined } from "@ant-design/icons";
import { App, Button, Card, Col, Form, Input, Modal, Row, Skeleton, Space, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";

import { ApiClientError } from "@/api/client";
import { adminService, type InvitationTemplate } from "@/services/adminService";

const { Title, Text } = Typography;

/** Cuộc họp mẫu cho bản xem trước — khớp sample_context() ở BE để bản PDF xem thử trông giống. */
const SAMPLE = {
  tieu_de: "Họp triển khai kế hoạch chuyển đổi số năm học (mẫu)",
  thoi_gian: "08 giờ 00 – 10 giờ 00, Thứ Hai, ngày 07/12/2026",
  dia_diem: "Phòng họp ISRC (Tầng 3, Khu A)",
  chu_tri: { ho_va_ten: "Nguyễn Văn A", chuc_danh: "Viện trưởng" },
  thanh_phan: ["Nguyễn Văn A – Viện trưởng, Viện AIDTI", "Trần Thị B – Thư ký cuộc họp, Viện AIDTI", "Lê Văn C – Trưởng phòng, Phòng Đào tạo"],
  chuong_trinh: ["Báo cáo tình hình thực hiện", "Thảo luận, góp ý", "Kết luận của Chủ trì"],
};

function fill(text: string | undefined) {
  return (text ?? "")
    .replaceAll("{tieu_de}", SAMPLE.tieu_de)
    .replaceAll("{thoi_gian}", SAMPLE.thoi_gian)
    .replaceAll("{dia_diem}", SAMPLE.dia_diem)
    .replaceAll("{chu_tri}", SAMPLE.chu_tri.ho_va_ten);
}

/** Bản xem trước giấy mời bằng HTML — gần đúng bố cục file Word (Times New Roman, quốc hiệu, ký, nơi nhận). */
function LetterPreview({ t }: { t: InvitationTemplate }) {
  const today = dayjs();
  const line = { margin: 0, lineHeight: 1.5 } as const;
  return (
    <div
      style={{
        fontFamily: '"Times New Roman", Times, serif',
        fontSize: 13,
        color: "#111",
        background: "#fff",
        padding: "22px 22px 26px 30px",
        border: "1px solid #E5E7EB",
        borderRadius: 4,
        boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
      }}
    >
      <div style={{ display: "grid", gridTemplateColumns: "42% 58%", textAlign: "center", fontSize: 12 }}>
        <div>
          <p style={{ ...line, textTransform: "uppercase" }}>{t.co_quan}</p>
          {t.don_vi && <p style={{ ...line, fontWeight: 700, textTransform: "uppercase" }}>{t.don_vi}</p>}
          <div style={{ width: 70, borderTop: "1px solid #111", margin: "2px auto 4px" }} />
          <p style={{ ...line, fontSize: 13 }}>Số: &nbsp;&nbsp;&nbsp;&nbsp;/{t.ky_hieu}</p>
        </div>
        <div>
          <p style={{ ...line, fontWeight: 700 }}>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p>
          <p style={{ ...line, fontWeight: 700, textDecoration: "underline", fontSize: 13 }}>Độc lập – Tự do – Hạnh phúc</p>
        </div>
      </div>
      <p style={{ ...line, textAlign: "right", fontStyle: "italic", marginTop: 8 }}>
        {t.dia_danh}, ngày {today.format("DD")} tháng {today.format("MM")} năm {today.format("YYYY")}
      </p>
      <p style={{ ...line, textAlign: "center", fontWeight: 700, fontSize: 14, marginTop: 10 }}>GIẤY MỜI</p>
      <p style={{ ...line, textAlign: "center", fontWeight: 700 }}>V/v {SAMPLE.tieu_de}</p>
      <p style={{ ...line, textAlign: "center", marginTop: 8 }}>
        <b>Kính gửi: </b>Thành phần tham dự cuộc họp (danh sách bên dưới).
      </p>
      <p style={{ ...line, textIndent: "1cm", marginTop: 6, whiteSpace: "pre-wrap" }}>{t.loi_moi}</p>
      <p style={{ ...line, textIndent: "1cm" }}>
        <b>1. Nội dung: </b>
        {SAMPLE.tieu_de}
      </p>
      <p style={{ ...line, textIndent: "1cm" }}>
        <b>2. Thời gian: </b>
        {SAMPLE.thoi_gian}
      </p>
      <p style={{ ...line, textIndent: "1cm" }}>
        <b>3. Địa điểm: </b>
        {SAMPLE.dia_diem}
      </p>
      <p style={{ ...line, textIndent: "1cm" }}>
        <b>4. Chủ trì: </b>
        {SAMPLE.chu_tri.ho_va_ten} – {SAMPLE.chu_tri.chuc_danh}
      </p>
      <p style={{ ...line, textIndent: "1cm" }}>
        <b>5. Thành phần:</b>
      </p>
      {SAMPLE.thanh_phan.map((x) => (
        <p key={x} style={{ ...line, paddingLeft: "1cm" }}>
          - {x}
        </p>
      ))}
      <p style={{ ...line, textIndent: "1cm" }}>
        <b>6. Chương trình:</b>
      </p>
      {SAMPLE.chuong_trinh.map((x, i) => (
        <p key={x} style={{ ...line, paddingLeft: "1cm" }}>
          {i + 1}) {x}
        </p>
      ))}
      {t.ket_thu && <p style={{ ...line, textIndent: "1cm", marginTop: 6, whiteSpace: "pre-wrap" }}>{t.ket_thu}</p>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", marginTop: 14 }}>
        <div style={{ fontSize: 11 }}>
          <p style={{ ...line, fontWeight: 700, fontStyle: "italic", fontSize: 12 }}>Nơi nhận:</p>
          <p style={{ ...line, whiteSpace: "pre-wrap" }}>{t.noi_nhan}</p>
        </div>
        <div style={{ textAlign: "center" }}>
          <p style={{ ...line, fontWeight: 700, textTransform: "uppercase" }}>
            {t.chuc_vu_ky || SAMPLE.chu_tri.chuc_danh}
          </p>
          <p style={{ ...line, fontWeight: 700, marginTop: 44 }}>{t.nguoi_ky || SAMPLE.chu_tri.ho_va_ten}</p>
        </div>
      </div>
    </div>
  );
}

/** Mẫu thư mời: quản trị viên sửa phần đầu văn bản, câu mời, ký, nơi nhận của GIẤY MỜI và nội dung thư điện tử. */
export function AdminInvitationPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<InvitationTemplate>();
  const { data, isLoading } = useQuery({ queryKey: ["admin", "invitation-template"], queryFn: () => adminService.invitationTemplate() });
  const values = Form.useWatch([], form) as InvitationTemplate | undefined;
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    if (data) form.setFieldsValue(data.value);
  }, [data, form]);
  useEffect(() => () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  const onError = (err: unknown) => message.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");
  const save = useMutation({
    mutationFn: (v: InvitationTemplate) => adminService.saveInvitationTemplate(v),
    onSuccess: (d) => {
      message.success("Đã lưu mẫu thư mời. Thư mời và giấy mời từ giờ dùng mẫu này.");
      qc.setQueryData(["admin", "invitation-template"], d);
      form.setFieldsValue(d.value);
    },
    onError,
  });
  const preview = useMutation({
    mutationFn: (v: InvitationTemplate) => adminService.previewInvitation(v),
    onSuccess: (url) => setPdfUrl(url),
    onError,
  });

  if (isLoading || !data) return <Skeleton active />;
  // Lần vẽ đầu (dữ liệu mẫu đã có sẵn trong bộ nhớ đệm, biểu mẫu chưa nhận giá trị) useWatch trả các ô = undefined:
  // trải thẳng sẽ đè mất dữ liệu thật → lỗi khi vẽ bản xem trước (trang trắng). Chỉ lấy các ô đã có giá trị.
  const watched = Object.fromEntries(Object.entries(values ?? {}).filter(([, v]) => v !== undefined));
  const current = { ...data.value, ...watched } as InvitationTemplate;
  const dirty = values ? (Object.keys(data.value) as (keyof InvitationTemplate)[]).some((k) => (values[k] ?? "") !== data.value[k]) : false;

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <div>
          <Title level={4} style={{ margin: 0 }}>
            Mẫu thư mời
          </Title>
          <Text type="secondary">
            Dùng cho giấy mời (Word/PDF) tải ở trang cuộc họp và thư điện tử mời họp.
            {data.updated_at && ` Sửa lần cuối ${dayjs(data.updated_at).format("HH:mm DD/MM/YYYY")}.`}
          </Text>
        </div>
        <Space wrap>
          <Button icon={<UndoOutlined />} onClick={() => form.setFieldsValue(data.defaults)}>
            Khôi phục mặc định
          </Button>
          <Button icon={<EyeOutlined />} loading={preview.isPending} onClick={() => preview.mutate(form.getFieldsValue())}>
            Xem bản PDF
          </Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            disabled={!dirty}
            loading={save.isPending}
            onClick={() => form.validateFields().then((v) => save.mutate(v))}
          >
            Lưu mẫu
          </Button>
        </Space>
      </div>

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={12}>
          <Form form={form} layout="vertical" requiredMark={false} size="middle" initialValues={data.value}>
            <Card size="small" title="Phần đầu văn bản" style={{ marginBottom: 12 }}>
              <Row gutter={12}>
                <Col xs={24} md={12}>
                  <Form.Item name="co_quan" label="Cơ quan chủ quản" rules={[{ required: true, message: "Nhập tên cơ quan" }]}>
                    <Input maxLength={200} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="don_vi" label="Đơn vị ban hành" tooltip="Để trống nếu cơ quan chủ quản trực tiếp ban hành">
                    <Input maxLength={200} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="ky_hieu" label="Ký hiệu văn bản" extra="Hiện thành “Số:   /ký hiệu”">
                    <Input maxLength={40} placeholder="GM-AIDTI" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="dia_danh" label="Địa danh" rules={[{ required: true, message: "Nhập địa danh" }]}>
                    <Input maxLength={100} />
                  </Form.Item>
                </Col>
              </Row>
            </Card>
            <Card size="small" title="Nội dung, ký, nơi nhận" style={{ marginBottom: 12 }}>
              <Form.Item name="loi_moi" label="Câu mời (trước các mục Nội dung, Thời gian…)" rules={[{ required: true, message: "Nhập câu mời" }]}>
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} maxLength={500} />
              </Form.Item>
              <Form.Item name="ket_thu" label="Đoạn kết">
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 5 }} maxLength={800} />
              </Form.Item>
              <Row gutter={12}>
                <Col xs={24} md={12}>
                  <Form.Item name="chuc_vu_ky" label="Chức vụ người ký" tooltip="Để trống = theo Chủ trì cuộc họp (chức danh trong cuộc họp)">
                    <Input maxLength={100} placeholder="Theo Chủ trì cuộc họp" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="nguoi_ky" label="Người ký" tooltip="Để trống = tên Chủ trì cuộc họp">
                    <Input maxLength={100} placeholder="Theo Chủ trì cuộc họp" />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="noi_nhan" label="Nơi nhận" rules={[{ required: true, message: "Nhập nơi nhận" }]} style={{ marginBottom: 0 }}>
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 5 }} maxLength={500} />
              </Form.Item>
            </Card>
            <Card size="small" title="Thư điện tử mời họp">
              <Form.Item name="tieu_de_thu" label="Tiêu đề thư" extra="Thư gửi đi có tiêu đề “<tiêu đề thư>: <tên cuộc họp>”" rules={[{ required: true, message: "Nhập tiêu đề thư" }]}>
                <Input maxLength={100} />
              </Form.Item>
              <Form.Item
                name="loi_moi_thu"
                label="Câu mời trong thư"
                extra={`Chỗ điền: ${data.placeholders.map((p) => `{${p}}`).join(", ")}`}
                rules={[{ required: true, message: "Nhập câu mời" }]}
              >
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} maxLength={300} />
              </Form.Item>
              <Form.Item name="ghi_chu_thu" label="Ghi chú cuối thư" style={{ marginBottom: 0 }}>
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} maxLength={500} />
              </Form.Item>
            </Card>
          </Form>
        </Col>
        <Col xs={24} xl={12}>
          <div style={{ position: "sticky", top: 76 }}>
            <Text type="secondary" style={{ display: "block", marginBottom: 6 }}>
              Xem trước giấy mời (cuộc họp mẫu)
            </Text>
            <LetterPreview t={current} />
            <Card size="small" style={{ marginTop: 12 }} title="Thư điện tử">
              <div style={{ fontWeight: 600 }}>
                {current.tieu_de_thu}: {SAMPLE.tieu_de}
              </div>
              <div style={{ marginTop: 6 }}>
                {fill(current.loi_moi_thu)} Vui lòng mở cuộc họp để xác nhận tham dự trực tiếp, trực tuyến hoặc khai báo vắng mặt.
              </div>
              {current.ghi_chu_thu && (
                <div style={{ marginTop: 6, color: "#6B7280", fontSize: 12.5 }}>{current.ghi_chu_thu}</div>
              )}
            </Card>
          </div>
        </Col>
      </Row>

      <Modal
        open={!!pdfUrl}
        title="Giấy mời (bản PDF, cuộc họp mẫu)"
        footer={null}
        width={860}
        onCancel={() => setPdfUrl(null)}
        styles={{ body: { padding: 0 } }}
        destroyOnHidden
      >
        {pdfUrl && <iframe title="Giấy mời mẫu" src={pdfUrl} style={{ width: "100%", height: "75vh", border: 0 }} />}
      </Modal>
    </div>
  );
}
