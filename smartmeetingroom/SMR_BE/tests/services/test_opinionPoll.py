"""Lấy ý kiến / biểu quyết NGOÀI cuộc họp."""

from datetime import datetime, timedelta, timezone

import pytest

from app.helpers.errors import AppError
from app.models import db
from app.models.DonVi import DonVi
from app.models.enums import TrangThaiLayYKien, TrangThaiPhieuYKien
from app.services.opinionPoll import (
    add_option,
    close_poll,
    create_poll,
    delete_poll,
    get_poll_detail,
    get_results,
    list_polls_for_user,
    remove_option,
    save_vote,
    update_poll,
)
from tests.helpers import create_user


def _don_vi(ten, truong_user_id=None):
    dv = DonVi(ten_don_vi=ten, truong_don_vi_user_id=truong_user_id)
    db.session.add(dv)
    db.session.commit()
    return dv


def _poll(creator_id, **over):
    data = {
        "tieu_de": "Chốt phương án nghỉ lễ",
        "cac_lua_chon": ["Đồng ý", "Không đồng ý"],
        "nguoi_cho_y_kien_ids": over.pop("nguoi_cho_y_kien_ids", []),
    }
    data.update(over)
    return create_poll(data, creator_id)


def test_create_requires_options_and_people(app):
    boss = create_user("poll_c1@example.com")

    with pytest.raises(ValueError):
        create_poll({"tieu_de": "A", "cac_lua_chon": ["Chỉ một"]}, boss.id)

    with pytest.raises(ValueError):
        create_poll({"tieu_de": "A", "cac_lua_chon": ["A", "B"]}, boss.id)  # chưa chọn ai

    with pytest.raises(ValueError):
        create_poll(
            {"tieu_de": "", "cac_lua_chon": ["A", "B"], "nguoi_cho_y_kien_ids": [boss.id]}, boss.id
        )

    with pytest.raises(ValueError):
        create_poll(
            {"tieu_de": "A", "cac_lua_chon": ["A", "A"], "nguoi_cho_y_kien_ids": [boss.id]}, boss.id
        )


def test_only_listed_people_can_see(app):
    boss = create_user("poll_s1@example.com")
    member = create_user("poll_s2@example.com")
    outsider = create_user("poll_s3@example.com")

    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id])

    assert get_poll_detail(poll.id, member.id)["duoc_bau"] is True
    assert get_poll_detail(poll.id, boss.id)["vai_tro_cua_toi"] == ["NGUOI_TAO"]
    with pytest.raises(AppError):
        get_poll_detail(poll.id, outsider.id)


def test_watcher_cannot_vote(app):
    boss = create_user("poll_w1@example.com")
    member = create_user("poll_w2@example.com")
    watcher = create_user("poll_w3@example.com")

    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id], nguoi_theo_doi_ids=[watcher.id])

    assert get_poll_detail(poll.id, watcher.id)["duoc_bau"] is False
    with pytest.raises(AppError):
        save_vote(poll.id, watcher.id, {"lua_chon": ["Đồng ý"]}, submit=True)


def test_secret_poll_is_anonymous_for_everyone(app):
    """Biểu quyết mật = ẩn danh: ai cũng thấy số phiếu, KHÔNG AI (kể cả người tạo) thấy ai chọn gì."""
    boss = create_user("poll_m1@example.com")
    member = create_user("poll_m2@example.com", "Người M")
    watcher = create_user("poll_m3@example.com")
    outsider = create_user("poll_m4@example.com")

    poll = _poll(
        boss.id,
        bi_mat=True,
        nguoi_cho_y_kien_ids=[member.id],
        nguoi_theo_doi_ids=[watcher.id],
    )
    save_vote(poll.id, member.id, {"lua_chon": ["Đồng ý"]}, submit=True)

    for uid in (boss.id, watcher.id, member.id):
        r = get_results(poll.id, uid)
        assert r["an_danh"] is True
        assert r["tally"]["Đồng ý"] == 1
        assert r["nguoi_theo_dap_an"]["Đồng ý"] == []
        # vẫn biết ai đã trả lời (để đôn đốc), nhưng không biết chọn gì
        assert [c["ho_va_ten"] for c in r["chi_tiet"]] == ["Người M"]
        assert r["chi_tiet"][0]["lua_chon"] == []
    with pytest.raises(AppError):
        get_results(poll.id, outsider.id)


