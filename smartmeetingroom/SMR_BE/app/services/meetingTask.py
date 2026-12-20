"""Giao việc từ biên bản xuống điện thoại.

- Chủ trì DUYỆT biên bản → mỗi đoạn nội dung có gắn người (R/A/C/I) ở trang Soạn biên bản thành một việc,
  tên việc là "Tên công việc" Thư ký đặt (để trống thì lấy câu đầu của đoạn), kèm thời hạn.
- R (thực hiện) và A (chịu trách nhiệm) nhận việc: thấy trong mục "Công việc", đổi trạng thái
  Chưa làm → Đang làm → Hoàn thành. C (tham vấn) và I (được thông báo) chỉ nhận một thông báo.
- Nhắc hạn: trước hạn 1 ngày và khi quá hạn (từ 8 giờ sáng giờ Việt Nam), mỗi mốc một lần.
- Việc chuyển sang Hoàn thành → báo A (kiểm tra kết quả) và I, trừ người vừa bấm.
- Chủ trì / Thư ký của cuộc họp chỉnh (gia hạn) được thời hạn — trừ việc mà chính họ là R/A (không tự
  gia hạn việc của mình). Đổi hạn → báo R/A, mốc nhắc hạn tính lại từ đầu.

Thông báo: lưu Notification (chuông trên web/app, `du_lieu` = cùng dữ liệu với push để bấm vào mở đúng việc)
+ socket tới phòng riêng từng người + push FCM nếu đã cấu hình.
"""

import os
import re
from datetime import date, datetime, timedelta, timezone

from app.extensions import socketio
from app.helpers.SocketRoomHelper import meeting_room_name, user_room_name
from app.helpers.FileStorageHelper import remove_file, save_file
from app.helpers.TaskText import find_deadline, suggest_task_name
from app.helpers.errors import AppError, ErrorCode
from app.helpers.logger import setup_logger
from app.models import db
from app.models.MeetingMinutes import MeetingMinutes
from app.models.MeetingTask import MeetingTask, MeetingTaskAssignee, MeetingTaskEvidence
from app.models.Notification import Notification
from app.models.enums import LoaiThongBao, TrangThaiCongViec, VaiTro
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import get_participant

logger = setup_logger()

TASK_ROLES = ("R", "A")  # nhận việc, đổi được trạng thái
STATUSES = (TrangThaiCongViec.CHUA_LAM, TrangThaiCongViec.DANG_LAM, TrangThaiCongViec.HOAN_THANH)
REMIND_HOUR = 8  # giờ Việt Nam
MAX_EVIDENCE = 12  # ảnh minh chứng mỗi việc
MAX_EVIDENCE_BYTES = 15 * 1024 * 1024
MANAGER_ROLES = (VaiTro.CHU_TRI, VaiTro.THU_KY)  # xem được mọi việc của cuộc họp để theo dõi, đôn đốc
ROLE_TEXT = {
    "R": "Bạn được giao thực hiện việc",
    "A": "Bạn chịu trách nhiệm việc",
    "C": "Bạn được tham vấn về việc",
    "I": "Bạn được thông báo về việc",
}


def _vn_now(now=None):
    return (now or datetime.now(timezone.utc).replace(tzinfo=None)) + timedelta(hours=7)


def _first_sentence(text):
    m = re.match(r"^.+?[.!?](\s|$)", text or "")
    return ((m.group(0) if m else text) or "").strip()[:120]


def _han(d):
    return f" (hạn {d.strftime('%d/%m/%Y')})" if d else ""


def _emit_and_push(notices):
    """notices: [(user_id, meeting_id, tieu_de_push, noi_dung, data)] — gọi SAU khi commit."""
    from app.services.push import push_to_users

    for user_id, meeting_id, title, body, data in notices:
        socketio.emit("notification_created", {"meeting_id": meeting_id, "loai": LoaiThongBao.GIAO_VIEC}, room=user_room_name(user_id))
        socketio.emit("tasks_updated", {"meeting_id": meeting_id}, room=user_room_name(user_id))
        push_to_users([user_id], title, body, data)


