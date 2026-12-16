# Lịch DJ · hẹn một kết quả cụ thể

Có hai cách bắt đầu:

- **Chat với DJ**. Ví dụ: “Mỗi ngày lúc 07:30, tổng kết 7 ngày nghe Nắng. Chọn 3 bản tôi nghe lâu nhất.” Với nhà cung cấp hỗ trợ gọi công cụ, DJ có thể đề nghị các tham số bằng `dj-propose-schedule`. Như Chat thông thường, câu hỏi được gửi cho nhà cung cấp đã chọn. Không gửi lịch đang có để tạo đề xuất. Đề xuất chưa phải lịch, không tự ghi; người nghe xem, sửa rồi bấm **Lưu lịch**. Dừng, tắt AI hoặc bỏ đề xuất không tạo lịch. Nếu mô hình không hiểu, dùng biểu mẫu.
- **Trên máy**. Chat → ⋯ → Lịch DJ hoặc Cài đặt → AI & Quyền riêng tư → Lịch DJ. “Lên lịch…”, “Đặt lịch…” và “Schedule…” ở đầu câu là lối tắt riêng đến biểu mẫu, không gọi mô hình. Ví dụ: “Lên lịch so sánh ‘Sương Live’ và ‘Sương Studio’ ngày mai 19:00” (dùng dấu ngoặc kép “…” để điền hai cụm). Các lối tắt chỉ gợi ý ban đầu; chỉnh đủ thông số trên biểu mẫu. Mỗi yêu cầu giữ tối đa 500 ký tự. Đổi tác vụ hay nguồn sẽ đóng kết quả cũ, không xoá playlist đã lưu.

## Đến giờ, ứng dụng làm gì?

Bộ lập lịch **không** thực thi câu chữ như mã hay gửi tự động cho mô hình. Ngoài nháp nhanh 5 bài / 15 phút / 30 phút, có bốn dạng sau. Dùng mục **Chọn tác vụ** để chuyển dạng, không phải tạo lịch khác.

| Tác vụ | Dữ liệu, điều kiện đã duyệt | Kết quả |
|---|---|---|
| Bản nháp riêng | 1–50 bài trong Đã thích hoặc một playlist. Khớp đủ các từ ở tên bài, tác giả biểu diễn, album, thể loại, năm; bỏ một cụm nếu muốn. Không phân biệt hoa, thường, dấu trong từ khoá. | Xếp xen kẽ nghệ sĩ. Không bù bằng bài sai tiêu chí. Chỉ lưu playlist khi bạn quyết định. |
| Tổng kết nghe | 1–90 ngày lịch gồm hôm nay theo máy; 1–8 bản thu. Có thể lọc đúng tên nghệ sĩ, phân biệt dấu. Xếp theo lượt, thời gian nghe hoặc gần đây. Cần cho phép riêng trên lịch; mở rộng hoặc đổi bộ lọc phải chọn lại. | Số lượt, bản thu, độ phủ và xếp hạng. Bỏ nghe thử, lượt quá ngắn, bản bị chặn. Chỉ tính lượt trong dữ liệu còn lưu (tối đa 2.000 sự kiện) đã bắt đầu khi kiểm tra; khi mở, thời lượng và thứ hạng của các lượt đó có thể được cập nhật. Không có dữ liệu không đồng nghĩa chưa từng nghe. |
| So sánh bản thu | Hai cụm từ trong cùng nguồn Đã thích hoặc playlist đã chọn. Mỗi bên phải khớp đúng một mục khác nhau. | Tên, nghệ sĩ, album, độ dài đáng tin và chênh lệch nếu có; chỉ kết luận phiên bản khi dữ liệu đủ. Nếu trùng tên, hiện số mục khớp chứ không tự chọn. Không tra mạng. |
| Lời nhắn riêng | Tự viết bất kỳ lời nhắn hoặc câu hỏi nào, không đọc nguồn nhạc. | Đến giờ, mở lại nội dung. Có thể sao chép hoặc chuyển sang ô Chat **trống**, chỉnh rồi tự gửi. Không tự gửi prompt, đăng bài, trả tiền, tìm web hay gọi dịch vụ. |

