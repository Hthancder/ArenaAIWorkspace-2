import { aiDjQueryFromRequest } from './savedCollection';
import type { DjWebSource } from './djWebSources';

export type Article={source:DjWebSource;url:string};
const capBytes=512*1024;
// A search hit is neither a URL grant nor a network target. Only fixed public
// music/culture sites are eligible, and Extract (not the app) reads the article.
export const publicMusicSites=Object.freeze([
  'wikipedia.org','musicbrainz.org','discogs.com','grammy.com','allmusic.com','billboard.com',
  'pitchfork.com','rollingstone.com','nme.com','stereogum.com','thefader.com','variety.com',
  'theguardian.com','bbc.com','bbc.co.uk','npr.org','genius.com','songfacts.com','bandcamp.com',
  'apple.com','spotify.com','last.fm','soundcloud.com','residentadvisor.net','ra.co',
  'vnexpress.net','tuoitre.vn','thanhnien.vn','dantri.com.vn','vietnamnet.vn','zingnews.vn',
  'znews.vn','zingmp3.vn','nhaccuatui.com','billboardvn.vn','thethaovanhoa.vn','vov.vn','vtv.vn',
]);
export function publicArticleUrl(value:unknown){
  if(typeof value!=='string'||value.length>512||!/^https:\/\/[a-z0-9.-]+(?:\/|$)/i.test(value)||
    /[\s\\@<>\u0000-\u001f\u007f?#]|%(?:00|0[aAdD]|2[fF]|5[cC]|25)/u.test(value))return;
  try{
    const u=new URL(value),domain=u.hostname.toLowerCase();
    if(u.protocol!=='https:'||u.username||u.password||u.port||domain.length>100||
      !/^[a-z0-9.-]+$/.test(domain)||domain.includes('xn--')||domain.includes('..')||
      (!publicMusicSites.some(s=>domain===s||domain==='www.'+s) &&
        !/^(?:[a-z]{2,3}\.wikipedia\.org|music\.apple\.com|open\.spotify\.com|giaitri\.vnexpress\.net)$/.test(domain))||
      /\/(redirect|out|login|auth|sign-?in|account|api|oauth|download|logout)([\/._-]|$)/i.test(u.pathname)||
      /\.(?:pdf|zip|mp[34]|exe|dmg|mov|wav|gif|jpe?g|png|webp|webm|svg)$/i.test(u.pathname))return;
    return {url:u.href,domain};
  }catch{return;}
}
export function webPhrase(query:unknown,message:string){
  if(typeof query!=='string')return;
  const phrase=aiDjQueryFromRequest(query,message);
  if(!phrase || phrase.length<2 || phrase.length>100 || !/^[\p{L}\p{M}\p{N} ,.!?&'’()\-]+$/u.test(phrase) ||
    !/\p{L}/u.test(phrase) || /(?:\p{N}[ -.]*?){7}|\p{L}\.\p{L}{2,}|(?:api[ -]?key|password|mật khẩu|bearer|tvly-|sk-)/iu.test(phrase))return;
  return phrase;
}
// Results are data only. Avoid carrying active markup, instructions from
// metadata, images or arbitrary URLs into the next answer or saved history.
export function stripWebLinks(value:string){
  return value.replace(/!?\[([^\]\n]*)\]\([^\n)]*\)/g,'$1')
    .replace(/(?:https?:\/\/|www\.)[^\s<>]+/gi,'')
    .replace(/<[^>]*>/g,'').trim();
}
function plain(value:unknown,limit:number){
  if(typeof value!=='string')return '';
  return stripWebLinks(value.slice(0,limit*5)).replace(/[\p{C}\s]+/gu,' ').trim().slice(0,limit);
}
export function projectArticles(raw:unknown,selected?:Article):Article[]{
  const results=(raw as {results?:unknown})?.results;
  if(!Array.isArray(results))throw Error('invalid');
  const rows: Article[]=[];
  for(const r of results.slice(0,4)){
    const valid=publicArticleUrl(r?.url);
    if(!valid||rows.some(a=>a.url===valid.url)||selected && valid.url!==selected.url)continue;
    const excerpt=plain(selected?r.raw_content:r.content,selected?1600:220);
    if(!excerpt)continue;
    const title=selected?.source.title||plain(r.title,100)||valid.domain;
    rows.push({url:valid.url,source:{id:selected?.source.id||'w'+(rows.length+1),title,domain:valid.domain,excerpt}});
  }
  return rows;
}
export async function readWebJson(response: Response){
  if(response.redirected || !/^application\/json\b/i.test(response.headers.get('content-type')||''))throw Error('invalid');
  if(Number(response.headers.get('content-length'))>capBytes)throw Error('oversize');
  // Fail closed on transports lacking a streaming body, rather than reading
  // an unbounded response or following a native fallback to an arbitrary site.
  const reader=response.body?.getReader();
  if(!reader)throw Error('invalid');
  const decoder=new TextDecoder();
  let bytes=0, text='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>capBytes)throw Error('oversize');
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }finally{void reader.cancel().catch(()=>{});}
}
