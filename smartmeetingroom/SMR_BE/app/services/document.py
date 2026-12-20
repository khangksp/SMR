from app.helpers.FileStorageHelper import copy_file, save_file
from app.helpers.errors import AppError, ErrorCode
from app.models import db
from app.models.Document.document import Document
from app.models.Document.document_feedback import DocumentFeedback
from app.models.Document.document_review_log import DocumentReviewLog, HanhDongDuyet
from app.models.Document.document_version import DocumentVersion
from app.models.enums import TrangThaiTaiLieu, VaiTro
from app.services.documentDeadline import assert_review_open, assert_submission_open
from app.services.meeting import get_meeting_by_id
from app.services.meetingParticipant import assert_participant, assert_role
from app.services.notification import maybe_send_invitations_after_document_finalized


def list_documents(meeting_id):
    return Document.query.filter_by(meeting_id=meeting_id).all()


def list_documents_for_user(meeting_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return list_documents(meeting_id)


def get_document(meeting_id, document_id):
    document = Document.query.filter_by(id=document_id, meeting_id=meeting_id).first()
    if not document:
        raise ValueError("Không tìm thấy tài liệu.")
    return document


def get_document_for_user(meeting_id, document_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    return get_document(meeting_id, document_id)


def get_document_version_for_user(meeting_id, document_id, version_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    get_document(meeting_id, document_id)  # 404 nếu tài liệu không thuộc cuộc họp này
    version = DocumentVersion.query.filter_by(id=version_id, document_id=document_id).first()
    if not version:
        raise ValueError("Không tìm thấy phiên bản tài liệu.")
    return version


def get_feedback_for_user(meeting_id, document_id, feedback_id, current_user_id):
    assert_participant(meeting_id, current_user_id)
    get_document(meeting_id, document_id)  # 404 nếu tài liệu không thuộc cuộc họp này
    feedback = DocumentFeedback.query.filter_by(id=feedback_id, document_id=document_id).first()
    if not feedback:
        raise ValueError("Không tìm thấy góp ý.")
    return feedback


def upload_document(meeting_id, data, file_storage, current_user_id):
    meeting = get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])
    assert_submission_open(meeting)

    tieu_de = data.get("tieu_de")
    if not tieu_de:
        raise ValueError("tieu_de là bắt buộc.")

    file_path = save_file(meeting_id, file_storage, subfolder="documents")

    try:
        document = Document(
            meeting_id=meeting_id,
            tieu_de=tieu_de,
            file_path=file_path,
            trang_thai=TrangThaiTaiLieu.DANG_SOAN,
            uploaded_by=current_user_id,
        )
        db.session.add(document)
        db.session.commit()
        return document
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi tạo tài liệu: {str(e)}")


def attach_personal_document(meeting_id, data, current_user_id):
    """Thư ký chọn một tài liệu trong kho cá nhân của mình đưa vào cuộc họp: file được CHÉP sang cuộc họp
    (xoá / đổi tên ở kho sau đó không ảnh hưởng), vào vòng duyệt như tài liệu tải lên (DANG_SOAN)."""
    from app.services.personalDocs import get_doc  # import muộn: personalDocs cũng gọi lại service này

    meeting = get_meeting_by_id(meeting_id)
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])
    assert_submission_open(meeting)

    data = data or {}
    try:
        personal_id = int(data.get("personal_doc_id"))
    except (TypeError, ValueError):
        raise ValueError("Chưa chọn tài liệu trong kho.")
    source = get_doc(current_user_id, personal_id)
    tieu_de = " ".join(str(data.get("tieu_de") or "").split())[:500] or source.tieu_de
    file_path = copy_file(source.file_path, meeting_id, "documents", source.ten_file)
    try:
        document = Document(
            meeting_id=meeting_id,
            tieu_de=tieu_de,
            file_path=file_path,
            trang_thai=TrangThaiTaiLieu.DANG_SOAN,
            uploaded_by=current_user_id,
        )
        db.session.add(document)
        db.session.commit()
        return document
    except Exception:
        db.session.rollback()
        from app.helpers.FileStorageHelper import remove_file

        remove_file(file_path)
        raise


