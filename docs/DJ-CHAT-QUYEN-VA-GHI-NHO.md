# HolySic DJ • Chat và bộ nhớ do model điều khiển

## Thử ngay

1. **Chat không cần mở hết quyền.** Khi đã cấu hình endpoint và model, gõ câu hỏi. Nếu chưa cho phép gửi tin, Chat hiển thị đúng địa chỉ nhận. Bấm **Cho phép gửi tin nhắn** một lần: bản nháp vẫn còn và chưa có yêu cầu mạng của lượt Chat. Bấm **Gửi** khi bạn muốn. Không cần quyền tìm nhạc, đọc hàng chờ hay gửi ghi chú chỉ để hỏi về nhịp swing.
2. **Để DJ tự quyết định có gọi công cụ.** Vào **AI & Quyền riêng tư → Cá nhân hóa → DJ ghi nhớ thế nào?**. Chọn **Duyệt trước** nếu muốn sửa hoặc bỏ qua từng đề nghị; chọn **Tự ghi nhớ** nếu muốn DJ tự nhận ra chi tiết bền vững bạn vừa nói và lưu trên máy. Không cần nhắc “hãy nhớ” hoặc bấm Lưu thêm; sau khi ghi thật có **Hoàn tác**. **Tắt** ngừng công cụ ghi nhớ; bạn vẫn có thể tự viết ghi chú. Ghi chú do DJ tự ghi không được lấy từ kho Bộ nhớ để gửi đi, kể cả khi trước đây bạn đã cho phép gửi ghi chú duyệt tay. Câu gốc vẫn là tin nhắn bạn đã gửi đến model, và có thể nằm trong lịch sử của chính cuộc chat đó.
3. **Nói tự nhiên.** Thử “Mỗi lần soạn bài buổi tối, piano không lời giúp mình tập trung.” Không cần mở đầu bằng “mình thích”. Model có thể chọn gọi công cụ vì đây là một thói quen hữu ích, hoặc chỉ trả lời. Trong **Tự ghi nhớ**, nếu model chọn ghi một chi tiết đủ căn cứ, ứng dụng lưu ngay: chỉ báo nhỏ **Đã nhớ** kèm **Hoàn tác** mới xuất hiện. Chạm **Đã nhớ** để xem ghi chú trên máy. Trong **Duyệt trước**, bạn sửa hoặc bỏ qua thẻ đề nghị. Cùng một câu, nếu model không gọi công cụ thì không tự xuất hiện thẻ, cũng không ghi. Hãy so sánh với “riêng tối nay cho mình nghe piano”; câu đó không phải thói quen lâu dài. Nếu đang nhờ một việc khác trong cùng tin nhắn, DJ có thể tiếp tục việc nghe nhạc và chỉ đưa ra đề nghị để bạn duyệt, thay vì tự ghi.
4. **Xem kết quả thật.** Bấm **Bộ nhớ** trên đầu Chat để đọc, sửa hoặc xóa ghi chú. Nhãn hoạt động công cụ, thẻ đang chờ, xác nhận đã ghi và ghi chú hiện có là các trạng thái khác nhau. Câu do model viết không phải biên nhận. Tắt quản lý tự động không xóa nhạc hay ghi chú đã lưu.
5. **Dùng dịch vụ nhạc khi bạn muốn.** Khi cho phép công cụ danh mục, model có thể chọn truy vấn, xem kết quả thật rồi chọn bước tiếp theo. Một lượt Chat không có quyền danh mục vẫn dùng được. Cho phép Chat không tự cho phép gửi từ khóa đến dịch vụ nhạc hay gửi nguồn riêng (lịch sử, ghi chú, thư viện) đi. Có thể thu hồi trong Cài đặt.

## Hợp đồng giữa model và ứng dụng