# ------------------------------------------------------------------ tạo việc khi duyệt biên bản
def create_tasks_from_minutes(meeting_id):
    """Tạo việc từ các đoạn đã gắn người. Không tạo lại nếu cuộc họp đã có việc. Tự commit; trả về
    danh sách thông báo để gửi socket/push (gọi `send_task_notices`)."""
    if MeetingTask.query.filter_by(meeting_id=meeting_id).first():
        return []
    minutes = MeetingMinutes.query.filter_by(meeting_id=meeting_id).first()
    meeting = get_meeting_by_id(meeting_id)
    notices = []
    try:
        for b in (minutes.blocks if minutes and minutes.blocks else []):
            people = [a for a in (b.get("assignees") or []) if a.get("user_id") and a.get("vai_tro") in ROLE_TEXT]
            if b.get("loai") != "noi_dung" or not people:
                continue
            deadline = None
            if b.get("thoi_han"):
                try:
                    deadline = date.fromisoformat(str(b["thoi_han"])[:10])
                except ValueError:
                    deadline = None
            if deadline is None:  # Thư ký không đặt hạn: lấy hạn ghi trong đoạn ("hoàn thành trước ngày ...")
                ref = (meeting.thoi_gian_bat_dau + timedelta(hours=7)).date() if meeting.thoi_gian_bat_dau else None
                deadline = find_deadline(b.get("text"), ref)
            name = (b.get("cong_viec") or "").strip() or suggest_task_name(b.get("text")) or _first_sentence(b.get("text"))
            task = MeetingTask(
                meeting_id=meeting_id,
                block_id=str(b.get("id") or ""),
                ten_cong_viec=name[:300] or "Công việc",
                noi_dung=b.get("text") or name,
                thoi_han=deadline,
                trang_thai=TrangThaiCongViec.CHUA_LAM,
                da_nhac=[],
            )
            seen = set()
            for a in people:
                key = (int(a["user_id"]), a["vai_tro"])
                if key in seen:
                    continue
                seen.add(key)
                task.assignees.append(MeetingTaskAssignee(user_id=key[0], vai_tro=key[1]))
            db.session.add(task)
            db.session.flush()
            # Mỗi người một thông báo theo vai trò cao nhất của họ trong việc (R > A > C > I)
            best = {}
            for uid, role in seen:
                if uid not in best or "RACI".index(role) < "RACI".index(best[uid]):
                    best[uid] = role
            for uid, role in best.items():
                text = f'{ROLE_TEXT[role]} "{task.ten_cong_viec}"{_han(deadline)} từ cuộc họp "{meeting.tieu_de}".'
                data = {"type": "TASK_ASSIGNED", "task_id": task.id, "meeting_id": meeting_id}
                db.session.add(
                    Notification(user_id=uid, meeting_id=meeting_id, loai=LoaiThongBao.GIAO_VIEC, noi_dung=text[:1000], du_lieu=data)
                )
                notices.append((uid, meeting_id, "Công việc mới" if role in TASK_ROLES else "Thông báo công việc", text, data))
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        logger.error(f"Lỗi tạo công việc từ biên bản cuộc họp {meeting_id}: {e}")
        raise
    return notices


def send_task_notices(notices):
    if notices:
        _emit_and_push(notices)


