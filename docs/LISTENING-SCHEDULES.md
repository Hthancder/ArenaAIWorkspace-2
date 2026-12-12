# Lịch nghe trong HolySic

**Điểm vào.** Từ Chat, viết “Lên lịch soạn 15 phút nhạc mỗi ngày từ sáng mai 07:15”, hoặc vào Tuỳ chọn Chat → Lịch nghe. Cài đặt → AI & Quyền riêng tư → Lịch nghe mở cùng nơi để tạo, sửa, tạm dừng hay xem kết quả; không cần gửi tin cho model. Nhấn bản nháp trên Trang chủ mở đúng kỳ của lịch, không tự phát.

**Hẹn.** Trong bản xem lại, đổi ngày, giờ, số bài/thời lượng và nguồn. Chọn Hôm nay, Ngày mai hoặc Ngày khác; “mỗi 15 phút” là nhịp lặp, không phải đề nghị chuẩn bị 15 phút nhạc. Một lần/Mỗi ngày ở trước; Kiểu lặp khác có Mỗi tuần và Theo khoảng phút. Đọc ngày lần tới, nguồn, giới hạn và múi giờ trước **Lưu lịch**. Chỉ nút này ghi lịch; sau khi lưu trở lại danh sách. Lịch cũ sửa trước khi lưu; thay đổi bắt đầu lại các lần chạy của lịch đó. Playlist đã lưu giữ nguyên.

**Khi tới giờ.** Lịch dùng nguồn Đã thích hoặc một playlist đã chọn trên máy. Nháp thật hiện trước, cho biết số bài thực tế và trạng thái, không hứa đủ thời lượng khi thiếu bài phù hợp. **Xem bản nháp** rồi **Lưu playlist** nếu muốn. Có lịch nhưng chưa chạy, đã lỡ, thiếu nguồn và đã lưu playlist là các trạng thái khác nhau. Hoạt động lặp bị giới hạn 14 lần/30 ngày, chỉ khi app có thể chạy. Khoảng trễ quá 10 phút không chạy bù. Nguồn playlist đã thay đổi thì cần duyệt lại; nháp hết hạn sau 24 giờ, lịch sử xem được theo giới hạn hiện hữu. Không có công cụ web, cron máy chủ, proxy provider hay retry dùng phí trong đường này.

**Thông báo.** Không xin quyền để tạo lịch thường. Múi giờ, giới hạn, ngày dừng và hai lựa chọn nhắc/báo kết quả *nếu nền tảng hỗ trợ* ở Tuỳ chỉnh lịch. Không cam kết app đóng vẫn chạy. Cấp quyền hệ điều hành là lựa chọn riêng và iOS có thể trì hoãn thông báo.

**Kiểm thử.** `music-schedule.test.ts`: lịch dân sự/múi giờ/DST, ngày mai qua năm mới, phân biệt nhịp lặp với mục tiêu. `music_schedule_smoke.py`: hai tab chung một kỳ, sửa nguồn, duyệt, pause/resume, nháp/TTL và lịch sử. `music_schedule_journey_smoke.py`: đề xuất trong Chat → sửa giờ → Lưu lịch → 3 bài thực từ fixture → chỉ sau bấm Lưu mới ghi playlist, thêm lịch một lần trong Cài đặt và thu quyền. Hai viewport web 320/390 với nguồn giả; không phải chứng nhận OS, thiết bị thật hoặc provider.
