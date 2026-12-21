# HolySic R79 · Nhịp nghe

Tiếp nối đúng R78 · Sóng (`3672dfb18eebfe986ba5de2eebc01028cb3cdd18`).
Các thao tác quen vẫn ở chỗ cũ. Mở sâu khi cần, không thêm tab, dịch vụ,
quyền dữ liệu hay cài đặt phải học lại.

## 1. Trình phát, lời nhạc và toàn màn hình

- Thanh phát nhỏ giữ riêng ba việc: mở bài, đọc lời, điều khiển nhạc. Bài
  có lời đồng bộ vẫn mở được “Lời” trong khoảng nghỉ. Khi hẹp, “Thích” nằm
  trong tuỳ chọn bài hát như thao tác giữ bằng ngón tay; trên Web dùng
  Shift+F10, trên iOS có hành động truy cập tương ứng. View đủ rộng vẫn
  có nút “Thích” ngay.
- Đoạn hát ngắn được đặt đúng vị trí trên thanh thời gian. Giọng bè đi vào
  rồi dứt không làm câu chính biến mất; không kéo lời đến quá đuôi đã biết.
  Khoảng nhạc đệm thật của bản thu không bị biến thành một câu hát.
- Mốc đang phát trong Player, bìa toàn màn hình và MV đều mở cùng một
  “Tìm đoạn nhạc”. Có thể thử mốc, tìm câu hoặc xem đoạn đã lưu mà nhạc
  tiếp tục. Chỉ “Tua đến”, chạm mốc đã chọn hoặc “Nghe lặp” mới áp dụng.
  Khi đang chạy MV, không cần thoát màn hình để tìm; đường phát hiện tại
  vẫn giữ nguyên. Khung tìm ngắn, nền chỉ còn bìa/MV; mở thêm chiều cao
  khi vào trình chỉnh/lặp. Lời tải đến lần đầu không đóng Finder hay làm mất mốc
  đang gõ. Nếu đã đổi lượt phát hoặc bản lời đang dùng bị thay, mục cũ
  vẫn đóng để không áp nhầm kết quả.
- Mục đã lưu hiện hai đoạn gần nhất của bản đang phát; có “Xem cả …” chỉ
  khi còn đoạn khác. Chọn vào đoạn chỉ chuẩn bị mốc chỉnh. Nghe lặp là
  nút riêng. Danh sách đọc lại trước khi áp dụng: nếu đoạn đã bị bỏ lưu
  ở nơi khác, thông báo và không tua. Không mang mốc sang bản thu khác.
- Cử chỉ chạm/giữ/vuốt được ràng vào lần phát lúc bắt đầu đối với thao
  tác theo bản thu. Nếu bài tự đổi hoặc đổi bằng tai nghe, lần chạm cũ
  không tự thêm bài mới vào Đã thích, bỏ qua bài mới hay mở đầu một cú tua
  kép của bài mới. Lần chạm mới vẫn dùng bình thường.
- Thứ tự nút và vùng chạm ưu tiên tên bài ở màn hẹp. Mốc trên thanh
  thời gian cùng bố cục với bộ điều khiển; vùng chạm riêng, không giẫm
  lên phụ đề hay điều khiển tua. Giữ cách tắt hiệu ứng và giảm chuyển
  động hiện có; không thêm animation chạy nền.

## 2. Đồng bộ lời

- Tua xem trước bằng rail dùng chung. Chạm bị hủy, đổi khung nhìn hoặc
  đổi lượt phát thì bỏ xem trước, không áp mốc. Bàn phím và VoiceOver
  có bước điều chỉnh; sửa lời không tự điều khiển nhạc.
- Vạch mốc hiển thị vừa độ rộng, vẫn giữ mốc dòng, chữ và mốc lặp
  nguyên độ chính xác trong bản nháp. Không tạo hàng trăm nét SVG khi
  viewport chỉ đủ thấy vài chục nét.
- Chỉ hiện thao tác “Kiểm tra mốc lời” khi có việc cần xem: thiếu mốc,
  thứ tự bất thường hoặc mốc ngoài bài. Chọn nhóm đưa đến đúng dòng,
  không tự sửa, tua hay ghi đè. Các thẻ LRC riêng được giữ nguyên trong
  văn bản chứ không đưa vào danh sách câu hát.
- Tách mọi mốc lặp là một thao tác, không đọc/đắp lại toàn bộ văn bản
  giữa từng mốc. Giữ giọng, phần chữ, thứ tự cũ và lời thủ công.

## 3. Hàng chờ, phiên nghe và ảnh bìa

- Chạm vào tay nắm xếp thứ tự có sẵn để đưa đúng lần xuất hiện lên hoặc
  xuống một dòng; tên bản, vị trí và hoàn tác giúp đối chiếu. Kéo thả,
  bàn phím và thao tác trợ năng vẫn dùng được. Nếu bản đang phát đổi
  giữa chừng, menu cũ rút trước khi có thể ghi nhầm.
- Phiên đã cất, trình chọn bài, và lúc chuẩn bị phát kiểm tra cùng
  bản đã lưu. Nếu bản tải không còn hoặc chỉ còn một bản khác trùng mã
  danh mục, giao diện không mời “Nghe tiếp” nhầm. Có thể chọn bài khác
  trong phiên; bài hiện tại không tự dừng.
