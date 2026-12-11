// Range numbers are 1-based timed lyric rows, not timestamps: a repeated row counts once.
// Only leading LRC stamps and enhanced-LRC word stamps are touched. Never reserialize the song.
const tag = /^(\s*)((?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\])+)/;
const square = /\[(\d{1,3}):(\d{1,2})(?:([.:])(\d{1,3}))?\]/g;
const angle = /<(\d{1,3}):(\d{1,2})(?:([.:])(\d{1,3}))?>/g;
export type RangeProblem='range'|'offset'|'underflow'|'overflow'|'tooLong';
export type RangePreview={source:string;next:string;count:number;first:string;last:string};
type Result={ok:true,value:RangePreview}|{ok:false,reason:RangeProblem};
export function previewLyricRange(source:string,from:string,to:string,shift:string):Result {
  const start=Number(from),end=Number(to),delta=Number(shift.replace(',','.'));
  if(!/^\d{1,6}$/.test(from)||!/^\d{1,6}$/.test(to)||start<1||end<start)return {ok:false,reason:'range'};
  if(!/^[+-]?(?:\d{1,3}(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(shift)||!delta||Math.abs(delta)>600)return {ok:false,reason:'offset'};
  if(source.length>500000)return {ok:false,reason:'tooLong'};
  const units=Math.round(delta*1000);let seen=0,first='',last='',failure:RangeProblem|undefined;
  const lines=source.split(/(\r\n|\n|\r)/);
  for(let i=0;i<lines.length;i+=2){
    const m=tag.exec(lines[i]);if(!m)continue;
    if(++seen<start)continue;if(seen>end)break;
    let oldFirst='',newFirst='';
    const transform=(all:string,mm:string,ss:string,sep:string|undefined,frac:string|undefined)=>{
      const ms=(Number(mm)*60+Number(ss))*1000+Number((frac??'').padEnd(3,'0'))+units;
      if(ms<0||ms>=60000000){failure=ms<0?'underflow':'overflow';return all;}
      const digits=Math.max(frac?.length??0,ms%10?3:ms%100?2:ms%1000?1:0);
      const replacement=all[0]+String(Math.floor(ms/60000)).padStart(mm.length,'0')+':'+String(Math.floor(ms/1000)%60).padStart(ss.length,'0')+
        (digits?(sep??'.')+String(ms%1000).padStart(3,'0').slice(0,digits):'')+all.slice(-1);
      if(!oldFirst){oldFirst=all;newFirst=replacement;}return replacement;
    };
    const stamps=m[2].replace(square,transform),body=lines[i].slice(m[0].length);
    const nextBody=body.replace(angle,transform);if(failure)return {ok:false,reason:failure};
    lines[i]=m[1]+stamps+nextBody;
    const label=seen+'. '+oldFirst+' → '+newFirst+' '+body.replace(angle,'').trim().slice(0,48);
    if(!first)first=label;last=label;
  }
  if(seen<end)return {ok:false,reason:'range'};
  return {ok:true,value:{source,next:lines.join(''),count:end-start+1,first,last}};
}
