# HolySic R89 · Nghe liền mạch

R89 đi tiếp từ cây R88 đã giao `eeb6258626798ab1deb6bb9150eb1c22894518f4`. Không đổi mặc định
hiệu ứng, không thêm trình phát hay luồng thiết lập thứ hai.

## Đã tìm thấy gì ở bản cũ?

| Hạng mục | Đối chiếu với R88 và ca v71/v74 | Việc làm |
|---|---|---|
| Âm báo đổi bài | Preset, nhập tệp âm riêng, âm lượng 10/25/40/60%, nghe thử và công tắc rung độc lập đều có. Tìm “âm báo” chỉ mở trang chung; đóng phần âm báo không dừng âm đang thử. | Tìm “âm báo”, “rung khi đổi bài”, “âm riêng” vào đúng nhóm hiện có. Đưa Rung và Thử ngay lên trước phần chỉnh sâu; gọn cả khi không mở qua tìm kiếm. Gập nhóm/rời màn hình dừng đoạn nghe thử, không tắt nhạc hoặc thay cài đặt. |
| Thông báo đang phát | Khi đang chờ âm, R88 có thể phát banner theo bài đang chọn; dòng tiếp theo dùng hàng chờ thô, ngay cả Lặp một bài. | Đợi sự kiện âm thanh thực sự chạy. Dùng đúng thứ tự phát được của Hàng chờ, không hứa bài khác khi Lặp một bài/hẹn giờ dừng. Cảnh báo cũ không đè bài mới. Nút chuyển/Thích không dùng lại thông báo cũ cho bản thu khác. |
| Radio và nút tai nghe | Các đường phát/tạm dừng/chuyển đài, phổ thật, dò đài đã lưu không dấu, luồng trực tiếp khi không dùng được phổ CORS vẫn có. Cùng một câu báo cho lỗi nguồn và không có kết quả; không thể thử lại ngay. | Nêu đúng lỗi, trống hay ngoại tuyến. Thử lại bộ lọc hiện tại, hủy truy vấn khi đổi ý, không chạm vào nguồn âm đang phát. Đài đã lưu vẫn xem được khi mất mạng. Dọc hiện nhóm đầy đủ; ngang hẹp để nhóm chi tiết cuộn, giữ nút Đóng/phát và ô tìm. |
| Khởi động v71 | Tên ở trên máy, đi nghe ngay, bước nguồn/kiểu màn hình/giới thiệu có thể hoãn và tiếp tục qua Cài đặt. Đổi tên được trong các đường chỉnh hiện có. | Giữ nguyên. Ca khởi động dùng hai ngôn ngữ và không phụ thuộc Miu hay provider. Không mở thêm một onboarding. |
| Trộn và Lặp một bài | Ca WAV đến hết tự quay đầu ngay trên bộ phát cũ; lỗi decoder của bài đang lặp giữ đúng bài, Phát thử lại bản đó, Next đi tiếp. | Giữ máy phát. Không phát thêm âm báo khi lặp; vẫn đúng một âm báo khi chuyển sang bài khác với fixture bật âm báo. |
| Hiệu ứng cũ | R87/R88 đã giữ Gõ chữ, lựa chọn cổ điển, Đan màu, khung MV, bố cục/hẹn giờ/cửa sổ nổi. | Không chỉnh lại hoặc đặt các kiểu cũ làm mặc định. Không làm lại Jukebox/A–B hay phần đã tải. |

## Tự xem

- Cài đặt → gõ **âm báo** → mở đúng nhóm. Thử khi đang không nghe nhạc, gập lại giữa đoạn, rồi thử kiểu chỉ rung.
- Radio → chọn khu vực hoặc thể loại. “Thử lại” chỉ xuất hiện khi danh mục báo lỗi; vùng đã lưu vẫn xem được nếu mất mạng.
- Với banner đã được bật, bật **Lặp một bài**. Banner vẫn ghi bài đang nghe nhưng không gợi sai một bài tiếp theo.

## Giới hạn

Âm thanh dùng WAV tổng hợp trong Chromium, thông báo trạm và lỗi danh mục bằng fixture local, lệnh bộ điều khiển từ MediaSession. Không đo rung vật lý, tai nghe Bluetooth, cách iOS hiển thị thông báo, build Xcode, IPA hay Windows PowerShell. Không gọi provider thật, đẩy repo hay chạy CI.
