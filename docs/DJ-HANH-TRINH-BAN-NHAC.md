# DJ: từ một yêu cầu đến một kết quả dùng được

**Mục tiêu của luồng:** người nghe biết DJ đã tìm thấy gì, phần nào thực sự được chọn và mở lại được thứ mình đã lưu. Không cần hiểu tool, không có bảng điều khiển kỹ thuật cạnh thanh nhập. DJ không tự phát nhạc khi người nghe chỉ muốn xem.

## Ba vật khác nhau trong cùng một cuộc trò chuyện

1. **Kết quả của một lần tìm** là đúng các bài mà lần gọi danh mục đó trả về cho DJ, đúng thứ tự. Chạm Hoạt động rồi chạm số kết quả của bước. Nếu có năm kết quả nhưng DJ chỉ chọn ba, danh sách này vẫn có năm. Bài có trong bản mix hiện tại được đánh dấu theo đúng phiên bản từ nguồn, không theo tên bài/nghệ sĩ. Bản studio và live có thể cùng tên. Nhãn album chỉ xuất hiện khi danh mục có dữ liệu; không khẳng định đó là hai bản thu khác nhau chỉ vì tên album khác.
2. **Bản mix nháp** là các bài DJ đã chọn và người nghe có thể sửa. Mở rộng danh sách của bản mix để xem đúng các bài đó; menu của bản mix vẫn là chỗ thay bài và hoàn tác. Chọn hoặc thay một bài trong bản nháp không viết lại kết quả tìm ban đầu, không thay hàng chờ, không tạo playlist. Bấm Lưu playlist mới tạo playlist.
3. **Playlist của người nghe** là tài sản riêng trong Thư viện, không phải lời xác nhận do mô hình viết. Việc mở kết quả phải bám chính lần lưu đó, không đoán theo tên, không chọn playlist mới nhất và không tạo lại playlist đã xóa.

## Ranh giới dữ liệu và hành vi

- Một lượt catalogue công khai đã hoàn tất có thể mở chi tiết trong phiên đang xem; lần tìm sau không thay đổi thứ tự lần tìm trước. Không chạy lại tìm kiếm khi mở danh sách. Không tải ảnh, âm thanh hoặc gọi mô hình từ màn hình chi tiết. Bài không được chọn không bị gắn lý do bỏ qua do AI tự đoán.
- Chỉ số bước/số bài công khai đủ điều kiện được giữ trong bản ghi hội thoại. Danh sách chi tiết và ứng viên thực thi không được tuần tự hóa vào lịch sử, cũng không trở thành prompt ở lượt sau. Sau khi tải lại chỉ còn số kết quả đối với bước cũ. Trường hợp có nguồn riêng hoặc không xác minh được quyền thì không mở danh sách từ những nhãn còn sót.
- Các hành động tiếp tục, mở, kiểm tra và thử lại khác nhau. Mở/kiểm tra không gửi lại yêu cầu. Khi cần tìm thêm, người nghe phải biết đó là lượt tìm mới. Không tự nới tiêu chí số lượng/nghệ sĩ, không lặp lại hành động ghi chưa rõ kết quả.
- Không thay đổi hành vi tìm kiếm thông thường: riêng các bước tra catalogue của Chat và tìm ứng viên thay thế phân biệt từng bản phát được của từng nguồn. Luồng tạo tuyển tập cũ tiếp tục dùng cách gộp của nó.

## Kịch bản nghiệm thu

- Hai lần tìm lần lượt ra 5 và 4 bài, trùng hai bài: mở lại bước đầu phải thấy đúng 5 bài theo thứ tự cũ.
- Hai bản Studio và Live trùng tên bài, tên nghệ sĩ và mã nghệ sĩ nhưng khác mã bài. Trong bản mix chỉ có Studio: dấu “Trong mix hiện tại” chỉ nằm ở Studio. Thay đúng vị trí sang Live và hoàn tác; không tìm lại, không thay đổi bản nhạc đang phát.
- Nếu không thể đọc đúng nguồn, không hiển thị một danh sách đã lọc rồi giả vờ là toàn bộ kết quả lịch sử. Mất quyền, quay lại trước lượt chat và tắt AI không được để nhãn cũ xuất hiện trở lại.
- Kiểm tra trên màn hình hẹp bằng chạm và bàn phím: một dòng hoạt động khi thu gọn, mở chi tiết theo nhu cầu; không thêm hàng nút cố định cạnh ô nhập.

## Khi tìm thiếu và khi đã lưu

- Ví dụ: **“Soạn cho mình 5 bài jazz”**. Nếu trong một yêu cầu công khai, độc lập, DJ chỉ xác minh được 3 bài, bản nháp giữ nguyên 3 bài và cho chọn **Tìm tiếp 2 bài còn thiếu**. Đây là lượt gửi mới tới nhà cung cấp và có thể tính phí; không phải tiếp tục một kết nối mạng đã ngắt. Chỉ nội dung yêu cầu gốc và số bài đã có được dùng cho bước đầu; không gửi lại lịch sử riêng, danh tính các bài cũ hoặc ghi chú. Bản nháp mới giữ nguyên các bài đầu đã xác minh, bỏ kết quả trùng, áp dụng lại yêu cầu khác nghệ sĩ nếu có. Không có bài mới đủ điều kiện thì báo rõ, không giả vờ đã có đủ.
- Nút tìm tiếp chỉ dành cho **bản nháp công khai vừa hoàn tất còn nguyên trong phiên này**. Không lấy một bản nháp cũ/đã sửa, kết quả dựa trên nguồn riêng, hay một đề xuất có ghi vào playlist để tự chạy lại. Lịch sử nhiều lượt có liên quan không bị bỏ bừa để gửi một yêu cầu khác. Sau tải lại không có vé tiếp tục một đề xuất tạm.
- Sau khi chọn **Lưu playlist** và thiết bị xác nhận, trong Chat có **Mở playlist vừa lưu**. Đổi tên hoặc có nhiều playlist trùng tên vẫn mở đúng cái đã tạo; sau khi xóa thì báo không còn, không tạo lại. Nếu thiết bị chưa xác nhận được thao tác ghi, **Kiểm tra playlist** chỉ tra lại, không tạo thêm. Mở playlist không bắt đầu phát.
- Rời **giao diện Chat** lúc DJ vẫn tìm không có nghĩa là dừng tác vụ; có thể mở lại trong cùng phiên để thấy kết quả. Không hứa tác vụ mạng chạy tiếp sau khi hệ điều hành đóng/thu hồi toàn bộ ứng dụng.
