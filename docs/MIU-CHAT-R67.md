# HolySic R67 · Chat Miu

R67 nối tiếp bản R66. Thay đổi chỉ nằm trong giao diện và kiểm thử Chat; dùng đúng trạng thái ứng dụng đã xác minh thay vì cố đọc ý định từ lời văn của mô hình. Không thêm nhà cung cấp, quyền, tác vụ nền hoặc hành động Player mới.

## Bố cục và điều khiển

- Thanh đầu dành chỗ cho tên phiên và Miu, ô nhập là hành động chính. Các lựa chọn hiếm dùng vẫn trong menu ⋯. Khi người nghe chọn giới hạn riêng cho một lượt, hiển thị trạng thái gần ô nhập; mở chi tiết từ menu để chỉnh hoặc hoàn nguyên. Mở menu, chỉnh quyền cho lượt, hoặc chuyển chỗ đọc không gửi lời nhắn.
- Kiểm soát bằng phím có trạng thái đọc được, nhấn Space không nhân đôi thay đổi, đóng menu trả lại tiêu điểm. Ctrl+Home hoặc Ctrl+End trong ô nhập cũng làm mốc gõ hiện ra khi chữ lớn, giữ nguyên nội dung. Ở bản mix nháp, tên của thao tác chọn/nghe thử nhìn thấy được thay vì chỉ có biểu tượng. Nếu đã mở tùy chọn của bản mix, Escape đóng phần đó trước; không đóng cả cuộc trò chuyện.
- Hàng chờ, tua và lịch tiếp tục hiển thị đúng bản thu, vị trí hoặc thời điểm do ứng dụng xác định. Chưa duyệt thì chưa đổi dữ liệu. Trạng thái đã áp dụng hoặc Hoàn tác chỉ xuất hiện từ luồng xác nhận hiện có của ứng dụng.

## Đọc khi Miu đang làm việc

Một động tác cuộn lên có chủ đích, kể cả sát cuối đoạn chat, tạm dừng chế độ tự theo dòng mới. Chỉ quay lại khi người đọc cuộn về cuối hoặc chủ động chọn tin mới nhất. Mở chi tiết đúng ngữ cảnh không làm mất vị trí đang đọc ở các lần cập nhật sau. Ký tự Markdown, bảng, đoạn đang viết và đường dẫn đã kiểm tra có ngữ nghĩa điều hướng thích hợp trên web; thao tác bàn phím không bị đẩy khỏi nơi đang đọc trong lúc lời đáp tiếp tục.

## Công việc đã làm và phần chữ còn dở

- Gom hoạt động thành một dòng tóm tắt mặc định; mở ra xem các bước có thật, trạng thái và danh sách kết quả vẫn còn hợp lệ. Lỗi nguồn, rỗng, chờ duyệt, hủy và kết quả đã có không được hiển thị cùng ý nghĩa. Không hiển thị suy luận ẩn hoặc phần kỹ thuật nội bộ của model.
- Có thể cùng lúc thấy **Đã nhớ** và **Phản hồi bị ngắt**. Biên nhận lưu thành công đứng lên trước; nếu lỗi truyền tải lập lại đúng thông tin này, mở chi tiết để xem thay vì một cảnh báo thứ hai. Lỗi chưa xác minh và lỗi thao tác khác vẫn phải hiển thị. Thao tác soạn lại chỉ đưa chữ vào ô nhập cho người dùng xem.
- Không chạy lại hành động đã có biên nhận khi người nghe mở hoạt động, tải lại hoặc mở menu. Sau khi phạm vi đổi hoặc không còn dữ liệu của bước trên máy, chỉ giữ những số đếm được phép, không tái tạo danh sách để hành động từ phiên cũ.

## Kiểm tra lại

Dùng Expo Web export và Chromium với provider CC/Responses mô phỏng. So sánh R66 và R67 bằng cùng câu hỏi, dữ liệu, cửa sổ và chủ đề. Thử 320px, thu chiều cao để mô phỏng bàn phím, xuống dòng ở chữ 2×, khoảng đọc ngang, mở bằng Enter và Space, đẩy nhẹ 21px khỏi cuối khi đang stream, chọn mốc trong một bài. Đọc `KIEM-THU.md` trong bản giao để biết kết quả và giới hạn kiểm thử. Chưa kết luận hiệu năng hay giao diện trên iPhone thật.
