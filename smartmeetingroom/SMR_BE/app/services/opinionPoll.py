"""Lấy ý kiến / biểu quyết NGOÀI cuộc họp.

Khác `votingSession.py` (biểu quyết trong phiên họp, đếm ngược vài chục giây, ai đang dự thì bầu):
phiếu ở đây sống độc lập với cuộc họp, có hạn chót tính bằng ngày, và phải chỉ định rõ ai được hỏi.

Bốn vai trò:
- Người tạo: sửa/đóng phiếu.
- Người cho ý kiến: được bầu.
- Người theo dõi: chỉ xem nội dung + kết quả.
- Đơn vị được hỏi: trưởng đơn vị trả lời thay. Một người làm trưởng nhiều đơn vị thì vẫn chỉ bầu
  MỘT lần, phiếu đó tính cho mọi đơn vị họ đại diện.

Cách bầu theo kiểu bình chọn Zalo (user chốt 28/11/2026): chạm đáp án là gửi luôn, chạm lại là bỏ chọn
(bỏ hết thì rút phiếu); phiếu cho phép thì người được hỏi thêm được lựa chọn mới. Ai liên quan cũng xem
được số phiếu; phiếu thường xem được AI chọn gì, phiếu MẬT thì không ai xem được (kể cả người tạo).
"""

from datetime import datetime, timezone

from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.DonVi import DonVi
from app.models.OpinionPoll.opinion_poll import OpinionPoll
from app.models.OpinionPoll.opinion_poll_target import OpinionPollTarget
from app.models.OpinionPoll.opinion_poll_vote import OpinionPollVote
from app.models.User import User
from app.models.enums import TrangThaiLayYKien, TrangThaiPhieuYKien, VaiTroLayYKien


def _parse_deadline(raw):
    if raw in (None, ""):
        return None
    try:
        value = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
    except ValueError:
        raise ValueError("han_chot không đúng định dạng ngày giờ.")
    # Chuẩn hoá về UTC không có tzinfo cho khớp cách lưu của các bảng khác (xem DateTimeHelper).
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def get_poll(poll_id):
    poll = db.session.get(OpinionPoll, poll_id)
    if not poll:
        raise ValueError("Không tìm thấy nội dung lấy ý kiến.")
    return poll


def is_expired(poll):
    """Quá hạn chót thì coi như đã đóng, khỏi phải chờ ai bấm nút đóng."""
    if not poll.han_chot:
        return False
    return datetime.now(timezone.utc).replace(tzinfo=None) > poll.han_chot


def is_open(poll):
    return poll.trang_thai == TrangThaiLayYKien.DANG_MO and not is_expired(poll)


# ---------------------------------------------------------------- quyền


def _units_led_by(user_id):
    """Các đơn vị mà người này làm trưởng — họ trả lời thay cho những đơn vị đó."""
    return DonVi.query.filter_by(truong_don_vi_user_id=user_id).all()


def get_my_roles(poll, user_id):
    """Người này dính tới phiếu với (những) tư cách nào. Trả về set rỗng = không liên quan."""
    roles = set()
    if poll.created_by == user_id:
        roles.add("NGUOI_TAO")

    led_unit_ids = {d.id for d in _units_led_by(user_id)}
    for t in poll.targets:
        if t.user_id == user_id:
            roles.add(t.vai_tro)
        elif t.don_vi_id is not None and t.don_vi_id in led_unit_ids:
            # Được hỏi với tư cách trưởng đơn vị
            roles.add(t.vai_tro)
    return roles


def assert_can_see(poll, user_id):
    roles = get_my_roles(poll, user_id)
    if not roles:
        raise AppError(ErrorCode.ROLE_NOT_ALLOWED, "Bạn không nằm trong danh sách của nội dung này.")
    return roles


