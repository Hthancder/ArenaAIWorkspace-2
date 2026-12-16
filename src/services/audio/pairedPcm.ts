import {timelineGain,type Timeline} from './jukeboxTimeline';
import {quietPadding,sustainedPitch,gainAt, renderRange, validEdge, WINDOW, type Edge, type Join} from './phraseJoin';

// Reuse the same frame boundaries for analysis, the preview and the complete pair.
// No node starts, fades or pauses on a JavaScript timer.
type Stereo = {length:number; sampleRate:number; numberOfChannels:number; getChannelData:(i:number)=>Float32Array};

export function readEdge(audio:Stereo,tail:boolean):Edge {
  const rate=audio.sampleRate,frames=audio.length,offset=tail?frames-WINDOW*rate:0;
  const rms:number[]=[],peak:number[]=[];
  const l=audio.getChannelData(0),r=audio.getChannelData(audio.numberOfChannels-1);
  if(frames<WINDOW*rate||audio.numberOfChannels>2)throw Error('format');
  for(let k=0;k<WINDOW*100;k++){
    let total=0,top=0;
    const start=offset+Math.round(k*rate/100),end=offset+Math.round((k+1)*rate/100);
    for(let i=start;i<end;i++){
      total+=l[i]*l[i]+r[i]*r[i];
      top=Math.max(top,Math.abs(l[i]),Math.abs(r[i]));
    }
    peak.push(top);rms.push(Math.sqrt(total/(2*(end-start))));
  }
  const pad=Math.max(0,quietPadding(peak,tail));
  const shift=Math.round(pad*rate/100);
  const base=tail?frames-2*rate-shift:shift;
  const pilot=Array.from({length:4096},(_,j)=>{
    const start=base+Math.floor(j*rate/2048),end=base+Math.floor((j+1)*rate/2048);
    let sum=0;
    for(let i=start;i<end;i++)sum+=l[i]+r[i];
    return sum/(2*(end-start));
  });
  const value={frames,rate,rms,peak,stamp:'',sustained:sustainedPitch(pilot)}; // Blob URLs bind immutable bytes
  if(!validEdge(value))throw Error('format');
  return value;
}

export function pairedWavHeader(count:number,rate:number) {
  const buffer=new ArrayBuffer(44),view=new DataView(buffer);
  const put=(idx:number,text:string)=>[...text].forEach((c,i)=>view.setUint8(idx+i,c.charCodeAt(0)));
  put(0,'RIFF');view.setUint32(4,count*4+36,true);put(8,'WAVEfmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*4,true);
  view.setUint16(32,4,true);view.setUint16(34,16,true);put(36,'data');view.setUint32(40,count*4,true);
  return buffer;
}

export async function renderPcm(a:Stereo,b:Stereo,edgeA:Edge,edgeB:Edge,join:Join|undefined,
                                full:boolean,signal:AbortSignal){
  const {start,end,firstB,overlap,endA,startB}=renderRange(edgeA,edgeB,join,full);
  const rate=edgeA.rate;
  const channels=(t:Stereo)=>[t.getChannelData(0),t.getChannelData(t.numberOfChannels-1)];
  const [l,r]=channels(a),[s,t]=channels(b);
  const wav:BlobPart[]=[pairedWavHeader(end-start,rate)];
  let deadline=performance.now()+10;
  for(let base=start;base<end;base+=32768){
    if(signal.aborted)throw Error('cancel');
    const count=Math.min(32768,end-base),block=new Int16Array(count*2);
    for(let j=0;j<count;j++){
      const i=base+j,k=i-firstB;
      let x=i<endA?1:0,y=k>=0?1:0;
      if(join&&k>=0&&k<overlap){
        x=gainAt(join.out,k/overlap);y=gainAt(join.into,k/overlap);
      }else if(join&&k<0){
        x=1-(1-join.out[0])*Math.max(0,1+k/(rate*.20));
      }else if(join){
        y=1-(1-join.into[join.into.length-1])*Math.max(0,1-(k-overlap)/(rate*.20));
      }
      const left=(x?x*l[i]:0)+(y?y*s[k+startB]:0),right=(x?x*r[i]:0)+(y?y*t[k+startB]:0);
      block[j*2]=Math.round(Math.min(1,Math.max(-1,left))*32767);
      block[j*2+1]=Math.round(Math.min(1,Math.max(-1,right))*32767);
    }
    wav.push(block.buffer);
    if(performance.now()>deadline){
      await new Promise<void>(resolve=>setTimeout(resolve,0));
      deadline=performance.now()+10;
    }
  }
  return new Blob(wav,{type:'audio/wav'});
}

export async function renderTimeline(inputs:Stereo[],t:Timeline,joins:Join[],stop:AbortSignal){
  const wav:BlobPart[]=[pairedWavHeader(t.frames,t.rate)];
  const data=inputs.map(b=>[b.getChannelData(0),b.getChannelData(b.numberOfChannels-1)]);
  let deadline=performance.now()+9;
  for(let start=0;start<t.frames;start+=16384){
    if(stop.aborted)throw Error('cancel');
    const n=Math.min(16384,t.frames-start),block=new Int16Array(2*n);
    for(let j=0;j<n;j++){
      const frame=start+j;
      let a=0,b=0;
      for(let i=0;i<t.spans.length;i++){
        const s=t.spans[i],loc=frame-s.start+s.inFrame;
        if(loc<s.inFrame||loc>=s.outFrame)continue;
        const g=timelineGain(t,joins,i,frame);
        a+=data[i][0][loc]*g;b+=data[i][1][loc]*g;
      }
      block[j*2]=Math.round(Math.min(1,Math.max(-1,a))*32767);
      block[j*2+1]=Math.round(Math.min(1,Math.max(-1,b))*32767);
    }
    wav.push(block.buffer);
    if(performance.now()>deadline){
      await new Promise<void>(resolve=>setTimeout(resolve,0));
      deadline=performance.now()+9;
    }
  }
  return new Blob(wav,{type:'audio/wav'});
}
