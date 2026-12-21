# HolySic R88 · Đúng lựa chọn

## Rà tính năng cũ

Đối chiếu mã Settings ở hai commit gốc `0287c4a`, `047c01d` với đúng R87 giao (`157905f4…`), các đường đọc/ghi lựa chọn và điểm mở trong app. Đây không phải danh sách mọi phiên bản đã từng tồn tại.

| Mục cũ có bằng chứng | R87 | Làm gì trong R88 |
| --- | --- | --- |
| Đan màu / Apple Mesh (nền Player) | Còn bộ chọn nhưng dữ liệu cũ thiếu cờ được tự đổi sang Ambient | Giữ mẫu màu đã lưu; nguồn duy nhất ở **Nền & hiệu ứng → Trình phát** |
| Ánh sáng quanh bìa, nhịp theo nhạc, lan sang MiniPlayer/Trang chủ | Đã dời vào cùng khối Nền & hiệu ứng | Giữ vị trí và cấu hình; không tạo bản thứ hai |
| Đủ hình / lấp khung MV toàn màn hình | Còn nút đổi nhanh; chọn dọc có thể biến “Theo dọc” thành ngang cố định | **Cài đặt → Video âm nhạc → Vừa khung MV** dùng cùng giá trị với nút đổi nhanh; chọn dọc, ngang hoặc theo dọc; không đổi mặc định |
| Gõ chữ; Toả sáng, Chiều sâu, Lấy nét, Mưa chữ | R87 đã khôi phục nhịp Gõ chữ và bốn lựa chọn từng bị rút khỏi danh mục | Giữ ở nhóm **Hiệu ứng gốc** gập gọn, tìm bằng tên tới đúng bộ chọn. Không tự bật và không thay mặc định của R87 |
| Sáu kiểu cửa sổ nổi, hiệu ứng lời PiP, tự mở trên iOS | Còn chung với Lời bài hát; không bị xóa. Mở trang Lời làm trình duyệt video-only khởi động luồng chờ | Gập cài đặt PiP khi chưa dùng, tìm thẳng nhóm kiểu/hiệu ứng; không tự khởi động media ở trang Lời. Giữ đúng sở thích và phần tự mở iOS |
| Tần số phổ nhạc 30/60 | Đã dời vào **Trình phát → Thanh tua & lối tắt → Phổ nhạc kiểu Poster** trên iOS; từ bản gốc thao tác này không tác động bộ đọc web | Không thêm lại một nút web không có tác dụng. Phổ thanh tua là phần riêng, còn nguyên |
| Cỡ chữ, kiểu chữ, căn lời và các mức chuyển câu | Đã gộp vào **Kiểu lời nhạc** | Không nhân đôi. Chỉ lưu phần đã đổi; thay bài giữa chừng không mang kiểu riêng của bản cũ sang bản mới |
| Hiệu ứng đã ngừng có tên/thay thế ở bản gốc như dissolve, flip, stamp | Bản gốc đã ghi rõ dùng hiệu ứng kế nhiệm | Không suy diễn để thêm lại; giữ đường đọc dữ liệu cũ |

## Tinh chỉnh các luồng đang dùng

- **Jukebox:** kết quả và từ tìm chỉ giữ trong bản nháp cặp đang mở. Mất mạng dừng yêu cầu; vào lại bộ chọn và nối lại mạng không gửi lại từ khóa. Chỉ bấm Tìm mới gửi. Có lối vào các tệp đã nhập ngay từ vùng Đã tải, không thêm một tab và không gửi tên tệp ra mạng. Nguồn/ấn bản/mục không đủ điều kiện nhìn riêng; đang tải không bấm tải lần nữa.
- Đổi nguồn rồi hủy giữ mức nối đã chọn. Khi hai bản thu, tệp và dữ liệu liên quan vẫn giống, không giải mã lại cả cặp. Trước khi phát vẫn đối chiếu byte và quyền sở hữu đầu ra; không tự bắt đầu phát, tải, đổi hàng chờ hay ghi lịch sử.
- **MV:** chọn khung dọc/ngang không ảnh hưởng lẫn nhau. Căn trễ/sớm của bài hoặc mọi MV dùng chung phép cộng mốc theo giá trị mới nhất trong Settings và tùy chọn trình phát; không mất các lần bấm liền nhau.
- **Lời nhạc:** khi đổi bản lúc xem Kiểu lời, nháp kiểu riêng của bản trước không thể lưu nhầm. Chọn chung vẫn hoạt động. Một động tác giữ nốt kết thúc muộn không ghi đè lên lần dò lại cùng chữ.

