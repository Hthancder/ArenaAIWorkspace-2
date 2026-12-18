# Miu: công cụ, bằng chứng và kết quả của một lượt

Phạm vi R66 là lớp nối mô hình với ứng dụng nghe nhạc, không phải thay giao diện Chat. Dùng `src/services/ai-dj/agent.ts` để hiểu thứ tự điều phối và `agentTools.ts` để kiểm tra mô tả cùng kiểu dữ liệu của từng công cụ. Không lấy danh mục đã xuất của một nhà cung cấp làm nguồn quyền.

## Hợp đồng

| Lớp | Chủ sở hữu dữ liệu và quyết định | Khi gặp lỗi |
| --- | --- | --- |
| Sổ công cụ | Ứng dụng đăng ký trước danh tính, mô tả, tham số, quyền, thời gian và kiểu kết quả. Tool chỉ nhận dữ liệu từ phần được cấp cho lượt đó. Không lấy lời nhắn, tài liệu, kết quả tìm hoặc danh sách do mô hình viết làm quyền bổ sung. | Nêu rõ lỗi kiểu dữ liệu hoặc thiếu bằng chứng. Chỉ đưa gợi ý sửa đối số trong phạm vi người dùng đã cấp. |
| Chat Completions / Responses | Mỗi lượt gọi trả đúng kết quả về đúng định danh của giao thức. Giá trị hiển thị và thao tác vẫn kiểm lại tại app, kể cả khi endpoint nói hỗ trợ schema nghiêm ngặt. Tên model tự cấu hình không xác nhận khả năng của gateway. | Không chuyển endpoint, nhà cung cấp hay nâng quyền vì một lỗi. Không làm tiếp nếu mất quyền, đổi phiên, bị huỷ hoặc sai danh tính. |
| Cấu hình tương thích | Chỉ thử bỏ một tuỳ chọn khi phản hồi 400/422 xác định đúng tham số không hỗ trợ, trước khi nhận dữ liệu hoặc chạy công cụ. Lượt hỏi thường có thể trả lời chỉ bằng tin nhắn hiện tại nếu endpoint nói rõ không hỗ trợ tool. | Không kèm hồ sơ, ghi chú, lịch sử, đối số tool hoặc kết quả cũ trong lần thử chỉ có chữ. Không giả lập quyền hay dùng văn bản trả lời như biên nhận. |
| Công cụ đọc | Phân biệt không có kết quả, có một phần và nguồn tạm không đọc được. Dùng vị trí hoặc ID do app cung cấp, không tự đặt ID hay suy từ tên giống nhau. | Nếu thử lại, giữ cùng phạm vi, gọi giới hạn và không dùng kết quả tới trễ sau khi đổi dữ liệu. |
| Công cụ đề xuất | Bản xem trước chỉ là đề xuất; app không coi lời đáp “đã làm” là áp dụng. Nhạc lưu và hàng chờ có thể chứa các bản thu hoặc lần xuất hiện trùng tên. | Muốn áp phải kiểm nhà cung cấp/tệp, bản thu, lượt phát, khóa thao tác và quyền hiện tại. Nếu không còn khớp, yêu cầu xác định lại. |
| Xác nhận thực hiện | Biên nhận phải từ thao tác ghi hoặc đọc lại của ứng dụng, không từ đoạn văn của mô hình. Tiến độ đọc, chờ chọn/duyệt, hoàn tất và thất bại cần tách riêng. | Nếu kết quả đọc/ghi đã được xác nhận nhưng đường truyền phần chữ bị ngắt, không được biến kết quả thành lỗi chung hoặc phát lại để “kiểm tra”. Nếu chưa biết ghi được không, nói chưa xác nhận. |

Hàng chờ, lịch sử nghe, playlist, bộ nhớ và trao đổi riêng có phạm vi riêng. Query công khai gửi sang dịch vụ tìm nhạc thay vì gửi bản ghi nghe hoặc ghi chú cá nhân. Tra bộ nhớ chỉ dùng dữ liệu đã được phép; dữ liệu gỡ hay bị thu hồi không được tiếp tục đi theo một yêu cầu cũ. Miu không được suy diễn sự cho phép từ lời văn tự nhiên, kết quả bài hát hay cài đặt nhập từ người khác.

## Giữ công cụ mở khi ngữ cảnh hẹp

