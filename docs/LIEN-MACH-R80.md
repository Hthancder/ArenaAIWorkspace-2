# HolySic R80 · Liền mạch

Tiếp nối đúng cây R79 `dbfd5fcc78edad131e1d51f321b5b3c48a1ad421`.
Bố cục đặt thao tác thường dùng trước, không thêm tab hay quyền mới.

## 1. Tìm kiếm không đưa bạn về đầu

- Cùng truy vấn và bộ lọc: “Thử lại” tiếp tục đúng chỗ đang xem. Bản tải
  bạn đã mở rộng, bài đang nghe và kết quả từ nguồn tốt vẫn dùng được
  trong lúc đợi. Hàng báo tình trạng gọn nằm ngay trên phần kết quả mạng.
- Chỉ hỏi lại nguồn thất bại. Nguồn đã trả lời tốt không bị gọi thêm;
  nếu một nguồn vẫn lỗi, app nói rõ vẫn giữ kết quả trước. Sau khi
  tìm xong, bàn phím có thể tiếp tục ở phần kết quả.
- Đổi truy vấn, bộ lọc, danh sách nguồn hoặc sang chế độ trên máy
  không được dùng lại kết quả khác phạm vi. Chưa có mạng thì không tự
  gửi bản nháp tìm riêng tư khi kết nối lại.

## 2. Thư viện phân biệt đúng bản tải và bản đã thích

- Khi một bản đã thích cũ và một bản tải mới sử dụng chung mã nguồn
  nhưng thông tin bản thu mâu thuẫn, tìm chung ưu tiên bản đã tải
  thực sự khớp. Năm và album hiện ngay cạnh bài.
- Tìm rõ tên album/năm của bản cũ vẫn thấy bản cũ. Nếu chưa có đúng
  tệp, app không tự chọn bản tải khác hoặc hiểu đó là bài đang phát.
  Thiếu metadata không tự biến một bài thành hai bản.
- Nhấn tim trên bản khác không gỡ bản cũ. Có lựa chọn “Đổi bản đã
  thích” ghi rõ hành động, giữ vị trí trong danh sách và có hoàn tác.

## 3. Trình phát có lối rõ ràng đến MV

- Menu ⋯ trên Web có “Video âm nhạc” ở chỗ trước kia lặp nút thu gọn.
  Không thêm nút ở đầu Player. Vẫn giữ thao tác giữ máy quay và lối
  từ khung video; mở hay đóng cài đặt không tua hoặc thay bài.
- Chọn bản và lưu ngoại tuyến nằm trên cùng. Độ nét khi xem online
  tách khỏi file đã tải và không đổi file đang giữ trên máy.
- Căn sớm/trễ nằm trong “Khớp MV với nhạc”, có tóm tắt mức bù. Mở khi
  cần: tách “Bài này” và “Mọi MV”, có bước 0,05/0,5 giây, đặt lại, và
  vùng bấm ít nhất 44px trong bản Web kiểm. Đóng trả về đúng nút ⋯
  với bàn phím. Một cử chỉ bắt đầu ở bài trước không mở bảng cho bài mới.

## Điều cần giữ

| Ngữ cảnh | Kết quả |
|---|---|
| 12 bản tải, nguồn bài ổn, nguồn album mất mạng | Không thu 12 xuống 6; chỉ thử lại album, không dừng audio |
| Tìm cả hai năm, còn đúng bản 2024 | Nghe 2024; hỏi rõ 2012 không tự phát 2024 |
| Đổi bản yêu thích | Chỉ đổi sau khi chọn rõ, hoàn tác khôi phục đúng bản và thứ tự |
| Màn hẹp hoặc ngang, đọc ở cỡ chữ lớn | Chọn/Lưu tìm được; khớp hình-tiếng mở sâu, bấm được |
| Giữ nút MV khi tai nghe chuyển bài | Không mở từ cử chỉ cũ; thao tác mới mở đúng bài |

Bản thử dùng file âm thanh và dữ liệu danh mục tự tạo, không gọi
nhà cung cấp thật. Không xem thử này như kiểm iPhone, Xcode hay IPA.


## 4. Giữ đúng chỗ khi kết quả mới trả về

