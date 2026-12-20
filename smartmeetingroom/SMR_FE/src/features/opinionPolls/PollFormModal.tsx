import { useEffect } from "react";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, App, Button, DatePicker, Form, Input, Modal, Select, Space, Switch, Tag, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";

import { ApiClientError } from "@/api/client";
import { UserMultiSelect } from "@/components/common/UserMultiSelect";
import { donViService } from "@/services/donViService";
import { opinionPollService } from "@/services/opinionPollService";
import type { OpinionPollDetail, PollPayload } from "@/types";

const { Text } = Typography;

interface FormValues {
  tieu_de: string;
  noi_dung?: string;
  cac_lua_chon: string[];
  cho_chon_nhieu: boolean;
  cho_y_kien_khac: boolean;
  bi_mat: boolean;
  han_chot?: Dayjs | null;
  nguoi_cho_y_kien_ids: number[];
  don_vi_cho_y_kien_ids: number[];
  nguoi_theo_doi_ids: number[];
}

/** Bộ đáp án hay dùng — bấm là điền, khỏi gõ lại mỗi lần. */
const OPTION_PRESETS: { label: string; options: string[] }[] = [
  { label: "Đồng ý / Không đồng ý", options: ["Đồng ý", "Không đồng ý"] },
  { label: "Đồng ý / Không đồng ý / Không ý kiến", options: ["Đồng ý", "Không đồng ý", "Không có ý kiến"] },
];

const DEADLINE_PRESETS = [
  { label: "1 ngày", days: 1 },
  { label: "3 ngày", days: 3 },
  { label: "1 tuần", days: 7 },
];

/**
 * Tạo hoặc sửa nội dung lấy ý kiến ngoài cuộc họp. Khi sửa: không đổi danh sách người được hỏi ở
 * đây (đã gửi thư mời cho họ rồi), và đã có người gửi ý kiến thì BE chặn đổi các lựa chọn.
 */