**Sửa và kiểm soát.** Tần suất một lần, mỗi ngày, theo thứ hoặc cách 15–1.440 phút. Dùng [lịch nghe](LISTENING-SCHEDULES.md) để xem giờ, múi giờ, DST, thông báo nháp và điều kiện chạy. Tối đa 7 lịch, 14 lần/lịch trong 30 ngày. **Sửa cùng DJ** thay giờ, khoảng cách hoặc độ dài nháp nhanh theo [phạm vi cụ thể](DJ-EDIT-SCHEDULE.md). Thay yêu cầu, kiểu kết quả, nguồn và bộ lọc trong biểu mẫu. Giữ mã, số lần đã chạy, lịch sử, ngày hết hạn và tạm dừng. Không tự khởi động lịch đã kết thúc.

**Dữ liệu.** Chỉ đọc nguồn địa phương mà tác vụ cần. Không đọc Nhật ký âm nhạc riêng tư (E.4). Không đưa tiêu đề hay sự kiện nghe thô vào sổ kết quả. Nội dung do bạn nhập và bộ lọc được lưu cùng lịch trên máy cho đến khi sửa hoặc xoá lịch. Khi xem, ứng dụng kiểm lại lịch, nguồn, phiên bản, kết nối và phạm vi. Nếu đã xoá lịch sử hoặc bản thu không còn khớp, kết quả cũ không được dùng. Thay đổi thư viện hay bộ lọc có thể làm kết quả trước đó không còn hợp lệ. Thời điểm do lịch quyết định; phạm vi ngày tổng kết theo lịch sử nghe của máy. Chu kỳ sau có thể thay thế kết quả mới nhất. Kết quả mở tối đa 24 giờ; sổ giữ trạng thái 14 lần gần nhất tối đa 30 ngày.

**Khi ngắt quãng.** Cần HolySic ở tiền cảnh, đang có mạng và DJ bật. Không cần ở trong Chat. Khoá chung tuần tự hoá các tab, kiểm lại trạng thái trước khi ghi; tác vụ lỗi đọc không được báo thành công. Không chạy dồn khi mở lại, có mạng lại hay hết tạm dừng. Chỉ bạn có thể chọn chạy bù một lần lỡ còn đủ điều kiện trong 24 giờ. Thời gian dung sai 10 phút chỉ dành cho bộ đếm bị chậm lúc ứng dụng hoạt động liên tục. Không cam kết nền hệ điều hành. Nhắc iOS vẫn chỉ cho nháp nhạc khi được bật.

## Chat khi không hẹn lịch

- Hỏi “Tuần này so với tuần trước, tôi nghe Nova bao lâu?” để DJ đối chiếu tuần dân sự thứ Hai–Chủ nhật (tuần này tính đến hôm nay). Khác với hai cửa sổ 7 ngày cuốn. Truy vấn có thể đối chiếu ngày, bài, album, nghệ sĩ, tổng thời lượng và ngày hoạt động trong 90 ngày gần đây, theo quyền Chat đã bật. Hỏi riêng “thứ Ba tuần trước” vẫn là một ngày.
- Tìm trong Đã thích hoặc playlist đã nêu: lọc nghệ sĩ, album, khoảng thời lượng theo giây, xếp ngắn/dài trước khi giới hạn hiển thị. Không dùng thời lượng ước tính để khẳng định khớp. Thẻ tiến độ cho biết số lượt, thời lượng và khoảng ngày; không thay đổi thứ tự playlist gốc.

**Kiểm chứng có thể chạy lại:** `dj-schedule27.test.ts`, `dj-open-music27.test.ts`, `dj_schedule27_smoke.py`, `schedule_job_ui_smoke.py`, `dj_music23_smoke.py`, `music_schedule_online_smoke.py`, `music_schedule_edit_smoke.py`. Các kịch bản dùng dữ liệu dựng, giờ thử và provider mô phỏng. Không thay cho thử người dùng thật trên iPhone hay tài khoản mô hình thương mại.
