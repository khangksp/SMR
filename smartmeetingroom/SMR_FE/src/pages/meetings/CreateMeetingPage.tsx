import { useState } from "react";
import { ArrowLeftOutlined } from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  DatePicker,
  Form,
  Input,
  Radio,
  Row,
  Space,
  Typography,
} from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Dayjs } from "dayjs";
import { useNavigate } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { RoomLocationInput } from "@/components/common/RoomLocationInput";
import { UserMultiSelect } from "@/components/common/UserMultiSelect";
import { ROUTES } from "@/constants/routes";
import { MemberChairPicker } from "@/features/meetings/MemberChairPicker";
import { useAuth } from "@/hooks/useAuth";
import { meetingService } from "@/services/meetingService";
import { endAfterStartRule } from "@/utils/meetingTime";
import { LoaiCuocHop, type User } from "@/types";

const { Title } = Typography;

interface FormValues {
  tieu_de: string;
  thoi_gian_bat_dau: Dayjs;
  thoi_gian_ket_thuc?: Dayjs;
  dia_diem?: string;
  room_id?: number;
  loai_cuoc_hop: LoaiCuocHop;
  tai_lieu: "co" | "khong";
  don_vi_tham_van_user_ids?: number[];
  han_nop_tai_lieu?: Dayjs;
  han_duyet_tai_lieu?: Dayjs;
}

