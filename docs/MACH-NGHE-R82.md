# R82 · Giữ mạch nghe

## Jukebox: chọn, thử, rồi tự quyết định nghe tiếp

Mở Trình phát → Hàng chờ → ⋯ → Jukebox. Chạm từng bìa để chọn bản thu.
Trình chọn mở lại đúng nguồn Hàng chờ, Playlist hoặc Đã tải vừa dùng trong
cùng lần mở Jukebox. Khi chọn hai bài từ một playlist, không phải mở lại
playlist thứ hai. Mỗi lượt chọn có ô tìm riêng. Cùng một bản thu bị vô hiệu
ở đầu còn lại; tên album và năm phát hành (nếu có) giúp phân biệt các bản.

Nếu bài đang phát đổi, hai bản đã chọn vẫn ở Jukebox, nhưng quyền phát đoạn
thử cũ hết hiệu lực. Bấm nghe thử lại khi muốn. Nếu chưa chọn tay, gợi ý tự
theo cặp ở lượt phát hiện tại. Jukebox vẫn chỉ thử từ tệp hỗ trợ, không lấy
bản cùng tên hoặc đổi hàng chờ, không ghi bản thử vào lịch sử. Giới hạn
Bit-perfect và MV giữ nguyên.

Khi rời màn hình/ứng dụng, hoặc nền tảng báo đầu ra âm thanh đổi, bản thử
dừng. Không tự chuyển qua loa, chọn đầu ra hay phát lại. Sau khi bạn tạm
dừng bài chính từ Jukebox, nút Tiếp tục chỉ áp dụng cho đúng lượt đó khi
điều kiện phát vẫn phù hợp. Sau gián đoạn, dùng nút Phát của Trình phát khi
bạn muốn bật nhạc trở lại. App không xin quyền microphone để đoán tai nghe:
trên web chỉ bắt được các thay đổi trình duyệt thực sự báo. Thử nghiệm
không mô phỏng được mọi tai nghe, Bluetooth hoặc độ trễ thông báo của OS.

## Cài đặt: báo mạng ở đúng chỗ

Khi ngoại tuyến, dấu mây nằm trong ô tìm Cài đặt hoặc bên phải thanh tiêu đề
của mục đang xem. Không chồng tiêu đề, nút quay lại hay ô nhập; không đổi
nhạc đang phát. Vẫn tuân theo tùy chọn hiện báo ngoại tuyến. Những màn hình
khác giữ cách báo mạng hiện hành.

## Kiểm theo luồng người dùng

- Mở Jukebox thật; đổi bài qua callback Media Session hệ thống; xem lại đúng
  hai bản, nghe thử, dừng và phát lại đúng bài chính ở mốc trước đó.
- Khi có thông báo đổi đầu ra/rời trang, hoặc khi nhấn Quay lại, decoder đoạn
  thử dừng và bỏ nguồn; bài chính đang dừng không tự phát. Một bài đang chuẩn
  bị không được cài vào decoder sau khi đầu ra đã đổi.
- Cùng nhạc cục bộ ở 320 và 390 px: mở Cài đặt → Trình phát khi ngoại tuyến,
  vẫn thấy rõ tiêu đề, vào/ra được, tìm được cài đặt; phát nhạc không gián đoạn.
- Media của bài thử là fixture tự tạo. Expo iOS là kiểm bundle JS/Hermes,
  không phải Xcode/IPA hay xác nhận thiết bị iPhone.

Nguồn hành vi nền tảng:
[Apple · Responding to audio route changes](https://developer.apple.com/documentation/avfaudio/responding-to-audio-route-changes)
và [W3C · Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/).