Không thêm nguồn hoặc truy vấn nền. Bốn hiệu ứng gốc vẫn là tùy chọn, không thay hiệu ứng mặc định. Xem nhận xét kiểm thử và giới hạn trong gói.

### Phục hồi hành vi nhìn thấy, không chỉ nhãn

- Đối chiếu `LyricsView.tsx` gốc: **Tỏa sáng** có một lớp nền sáng nhẹ ngay sau câu đang hát. R87 còn hiệu ứng chữ nhưng mất lớp này; R88 trả lại đúng mức `0,06`. **Chiều sâu** giữ mức mờ gốc theo khoảng cách `1 / 0,50 / 0,32 / 0,20 / 0,13`, không để dòng xa hơn cửa sổ chuyển động bất ngờ sáng lên lại. Chỉ áp dụng khi chọn hiệu ứng. Không mở thêm đồng hồ hay làm động các câu xa.
- Gõ chữ và 4 hiệu ứng nằm trong một bảng Hiệu ứng gốc hiện hữu. Không nhân đôi loại, không ép bật; chỉ thêm lối tìm từ Cài đặt. Không thay lựa chọn ẩn của người dùng.
- Jukebox có ô tìm công khai riêng với lọc tệp trên máy. Chuyển sang Tìm thêm không chép từ khóa riêng tư và không gửi gì. Khi tải một bản để nối, lời/MV là tùy chọn của đúng lượt đó, không ghi lên cài đặt tải mặc định của Thư viện.

### Cửa sổ nổi

Cài đặt **Lời bài hát → Cửa sổ nổi** giữ một mục gọn. Bố cục, phụ đề và hiệu
ứng nằm theo nhóm chính chủ; tìm “hiệu ứng lời trong PiP” mở ngăn đó, không
bật PiP và không đổi hiệu ứng ở màn Lời. Bản gốc vẫn chỉnh được hiệu ứng khi lời
đang ẩn; R88 trả lại quyền chỉnh đó, không tự bật lời. Khi chỉ có đường PiP video của trình
duyệt, mở nhóm mới chuẩn bị media, không để luồng phụ chạy sau khi tắt và giải
phóng khi rời nhóm (nếu PiP chưa mở hoặc đã tắt). PiP đang dùng vẫn hoạt động
khi qua tab khác. iOS giữ cách chuẩn bị cũ; tính năng PiP có MV vẫn phụ thuộc
Document PiP của trình duyệt.

### Đọc dung lượng bài đã tải

Trong bản gốc `047c01d`, trang Đã tải có biểu đồ dung lượng nhạc
Lossless/AAC. R87 và R88 đầu còn tổng dung lượng và từng mục nhưng không
có phân bổ này. Đưa chi tiết về một chỗ ở **Cài đặt → Dung lượng → Bài đã
tải**; cũng có thể tìm “dung lượng nhạc tải” để mở đúng bảng. Lối Chọn hết
→ Xóa có sẵn thay cho nút Xóa toàn bộ kiểu cũ. Không thêm nút vào thư viện,
không tự chọn hay xóa dữ liệu. Phần nhạc chưa có nhãn rõ được ghi là *chưa rõ*,
không mặc định AAC. Bìa đã lưu tính riêng; không gộp lời, MV, nhạc trên máy
hay ảnh chỉ có trên mạng. Chi tiết chỉ dùng nhãn và số byte đã lưu, không
đọc/giải mã lại bài.
