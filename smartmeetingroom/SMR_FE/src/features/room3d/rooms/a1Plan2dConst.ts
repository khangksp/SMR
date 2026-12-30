/**
 * Hai số đo của phòng A1 mà sơ đồ 2D cần, chép từ phần 3D để sơ đồ 2D khỏi phải import
 * RoomShell / tableGeometry (kéo theo three.js vào bundle chính). Đổi bên 3D thì đổi theo ở đây.
 */
/** = MAIN_DOOR_X trong RoomShell.tsx */
export const MAIN_DOOR_X_2D = 1.72;
/** = SURFACE_DEPTH trong tableGeometry.ts */
export const SURFACE_DEPTH_2D = 0.72;
/** Khung 2D nới thêm về phía màn hình (mét): ghế kéo lên đầu bàn nằm giữa bàn và màn hình, không bị che. */
export const HEADROOM_2D = 0.9;
