// Proof of an explicit gesture, not a command. No track IDs, title, path,
// queue snapshot, playlist name or executable Undo crosses a cold restart.
export type LocalAction={
  kind:'order'|'append';
  count:number;
  state:'pending'|'reversing'|'applied'|'undone';
};
export function readLocalAction(v:unknown):LocalAction|undefined{
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==3)return;
  const {kind,count,state}=v as Partial<LocalAction>;
  if((kind!=='order'&&kind!=='append')||typeof count!=='number'||!Number.isSafeInteger(count)||count<1||count>(kind==='order'?8:40)||
    (state!=='applied'&&state!=='undone'&&state!=='pending'&&state!=='reversing'))return;
  return {kind,count,state};
}
export function localActionLabel({kind,count,state}:LocalAction,vi:boolean){
  if(state==='pending'||state==='reversing'){
    if(kind==='order')return vi?'Chưa xác nhận thay đổi. Kiểm tra hàng chờ.':'Change unconfirmed. Check the queue.';
    return vi?'Chưa xác nhận thay đổi. Kiểm tra playlist trong Thư viện.':'Change unconfirmed. Check the playlist in Library.';
  }
  if(state==='undone')return kind==='order'
    ?(vi?'Đã hoàn tác xếp lại hàng chờ.':'Queue reorder undone.')
    :(vi?'Đã hoàn tác thêm bài vào playlist.':'Playlist addition undone.');
  const rows=count+(count===1?' track':' tracks');
  return kind==='order'?
    (vi?'Đã xếp lại '+count+' bài trong hàng chờ.':'Reordered '+rows+' in the queue.'):
    (vi?'Đã thêm '+count+' bài vào playlist.':'Added '+rows+' to the playlist.');
}