def _log(document, user_id, hanh_dong, noi_dung=None):
    """Ghi một bước vào "Trao đổi khi duyệt". Không tự commit — đi chung transaction bước đó."""
    db.session.add(
        DocumentReviewLog(
            document_id=document.id,
            user_id=user_id,
            hanh_dong=hanh_dong,
            noi_dung=((noi_dung or "").strip() or None),
            version=document.version,
        )
    )


def _mail_next_step(document):
    """Email + chuông cho người phải xử lý bước tiếp theo (services/meetingMail.py). Gọi sau commit."""
    from app.services.meetingMail import notify_document_status  # import muộn: tránh vòng import

    notify_document_status(get_meeting_by_id(document.meeting_id), document)


def _transition(document, expected_status, new_status):
    if document.trang_thai != expected_status:
        raise AppError(
            ErrorCode.INVALID_STATE,
            f"Tài liệu đang ở trạng thái {document.trang_thai}, không thể chuyển sang {new_status}.",
        )
    document.trang_thai = new_status


def submit_for_chair_review(meeting_id, document_id, current_user_id, ghi_chu=None):
    """Thư ký gửi Chủ trì duyệt; `ghi_chu` = lời nhắn cho Chủ trì (vd đã sửa gì sau lần bị trả về)."""
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])
    assert_review_open(get_meeting_by_id(meeting_id))
    document = get_document(meeting_id, document_id)

    try:
        _transition(document, TrangThaiTaiLieu.DANG_SOAN, TrangThaiTaiLieu.CHO_CHU_TRI_DUYET)
        _log(document, current_user_id, HanhDongDuyet.GUI_DUYET, ghi_chu)
        db.session.commit()
    except ValueError:
        db.session.rollback()
        raise
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gửi tài liệu duyệt: {str(e)}")
    _mail_next_step(document)
    return document


def chair_review(meeting_id, document_id, current_user_id, approved, comment=None, skip_consultation=False):
    """Chủ trì duyệt sơ bộ. Nếu duyệt -> chuyển sang giai đoạn tham vấn (trừ khi
    skip_consultation=True thì chốt luôn, chủ trì có toàn quyền bỏ qua tham vấn với cuộc họp của
    mình), nếu không duyệt -> trả về soạn lại."""
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI])
    assert_review_open(get_meeting_by_id(meeting_id))
    document = get_document(meeting_id, document_id)

    if not approved:
        if not (comment or "").strip():
            raise ValueError("Phải ghi lý do trả về để Thư ký biết cần sửa gì.")
        new_status = TrangThaiTaiLieu.DANG_SOAN
    elif skip_consultation:
        new_status = TrangThaiTaiLieu.DA_CHOT
    else:
        new_status = TrangThaiTaiLieu.DANG_THAM_VAN

    try:
        _transition(document, TrangThaiTaiLieu.CHO_CHU_TRI_DUYET, new_status)
        document.chair_comment = (comment or "").strip() or None
        _log(
            document,
            current_user_id,
            HanhDongDuyet.TRA_VE
            if not approved
            else (HanhDongDuyet.DUYET_CHOT if skip_consultation else HanhDongDuyet.DUYET_THAM_VAN),
            comment,
        )
        db.session.commit()
    except ValueError:
        db.session.rollback()
        raise
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi chủ trì duyệt tài liệu: {str(e)}")

    if new_status == TrangThaiTaiLieu.DA_CHOT:
        maybe_send_invitations_after_document_finalized(meeting_id)
    else:
        _mail_next_step(document)  # trả về soạn lại → Thư ký; mời tham vấn → đơn vị tham vấn
    return document


def chair_force_finalize(meeting_id, document_id, current_user_id):
    """Chủ trì có toàn quyền chốt tài liệu NGAY LẬP TỨC dù đang ở bất kỳ giai đoạn nào sau khi đã
    duyệt sơ bộ (đang tham vấn / đã nhận góp ý / chờ duyệt cuối) — không cần chờ đơn vị tham vấn
    phản hồi hay Thư ký hoàn thiện lại."""
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI])
    assert_review_open(get_meeting_by_id(meeting_id))
    document = get_document(meeting_id, document_id)

    if document.trang_thai not in (
        TrangThaiTaiLieu.DANG_THAM_VAN,
        TrangThaiTaiLieu.DA_NHAN_GOP_Y,
        TrangThaiTaiLieu.CHO_DUYET_CUOI,
    ):
        raise ValueError(
            f"Tài liệu đang ở trạng thái {document.trang_thai}, không thể chốt ngay ở bước này."
        )

    try:
        document.trang_thai = TrangThaiTaiLieu.DA_CHOT
        _log(document, current_user_id, HanhDongDuyet.DUYET_CHOT, "Chốt ngay, bỏ qua phần còn lại của tham vấn")
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi chốt tài liệu: {str(e)}")

    maybe_send_invitations_after_document_finalized(meeting_id)
    return document


