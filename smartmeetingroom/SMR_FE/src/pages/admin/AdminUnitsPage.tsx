import { useState } from "react";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, App, Button, Card, Input, Popconfirm, Table, Tooltip, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { ApiClientError } from "@/api/client";
import { ROUTES } from "@/constants/routes";
import { UserPicker } from "@/features/admin/UserPicker";
import { adminService, type UnitRow } from "@/services/adminService";

const { Title, Text } = Typography;

/** Đơn vị: thêm, đổi tên, xoá (khi không còn ai), gán trưởng đơn vị. */
export function AdminUnitsPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const { data: units, isLoading } = useQuery({ queryKey: ["admin", "units"], queryFn: () => adminService.listUnits() });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin"] });
    qc.invalidateQueries({ queryKey: ["don-vi"] }); // danh mục đơn vị dùng ở các trang khác
  };
  const onError = (err: unknown) => message.error(err instanceof ApiClientError ? err.message : "Thao tác thất bại.");

  const create = useMutation({
    mutationFn: (ten: string) => adminService.createUnit(ten),
    onSuccess: (d) => {
      message.success(`Đã thêm ${d.ten_don_vi}.`);
      setName("");
      refresh();
    },
    onError,
  });
  const rename = useMutation({
    mutationFn: ({ id, ten }: { id: number; ten: string }) => adminService.renameUnit(id, ten),
    onSuccess: () => refresh(),
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => adminService.deleteUnit(id),
    onSuccess: () => {
      message.success("Đã xoá đơn vị.");
      refresh();
    },
    onError,
  });
  const setHead = useMutation({
    mutationFn: ({ id, userId }: { id: number; userId: number | null }) => adminService.setUnitHead(id, userId),
    onSuccess: (d) => {
      message.success(d.truong_don_vi ? `${d.truong_don_vi.ho_va_ten} là trưởng ${d.ten_don_vi}.` : `Đã bỏ trưởng ${d.ten_don_vi}.`);
      refresh();
    },
    onError,
  });

  const missing = units?.filter((u) => !u.truong_don_vi_user_id).length ?? 0;
  const submit = () => name.trim() && create.mutate(name.trim());

  return (
    <div>
      <Title level={4} style={{ marginTop: 0, marginBottom: 14 }}>
        Đơn vị
      </Title>
      <Card size="small" styles={{ body: { padding: 14 } }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          <Input
            placeholder="Tên đơn vị mới"
            value={name}
            maxLength={255}
            onChange={(e) => setName(e.target.value)}
            onPressEnter={submit}
            style={{ width: 300, maxWidth: "100%" }}
          />
          <Button type="primary" icon={<PlusOutlined />} onClick={submit} loading={create.isPending} disabled={!name.trim()}>
            Thêm đơn vị
          </Button>
        </div>
        <Text type="secondary" style={{ display: "block", marginBottom: 10 }}>
          Trưởng đơn vị trả lời thay cho cả đơn vị khi có phiếu lấy ý kiến gửi theo đơn vị. Bấm vào tên để đổi tên.
        </Text>
        {missing > 0 && (
          <Alert
            style={{ marginBottom: 12 }}
            type="warning"
            showIcon
            message={`${missing} đơn vị chưa có trưởng: phiếu gửi cho các đơn vị này sẽ không có ai trả lời.`}
          />
        )}
        <Table<UnitRow>
          rowKey="id"
          size="middle"
          loading={isLoading}
          dataSource={units}
          pagination={false}
          scroll={{ x: "max-content" }}
          columns={[
            {
              title: "Đơn vị",
              dataIndex: "ten_don_vi",
              render: (v: string, d) => (
                <Typography.Text
                  editable={{
                    tooltip: "Đổi tên",
                    maxLength: 255,
                    onChange: (next) => {
                      const ten = next.trim();
                      if (ten && ten !== v) rename.mutate({ id: d.id, ten });
                    },
                  }}
                  style={{ fontWeight: 500 }}
                >
                  {v}
                </Typography.Text>
              ),
            },
            {
              title: "Số người",
              dataIndex: "so_nguoi",
              align: "right",
              render: (n: number, d) => <Link to={`${ROUTES.ADMIN_USERS}?don_vi_id=${d.id}`}>{n}</Link>,
            },
            {
              title: "Trưởng đơn vị",
              width: 380,
              render: (_, d) => (
                <UserPicker
                  allowClear
                  value={d.truong_don_vi_user_id ?? null}
                  currentLabel={d.truong_don_vi?.ho_va_ten}
                  placeholder="Chưa có trưởng, gõ để tìm"
                  loading={setHead.isPending && setHead.variables?.id === d.id}
                  onChange={(userId) => setHead.mutate({ id: d.id, userId })}
                />
              ),
            },
            {
              title: "",
              width: 60,
              render: (_, d) =>
                d.so_nguoi > 0 ? (
                  <Tooltip title="Còn người trong đơn vị — chuyển họ sang đơn vị khác trước khi xoá">
                    <Button type="text" size="small" icon={<DeleteOutlined />} disabled />
                  </Tooltip>
                ) : (
                  <Popconfirm
                    title={`Xoá ${d.ten_don_vi}?`}
                    okText="Xoá"
                    okButtonProps={{ danger: true }}
                    cancelText="Đóng"
                    onConfirm={() => remove.mutate(d.id)}
                  >
                    <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xoá đơn vị" />
                  </Popconfirm>
                ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
