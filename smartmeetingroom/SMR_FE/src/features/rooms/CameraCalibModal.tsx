import { useEffect, useMemo, useRef, useState } from "react";
import { AimOutlined, CameraOutlined, DeleteOutlined, ReloadOutlined } from "@ant-design/icons";
import { Alert, App, Button, Col, Empty, Modal, Row, Space, Spin, Tag, Typography } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as THREE from "three";

import { ApiClientError, fetchFileBlobUrl, request } from "@/api/client";
import { project, solveCamera, type CalibPoint, type CameraCalib } from "@/features/room3d/cameraSolve";
import { Room3DView } from "@/features/room3d/Room3DView";
import { getRoomScene } from "@/features/room3d/rooms";
import type { Room } from "@/types";

const { Text } = Typography;

interface Pair {
  world?: [number, number, number];
  image?: [number, number];
}

const MIN_POINTS = 5;
/** Cảnh căn camera không cần ai ngồi — dùng chung một Set rỗng để cảnh 3D không tính lại mỗi lần render. */
const NOBODY = new Set<number>();
const GOOD_POINTS = 8;

/**
 * Căn camera thật khớp phòng 3D (bước A + B): chấm từng cặp điểm — một điểm trên ảnh camera, một
 * điểm đúng chỗ đó trong phòng 3D — rồi máy tự tính vị trí, hướng, góc nhìn và độ méo ống kính
 * (features/room3d/cameraSolve.ts). Chỉ lấy MỘT ảnh từ camera; kết quả lưu ở Room.camera_calib.
 */
