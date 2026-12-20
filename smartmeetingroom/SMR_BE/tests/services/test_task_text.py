"""Đặt tên việc ngắn và rút thời hạn từ đoạn giao việc (app/helpers/TaskText.py).

Bảng mẫu dưới đây gồm các cách viết gặp trong biên bản, kế hoạch, thông báo thật của Trường (đổi tên người): giao trực
tiếp, giao qua chủ đề ("Về X, giao …", "Đối với X: …"), dạng "Đơn vị: việc", chủ thể có chữ trùng động từ ("Phòng
Đào tạo", "Trung tâm Chuyển đổi số", "Bộ phận Thư ký"), chữ đệm ("tiếp tục", "chủ động", "phối hợp với …"), chức danh
viết tắt ("ThS.", "TS."), các kiểu ghi hạn. Bản web (SMR_FE/src/utils/taskText.ts) phải cho đúng kết quả này:
scripts/check_task_text.py chạy cả hai bản trên bảng mẫu và báo chỗ khác nhau.
"""

from datetime import date

import pytest

from app.helpers.TaskText import find_deadline, suggest_task_name
from app.services.minutesEditor import assignment_problems

REF = date(2026, 3, 1)  # ngày họp giả định: hạn không ghi năm lấy theo năm này

CASES = [
    ("Giao Phòng Đào tạo rà soát lịch thi học kỳ II, hoàn thành trước ngày 20/5/2026.",
     "Rà soát lịch thi học kỳ II", '2026-05-20'),
    ("Giao cho Phòng Đào tạo rà soát lịch thi học kỳ II; hạn chót 20/05/2026.",
     "Rà soát lịch thi học kỳ II", '2026-05-20'),
    ("Phân công ThS. Nguyễn Văn An chuẩn bị báo cáo tổng kết năm học 2025–2026.",
     "Chuẩn bị báo cáo tổng kết năm học 2025–2026", None),
    ("Phân công cho cô Lê Thị Bình tổng hợp ý kiến của sinh viên về chất lượng giảng dạy.",
     "Tổng hợp ý kiến của sinh viên về chất lượng giảng dạy", None),
    ("Đề nghị Trung tâm Hạ tầng số kiểm tra toàn bộ hệ thống camera tại khu B trước ngày 10 tháng 6 năm 2026.",
     "Kiểm tra toàn bộ hệ thống camera tại khu B", '2026-06-10'),
    ("Yêu cầu các khoa gửi kế hoạch mở lớp học kỳ hè về Phòng Đào tạo chậm nhất ngày 15/6.",
     "Gửi kế hoạch mở lớp học kỳ hè về Phòng Đào tạo", '2026-06-15'),
    ("Yêu cầu giảng viên cơ hữu cập nhật đề cương chi tiết lên hệ thống iLMS.",
     "Cập nhật đề cương chi tiết lên hệ thống iLMS", None),
    ("Nhờ thầy Tuấn hỗ trợ kỹ thuật cho buổi hội thảo ngày 12/6/2026.",
     "Hỗ trợ kỹ thuật cho buổi hội thảo ngày 12/6/2026", '2026-06-12'),
    ("Thầy Phúc có trách nhiệm nhắc nhở các bộ phận nộp minh chứng đúng hạn.",
     "Nhắc nhở các bộ phận nộp minh chứng đúng hạn", None),
    ("Cô Mai chịu trách nhiệm liên hệ các trường THPT để tổ chức ngày hội trải nghiệm.",
     "Liên hệ các trường THPT", None),
    ("Trung tâm STEAM AI chủ trì, phối hợp với Phòng Tuyển sinh tổ chức hội thi Robot cho học sinh THPT.",
     "Tổ chức hội thi Robot cho học sinh THPT", None),
    ("Trung tâm Chuyển đổi số phối hợp cùng Phòng Tổng hợp xây dựng quy trình số hóa hồ sơ nhân sự.",
     "Xây dựng quy trình số hóa hồ sơ nhân sự", None),
    ("Phòng Tổng hợp làm đầu mối tiếp nhận hồ sơ khen thưởng cuối năm.",
     "Làm đầu mối tiếp nhận hồ sơ khen thưởng cuối năm", None),
    ("Đoàn Viện: Tổ chức chương trình chào đón tân sinh viên khóa 29.",
     "Tổ chức chương trình chào đón tân sinh viên khóa 29", None),
    ("Thầy Hiếu: Hoàn thiện ứng dụng điểm danh bằng mã QR, thời hạn: 30/6/2026.",
     "Hoàn thiện ứng dụng điểm danh bằng mã QR", '2026-06-30'),
    ("Nguyễn Văn An: Rà soát danh sách sinh viên nợ học phí.",
     "Rà soát danh sách sinh viên nợ học phí", None),
    ("Website tuyển sinh: Bổ sung chức năng đăng ký xét tuyển trực tuyến.",
     "Website tuyển sinh: bổ sung chức năng đăng ký xét tuyển trực tuyến", None),
    ("App BDU Assistant: hoàn thiện chức năng nhắc lịch họp và nhắc hạn công việc.",
     "App BDU Assistant: hoàn thiện chức năng nhắc lịch họp và nhắc hạn công việc", None),
    ("Về công tác tuyển sinh, giao Trung tâm STEAM AI xây dựng kế hoạch truyền thông mùa hè.",
     "Công tác tuyển sinh: xây dựng kế hoạch truyền thông mùa hè", None),
    ("Về hoạt động nghiên cứu khoa học, giao TS. Trần Văn Bình phụ trách.",
     "Phụ trách hoạt động nghiên cứu khoa học", None),
    ("Đối với hệ thống LMS: Trung tâm Hạ tầng số nâng cấp máy chủ và sao lưu dữ liệu hằng tuần.",
     "Hệ thống LMS: nâng cấp máy chủ và sao lưu dữ liệu hằng tuần", None),
    ("Đối với công tác kiểm định, đề nghị các đơn vị khẩn trương hoàn thiện hồ sơ minh chứng trong tháng 7/2026.",
     "Công tác kiểm định: hoàn thiện hồ sơ minh chứng trong tháng 7/2026", '2026-07-31'),
    ("Trong tuần 12, hoàn tất việc lắp đặt máy chiếu tại các phòng học khu A.",
     "Hoàn tất việc lắp đặt máy chiếu tại các phòng học khu A", None),
    ("Hiện tại, hệ thống WiFi đã phủ sóng toàn trường. Giao Trung tâm Hạ tầng số theo dõi, xử lý sự cố phát sinh.",
     "Theo dõi, xử lý sự cố phát sinh", None),
    ("Từ học kỳ I năm học 2026–2027, các khoa áp dụng điểm danh bằng mã QR trên ứng dụng sinh viên.",
     "Áp dụng điểm danh bằng mã QR trên ứng dụng sinh viên", None),
    ("Thực hiện chỉ đạo của Ban Giám hiệu, mỗi khoa chủ động kết nối tối thiểu 02 doanh nghiệp để tiếp nhận sinh viên thực tập.",
     "Kết nối tối thiểu 02 doanh nghiệp", None),
    ("Theo kế hoạch của Nhà trường, Viện tổ chức Ngày hội việc làm vào ngày 20/6/2026 tại hội trường A.",
     "Tổ chức Ngày hội việc làm vào ngày 20/6/2026 tại hội trường A", '2026-06-20'),
    ("Giao Bộ phận Giáo vụ phối hợp với giáo viên chủ nhiệm thông báo lịch thi cho sinh viên.",
     "Thông báo lịch thi cho sinh viên", None),
    ("Giao Văn phòng Viện (cô Sương) chuẩn bị hồ sơ thanh toán kinh phí hội thảo.",
     "Chuẩn bị hồ sơ thanh toán kinh phí hội thảo", None),
    ("Giao nhóm phụ trách App Sinh viên sửa lỗi đăng nhập trên iOS trước ngày 05/7/2026.",
     "Sửa lỗi đăng nhập trên iOS", '2026-07-05'),
    ("Giao bộ phận phụ trách website cập nhật tin tức tuyển sinh hằng tuần.",
     "Cập nhật tin tức tuyển sinh hằng tuần", None),
    ("Giao Phòng Quản lý đào tạo và Công tác sinh viên xếp lịch học bù cho các lớp bị hoãn.",
     "Xếp lịch học bù cho các lớp bị hoãn", None),
    ("Giao Trung tâm Chuyển đổi số tiếp tục vận hành, bảo trì hệ thống báo cáo thông minh.",
     "Vận hành, bảo trì hệ thống báo cáo thông minh", None),
    ("Giao thầy Khang và thầy Hiếu kiểm thử ứng dụng trên điện thoại Android, báo cáo kết quả trước ngày 25/6.",
     "Kiểm thử ứng dụng trên điện thoại Android, báo cáo kết quả", '2026-06-25'),
    ("Giao các Trung tâm trực thuộc Viện đăng ký nhu cầu đào tạo, bồi dưỡng năm 2027.",
     "Đăng ký nhu cầu đào tạo, bồi dưỡng năm 2027", None),
    ("Giao giáo viên chủ nhiệm khóa 28 nhắc nhở sinh viên đóng học phí đúng hạn.",
     "Nhắc nhở sinh viên đóng học phí đúng hạn", None),
    ("Giao Phó Trưởng bộ môn (ThS. Hải, ThS. Chung) rà soát chuẩn đầu ra các học phần.",
     "Rà soát chuẩn đầu ra các học phần", None),
    ("Giao Đoàn Viện phối hợp với Câu lạc bộ Robotics tổ chức giải thi đấu robot cấp Viện.",
     "Tổ chức giải thi đấu robot cấp Viện", None),
    ("Thống nhất giao thầy Tùng làm đầu mối liên hệ với nhà cung cấp thiết bị.",
     "Làm đầu mối liên hệ với nhà cung cấp thiết bị", None),
    ("Thống nhất tổ chức họp sơ kết quý II vào ngày 05/7/2026.",
     "Thống nhất tổ chức họp sơ kết quý II vào ngày 05/7/2026", '2026-07-05'),
    ("Do thời gian gấp nên giao Phòng Tổng hợp chuẩn bị phòng họp và thiết bị trình chiếu.",
     "Chuẩn bị phòng họp và thiết bị trình chiếu", None),
    ("Các đơn vị cần gửi báo cáo tháng về Văn phòng Viện trước ngày 25 hằng tháng.",
     "Gửi báo cáo tháng về Văn phòng Viện", None),
    ("Bộ phận Thư ký – Giáo vụ hoàn tất hồ sơ dự toán kinh phí năm 2027.",
     "Hoàn tất hồ sơ dự toán kinh phí năm 2027", None),
    ("Hội đồng đánh giá có nhiệm vụ thẩm định đề cương đồ án tốt nghiệp của sinh viên.",
     "Thẩm định đề cương đồ án tốt nghiệp của sinh viên", None),
    ("Sinh viên năm cuối phải hoàn thành thực tập doanh nghiệp trước khi bảo vệ đồ án.",
     "Hoàn thành thực tập doanh nghiệp", None),
    ("Tiếp tục triển khai thí điểm mô hình lớp học thông minh tại phòng B2.3.",
     "Triển khai thí điểm mô hình lớp học thông minh tại phòng B2.3", None),
    ("Chủ động chuẩn bị nội dung tham gia cuộc thi Eureka 2026 theo đúng lộ trình.",
     "Chuẩn bị nội dung tham gia cuộc thi Eureka 2026 theo đúng lộ trình", None),
    ("Khẩn trương hoàn thiện hồ sơ đăng ký mở ngành Trí tuệ nhân tạo, chậm nhất 30/8/2026.",
     "Hoàn thiện hồ sơ đăng ký mở ngành Trí tuệ nhân tạo", '2026-08-30'),
    ("Nghiên cứu, đề xuất phương án nâng cấp phòng máy tính tại khu Công nghệ cao.",
     "Nghiên cứu, đề xuất phương án nâng cấp phòng máy tính tại khu Công nghệ cao", None),
    ("Rà soát, cập nhật danh sách tài sản cố định của Viện.",
     "Rà soát, cập nhật danh sách tài sản cố định của Viện", None),
    ("Xây dựng kế hoạch và tổ chức chương trình tập huấn sử dụng AI cho giảng viên toàn trường năm học 2026–2027.",
     "Xây dựng kế hoạch và tổ chức chương trình tập huấn sử dụng AI", None),
    ("Hoàn thiện quy chế chi tiêu nội bộ của Viện, trình Ban Giám hiệu phê duyệt trong tháng 8/2026.",
     "Hoàn thiện quy chế chi tiêu nội bộ của Viện, trình Ban Giám hiệu phê duyệt", '2026-08-31'),
    ("Lập danh sách sinh viên đủ điều kiện xét tốt nghiệp đợt tháng 9/2026, gửi Phòng Đào tạo trước ngày 15/9/2026.",
     "Lập danh sách sinh viên đủ điều kiện xét tốt nghiệp đợt tháng 9/2026", '2026-09-15'),
    ("Liên hệ công ty FPT, Viettel để tìm kiếm cơ hội thực tập cho sinh viên khóa 27.",
     "Liên hệ công ty FPT, Viettel", None),
    ("Chuẩn bị cơ sở vật chất (phòng họp, máy chiếu, micro) phục vụ hội thảo quốc tế.",
     "Chuẩn bị cơ sở vật chất", None),
    ("Tổ chức khảo sát ý kiến người học về chất lượng dịch vụ hỗ trợ sinh viên; thời gian thực hiện từ ngày 01/6 đến ngày 30/6/2026.",
     "Tổ chức khảo sát ý kiến người học về chất lượng dịch vụ hỗ trợ sinh viên", '2026-06-30'),
    ("Bắt đầu từ ngày 15/7/2026, các phòng thí nghiệm mở cửa phục vụ sinh viên làm đồ án.",
     "Mở cửa phục vụ sinh viên làm đồ án", None),
    ("Hạn nộp hồ sơ: 15/10/2026.",
     "Nộp hồ sơ", '2026-10-15'),
    ("Hoàn thành trước tháng 01/2027 để kịp kiểm định.",
     "Hoàn thành trước tháng 01/2027", '2026-12-31'),
    ("Viện đã hoàn thành báo cáo tự đánh giá. Đề nghị Phòng Đảm bảo chất lượng góp ý trước ngày 20/6/2026.",
     "Góp ý", '2026-06-20'),
    ("Giao Trung tâm STEAM AI xây dựng kế hoạch tổ chức hội thi dành cho học sinh THPT tại BDU, với phần thưởng là học bổng đầu vào khóa 29.",
     "Xây dựng kế hoạch tổ chức hội thi dành cho học sinh THPT tại BDU", None),
    ("Giao Phòng Tài chính - Kế toán hướng dẫn các đơn vị lập dự toán kinh phí năm 2027.",
     "Hướng dẫn các đơn vị lập dự toán kinh phí năm 2027", None),
    ("Giao Trung tâm Ngoại ngữ - Tin học tổ chức thi chuẩn đầu ra tiếng Anh đợt 3.",
     "Tổ chức thi chuẩn đầu ra tiếng Anh đợt 3", None),
    ("Đề nghị phối hợp giữa Trung tâm Hạ tầng số với Trung tâm STEAM AI để triển khai hoạt động vận động đánh giá trên Google Maps.",
     "Triển khai hoạt động vận động đánh giá trên Google Maps", None),
    ("Giao Trung tâm RPA chịu trách nhiệm quản lý tập trung toàn bộ thiết bị phòng thí nghiệm của Viện.",
     "Quản lý tập trung toàn bộ thiết bị phòng thí nghiệm của Viện", None),
    ("Giao nhóm IoT phụ trách rà soát, sửa chữa các mô hình trưng bày phục vụ tuyển sinh.",
     "Rà soát, sửa chữa các mô hình trưng bày phục vụ tuyển sinh", None),
    ("Giao Ban Truyền thông đăng tải tối thiểu 03 bài viết mỗi tuần trên fanpage Viện.",
     "Đăng tải tối thiểu 03 bài viết mỗi tuần trên fanpage Viện", None),
    ("Giao Đội Tuyển sinh tham gia đầy đủ các đợt tư vấn tuyển sinh tại các trường THPT ở Bình Dương.",
     "Tham gia đầy đủ các đợt tư vấn tuyển sinh tại các trường THPT ở Bình Dương", None),
    ("Giao Thầy Dương Anh Tuấn chủ trì xây dựng chương trình đào tạo ngành Kỹ thuật phần mềm.",
     "Xây dựng chương trình đào tạo ngành Kỹ thuật phần mềm", None),
]


