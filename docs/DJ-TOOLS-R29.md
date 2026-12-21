# DJ · Phân biệt lượt thử, kết quả của công cụ và câu trả lời

**Chỉ một lệnh cũng lỗi trên R28a.** Với “Hãy nhớ «anh thích màu xanh da trời»”, nhà cung cấp giả lập gửi `dj-suggest-memory` có đủ chỉ dẫn và chi tiết, nhưng đặt ba ô không dùng (`subject`, `horizon`, `replaces`) là `null`. Giao diện vừa in “Đã thực hiện.” vừa báo “Có bước chưa xong · 1 bước”; kiểm tra trên máy không có ghi chú mới. Tra cứu bằng chủ đề với `phrase: null` cũng gặp lỗi. Bỏ các trường ấy thì cả hai thao tác chạy đúng, không cần đổi quyền. Đã so sánh trên cả Chat Completions và Responses.

Hai công cụ này còn được khai báo ở chế độ nghiêm ngặt mà không liệt kê đủ trường bắt buộc, nên có thể bị nhà cung cấp từ chối ngay từ yêu cầu đầu. R29 khai báo rõ các chuỗi tùy chọn có thể nhận `null`. Trước khi kiểm tra lệnh, bộ chuyển đổi chỉ bỏ giá trị `null` của những trường tùy chọn đã biết. Không tự bịa bằng chứng còn thiếu, không biến một khóa lạ thành hợp lệ. Nếu chỉ có lệnh lưu bị từ chối, câu báo hoàn thành của mô hình không thay thế được kết quả thật trên máy.

**Lỗi sau khi thử lại.** Cùng yêu cầu soạn 5 bài, một nguồn báo bận, Miu đổi truy vấn rồi chuẩn bị đủ 5 bài. Thẻ nhạc đã xác minh 5/5 nhưng dòng hoạt động vẫn hiện “Có bước chưa xong”. Hai đường khác cũng tái hiện được: sửa tham số tìm kiếm không hợp lệ và thay mã bài đã hết hiệu lực. Lỗi nằm ở cách tổng hợp trạng thái: chỉ một lần thử hỏng cũng đủ gắn cảnh báo cho cả lượt, dù kết quả sau đã khắc phục đúng việc đó. Không có cơ sở kết luận mọi lỗi của các nhà cung cấp đều do nguyên nhân này.

## Quy ước cho HolySic

- **Lượt thử** ghi sự kiện thực. Mở chi tiết vẫn thấy nguồn bận, lệnh bị từ chối hoặc không có kết quả. Không đánh dấu lệnh chưa chạy là đã chạy.
- **Kết quả** dựa trên dữ liệu ứng dụng đã đối chiếu. Nếu đã chuẩn bị đủ bài, dòng gọn giúp người nghe mở kết quả. Nếu chỉ có 3/5 bài, vẫn báo thiếu. Một việc khác thành công không tự xóa lỗi chưa khắc phục.
- **Lời đáp** có thể ngắt sau khi công cụ đã xong. Giữ kết quả kiểm được, nói rõ phần bị ngắt; đừng tự chạy lại thao tác có tác dụng phụ khi chưa biết nó đã hoàn tất chưa. Chuẩn bị đề xuất không phải là đã thêm bài, lưu playlist hay bắt đầu phát.
- **Hướng dẫn cho mô hình** cần nói rõ khi nào dùng công cụ nào, tham số và đơn vị, nguồn lấy mã bài, cách đọc trạng thái, và khi nào nên hỏi lại. Dùng mã do lượt hiện tại cấp, không tự đoán. Nếu truy vấn hợp lệ nhưng thiếu bài, có thể đổi truy vấn trong giới hạn người nghe đặt. Sai tham số không đồng nghĩa người nghe chưa cấp quyền. Không lặp y nguyên một lệnh thất bại để mong có kết quả khác.

## Đối chiếu tài liệu chính thức