def can_see_results(poll, user_id):
    """Ai liên quan tới phiếu cũng xem được SỐ PHIẾU. Phiếu mật chỉ giấu ai chọn gì (xem `get_results`).
    Giao diện tự giấu phần trăm với người chưa bầu để họ không bầu theo số đông."""
    return bool(get_my_roles(poll, user_id))


def related_user_ids(poll):
    """Mọi người dính tới phiếu: người tạo, người được hỏi / theo dõi, trưởng các đơn vị được hỏi."""
    ids = {poll.created_by} if poll.created_by else set()
    for t in poll.targets:
        if t.user_id:
            ids.add(t.user_id)
        elif t.don_vi is not None and t.don_vi.truong_don_vi_user_id:
            ids.add(t.don_vi.truong_don_vi_user_id)
    return ids


def broadcast_poll_updated(poll):
    """Có người gửi ý kiến / phiếu bị sửa, đóng ⇒ trang của mọi người liên quan tự tải lại
    (kết quả của người tạo nhảy ngay khi có phiếu mới — trước đây phải F5)."""
    from app.extensions import socketio  # import muộn: service không phụ thuộc socket khi test
    from app.helpers.SocketRoomHelper import user_room_name

    payload = {"poll_id": poll.id}
    for uid in related_user_ids(poll):
        socketio.emit("opinion_poll_updated", payload, room=user_room_name(uid))


def can_vote(poll, user_id):
    return VaiTroLayYKien.NGUOI_CHO_Y_KIEN in get_my_roles(poll, user_id)


def assert_owner(poll, user_id):
    if poll.created_by != user_id:
        raise AppError(ErrorCode.ROLE_NOT_ALLOWED, "Chỉ người tạo mới sửa được nội dung này.")


# ---------------------------------------------------------------- tạo / sửa


def _replace_targets(poll, data):
    """Gán lại TOÀN BỘ danh sách người/đơn vị của phiếu theo payload."""
    nguoi_cho_y_kien = data.get("nguoi_cho_y_kien_ids") or []
    don_vi_cho_y_kien = data.get("don_vi_cho_y_kien_ids") or []
    nguoi_theo_doi = data.get("nguoi_theo_doi_ids") or []

    if not nguoi_cho_y_kien and not don_vi_cho_y_kien:
        raise ValueError("Phải chọn ít nhất một người hoặc một đơn vị để lấy ý kiến.")

    for user_id in set(nguoi_cho_y_kien) | set(nguoi_theo_doi):
        if not db.session.get(User, user_id):
            raise ValueError(f"Không tìm thấy người dùng #{user_id}.")
    for don_vi_id in set(don_vi_cho_y_kien):
        if not db.session.get(DonVi, don_vi_id):
            raise ValueError(f"Không tìm thấy đơn vị #{don_vi_id}.")

    OpinionPollTarget.query.filter_by(poll_id=poll.id).delete()

    for user_id in dict.fromkeys(nguoi_cho_y_kien):
        db.session.add(
            OpinionPollTarget(
                poll_id=poll.id, user_id=user_id, vai_tro=VaiTroLayYKien.NGUOI_CHO_Y_KIEN
            )
        )
    for don_vi_id in dict.fromkeys(don_vi_cho_y_kien):
        db.session.add(
            OpinionPollTarget(
                poll_id=poll.id, don_vi_id=don_vi_id, vai_tro=VaiTroLayYKien.NGUOI_CHO_Y_KIEN
            )
        )
    # Vừa cho ý kiến vừa theo dõi thì giữ vai cho ý kiến (quyền rộng hơn), khỏi tạo 2 dòng.
    for user_id in dict.fromkeys(nguoi_theo_doi):
        if user_id in nguoi_cho_y_kien:
            continue
        db.session.add(
            OpinionPollTarget(
                poll_id=poll.id, user_id=user_id, vai_tro=VaiTroLayYKien.NGUOI_THEO_DOI
            )
        )