def test_normal_poll_shows_who_chose_what_to_voters(app):
    boss = create_user("poll_n1@example.com")
    a = create_user("poll_n2@example.com", "Người A")
    b = create_user("poll_n3@example.com", "Người B")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[a.id, b.id])
    save_vote(poll.id, a.id, {"lua_chon": ["Đồng ý"]}, submit=True)

    r = get_results(poll.id, b.id)  # người được hỏi khác cũng xem được (kiểu Zalo)
    assert r["an_danh"] is False
    assert r["nguoi_theo_dap_an"]["Đồng ý"] == [{"user_id": a.id, "ho_va_ten": "Người A"}]


def test_submit_empty_withdraws_vote(app):
    boss = create_user("poll_w1@example.com")
    member = create_user("poll_w2@example.com")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id])

    save_vote(poll.id, member.id, {"lua_chon": ["Đồng ý"]}, submit=True)
    assert get_results(poll.id, boss.id)["tong_da_bau"] == 1

    # chạm lại đáp án đang chọn = bỏ chọn → rút phiếu
    assert save_vote(poll.id, member.id, {"lua_chon": []}, submit=True) is None
    r = get_results(poll.id, boss.id)
    assert r["tong_da_bau"] == 0
    assert r["tally"] == {"Đồng ý": 0, "Không đồng ý": 0}
    assert get_poll_detail(poll.id, member.id)["phieu_cua_toi"] is None
    # chưa có phiếu mà rút cũng không lỗi
    assert save_vote(poll.id, member.id, {"lua_chon": []}, submit=True) is None


def test_voter_adds_option_that_others_can_choose(app):
    boss = create_user("poll_o1@example.com")
    a = create_user("poll_o2@example.com", "Người A")
    b = create_user("poll_o3@example.com", "Người B")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[a.id, b.id])

    add_option(poll.id, a.id, "  Lùi   sang tuần sau ")
    detail = get_poll_detail(poll.id, a.id)
    assert detail["cac_lua_chon"] == ["Đồng ý", "Không đồng ý", "Lùi sang tuần sau"]
    assert detail["lua_chon_them"][0]["user_id"] == a.id
    assert detail["phieu_cua_toi"]["lua_chon"] == ["Lùi sang tuần sau"]  # thêm là chọn luôn

    # người khác chọn được lựa chọn mới, tính vào kết quả
    save_vote(poll.id, b.id, {"lua_chon": ["Lùi sang tuần sau"]}, submit=True)
    assert get_results(poll.id, boss.id)["tally"]["Lùi sang tuần sau"] == 2

    # gõ trùng (khác hoa thường) thì không thêm dòng mới
    add_option(poll.id, b.id, "lùi sang tuần sau")
    assert len(get_poll_detail(poll.id, b.id)["cac_lua_chon"]) == 3


def test_add_option_respects_setting_and_single_choice(app):
    boss = create_user("poll_o4@example.com")
    a = create_user("poll_o5@example.com")
    closed = _poll(boss.id, cho_y_kien_khac=False, nguoi_cho_y_kien_ids=[a.id])
    with pytest.raises(ValueError):
        add_option(closed.id, a.id, "Phương án C")

    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[a.id])
    save_vote(poll.id, a.id, {"lua_chon": ["Đồng ý"]}, submit=True)
    add_option(poll.id, a.id, "Phương án C")
    # phiếu chọn 1: thêm lựa chọn mới thì phiếu chuyển sang lựa chọn đó
    assert get_poll_detail(poll.id, a.id)["phieu_cua_toi"]["lua_chon"] == ["Phương án C"]

    multi = _poll(boss.id, cho_chon_nhieu=True, nguoi_cho_y_kien_ids=[a.id])
    save_vote(multi.id, a.id, {"lua_chon": ["Đồng ý"]}, submit=True)
    add_option(multi.id, a.id, "Phương án C")
    assert get_poll_detail(multi.id, a.id)["phieu_cua_toi"]["lua_chon"] == ["Đồng ý", "Phương án C"]


def test_remove_added_option_only_by_adder_or_creator_and_unused(app):
    boss = create_user("poll_r1@example.com")
    a = create_user("poll_r2@example.com")
    b = create_user("poll_r3@example.com")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[a.id, b.id])
    add_option(poll.id, a.id, "Gõ nhầm")

    with pytest.raises(AppError):  # người khác không gỡ được
        remove_option(poll.id, b.id, "Gõ nhầm")
    with pytest.raises(ValueError):  # đáp án gốc không gỡ được
        remove_option(poll.id, boss.id, "Đồng ý")

    remove_option(poll.id, a.id, "Gõ nhầm")
    detail = get_poll_detail(poll.id, a.id)
    assert "Gõ nhầm" not in detail["cac_lua_chon"]
    assert detail["phieu_cua_toi"] is None  # chỉ chọn mỗi lựa chọn đó → rút phiếu luôn

    add_option(poll.id, a.id, "Phương án C")
    save_vote(poll.id, b.id, {"lua_chon": ["Phương án C"]}, submit=True)
    with pytest.raises(ValueError):  # đã có người khác chọn
        remove_option(poll.id, boss.id, "Phương án C")