- Nguồn album hồi phục không chèn một dải ảnh bìa lên trên những bài đang
  xem. Nếu chưa có dải album, các album bổ sung nằm dưới bài hát. Trạng
  thái hoàn tất thay cho nút Thử lại ở cùng chỗ, không kéo nội dung.
- Nếu nguồn vừa hồi phục tìm ra các bản thu rõ hơn của cùng tên bài,
  bản đã có vẫn không biến mất ngay dưới điểm chạm. Bản thu chính xác
  xuất hiện bổ sung; query/bộ lọc đổi sẽ bắt đầu lại như bình thường.
- Đo tâm thế đọc bằng toạ độ nhãn bài đang có: checkpoint chưa chỉnh
  dời từ 652 tới 824px; bản mới giữ 652px, và ở 320px giữ 488px. Bảy bước:
  nguồn lỗi, giữ nguồn khoẻ, thử chưa thành, album hồi phục, giữ vị trí và
  bài đang phát, chuyển focus sau thao tác, truy vấn riêng không lên mạng.

## 5. MV chỉ chuẩn bị hình khi có chỗ sử dụng

- Bật Tự phát MV không bắt buộc app tải hình chỉ vì đang nghe ở Thư
  viện. Nếu không xem, không dùng nền/tiếng MV và không mở PiP có MV,
  lượt phát mới không tự tra stream hoặc nạp video. Settings giải thích
  rõ hành vi. Người dùng tắt Auto vẫn mở bằng nút máy quay như cũ.
- Trở vào Trình phát của cùng lượt giữ đúng hình đã chuẩn bị; nhạc không
  tua hay khởi động lại. Thu nhỏ dừng hình nếu không còn nơi cần hình.
  Đổi bài là một lượt khác, không mượn hình/nhạc của bản cũ. Cửa sổ nổi
  MV thực của Chromium vẫn chạy qua thu nhỏ và chuyển bài; chọn nền
  MV vẫn dựng hình mà không cần mở Player.
- Fixture chặn mọi dịch vụ thật, đếm mạng trong khoảng 8,7 giây nghe
  nhạc WAV ở Thư viện. Trước: 1 request tra stream và 1 request file
  ở mức đang chọn 1080p. Sau: 0. Mở Player vẫn phát H.264 mock bằng
  đúng decoder hình, dùng cùng đối tượng audio. Khi mở lại cùng bài
  không lặp request. Đây là số request, không phải FPS hay số đo pin.

## 6. Danh sách đến nhẹ hơn, tôn trọng lựa chọn Chuyển động

- Tắt chuyển động trong app cũng tắt hiệu ứng xuất hiện ở kết quả tìm,
  album, playlist và các khung dùng chuyển động mở nhẹ. Tiết kiệm pin và
  Giảm chuyển động của hệ thống vẫn có quyền ưu tiên. Hủy hoạt ảnh nếu
  người dùng vừa đổi sang Tắt; giữ nguyên hàng và focus, không dựng lại.
- Mức Thấp đi rất ít và chỉ nhấn vài dòng đầu. Mức Vừa mặc định có tối đa
  6 dòng mở nhẹ thay vì 12, dừng transform khi đã ổn định. Mức Cao có
  nhịp rõ hơn nhưng không chạy xuyên phần còn lại.
- Đo bằng thay đổi transform trên dòng đầu tiên trong Chromium, không
  phải đếm khung hình: Tắt trước 19 vị trí khác nhau, bản mới 0; Vừa
  vẫn có chuyển động, số bước mẫu khoảng 21→14. Giảm chuyển động hệ
  thống 0. Cả 20 bài vẫn đến được khi cuộn.
- Dấu bài đang phát trong danh sách vẫn phân biệt đang nghe và đang dừng
  ngay cả khi tắt hoạt ảnh: ba vạch cao tương phản khi phát, hạ xuống
  khi dừng. Ở cùng lượt nghe thật, nhãn trước đây có 49 thay đổi
  transform trong mẫu; Tắt/Giảm chuyển động bây giờ đều 0. Mức Vừa
  vẫn chuyển động; âm thanh và nút Phát/Tạm dừng giữ nguyên.

## 7. Thư viện mở ngoại tuyến không che ô tìm

