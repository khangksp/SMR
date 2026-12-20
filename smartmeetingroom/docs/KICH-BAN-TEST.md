# Kịch bản test — Ghi âm theo lượt phát biểu

> Ngày làm: 14/10/2026
> Mục tiêu: mỗi lượt phát biểu có **đoạn ghi âm riêng** và **đoạn văn bản riêng**, biết rõ **ai nói**.

---

## 0. Chuẩn bị (làm một lần)

| Việc | Lệnh / thao tác |
|---|---|
| Redis | `docker start smr-redis` |
| Backend | `cd smartmeetingroom/SMR_BE` → `.venv\Scripts\python run.py` |
| Web | `cd smartmeetingroom/SMR_FE` → `npm run dev` |
| App | `cd smartmeetingroom/APP_SMR_FE` → `npx expo start --dev-client` |
| **Migration** | `.venv\Scripts\python scripts\migrate_recording_speaking_turn.py` — **đã chạy ngày 14/10**, chạy lại cũng không sao |

Cần **2 tài khoản** trong cùng một cuộc họp:
- **A** = Chủ trì (người duyệt phát biểu) — mở trên **web**
- **B** = Thành viên (người phát biểu) — mở trên **app điện thoại**, vì phải dùng micro thật

Cuộc họp phải ở trạng thái **ĐANG DIỄN RA**.

---

## 1. Luồng chính — ghi âm tự động theo lượt

| # | Ai | Thao tác | Kết quả mong đợi |
|---|---|---|---|
| 1.1 | **B** (app) | Vào cuộc họp → tab **Phát biểu** → bấm **Đăng ký phát biểu** | Hiện "Bạn đang trong hàng chờ duyệt phát biểu…" |
| 1.2 | **A** (web) | Tab **Trong cuộc họp** → bảng bên phải → **Phát biểu** → bấm duyệt cho B | B xuất hiện ở mục đang phát biểu |
| 1.3 | **B** (app) | **Không bấm gì cả** | Hiện dải đỏ **"Đang ghi âm lượt phát biểu của bạn · 00:05"**, đồng hồ chạy. Nếu lần đầu thì máy hỏi quyền micro — bấm Cho phép |
| 1.4 | **B** | Nói thử ~15–20 giây | Đồng hồ tiếp tục chạy |
| 1.5 | **A** (web) | Bấm **"Đã phát biểu"** cho B | |
| 1.6 | **B** (app) | Quan sát | Dải đổi thành xanh **"Đang gửi bản ghi lượt phát biểu…"** rồi tự biến mất |
| 1.7 | **A** (web) | Tab **Ghi âm** | Có bản ghi mới, tiêu đề kèm **nhãn đỏ "Lượt phát biểu · \<tên B\>"** |
| 1.8 | **A** (web) | Chờ ~30–60 giây, tải lại tab Ghi âm | Nhãn trạng thái đổi thành **"Đã có transcript"** (văn bản xem ở tab AI Meeting) |
| 1.9 | **A** (web) | Tab **AI Meeting** → xem transcript | Đoạn vừa nói **ghi đúng tên B**, không phải tên người tải lên khác |

**Điểm mấu chốt cần thấy ở 1.3:** máy **tự** bật ghi, không hỏi xác nhận. Cố ý như vậy — đang họp mà bắt bấm thêm một nút nữa thì nửa đầu câu nói đã trôi mất. Đổi lại **bắt buộc phải có dải báo "đang ghi"**; nếu không thấy dải này mà vẫn ghi thì là **lỗi nghiêm trọng**, báo ngay.

---

## 2. Các nhánh phụ

