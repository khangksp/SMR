import { useState } from "react";
import { AimOutlined, DeleteOutlined, EditOutlined, TableOutlined, PlusOutlined } from "@ant-design/icons";
import { App, Alert, Button, Card, Skeleton, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiClientError } from "@/api/client";
import { CameraCalibModal } from "@/features/rooms/CameraCalibModal";
import { RoomFormModal } from "@/features/rooms/RoomFormModal";
import { RoomSeatLayoutModal } from "@/features/rooms/RoomSeatLayoutModal";
import { ROOM_STATUS_COLOR, ROOM_STATUS_LABEL } from "@/constants/roomStatus";
import { useAuth } from "@/hooks/useAuth";
import { useRooms } from "@/hooks/useRooms";
import { roomService, type RoomInput } from "@/services/roomService";
import type { Room, TrangThaiPhong } from "@/types";

const { Title, Text } = Typography;

export function RoomsPage() {
  const { message: messageApi, modal } = App.useApp();
  const queryClient = useQueryClient();
  const { data: rooms, isLoading, isError } = useRooms();
  // Người không có quyền chỉ xem danh sách, không thấy các nút server sẽ từ chối.
  const { user } = useAuth();
  const canManage = !!user?.can_manage_rooms;
  const [formOpen, setFormOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [seatLayoutRoomId, setSeatLayoutRoomId] = useState<number | null>(null);
  const [calibRoom, setCalibRoom] = useState<Room | null>(null);
  // Tra lại theo id thay vì giữ nguyên object đã bấm — để mở lại vẫn thấy đúng seat_layout mới nhất
  // sau khi đã lưu (rooms refetch lại), không bị đứng ở dữ liệu cũ lúc bấm.
  const seatLayoutRoom = (rooms ?? []).find((r) => r.id === seatLayoutRoomId) ?? null;

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["rooms"] });

  const createMutation = useMutation({
    mutationFn: (values: RoomInput) => roomService.create(values),
    onSuccess: () => {
      messageApi.success("Đã thêm phòng họp.");
      setFormOpen(false);
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Thêm phòng thất bại.");
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: number; values: RoomInput }) => roomService.update(id, values),
    onSuccess: () => {
      messageApi.success("Đã cập nhật phòng họp.");
      setFormOpen(false);
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Cập nhật thất bại.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => roomService.remove(id),
    onSuccess: () => {
      messageApi.success("Đã xoá phòng họp.");
      invalidate();
    },
    onError: (err) => {
      messageApi.error(err instanceof ApiClientError ? err.message : "Xoá thất bại.");
    },
  });

  const handleOpenCreate = () => {
    setEditingRoom(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (room: Room) => {
    setEditingRoom(room);
    setFormOpen(true);
  };

  const handleSubmit = (values: RoomInput) => {
    if (editingRoom) {
      updateMutation.mutate({ id: editingRoom.id, values });
    } else {
      createMutation.mutate(values);
    }
  };

  const handleDelete = (room: Room) => {
    modal.confirm({
      title: "Xoá phòng họp?",
      content: `Bạn có chắc chắn muốn xoá "${room.ten_phong}"?`,
      okText: "Xoá",
      okButtonProps: { danger: true },
      cancelText: "Đóng",
      onOk: () => deleteMutation.mutateAsync(room.id),
    });
  };

  const columns: ColumnsType<Room> = [
    { title: "Tên phòng", dataIndex: "ten_phong", key: "ten_phong" },
    { title: "Sức chứa", dataIndex: "suc_chua", key: "suc_chua", render: (v: number) => `${v} người` },
    { title: "Vị trí", dataIndex: "vi_tri", key: "vi_tri" },
    {
      title: "Trạng thái",
      dataIndex: "trang_thai",
      key: "trang_thai",
      render: (value: TrangThaiPhong) => <Tag color={ROOM_STATUS_COLOR[value]}>{ROOM_STATUS_LABEL[value]}</Tag>,
    },
    {
      title: "Ghi chú",
      dataIndex: "ghi_chu",
      key: "ghi_chu",
      render: (v: string | null) => v || <Text type="secondary">—</Text>,
    },
    ...(!canManage ? [] : [{
      title: "Hành động",
      key: "actions",
      render: (_: unknown, record: Room) => (
        <>
          {/* Phòng có camera + mô hình 3D: căn camera thật khớp phòng 3D */}
          {record.has_camera && record.mo_hinh_3d && (
            <Button type="link" icon={<AimOutlined />} onClick={() => setCalibRoom(record)}>
              Căn camera
            </Button>
          )}
          <Button type="link" icon={<TableOutlined />} onClick={() => setSeatLayoutRoomId(record.id)}>
            Sơ đồ chỗ
          </Button>
          <Button type="link" icon={<EditOutlined />} onClick={() => handleOpenEdit(record)}>
            Sửa
          </Button>
          <Button type="link" danger icon={<DeleteOutlined />} onClick={() => handleDelete(record)}>
            Xoá
          </Button>
        </>
      ),
    }]),
  ];

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
        }}
      >
        <Title level={4} style={{ margin: 0 }}>
          Quản lý phòng họp
        </Title>
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={handleOpenCreate}>
            Thêm phòng
          </Button>
        )}
      </div>

      {isError && (
        <Alert
          type="error"
          showIcon
          message="Không tải được danh sách phòng họp."
          style={{ marginBottom: 16 }}
        />
      )}

      <Card>
        {isLoading ? (
          <Skeleton active />
        ) : (
          <Table<Room>
            rowKey="id"
            columns={columns}
            dataSource={rooms}
            pagination={false}
            locale={{ emptyText: "Chưa có phòng họp nào." }}
            scroll={{ x: "max-content" }}
          />
        )}
      </Card>

      <RoomFormModal
        open={formOpen}
        room={editingRoom}
        confirmLoading={createMutation.isPending || updateMutation.isPending}
        onClose={() => setFormOpen(false)}
        onSubmit={handleSubmit}
      />


      <CameraCalibModal room={calibRoom} onClose={() => setCalibRoom(null)} />

      <RoomSeatLayoutModal
        open={seatLayoutRoomId != null}
        room={seatLayoutRoom}
        onClose={() => setSeatLayoutRoomId(null)}
      />
    </div>
  );
}
