"""Hằng số trạng thái/vai trò dùng chung giữa models/services/routes — tránh rải chuỗi
literal rải rác gây lỗi gõ nhầm. Không phải bảng DB nên KHÔNG cần import vào models/__init__.py.
"""


class VaiTro:
    CHU_TRI = "CHU_TRI"
    THU_KY = "THU_KY"
    DON_VI_THAM_VAN = "DON_VI_THAM_VAN"
    THANH_VIEN = "THANH_VIEN"
    # Không phải 1 trong 4 vai trò cố định của spec — là quyền TẠM THỜI do Chủ trì gán thêm cho 1
    # người tham dự đang có trong cuộc họp (không thay thế vai trò gốc của họ).
    # Phạm vi hiện tại: được xem/xử lý "Yêu cầu hỗ trợ" như Chủ trì/Thư ký.
    HO_TRO_DIEU_HANH = "HO_TRO_DIEU_HANH"
    ALL = [CHU_TRI, THU_KY, DON_VI_THAM_VAN, THANH_VIEN, HO_TRO_DIEU_HANH]


class TrangThaiMoiHop:
    CHO_PHAN_HOI = "CHO_PHAN_HOI"
    DA_CHAP_NHAN = "DA_CHAP_NHAN"
    TU_CHOI = "TU_CHOI"


class TrangThaiDenHop:
    """Giờ đến so với giờ họp — tính từ checked_in_at, không lưu DB."""
    SOM = "SOM"
    DUNG_GIO = "DUNG_GIO"
    TRE = "TRE"


class TrangThaiDiemDanh:
    CHUA_DIEM_DANH = "CHUA_DIEM_DANH"
    CO_MAT = "CO_MAT"
    VANG_MAT = "VANG_MAT"


class HinhThucThamDu:
    """Tham dự TẠI PHÒNG hay TỪ XA (đi công tác, ở cơ sở khác) — yêu cầu của CBHD 17/10/2026.
    Người trực tuyến nghe/nói/xem chia sẻ màn hình qua WebRTC trên web và điểm danh trực tuyến,
    không cần quét QR trong phòng."""

    TRUC_TIEP = "TRUC_TIEP"
    TRUC_TUYEN = "TRUC_TUYEN"
    ALL = [TRUC_TIEP, TRUC_TUYEN]


class LoaiCuocHop:
    CO_BIEU_QUYET = "CO_BIEU_QUYET"
    KHONG_BIEU_QUYET = "KHONG_BIEU_QUYET"
    ALL = [CO_BIEU_QUYET, KHONG_BIEU_QUYET]


class TrangThaiCuocHop:
    DANG_CHUAN_BI_TAI_LIEU = "DANG_CHUAN_BI_TAI_LIEU"
    DA_LEN_LICH = "DA_LEN_LICH"
    DANG_DIEN_RA = "DANG_DIEN_RA"
    DA_KET_THUC = "DA_KET_THUC"
    DA_HUY = "DA_HUY"
    ALL = ("DANG_CHUAN_BI_TAI_LIEU", "DA_LEN_LICH", "DANG_DIEN_RA", "DA_KET_THUC", "DA_HUY")


class TrangThaiTaiLieu:
    DANG_SOAN = "DANG_SOAN"
    CHO_CHU_TRI_DUYET = "CHO_CHU_TRI_DUYET"
    DANG_THAM_VAN = "DANG_THAM_VAN"
    DA_NHAN_GOP_Y = "DA_NHAN_GOP_Y"
    CHO_DUYET_CUOI = "CHO_DUYET_CUOI"
    DA_CHOT = "DA_CHOT"


