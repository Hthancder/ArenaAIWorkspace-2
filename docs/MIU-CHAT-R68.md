# R68 · Phòng nghe của Miu

Phạm vi: màn Chat và các chi tiết mở từ một lượt chat. Giữ Settings, Player,
thư viện, lịch, nguồn/quyền, thao tác xác nhận và dữ liệu lưu của R66–R67.
Giao diện mở đường nghe nhạc; không tạo thêm bảng điều khiển thường trực.

## 1. Vào phòng

- Trạng thái trống như một bìa đĩa: minh họa cục bộ, Miu, một câu dẫn, hai lối bắt đầu. Không cần tải ảnh bìa và không gọi provider chỉ để mở màn.
- Hai gợi ý là lối có sẵn: điền nháp để sửa, hoặc xem thời lượng hàng chờ ngay trên máy khi có hàng chờ. Không giả vờ đã gửi câu hỏi.
- Chiều cao ngắn, chữ to hoặc đang soạn ưu tiên chỗ viết và điều khiển. Một linh vật chủ đạo; khung chào và header không đua nhau gây chú ý.

## 2. Nói và đọc

- Tủ hội thoại nối cùng kiểu chữ và đường kẻ của phòng nghe. Nhãn “Đang mở” và “Bản nháp” không phụ thuộc màu; duyệt lựa chọn ẩn và đọc cảnh báo xoá trước khi thao tác ở chữ lớn/màn ngang.
- Masthead, nội dung hội thoại và ô soạn cùng nhịp thị giác. Đổi phiên, quay lại/đóng, menu chức năng giữ nguyên đường vào và quy tắc bàn phím.
- Khi tin nháp dài, dành cả ngang cho chữ; lệnh gửi đủ dễ chạm nhưng không ép mọi dòng vào khuôn hẹp. Tập trung vào ô viết không tự gửi hoặc đổi nguồn của lượt hiện tại.
- Thông tin rút gọn lịch sử ở phần quyền riêng tư trong menu Chat, không chiếm chỗ bên trên ô soạn. Trạng thái Dừng và Về tin mới vẫn không đẩy chiều cao trình đọc khi đang chạy.
- Lời của Bạn phân vai bằng nhãn ngắn; Miu để câu trả lời Markdown lấy chiều rộng cần đọc. Đừng phải mở thẻ để đọc câu trả lời chính. Nếu đang đọc phía trên, không tự kéo về cuối giữa dòng mới.
- “Đã nhớ”, “Đã thêm” hay “Đang chờ bạn chọn” là kết quả kiểm chứng của app, khác với phần lời đáp. Sau lỗi nối mạng, hiển thị phần dở và việc đã hoàn tất riêng; không diễn giải hành động từ câu chữ hay tự chạy lại thao tác đã áp.

## 3. Xem Miu làm và nghe thử

- Đang chuẩn bị, tìm, đọc dữ liệu, viết, chờ người dùng và bị ngắt có dấu mốc và ý nghĩa riêng. Cho mở phần thao tác/kết quả thật trong luồng, không bắt xem hết log.
- Khi mô hình không cung cấp bản tóm tắt công khai, không hiển thị nội dung suy luận ẩn. Chỉ hiển thị những trạng thái/biên nhận chạy thật trong app.
- Một chuyển động ngắn theo sự kiện rồi về nghỉ; không bắt một linh vật chạy vòng vô hạn khi stream im. Ẩn Chat/đổi trạng thái/Reduce Motion dừng chuyển động không cần thiết; phản hồi tiếp tục theo phiên, không phụ thuộc mascot.
- Bản mix đánh số thứ tự sẽ phát. Nghe thử không đưa bài vào hàng chờ; thay đổi là thao tác của người dùng. Chỉ rõ bản thu khi trùng tên, thứ tự chọn và mốc trong đúng bản khi mở chi tiết.

## 4. Điều kiện nghiệm thu

| Tình huống | Kết quả phải quan sát được |
| --- | --- |
| Bấm từ Home vào Chat, chọn gợi ý, chỉnh nháp | Không gửi trước Gửi; chữ/nút trọn vẹn ở màn hẹp, ngang và chữ lớn |
| Bàn phím, nút ⋯, Lịch, Bộ nhớ | Tab/Enter/Escape dẫn đúng, nháp và quyền của lượt không đổi ngoài ý muốn |
| Chờ tool rồi nhận Markdown theo phần | Nhãn hoạt động đến từ trạng thái thực, neo đọc ổn định, có thể xem lại các bài và thao tác |
| Kết quả ghi nhớ tới trước khi mất phần chữ | Biên nhận vẫn đứng độc lập. Mở lại hoặc viết tiếp không tự lặp hành động |
| Giữ giữa stream, đóng và mở Chat | Chỉ lượt đã có tiếp tục; không gọi lại provider chỉ để mở UI |
| Chọn đúng bản Live kèm Studio trùng tên | Tên bản, thứ tự và nút nghe thử rõ; không ghi/phát vì chỉ mở bản nháp |
| Reduce Motion | Chuyển động trang trí dừng; không mất thông tin hay nút |
| Nhánh lạ/thiếu quyền/cancel/stale | Không mở rộng dữ liệu, không ghi sai, không mô tả bước chưa chạy thành đã làm |

Ảnh và số đo trình duyệt dùng đúng app với dữ liệu thử và provider mô phỏng.
Số tư thế/thuộc tính DOM là phép đo cho cùng kịch bản, không phải FPS hay điện
năng trên iPhone. Không coi Expo iOS/Hermes/prebuild là đã build Xcode/IPA.
