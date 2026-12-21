// Ephemeral status only: no endpoint URL, content, track IDs, provider bytes or persistent audit log.
import type {AiDjPrivateScope} from './agent';
import type {AiDataCategory} from '../ai/contracts/types';

export type MixFields={ taste:boolean; clock:boolean; notes:number };
/** One field-to-scope map for the preview, the final consent check and the actual provider request. */
export function mixTransferCategories(fields:MixFields):AiDataCategory[]{
  return ['prompt',...(fields.clock?['local_preference' as const]:[]),...(fields.taste?['listening_history' as const]:[]),...(fields.notes?['memory' as const]:[])];
}

export function describeMixDisclosure(vi:boolean, fields:MixFields):string {
  const categories=mixTransferCategories(fields);
  const items=[vi?'yêu cầu và các tuỳ chọn mix':'your request and mix settings'];
  if(categories.includes('listening_history'))items.push(vi?'tóm tắt gu nghe':'a taste summary');
  if(categories.includes('local_preference'))items.push(vi?'giờ địa phương':'local time');
  if(categories.includes('memory'))items.push(vi?`${fields.notes} ghi chú đã chọn`:`${fields.notes} saved note${fields.notes===1?'':'s'}`);
  return vi?`Dự kiến gửi tới AI: ${items.join(', ')}. Nếu tra catalogue, chỉ cụm từ tìm nhạc được gửi đến đó; kết quả được xếp hạng trên máy.`:
    `If you continue, your AI endpoint gets: ${items.join(', ')}. On a music catalogue search, only search terms are shared there; results are ranked on device.`;
}
export type ChatDisclosure={messageOnly?:true;phase:'prepared'|'answered'|'unconfirmed'|'local'; history:number; notes:number;
  clock?:boolean; format?:'quick'|'guide'; role?:boolean; profile?:boolean; playerStyle?:boolean; requested?:number; web?:boolean; picked?:'track'|'playlist'; scopes?:readonly AiDjPrivateScope[]; searched?:boolean};
export function describeChatDisclosure(vi:boolean,d:ChatDisclosure):string {
  if(d.phase==='local')return vi?'Đã kiểm tra trên thiết bị. Không gửi tin nhắn, danh sách hay ghi chú tới AI hoặc catalogue.':'Checked on this device. No message, track list or notes were sent to the AI endpoint or a catalogue.';
  const phase=vi?{prepared:'Đã chuẩn bị trên máy',answered:'Đã nhận phản hồi',unconfirmed:'Không xác nhận được dữ liệu đã tới nơi'}[d.phase]:
    {prepared:'Prepared on device',answered:'Response received',unconfirmed:'Delivery unconfirmed'}[d.phase];
  if(d.messageOnly)return phase+(vi?'. Chỉ dùng tin này; không kèm lịch sử, ghi chú hay thư viện.':'. This message only; no chat history, notes or library.')+(d.searched?(vi?' Đã tra nhạc công khai.':' Public music search used.'):'');
  if(d.picked)return phase+(vi?`. Phạm vi: câu hỏi và ${d.picked==='playlist'?'tên playlist':'tên bài, nghệ sĩ'}. Không kèm hội thoại, ghi chú hay tra catalogue.`:
    `. Scope: your question and the ${d.picked==='playlist'?'playlist name':'track title and artist'}. No history, saved notes or catalogue lookup.`);
  const context=[vi?'tin nhắn của bạn':'your message'];
  // Budgets can shrink later tool rounds. These are limits of the local plan, never exact
  // delivery counts or a claim that every category reached a provider.
  if(d.format)context.push(d.format==='quick'?(vi?'định dạng gọn theo lựa chọn gần đây':'short format from recent choices'):
    (vi?'định dạng giải thích theo lựa chọn gần đây':'detailed format from recent choices'));
  if(d.role)context.push(vi?'vai trò đang dùng':'active role');
  if(d.profile)context.push(d.playerStyle?(vi?'tên gọi và kiểu trình phát':'preferred name and player style'):(vi?'tên gọi':'preferred name'));
  if(d.clock)context.push(vi?'ngày giờ và múi giờ của máy':'device date, time and time zone');
  if(d.history)context.push(vi?`tối đa ${d.history} tin trước`:`up to ${d.history} earlier message${d.history===1?'':'s'}`);
  if(d.requested)context.push(vi?String(d.requested)+' điều bạn nhờ nhớ':String(d.requested)+' requested preferences');
  if(d.notes)context.push(vi?`${d.notes} ghi chú đã chọn`:`${d.notes} selected note${d.notes===1?'':'s'}`);
  const extras=(d.scopes??[]).filter(s=>s!=='memory'||(!d.notes&&!d.requested)).map(s=>({
    music_details:vi?'thói quen nghe và chi tiết bản thu':'listening patterns and recording details',
    memory:vi?'ghi chú':'notes',library:vi?'nhạc đã lưu':'saved music',listening_history:vi?'lịch sử nghe':'listening history',playback_context:vi?'trình phát':'player context'
  }[s]));
  return phase+(vi?'. Ngữ cảnh đã chọn: ':'. Selected context: ')+context.join(', ')+'.'+
    (extras.length?(vi?' Phạm vi khác của lượt này: ':' Other scopes used this turn: ')+extras.join(', ')+'.':'')+
    (d.web?(vi?' Câu trả lời từ lượt tra web không được tự động đưa vào tin sau.':'This web answer is not automatically sent with later messages.'):'')+
    (d.searched?(vi?' Đã tra catalogue nhạc.':' Searched music catalogues.'):'');
}