# ------------------------------------------------------------------ xem, cập nhật
def _task_dict(task, user_id=None, today=None, manager=None):
    """`manager`: người xem có phải Chủ trì/Thư ký của cuộc họp chứa việc không (None = tự tra)."""
    d = task.to_dict()
    today = today or _vn_now().date()
    d["qua_han"] = bool(task.thoi_han and task.thoi_han < today and task.trang_thai != TrangThaiCongViec.HOAN_THANH)
    if user_id is not None:
        roles = [a.vai_tro for a in task.assignees if a.user_id == user_id]
        d["vai_tro_cua_toi"] = sorted(roles, key="RACI".index)
        d["co_the_cap_nhat"] = any(r in TASK_ROLES for r in roles)
        if manager is None:
            manager = _is_manager(task.meeting_id, user_id)
        d["co_the_sua_han"] = bool(
            manager and not any(r in TASK_ROLES for r in roles) and task.trang_thai != TrangThaiCongViec.HOAN_THANH
        )
    return d


def list_my_tasks(user_id, trang_thai=None):
    """Việc mình là R hoặc A. Việc chưa xong lên trước, hạn gần lên trước."""
    q = (
        MeetingTask.query.join(MeetingTaskAssignee)
        .filter(MeetingTaskAssignee.user_id == user_id, MeetingTaskAssignee.vai_tro.in_(TASK_ROLES))
        .distinct()
    )
    if trang_thai:
        wanted = [s for s in trang_thai.split(",") if s in STATUSES]
        if wanted:
            q = q.filter(MeetingTask.trang_thai.in_(wanted))
    tasks = q.all()
    today = _vn_now().date()
    tasks.sort(
        key=lambda t: (
            t.trang_thai == TrangThaiCongViec.HOAN_THANH,
            t.thoi_han or date.max,
            t.id,
        )
    )
    managers = {mid: _is_manager(mid, user_id) for mid in {t.meeting_id for t in tasks}}
    return [_task_dict(t, user_id, today, managers[t.meeting_id]) for t in tasks]


def _is_manager(meeting_id, user_id):
    p = get_participant(meeting_id, user_id)
    return bool(p and any(r in (p.roles or []) for r in MANAGER_ROLES))


def list_managed_tasks(user_id):
    """Mọi việc của các cuộc họp mình làm Chủ trì / Thư ký — để theo dõi, đôn đốc và gia hạn ngay ở trang
    Công việc, khỏi phải tìm lại từng cuộc họp. Việc chưa xong lên trước, hạn gần lên trước."""
    from app.models.MeetingParticipant import MeetingParticipant

    meeting_ids = [
        p.meeting_id
        for p in MeetingParticipant.query.filter_by(user_id=user_id).all()
        if any(r in (p.roles or []) for r in MANAGER_ROLES)
    ]
    if not meeting_ids:
        return []
    tasks = MeetingTask.query.filter(MeetingTask.meeting_id.in_(meeting_ids)).all()
    tasks.sort(key=lambda t: (t.trang_thai == TrangThaiCongViec.HOAN_THANH, t.thoi_han or date.max, t.id))
    today = _vn_now().date()
    return [_task_dict(t, user_id, today, True) for t in tasks]


def list_meeting_tasks(meeting_id, user_id):
    """Việc của cuộc họp: ai cũng chỉ thấy việc mình được giao (R/A/C/I); Chủ trì, Thư ký thấy cả cuộc họp
    để theo dõi tiến độ."""
    p = get_participant(meeting_id, user_id)
    if not p:
        raise AppError(ErrorCode.FORBIDDEN, "Bạn không thuộc cuộc họp này.")
    tasks = MeetingTask.query.filter_by(meeting_id=meeting_id).order_by(MeetingTask.id).all()
    manager = any(r in (p.roles or []) for r in MANAGER_ROLES)
    if not manager:
        tasks = [t for t in tasks if any(a.user_id == user_id for a in t.assignees)]
    today = _vn_now().date()
    return [_task_dict(t, user_id, today, manager) for t in tasks]