| # | Tình huống | Thao tác | Kết quả mong đợi |
|---|---|---|---|
| 2.1 | **Huỷ giữa chừng** | B được duyệt, nói 10s, rồi **A bấm "Đã phát biểu"** ngay | Vẫn tải lên bình thường |
| 2.2 | **Lượt quá ngắn** | A duyệt rồi bấm "Đã phát biểu" **trong vòng 2 giây** | **Không** tạo bản ghi nào (cố ý bỏ, tránh rác 1 giây) |
| 2.2b | **Bấm xong ngay lúc máy đang hỏi quyền micro** | Lần đầu dùng: A duyệt → máy B hiện hộp xin quyền → A bấm "Đã phát biểu" **trước khi** B kịp bấm Cho phép → B bấm Cho phép | Dải "đang ghi" **phải tự tắt**, micro **phải tắt theo**. Trước 14/10 chỗ này kẹt: máy ghi mãi không ai tải lên — xem mục 7 |
| 2.3 | **Từ chối quyền micro** | B bấm **Từ chối** khi máy hỏi quyền | Dải đỏ ghi *"Chưa cấp quyền micro nên không ghi âm được lượt phát biểu."*, app không treo |
| 2.4 | **Ghi âm tự do** | B vào tab **Ghi âm** → bấm nút ghi âm tay như trước | Vẫn hoạt động; bản ghi này **KHÔNG** có nhãn "Lượt phát biểu" |
| 2.5 | **Họp chưa bắt đầu** | Cuộc họp ở trạng thái Đã lên lịch | Không tự ghi âm (hook bị tắt) |

---

## 3. Kiểm tra bảo mật (quan trọng)

Một người **không được** gắn bản ghi vào lượt phát biểu của người khác — nếu lọt thì biên bản AI sẽ
ghi nhầm tên người nói.

Chạy lệnh sau (thay `<id>` cho đúng), kỳ vọng **403**:

```bash
curl -X POST "http://127.0.0.1:5000/api/v1/meetings/<meeting_id>/recordings" \
  -H "Authorization: Bearer <token của A>" \
  -F "file=@bất-kỳ.m4a" \
  -F "speaking_request_id=<id lượt phát biểu của B>"
```

Mong đợi: `Chỉ được gắn bản ghi vào lượt phát biểu của chính mình.`

> Đã có test tự động cho việc này: `tests/services/test_speakingRequest.py::test_cannot_tie_recording_to_someone_elses_turn`

---

## 4. Những gì ĐÃ tự kiểm, bạn không cần làm lại