def test_draft_is_not_counted_until_submitted(app):
    boss = create_user("poll_d1@example.com")
    member = create_user("poll_d2@example.com")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id])

    vote = save_vote(poll.id, member.id, {"lua_chon": ["Đồng ý"]}, submit=False)
    assert vote.trang_thai == TrangThaiPhieuYKien.NHAP
    assert get_results(poll.id, boss.id)["tong_da_bau"] == 0

    vote = save_vote(poll.id, member.id, {"lua_chon": ["Không đồng ý"]}, submit=True)
    assert vote.trang_thai == TrangThaiPhieuYKien.DA_GUI
    results = get_results(poll.id, boss.id)
    assert results["tong_da_bau"] == 1
    assert results["tally"] == {"Đồng ý": 0, "Không đồng ý": 1}


def test_draft_skips_validation_but_submit_does_not(app):
    boss = create_user("poll_v1@example.com")
    member = create_user("poll_v2@example.com")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id])

    # Nháp thì chưa chọn gì cũng lưu được — người ta đang nghĩ dở
    save_vote(poll.id, member.id, {"lua_chon": []}, submit=False)

    # (Gửi rỗng không còn là lỗi: đó là rút phiếu — xem test_submit_empty_withdraws_vote.)
    with pytest.raises(ValueError):
        save_vote(poll.id, member.id, {"lua_chon": ["Đáp án lạ"]}, submit=True)


def test_single_choice_poll_rejects_multiple_answers(app):
    boss = create_user("poll_sc1@example.com")
    member = create_user("poll_sc2@example.com")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id])

    with pytest.raises(ValueError):
        save_vote(poll.id, member.id, {"lua_chon": ["Đồng ý", "Không đồng ý"]}, submit=True)

    multi = _poll(boss.id, cho_chon_nhieu=True, nguoi_cho_y_kien_ids=[member.id])
    save_vote(multi.id, member.id, {"lua_chon": ["Đồng ý", "Không đồng ý"]}, submit=True)
    assert get_results(multi.id, boss.id)["tally"] == {"Đồng ý": 1, "Không đồng ý": 1}


def test_other_opinion_only_when_allowed(app):
    boss = create_user("poll_o1@example.com")
    member = create_user("poll_o2@example.com")

    closed = _poll(boss.id, cho_y_kien_khac=False, nguoi_cho_y_kien_ids=[member.id])
    with pytest.raises(ValueError):
        save_vote(
            closed.id, member.id, {"lua_chon": ["Đồng ý"], "y_kien_khac": "Nên lùi 1 tuần"}, submit=True
        )

    opened = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id])  # mặc định cho_y_kien_khac = True
    save_vote(
        opened.id, member.id, {"lua_chon": ["Đồng ý"], "y_kien_khac": "Nên lùi 1 tuần"}, submit=True
    )
    assert get_results(opened.id, boss.id)["chi_tiet"][0]["y_kien_khac"] == "Nên lùi 1 tuần"


def test_unit_head_votes_once_for_all_their_units(app):
    """Trưởng của nhiều đơn vị cùng được hỏi thì cho ý kiến 1 lần, áp cho tất cả."""
    boss = create_user("poll_u1@example.com")
    head = create_user("poll_u2@example.com")
    dv1 = _don_vi("Phòng Đào tạo", head.id)
    dv2 = _don_vi("Phòng Khảo thí", head.id)

    poll = _poll(boss.id, don_vi_cho_y_kien_ids=[dv1.id, dv2.id])

    assert get_poll_detail(poll.id, head.id)["duoc_bau"] is True
    save_vote(poll.id, head.id, {"lua_chon": ["Đồng ý"]}, submit=True)

    results = get_results(poll.id, boss.id)
    assert results["tong_duoc_hoi"] == 1  # một người, không phải hai
    assert results["tong_da_bau"] == 1
    assert set(results["chi_tiet"][0]["dai_dien_don_vi"]) == {"Phòng Đào tạo", "Phòng Khảo thí"}


def test_unit_without_head_is_reported(app):
    boss = create_user("poll_nh1@example.com")
    dv = _don_vi("Phòng Chưa Có Trưởng")
    poll = _poll(boss.id, don_vi_cho_y_kien_ids=[dv.id])

    results = get_results(poll.id, boss.id)
    assert results["don_vi_khong_co_truong"] == ["Phòng Chưa Có Trưởng"]
    assert results["tong_duoc_hoi"] == 0