export function PollFormModal({
  open,
  poll,
  onClose,
  onCreated,
}: {
  open: boolean;
  /** Có = đang sửa phiếu này; không có = tạo mới. */
  poll?: OpinionPollDetail | null;
  onClose: () => void;
  onCreated?: (id: number) => void;
}) {
  const [form] = Form.useForm<FormValues>();
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const editing = !!poll;
  const { data: donVis } = useQuery({ queryKey: ["don-vi"], queryFn: () => donViService.list(), enabled: open });

  useEffect(() => {
    if (!open) return;
    if (poll) {
      form.setFieldsValue({
        tieu_de: poll.tieu_de,
        noi_dung: poll.noi_dung ?? undefined,
        cac_lua_chon: poll.cac_lua_chon,
        cho_chon_nhieu: poll.cho_chon_nhieu,
        cho_y_kien_khac: poll.cho_y_kien_khac,
        bi_mat: poll.bi_mat,
        han_chot: poll.han_chot ? dayjs(poll.han_chot) : null,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({
        cac_lua_chon: ["Đồng ý", "Không đồng ý"],
        cho_chon_nhieu: false,
        cho_y_kien_khac: true,
        bi_mat: false,
        han_chot: dayjs().add(3, "day").hour(17).minute(0).second(0),
        nguoi_cho_y_kien_ids: [],
        don_vi_cho_y_kien_ids: [],
        nguoi_theo_doi_ids: [],
      });
    }
  }, [open, poll, form]);

  const mutation = useMutation({
    mutationFn: (v: FormValues) => {
      const base = {
        tieu_de: v.tieu_de.trim(),
        noi_dung: v.noi_dung?.trim() || null,
        cac_lua_chon: v.cac_lua_chon.map((o) => o.trim()).filter(Boolean),
        cho_chon_nhieu: v.cho_chon_nhieu,
        cho_y_kien_khac: v.cho_y_kien_khac,
        bi_mat: v.bi_mat,
        han_chot: v.han_chot ? v.han_chot.toISOString() : null,
      };
      if (poll) return opinionPollService.update(poll.id, base);
      const payload: PollPayload = {
        ...base,
        nguoi_cho_y_kien_ids: v.nguoi_cho_y_kien_ids ?? [],
        don_vi_cho_y_kien_ids: v.don_vi_cho_y_kien_ids ?? [],
        nguoi_theo_doi_ids: v.nguoi_theo_doi_ids ?? [],
      };
      return opinionPollService.create(payload);
    },
    onSuccess: (saved) => {
      messageApi.success(editing ? "Đã lưu thay đổi." : "Đã tạo và gửi lời xin ý kiến.");
      queryClient.invalidateQueries({ queryKey: ["opinion-polls"] });
      queryClient.invalidateQueries({ queryKey: ["opinion-poll", saved.id] });
      queryClient.invalidateQueries({ queryKey: ["opinion-poll-results", saved.id] });
      onClose();
      if (!editing) onCreated?.(saved.id);
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Lưu thất bại.");
    },
  });

  const unitsWithoutHead = (ids: number[] = []) =>
    (donVis ?? []).filter((d) => ids.includes(d.id) && !d.truong_don_vi_user_id).map((d) => d.ten_don_vi);

  return (
    <Modal
      open={open}
      title={editing ? "Sửa nội dung lấy ý kiến" : "Tạo nội dung lấy ý kiến"}
      okText={editing ? "Lưu thay đổi" : "Tạo và gửi"}
      cancelText="Đóng"
      width={680}
      confirmLoading={mutation.isPending}
      onOk={() => form.submit()}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form<FormValues> form={form} layout="vertical" requiredMark={false} onFinish={(v) => mutation.mutate(v)}>
        <Form.Item name="tieu_de" label="Tiêu đề" rules={[{ required: true, whitespace: true, message: "Nhập tiêu đề." }]}>
          <Input placeholder="VD: Chốt phương án tham gia gian hàng Techmart" maxLength={500} />
        </Form.Item>
        <Form.Item name="noi_dung" label="Nội dung / tờ trình (tuỳ chọn)">
          <Input.TextArea rows={3} placeholder="Mô tả vấn đề cần xin ý kiến" />
        </Form.Item>

        <Form.Item label="Các lựa chọn" required style={{ marginBottom: 8 }}>
          <Space size={6} wrap style={{ marginBottom: 8 }}>
            <Text type="secondary" style={{ fontSize: 13 }}>
              Dùng nhanh:
            </Text>
            {OPTION_PRESETS.map((p) => (
              <Tag.CheckableTag
                key={p.label}
                checked={false}
                onChange={() => form.setFieldValue("cac_lua_chon", p.options)}
                style={{ border: "1px solid #d9d9d9" }}
              >
                {p.label}
              </Tag.CheckableTag>
            ))}
          </Space>
          <Form.List
            name="cac_lua_chon"
            rules={[
              {
                validator: async (_, value?: string[]) => {
                  const opts = (value ?? []).map((o) => (o ?? "").trim()).filter(Boolean);
                  if (opts.length < 2) throw new Error("Cần ít nhất 2 lựa chọn.");
                  if (new Set(opts).size !== opts.length) throw new Error("Các lựa chọn không được trùng nhau.");
                },
              },
            ]}
          >
            {(fields, { add, remove }, { errors }) => (
              <>
                {fields.map(({ key, ...field }, i) => (
                  <Space key={key} style={{ display: "flex", marginBottom: 6 }} align="baseline">
                    <Form.Item {...field} noStyle>
                      <Input placeholder={`Lựa chọn ${i + 1}`} style={{ width: 420 }} />
                    </Form.Item>
                    {fields.length > 2 && (
                      <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
                    )}
                  </Space>
                ))}
                <Button type="dashed" icon={<PlusOutlined />} onClick={() => add("")}>
                  Thêm lựa chọn
                </Button>
                <Form.ErrorList errors={errors} />
              </>
            )}
          </Form.List>
        </Form.Item>
        {editing && (
          <Text type="secondary" style={{ fontSize: 12.5, display: "block", marginBottom: 12 }}>
            Đã có người gửi ý kiến thì không đổi được các lựa chọn nữa.
          </Text>
        )}

        <Space size={24} wrap style={{ marginBottom: 12 }}>
          <Form.Item name="cho_chon_nhieu" valuePropName="checked" noStyle>
            <Switch size="small" />
          </Form.Item>
          <Text>Cho chọn nhiều đáp án</Text>
          <Form.Item name="cho_y_kien_khac" valuePropName="checked" noStyle>
            <Switch size="small" />
          </Form.Item>
          <Text>Cho thêm lựa chọn khác</Text>
          <Form.Item name="bi_mat" valuePropName="checked" noStyle>
            <Switch size="small" />
          </Form.Item>
          <Text>Biểu quyết mật</Text>
        </Space>
        <Form.Item noStyle shouldUpdate={(a, b) => a.bi_mat !== b.bi_mat}>
          {() =>
            form.getFieldValue("bi_mat") ? (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 12, fontSize: 13 }}
                message="Biểu quyết mật: không ai xem được ai đã chọn đáp án nào, kể cả bạn."
              />
            ) : null
          }
        </Form.Item>

        <Form.Item label="Hạn chót" style={{ marginBottom: 12 }}>
          <Space wrap>
            <Form.Item name="han_chot" noStyle>
              <DatePicker needConfirm={false} showTime format="HH:mm DD/MM/YYYY" placeholder="Không giới hạn" style={{ width: 210 }} />
            </Form.Item>
            {DEADLINE_PRESETS.map((d) => (
              <Tag.CheckableTag
                key={d.label}
                checked={false}
                onChange={() => form.setFieldValue("han_chot", dayjs().add(d.days, "day").hour(17).minute(0).second(0))}
                style={{ border: "1px solid #d9d9d9" }}
              >
                {d.label}
              </Tag.CheckableTag>
            ))}
          </Space>
        </Form.Item>

        {!editing && (
          <>
            <Form.Item
              name="nguoi_cho_y_kien_ids"
              label="Người cho ý kiến"
              dependencies={["don_vi_cho_y_kien_ids"]}
              rules={[
                ({ getFieldValue }) => ({
                  validator(_, value?: number[]) {
                    if ((value?.length ?? 0) > 0 || (getFieldValue("don_vi_cho_y_kien_ids")?.length ?? 0) > 0) {
                      return Promise.resolve();
                    }
                    return Promise.reject(new Error("Chọn ít nhất một người hoặc một đơn vị để xin ý kiến."));
                  },
                }),
              ]}
            >
              <UserMultiSelect placeholder="Tìm người theo tên hoặc email" />
            </Form.Item>
            <Form.Item
              name="don_vi_cho_y_kien_ids"
              label="Đơn vị cho ý kiến (trưởng đơn vị trả lời thay)"
              extra={
                <Form.Item noStyle shouldUpdate>
                  {() => {
                    const missing = unitsWithoutHead(form.getFieldValue("don_vi_cho_y_kien_ids"));
                    return missing.length ? (
                      <Text type="warning">Chưa có trưởng đơn vị nên không ai trả lời thay: {missing.join(", ")}</Text>
                    ) : null;
                  }}
                </Form.Item>
              }
            >
              <Select
                mode="multiple"
                allowClear
                placeholder="Chọn đơn vị"
                optionFilterProp="label"
                options={(donVis ?? []).map((d) => ({
                  value: d.id,
                  label: d.truong_don_vi ? `${d.ten_don_vi} · trưởng: ${d.truong_don_vi.ho_va_ten}` : `${d.ten_don_vi} · chưa có trưởng`,
                }))}
              />
            </Form.Item>
            <Form.Item name="nguoi_theo_doi_ids" label="Người theo dõi (chỉ xem nội dung và kết quả)">
              <UserMultiSelect placeholder="Tìm người theo tên hoặc email" />
            </Form.Item>
          </>
        )}
      </Form>
    </Modal>
  );
}