Ngày 14/10 đã **chạy tự động bằng 2 trình duyệt thật** (Chromium qua Playwright, 2 phiên đăng nhập
khác nhau: user #1 Chủ trì và user #2 Thành viên) trên cuộc họp `[TEST] Ghi am theo luot phat bieu
14/10`. Các bước sau **đã xanh**:

| Bước | Kết quả |
|---|---|
| 1.1 → 1.2 | B đăng ký phát biểu → màn hình Chủ trì **tự hiện** trong hàng chờ, không cần tải lại trang (socket chạy đúng) |
| 1.2 | Bấm nút ✓ trên UI → lượt chuyển `DA_CHAP_NHAN`, dòng của B đổi thành "đang phát biểu" |
| 1.5 | Bấm ✓ lần hai → lượt chuyển `DA_PHAT_BIEU` |
| 1.6 | Tải bản ghi kèm `speaking_request_id` → lưu đúng id lượt |
| 1.7 | Tab Ghi âm hiện nhãn đỏ **"Lượt phát biểu · TÀI LÊ ĐỨC"**; bản tải tay **không** có nhãn |
| 1.9 | Tab AI Meeting hiện đúng tên người ghi bên cạnh từng bản ghi |
| 2.4 | Ghi âm tự do vẫn chạy, không bị gắn lượt |
| 3 | Chủ trì gắn bản ghi vào lượt của B → **403** đúng thông báo |
| API | `GET /meetings/<id>/speaking-requests/<rid>/recordings` trả đúng 1 bản ghi của lượt đó |

Ngoài ra: `pytest` **147 passed**; `tsc --noEmit` sạch ở cả web lẫn app; `expo lint` 0 lỗi;
`npm run build` qua. Migration đã chạy trên DB thật.

> Cuộc họp `[TEST] Ghi am theo luot phat bieu 14/10` vẫn đang ở trạng thái **Đang diễn ra** để mai
> bạn cắm điện thoại vào test tiếp mục 1.3–1.6. Xong thì **xoá nó đi** (vào cuộc họp → Chỉnh sửa →
> Xoá), vì nó cũng hiện trong danh sách cuộc họp của Tài.

## 5. Những gì tôi KHÔNG tự kiểm được

- **Ghi âm thật bằng micro điện thoại** — cần máy thật, LDPlayer không có micro.
- **Chất lượng STT** với giọng nói thật và tạp âm phòng họp.
- Hành vi khi **mất mạng giữa lúc tải lên** (code có bắt lỗi và báo "File vẫn còn trong máy", nhưng
  chưa thử thực tế).

---

## 6. Thay đổi gì ở đâu

| Tầng | File | Nội dung |
|---|---|---|
| BE | `scripts/migrate_recording_speaking_turn.py` | Thêm cột `speaking_request_id` |
| BE | `app/models/MeetingRecording.py` | Cột + `to_dict` |
| BE | `app/services/meetingRecording.py` | Nhận & **kiểm tra quyền** `speaking_request_id`; hàm lấy bản ghi theo lượt |
| BE | `app/routes/meetingRecording.py` | `GET /meetings/<id>/speaking-requests/<rid>/recordings` |
| App | `features/meeting/useSpeakingTurnRecorder.ts` | Hook tự ghi/tự dừng/tự tải theo lượt |
| App | `features/meeting/tabs/SpeakingTab.tsx` | Dải báo "đang ghi / đang gửi / lỗi" |
| App | `services/recordingService.ts` | Gửi kèm `speaking_request_id` |
| Web | `src/features/meetings/RecordingTab.tsx` | Nhãn "Lượt phát biểu · tên người nói" |

---

## 7. Sửa sau khi tự test (14/10)

| Chỗ | Vấn đề tìm được | Đã sửa |
|---|---|---|
| `useSpeakingTurnRecorder.ts` | **Kẹt máy ghi**: lệnh dừng bị bỏ qua nếu lượt kết thúc trong lúc đang `await` xin quyền micro → điện thoại ghi tiếp mãi, không ai tải lên | Viết lại theo vòng hoà hợp "lượt mong muốn ↔ lượt đang ghi", không bỏ sót lệnh nào |
| `useSpeakingTurnRecorder.ts` | Rời màn hình giữa lượt thì micro vẫn bật | Thêm dọn dẹp lúc unmount |
| `useSpeakingTurnRecorder.ts` | Độ dài đoạn ghi lấy từ `state.durationMillis` (cập nhật mỗi 500ms, dễ cũ trong closure) | Đo bằng đồng hồ thật từ lúc bắt đầu ghi |
| `RecordingTab.tsx` | Tên file hiện cả tiền tố uuid: `23403c…_phat-bieu.wav` | Dùng chung `utils/recording.ts::recordingFileName` |
| `RecordingTab.tsx` | Đoạn 3 giây hiện **"0 phút"** — mà lượt phát biểu thường dưới 1 phút | `formatDuration`: dưới 1 phút thì hiện theo giây |
| `AiMeetingTab.tsx` | Cùng lỗi độ dài, ngược lại: đoạn 3 giây hiện **"1 phút"** | Dùng chung `formatDuration` |
| `AiMeetingTab.tsx` | Bảng nhãn trạng thái STT bị chép 2 nơi | Tách ra `constants/sttStatus.tsx`, tab Ghi âm dùng lại |
| 19 chỗ dùng `<Space direction=…>` | antd v6 bỏ `direction`, console cảnh báo ở mọi trang | Đổi sang `orientation` |
| `SeatingTab.tsx`, `RoomShell.tsx` | **`npm run build` đang hỏng** vì 4 biến/import thừa (`tsc -b` chặt hơn `tsc --noEmit`) | Xoá, build qua |

**Còn nợ:** antd v6 báo `<List>` sắp bị bỏ — 15 file đang dùng. Không gấp (vẫn chạy), nhưng nên đổi
sang `<Flex>`/`<Table>` trước khi lên antd v7.
