import {fromByteArray,toByteArray} from 'base64-js';

export const JPEG_MAX=3*1024*1024;
export const jpegUri=(image:string)=>'data:image/jpeg;base64,'+image;

/** Only items encoded as JPEG by the app can be reimported. Strip *every*
 * APP/COM segment (including EXIF GPS, ICC, XMP, thumbnails and after a scan),
 * reject trailing bytes, and bound dimensions before asking a decoder for pixels.
 * The platform decoder must still open the result to build its thumbnail. */
export function cleanJpeg(input:string,edge=2048){
  const fail=():never=>{throw Error('photo_format');};
  if(typeof input!=='string'||input.length>JPEG_MAX*4/3||!input.startsWith('/9j/')||
    input.length%4||!/^[a-zA-Z0-9+/]+={0,2}$/.test(input))return fail();
  const b=toByteArray(input);
  if(b.length>JPEG_MAX||b[0]!==255||b[1]!==216)return fail();
  const out=new Uint8Array(b.length);out.set(b.subarray(0,2));
  let p=2,w=2,width=0,height=0,scans=0;
  while(p<b.length){
    const start=p;
    if(b[p++]!==255)return fail();
    while(b[p]===255)p++;
    const tag=b[p++];
    if(tag===217){
      if(p!==b.length||!width||!scans)return fail();
      out[w++]=255;out[w++]=217;
      return {jpeg:fromByteArray(out.subarray(0,w)),width,height};
    }
    if(p+2>b.length)return fail();
    const n=(b[p]<<8)|b[p+1];
    if(n<2||p+n>b.length)return fail();
    if(tag===254||(tag>=224&&tag<=239)){p+=n;continue;}
    if(tag===192||tag===193||tag===194){
      if(width||n<8||b[p+2]!==8)return fail();
      height=b[p+3]*256+b[p+4];width=b[p+5]*256+b[p+6];
      if(!height||!width||height>edge||width>edge)return fail();
    }else if(![196,218,219,221].includes(tag))return fail();
    p+=n;
    if(tag===218){
      if(!width||++scans>64)return fail();
      while(p<b.length){
        if(b[p]!==255){p++;continue;}
        if(b[p+1]===0||(b[p+1]>=208&&b[p+1]<=215)){p+=2;continue;}
        break;
      }
    }
    out.set(b.subarray(start,p),w);w+=p-start;
  }
  return fail();
}