- Khi mở lạnh không mạng, thông báo nổi từng nằm trên cả ba điểm trong
  ô tìm Thư viện ở 320px và 390px. Trạng thái giờ chuyển thành dấu đám
  mây nhỏ bên cạnh nút thư mục, có nhãn đọc cho trợ năng, không phải
  một nút bổ sung. Khung rộng có thêm chữ “Ngoại tuyến”.
- Toàn bộ ba điểm kiểm đều tới đúng ô tìm ở 320, 390 và 568px ngang.
  Chạm và nhập một truy vấn, Thư viện mở đúng kết quả có trên thiết bị.
  Giữ nguyên công tắc báo ngoại tuyến và thông báo cũ ở các màn khác.

## 8. Tải dở trên thiết bị không giả là bản đầy đủ

- Với bản tải đời mới có số byte đã xác nhận khi lưu, nếu tệp trên máy
  không khớp thì không hiện là bài có thể phát. Không áp phép đo này lên
  các bản cũ có kích thước chỉ là ước tính. Bài tải lành vẫn dùng được.
- Đã tải có một mục “Bản tải cần kiểm tra” chỉ khi thực sự có vấn đề.
  Bạn vẫn thấy bài, nghệ sĩ và album để mở tuỳ chọn tải lại, kể cả
  khi bài không nằm trong playlist. Không tự tải khi vừa có mạng.
- Chỉ tải lại bằng nguồn đúng bản còn dùng được, không tìm tên để thay
  bằng một bản khác. Nguồn không xác định được thì báo rõ. Giữ thư mục,
  ảnh bìa, cờ lời/MV và bài khác. Không dừng bài đang nghe.
- Chromium với MP3 mô phỏng: tệp 29.645/72.306 byte từng hiện như hoàn
  chỉnh; bản sửa chờ xác nhận rồi phục hồi đúng 72.306 byte và SHA-256,
  giữ ảnh bìa byte-for-byte. Mở lạnh ngoại tuyến phát từ tệp mới không
  dùng mạng. Đây là kiểm tra kích thước đã cam kết, không phải khẳng
  định phát hiện được mọi loại tệp hỏng.


## 9. Tìm kiếm Web chỉ tải bìa quanh phần đang xem

- Hàng bài hát có sẵn ngay. Chỉ ưu tiên bìa đầu danh sách và bìa ở gần
  vùng cuộn nhìn thấy; những bìa còn lại hiện khi đi đến. Không đổi chất
  lượng ảnh, tên bài, lựa chọn phát hay số kết quả. Mỗi vùng cuộn chỉ có
  một bộ quan sát nhỏ, và những bìa đã đến không bị tắt khi cuộn lại.
- Cùng 20 kết quả kiểm trên Chromium: ở 390px yêu cầu bìa ngay lúc mở
  giảm 20→13; ở 320px giảm 20→11. Bìa cuối vẫn giải mã đúng khi cuộn,
  hàng vẫn lấy được focus bằng bàn phím. Nếu cuộn qua đủ cả 20 ảnh,
  tổng số vẫn là 20. Không suy ra FPS hay hiệu suất iPhone.

## 10. Tắt Tự phát MV được giữ qua từng lượt phát

- Bấm máy quay chỉ mở MV cho lượt đang nghe. Thu nhỏ rồi mở lại trong
  cùng lượt vẫn còn hình nếu đã bật. Sang bản Live và trở lại Studio trong
  Thư viện không tải ngầm MV của lượt trước; muốn xem phải bấm lại.
- Khi đang xem toàn màn hình và chủ động sang bài tiếp, app vẫn tiếp tục
  phát đúng MV mới. Việc đổi bộ giải mã âm thanh của cùng bài không bị
  hiểu là yêu cầu mới. Không thêm cài đặt hay nút.
- Chromium dùng hai bản có cùng tên dễ nhầm: trước, chọn lại Studio khi
  Trình phát đóng đã yêu cầu một tệp MV; bản sửa không yêu cầu nào. Hình
  xuất hiện sau lần bấm máy quay kế tiếp. Cùng lượt mở lại không nạp lại,
  không đổi decoder audio. Có thử cả lối chuyển bài ở fullscreen.