@pytest.mark.parametrize("text,name,deadline", CASES)
def test_task_name_and_deadline(text, name, deadline):
    assert suggest_task_name(text) == name
    found = find_deadline(text, REF)
    assert (found.isoformat() if found else None) == deadline


@pytest.mark.parametrize(
    "text,name",
    [
        # biên bản #78
        ("Giao Duy sửa lỗi thông báo đẩy đến chậm, bảo đảm thông báo tới điện thoại trong vòng 30 giây; hoàn thành trước "
         "ngày 15/12/2026.", "Sửa lỗi thông báo đẩy đến chậm"),
        ("Giao Khang lập kế hoạch triển khai chi tiết (thời gian, người phụ trách từng đơn vị) trình Chủ trì duyệt.",
         "Lập kế hoạch triển khai chi tiết"),
        # "giao lưu", "giao tiếp" không phải giao việc
        ("Giao lưu, hỏi đáp với doanh nghiệp về cơ hội việc làm.", "Giao lưu, hỏi đáp với doanh nghiệp về cơ hội việc làm"),
        # đề mục (kết thúc bằng dấu hai chấm) giữ nguyên
        ("Công tác khảo thí, thi cử và học vụ:", "Công tác khảo thí, thi cử và học vụ"),
        # tên quá dài thì cắt ở cụm phụ, không để chữ nối lửng ở cuối
        ("Giao Trung tâm STEAM AI triển khai cuộc thi sáng tạo dành cho học sinh các trường THPT trên địa bàn tỉnh, gắn "
         "với hoạt động truyền thông, quảng bá hình ảnh Viện.", "Triển khai cuộc thi sáng tạo dành cho học sinh các trường THPT"),
        ("", ""),
    ],
)
def test_more_names(text, name):
    assert suggest_task_name(text) == name


