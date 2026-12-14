# DJ trong HolySic: làm việc với app, không chỉ trả lời chat

## Lời hứa với người nghe

Người nghe giao một mục tiêu. DJ đọc phần môi trường đã được phép, dùng công cụ thật, kiểm tra kết quả trước khi nói đã xong, cho thấy bước hiện tại và để người nghe quyết định có phát, thêm hàng chờ hay lưu playlist. Không thêm một màn hình điều khiển agent riêng. Chat là một phần của app nghe nhạc.

## Bốn trách nhiệm không được lẫn

| Lớp | Có thể làm gì | Không lấy gì làm bằng chứng |
|---|---|---|
| Mô hình | Hiểu lời người dùng, chọn công cụ và tham số, chọn bước tìm tiếp | Lời văn của chính mô hình không chứng minh đã lưu, đã tìm thấy hay đã phát |
| Bộ điều phối và công cụ nhạc | Lấy hàng chờ, catalogue, bản nháp và quyền hiện hành từ app; kiểm tham số, kết quả thật, mục tiêu số bài, tín hiệu hết tiến triển | ID cũ, tên gần giống, phần JSON còn stream dở không phải kết quả thật |
| Bộ nhớ cá nhân | Phân biệt ghi chú lâu dài người dùng đã cho phép với ngữ cảnh tạm; một ghi chú chỉ trên máy không trở thành nội dung được gửi cho nhà cung cấp | Câu tạm thời, suy đoán, dữ liệu người khác, chữ “mình thích” đứng riêng không phải bằng chứng |
| Chat | Phản ánh bước đã quan sát, mở để xem chi tiết, dừng chờ, xem lại bản nháp, quyết định lưu | Tóm tắt công khai của mô hình không phải biên nhận. Không tiết lộ suy luận nội bộ hay báo hoàn thành khi chỉ đã chuyển yêu cầu |

## Luồng kiểm chứng

1. Gõ “Soạn cho mình 5 bài jazz, mỗi bài một nghệ sĩ khác nhau”. Tìm kiếm trả về các bản ghi có mã nguồn thật. Việc duyệt 5 kết quả của một lượt khác với việc đã chọn 3 bài vào bản mix.
2. Sau khi công cụ **thực sự** xác nhận 3/5, app lưu điểm dừng cục bộ *trước* khi mô hình nhận kết quả công cụ ở lượt kế. Nếu mất mạng, đóng trang hoặc quay lại Chat, không tự gọi nhà cung cấp và không tự phát/lưu gì.
3. Nếu còn đúng hội thoại, mục tiêu, cấu hình nhà cung cấp, quyền và nguồn nhạc, bấm “Xem 3 bài đã giữ” để xem đúng ba bản đã xác minh. “Tìm tiếp 2 bài…” là một **yêu cầu mới** có thể tính phí, không phải nối lại luồng token của lần trước. Nó giữ nguyên ba bản đầu; không cấp lại handle cũ, gửi tên ba bản, ghi chú hay lịch sử thay cho ngữ cảnh lượt mới.
4. Nếu có năm bản thật, đưa bản mix cho người nghe duyệt. Nếu chỉ trùng bài/trùng nghệ sĩ, nói rõ không tiến thêm; không tự tìm mãi, không nhân đôi thẻ. Lưu là hành động riêng. Không biết lần ghi trước thành công chưa thì chỉ kiểm tra trạng thái.

## Các trường hợp phải dừng