def _validate_options(cac_lua_chon):
    if not isinstance(cac_lua_chon, list):
        raise ValueError("cac_lua_chon phải là danh sách.")
    options = [str(o).strip() for o in cac_lua_chon if str(o).strip()]
    if len(options) < 2:
        raise ValueError("Phải có ít nhất 2 lựa chọn.")
    if len(set(options)) != len(options):
        raise ValueError("Các lựa chọn không được trùng nhau.")
    return options


def create_poll(data, current_user_id):
    tieu_de = (data.get("tieu_de") or "").strip()
    if not tieu_de:
        raise ValueError("tieu_de là bắt buộc.")

    options = _validate_options(data.get("cac_lua_chon"))
    han_chot = _parse_deadline(data.get("han_chot"))

    try:
        poll = OpinionPoll(
            tieu_de=tieu_de,
            noi_dung=(data.get("noi_dung") or None),
            cac_lua_chon=options,
            cho_chon_nhieu=bool(data.get("cho_chon_nhieu")),
            cho_y_kien_khac=bool(data.get("cho_y_kien_khac", True)),
            bi_mat=bool(data.get("bi_mat")),
            han_chot=han_chot,
            created_by=current_user_id,
        )
        db.session.add(poll)
        db.session.flush()  # cần poll.id trước khi tạo target
        _replace_targets(poll, data)
        db.session.commit()
        return poll
    except ValueError:
        db.session.rollback()
        raise
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi tạo nội dung lấy ý kiến: {str(e)}")


def update_poll(poll_id, data, current_user_id):
    """Sửa phiếu. Khi ĐÃ CÓ người gửi ý kiến thì không cho đổi các lựa chọn nữa — đổi lúc đó là
    làm hỏng phiếu người ta đã bầu."""
    poll = get_poll(poll_id)
    assert_owner(poll, current_user_id)

    da_co_phieu = (
        OpinionPollVote.query.filter_by(poll_id=poll.id, trang_thai=TrangThaiPhieuYKien.DA_GUI).count() > 0
    )

    try:
        if "tieu_de" in data:
            tieu_de = (data.get("tieu_de") or "").strip()
            if not tieu_de:
                raise ValueError("tieu_de là bắt buộc.")
            poll.tieu_de = tieu_de
        if "noi_dung" in data:
            poll.noi_dung = data.get("noi_dung") or None
        if "han_chot" in data:
            poll.han_chot = _parse_deadline(data.get("han_chot"))
        if "bi_mat" in data:
            poll.bi_mat = bool(data.get("bi_mat"))

        if "cac_lua_chon" in data or "cho_chon_nhieu" in data or "cho_y_kien_khac" in data:
            if da_co_phieu:
                raise ValueError("Đã có người gửi ý kiến nên không đổi được các lựa chọn nữa.")
            if "cac_lua_chon" in data:
                poll.cac_lua_chon = _validate_options(data.get("cac_lua_chon"))
                # lựa chọn người khác thêm mà người tạo đã xoá khỏi danh sách thì bỏ luôn dấu "ai thêm"
                poll.lua_chon_them = [
                    x for x in (poll.lua_chon_them or []) if x.get("lua_chon") in poll.cac_lua_chon
                ] or None
            if "cho_chon_nhieu" in data:
                poll.cho_chon_nhieu = bool(data.get("cho_chon_nhieu"))
            if "cho_y_kien_khac" in data:
                poll.cho_y_kien_khac = bool(data.get("cho_y_kien_khac"))

        if any(k in data for k in ("nguoi_cho_y_kien_ids", "don_vi_cho_y_kien_ids", "nguoi_theo_doi_ids")):
            _replace_targets(poll, data)

        db.session.commit()
        return poll
    except ValueError:
        db.session.rollback()
        raise
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi sửa nội dung lấy ý kiến: {str(e)}")