- Khung ảnh từ Player đến tuỳ chọn bài, hàng chờ, lưu bài và sửa lời
  giữ cùng ảnh gốc đã chọn. Không thay ảnh riêng bằng ảnh cục bộ của
  bản khác. Ảnh thiếu hay không đọc được dùng ảnh minh hoạ và phối
  màu nhất quán; màu nhấn đặt tay có ưu tiên hơn màu lấy từ ảnh.

## 4. Chọn MV đã tải ngay khi ngoại tuyến

- Trình phát và toàn màn hình có lối “Xem MV đã tải” ngay trong thông
  báo nếu bài này còn bản khác trên máy. Vẫn dùng màn chọn MV cũ, không
  mở tab hay thêm công tắc. Bảng chọn ngoại tuyến gọn theo số bản; danh
  sách dài có cuộn và lọc. Còn mạng vẫn có tìm và dán link như trước.
- Chỉ thấy tệp đã tải gắn với đúng bài hoặc bản dùng chung mà bài này đã
  được gán. Không mượn MV của bài trùng tên, không tìm mạng hoặc tải hình
  YouTube để dựng danh sách. Bản cũ thiếu tên video được phân biệt bằng
  độ phân giải và thời điểm tải, không lấy tên bài làm tên video.
- Chạm một bản đã tải để áp dụng riêng cho bài này. Không tua, đổi bài
  hay nạp lại nguồn nhạc. Video giữ bản tải qua đổi kết nối, kể cả khi
  480p thấp hơn chất lượng trực tuyến 720p. Có “Tắt MV”, “Dùng mặc định”
  và hoàn tác như các lựa chọn khác.
- Tệp bị xóa trong lúc chọn không áp dụng, không thay video đang xem.
  Nếu tệp đã chọn biến mất trước lần mở tiếp theo, app báo đúng lý do để
  đổi bản, không tự phát bản khác. Nếu bài đã qua khi lưu xong thì
  không đổi bộ phát của bài mới.

## 5. Lượt tải dở giữ đúng chất lượng đã chọn

- “Thử lại” sau lỗi mạng giữ giới hạn của từng lượt tải, kể cả khi đã
  đổi mặc định trong Cài đặt. Lượt mới dùng mặc định mới; tải đang chạy
  hay đã lưu không đổi. Lượt lỗi hiện độ nét bên cạnh tình trạng.
- Nếu nguồn không có ở mức đã yêu cầu, “Thử lại tất cả” không tự nâng
  mức. Đổi mặc định rồi chọn riêng “Thử 1080p” (tùy mức đã chọn) để xác
  nhận độ nét mới cho bản đó. Nếu nguồn chỉ báo lỗi chung, dùng lối
  “Thử riêng MV 1080p” ngay trên dòng lỗi; nút “Thử lại” vẫn giữ mức cũ.
- Nút thử lại trong Trình phát tiếp tục riêng phần MV trong cùng lượt
  tải, không gạt phần nhạc, bìa hay lời đã chọn khỏi danh sách. Bản nhạc
  chưa lưu xong vẫn phải được tiếp tục trước. Đổi màn hình, ngắt mạng và
  nối lại không tự khởi động lượt tải hoặc dừng bài đang nghe.

## Nghiệm thu có trọng tâm

| Tình huống | Điều phải đúng |
|---|---|
| Giọng chính 12–29s, giọng bè 15–20s, có khoảng nghỉ | Dòng chính còn hiện ở 17 và 24s; sau đuôi thật không hiện lời giả |
| Giữ nút/cử chỉ rồi tai nghe chuyển sang bản trùng tên | Không thích nhầm, tua nhầm hay nhảy qua bản mới |
| Chọn mốc trong bìa hoặc MV | Tra trước không đổi nhạc; xác nhận mới tua, trở về đúng màn |
| Chọn mốc đã lưu vừa bị xóa hoặc bản khác cùng tiêu đề | Không áp mốc cũ, không gán qua phiên, không tự phát lại |
| Chạm bị hủy trong Đồng bộ | Không ghi vị trí nhạc hay mốc lời; kiểm tra đưa tới đúng dòng |
| Phiên 2024, chỉ còn tệp 2012 cùng mã | Chặn phát nhầm; nếu đúng bản ghim còn, nghe tiếp đúng thời điểm |
| Xếp đúng một lần xuất hiện rồi hoàn tác | Giữ đúng phiên bản và không tải lại bộ phát |
| Cài màu tay, ảnh tuỳ chỉnh hoặc ảnh không đọc được | Màu tay giữ nguyên; các mặt hiển thị cùng ảnh đúng |
| Đang ngoại tuyến, MV được chọn chưa tải nhưng bài còn hai bản trên máy | Thấy đúng hai bản, chọn đúng file; không đổi âm thanh |
| Đã chọn bản 480p trên máy và có mạng trở lại | Giữ ảnh động ở 480p, không mở stream khác chỉ để khớp 720p |
| Tệp vừa bị xóa hoặc đã đóng màn chọn | Không áp dụng lượt chạm đang chờ |
| Lượt 480p mất mạng, đổi mặc định 1080p rồi thử lại | Giữ 480p; không tải lại nhạc, bìa hay phần lời đã lưu |
| Từ Trình phát thử riêng MV khi phần lời còn dở | Giữ phần lời trong lượt cũ; không đổi bài đang nghe |

Các số đo và ảnh trong gói lấy từ bản Expo Web thật trên Chromium,
với WAV và video tự tạo ở cục bộ. Không đại diện cho tốc độ/bộ nhớ thực
trên iPhone. Không đổi Swift/UIKit, không thực hiện Xcode, tạo IPA,
đẩy lên GitHub hoặc gọi nguồn AI thực trong lần này.
