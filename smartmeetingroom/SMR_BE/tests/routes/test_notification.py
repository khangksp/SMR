from app.models import db
from app.models.Notification import Notification


def _seed(user_id, n):
    for i in range(n):
        db.session.add(Notification(user_id=user_id, loai="THU_MOI", noi_dung=f"TB {i}", is_read=(i % 2 == 0)))
    db.session.commit()


def test_notifications_pagination_unread_count_and_read_all(client, make_user):
    me, headers = make_user("notif_page@example.com")
    other, _ = make_user("notif_other@example.com")
    _seed(me["id"], 7)  # 4 đã đọc (0,2,4,6), 3 chưa đọc
    _seed(other["id"], 2)

    # mảng như cũ khi không có page; chỉ thấy của mình
    resp = client.get("/api/v1/notifications", headers=headers)
    assert len(resp.get_json()["data"]) == 7

    resp = client.get("/api/v1/notifications?page=1&page_size=3", headers=headers)
    body = resp.get_json()["data"]
    assert body["total"] == 7 and body["has_next"] is True and len(body["items"]) == 3

    resp = client.get("/api/v1/notifications?page=1&page_size=10&unread=1", headers=headers)
    assert resp.get_json()["data"]["total"] == 3

    resp = client.get("/api/v1/notifications/unread-count", headers=headers)
    assert resp.get_json()["data"]["count"] == 3

    resp = client.post("/api/v1/notifications/read-all", headers=headers)
    assert resp.get_json()["data"]["updated"] == 3
    assert client.get("/api/v1/notifications/unread-count", headers=headers).get_json()["data"]["count"] == 0
    # không đụng tới thông báo của người khác
    assert Notification.query.filter_by(user_id=other["id"], is_read=False).count() == 1

    resp = client.get("/api/v1/notifications?page=abc", headers=headers)
    assert resp.status_code == 400