def close_poll(poll_id, current_user_id):
    poll = get_poll(poll_id)
    assert_owner(poll, current_user_id)
    if poll.trang_thai == TrangThaiLayYKien.DA_DONG:
        return poll
    try:
        poll.trang_thai = TrangThaiLayYKien.DA_DONG
        poll.closed_at = datetime.now(timezone.utc)
        db.session.commit()
        return poll
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi đóng nội dung lấy ý kiến: {str(e)}")


def delete_poll(poll_id, current_user_id):
    poll = get_poll(poll_id)
    assert_owner(poll, current_user_id)
    if OpinionPollVote.query.filter_by(
        poll_id=poll.id, trang_thai=TrangThaiPhieuYKien.DA_GUI
    ).count():
        raise ValueError("Đã có người gửi ý kiến nên không xoá được — hãy đóng nội dung này.")
    try:
        db.session.delete(poll)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi xoá nội dung lấy ý kiến: {str(e)}")


# ---------------------------------------------------------------- xem


def list_polls_for_user(current_user_id, only_open=False):
    """Mọi phiếu người này được tạo, được hỏi, được theo dõi, hoặc được hỏi qua đơn vị họ làm
    trưởng. Trả về kèm tư cách + đã bầu hay chưa để màn danh sách không phải gọi thêm API."""
    led_unit_ids = [d.id for d in _units_led_by(current_user_id)]

    conditions = [
        OpinionPoll.created_by == current_user_id,
        OpinionPoll.id.in_(
            db.session.query(OpinionPollTarget.poll_id).filter(
                OpinionPollTarget.user_id == current_user_id
            )
        ),
    ]
    if led_unit_ids:
        conditions.append(
            OpinionPoll.id.in_(
                db.session.query(OpinionPollTarget.poll_id).filter(
                    OpinionPollTarget.don_vi_id.in_(led_unit_ids)
                )
            )
        )

    polls = (
        OpinionPoll.query.filter(db.or_(*conditions))
        .order_by(OpinionPoll.created_at.desc())
        .all()
    )
    if only_open:
        polls = [p for p in polls if is_open(p)]

    my_votes = {
        v.poll_id: v
        for v in OpinionPollVote.query.filter(
            OpinionPollVote.user_id == current_user_id,
            OpinionPollVote.poll_id.in_([p.id for p in polls] or [0]),
        ).all()
    }

    items = []
    for poll in polls:
        my_vote = my_votes.get(poll.id)
        items.append(
            {
                **poll.to_dict(),
                "dang_mo": is_open(poll),
                "vai_tro_cua_toi": sorted(get_my_roles(poll, current_user_id)),
                "duoc_bau": can_vote(poll, current_user_id),
                "xem_duoc_ket_qua": can_see_results(poll, current_user_id),
                "phieu_cua_toi": my_vote.to_dict() if my_vote else None,
            }
        )
    return items


def get_poll_detail(poll_id, current_user_id):
    poll = get_poll(poll_id)
    roles = assert_can_see(poll, current_user_id)
    my_vote = OpinionPollVote.query.filter_by(poll_id=poll.id, user_id=current_user_id).first()
    return {
        **poll.to_dict(),
        "dang_mo": is_open(poll),
        "vai_tro_cua_toi": sorted(roles),
        "duoc_bau": can_vote(poll, current_user_id),
        "xem_duoc_ket_qua": can_see_results(poll, current_user_id),
        "targets": [t.to_dict() for t in poll.targets],
        "phieu_cua_toi": my_vote.to_dict() if my_vote else None,
    }


# ---------------------------------------------------------------- bầu


def _assert_can_vote_now(poll, user_id):
    if not can_vote(poll, user_id):
        raise AppError(ErrorCode.ROLE_NOT_ALLOWED, "Bạn không có quyền cho ý kiến ở nội dung này.")
    if not is_open(poll):
        raise ValueError("Nội dung lấy ý kiến đã đóng hoặc quá hạn.")