def submit_feedback(meeting_id, document_id, data, file_storage, current_user_id):
    assert_role(meeting_id, current_user_id, [VaiTro.DON_VI_THAM_VAN])
    assert_review_open(get_meeting_by_id(meeting_id))
    document = get_document(meeting_id, document_id)

    if document.trang_thai != TrangThaiTaiLieu.DANG_THAM_VAN:
        raise ValueError("Tài liệu hiện không ở giai đoạn tham vấn.")

    file_path = save_file(meeting_id, file_storage, subfolder="feedback") if file_storage else None

    try:
        feedback = DocumentFeedback(
            document_id=document_id,
            don_vi_tham_van_id=current_user_id,
            noi_dung=data.get("noi_dung"),
            file_path=file_path,
        )
        db.session.add(feedback)
        document.trang_thai = TrangThaiTaiLieu.DA_NHAN_GOP_Y
        _log(document, current_user_id, HanhDongDuyet.GOP_Y, data.get("noi_dung"))
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi gửi góp ý: {str(e)}")
    _mail_next_step(document)
    return feedback


def revise_document(meeting_id, document_id, data, file_storage, current_user_id):
    assert_role(meeting_id, current_user_id, [VaiTro.THU_KY])
    assert_review_open(get_meeting_by_id(meeting_id))
    document = get_document(meeting_id, document_id)

    if document.trang_thai != TrangThaiTaiLieu.DA_NHAN_GOP_Y:
        raise ValueError("Tài liệu chưa nhận góp ý, không thể hoàn thiện ở bước này.")

    try:
        if file_storage:
            # Chụp lại phiên bản hiện tại TRƯỚC khi ghi đè, nếu không sẽ mất vĩnh viễn (không
            # thể khôi phục file cũ hay biết ai/khi nào đã tải nó lên).
            db.session.add(
                DocumentVersion(
                    document_id=document.id,
                    version=document.version,
                    tieu_de=document.tieu_de,
                    file_path=document.file_path,
                    uploaded_by=document.uploaded_by,
                    created_at=document.updated_at,
                )
            )
            document.file_path = save_file(meeting_id, file_storage, subfolder="documents")
            document.version += 1
            document.uploaded_by = current_user_id
        if data.get("tieu_de"):
            document.tieu_de = data["tieu_de"]
        document.trang_thai = TrangThaiTaiLieu.CHO_DUYET_CUOI
        _log(document, current_user_id, HanhDongDuyet.HOAN_THIEN, data.get("ghi_chu"))
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi hoàn thiện tài liệu: {str(e)}")
    _mail_next_step(document)
    return document


def final_approve(meeting_id, document_id, current_user_id, comment=None):
    assert_role(meeting_id, current_user_id, [VaiTro.CHU_TRI])
    assert_review_open(get_meeting_by_id(meeting_id))
    document = get_document(meeting_id, document_id)

    try:
        _transition(document, TrangThaiTaiLieu.CHO_DUYET_CUOI, TrangThaiTaiLieu.DA_CHOT)
        _log(document, current_user_id, HanhDongDuyet.DUYET_CUOI, comment)
        db.session.commit()
    except ValueError:
        db.session.rollback()
        raise
    except Exception as e:
        db.session.rollback()
        raise Exception(f"Đã xảy ra lỗi khi chốt tài liệu: {str(e)}")

    # Sau khi chốt: nếu toàn bộ tài liệu cuộc họp đã chốt thì gửi thư mời (mục 4.1.3)
    maybe_send_invitations_after_document_finalized(meeting_id)
    return document
