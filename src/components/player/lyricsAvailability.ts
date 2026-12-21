type Flags={live:boolean;disabled:boolean;device:boolean;online:boolean};
// The absence of loaded lyrics cannot tell us whether a remote provider has no lyrics or failed.
export function lyricsAvailability(f:Flags,vi:boolean,short=false):string {
 if(f.live)return vi?'Không hiển thị lời cho radio trực tiếp.':'Lyrics aren’t shown for live radio.';
 if(f.disabled)return vi?'Lời bài hát đang tắt theo lựa chọn đã lưu.':'Lyrics are off according to your saved choice.';
 if(f.device)return short?(vi?'Trên máy chưa có lời để hiển thị.':'No lyrics available on this device.'):(vi?'Trên máy chưa có lời để hiển thị. Tên bài và nghệ sĩ không được tự gửi đi tìm lời.':'No lyrics are available on this device. The title and artist aren’t sent for an automatic lyrics search.');
 if(!f.online)return vi?'Đang ngoại tuyến. Chưa có lời để hiển thị trên máy.':'You’re offline. No lyrics are available on this device.';
 return vi?'Hiện chưa tải được lời cho bài này.':'No lyrics loaded for this song.';
}