| Quyết định | Ai quyết định / ai thực thi |
| --- | --- |
| Chi tiết nào hữu ích lâu dài? Có cần công cụ không? Có việc nghe nhạc khác cần tiếp tục không? | Model đọc ngữ cảnh của lượt đang gửi và chọn một lệnh có cấu trúc hoặc không gọi. Không dùng danh sách thể loại hay cụm “mình thích” để ép chạy. |
| Điều gì có thể ghi? | Ứng dụng kiểm tra mẫu lệnh, trích dẫn từ đúng lời người dùng trong lượt hiện tại, chế độ ghi nhớ và trạng thái hội thoại. Không lấy suy diễn của assistant hay lời cũ làm bằng chứng cho lần ghi mới. |
| Đề nghị khác biệt thế nào với đã lưu? | Đề nghị cho phép sửa, lưu hoặc bỏ qua. Ghi tự động cần chế độ người dùng chọn và dữ kiện đủ căn cứ trong lời người dùng, không phụ thuộc một câu lệnh cố định; ghi thành công có biên nhận cục bộ và cho hoàn tác. Một lần gọi tool chưa đủ để báo thành công. |
| Chat, tìm nhạc, chia sẻ ghi chú | Chỉ hiện công cụ phù hợp với quyền hiện có và kiểm tra lại ở thời điểm chuyển dữ liệu. Không xin hai biên nhận cho cùng hành động của Chat. Không lấy quyền của tính năng khác để thay cho đúng người nhận, cũng không tự gửi lại yêu cầu khi thu hồi. |
| Model không gọi tool hoặc endpoint không có khả năng tương ứng | Không giả lập một quyết định của model bằng từ khóa; thao tác thủ công **Bộ nhớ** vẫn dùng được. Khi không có công cụ nào cần đưa vào lượt Chat, gửi tin không kèm giao thức tool. |
| Ghi trùng, tin cũ, thu hồi, tải lại | Không nhân đôi ghi chú từ cùng lời gọi; không hồi sinh quyền hoặc ghi muộn sau khi mất thẩm quyền. Hoàn tác không được xóa nhầm ghi chú do bạn chỉnh sửa sau đó. |
| Đánh giá độ chính xác | Đây là kiểm chứng luồng phần mềm. Các model/endpoint khác nhau có thể chọn khác nhau; nếu muốn chắc chắn một dữ kiện đã được giữ, xem biên nhận và kho **Bộ nhớ**. |

Bản này giữ Chat/phòng nghe, Markdown, lịch, hàng chờ, xử lý mất mạng và bản sửa tìm kiếm ngoại tuyến của bản gộp trước. Không thêm trình lập lịch thứ hai, không tự gửi nhạc/ghi chú khi bật một công tắc cục bộ.

## Cách áp dụng

Đây là **một patch gộp** từ commit gốc `047c01d9feedbe1458612e2847ce1f171d5e6f63`, không phải phần tăng thêm để chồng lên patch v34/C1. Đặt file patch bên ngoài thư mục làm việc. Để tránh đụng vào thay đổi đang làm, tạo một worktree/branch mới trên đúng commit gốc. Ví dụ PowerShell, đứng trong clone của HolySic:

```powershell
$p = (Resolve-Path 'C:\Downloads\HolySic-DJ-Chat-tu-chu.patch').Path
git worktree add -b review/dj-chat-tu-chu ../holysic-dj-tu-chu 047c01d9feedbe1458612e2847ce1f171d5e6f63
if ($LASTEXITCODE -ne 0) { throw 'Khong tao duoc worktree. Dung tai day.' }
Set-Location ../holysic-dj-tu-chu
git apply --check --index "$p"
if ($LASTEXITCODE -ne 0) { throw 'Patch khong khop. Khong ap dung.' }
git apply --index "$p"
if ($LASTEXITCODE -ne 0) { throw 'Ap dung khong thanh cong.' }
git status --short --branch
```

Lệnh trên không commit, không push, không kích hoạt build. Tên branch/worktree phải chưa tồn tại. Khi nghiệm thu bản cài iOS, cần build/ký và thử trên thiết bị riêng; một bản web Chromium hoặc gói JS/Hermes không thay cho IPA.


### Gõ và gửi, không cần chọn ngữ cảnh

Chat tự dùng các lượt gần đây còn phù hợp trong **cuộc đang mở**, giới hạn bởi ngân sách ngữ cảnh. Khi người nghe đã cho phép đúng nguồn và nơi nhận, DJ có thể dùng trạng thái phát, tra cứu thư viện/lịch nghe theo nhiệm vụ và chọn ghi chú cá nhân phù hợp được phép chia sẻ. Đây không phải quyền đọc mọi hội thoại hoặc gửi toàn bộ dữ liệu. Ghi chú do DJ tự lưu vẫn không được xuất từ kho nhớ đến model; chính lời bạn đã gõ trước đó có thể còn trong lịch sử của cuộc đang mở. Quyền chia sẻ lâu dài vẫn nằm trong Cài đặt.

Ô nhập không còn hàng “Ngữ cảnh / Cân bằng”. Khi cần ngoại lệ: **⋯ → Chỉ dùng tin này**, hoặc **⋯ → Nguồn cho tin này** để bớt một nguồn. Ô nhập chỉ hiện dấu nhắc khi bạn tự đặt ngoại lệ. “Chỉ dùng tin này” vẫn gửi lời vừa gõ cho endpoint và có thể tìm cụm nhạc trong đó nếu được phép; đây không phải chat tạm không lưu trên máy. Mở/đóng menu không gửi gì và không thay đổi quyền chia sẻ. **Cách DJ trả lời** và **Lịch DJ** cũng nằm trong ⋯.