# ------------------------------------------------------------------ ảnh minh chứng
def _task_for(task_id, user_id, write=False):
    task = db.session.get(MeetingTask, task_id)
    if not task:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy công việc.")
    mine = [a.vai_tro for a in task.assignees if a.user_id == user_id]
    if write and not any(r in TASK_ROLES for r in mine):
        raise AppError(ErrorCode.FORBIDDEN, "Chỉ người thực hiện (R) hoặc chịu trách nhiệm (A) mới gửi được minh chứng.")
    if not mine and not _is_manager(task.meeting_id, user_id):
        raise AppError(ErrorCode.FORBIDDEN, "Bạn không được giao công việc này.")
    return task


def _evidence_changed(task):
    for uid in {a.user_id for a in task.assignees}:
        socketio.emit("tasks_updated", {"meeting_id": task.meeting_id, "task_id": task.id}, room=user_room_name(uid))
    socketio.emit("tasks_updated", {"meeting_id": task.meeting_id, "task_id": task.id}, room=meeting_room_name(task.meeting_id))


def add_evidence(task_id, user_id, files):
    task = _task_for(task_id, user_id, write=True)
    files = [f for f in files or [] if f and f.filename]
    if not files:
        raise AppError(ErrorCode.VALIDATION_ERROR, "Chưa chọn ảnh minh chứng.")
    if len(task.evidence) + len(files) > MAX_EVIDENCE:
        raise AppError(ErrorCode.VALIDATION_ERROR, f"Mỗi việc tối đa {MAX_EVIDENCE} ảnh minh chứng.")
    for f in files:
        f.stream.seek(0, os.SEEK_END)
        size = f.stream.tell()
        f.stream.seek(0)
        if size > MAX_EVIDENCE_BYTES:
            raise AppError(ErrorCode.VALIDATION_ERROR, "Ảnh \"%s\" lớn hơn 15 MB." % f.filename)
    saved = []
    try:
        for f in files:
            path = save_file(task.meeting_id, f, subfolder="tasks")
            saved.append(path)
            db.session.add(MeetingTaskEvidence(task_id=task.id, user_id=user_id, file_path=path, ten_file=f.filename[:255]))
        task.updated_at = datetime.now(timezone.utc)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        for path in saved:
            remove_file(path)
        if isinstance(e, AppError):
            raise
        raise Exception(f"Đã xảy ra lỗi khi lưu minh chứng: {e}")
    db.session.refresh(task)
    _evidence_changed(task)
    return _task_dict(task, user_id)


def evidence_file(task_id, evidence_id, user_id):
    task = _task_for(task_id, user_id)
    ev = next((e for e in task.evidence if e.id == evidence_id), None)
    if not ev:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy ảnh minh chứng.")
    return ev


def delete_evidence(task_id, evidence_id, user_id):
    task = _task_for(task_id, user_id, write=True)
    ev = next((e for e in task.evidence if e.id == evidence_id), None)
    if not ev:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy ảnh minh chứng.")
    path = ev.file_path
    try:
        db.session.delete(ev)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi xoá minh chứng: {e}")
    remove_file(path)
    db.session.refresh(task)
    _evidence_changed(task)
    return _task_dict(task, user_id)


def update_task_status(task_id, user_id, trang_thai):
    if trang_thai not in STATUSES:
        raise AppError(ErrorCode.VALIDATION_ERROR, "Trạng thái phải là CHUA_LAM, DANG_LAM hoặc HOAN_THANH.")
    task = db.session.get(MeetingTask, task_id)
    if not task:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy công việc.")
    if not any(a.user_id == user_id and a.vai_tro in TASK_ROLES for a in task.assignees):
        raise AppError(ErrorCode.FORBIDDEN, "Chỉ người thực hiện (R) hoặc chịu trách nhiệm (A) mới đổi được trạng thái.")
    finished = trang_thai == TrangThaiCongViec.HOAN_THANH and task.trang_thai != TrangThaiCongViec.HOAN_THANH
    try:
        task.trang_thai = trang_thai
        task.updated_at = datetime.now(timezone.utc)
        task.completed_at = task.updated_at if trang_thai == TrangThaiCongViec.HOAN_THANH else None
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi cập nhật công việc: {e}")
    # Cập nhật ngay cho những người cùng việc và trang cuộc họp đang mở
    for uid in {a.user_id for a in task.assignees}:
        socketio.emit("tasks_updated", {"meeting_id": task.meeting_id, "task_id": task.id}, room=user_room_name(uid))
    socketio.emit("tasks_updated", {"meeting_id": task.meeting_id, "task_id": task.id}, room=meeting_room_name(task.meeting_id))
    if finished:
        _notify_finished(task, user_id)
    return _task_dict(task, user_id)


