# HolySic: hướng dẫn thử bản tích hợp

Đây là **một bản vá mã nguồn**, không phải APK/IPA hay bản đã phát hành trên GitHub. Bản vá bao gồm các thay đổi AI DJ, thư viện, trình phát và lời bài hát; **không chồng lên các bản vá tích lũy trước**.

## Áp dụng an toàn

Giữ nguyên thư mục đang có thay đổi chưa commit. Có thể tạo một worktree mới từ commit gốc:

```sh
git worktree add -b test/holysic-morning ../HolySic-morning 047c01d9feedbe1458612e2847ce1f171d5e6f63
cd ../HolySic-morning
git apply --check /duong-dan/HolySic-Morning-2026-12-10.patch
git apply /duong-dan/HolySic-Morning-2026-12-10.patch
npm ci
npm run typecheck
npm run build:web
```

Thay đường dẫn ví dụ bằng nơi đã lưu tệp. Nếu bước `--check` báo lỗi, hãy kiểm tra lại commit gốc và dừng trước khi áp dụng. Không cần API key để biên dịch. Muốn dùng DJ thật, hãy tự chọn endpoint/model và xác nhận quyền trong **Cài đặt → AI & Quyền riêng tư**.

## Sáu hành trình nên thử

1. **Thiết lập rồi hỏi DJ.** Từ Trang chủ chọn **Hỏi DJ**, nhập câu hỏi trước khi cấp quyền. Mở đúng phần cài đặt từ lời nhắc, chọn nơi nhận và quyền, quay lại bản nháp rồi tự bấm Gửi. Thử một câu tiếp theo; rời màn hình rồi quay lại hoặc bấm Dừng. Những thao tác nhạy cảm như lưu một playlist hoặc ghi chú luôn cần xác nhận riêng.
2. **Hiểu phần ngữ cảnh của lượt.** Khi soạn mix, xem dòng mô tả yêu cầu, tuỳ chọn, giờ địa phương, gu nghe hoặc ghi chú được chọn. Chat phân biệt *đã chuẩn bị trên máy* với *đã nhận phản hồi*. Khi dừng giữa chừng, ứng dụng không thể khẳng định dữ liệu nào đã tới endpoint. Quyền gửi ghi chú khác với việc giữ ghi chú riêng trên máy.
3. **Điều khiển kết quả, không phải bắt đầu lại.** Có thể hỏi từ menu một bài hoặc playlist và bỏ mục đính kèm trước khi gửi. Với bản xem trước có bài phù hợp, thử thay một bài hoặc ghim bài kết của mix có thời lượng mục tiêu. Soát danh sách trước khi phát/lưu. Tại **Công thức & bản mix nháp**, mở một công thức để chuẩn bị bản mix mới; mở app lại không tự gửi lại yêu cầu bị gián đoạn.
4. **Chỉnh hội thoại.** Trên một tin đã gửi, dùng **Sửa và gửi lại** hoặc **Quay lại trước tin nhắn**. Quay lại sẽ xoá cả tin đã chọn và phần phía sau; nếu còn yêu cầu cũ để tiếp tục, DJ chạy lại từ phần còn giữ. Playlist hoặc ghi chú bạn đã chủ động lưu không bị hoàn tác.
5. **Nhạc trên máy.** Thử tìm bài đã tải khi ngoại tuyến; trong playlist, từ khoá không dấu như `den vau` có thể khớp `Đen Vâu`. Tải từ một bộ lọc chỉ đề xuất tối đa 50 bài còn đủ điều kiện; huỷ không bắt đầu tải. Với hàng đợi có bài lặp, kiểm tra đúng vị trí sau khi mở lại. Xoá phần chờ yêu cầu xác nhận và không xoá phần đã phát.
6. **Viết lời khi bài vẫn chạy.** Mở Lời bài hát từ trình phát, chọn soạn/nhập lời, gõ hoặc dán lời, chỉnh mốc thời gian rồi kiểm tra trước khi lưu. Đóng với bản nháp khác với lưu làm lời đang dùng. Bản chỉnh sửa lưu trong ứng dụng, không ghi đè tệp nhạc gốc. Nhạc nhập riêng không tự gửi tên bài/nghệ sĩ để tra lời trên mạng.

## Bằng chứng và giới hạn

Các kiểm tra tự động dùng Chromium, dữ liệu giả, endpoint đã chặn và tệp WAV thật trên máy kiểm thử. Đã kiểm tra luồng thao tác, nội dung gửi/không gửi, lỗi lưu và tiến độ phát; **không** dùng các kết quả này để kết luận về pin, FPS, VoiceOver/TalkBack, chạy nền hệ điều hành hay tương thích mọi nhà cung cấp. Chi tiết: [AI và độ tin cậy](OVERNIGHT-AI-LYRICS-RELIABILITY.md), [đo chỉnh lời](LYRICS-EDITOR-PERFORMANCE.md), [các tình huống liên màn hình](OVERNIGHT-CONSISTENCY-WAVE.md), [kiểm tra cuối](OVERNIGHT-LAST-MILE.md).
