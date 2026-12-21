# R83 · Đúng bản, không đứt mạch

## Playlist

Khi hai bản thu có cùng tên hoặc dùng lại cùng mã nguồn nhạc, ưu tiên các
dấu hiệu đã có như album, năm và thời lượng. Chúng hiển thị trong hàng bài và
trong chế độ chọn nhiều bài, không cần mở từng menu. Ô lọc dùng được album,
năm và thời lượng; ẩn các bản khác vẫn giữ nhãn của bản còn lại.

Chạm đúng bài đang phát trong playlist, kể cả sau khi lọc, là tạm dừng/tiếp tục
đúng lượt; không phát lại từ đầu, đổi nguồn, hay thay hàng chờ. Hai lượt lặp
của cùng một bản không được tự đánh đồng nếu danh sách đã đổi thứ tự.
Nếu có bản khác cùng mã nguồn, một lượt nghe mới không ghi đè lượt nghe
của bản cũ trong phút gần nhất; hoạt động này không đọc hay gửi hồ sơ Miu.

## Đã tải

Khi bạn chọn một bản tải, HolySic kiểm tra decoder cục bộ ở trạng thái chưa
phát rồi mới cho thay lượt đang nghe. Nếu tệp đủ byte nhưng không đọc được,
app báo rõ, giữ bài cũ và thứ tự hàng chờ. Không nhờ nguồn trực tuyến thế
bằng bản khác. Bản đọc được dùng chính decoder đã kiểm để phát, giữ luồng
âm lượng và tùy chọn nghe hiện có. Nếu bạn dừng/đổi bài khi chuẩn bị,
kết quả đến muộn không được phép giành trình phát.

Lỗi tải thiếu byte ở lần mở app vẫn dùng lối Cần kiểm tra của các bản trước.
Kiểm tra decoder không phải kiểm tra toàn bộ từng mẫu âm thanh của một tệp:
lỗi chỉ xuất hiện giữa/cuối bài vẫn có thể phát sinh trong lúc nghe.

## Phạm vi xác minh

Dùng nhạc và bìa tự tạo; không kết nối nhà cung cấp thật.
Ảnh đối chiếu là màn hình app thật trong Chromium. Expo iOS xác minh bundle
JS/Hermes, không xác minh chạy Xcode, IPA hoặc phần cứng iPhone.
