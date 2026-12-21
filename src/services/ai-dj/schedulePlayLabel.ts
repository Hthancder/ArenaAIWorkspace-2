import type {SchedulePlaybackStatus} from './musicSchedule';

// Human-readable receipts, never assistant prose. 'started' is first sound,
// not a promise that the listener stayed through the end of the recording.
const labels:Record<SchedulePlaybackStatus,readonly [string,string,string,string]>={
  pending:['Đang mở bản thu…','Opening recording…',
    'Đang chờ trình phát xác nhận.','Waiting for the player.'],
  started:['Đã bắt đầu phát','Playback started','',''],
  startedInterrupted:['Đã phát rồi bị ngắt','Started, then interrupted',
    'Kiểm tra trình phát để nghe tiếp. Hẹn giờ không tự phát lại.','Check the player to continue. The timer won’t replay this track.'],
  otherAudio:['Đang có âm thanh khác','Other audio active',
    'Miu không ngắt âm thanh đang phát. Thử lại khi nghe xong.','Other audio was left alone. Try again after it finishes.'],
  noOutput:['Chưa có âm thanh đầu ra','No audio output',
    'Kiểm tra âm lượng và tai nghe hoặc loa rồi thử lại.','Check the volume and your headphones or speaker, then try again.'],
  signalUnavailable:['Chưa kiểm tra được âm thanh','Audio check unavailable',
    'Cập nhật HolySic để phát theo lịch hoặc mở bài trong trình phát.','Update HolySic for timed playback, or open the track in the player.'],
  interrupted:['Bị ngắt trước khi phát','Interrupted before playback',
    'Kiểm tra đầu ra âm thanh rồi thử lại.','Check the audio output, then try again.'],
  busy:['Trình phát đang bận','Player busy',
    'Không ngắt phiên nghe hiện tại. Khi rảnh, bạn có thể chọn phát lại.','Kept the current session playing. Try again when the player is free.'],
  changed:['Bản thu đã thay đổi','Recording changed',
    'Bản hiện có không còn khớp lựa chọn ban đầu. Chọn lại bản thu để hẹn giờ.','The available edition no longer matches. Choose a recording again.'],
  missing:['Không còn bản đã chọn','Recording missing',
    'Tệp hoặc bản đã chọn không còn ở nguồn cũ. Khôi phục nguồn hoặc chọn lại bản.','The selected recording is missing from its source. Restore it or choose a recording again.'],
  blocked:['Bản thu bị chặn','Recording blocked',
    'Kiểm tra bài hát hoặc nghệ sĩ đã chặn, hoặc chọn bản khác.','Check blocked songs and artists, or choose another recording.'],
  failed:['Chưa mở được bản thu','Could not open recording',
    'Kiểm tra nguồn nhạc rồi thử lại. Không dùng bài khác thay thế.','Check the music source and retry. No other recording was substituted.'],
  uncertain:['Chưa xác nhận phát','Playback unconfirmed',
    'Kiểm tra trình phát. Miu không tự phát lại để tránh chạy hai lần.','Check the player. Miu will not retry automatically and risk playing twice.'],
  offline:['Mất kết nối','Connection lost',
    'Có mạng trở lại thì bạn có thể chọn phát.','Choose to play again when online.'],
  unavailable:['Nguồn chưa phát được','Source unavailable',
    'Không mở được bản đã chọn. Thử lại khi nguồn nhạc hoạt động; không tự đổi bản thu.','Could not open the chosen recording. Retry when the source is back; no recording was substituted.'],
  foreground:['Đã tạm ngừng','Interrupted',
    'Mở HolySic và kiểm tra lại lịch trước khi phát.','Keep HolySic open and review the schedule before playing.'],
};
export const schedulePlayLabel=(status:SchedulePlaybackStatus,vi:boolean)=>labels[status][vi?0:1];
export const schedulePlayHint=(status:SchedulePlaybackStatus,vi:boolean)=>status==='busy'&&typeof document!=='undefined'
  ? vi?'Kiểm tra phiên nghe, kể cả ở thẻ HolySic khác, rồi thử lại.':'Check your listening session, including other HolySic tabs, and try again.'
  : labels[status][vi?2:3];