def save_vote(poll_id, current_user_id, data, submit):
    """Gửi chính thức (submit=True) hoặc lưu nháp (submit=False — API cũ, giao diện không dùng nữa).

    Gửi mà KHÔNG chọn gì (và không có ý kiến khác) = RÚT PHIẾU: xoá phiếu, trả về None — giao diện
    chạm lại đáp án đang chọn để bỏ chọn. Gửi xong vẫn đổi được khi phiếu còn mở.
    """
    poll = get_poll(poll_id)
    _assert_can_vote_now(poll, current_user_id)

    raw = data.get("lua_chon")
    lua_chon = [str(x) for x in raw] if isinstance(raw, list) else ([str(raw)] if raw else [])
    lua_chon = list(dict.fromkeys(lua_chon))  # bấm nhanh hai lần không thành hai phiếu
    y_kien_khac = (data.get("y_kien_khac") or "").strip() or None

    vote = OpinionPollVote.query.filter_by(poll_id=poll.id, user_id=current_user_id).first()

    if submit:
        invalid = [x for x in lua_chon if x not in (poll.cac_lua_chon or [])]
        if invalid:
            raise ValueError(f"Lựa chọn không hợp lệ: {', '.join(invalid)}.")
        if not poll.cho_chon_nhieu and len(lua_chon) > 1:
            raise ValueError("Nội dung này chỉ cho chọn một đáp án.")
        if y_kien_khac and not poll.cho_y_kien_khac:
            raise ValueError("Nội dung này không nhận ý kiến khác.")
        if not lua_chon and not y_kien_khac:
            if vote:
                try:
                    db.session.delete(vote)
                    db.session.commit()
                except Exception as e:
                    db.session.rollback()
                    raise Exception(f"Đã xảy ra lỗi khi rút phiếu: {str(e)}")
            return None

    try:
        if not vote:
            vote = OpinionPollVote(poll_id=poll.id, user_id=current_user_id)
            db.session.add(vote)
        vote.lua_chon = lua_chon
        vote.y_kien_khac = y_kien_khac
        if submit:
            vote.trang_thai = TrangThaiPhieuYKien.DA_GUI
            vote.submitted_at = datetime.now(timezone.utc)
        else:
            vote.trang_thai = TrangThaiPhieuYKien.NHAP
            vote.submitted_at = None
        db.session.commit()
        return vote
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi lưu ý kiến: {str(e)}")


MAX_OPTION_LEN = 200


def add_option(poll_id, current_user_id, raw_text):
    """Người được hỏi THÊM một lựa chọn mới (phiếu bật `cho_y_kien_khac`) và chọn luôn nó.

    Lựa chọn mới nằm chung danh sách — ai cũng chọn được, tính phần trăm như đáp án gốc. Gõ trùng
    một lựa chọn đã có (không phân biệt hoa thường) thì coi như chọn lựa chọn đó, không thêm dòng mới.
    """
    poll = get_poll(poll_id)
    _assert_can_vote_now(poll, current_user_id)
    if not poll.cho_y_kien_khac:
        raise ValueError("Nội dung này không cho thêm lựa chọn.")
    text = " ".join(str(raw_text or "").split())
    if not text:
        raise ValueError("Nhập nội dung lựa chọn.")
    if len(text) > MAX_OPTION_LEN:
        raise ValueError(f"Lựa chọn dài tối đa {MAX_OPTION_LEN} ký tự.")

    options = list(poll.cac_lua_chon or [])
    existing = next((o for o in options if o.casefold() == text.casefold()), None)
    try:
        if existing is None:
            user = db.session.get(User, current_user_id)
            # gán list MỚI (không sửa tại chỗ) để SQLAlchemy biết cột JSON đã đổi
            poll.cac_lua_chon = options + [text]
            poll.lua_chon_them = list(poll.lua_chon_them or []) + [
                {
                    "lua_chon": text,
                    "user_id": current_user_id,
                    "ho_va_ten": user.ho_va_ten if user else None,
                }
            ]
            chosen = text
        else:
            chosen = existing

        vote = OpinionPollVote.query.filter_by(poll_id=poll.id, user_id=current_user_id).first()
        if not vote:
            vote = OpinionPollVote(poll_id=poll.id, user_id=current_user_id)
            db.session.add(vote)
        current = list(vote.lua_chon or []) if vote.trang_thai == TrangThaiPhieuYKien.DA_GUI else []
        if poll.cho_chon_nhieu:
            vote.lua_chon = current + ([chosen] if chosen not in current else [])
        else:
            vote.lua_chon = [chosen]
        vote.trang_thai = TrangThaiPhieuYKien.DA_GUI
        vote.submitted_at = datetime.now(timezone.utc)
        db.session.commit()
        return poll
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi thêm lựa chọn: {str(e)}")