class LoaiThongBao:
    THU_MOI = "THU_MOI"
    NHAC_LICH = "NHAC_LICH"
    TAI_LIEU_CHOT = "TAI_LIEU_CHOT"
    BIEN_BAN_CONG_BO = "BIEN_BAN_CONG_BO"
    # Gửi tới Chủ trì/Thư ký/Hỗ trợ điều hành khi có người gửi yêu cầu hỗ trợ trong cuộc họp
    YEU_CAU_HO_TRO = "YEU_CAU_HO_TRO"
    # Email + chuông (services/meetingMail.py)
    BAT_DAU_HOP = "BAT_DAU_HOP"
    THAY_DOI_LICH = "THAY_DOI_LICH"
    HUY_HOP = "HUY_HOP"
    TAI_LIEU = "TAI_LIEU"  # tài liệu chờ mình xử lý, sắp hết hạn duyệt, đã gia hạn
    LAY_Y_KIEN = "LAY_Y_KIEN"  # được hỏi / được theo dõi một nội dung lấy ý kiến ngoài cuộc họp
    GIAO_VIEC = "GIAO_VIEC"  # được giao việc trong biên bản đã duyệt, nhắc hạn việc (services/meetingTask.py)
    BIEN_BAN_DUYET = "BIEN_BAN_DUYET"  # biên bản chờ Chủ trì duyệt / bị trả lại cho Thư ký (services/meetingMail.py)


class TrangThaiCongViec:
    """Trạng thái công việc giao trong biên bản (MeetingTask)."""

    CHUA_LAM = "CHUA_LAM"
    DANG_LAM = "DANG_LAM"
    HOAN_THANH = "HOAN_THANH"


class TrangThaiSTT:
    """Trạng thái gửi 1 bản ghi âm sang AI Meeting để chuyển thành văn bản."""

    CHO_XU_LY = "CHO_XU_LY"
    DANG_XU_LY = "DANG_XU_LY"
    HOAN_THANH = "HOAN_THANH"
    LOI = "LOI"
    TAT = "TAT"  # tích hợp đang tắt (không cấu hình AI_MEETING_STT_URL)


class TrangThaiPhatBieu:
    DANG_CHO = "DANG_CHO"
    DA_CHAP_NHAN = "DA_CHAP_NHAN"
    TU_CHOI = "TU_CHOI"
    DA_HUY = "DA_HUY"
    DA_PHAT_BIEU = "DA_PHAT_BIEU"


class TrangThaiPhien:
    """Dùng chung cho các phiên trạng thái đơn giản kiểu bật/tắt (chia sẻ màn hình...)."""

    ACTIVE = "ACTIVE"
    ENDED = "ENDED"


class TrangThaiPhienBieuQuyet:
    DANG_DIEN_RA = "DANG_DIEN_RA"
    DA_KET_THUC = "DA_KET_THUC"


class TrangThaiBienBan:
    DU_THAO = "DU_THAO"
    CHO_DUYET = "CHO_DUYET"
    DA_DUYET = "DA_DUYET"


class TrangThaiPhong:
    SAN_SANG = "SAN_SANG"
    DANG_SU_DUNG = "DANG_SU_DUNG"
    BAO_TRI = "BAO_TRI"
    ALL = [SAN_SANG, DANG_SU_DUNG, BAO_TRI]


class TrangThaiYeuCauHoTro:
    CHO_XU_LY = "CHO_XU_LY"
    DA_XU_LY = "DA_XU_LY"
    DA_HUY = "DA_HUY"


class TrangThaiLayYKien:
    """Trạng thái của 1 phiếu lấy ý kiến NGOÀI cuộc họp (models/OpinionPoll/)."""

    DANG_MO = "DANG_MO"
    DA_DONG = "DA_DONG"
    ALL = [DANG_MO, DA_DONG]


class VaiTroLayYKien:
    NGUOI_CHO_Y_KIEN = "NGUOI_CHO_Y_KIEN"
    NGUOI_THEO_DOI = "NGUOI_THEO_DOI"
    ALL = [NGUOI_CHO_Y_KIEN, NGUOI_THEO_DOI]


class TrangThaiPhieuYKien:
    """Phiếu trả lời: lưu nháp sửa được, gửi rồi mới tính vào kết quả."""

    NHAP = "NHAP"
    DA_GUI = "DA_GUI"
    ALL = [NHAP, DA_GUI]
