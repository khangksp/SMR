"""Gỡ chặn IP khẩn cấp — dùng khi chính quản trị viên bị chặn nhầm, không vào được trang Quản trị → Bảo mật.

    python scripts/unban_ip.py --list          # xem IP đang bị chặn
    python scripts/unban_ip.py 203.0.113.7     # gỡ một IP
    python scripts/unban_ip.py --all           # gỡ tất cả

Chạy bằng Docker:  docker compose exec api python scripts/unban_ip.py --all
Muốn tắt hẳn chặn tự động: đặt SECURITY_ENABLED=false trong SMR_BE/.env rồi khởi động lại api.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def main(argv):
    from config import Config

    if Config.SECURITY_STORE == "memory":
        print("SECURITY_STORE=memory: danh sách chặn nằm trong tiến trình BE — khởi động lại BE là hết chặn.")
        return 1
    from app.services import security

    if isinstance(security.store(), security._MemoryStore):
        print("Không kết nối được Redis — kiểm tra REDIS_HOST/REDIS_PORT (trong Docker hãy chạy bằng docker compose exec api).")
        return 1
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    if argv[0] == "--list":
        bans = security.list_bans()
        if not bans:
            print("Không có IP nào đang bị chặn.")
        for b in bans:
            print(f"{b['ip']:<40} đến {security._vn(b.get('until', ''))}  — {b.get('reason', '')}")
        return 0
    if argv[0] == "--all":
        n = security.unban_all(by="lệnh khẩn cấp")
        print(f"Đã gỡ chặn {n} IP.")
        return 0
    for ip in argv:
        print(f"{ip}: {'đã gỡ chặn' if security.unban(ip.strip(), by='lệnh khẩn cấp') else 'không bị chặn'}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