def remove_option(poll_id, current_user_id, raw_text):
    """Gỡ một lựa chọn do người được hỏi thêm vào — chỉ người thêm hoặc người tạo phiếu, và chỉ khi
    CHƯA AI KHÁC chọn nó (gõ nhầm thì tự gỡ được; đã có người khác chọn thì phải giữ phiếu của họ)."""
    poll = get_poll(poll_id)
    if not is_open(poll):
        raise ValueError("Nội dung lấy ý kiến đã đóng hoặc quá hạn.")
    text = str(raw_text or "")
    added = next((x for x in (poll.lua_chon_them or []) if x.get("lua_chon") == text), None)
    if added is None:
        raise ValueError("Chỉ gỡ được lựa chọn do người được hỏi thêm vào.")
    adder_id = added.get("user_id")
    if current_user_id not in (adder_id, poll.created_by):
        raise AppError(ErrorCode.ROLE_NOT_ALLOWED, "Chỉ người thêm lựa chọn hoặc người tạo mới gỡ được.")

    votes = OpinionPollVote.query.filter_by(poll_id=poll.id).all()
    if any(v.user_id != adder_id and text in (v.lua_chon or []) for v in votes):
        raise ValueError("Đã có người khác chọn lựa chọn này nên không gỡ được.")
    try:
        poll.cac_lua_chon = [o for o in (poll.cac_lua_chon or []) if o != text]
        poll.lua_chon_them = [x for x in (poll.lua_chon_them or []) if x.get("lua_chon") != text] or None
        for v in votes:
            if text in (v.lua_chon or []):
                v.lua_chon = [o for o in v.lua_chon if o != text]
                if not v.lua_chon and not v.y_kien_khac:
                    db.session.delete(v)
        db.session.commit()
        return poll
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gỡ lựa chọn: {str(e)}")


# ---------------------------------------------------------------- kết quả


def _expected_voters(poll):
    """Ai được trông đợi sẽ bầu: các cá nhân được hỏi + trưởng của các đơn vị được hỏi.

    Trả về dict {user_id: [tên đơn vị họ đại diện]} — đơn vị rỗng nghĩa là được hỏi với tư cách
    cá nhân. Một người vừa là cá nhân vừa là trưởng đơn vị thì vẫn chỉ đếm MỘT lần.
    """
    expected = {}
    for t in poll.targets:
        if t.vai_tro != VaiTroLayYKien.NGUOI_CHO_Y_KIEN:
            continue
        if t.user_id is not None:
            expected.setdefault(t.user_id, [])
        elif t.don_vi is not None and t.don_vi.truong_don_vi_user_id is not None:
            expected.setdefault(t.don_vi.truong_don_vi_user_id, []).append(t.don_vi.ten_don_vi)
    return expected