1. [Function calling](https://developers.openai.com/api/docs/guides/function-calling): mô hình có thể yêu cầu thêm công cụ sau khi nhận kết quả. Ứng dụng kiểm tra đầu vào và trả kết quả hoặc lỗi cho đúng lời gọi; không chỉ trả câu chung chung. Với `strict: true`, đóng từng đối tượng bằng `additionalProperties: false` và nêu đủ trường trong `required`; nếu cần trường tùy chọn, biểu diễn giá trị rỗng bằng kiểu chấp nhận `null` tương ứng. Chế độ tương thích rút gọn không thay thế kiểm tra tại máy.
2. [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) dùng `assistant.tool_calls` rồi tin `role: tool` khớp `tool_call_id`. [Responses](https://developers.openai.com/api/docs/guides/migrate-to-responses) dùng các mục `function_call` và `function_call_output` khớp `call_id`, không dùng ID của mục thay cho mã lời gọi. Với nhiều lời gọi, mỗi lời gọi cần một kết quả riêng. Khi gateway tái dùng một mã ở lượt sau, vẫn phải giữ đúng thứ tự và cặp kết quả.
3. [Dữ liệu truyền từng phần](https://developers.openai.com/api/docs/guides/streaming-responses): ghép tham số đúng chỉ mục từng lời gọi. `response.output_text.done` không phải `response.completed`. Không chạy lệnh chỉ vì đã ghép được JSON hợp lệ khi luồng bị cắt trước tín hiệu kết thúc.
4. [Mô hình suy luận](https://developers.openai.com/api/docs/guides/reasoning) có thể yêu cầu chuyển tiếp mục suy luận đi kèm lời gọi công cụ, kể cả dạng mã hóa khi không lưu trạng thái. Đừng nhầm phần tóm tắt hiển thị với dữ liệu nối lượt mà nhà cung cấp cần. Với Responses chính thức có kiểm tra quyền gửi, R29 chỉ nối [tham chiếu theo ID](https://developers.openai.com/api/reference/resources/responses/methods/create) cho cùng lượt và chuỗi lệnh khớp. Không đưa nội dung suy luận, bản tóm tắt hay khối mã hóa vào yêu cầu kế tiếp. Cách làm này cần nhà cung cấp còn nhận ra ID; không phải cam kết hỗ trợ chế độ không lưu trạng thái, mọi mô hình hoặc gateway.

## Kiểm tra lại

Từ thư mục dự án đã có tsx, Python, Playwright, Chromium và bản xuất web:

```sh
tsx scripts/tests/ai-dj-protocol29.test.ts
python -B scripts/tests/dj_agent29_smoke.py /path/to/web-export --chromium /path/to/chromium --out /tmp/dj-proof
```

Bài kiểm tra TypeScript sử dụng bộ chuyển đổi thật và hàm gửi giả lập, duyệt toàn bộ khai báo công cụ, cả JSON lẫn SSE, và các ranh giới cho phép chuyển tiếp tham chiếu.

Chromium đi qua giao diện Chat thật ở 390 và 320 px. Mọi yêu cầu mạng được chặn trong trình duyệt: nhà cung cấp và danh mục nhạc đều dùng dữ liệu giả lập. Mỗi định dạng thử một lệnh lưu và hoàn tác, đọc ghi chú, lệnh thiếu bằng chứng, mất kết nối sau khi lưu nhưng trước lời đáp cuối, đọc độc lập bài hiện tại, hàng chờ, thói quen và nhạc đã thích, yêu cầu chỉ tra cứu, cùng lệnh bị lặp, câu trả lời trống, sửa tham số, thay mã bài, đổi truy vấn sau khi nguồn bận, hai lời gọi xen kẽ, gateway dùng lại mã ở lượt sau, mã trùng trong cùng đợt, thiếu bài, nguồn bận, luồng cắt trước lệnh đầu và luồng cắt sau lần tìm thành công. Kiểm tra cả dữ liệu gửi lại mô hình, dòng gọn, chi tiết và việc không tự sửa thư viện/hàng chờ. Chỉ dùng `--observe-baseline --modes remember,recall,source,badargs,handles` để ghi nhận lỗi cũ trên R28a, không dùng để nghiệm thu bản mới. Đây không phải phép thử trực tiếp với API thương mại hoặc iPhone.
