# DJ khi nghe · Gợi ý nối tiếp

Đây là một lời mời chọn nhạc trên máy. Nó không phải phiên **DJ canh hàng chờ** trong menu ba chấm, không phải lịch và không tự gửi yêu cầu cho mô hình.

## Ngoại tuyến

Khi thiết bị báo ngoại tuyến, HolySic ẩn mọi cửa AI trong app, kể cả bộ chọn nhạc trên máy. Miu, Chat, lịch và menu hỏi về bài hay playlist không chiếm chỗ. Trình phát, lời bài hát, thư viện, bản đã tải và playlist đã lưu vẫn dùng bình thường. Tùy chọn, lịch và hội thoại đã lưu không bị xóa. Khi kết nối lại, app trả các lối vào, không tự mở cửa sổ cũ, gửi lại câu hỏi, chạy bù lịch hay chèn bài đang chọn dở. Bản nháp chưa gửi trong Chat được giữ trong phiên app, không ghi ngầm ra đĩa.

Đây là **trạng thái mạng của hệ thống**, không bảo đảm mọi endpoint đều truy cập được. Không gửi yêu cầu thử tới nhà cung cấp. Trang đăng nhập Wi-Fi, lỗi DNS hoặc lỗi riêng của endpoint có thể vẫn xuất hiện là có mạng; lỗi giao dịch được báo riêng. Cảnh báo iOS đã giao cho hệ thống trước khi ứng dụng bị đóng có giới hạn riêng, xem [Lịch nghe](LISTENING-SCHEDULES.md).

## Từ lúc bật tới lúc có nhạc

- **Cài đặt → AI & Quyền riêng tư → DJ khi nghe → Gợi ý bài tiếp theo**. Ban đầu tắt. Phải bật AI và AI DJ trong Quyền & dữ liệu. Không cần endpoint hay quyền gửi thông tin ra ngoài.
- Khi app ở phía trước và có mạng, kể cả lúc thu nhỏ trình phát, bộ chọn chờ khoảng 10 giây nhạc thực sự tiến lên trong cùng một lượt phát có tối đa một bài ở phía sau. Tua không tính là nghe. Không xử lý radio, bản nghe thử, trình sửa lời, phát ngẫu nhiên, lặp, hẹn giờ ngủ, lúc chuyển phiên, sát đoạn chuyển bài hoặc đang có phiên DJ canh hàng chờ.
- Từ danh mục bản đã tải và tệp âm thanh hiện có trên máy, ưu tiên cùng album, nghệ sĩ, thể loại. Không đủ thông tin thì chỉ nói là nhạc trên máy. **Dựa thêm vào gu nghe** mặc định tắt. Khi bật, ưu tiên bài thích và lượt nghe đủ lâu trong 28 ngày gần đây (tối đa 500 bản ghi), tránh bài vừa nghe 45 phút qua. Không truy cập nhật ký, ghi chú hay mô hình. Mã bài / mã bản ghi và tên chuẩn hóa giúp chống trùng, không dùng để thay tệp bằng bản có tên giống.
- Không có bài phù hợp thì im lặng. Không tìm mạng để bù. Tối đa hai lượt thử cho một lần phát, cách nhau ít nhất 15 giây. Bộ chọn nhường luồng giao diện theo lô, giữ 32 ứng viên và kiểm tra tối đa 9 tệp, lấy tối đa 3 bài. Giới hạn chờ mỗi lượt 7 giây. Bộ chọn tự động không quét lại hay tính hàm băm cả thư viện.
- Khi có gợi ý, Miu có thể ló ra một lần ngay vị trí **Hàng chờ**, rồi chỉ còn dấu nhỏ. Không có hộp thoại, thông báo hay mở Chat. Mở **Hàng chờ → Gợi ý nối tiếp** để chọn từng bài. Không tự đổi màn hình hay chuyển bài. Có thể tắt Miu trong **Kết nối & mô hình** và tắt chuyển động. Nút vẫn dùng được khi tắt linh vật.
- **Thêm** xác minh lại quyền, phiên, thứ tự, vị trí của bài trong hàng chờ và những tệp đã chọn. Chỉ nối cuối, không thay thế bài chờ, không tua hoặc bật phát. Trạng thái thành công đợi chính hàng chờ xác nhận. Nếu trạng thái không chắc chắn, xem lại hàng chờ; không tự thử ghi lần hai.
- Gợi ý tự hết hạn sau 2 phút, tối đa 30 giây khi tạm dừng. Đổi bài, sửa hàng chờ, tua, thu hồi quyền, thay nguồn, tắt ứng dụng hoặc bắt đầu phiên DJ thủ công khiến lựa chọn cũ mất hiệu lực. Tắt AI không làm dừng nhạc.
- **Bỏ qua** không mời lại trong cùng lượt. Khoảng cách giữa các lần gợi ý trong phiên app: mỗi bài / 5 / 15 (mặc định) / 30 phút. **Ẩn gợi ý 1 giờ** lưu mốc tạm nghỉ qua lần mở sau, có thể bỏ tạm nghỉ trong Cài đặt. Không lưu nội dung gợi ý thành lịch sử Chat, playlist hay nhật ký.

Chỉ sau khi lưu hàng chờ thành công, Miu mới chạm vào bìa bài mới đầu tiên còn khớp đúng hàng chờ. Không diễn lại khi mở lại hoặc có mạng lại. Tắt linh vật, giảm chuyển động, tiết kiệm pin hoặc dùng trình đọc màn hình không làm mất trạng thái chữ.

## Nghiệm thu

- Chạy tập kiểm tra logic và xuất ứng dụng web như tài liệu dự án. Với Chromium và Playwright Python, chạy các tập sau từ thư mục gốc:
  1. `python3 scripts/tests/listening_dj_smoke.py WEB --chromium CHROME --out OUT`
  2. `python3 scripts/tests/listening_ui_smoke.py WEB OUT-UI --chromium CHROME`
  3. `python3 scripts/tests/queue_dj_session_smoke.py WEB --chromium CHROME --both`
  4. `python3 scripts/tests/queue_dj_session_smoke.py WEB --chromium CHROME --disconnect`
  5. `python3 scripts/tests/ai_offline_visibility_smoke.py WEB --chromium CHROME --out OUT-OFFLINE`
- WEB là thư mục xuất web, CHROME là đường dẫn trình duyệt. Chỉ dùng tệp WAV, dữ liệu và dịch vụ mô phỏng. Các chế độ khác của ứng dụng vẫn tuân theo cài đặt riêng của chúng, ví dụ tự phát nhạc tương tự hoặc phiên DJ được mở thủ công. Tắt chúng khi so sánh hành vi hết hàng chờ.
- Trên iPhone, thử tắt mạng, tắt màn hình/mở lại, AirPlay, rút tai nghe giữa lúc chọn, Siri/cuộc gọi chen vào, VoiceOver, cỡ chữ lớn, bộ nhớ gần đầy, bản tải vừa bị xóa và chuyển bài có hòa âm. Không suy từ bản web hay xuất Hermes rằng các tình huống này đã đạt trên máy thật.
