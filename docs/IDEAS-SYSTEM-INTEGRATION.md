# HolySic: ý tưởng tích hợp hệ thống (chờ quyết định)

Ghi lại các tính năng "kiểu SpringBoard" đã bàn, để quyết định sau.
**Nguyên tắc:** chỉ cài bằng **một file IPA qua TrollStore**. Không file `.deb`, không bắt người dùng jailbreak để nghe nhạc.

## Đã làm (đợt 1)

| Tính năng | Ở đâu | Ghi chú |
|---|---|---|
| **Lời trên màn hình khoá** | Cài đặt › Lời bài hát › Lời trên màn hình khoá (Tắt · Dòng phụ · Dòng chính) | Câu đang hát hiện trên khung Now Playing (màn hình khoá, Trung tâm điều khiển, màn hình ô tô, tai nghe có màn hình). Cần lời có thời gian. Ghi qua `updateLockScreenMetadata` của expo-audio (`audioEngine.setLockScreenText`). Trong Cài đặt có dòng trạng thái để biết đang hiện gì. |
| **Ảnh bìa Now Playing tải 1 lần/bài** | bản vá expo-audio | Trước đây expo-audio tải lại và giải mã ảnh bìa 4 lần/giây khi đang phát. |
| **StandBy trong app** | Cài đặt › Trình phát › StandBy | Đang mở app, cắm sạc, máy nằm ngang yên khoảng 3 giây thì mở kiểu Đầu giường, xoay ngang. 22h–6h dịu hơn, ngả màu ấm. Dựng máy, rút sạc, đóng trình phát hoặc đổi kiểu là thoát, kiểu cũ trở lại. `src/components/system/StandbyMode.tsx`. |

## Chờ quyết định: làm được chỉ bằng IPA (TrollStore)

### 1. Lớp nổi trên mọi app: "Dynamic Island" quanh tai thỏ / dải lời karaoke ⭐
- **Cách làm:** giống TrollSpeed (TrollStore, không jailbreak). Một tiến trình phụ của HolySic dựng cửa sổ nằm trên mọi thứ.
  - Dùng quyền `com.apple.springboard.accessibility-window-hosting` qua `SBSAccessibilityWindowHostingController`.
  - Tiến trình phụ được chạy bằng `posix_spawn` từ chính app.
- **Kiểu viên thuốc đen ôm tai thỏ:**
  - Bên trái là ảnh bìa xoay, bên phải là sóng nhạc theo beat thật.
  - Khi đổi bài, viên thuốc nảy lên, hiện tên bài khoảng 2 giây.
- **Kiểu dải lời karaoke:** kéo đặt ở đâu cũng được, chữ tô màu theo nhịp.
- **Dữ liệu:** app gửi khoảng 16 dải sóng, chừng 30 lần/giây, qua CFMessagePort hoặc shared memory. Sự kiện (đổi bài, thả tim) gửi qua Darwin notify.
- **Giới hạn và rủi ro:**
  - Sau khi khởi động lại máy hoặc respring phải mở HolySic một lần.
  - Chạm hay vuốt trên lớp nổi được đến đâu thì phải thử trên máy. Chắc nhất là kiểu chỉ hiển thị, chạm xuyên qua.
  - Kích thước tai thỏ khác nhau giữa các đời máy.
- **Độ khó:** trung bình–cao. Cần người dùng cài thử nhiều vòng.

### 2. Hình nền theo bài hát
- Đổi bài thì hình nền màn hình khoá và/hoặc màn hình chính chuyển sang ảnh bìa làm mờ. Tắt tính năng thì trả lại hình nền gốc.
- **Cách làm:** hàm riêng `SBSUIWallpaperSetImages…` (SpringBoardUIServices), quyền `com.apple.springboard.wallpaper-access`.
- **Rủi ro:** API riêng, phải thử trên đúng bản iOS 15. Không đổi quá dày, ví dụ tối thiểu 20 giây/lần.

### 3. Quyền vượt sandbox (`com.apple.private.security.no-sandbox` và các quyền liên quan)
- **Quét nhạc ở mọi thư mục:** Filza, `/var/mobile/Documents`, thư mục Documents của app khác. Nhạc đồng bộ từ iTunes/Finder (không DRM) cũng phát được kèm thông tin từ MediaLibrary.
- **Đặt bài hát làm nhạc chuông:** cắt một đoạn, ghi file `.m4r` vào `/var/mobile/Media/iTunes_Control/Ringtones` và cập nhật `Ringtones.plist`.
- **Xuất file tải về ra thư mục chung:** `/var/mobile/Media/HolySic`.
- **Lưu ý:**
  - Thêm quyền vào `scripts/ios/trollstore-sign.sh`.
  - Chỉ cho ghi vào các thư mục đã giới hạn.
  - Phải cài lại IPA thì quyền mới có hiệu lực.

### 4. Banner đổi bài — ĐÃ LÀM
- Đang ở app khác mà sang bài mới thì hiện thông báo nhỏ có ảnh bìa (thông báo cục bộ, `UNNotificationAttachment`).
- Mặc định tắt. Cài đặt › Điều khiển & tiện ích › Banner đổi bài.
- Module `modules/holysic-notify` (Swift): một identifier duy nhất (bài mới thay banner cũ), ảnh bìa thu về JPEG 600 px, nút "Bài tiếp" / "Thích" chạy nền, chạm để mở trình phát, tự xoá khỏi Trung tâm thông báo sau 8 s (tuỳ chọn giữ lại), mặc định không hiện khi khoá máy.
- JS: `src/services/notify/trackBanner.ts`, `src/components/system/TrackBanner.tsx` (chờ 0,9 s để bỏ qua nhanh chỉ báo bài cuối; chỉ khi app ở nền). Web: Notification API khi tab ẩn.

### 5. Nút âm lượng chuyển bài (cân nhắc)
- Nhấn nhanh hai lần nút tăng/giảm để chuyển bài khi phát nền: theo dõi `outputVolume` rồi trả lại mức âm lượng cũ qua MPVolumeView.
- Hơi "hack" và có thể làm âm lượng nhảy một chút. Cần thử.

## Chỉ làm được khi đã jailbreak (để tham khảo, KHÔNG làm theo nguyên tắc hiện tại)
- **Màn hình chính:**
  - Icon HolySic thành đĩa than quay theo bài.
  - Icon "thở" theo bass.
  - Sóng nhạc nằm trong dock.
- **Màn hình khoá kiểu iOS 16/17:** ảnh bìa lớn, lời karaoke dưới đồng hồ.
- **Trung tâm điều khiển:** ô HolySic riêng (cần CCSupport).
- **Cử chỉ:** vuốt thanh Home để chuyển bài, chạm hai ngón lên thanh trạng thái để thả tim.
- **Thanh trạng thái:** lời chạy chữ.
- **Trình chuyển app:** thẻ HolySic hiện player trực tiếp.
- **EQ / Audio Lab cho toàn máy.**
- **Cách làm:** tweak Theos, gói rootless (`iphoneos-arm64`, `/var/jb`) và roothide (`iphoneos-arm64e`, đường dẫn qua `jbroot()`).

## Thứ tự đề xuất nếu làm tiếp
1. Lớp nổi / Dynamic Island (mục 1). Tính năng "wow" nhất.
2. Quyền vượt sandbox (mục 3): nhạc chuông, quét nhạc toàn máy.
3. Hình nền theo bài (mục 2), banner đổi bài (mục 4).