export function CameraCalibModal({ room, onClose }: { room: Room | null; onClose: () => void }) {
  const { message: messageApi } = App.useApp();
  const queryClient = useQueryClient();
  const scene = getRoomScene(room?.mo_hinh_3d);

  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [snapError, setSnapError] = useState<string | null>(null);
  const [snapLoading, setSnapLoading] = useState(false);
  const [imageSize, setImageSize] = useState({ width: 854, height: 480 });
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [result, setResult] = useState<CameraCalib | null>(null);
  const [preview, setPreview] = useState(false);
  // Khung 3D chỉ dựng SAU khi hộp thoại mở xong: trong lúc hiệu ứng mở, khung còn bị thu nhỏ nên
  // canvas đo được kích thước gần 0 và kẹt luôn ở cỡ đó.
  const [opened, setOpened] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  const loadSnapshot = async (roomId: number) => {
    setSnapLoading(true);
    setSnapError(null);
    try {
      const url = await fetchFileBlobUrl(`/rooms/${roomId}/camera/calib-snapshot`);
      setSnapshot((old) => {
        if (old) URL.revokeObjectURL(old);
        return url;
      });
    } catch (err) {
      setSnapError(err instanceof ApiClientError ? err.message : "Không lấy được ảnh từ camera.");
    } finally {
      setSnapLoading(false);
    }
  };

  // Mở hộp: lấy ĐÚNG MỘT ảnh, nạp lại các điểm đã chấm lần trước để chỉnh tiếp
  useEffect(() => {
    if (!room) return;
    const saved = room.camera_calib;
    setPairs(saved?.points?.map((p) => ({ world: p.world, image: p.image })) ?? []);
    setResult(saved ?? null);
    setPreview(false);
    void loadSnapshot(room.id);
    return () =>
      setSnapshot((old) => {
        if (old) URL.revokeObjectURL(old);
        return null;
      });
  }, [room]);

  /** Thêm vào cặp đang dở (thiếu đúng phần này), không có thì mở cặp mới. */
  const addPart = (part: Pair) => {
    setResult(null);
    setPairs((list) => {
      const key = part.world ? "world" : "image";
      const idx = list.findIndex((p) => !p[key]);
      if (idx >= 0) return list.map((p, i) => (i === idx ? { ...p, ...part } : p));
      return [...list, part];
    });
  };

  const complete = pairs.filter((p): p is Required<Pair> => !!p.world && !!p.image);
  const start = room?.camera_calib ?? scene?.realCamera;

  const solve = () => {
    if (!start) return;
    const r = solveCamera(complete as CalibPoint[], start, imageSize);
    setResult(r);
    setPreview(true);
  };

  // Điểm 3D chiếu lại bằng kết quả vừa tính — vẽ vòng tròn rỗng trên ảnh để thấy lệch bao nhiêu
  const reprojected = useMemo(() => {
    if (!result) return [];
    const pose = {
      position: new THREE.Vector3(...result.position),
      quaternion: new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().lookAt(
          new THREE.Vector3(...result.position),
          new THREE.Vector3(...result.target),
          new THREE.Vector3(...result.up),
        ),
      ),
      fov: result.fov,
      k1: result.k1,
      k2: result.k2,
    };
    return complete.map((p) => project(p.world, pose, imageSize.width / imageSize.height));
  }, [result, complete, imageSize]);

  const saveMutation = useMutation({
    mutationFn: (calib: CameraCalib | null) =>
      request<Room>({ method: "PUT", url: `/rooms/${room!.id}/camera/calib`, data: calib }),
    onSuccess: (_, calib) => {
      messageApi.success(calib ? "Đã lưu kết quả căn camera." : "Đã bỏ kết quả căn, dùng vị trí ước lượng.");
      queryClient.invalidateQueries({ queryKey: ["rooms"] });
      queryClient.invalidateQueries({ queryKey: ["meeting"] });
      onClose();
    },
    onError: (err) => messageApi.error(err instanceof ApiClientError ? err.message : "Lưu thất bại."),
  });

  const seats = room?.seat_layout?.seats ?? [];
  const markers = pairs.flatMap((p, i) =>
    p.world ? [{ position: p.world, label: String(i + 1), color: p.image ? "#ff4d4f" : "#fa8c16" }] : [],
  );
  const waiting = pairs.find((p) => !p.world || !p.image);
  const hint = !waiting
    ? "Chấm một điểm mới: bấm vào ẢNH hoặc vào PHÒNG 3D (thứ tự nào trước cũng được)."
    : waiting.world
      ? `Điểm ${pairs.indexOf(waiting) + 1}: giờ bấm đúng chỗ đó trên ẢNH camera.`
      : `Điểm ${pairs.indexOf(waiting) + 1}: giờ bấm đúng chỗ đó trong PHÒNG 3D.`;

  return (
    <Modal
      open={!!room}
      title={
        <Space>
          <AimOutlined />
          Căn camera · {room?.ten_phong}
        </Space>
      }
      width="min(1500px, 96vw)"
      style={{ top: 16 }}
      onCancel={onClose}
      afterOpenChange={setOpened}
      footer={
        <Space wrap>
          {room?.camera_calib && (
            <Button danger loading={saveMutation.isPending} onClick={() => saveMutation.mutate(null)}>
              Bỏ kết quả đã lưu
            </Button>
          )}
          <Button onClick={onClose}>Đóng</Button>
          <Button disabled={complete.length < MIN_POINTS || !start} onClick={solve}>
            Tính ({complete.length} điểm)
          </Button>
          <Button
            type="primary"
            disabled={!result || result === room?.camera_calib}
            loading={saveMutation.isPending}
            onClick={() => result && saveMutation.mutate(result)}
          >
            Lưu
          </Button>
        </Space>
      }
    >
      {!scene ? (
        <Alert type="warning" showIcon message="Phòng này chưa có mô hình 3D nên chưa căn camera được." />
      ) : (
        <>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={hint}
            description={`Cần ít nhất ${MIN_POINTS} cặp, nên ${GOOD_POINTS}–12 cặp RẢI ĐỀU khắp khung hình (cả gần mép, nơi ống kính méo nhiều) và ở nhiều độ cao: góc TV, góc khung cửa, hai đầu dòng chữ, góc bàn, chân tường. Kéo chuột trong phòng 3D để xoay tới chỗ cần chấm.`}
          />
          <Row gutter={12}>
            <Col xs={24} lg={12}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <Text strong>
                  <CameraOutlined /> Ảnh camera
                </Text>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={snapLoading}
                  onClick={() => room && loadSnapshot(room.id)}
                >
                  Chụp lại
                </Button>
              </div>
              <div style={{ position: "relative", background: "#000", borderRadius: 8, overflow: "hidden", aspectRatio: "16 / 9" }}>
                {snapLoading && !snapshot ? (
                  <div style={{ height: "100%", display: "grid", placeItems: "center" }}>
                    <Spin />
                  </div>
                ) : snapError ? (
                  <div style={{ height: "100%", display: "grid", placeItems: "center", color: "#ccc", padding: 16 }}>
                    {snapError}
                  </div>
                ) : snapshot ? (
                  <>
                    <img
                      ref={imgRef}
                      src={snapshot}
                      alt="Ảnh camera"
                      draggable={false}
                      onLoad={(e) =>
                        setImageSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })
                      }
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        addPart({ image: [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] });
                      }}
                      style={{ width: "100%", height: "100%", display: "block", cursor: "crosshair", userSelect: "none" }}
                    />
                    {pairs.map((p, i) =>
                      p.image ? (
                        <span
                          key={`o${i}`}
                          style={{
                            position: "absolute",
                            left: `${p.image[0] * 100}%`,
                            top: `${p.image[1] * 100}%`,
                            transform: "translate(-50%, -50%)",
                            width: 18,
                            height: 18,
                            borderRadius: 9,
                            background: p.world ? "#ff4d4f" : "#fa8c16",
                            color: "#fff",
                            fontSize: 11,
                            fontWeight: 700,
                            display: "grid",
                            placeItems: "center",
                            pointerEvents: "none",
                            boxShadow: "0 0 0 2px #fff",
                          }}
                        >
                          {i + 1}
                        </span>
                      ) : null,
                    )}
                    {/* vòng xanh = điểm 3D chiếu lại theo kết quả tính; trùng chấm đỏ là khớp */}
                    {reprojected.map((uv, i) =>
                      uv ? (
                        <span
                          key={`r${i}`}
                          style={{
                            position: "absolute",
                            left: `${uv[0] * 100}%`,
                            top: `${uv[1] * 100}%`,
                            transform: "translate(-50%, -50%)",
                            width: 26,
                            height: 26,
                            borderRadius: 13,
                            border: "2px solid #52c41a",
                            pointerEvents: "none",
                          }}
                        />
                      ) : null,
                    )}
                  </>
                ) : null}
              </div>
            </Col>
            <Col xs={24} lg={12}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <Text strong>Phòng 3D {preview && result ? "· xem thử kết quả" : "· bấm để chấm điểm"}</Text>
                {result && (
                  <Button size="small" onClick={() => setPreview((v) => !v)}>
                    {preview ? "Quay lại chấm điểm" : "Xem thử kết quả"}
                  </Button>
                )}
              </div>
              {!opened ? (
                <div style={{ height: 420, display: "grid", placeItems: "center" }}>
                  <Spin />
                </div>
              ) : seats.length < 2 ? (
                <Empty description="Phòng chưa có sơ đồ ghế mặc định — vào Sơ đồ ghế để thiết lập trước." />
              ) : (
                <Room3DView
                  scene={scene}
                  seats={seats}
                  assignments={[]}
                  presentUserIds={NOBODY}
                  height={420}
                  markers={preview ? undefined : markers}
                  onScenePick={preview ? undefined : (pt) => addPart({ world: pt })}
                  cameraStreamUrl={preview && result ? snapshot : null}
                  cameraCalib={preview ? result : null}
                  forcedView={preview && result ? "camera" : null}
                  hidePip
                />
              )}
            </Col>
          </Row>

          <div style={{ marginTop: 12 }}>
            {result && (
              <Space wrap style={{ marginBottom: 8 }}>
                <Tag color={(result.rms_px ?? 99) < 6 ? "green" : (result.rms_px ?? 99) < 15 ? "gold" : "red"}>
                  Sai lệch trung bình {result.rms_px?.toFixed(1)} px
                </Tag>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Góc nhìn dọc {result.fov.toFixed(1)}° · méo ống kính k1 = {result.k1.toFixed(3)}
                  {result.k2 ? `, k2 = ${result.k2.toFixed(3)}` : ""} · vị trí ({result.position.map((v) => v.toFixed(2)).join(", ")})
                </Text>
              </Space>
            )}
            <Space wrap size={[6, 6]}>
              {pairs.map((p, i) => (
                <Tag
                  key={i}
                  color={p.world && p.image ? "red" : "orange"}
                  closable
                  onClose={(e) => {
                    e.preventDefault();
                    setResult(null);
                    setPairs((list) => list.filter((_, j) => j !== i));
                  }}
                >
                  Điểm {i + 1}
                  {!p.world ? " · thiếu 3D" : !p.image ? " · thiếu ảnh" : ""}
                </Tag>
              ))}
              {pairs.length > 0 && (
                <Button
                  size="small"
                  type="link"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => {
                    setPairs([]);
                    setResult(null);
                  }}
                >
                  Xoá hết
                </Button>
              )}
            </Space>
          </div>
        </>
      )}
    </Modal>
  );
}
