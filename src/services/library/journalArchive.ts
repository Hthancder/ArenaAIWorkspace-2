import {hasContent,MOODS,noteText,validMood,type JournalBody,type JournalPage,type Mood} from './journal';
import {civilDay,dateForDay,daySummary,type ListeningCalendar} from './listeningCalendar';
import {PHOTO_LIMIT,photoKey,type JournalPhoto} from './journalAssets';
import {cleanJpeg,jpegUri} from './journalJpeg';

export const ARCHIVE_BYTES=32*1024*1024;
const MAX_PAGES=3660;
const FORMAT='HolySic.Journal';
export const byteSize=(s:string)=>new TextEncoder().encode(s).byteLength;
type Entry=NonNullable<JournalPage['saved']>;
type PortableDay={day:string;text:string;mood:Mood|null;photos:string[]};
export type ArchivePayload={format:typeof FORMAT;schema:1;pages:PortableDay[]};
export type DayFields={listening:boolean;note:boolean;mood:boolean;pictures:boolean};
export type DayCard={photoLabel:string;date:string;stats:string[];text:string;mood:string;photos:string[]};
type Reader=(key:string)=>Promise<string>;
type Decoder=(input:string)=>Promise<JournalPhoto>;

const own=(x:unknown,keys:string[])=>x&&typeof x==='object'&&!Array.isArray(x)&&
  Object.keys(x).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
function valid(row:PortableDay,today:string) {
  return own(row,['day','text','mood','photos'])&&typeof row.day==='string'&&dateForDay(row.day)&&
    row.day<=today&&validMood(row.mood)&&typeof row.text==='string'&&row.text.length<=128*1024&&
    noteText(row.text).text===row.text&&Array.isArray(row.photos)&&row.photos.length<=PHOTO_LIMIT&&hasContent(row);
}

/** A separate, explicit archive, never part of the music library backup.
 * No raw records, draft fields, timestamps, local asset keys, paths or history. */
export async function buildArchive(pages:readonly JournalPage[],read:Reader,includePhotos:boolean){
  const payload:ArchivePayload={format:FORMAT,schema:1,pages:[]};
  const today=civilDay(new Date());
  let estimate=0,skipped=0;
  for(const {day,saved} of pages){
    if(!saved)continue;
    const row={day,text:saved.text,mood:saved.mood,photos:[] as string[]};
    if(includePhotos)for(const key of saved.photos){
      const {jpeg}=cleanJpeg(await read(key));
      estimate+=jpeg.length;
      if(estimate>ARCHIVE_BYTES)throw Error('archive_size');
      row.photos.push(jpeg);
    }
    if(!hasContent(row)){skipped++;continue;}
    if(!valid(row,today))throw Error('archive_entry');
    payload.pages.push(row);
    if(payload.pages.length>MAX_PAGES)throw Error('archive_size');
    estimate+=byteSize(row.text);
    if(estimate>ARCHIVE_BYTES)throw Error('archive_size');
  }
  const data=JSON.stringify(payload);
  if(byteSize(data)>ARCHIVE_BYTES)throw Error('archive_size');
  return {data,count:payload.pages.length,photos:payload.pages.reduce((n,x)=>n+x.photos.length,0),skipped};
}

export function parseArchive(source:string,today=civilDay(new Date())):ArchivePayload{
  if(source.length>ARCHIVE_BYTES||byteSize(source)>ARCHIVE_BYTES)throw Error('archive_size');
  const result:ArchivePayload=JSON.parse(source);
  if(!own(result,['format','schema','pages'])||result.format!==FORMAT||result.schema!==1||
    !Array.isArray(result.pages)||!result.pages.length||result.pages.length>MAX_PAGES)throw Error('archive_format');
  const unique=new Set<string>();
  for(const entry of result.pages){
    if(!valid(entry,today)||unique.has(entry.day))throw Error('archive_entry');
    unique.add(entry.day);
  }
  return result;
}

type Body=Required<JournalBody>;
export type Choice='keep'|'replace'|'merge';
export type ImportDay={
  before:JournalPage;
  incoming:Body;
  combined?:Body;
  duplicate:boolean;
  missing:number;
  choice:Choice;
  assets:Map<string,JournalPhoto>;
};

/** Rebuild local IDs using decoded bytes. Same day + same visible content is a
 * no-op, regardless of backup time. There is no "latest timestamp wins" path. */
