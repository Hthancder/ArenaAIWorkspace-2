/** A missing response length is not 0%, and a complete byte stream is not
 * a published file. Preserve those two distinctions throughout the UI. */
export function transferLabel(value:{phase:string;received:number;total:number},vi:boolean){
  const {phase,received,total}=value;
  if(phase==='queued')return vi?'Chờ lượt':'Queued';
  if(phase==='finding')return vi?'Đang tìm nguồn…':'Finding source…';
  if(phase==='saving')return vi?'Đang lưu…':'Saving…';
  const size=(n:number)=>n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
  if(total>0)return Math.min(100,Math.floor(received*100/total))+'% · '+size(received)+' / '+size(total);
  return received>0?size(received)+(vi?' đã tải':' downloaded'):(vi?'Đang tải…':'Downloading…');
}

/** Rough H.264 range only. Never substitute an estimate for measured bytes. */
export function videoEstimate(q:number,count=1) {
  const [low,high]=q>=1080?[60,120]:q>=720?[25,60]:q>=480?[12,30]:[8,18];
  return (low*count)+'–'+(high*count)+' MB';
}