def test_deadline_edge_cases():
    assert find_deadline("hoàn thành trước ngày 15 tháng 12 năm 2026", REF) == date(2026, 12, 15)
    assert find_deadline("xong trước 05/01", date(2026, 11, 18)) == date(2027, 1, 5)  # đã qua → năm sau
    assert find_deadline("hoàn thành trong tháng 01/2026", REF) == date(2026, 1, 31)
    assert find_deadline("hoàn thành trước tháng 01/2027", REF) == date(2026, 12, 31)
    assert find_deadline("Thời hạn: Tháng 11/2026", REF) == date(2026, 11, 30)
    assert find_deadline("Bắt đầu thực hiện từ: 19/01/2026", REF) is None  # ngày bắt đầu, không phải hạn
    assert find_deadline("triển khai sau ngày 08/6/2026", REF) is None
    assert find_deadline("không ghi hạn", REF) is None


def test_assignment_rule_one_a_and_a_responsible():
    def block(*roles):
        return {"id": "b1", "loai": "noi_dung", "text": "Giao việc", "assignees": [{"user_id": u, "vai_tro": r} for u, r in roles]}

    assert assignment_problems([block((1, "R"), (1, "A"))]) == []
    assert assignment_problems([block((1, "R"), (2, "R"), (3, "A"), (4, "C"), (5, "I"))]) == []
    assert "người thực hiện (R)" in assignment_problems([block((1, "A"))])[0]["loi"]
    assert "người chịu trách nhiệm (A)" in assignment_problems([block((1, "R"))])[0]["loi"]
    assert "một người chịu trách nhiệm" in assignment_problems([block((1, "R"), (1, "A"), (2, "A"))])[0]["loi"]
    assert assignment_problems([{"id": "b2", "loai": "tieu_de", "text": "x", "assignees": []}]) == []
