# Avatar người dự họp (glTF)

Phòng họp 3D (web và màn hình TV) vẽ người dự họp từ file `public/models/attendee.glb`. File này là bản
tối ưu bằng Blender của chính avatar dựng bằng code (`src/features/room3d/Attendee.tsx`, `ProceduralAttendee`):
cùng dáng ma-nơ-canh (có mắt, lông mày, mũi, tai — không vẽ miệng), đồng phục vest + cà vạt + huy hiệu
trường, cùng khung xương ngồi / đứng / đi.

| | Dựng bằng code | glTF (Blender) |
|---|---|---|
| Khối vẽ mỗi người | 61 | 31 |
| Tam giác mỗi người | 30.524 | 10.000 |
| Dung lượng | — | 285 KB (tải 1 lần cho cả phòng) |

## Cử chỉ (chạy mỗi khung hình, `ActState` trong `Attendee.tsx`)

| Lúc nào | Avatar làm gì |
|---|---|
| Luôn luôn | Chớp mắt mỗi 2–6 giây (thỉnh thoảng chớp đúp), thở nhẹ |
| Đang chờ phát biểu (`DANG_CHO`) | Giơ tay phải, bàn tay đung đưa, người hơi nhổm về trước |
| Đang phát biểu (`DA_CHAP_NHAN`) | Hai tay khoa nhẹ theo lời nói, đầu đảo nhìn quanh bàn, vest sáng lên |
| Có người khác phát biểu | Quay đầu (xoay cả người nếu ở phía sau) nhìn người đó, thỉnh thoảng gật đầu |
| Không ai phát biểu | Liếc quanh, có lúc cúi xuống xem tài liệu |

Mỗi người một nhịp ngẫu nhiên (theo `seed`) nên cả phòng không cử động đồng loạt.

## Cách dựng lại file

1. `npm run dev`, mở http://localhost:5173/tools/avatar/export-attendee.html → bấm **Tải GLB thô**
   (`attendee_raw.glb`, xuất bằng `GLTFExporter` từ chính bản dựng bằng code, tư thế ngồi).
2. Tối ưu bằng Blender (chạy ngầm, Blender 4.2+):

   ```
   blender -b --factory-startup --python tools/avatar/optimize_attendee.py -- attendee_raw.glb public/models/attendee.glb
   ```

   Script gộp các khối cùng vật liệu trên cùng một khớp xương, hàn đỉnh trùng, giảm lưới (Decimate), bỏ
   texture (web tự gắn lại), xuất GLB không nén Draco.
3. So sánh: http://localhost:5173/tools/avatar/compare.html?view=front|side|back|top|face&pose=sit|stand|walk&speak=1&raise=1&look=1
   (`speak=1` đang phát biểu, `raise=1` giơ tay xin phát biểu, `look=1` nhìn về người đang nói, `view=face` nhìn cận mặt)

## Lúc chạy

`src/features/room3d/AttendeeGltf.tsx` nạp file, gắn lại vật liệu theo **tên khối** (`skin`, `hair`, `shirt`,
`collar`, `pants`, `jacket`, `tie`, `tieKnot`, `shoe`, `sock`, `button`, `gold`, `badge`, `eye`) và điều khiển các
khớp `Body`, `Spine`, `Neck`, `Eyes`, `Thigh_R/L`, `Shin_R/L`, `Upper_R/L`, `Fore_R/L` bằng đúng `applyMotion` của bản code — nên màu vest,
cà vạt theo từng người, vest sáng lên khi phát biểu, cảnh người đi từ cửa vào ghế vẫn như trước.
Thiếu file hoặc nạp lỗi thì tự quay về bản dựng bằng code (`USE_GLTF = false` để tắt hẳn).

Sửa dáng/quần áo: sửa `Attendee.tsx` rồi chạy lại bước 1–2 (tên khối/khớp phải giữ nguyên).