def get_results(poll_id, current_user_id):
    """Kết quả + đủ dữ liệu để lọc theo đáp án / cá nhân / đơn vị ở phía giao diện.

    Phiếu MẬT (`an_danh`): vẫn trả số phiếu từng đáp án và ai đã / chưa trả lời (để đôn đốc), nhưng
    KHÔNG trả ai chọn gì — `nguoi_theo_dap_an` rỗng, `chi_tiet[].lua_chon` rỗng, ý kiến khác không tên.
    """
    poll = get_poll(poll_id)
    if not can_see_results(poll, current_user_id):
        raise AppError(ErrorCode.ROLE_NOT_ALLOWED, "Bạn không nằm trong danh sách của nội dung này.")

    an_danh = bool(poll.bi_mat)
    expected = _expected_voters(poll)
    submitted = OpinionPollVote.query.filter_by(
        poll_id=poll.id, trang_thai=TrangThaiPhieuYKien.DA_GUI
    ).order_by(OpinionPollVote.submitted_at.asc(), OpinionPollVote.id.asc()).all()

    tally = {option: 0 for option in (poll.cac_lua_chon or [])}
    # Ai chọn đáp án nào — bấm vào đáp án / "xem người bình chọn" là thấy (kiểu Zalo). Phiếu mật: rỗng.
    nguoi_theo_dap_an = {option: [] for option in (poll.cac_lua_chon or [])}
    cac_y_kien_khac = []
    chi_tiet = []

    for vote in submitted:
        ten = vote.user.ho_va_ten if vote.user else f"User #{vote.user_id}"
        don_vi_dai_dien = expected.get(vote.user_id) or []
        # Người bầu với tư cách cá nhân thì quy về đơn vị họ đang công tác, cho bộ lọc theo đơn vị
        # không bỏ sót ai.
        don_vi_cua_nguoi = (
            vote.user.don_vi.ten_don_vi if vote.user and vote.user.don_vi else None
        )
        for option in vote.lua_chon or []:
            if option in tally:
                tally[option] += 1
                if not an_danh:
                    nguoi_theo_dap_an[option].append({"user_id": vote.user_id, "ho_va_ten": ten})
        if vote.y_kien_khac:  # ý kiến gõ tay từ trước khi đổi sang "thêm lựa chọn"
            cac_y_kien_khac.append({"ho_va_ten": None if an_danh else ten, "noi_dung": vote.y_kien_khac})
        chi_tiet.append(
            {
                "user_id": vote.user_id,
                "ho_va_ten": ten,
                "don_vi": don_vi_cua_nguoi,
                "dai_dien_don_vi": don_vi_dai_dien,
                "lua_chon": [] if an_danh else (vote.lua_chon or []),
                "y_kien_khac": None if an_danh else vote.y_kien_khac,
                "submitted_at": vote.to_dict()["submitted_at"],
            }
        )

    da_bau_ids = {v.user_id for v in submitted}
    chua_bau = []
    for user_id, don_vi_names in expected.items():
        if user_id in da_bau_ids:
            continue
        user = db.session.get(User, user_id)
        chua_bau.append(
            {
                "user_id": user_id,
                "ho_va_ten": user.ho_va_ten if user else f"User #{user_id}",
                "dai_dien_don_vi": don_vi_names,
            }
        )

    # Đơn vị được hỏi nhưng CHƯA CÓ TRƯỞNG thì không ai trả lời thay được — phải nói ra, nếu không
    # người tạo cứ ngồi chờ mãi một lá phiếu không bao giờ tới.
    don_vi_khong_co_truong = [
        t.don_vi.ten_don_vi
        for t in poll.targets
        if t.vai_tro == VaiTroLayYKien.NGUOI_CHO_Y_KIEN
        and t.don_vi is not None
        and t.don_vi.truong_don_vi_user_id is None
    ]

    return {
        "poll": poll.to_dict(),
        "dang_mo": is_open(poll),
        "an_danh": an_danh,
        "tally": tally,
        "nguoi_theo_dap_an": nguoi_theo_dap_an,
        "cac_y_kien_khac": cac_y_kien_khac,
        "chi_tiet": chi_tiet,
        "chua_bau": chua_bau,
        "tong_duoc_hoi": len(expected),
        "tong_da_bau": len(submitted),
        "don_vi_khong_co_truong": don_vi_khong_co_truong,
    }
