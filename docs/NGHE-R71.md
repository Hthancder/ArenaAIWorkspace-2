# HolySic R71 · Nghe nhạc hằng ngày

Bản R71 tiếp nối đúng cây R70. Giữ dữ liệu tải ngoại tuyến, định danh bản thu,
thao tác phát và quyền của Lịch DJ; không mở thêm quyền hoặc tác vụ chạy ngầm.

## Trang chủ và Tìm kiếm

- Không đẩy bài người nghe sắp chạm xuống chỉ vì gợi ý mạng đến muộn. Giữ
  phần tìm trên máy ổn định khi nguồn trực tuyến còn chờ; gợi ý sớm vẫn xem
  được, và có thể đưa lựa chọn khác khi thực sự không có kết quả.
- Danh sách theo tâm trạng phân biệt đang tìm, lỗi nguồn, kết quả chưa đầy đủ,
  tạm dừng và hết kết quả thật. “Thử lại” là thao tác riêng. Rời mục đang chờ
  không chạy lại truy vấn khi quay vào; phần nhạc đang phát không đổi.
- Khi dùng bàn phím, thử lại giữ tiêu điểm trong mục đang xem, không rơi về đầu trang.
- Trên Web, nếu màn ngang ngắn và một bài đang phát, khi bấm chọn tâm trạng, chỉ đưa
  phần đầu của mục đó vào tầm xem một lần để trạng thái và nút không nằm sau
  thanh phát. Không kéo theo kết quả đến sau.

## Đang phát và hàng đợi

- Khi sửa, xem hay lưu một đoạn A–B, đoạn đang nghe tiếp tục lặp nguyên vẹn.
  Khi có bản chỉnh chưa áp dụng, giao diện phân biệt hai đoạn. Chỉ “Lặp đoạn
  mới” chuyển điểm phát. Có thể dừng lặp mà không dừng nhạc.
- Hàng đợi ở màn hẹp/chữ lớn ưu tiên chiều rộng cho tên bài; thao tác duyệt,
  thêm/bớt và hủy có vị trí riêng. Hai bản thu trùng tên hiện năm và thời lượng
  thật đã biết; với bản vẫn giống nhau thì giữ phân biệt theo vị trí. Có thể tìm
  bằng năm hoặc thời lượng; xác nhận áp đúng lần xuất hiện, hoàn tác không đổi bộ phát.

## Thư viện, tải xuống và ngoại tuyến

- Dồn phần thứ tự và cách xem vào cùng một mục. Màn ngang ngắn ưu tiên chỗ cho
  bài và các điều khiển đang cần, không để hàng đầu lọt dưới thanh phát.
- “Phần đã lưu” cho biết đúng những gì có trên máy. Khi ngoại tuyến, mục bổ sung
  không có lựa chọn giả vờ chạy được; các mục hiện tại và lịch sử vẫn đọc được.
  Xoay màn hay đóng khung phụ không làm mất tiêu điểm đang dùng hoặc đổi bản phát.

## Lịch trong Miu

- Khi xử lý lịch bị bỏ lỡ, lịch sử giữ giới hạn ở lịch đã chọn. Rời chi tiết về
  lịch sử giữ trang, hàng và tiêu điểm, kể cả kết quả nằm sau “Xem thêm”.
- Lịch có bản thu cần kiểm lại hoặc chưa có bài có lối sửa đúng nơi. Đổi bản
  thu vẫn được xem trước và xác nhận; không chạy lại hoặc đổi bài chỉ vì mở khung.
  Hai phiên bản cục bộ cùng tên có thông tin phân biệt ngay khi chọn và khi duyệt.

## Điều kiện nghiệm thu toàn bản

| Bối cảnh | Điều người nghe quan sát được |
| --- | --- |
| Tìm đúng một bản đã tải, gợi ý trực tuyến về chậm | Bài và vùng chạm giữ nguyên chỗ; đúng bản cục bộ phát khi chạm |
| Mở mục tâm trạng, nguồn trả lỗi rồi phục hồi | Trạng thái đúng và có retry; bước đọc dữ liệu không thay bài đang nghe |
| Màn ngang với chữ lớn hoặc phím | Không có điều khiển thiết yếu ở dưới thanh phát; cùng bản, cùng thao tác |
| Chỉnh mốc A–B trong lúc đang lặp | Có thể lưu/xem bản chỉnh mà đoạn hiện tại vẫn tự lặp; bản chỉnh chỉ chạy khi bấm lặp mới |
| Hai bản thu trùng tên trong hàng đợi, Downloads hoặc Lịch DJ | Chọn đúng bản, còn thông tin phân biệt ở bước duyệt, không thay bài đang phát ngoài ý muốn |
| Lịch cần sửa hoặc kết quả nằm ở trang tiếp | Đi đúng lịch và đúng hàng khi quay lại; không tự chạy lịch hay tự phát nhạc |
| Áp gói | Bản sao mới từ 047c01d cho đúng cây đối chiếu; không đẩy mã hoặc chạy build tự động |

Số đo là từ ứng dụng thật trên Chromium với dữ liệu thử, mạng/nhà cung cấp
mô phỏng và chữ 2× bằng CSS. Không dùng kết quả để suy ra đã qua kiểm tra thiết
bị iPhone, chạy Xcode hoặc tạo IPA. Các bước riêng về native nằm ngoài bản kiểm này.
