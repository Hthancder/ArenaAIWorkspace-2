export const sounds=['off','glass','wood','pair','custom'] as const;
export type CueSound=typeof sounds[number];
export function cueChange(last:string|null,next:string|null) {
  return !!last && !!next && last!==next;
}
// A short, tapered, mono PCM note. No remote sound library or timer loop.
export function cueWave(name:'glass'|'wood'|'pair'){
  const rate=22050, frames=Math.floor(rate*(name==='wood'?.17:name==='pair'?.52:.38));
  const bytes=new Uint8Array(44+frames*2);
  const v=new DataView(bytes.buffer);
  const ascii=(at:number,s:string)=>{for(let i=0;i<s.length;i++)bytes[at+i]=s.charCodeAt(i)};
  ascii(0,'RIFF');v.setUint32(4,bytes.length-8,true);ascii(8,'WAVEfmt ');
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);
  v.setUint16(34,16,true);ascii(36,'data');v.setUint32(40,frames*2,true);
  const note=(t:number,f:number,decay:number)=>t<=0?0:
    Math.min(1,t*170)*Math.exp(-decay*t)*(Math.sin(2*Math.PI*f*t)+.18*Math.sin(4.01*Math.PI*f*t));
  for(let i=0;i<frames;i++){
    const t=i/rate;
    const y=name==='wood'?note(t,493,36):name==='pair'?note(t,659,16)+note(t-.145,988,15):note(t,1046,14);
    v.setInt16(44+2*i,Math.round(16800*y*Math.min(1,(frames-i-1)/180)),true);
  }
  return bytes;
}