- Giữ trọn yêu cầu hiện tại và từng cặp gọi/kết quả đang dùng; không cắt một nửa danh sách hay tự điền kết quả.
- Không cần một ID bài hát có sẵn mới được ưu tiên nhóm công cụ đọc nhạc. Khi người nghe đã cho phép đọc dữ liệu âm nhạc, app có thể thu hẹp danh sách schema ngay trước lượt đầu, ưu tiên thói quen nghe và nhạc đã lưu. ID để đọc sâu lyrics vẫn phải đến từ kết quả thật.
- Thêm lại từng công cụ đã được cấp chỉ khi schema còn vừa cửa sổ, không đẩy ra thêm tin nhắn gần đây. Bước tính này không tiêu tốn API và không thay cài đặt ngữ cảnh của người nghe. Cửa sổ quá nhỏ cho dữ liệu bắt buộc vẫn báo lỗi rõ, không gửi yêu cầu quá lớn.
- Rút phần mô tả lặp trong schema và lời hướng dẫn của các công cụ đã có, không bỏ tham số, giảm hoặc mở quyền để lấy chỗ. Kiểm thử với mặc định 8.192, vai dài, hồ sơ, bộ nhớ và nhạc cùng bật: lưu ghi chú, mở lại app, hỏi ở chat mới và tìm đúng chi tiết qua tool. Dữ liệu ghi chú không được tự gửi trước lần đọc được phép chỉ vì cả hai công cụ đang hiện diện.
- Không biến các kết quả “đã tìm”, “nháp chờ duyệt” và “đã thực hiện” thành cùng một trạng thái. Khi nối phần giao diện, đọc trạng thái và kết quả từ app; không suy từ câu văn model hay một thông báo mạng.

## Ví dụ: lịch chạy bản Live đã chọn

1. Từ Chat, Miu soạn bản nháp một lần sau 30 phút. Không phát và không ghi lịch.
2. Người nghe chọn bản Live, không phải Studio trùng tên, xem lại và chọn **Lưu và cho phép phát**. Lịch lưu bản thu đã xác định; không lưu URL phát do model cấp.
3. Đến giờ, một lần chạy đã đặt chỗ sẽ nạp bản thu đó dưới chế độ tắt tiếng. Nếu nguồn nói không mở được trong lúc chuẩn bị, thử lại tối đa một lần với đúng bản thu. Không tìm bài khác, không thêm lịch, không gọi lại model. Tệp của máy bị mất hay đổi không tự thay.
4. Giữa các bước đọc, kiểm lại quyền, trạng thái foreground, kết nối, hàng chờ, thiết bị âm thanh và đúng lần chạy. Nếu người nghe vừa Play, xoá lịch, đổi lựa chọn hoặc chặn bài thì dừng.
5. Một khi bàn giao bản thu cho player, không thử lại tự động nữa, kể cả khi phần đọc lại chưa xác nhận được. Thành công nghĩa là âm thanh của bản thu đã chạy, không chỉ là chuẩn bị xong hay đã phát trọn bài.

Điều này không mở thêm quyền chạy khi HolySic đã đóng. Hạn giờ hiện có và hàng rào dữ liệu vẫn áp dụng. Không dùng retry để lấp lỗi không hỗ trợ, mất nguồn hoặc cần quyết định của người nghe.

## Nguồn thiết kế và giới hạn áp dụng

- [OpenAI Function calling](https://developers.openai.com/api/docs/guides/function-calling): ứng dụng nhận yêu cầu gọi hàm, thực hiện và chuyển đúng output trả về. Responses và Chat Completions dùng bao hàm khác nhau; JSON Schema không thay cho kiểm quyền và kiểm kết quả.
- [OpenAI Streaming Responses](https://developers.openai.com/api/docs/guides/streaming-responses): các sự kiện lúc đang nhận và lúc hoàn tất khác nhau. Không chạy tool từ mẩu argument chưa có bằng chứng hoàn tất.
- [MCP Tools 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/server/tools): phân biệt kết quả có cấu trúc, lỗi riêng của tool và lỗi giao thức. HolySic dùng các nguyên tắc này cho sổ công cụ nội bộ; không ngầm tải server/plug-in MCP.
- [OpenClaw Memory](https://docs.openclaw.ai/concepts/memory) và [Context](https://docs.openclaw.ai/concepts/context): tách tìm bằng chứng khỏi việc lấy thêm chi tiết. HolySic không thêm kho mới hay cho đọc toàn bộ thiết bị.
- [RFC 9110 §9.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2): không tự lặp lại thao tác không idempotent khi chưa biết yêu cầu trước đã áp hay chưa. Ở đây việc nạp tạm một nguồn nhạc xác định không phải việc phát nó.

## Kiểm tra lại phần lịch

```sh
node --require ./scripts/tests/personalization-loader.cjs --test scripts/tests/dj-schedule-retry66.test.ts scripts/tests/dj-scheduled-output32.test.ts
python scripts/tests/dj_trusted_play31_smoke.py web-r66 --chromium /path/to/chromium --modes flap-chat,flap-responses,down-responses,drop-chat,withdraw-chat,clean-chat,video-responses
```

Kịch bản trình duyệt chặn yêu cầu ra mạng. Âm thanh được phát thật trên trình duyệt nhưng bài hát, dịch vụ và cả hai giao thức model dùng dữ liệu mô phỏng. Các kiểm thử adapter iOS không thay cho thiết bị thật.
