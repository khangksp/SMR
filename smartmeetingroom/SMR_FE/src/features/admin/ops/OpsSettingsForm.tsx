import { useEffect, useMemo, useState } from "react";
import { UndoOutlined } from "@ant-design/icons";
import { App, Button, Card, Form, InputNumber, Popconfirm, Space, Switch, Tag, theme, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";

import { ApiClientError } from "@/api/client";
import {
  adminService,
  type OpsField,
  type OpsSettingName,
  type OpsSettings,
  type OpsSettingsPayload,
} from "@/services/adminService";

const { Text } = Typography;

const OPS_SETTINGS_KEY = ["admin", "ops-settings"] as const;

/** Giải thích ngắn dưới từng mục — viết cho người không chuyên. */
const HELP: Partial<Record<OpsSettingName, string>> = {
  backup_hour: "Theo giờ Việt Nam. Nên chọn giờ ít người dùng.",
  backup_keep_days: "Bản cũ hơn tự xoá. Bản mới nhất luôn được giữ.",
  log_keep_days: "Nhật ký truy cập máy chủ web (để tra cứu khi có sự cố). Quá hạn tự xoá.",
};

/** Hiện giá trị cho người đọc (gợi ý "mặc định"). */
function show(v: OpsSettings[OpsSettingName]) {
  if (typeof v === "boolean") return v ? "bật" : "tắt";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "trống";
  return String(v);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

interface Props {
  /** Nhóm cài đặt hiển thị (theo trường "group" BE trả về) */
  groups: string[];
  /** Bố cục nhiều cột cho trang rộng */
  columns?: boolean;
}

/** Form cài đặt vận hành đổi được trên trang (hiện chỉ lịch sao lưu — ngưỡng bảo mật cố định trong cấu hình máy
 * chủ). Có hiệu lực sau vài giây, không cần sửa .env hay khởi động lại. */
export function OpsSettingsForm({ groups, columns = true }: Props) {
  const { message, modal } = App.useApp();
  const { token } = theme.useToken();
  const qc = useQueryClient();
  const [form] = Form.useForm<OpsSettings>();
  const [dirty, setDirty] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: OPS_SETTINGS_KEY,
    queryFn: () => adminService.opsSettings(),
  });

  const fields = useMemo(() => (data?.fields ?? []).filter((f) => groups.includes(f.group)), [data, groups]);
  const byGroup = useMemo(
    () => groups.map((g) => ({ group: g, items: fields.filter((f) => f.group === g) })).filter((g) => g.items.length),
    [fields, groups],
  );

  useEffect(() => {
    if (data && !dirty) form.setFieldsValue(data.values);
  }, [data, dirty, form]);

  const onError = (err: unknown) =>
    message.error(err instanceof ApiClientError ? err.message : "Không lưu được, vui lòng thử lại.");
  const applied = (r: OpsSettingsPayload, text: string) => {
    qc.setQueryData(OPS_SETTINGS_KEY, r);
    qc.invalidateQueries({ queryKey: ["admin", "backups"] });
    setDirty(false);
    form.setFieldsValue(r.values);
    if (r.apply_errors?.length) message.warning(r.apply_errors.join(" "));
    else message.success(text);
  };
  const save = useMutation({
    mutationFn: adminService.saveOpsSettings,
    onSuccess: (r) => applied(r, r.changed?.length ? "Đã lưu, có hiệu lực sau vài giây." : "Không có gì thay đổi."),
    onError,
  });
  const reset = useMutation({
    mutationFn: (names: OpsSettingName[]) => adminService.resetOpsSettings(names),
    onSuccess: (r) => applied(r, "Đã đưa về mặc định."),
    onError,
  });

  if (isLoading || !data) return <Card loading size="small" />;

  const changedValues = (): Partial<OpsSettings> => {
    const values = form.getFieldsValue(true) as OpsSettings;
    const out: Partial<OpsSettings> = {};
    for (const f of fields) {
      if (!same(values[f.name], data.values[f.name])) (out as Record<string, unknown>)[f.name] = values[f.name];
    }
    return out;
  };

  const onFinish = () => {
    const values = form.getFieldsValue(true) as OpsSettings;
    const empty = fields.find((f) => f.type === "int" && (values[f.name] === null || values[f.name] === undefined));
    if (empty) {
      message.error(`${empty.label}: chưa nhập số.`);
      return;
    }
    const changes = changedValues();
    if (!Object.keys(changes).length) {
      message.info("Không có gì thay đổi.");
      return;
    }
    if (changes.backup_enabled !== false) {
      save.mutate(changes);
      return;
    }
    modal.confirm({
      title: "Tắt tự sao lưu?",
      content: "CSDL sẽ không còn được sao lưu mỗi đêm cho tới khi bật lại.",
      okText: "Vẫn tắt",
      cancelText: "Thôi",
      okButtonProps: { danger: true },
      onOk: () => save.mutateAsync(changes),
    });
  };

  const names = fields.map((f) => f.name);
  const overridden = data.overridden.filter((n) => names.includes(n));

  const renderInput = (f: OpsField) =>
    f.type === "bool" ? (
      <Switch aria-label={f.label} />
    ) : (
      <InputNumber min={f.min ?? undefined} max={f.max ?? undefined} style={{ width: 110 }} aria-label={f.label} />
    );

  /** Một mục: nhãn và ô nhập trên cùng một dòng, giải thích nhỏ bên dưới. */
  const renderRow = (f: OpsField, index: number) => {
    const def = data.defaults[f.name];
    const isDefault = same(data.values[f.name], def);
    const help = [HELP[f.name], isDefault ? null : `Mặc định: ${show(def)}.`].filter(Boolean).join(" ");
    return (
      <div
        key={f.name}
        id={`ops-${f.name}`}
        style={{ padding: "8px 0", borderTop: index ? `1px solid ${token.colorSplit}` : undefined }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <span style={{ minWidth: 0 }}>
            {f.label}
            {overridden.includes(f.name) && (
              <Tag color="blue" style={{ marginInlineStart: 6, marginInlineEnd: 0 }}>
                đã đổi
              </Tag>
            )}
          </span>
          <span style={{ flex: "none" }}>
            <Form.Item name={f.name} valuePropName={f.type === "bool" ? "checked" : "value"} noStyle>
              {renderInput(f)}
            </Form.Item>
          </span>
        </div>
        {help && (
          <Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 2, lineHeight: 1.45 }}>
            {help}
          </Text>
        )}
      </div>
    );
  };

  return (
    <Form form={form} onFinish={onFinish} onValuesChange={() => setDirty(true)}>
      {/* Nhiều cột kiểu so le (nhóm dài, nhóm ngắn xếp khít nhau), màn hẹp tự về một cột */}
      <div style={columns ? { columnWidth: 420, columnGap: 12 } : undefined}>
        {byGroup.map(({ group, items }) => (
          <Card
            key={group}
            size="small"
            title={group}
            style={{ breakInside: "avoid", marginBottom: 12 }}
            styles={{ body: { paddingTop: 4, paddingBottom: 8 } }}
          >
            {items.map(renderRow)}
          </Card>
        ))}
      </div>

      <div
        style={{
          position: "sticky",
          bottom: 0,
          zIndex: 2,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "8px 0",
          background: token.colorBgLayout,
        }}
      >
        <Text type="secondary">
          {data.updated?.by
            ? `Lần đổi gần nhất: ${data.updated.by}, ${dayjs(data.updated.at).format("HH:mm DD/MM/YYYY")}.`
            : "Đang dùng mặc định trong tệp cấu hình."}{" "}
          Mỗi lần đổi đều được ghi nhật ký.
        </Text>
        <Space wrap>
          {overridden.length > 0 && (
            <Popconfirm
              title="Đưa các mục trên về mặc định?"
              okText="Đưa về mặc định"
              cancelText="Thôi"
              onConfirm={() => reset.mutate(names)}
            >
              <Button icon={<UndoOutlined />} loading={reset.isPending}>
                Về mặc định
              </Button>
            </Popconfirm>
          )}
          <Button
            disabled={!dirty}
            onClick={() => {
              form.setFieldsValue(data.values);
              setDirty(false);
            }}
          >
            Huỷ thay đổi
          </Button>
          <Button type="primary" htmlType="submit" loading={save.isPending} disabled={!dirty}>
            Lưu
          </Button>
        </Space>
      </div>
    </Form>
  );
}