export function CreateMeetingPage() {
  const [form] = Form.useForm<FormValues>();
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();

  // Chủ trì/Thư ký cũng là thành viên tham dự — không tách ô chọn riêng, chỉ định bằng cách bấm
  // sao / bút cạnh 1 người trong danh sách thành viên (xem MemberChairPicker).
  const [members, setMembers] = useState<User[]>([]);
  const [chairId, setChairId] = useState<number | null>(null);
  // null = giữ mặc định cũ: người tạo cuộc họp là Thư ký.
  const [secretaryId, setSecretaryId] = useState<number | null>(null);
  const khongCoTaiLieu = Form.useWatch("tai_lieu", form) === "khong";
  // Khung giờ đang chọn — ô Địa điểm dùng để hiện phòng nào Trống/Bận
  const startAt = Form.useWatch("thoi_gian_bat_dau", form);
  const endAt = Form.useWatch("thoi_gian_ket_thuc", form);

  const createMutation = useMutation({
    mutationFn: (values: FormValues) =>
      meetingService.create({
        tieu_de: values.tieu_de,
        thoi_gian_bat_dau: values.thoi_gian_bat_dau.toISOString(),
        thoi_gian_ket_thuc: values.thoi_gian_ket_thuc?.toISOString(),
        dia_diem: values.dia_diem,
        room_id: values.room_id,
        loai_cuoc_hop: values.loai_cuoc_hop,
        chu_tri_user_id: chairId as number,
        thanh_vien_user_ids: members.map((m) => m.id),
        thu_ky_user_ids: secretaryId ? [secretaryId] : undefined,
        ...(values.tai_lieu === "khong"
          ? { khong_co_tai_lieu: true }
          : {
              don_vi_tham_van_user_ids: values.don_vi_tham_van_user_ids,
              han_nop_tai_lieu: values.han_nop_tai_lieu?.toISOString(),
              han_duyet_tai_lieu: values.han_duyet_tai_lieu?.toISOString(),
            }),
      }),
    onSuccess: (meeting, values) => {
      messageApi.success(
        values.tai_lieu === "khong"
          ? "Tạo cuộc họp thành công, đã gửi thư mời cho người tham dự."
          : "Tạo cuộc họp thành công.",
      );
      queryClient.invalidateQueries({ queryKey: ["meetings"] });
      navigate(ROUTES.MEETING_DETAIL(meeting.id));
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Tạo cuộc họp thất bại.");
    },
  });

  const handleFinish = (values: FormValues) => {
    if (!chairId) {
      messageApi.error("Vui lòng chỉ định người chủ trì (bấm vào ngôi sao cạnh 1 thành viên).");
      return;
    }
    createMutation.mutate(values);
  };

  // Tài khoản khách không tự tạo cuộc họp được (chỉ tham dự khi được mời — xem
  // app/services/meeting.py::_ensure_role bên BE). Nút "Tạo cuộc họp" đã ẩn ở MeetingListPage,
  // chặn thêm ở đây phòng trường hợp gõ thẳng URL.
  if (user?.is_guest) {
    return (
      <div>
        <Space align="center" style={{ marginBottom: 16 }}>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(ROUTES.MEETINGS)}>
            Quay lại
          </Button>
          <Title level={4} style={{ margin: 0 }}>
            Tạo cuộc họp mới
          </Title>
        </Space>
        <Alert
          type="warning"
          showIcon
          message="Tài khoản khách không thể tạo cuộc họp"
          description="Bạn chỉ có thể tham dự cuộc họp khi được người tổ chức mời. Liên hệ thư ký/chủ trì cuộc họp để được thêm vào danh sách tham dự."
        />
      </div>
    );
  }

  return (
    <div>
      <Space align="center" style={{ marginBottom: 16 }}>
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(ROUTES.MEETINGS)}>
          Quay lại
        </Button>
        <Title level={4} style={{ margin: 0 }}>
          Tạo cuộc họp mới
        </Title>
      </Space>

      <Card>
        <Form<FormValues>
          form={form}
          layout="vertical"
          requiredMark={false}
          initialValues={{ loai_cuoc_hop: LoaiCuocHop.KHONG_BIEU_QUYET, tai_lieu: "co" }}
          onFinish={handleFinish}
        >
          <Form.Item
            name="tieu_de"
            label="Tiêu đề"
            rules={[{ required: true, message: "Vui lòng nhập tiêu đề." }]}
          >
            <Input placeholder="Họp giao ban tuần..." />
          </Form.Item>

          {/* Dùng hết chiều rộng sẵn có (3-4 cột) thay vì 1-2 cột trong popup cũ — vừa tận dụng
              không gian màn hình rộng, vừa rút ngắn tổng chiều cao form (đỡ phải cuộn). */}
          <Row gutter={16}>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item
                name="thoi_gian_bat_dau"
                label="Thời gian bắt đầu"
                rules={[{ required: true, message: "Vui lòng chọn thời gian bắt đầu." }]}
              >
                <DatePicker needConfirm={false} showTime format="DD/MM/YYYY HH:mm" style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item
                name="thoi_gian_ket_thuc"
                label="Thời gian kết thúc (tuỳ chọn)"
                dependencies={["thoi_gian_bat_dau"]}
                rules={[endAfterStartRule]}
              >
                <DatePicker needConfirm={false} showTime format="DD/MM/YYYY HH:mm" style={{ width: "100%" }} />
              </Form.Item>
            </Col>
            <Col xs={24} lg={8}>
              <Form.Item name="dia_diem" label="Địa điểm">
                <RoomLocationInput
                  onRoomIdChange={(roomId) => form.setFieldValue("room_id", roomId)}
                  start={startAt}
                  end={endAt}
                />
              </Form.Item>
              <Form.Item name="room_id" noStyle>
                <input type="hidden" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col xs={24} sm={12} lg={8}>
              <Form.Item name="loai_cuoc_hop" label="Loại cuộc họp">
                <Radio.Group>
                  <Radio value={LoaiCuocHop.KHONG_BIEU_QUYET}>Không biểu quyết</Radio>
                  <Radio value={LoaiCuocHop.CO_BIEU_QUYET}>Có biểu quyết</Radio>
                </Radio.Group>
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} lg={16}>
              <Form.Item
                name="tai_lieu"
                label="Tài liệu họp"
                extra={khongCoTaiLieu ? "Tạo xong gửi thư mời ngay." : "Thư mời tự gửi khi tài liệu được chốt."}
              >
                <Radio.Group>
                  <Radio value="co">Có tài liệu</Radio>
                  <Radio value="khong">Không có tài liệu</Radio>
                </Radio.Group>
              </Form.Item>
            </Col>
          </Row>

          {/* Thiết lập tài liệu: mở ra / thu lại theo lựa chọn "Tài liệu họp" thay vì thêm bớt ô (làm các ô
              khác nhảy chỗ). Các ô luôn nằm trong form nên giá trị đã nhập không mất khi bấm qua lại.
              Hạn bỏ trống ⇒ BE đặt mặc định theo cấu hình (72 giờ / 24 giờ trước giờ họp; họp gấp thì chia đều
              thời gian còn lại). Sau khi lập, chỉ Chủ trì gia hạn được (tab Tài liệu). */}
          <div className={`form-expand${khongCoTaiLieu ? "" : " open"}`} inert={khongCoTaiLieu}>
            <div className="form-expand-inner">
              <div className="form-subsection">
                <div className="form-subsection-title">Thiết lập tài liệu</div>
                <Row gutter={16}>
                  <Col xs={24} lg={8}>
                    <Form.Item name="don_vi_tham_van_user_ids" label="Đơn vị tham vấn (tuỳ chọn)">
                      <UserMultiSelect placeholder="Tìm đơn vị tham vấn..." excludeGuests />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12} lg={8}>
                    <Form.Item
                      name="han_nop_tai_lieu"
                      label="Hạn nộp tài liệu"
                      dependencies={["han_duyet_tai_lieu"]}
                      extra="Bỏ trống: mặc định 3 ngày trước giờ họp."
                      rules={[
                        ({ getFieldValue }) => ({
                          validator(_, value?: Dayjs) {
                            if (getFieldValue("tai_lieu") === "khong") return Promise.resolve();
                            if (!value && getFieldValue("han_duyet_tai_lieu"))
                              return Promise.reject(new Error("Đặt cả hạn nộp lẫn hạn duyệt."));
                            return Promise.resolve();
                          },
                        }),
                      ]}
                    >
                      <DatePicker needConfirm={false} showTime format="DD/MM/YYYY HH:mm" style={{ width: "100%" }} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12} lg={8}>
                    <Form.Item
                      name="han_duyet_tai_lieu"
                      label="Hạn duyệt, chốt tài liệu"
                      dependencies={["han_nop_tai_lieu", "thoi_gian_bat_dau"]}
                      extra="Bỏ trống: mặc định 1 ngày trước giờ họp."
                      rules={[
                        ({ getFieldValue }) => ({
                          validator(_, value?: Dayjs) {
                            if (getFieldValue("tai_lieu") === "khong") return Promise.resolve();
                            const nop: Dayjs | undefined = getFieldValue("han_nop_tai_lieu");
                            const start: Dayjs | undefined = getFieldValue("thoi_gian_bat_dau");
                            if (!value) {
                              return nop
                                ? Promise.reject(new Error("Đặt cả hạn nộp lẫn hạn duyệt."))
                                : Promise.resolve();
                            }
                            if (nop && value.isBefore(nop))
                              return Promise.reject(new Error("Hạn duyệt phải sau hạn nộp."));
                            if (start && value.isAfter(start))
                              return Promise.reject(new Error("Hạn duyệt phải trước giờ họp."));
                            return Promise.resolve();
                          },
                        }),
                      ]}
                    >
                      <DatePicker needConfirm={false} showTime format="DD/MM/YYYY HH:mm" style={{ width: "100%" }} />
                    </Form.Item>
                  </Col>
                </Row>
              </div>
            </div>
          </div>

          {/* Chủ trì/Thư ký không còn ô chọn riêng — chỉ định bằng cách bấm sao/bút cạnh 1 người
              trong chính danh sách thành viên tham dự (cả hai cũng là thành viên). */}
          <Form.Item
            className="tour-participants"
            label="Thành viên tham dự — bấm ★ để chỉ định Chủ trì, ✎ để chỉ định Thư ký"
            extra={
              secretaryId
                ? "Bạn giao vai Thư ký cho người khác → bạn tham dự với vai Thành viên và không còn quyền quản lý cuộc họp này."
                : "Chưa chỉ định Thư ký → bạn sẽ là Thư ký của cuộc họp này."
            }
            required
          >
            <MemberChairPicker
              members={members}
              chairId={chairId}
              secretaryId={secretaryId}
              onChangeMembers={setMembers}
              onChangeChair={setChairId}
              onChangeSecretary={setSecretaryId}
            />
          </Form.Item>

          <Form.Item style={{ marginBottom: 0, marginTop: 8 }}>
            <Space>
              <Button type="primary" htmlType="submit" loading={createMutation.isPending}>
                Tạo cuộc họp
              </Button>
              <Button onClick={() => navigate(ROUTES.MEETINGS)}>Huỷ</Button>
            </Space>
          </Form.Item>
        </Form>
      </Card>
    </div>
  );
}