def test_person_counted_once_even_if_asked_twice(app):
    """Vừa được hỏi với tư cách cá nhân, vừa là trưởng đơn vị được hỏi — vẫn một phiếu."""
    boss = create_user("poll_dup1@example.com")
    head = create_user("poll_dup2@example.com")
    dv = _don_vi("Phòng Tổng hợp", head.id)

    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[head.id], don_vi_cho_y_kien_ids=[dv.id])
    assert get_results(poll.id, boss.id)["tong_duoc_hoi"] == 1


def test_closed_or_expired_poll_rejects_votes(app):
    boss = create_user("poll_cl1@example.com")
    member = create_user("poll_cl2@example.com")

    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id])
    close_poll(poll.id, boss.id)
    assert poll.trang_thai == TrangThaiLayYKien.DA_DONG
    with pytest.raises(ValueError):
        save_vote(poll.id, member.id, {"lua_chon": ["Đồng ý"]}, submit=True)

    expired = _poll(
        boss.id,
        nguoi_cho_y_kien_ids=[member.id],
        han_chot=(datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(),
    )
    assert get_poll_detail(expired.id, member.id)["dang_mo"] is False
    with pytest.raises(ValueError):
        save_vote(expired.id, member.id, {"lua_chon": ["Đồng ý"]}, submit=True)


def test_only_creator_can_close_update_delete(app):
    boss = create_user("poll_p1@example.com")
    member = create_user("poll_p2@example.com")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id])

    for fn in (
        lambda: close_poll(poll.id, member.id),
        lambda: update_poll(poll.id, {"tieu_de": "Đổi"}, member.id),
        lambda: delete_poll(poll.id, member.id),
    ):
        with pytest.raises(AppError):
            fn()


def test_cannot_change_options_after_someone_voted(app):
    boss = create_user("poll_ch1@example.com")
    member = create_user("poll_ch2@example.com")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id])

    # Chưa ai gửi: đổi thoải mái
    update_poll(poll.id, {"cac_lua_chon": ["Có", "Không", "Ý kiến khác"]}, boss.id)
    assert poll.cac_lua_chon == ["Có", "Không", "Ý kiến khác"]

    save_vote(poll.id, member.id, {"lua_chon": ["Có"]}, submit=True)
    with pytest.raises(ValueError):
        update_poll(poll.id, {"cac_lua_chon": ["A", "B"]}, boss.id)
    # Tiêu đề thì vẫn sửa được
    update_poll(poll.id, {"tieu_de": "Tên mới"}, boss.id)
    assert poll.tieu_de == "Tên mới"


def test_cannot_delete_after_someone_voted(app):
    boss = create_user("poll_del1@example.com")
    member = create_user("poll_del2@example.com")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[member.id])

    save_vote(poll.id, member.id, {"lua_chon": ["Đồng ý"]}, submit=True)
    with pytest.raises(ValueError):
        delete_poll(poll.id, boss.id)


def test_list_shows_polls_from_every_angle(app):
    boss = create_user("poll_l1@example.com")
    member = create_user("poll_l2@example.com")
    head = create_user("poll_l3@example.com")
    outsider = create_user("poll_l4@example.com")
    dv = _don_vi("Phòng Hành chính", head.id)

    p_created = _poll(boss.id, tieu_de="Do tôi tạo", nguoi_cho_y_kien_ids=[member.id])
    p_unit = _poll(boss.id, tieu_de="Hỏi đơn vị", don_vi_cho_y_kien_ids=[dv.id])

    assert {p["id"] for p in list_polls_for_user(boss.id)} == {p_created.id, p_unit.id}
    assert {p["id"] for p in list_polls_for_user(member.id)} == {p_created.id}
    assert {p["id"] for p in list_polls_for_user(head.id)} == {p_unit.id}
    assert list_polls_for_user(outsider.id) == []


def test_results_list_who_has_not_voted(app):
    boss = create_user("poll_nv1@example.com")
    a = create_user("poll_nv2@example.com", "Người A")
    b = create_user("poll_nv3@example.com", "Người B")
    poll = _poll(boss.id, nguoi_cho_y_kien_ids=[a.id, b.id])

    save_vote(poll.id, a.id, {"lua_chon": ["Đồng ý"]}, submit=True)
    results = get_results(poll.id, boss.id)

    assert results["tong_duoc_hoi"] == 2
    assert results["tong_da_bau"] == 1
    assert [x["ho_va_ten"] for x in results["chua_bau"]] == ["Người B"]
    assert results["nguoi_theo_dap_an"]["Đồng ý"] == [{"user_id": a.id, "ho_va_ten": "Người A"}]