def _notify_finished(task, user_id):
    """Việc vừa chuyển sang Hoàn thành → báo A (người chịu trách nhiệm, để kiểm tra kết quả) và I
    (người được thông báo), trừ chính người vừa bấm. Lỗi chỉ ghi log, không làm hỏng việc đổi trạng thái."""
    from app.models.User import User

    targets = {a.user_id for a in task.assignees if a.vai_tro in ("A", "I")} - {user_id}
    if not targets:
        return
    actor = db.session.get(User, user_id)
    text = f'{actor.ho_va_ten if actor else "Người thực hiện"} đã hoàn thành việc "{task.ten_cong_viec}".'[:1000]
    data = {"type": "TASK_DONE", "task_id": task.id, "meeting_id": task.meeting_id}
    try:
        for uid in targets:
            db.session.add(
                Notification(user_id=uid, meeting_id=task.meeting_id, loai=LoaiThongBao.GIAO_VIEC, noi_dung=text, du_lieu=data)
            )
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        logger.error(f"Không tạo được thông báo hoàn thành việc #{task.id}: {e}")
        return
    _emit_and_push([(uid, task.meeting_id, "Việc đã hoàn thành", text, data) for uid in targets])


# ------------------------------------------------------------------ Chủ trì / Thư ký sửa thời hạn
def _fmt_han(d):
    return d.strftime("%d/%m/%Y") if d else "không có hạn"


