# HolySic · Phòng nghe và lịch hẹn

## Hai việc để nghiệm thu

**1. “Soạn cho mình 5 bài hợp buổi chiều mưa.”**
Ở Chat, chỉ cần gõ yêu cầu. Khi DJ gọi công cụ, dòng trạng thái cho biết ứng dụng đang làm gì. Mở **Hoạt động** nếu muốn xem từng bước: tra danh mục, có bao nhiêu kết quả, hay chưa có kết quả. Một lệnh bị chặn trước khi chạy không được báo là đã làm. Khi có bản mix nháp, màn hình ưu tiên hai bài đầu; chạm để xem cả danh sách. **Thêm cuối hàng chờ** không thay thế nhạc đang phát. Những thao tác khác, như lưu playlist, nằm dưới **⋯**. Tạo bản nháp không tự phát, thêm hàng chờ hay lưu playlist.

**2. “Lên lịch soạn 15 phút nhạc mỗi ngày từ sáng mai 07:15.”**
Chat mở lịch nháp trên máy. Kiểm tra **Khi nào?**, **Soạn gì?**, nguồn nhạc và lần chạy tới trước khi bấm **Lưu lịch**. Có thể đổi giờ, kiểu lặp và nguồn mà không phải viết lại câu. Khi tới hạn, vào **Lịch nghe** để xem bản nháp và những bài đã lấy từ nguồn của lịch. Chỉ khi bạn bấm **Lưu playlist** thì bản nháp mới thành playlist. Có thể mở lịch sử hoặc tạm dừng; đổi nguồn, bài bị chặn, hết hạn hay một lần lưu trước đó chưa xác nhận không được coi là thành công. Lịch chạy trong thời gian app hoạt động; không hứa soạn nhạc ngầm sau khi hệ điều hành đóng app. Phần nhạc cục bộ này không cần gửi tin nhắn đến provider.

## Nhìn đúng những gì DJ làm

- **Bước công cụ** là sự kiện ứng dụng ghi nhận. Tên lệnh dở dang do endpoint gửi không phải bằng chứng thực thi. Không hiển thị chuỗi tham số, thông tin xác thực hoặc dữ liệu riêng thô.
- **Tóm tắt từ mô hình** là tùy chọn riêng. Trong Cài đặt AI → Kết nối & mô hình → **Responses** → **Tùy chọn Responses**, bật **Yêu cầu tóm tắt trong Chat** và lưu cấu hình nếu endpoint/model hỗ trợ. Lượt Chat yêu cầu trường công khai `reasoning.summary=auto`. Tóm tắt hiển thị trong phần hoạt động mở rộng khi phản hồi đang đến, không phải lời đáp hay biên nhận. Không đọc kênh suy luận nội bộ. Nếu endpoint từ chối tham số, tắt tùy chọn trước khi gửi lại; app không tự gửi lại cùng câu chỉ vì thiếu tóm tắt. [Giao thức sự kiện Responses](https://developers.openai.com/api/reference/resources/responses/streaming-events).
- **Mở lại:** với lượt hoàn tất chỉ dùng công cụ công khai, có thể xem lại các mốc đã kiểm chứng. Chuỗi tìm kiếm, tên ghi chú, dữ liệu từ nguồn riêng và tóm tắt của provider không được lưu vào nhật ký công cụ, cũng không nối trở lại prompt. Bản nháp có thể phụ thuộc nguồn hiện tại; nhật ký không phải nút tự chạy lại hành động.
- **Bộ nhớ:** các chế độ Tắt/Duyệt trước/Tự ghi nhớ vẫn giữ nguyên, không chuyển người dùng cũ sang tự lưu. “Đừng lưu nhé. Mình thích jazz” tắt tool bộ nhớ **riêng lượt đó**; lượt sau vẫn do model quyết định. Biên nhận **Đã nhớ** chỉ xuất hiện khi thực sự ghi trên máy và có Hoàn tác.
- **Phạm vi riêng:** lựa chọn nguồn và chịu ràng buộc người nhận vẫn ở phần cài đặt/chọn mục. Tối giản ô soạn không có nghĩa bỏ quyền kiểm soát.

## Áp dụng an toàn (PowerShell)

Đây là **một patch gộp** từ commit gốc `047c01d9feedbe1458612e2847ce1f171d5e6f63`. Không chồng nó lên bản v34/v35 hoặc bản đã apply patch cũ. Từ một clone có commit gốc, lưu patch ở ngoài thư mục repo rồi tạo một worktree mới:

```powershell
$p = (Resolve-Path "$HOME\Downloads\HolySic-Phong-nghe-va-Lich.patch").Path
git worktree add -b review/phong-nghe-va-lich ../holysic-phong-nghe 047c01d9feedbe1458612e2847ce1f171d5e6f63
if ($LASTEXITCODE -ne 0) { throw 'Khong tao duoc worktree' }
Set-Location ../holysic-phong-nghe
git apply --check --index "$p"
if ($LASTEXITCODE -ne 0) { throw 'Patch khong khop, chua ap dung' }
git apply --index "$p"
if ($LASTEXITCODE -ne 0) { throw 'Ap dung that bai' }
git status --short --branch
```

Không có commit/push từ lệnh này. Các kịch bản Chromium kiểm luồng app với endpoint và kết quả nhạc mô phỏng, không đánh giá chất lượng tư duy của model đang cài trên máy bạn. Bản xuất Expo/Hermes không phải IPA đã ký, không thay cho kiểm thử bàn phím, VoiceOver, thông báo và vòng đời trên iPhone thật.
