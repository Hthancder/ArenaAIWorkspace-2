# Thông số nâng cao của DJ

**Cài đặt AI → Kết nối & mô hình → chọn Model ID → Thông số nâng cao.**
Gõ số, chọn mức rồi bấm **Lưu cấu hình**. Không cần chỉnh nếu model đang chạy tốt.
Ví dụ: muốn chỉ dùng Top P, nhập `0,85`, để trống Temperature. Không cần tự gõ JSON.
**Hủy sửa** quay về giá trị đã lưu. **Về mặc định ứng dụng** rồi lưu để bỏ cấu hình riêng.
**Dùng mặc định model** rồi lưu để không gửi tham số lấy mẫu nào, kể cả mức nhiệt của Vai trò.
Việc này không bỏ giới hạn đầu ra hoặc thay đổi các quyền đã cấp.

## Phạm vi

- Một endpoint đang hoạt động; mỗi cặp **Model ID + định dạng** có cấu hình riêng. Chuyển lại đúng cặp để dùng lại giá trị đã lưu. Khi thay hẳn địa chỉ endpoint và lưu, app bỏ các cấu hình riêng trước đó. Không giữ danh bạ endpoint, khóa hay header trong cấu hình thông số.
- Cấu hình cũ không có thông số riêng vẫn chạy như trước: nhiệt độ do ứng dụng chọn cho từng tác vụ (hoặc bỏ qua khi bật Tương thích), trần token theo từng bước. Nếu đã tùy chỉnh, chỉ gửi giá trị tự chọn; ô trống không ngầm cộng thêm mức nhiệt cũ. Tương thích không chặn giá trị người dùng đã nhập rõ ràng.
- Áp dụng cho các lời gọi sinh nội dung, cả có và không streaming, kể cả bước dùng công cụ. Không áp dụng cho danh sách model, tra cứu catalogue hoặc nhà cung cấp tìm kiếm web. Không sửa tên model, công cụ, quyền hay định dạng JSON để ép API nhận tham số.
- Hai đường dẫn **Ngữ cảnh** và **Chờ** mở cài đặt chung của Chat, không nhân bản các trường này theo từng model. Thời gian chờ tính khi không có tiến triển. Việc tăng trần đầu ra không thay đổi cửa sổ ngữ cảnh thực hoặc số token đã chừa cho câu trả lời.

## Đối chiếu yêu cầu

| Điều chỉnh | Chat Completions | Responses |
|---|---|---|
| Temperature 0–2, Top P 0–1 | `temperature`, `top_p` | `temperature`, `top_p` |
| Trần đầu ra, 16–8192 token | `max_tokens` cho máy chủ cũ **hoặc** `max_completion_tokens` | `max_output_tokens` |
| Suy luận: none, minimal, low, medium, high, xhigh, max | `reasoning_effort` | `reasoning.effort` (giữ tùy chọn tóm tắt riêng) |
| Chi tiết: low, medium, high | `verbosity` | `text.verbosity` (giữ schema khi cần) |
| Mức phạt lặp −2 đến 2 | `frequency_penalty`, `presence_penalty` | Không gửi |
| Seed thử nghiệm, số nguyên 32-bit có dấu | `seed` | Không gửi |

Trần hiệu lực là mức nhỏ nhất giữa số tự chọn, phần dành cho đầu ra nếu có, và giới hạn của tác vụ.
Ví dụ Chat thông thường chừa 1024 và đặt 2048 thì vẫn gửi 1024. Việc chọn mức suy luận cao có thể dùng nhiều token hơn, khiến phần chữ ngắn lại. Seed không bảo đảm cùng câu trả lời.

**Tương thích tùy model.** Nút kiểm tra chỉ tải danh sách model. Máy chủ có thể bỏ qua hoặc từ chối một trường, nhất là khi kết hợp lấy mẫu và suy luận. Khi máy chủ chỉ rõ trường bị từ chối, Chat có thể nêu tên tham số đã biết; không chép nội dung lỗi thô. Nếu không rõ, kiểm tra định dạng, thử để trống tham số hoặc khôi phục mặc định, rồi chủ động gửi lại. Không tự đổi định dạng hoặc gửi lại yêu cầu bị từ chối.

Đối chiếu định dạng: [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create), [Responses](https://developers.openai.com/api/reference/resources/responses/methods/create), [ví dụ giới hạn theo model](https://developers.openai.com/api/docs/guides/latest-model?model=gpt-5.2). Các endpoint bên thứ ba có thể hỗ trợ ít tham số hơn.

## Kiểm thử

- `scripts/tests/dj-generation-profiles.test.cjs`: kiểm tra định dạng, trường bỏ trống, số 0, lỗi dữ liệu, cách ly model, công cụ, JSON và SSE.
- `scripts/tests/dj_generation_settings_smoke.py`: Chromium với API giả lập; cài đặt thật → lưu → tải lại → nhắn Chat → kiểm tra nội dung POST. Không xác nhận khả năng của máy chủ thương mại hay thiết bị iOS thật.