def update_task_deadline(task_id, user_id, raw_deadline, ly_do=None):
    """Chủ trì hoặc Thư ký của cuộc họp đặt / gia hạn / bỏ thời hạn một việc. Không áp dụng cho việc mà
    chính họ là R hoặc A (không tự gia hạn việc mình phải làm) — khi đó nhờ người còn lại. Hạn mới không
    được trước hôm nay (giờ Việt Nam); `raw_deadline` rỗng = bỏ hạn. Đổi hạn thì mốc nhắc hạn tính lại từ
    đầu và R/A nhận thông báo (chuông + push) kèm lý do nếu có."""
    task = db.session.get(MeetingTask, task_id)
    if not task:
        raise AppError(ErrorCode.NOT_FOUND, "Không tìm thấy công việc.")
    p = get_participant(task.meeting_id, user_id)
    roles = (p.roles or []) if p else []
    if not any(r in roles for r in MANAGER_ROLES):
        raise AppError(ErrorCode.FORBIDDEN, "Chỉ Chủ trì hoặc Thư ký của cuộc họp mới chỉnh được thời hạn công việc.")
    if any(a.user_id == user_id and a.vai_tro in TASK_ROLES for a in task.assignees):
        raise AppError(
            ErrorCode.FORBIDDEN,
            "Bạn đang được giao việc này (R/A) nên không tự chỉnh thời hạn của mình được — nhờ Chủ trì hoặc Thư ký còn lại.",
        )
    if task.trang_thai == TrangThaiCongViec.HOAN_THANH:
        raise AppError(ErrorCode.VALIDATION_ERROR, "Việc đã hoàn thành, không chỉnh thời hạn nữa.")
    if raw_deadline in (None, ""):
        new = None
    else:
        try:
            new = date.fromisoformat(str(raw_deadline)[:10])
        except ValueError:
            raise AppError(ErrorCode.VALIDATION_ERROR, "Thời hạn phải có dạng YYYY-MM-DD.")
        if new < _vn_now().date():
            raise AppError(ErrorCode.VALIDATION_ERROR, "Thời hạn mới không được trước hôm nay.")
    old = task.thoi_han
    if new == old:
        return _task_dict(task, user_id, manager=True)

    from app.models.User import User

    actor = db.session.get(User, user_id)
    who = "Chủ trì" if VaiTro.CHU_TRI in roles else "Thư ký"
    ly_do = (ly_do or "").strip()[:300] or None
    verb = "gia hạn" if old and new and new > old else "điều chỉnh thời hạn"
    text = (
        f'{who} {actor.ho_va_ten if actor else ""} đã {verb} việc "{task.ten_cong_viec}": '
        f"{_fmt_han(old)} → {_fmt_han(new)}." + (f" Lý do: {ly_do}" if ly_do else "")
    ).replace("  ", " ")[:1000]
    data = {"type": "TASK_DEADLINE_CHANGED", "task_id": task.id, "meeting_id": task.meeting_id}
    targets = {a.user_id for a in task.assignees if a.vai_tro in TASK_ROLES} - {user_id}
    try:
        task.thoi_han = new
        task.da_nhac = []  # hạn mới → nhắc trước hạn / quá hạn lại từ đầu
        task.updated_at = datetime.now(timezone.utc)
        for uid in targets:
            db.session.add(
                Notification(user_id=uid, meeting_id=task.meeting_id, loai=LoaiThongBao.GIAO_VIEC, noi_dung=text, du_lieu=data)
            )
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi chỉnh thời hạn công việc: {e}")
    payload = {"meeting_id": task.meeting_id, "task_id": task.id}
    for uid in {a.user_id for a in task.assignees} - targets:
        socketio.emit("tasks_updated", payload, room=user_room_name(uid))
    socketio.emit("tasks_updated", payload, room=meeting_room_name(task.meeting_id))
    if targets:
        _emit_and_push([(uid, task.meeting_id, "Thời hạn công việc thay đổi", text, data) for uid in targets])
    return _task_dict(task, user_id, manager=True)


# ------------------------------------------------------------------ nhắc hạn
def run_task_reminders(now=None):
    """Một lượt quét (gọi mỗi phút từ scheduler). Trả về số lượt nhắc."""
    vn = _vn_now(now)
    if vn.hour < REMIND_HOUR:
        return 0
    today = vn.date()
    tasks = MeetingTask.query.filter(
        MeetingTask.trang_thai != TrangThaiCongViec.HOAN_THANH,
        MeetingTask.thoi_han.isnot(None),
        MeetingTask.thoi_han <= today + timedelta(days=1),
    ).all()
    notices = []
    for t in tasks:
        done = set(t.da_nhac or [])
        if t.thoi_han < today and "qua_han" not in done:
            key, text = "qua_han", f'Việc "{t.ten_cong_viec}" đã quá hạn ({t.thoi_han.strftime("%d/%m/%Y")}).'
        elif t.thoi_han == today + timedelta(days=1) and "truoc_han" not in done:
            key, text = "truoc_han", f'Việc "{t.ten_cong_viec}" đến hạn vào ngày mai ({t.thoi_han.strftime("%d/%m/%Y")}).'
        else:
            continue
        t.da_nhac = sorted(done | {key})
        data = {"type": "TASK_DEADLINE", "task_id": t.id, "meeting_id": t.meeting_id}
        for uid in {a.user_id for a in t.assignees if a.vai_tro in TASK_ROLES}:
            db.session.add(
                Notification(user_id=uid, meeting_id=t.meeting_id, loai=LoaiThongBao.GIAO_VIEC, noi_dung=text, du_lieu=data)
            )
            notices.append((uid, t.meeting_id, "Nhắc hạn công việc", text, data))
    if notices:
        db.session.commit()
        _emit_and_push(notices)
    return len(notices)
