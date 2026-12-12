// An app-owned primary key. Never infer a playlist link from a model reply or a name.
export interface ChatPlaylistReceipt {
  readonly id:string; readonly createdAt:number; readonly count:number; readonly status:'pending'|'saved'; readonly publicCopyV1?:string;
}
export function newChatPlaylistReceipt(count:number,now=Date.now()):ChatPlaylistReceipt{
  const nonce=globalThis.crypto?.randomUUID?.()??(Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2));
  return {id:'pl-dj-chat-'+now+'-'+nonce,createdAt:now,count,status:'pending'};
}
export function readChatPlaylistReceipt(value:unknown):ChatPlaylistReceipt|undefined{
  if(!value||typeof value!=='object'||Array.isArray(value))return;
  const {id,createdAt,count,status,publicCopyV1}=value as Partial<ChatPlaylistReceipt>;
  if(typeof id!=='string'||!/^pl-dj-chat-\d{1,16}-[a-z0-9-]{1,72}$/.test(id)||
      typeof createdAt!=='number'||!Number.isSafeInteger(createdAt)||createdAt<1||!id.startsWith('pl-dj-chat-'+createdAt+'-')||
      typeof count!=='number'||!Number.isSafeInteger(count)||count<1||count>100||(status!=='pending'&&status!=='saved'))return;
  if(publicCopyV1!==undefined&&(status!=='saved'||typeof publicCopyV1!=='string'||!/^v1:[0-9a-f]{64}$/.test(publicCopyV1)))return;
  return {id,createdAt,count,status,...(publicCopyV1?{publicCopyV1}:{})};
}
export function exactReceiptRow<T extends {id:string;createdAt:number}>(r:ChatPlaylistReceipt,rows:readonly T[]):T|undefined{
  const found=rows.filter(p=>p.id===r.id);
  return found.length===1 && found[0].createdAt===r.createdAt ? found[0] : undefined;
}
