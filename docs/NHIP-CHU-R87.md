# HolySic R87 · Nhịp chữ

## Lời, chuyển động và chỉnh thời gian

- **Kiểu lời nhạc** lấy lời bài đang mở, ưu tiên dữ liệu đúng bản đã đọc hoặc có sẵn trên máy. Chỉ dùng câu mẫu khi không có lời; bộ xem thử không tua nhạc, không dùng bản nháp chưa lưu và không tạo lượt tra lời mới.
- Nhịp **Gõ chữ** trở về kiểu chữ đánh lần lượt, con trỏ khối và phần chưa hát giữ chỗ, dựa trên TypeLine của nền `047c01d`. Bộ lập lịch chỉ đánh thức khi mốc ký tự thay đổi; vẫn giữ cụm dấu tiếng Việt và emoji. Bốn hiệu ứng từng có trong mã gốc: **Toả sáng, Chiều sâu, Lấy nét, Mưa chữ**, ở nhóm **Hiệu ứng gốc** có thể thu gọn. Không nhân đôi hiệu ứng hiện hành hay đổi mặc định.
- **Đồng bộ → Theo chữ** nhận thời điểm chạm bằng đồng hồ âm thanh, chống lặp theo đúng ID ngón thay vì loại theo lúc JS xử lý, không lặp animation theo từng chữ. Quay vòng mốc dòng tiếp theo dựa trên chỉ mục thời gian; chỉnh sớm/trễ nối tiếp trên giá trị mới nhất. Vẫn giữ thả tay, giữ nốt, undo, offset và dữ liệu của dòng khác.

## Jukebox và các lớp giao diện sâu

- Nguồn **Đã tải** không cắt danh sách, giữ đúng bản vật lý và hiện riêng các bản có biên nhận hỏng từ cùng nguồn với màn Đã tải. Tìm tiếp theo bài, nghệ sĩ hoặc thư mục. Bản cần sửa không thể dùng để nối.
- **Tìm thêm** dùng đúng dịch vụ tìm nhạc hiện có của app; chỉ gửi từ khóa khi người nghe bấm tìm. Không tìm theo đường dẫn máy, không tự tải hay phát. Có xác nhận tải trong UI chỉ với nguồn giữ đúng bản thu của mình (Audius, hoặc SoundCloud/Bandcamp khi nguồn tương ứng khả dụng). Nguồn chỉ có bản nghe thử/metadata không thay được bản thu đầy đủ. Sau khi tải dùng bản chính xác trong Đã tải.
- Chromium đọc kích thước mẫu WAV/FLAC trước khi cấp phát PCM và có thể quy nhiều kênh hợp lệ về stereo có khoảng an toàn chống rè cho riêng bản nghe thử. Không thay file gốc. Vẫn giữ tối thiểu 12 giây mỗi bài, tổng 10 phút, an toàn giọng/nhịp, Bit-perfect và quyền sở hữu đầu ra. iOS tiếp tục yêu cầu tệp có cùng tần số lấy mẫu cho ghép trực tiếp.
- **Tuỳ chọn MV** trong toàn màn hình đóng một lớp bằng Escape/Back và đưa focus về đúng nút mở; lựa chọn gắn với lượt phát, không áp hành động của bài đã đổi. Chữ và icon hàng **Gom vào lượt nghe** cùng căn theo giữa nút.

Không thêm mục ngoài phạm vi. Không có claim iPhone, Xcode, IPA, hay provider thật.
