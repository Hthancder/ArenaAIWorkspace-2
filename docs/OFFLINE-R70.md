# R70 · Tải dở khi mở lại HolySic

## Dành cho người nghe

- Vẫn nghe hoặc chuyển bài trong lúc tải. Chạm vòng trạng thái để xem bài và phần đang nhận.
- Mở lại app sau khi bị ngắt: **Thư viện → Đã tải → Tải dở**. Khi có mạng, chạm **Tiếp tục** ở bài cần lấy, hoặc tiếp tục nhiều bài trong cùng bảng. Ứng dụng không tự khởi động các lượt tải đang tạm ngưng khi mở lại hoặc khi bắt lại mạng.
- Phần đang tải dở sẽ nhận lại từ đầu; không nối từng byte và không hứa chạy khi ứng dụng bị hệ điều hành đóng. Nhạc, bìa, lời và MV đã lưu đúng bản không bị tải lại. Trạng thái không khẳng định một tệp đã xong nếu chưa đọc được bản ghi hoặc kho cục bộ tương ứng.
- Chạm **Tiếp tục** trong bảng MV chỉ chạy phần MV, không chạy các phần khác. Lượt MV tạm ngưng dùng độ nét lưu đã chọn của chính lượt đó. Đổi MV vẫn cần quyết định mới; nếu đã tắt MV thì không lưu lại.
- Nhấn **Dừng** tức là không còn muốn xử lý phần đó; không đưa trở lại danh sách đang chờ sau khi khởi động. Xoá khỏi danh sách giữ nguyên tệp đã lưu. Gỡ một MV đã lưu không bỏ phần lời hoặc bìa còn chờ của bài đó.
- Nếu một bản tải đã bị xoá, thay bằng bản khác, chỉ có bản lưu đời cũ không nhận diện được tệp, hoặc không còn nguồn tải trực tiếp an toàn, tác vụ cũ không được tự gắn sang bản khác. Chọn lại đúng bản từ Thư viện hoặc mục tìm kiếm.

## Phần lưu trên máy

Nhật ký nhỏ chỉ giữ các mục chưa hoàn tất cùng loại tài nguyên, định danh bản thu/bản lưu và thông tin hiển thị tối thiểu. Không lưu URL tải, header, token, đường dẫn tệp, dữ liệu từng khối hay vị trí byte. Giới hạn 500 mục. Đây không phải dữ liệu được đồng bộ hoặc sao lưu. Nếu kho cục bộ bị xóa/bị từ chối, HolySic vẫn cho tải mới trong phiên nhưng không thể giữ lượt dở. Một tab cũ không ghi đè nhật ký mà tab khác đã thay.

Khi khởi động, đọc những bằng chứng sẵn trên thiết bị thay vì hỏi máy chủ. Chỉ gắn phần kèm theo với đúng mã bản sao. Định danh bản nhạc đang ghi có thể được ghi trong nhật ký trước khi bật các phần kèm theo. Lời đã chỉnh, bản nháp và lựa chọn không dùng lời vẫn được tôn trọng. Tính năng sửa bìa cũ cho bài ngoài hàng tải là một việc riêng; không sử dụng mạng cho bìa đang tạm ngưng. Nếu vẫn lấy được bìa trực tiếp từ tệp nhạc mà không cần mạng, app có thể dùng dữ liệu đó ngay.

## Nghiệm thu

Cần kiểm riêng trên iPhone với nền/khóa màn hình, dung lượng, kho dữ liệu sau khi cập nhật IPA và VoiceOver. Kết quả kiểm trình duyệt và hợp đồng JavaScript không thay thế thao tác trên iPhone. Tham khảo đặc tả R69 cho luồng tải, giới hạn nhiều tệp và điều kiện nền tảng.