- Tắt AI, đổi quyền hoặc nơi nhận, khóa nguồn, chặn một trong các bài, xoá/hoàn nguyên hoặc sửa bản nháp: không dùng điểm dừng cũ để gửi tiếp. Không đọc dữ liệu thiết bị rồi tự gán nhãn “catalogue công khai”.
- Điểm dừng thuộc một yêu cầu số lượng cụ thể, một hội thoại và đúng nội dung gốc. Không lấy tin nhắn gần giống để đoán. Dữ liệu hỏng, mã nguồn không chuẩn, bản phối riêng/đề xuất từ thư viện, ngữ cảnh có ghi chú/lịch sử, hoặc chưa có đề xuất được công cụ xác nhận: không hứa khôi phục.
- Phiên bản đầu khôi phục bản ghi công khai có mã iTunes xác minh được. Lưu thông tin bài và phiên bản đủ để so đối chiếu, không lưu thông tin xác thực, URL stream hay nội dung tool thô. Khôi phục không xác nhận rằng bài hiện còn nghe được. Bộ nhớ tác vụ khác bộ nhớ về người nghe; xoá hội thoại xoá điểm dừng nhưng không xoá playlist đã lưu.
- Dừng là dừng chờ tại máy. Một POST đã chuyển cho nhà cung cấp có thể vẫn được xử lý ở đó. Không tự gửi lại; không tự lặp thao tác lưu/hàng chờ vì lỗi mạng.
- Chỉ hiển thị “đang viết” khi văn bản an toàn thực sự đang được hiển thị. Trước đó: phân biệt chuẩn bị, chờ mô hình và công cụ thực sự đang chạy. Đang chờ vòng sau được phép nhắc kết quả đã kiểm chứng trước đó, không tự chế % hay thời gian còn lại.

## Giới hạn triển khai

Không có hệ điều hành agent, không hứa chạy khi app đã tắt, không tự mở endpoint mới, không thay đổi quyền cũ. Bình thường rời màn hình Chat vẫn giữ lượt ở tiến trình hiện tại. Sau khi tiến trình mất, chỉ dữ liệu đã ghi thành công mới có thể phục hồi. Hội thoại và dữ liệu thử nghiệm không dùng tài khoản nhạc hoặc khóa API thật.

## Các luồng nối với nhau trong app

- **Đủ bài trước khi mất mạng:** nếu đề xuất cuối đã đủ 5/5 bản công khai hợp lệ nhưng mô hình chưa kịp trả lời (hoặc rời trang trước khi lưu), mở lại chỉ đọc danh sách đã giữ. Không có nút “Tìm tiếp 0 bài”. Sau khi tự mở đủ danh sách, người nghe có thể **Lưu playlist** bằng đường ghi và biên nhận thật của Thư viện. Chỉ kiểm tra biên nhận khi chưa rõ kết quả, không lưu lần hai.
- **Tìm trong hàng chờ:** DJ có thể tra cụm tên bài/nghệ sĩ/album người nghe thật sự hỏi trên cả phần sắp phát, không bị giới hạn ở tám mục đầu. Phân biệt nhiều lần xuất hiện, bản Studio/Live, bài liền sau theo thứ tự hiển thị, bài bị chặn và thứ tự có thể đổi do trộn/lặp. Đây là phép đọc có phạm vi, không phải lệnh đổi hàng chờ; không trả đường dẫn nhạc. Lỗi dịch vụ != không tìm thấy.
- **Nhớ người nghe qua nhiều cuộc chat:** ghi chú có nguồn gốc và chủ đề do quyết định ngữ nghĩa của công cụ, không phụ thuộc câu bắt đầu bằng “mình thích”. Khi AI yêu cầu tra cứu trên máy, gửi về mô hình một kết quả trung tính; chỉ người nghe thấy ghi chú thực tế còn hiệu lực khi mở. Một yêu cầu kết hợp vẫn tiếp tục trả lời phần nhạc. Ghi chú tự động chỉ trên máy không được gửi, kể cả để xếp hạng. Nếu người nghe **đã** cấp quyền chia sẻ ghi chú được duyệt với nhà cung cấp, yêu cầu có ghi chú liên quan nhận ghi chú thích hợp, không gửi kèm mục khác không liên quan. Tắt chia sẻ hoặc xoá ghi chú có hiệu lực ở lượt sau.
- **Phiên bản và nghe lại:** bản khôi phục chỉ lưu mã bản ghi, không lưu URL âm thanh; chỉ khi người nghe thật sự yêu cầu phát, dùng đúng mã để kiểm tra preview Apple nếu họ cho phép. Không lấy bài đầu tiên trùng tên, không coi tệp tải theo tiêu đề là chứng cứ đúng phiên bản. Không hứa nghe ngoại tuyến hay toàn bộ bài cho những bản này.
