// A sound check, not a personality test. This closed vocabulary is the entire
// setup-to-draft projection. Never spread a preference object into a request.
import {validDjRoleId, type DjRoleId} from '../ai-dj/conversationMode';
import {validRoleStyle} from '../ai-dj/roles';

export type Rhythm = 'short'|'story';
export type Focus = 'song'|'album'|'lyrics'|'discover';
export type Take = {rhythm:Rhythm; focus:Focus; vi:boolean};
export type IntroVoice = Rhythm|'custom';
export type IntroDraft = Take & {stage:'sample'|'local'|'consent'|'pending'|'ready'; style?:string};
export type IntroReceipt = {stage:'accepted';focus:Focus;role:DjRoleId;previous?:DjRoleId;voice:IntroVoice;roleVersion:DjRoleId};
export type IntroBody = IntroDraft|IntroReceipt|{stage:'dismissed'};
export type IntroRecord = {version:1;revision:DjRoleId;scope:string;body:IntroBody};
const only=(record:object,...keys:string[])=>Object.keys(record).every(key=>keys.includes(key));
const focusOk=(focus:unknown)=>typeof focus==='string'&&['song','album','lyrics','discover'].includes(focus);
export function validIntroRecord(v:unknown): v is IntroRecord {
  if(!v||typeof v!=='object'||Array.isArray(v))return false;
  const {version,revision,scope,body}=v as IntroRecord;
  if(!only(v,'version','revision','scope','body')||version!==1||!validDjRoleId(revision)||typeof scope!=='string'||!/^[a-f0-9]{64}$/.test(scope)||
    !body||typeof body!=='object'||Array.isArray(body))return false;
  if(body.stage==='dismissed')return only(body,'stage');
  if(body.stage==='accepted')return only(body,'stage','role','previous','voice','focus','roleVersion')&&
    focusOk(body.focus)&&validDjRoleId(body.role)&&validDjRoleId(body.roleVersion)&&
    (body.previous===undefined||validDjRoleId(body.previous)&&body.previous!==body.role)&&typeof body.voice==='string'&&['short','story','custom'].includes(body.voice);
  return only(body,'stage','vi','rhythm','focus','style')&&typeof body.stage==='string'&&
    ['sample','local','consent','pending','ready'].includes(body.stage)&&typeof body.vi==='boolean'&&
    typeof body.rhythm==='string'&&['short','story'].includes(body.rhythm)&&focusOk(body.focus)&&
    (body.stage==='ready'?validRoleStyle(body.style):body.style===undefined);
}

export function firstTake(vi:boolean,prefs:{playerStyle?:string;startTab?:string}):Take {
  // A changed player or launch destination may provide a *reversible example*.
  // Never treat time spent on setup, colours, default settings, or a short
  // history as evidence of temperament, age, fluency, mood or musical taste.
  const focus = prefs.playerStyle==='TYPOGRAPHY'?'lyrics':prefs.startTab==='search'?'discover':'song';
  return {rhythm:'short',focus,vi};
}
export function introSample({vi,focus,rhythm}:Take) {
  const t=(a:string,b:string)=>vi?a:b;
  const examples:Record<Focus,[string,string]>={
    song:[t('Mình mở đầu bằng một bài thật êm nhé?','Shall we start with one gentle song?'),
      t('Mình chọn một bài có phần dạo thật êm để bạn nghe thử. Nếu thấy hợp, mình sẽ tìm tiếp vài bài cùng màu.','I’d start with one song that opens softly. If that feels right, I can find a few more in the same vein.')],
    album:[t('Thử nghe trọn một album, từ bài đầu nhé?','How about one album, from track one?'),
      t('Tối nay mình chọn một album để bạn nghe liền mạch nhé? Mình thích cách phần kết của một bài có thể mở đường cho bài tiếp theo.','Let’s find an album to hear in sequence. I love how the end of one song can set up the next.')],
    lyrics:[t('Chọn một bài có lời thật đẹp nhé?','Shall we pick a song for its words?'),
      t('Mình muốn chọn một bài kể chuyện bằng lời. Nghe đến điệp khúc, mình cùng để ý xem câu hát ấy có đổi nghĩa không nhé?','I’d pick a song that tells a story. When the chorus comes back, let’s listen for a line that takes on a new meaning.')],
    discover:[t('Thử một giọng ca mới tối nay nhé?','How about a new voice tonight?'),
      t('Thử tìm một giọng ca mới trên nền nhạc quen nhé? Vẫn có chút thân thuộc, nhưng biết đâu bạn sẽ muốn nghe hết cả album.','Let’s try a new voice over a sound you know. A little familiar, with a chance you’ll want to hear the whole album.')],
  };
  return examples[focus][rhythm==='short'?0:1];
}
export function introBrief({vi,focus,rhythm}:Take) {
  const t=(a:string,b:string)=>vi?a:b;
  const details:Record<Focus,string>={
    song:t('Gợi ý một bài trước.','Offer one track first.'),
    album:t('Khi phù hợp, gợi ý nghe trọn album theo thứ tự.','Where appropriate, suggest listening to an album in order.'),
    lyrics:t('Khi có lời bài hát, gợi ý một chi tiết đáng nghe trong câu chữ.','When lyrics are available, point out a detail worth listening for in the words.'),
    discover:t('Ưu tiên giới thiệu một nghệ sĩ mới khi được hỏi nên nghe gì.','Lead with an artist to discover when asked what to play.'),
  };
  return [t('Trò chuyện ấm áp, tự nhiên.','Be warm and conversational.'),
    rhythm==='short'?t('Trả lời gọn, chỉ giải thích thêm khi được hỏi.','Be brief. Explain further only when asked.'):
      t('Trả lời trước, rồi kể thêm một chi tiết có căn cứ, vừa đủ để gợi tò mò.','Answer first, then add one grounded detail to spark curiosity.'),
    details[focus], t('Luôn theo yêu cầu mới nhất của người nghe.','Follow the listener’s latest request.')].join(' ');
}