export async function reviewDay(row:PortableDay,before:JournalPage,read:Reader,decode:Decoder):Promise<ImportDay>{
  if(before.day!==row.day)throw Error('archive_day');
  const prior=before.saved,old=new Map<string,string[]>(),assets=new Map<string,JournalPhoto>();
  const ids:string[]=[];
  let missing=0;
  if(row.photos.length)for(const key of prior?.photos??[]){
    try{
      const bytes=await read(key);
      old.set(bytes,[...(old.get(bytes)??[]),key]);
    }catch{/* A missing local photo is never silently replaced. */}
  }
  for(const item of row.photos){
    try{
      const picture=await decode(item);
      // Preserve multiplicity within the backup, not just a set of unique photos.
      const existing=old.get(picture.jpeg)?.shift();
      if(existing)ids.push(existing);
      else{
        const key=photoKey(row.day);
        assets.set(key,picture);ids.push(key);
      }
    }catch{missing++;}
  }
  const incoming={text:row.text,mood:row.mood,photos:ids};
  const duplicate=!!prior&&!missing&&prior.text===row.text&&prior.mood===row.mood&&
    JSON.stringify(prior.photos)===JSON.stringify(ids);
  const result:ImportDay={before,incoming,assets,duplicate,missing,
    choice:before.version||missing?'keep':'replace'};
  if(!prior||duplicate||!hasContent(incoming))return result;
  const text=!row.text||prior.text===row.text||prior.text.endsWith('\n\n'+row.text)
    ?prior.text:[prior.text,row.text].filter(Boolean).join('\n\n');
  const photos=[...new Set([...prior.photos,...ids])];
  if(noteText(text).text===text&&photos.length<=PHOTO_LIMIT){
    result.combined={text,photos,mood:prior.mood??row.mood};
  }
  return result;
}

export function restoreValue(item:ImportDay){
  if(item.choice==='keep'||item.duplicate)return;
  const value=item.choice==='merge'?item.combined:item.incoming;
  if(!value||!hasContent(value))throw Error('archive_empty');
  return {type:'restore' as const,value,assets:item.assets};
}

export function listeningLines(c:ListeningCalendar,day:string,vi:boolean){
  const s=daySummary(c,day);
  if(!s.playCount)return [];
  const bound=s.countExact?'':vi?'Ít nhất ':'At least ';
  const rows=[bound+(vi?s.unique+' bài · '+s.playCount+' lượt':s.unique+' tracks · '+s.playCount+' plays')];
  if(s.missing)rows.push(vi?'Chưa đủ dữ liệu thời lượng':'Not enough listening time data');
  else rows.push(bound+(s.seconds<60?Math.floor(s.seconds)+(vi?' giây':' sec'):Math.floor(s.seconds/60)+(vi?' phút':' min')));
  if(s.best)rows.push((vi?'Nghe lâu nhất: ':'Most time spent with: ')+[s.best.track.title,s.best.track.artist].filter(Boolean).join(' · '));
  if(!s.countExact)rows.push(vi?'Theo lịch sử còn trên máy':'Based on history still on this device');
  return rows;
}
export async function prepareCard(day:string,saved:Entry|null,c:ListeningCalendar|undefined,fields:DayFields,vi:boolean,read:Reader){
  const card:DayCard={
    photoLabel:vi?'Ảnh nhật ký':'Journal photo',
    date:dateForDay(day)!.toLocaleDateString(vi?'vi-VN':'en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'}),
    stats:fields.listening&&c?listeningLines(c,day,vi):[],
    text:fields.note?saved?.text??'':'',mood:fields.mood&&saved?.mood?MOODS[saved.mood][vi?0:1]:'',
    photos:[],
  };
  if(fields.pictures)for(const key of saved?.photos??[])card.photos.push(cleanJpeg(await read(key)).jpeg);
  return card;
}

const escape=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export function renderCard(card:DayCard){
  if(!(card.text.trim()||card.mood||card.stats.length||card.photos.length))throw Error('archive_empty');
  const {date,stats,mood,text,photos}=card;
  return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">'+
    '<title>'+escape(date)+'</title><style>body{max-width:36rem;margin:8vw auto;padding:0 6vw;color:#26241f;background:#faf8f2;overflow-wrap:anywhere;font:18px/1.5 system-ui}h1{font:normal 2em Georgia,serif}p{white-space:pre-wrap}img{display:block;width:100%;height:auto;margin:1em 0}</style>'+
    '<h1>'+escape(date)+'</h1>'+stats.map(line=>'<div>'+escape(line)+'</div>').join('')+
    (mood?'<h2>'+escape(mood)+'</h2>':'')+(text?'<p>'+escape(text)+'</p>':'')+
    photos.map((photo,i)=>'<img alt="'+escape(card.photoLabel)+' '+(i+1)+'" src="'+escape(jpegUri(photo))+'">').join('');
}
