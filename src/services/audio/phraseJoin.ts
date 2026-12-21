// Analysis only. Frames are the reference time; a UI tick never decides when a deck starts.
// Each edge is at most 12 seconds of 10 ms RMS + absolute sample peaks, not tags or BPM guesses.
export type Edge = {
  rms:number[]; peak:number[]; frames:number; rate:number; stamp:string; sustained?:number; voice?:number;
};
export type Blend = 'short' | 'flow' | 'long';
export type Join = {
  beats:number; bpm:number; overlap:number; // samples on the shared PCM clock
  trimA:number; trimB:number; // samples of measured inaudible padding only
  out:number[]; into:number[]; // one control point each 10 ms plus the final endpoint
};
export const WINDOW=12;
export const MAX_SECONDS=600;

export function validEdge(e:Edge) {
  return [8000,12000,16000,22050,24000,32000,44100,48000,88200,96000].includes(e.rate) &&
    Number.isSafeInteger(e.frames) && e.frames>=e.rate*WINDOW && e.frames<=e.rate*MAX_SECONDS &&
    [e.rms,e.peak].every(x=>x.length===WINDOW*100 && x.every(n=>Number.isFinite(n)&&n>=0&&n<=1.1));
}

function average(x:number[]) { return x.reduce((a,b)=>a+b,0)/x.length; }
const sq = (n:number)=>n*n;
const clip = (n:number)=>Math.min(1,Math.max(0,n));

// Require a *run* of matching onsets near the join. A loud last note, a lone
// drum hit, or spectral noise isn't a beat grid. Fit backwards from the edge.
export const PAD_LIMIT=300; // 3 s, in centiseconds
export function quietPadding(peak:number[],tail:boolean){
  let n=0;
  while(n<=PAD_LIMIT && peak[tail?peak.length-1-n:n]<=.0001)n++;
  // Never cut a musical rest, held note, or fade. Preserve at least 40 ms
  // at the non-silent frontier. Beyond our window, skip the join altogether.
  return n<115?0:n>PAD_LIMIT?-1:n-4;
}

function edgeGrid(source:number[], tail:boolean) {
  const x=source, top=Math.max(...x);
  if(top<.004)return;
  const onset=x.map((v,i)=>Math.max(0,v-.70*(x[i-1]||0)-.30*(x[i-2]||0)));
  const floor=Math.max(.075*top,average(onset)*3);
  const pulses:number[]=[];
  for(let i=0;i<x.length;i++){
    if(onset[i]<floor || onset[i]<(onset[i-1]||0) || onset[i]<=(onset[i+1]||0))continue;
    const previous=pulses[pulses.length-1];
    if(i-previous<12){
      if(onset[i]>onset[previous])pulses[pulses.length-1]=i;
    }else pulses.push(i);
  }
  if(pulses.length<6)return;
  const distance=(i:number)=>tail?x.length-i:i;
  if(tail)pulses.reverse();
  const loud=Math.max(...pulses.map(p=>onset[p]));
  let best:{period:number; offset:number; score:number;pulses:number[]; residual:number}|undefined;
  for(const p of pulses){
    if(distance(p)>115 || onset[p]<.22*loud)continue;
    // Half-centisecond candidate period; refine using the observed run.
    for(let length=33;length<=85;length+=.5){
      let score=0, sumX=0, sumY=0, sumXY=0, sumXX=0, count=0;
      for(let k=0;k<8;k++){
        const aim=distance(p)+length*k;
        const obs=pulses.find(n=>Math.abs(distance(n)-aim)<=2);
        if(obs===undefined)continue;
        const y=distance(obs);
        count++; sumX+=k; sumY+=y; sumXY+=k*y; sumXX+=k*k;
        score+=Math.sqrt(onset[obs]/loud)*(1-.08*Math.abs(y-aim));
      }
      if(count<6 || score<4.2)continue;
      score-=distance(p)*.003;
      if(!best||score>best.score){
        const period=(count*sumXY-sumX*sumY)/(count*sumXX-sumX*sumX);
        const offset=(sumY-period*sumX)/count;
        const match=pulses.filter(n=>{
          const d=distance(n);
          return d<offset+period*7.5&&Math.abs(d-offset-period*Math.round((d-offset)/period))<=2.0;
        });
        const local=match.slice(0,5).map(n=>distance(n));
        if(local.length<4 || local[0]>period+12 ||
          pulses.some(n=>distance(n)<local[0]+period*2.7 &&
            onset[n]>=.70*loud && !match.includes(n)))continue;
        const slope=local.slice(1).map((v,i)=>{
          const steps=Math.max(1,Math.round((v-local[i])/period));
          return (v-local[i])/steps;
        });
        // Do not align to earlier beats if the cadence changes at the seam.
        if(slope.some(n=>Math.abs(n-period)>2.4))continue;
        const residual=Math.max(...slope.map(n=>Math.abs(n-period)));
        best={period,offset,score,
          pulses:match.map(distance),residual};
      }
    }
  }
  return best;
}

// Narrow veto, NOT a key classifier. Require one sustained pitch class
// to dominate at least three independent half-second windows. A moving
// melody, noisy drum or chord is deliberately treated as unknown.
export function sustainedPitch(pilot:number[]){
  if(pilot.length!==4096)return;
  const counts=Array<number>(12).fill(0);
  const frame=new Float64Array(1024);
  for(let block=0;block<4;block++){
    let energy=0;
    for(let i=0;i<1024;i++){
      const n=pilot[block*1024+i]*(.5-.5*Math.cos(2*Math.PI*i/1023));
      frame[i]=n;energy+=n*n;
    }
    if(energy<.02)continue;
    let best=.48, pitch=-1;
    for(let midi=43;midi<=82;midi++){
      const hz=440*Math.pow(2,(midi-69)/12);
      const coeff=2*Math.cos(2*Math.PI*hz/2048);
      let y1=0,y2=0;
      for(let i=0;i<frame.length;i++){
        const y=frame[i]+coeff*y1-y2;
        y2=y1;y1=y;
      }
      const share=(y1*y1+y2*y2-coeff*y1*y2)*3/(1024*energy);
      if(share>best){best=share;pitch=midi%12}
    }
    if(pitch>=0&&++counts[pitch]===3)return pitch;
  }
}

// No time stretching, stem or vocal detection. Prefer two intact solos when
// the edge tempo drifts, relative levels diverge or both edges are dense.
export function planJoin(a:Edge,b:Edge,style:Blend):Join|undefined {
  if(!validEdge(a)||!validEdge(b)||a.rate!==b.rate||
      (a.frames+b.frames)/a.rate>MAX_SECONDS)return;
  if(a.sustained!==undefined&&b.sustained!==undefined&&
    [1,6,11].includes(Math.abs(a.sustained-b.sustained)))return;
  const padA=quietPadding(a.peak,true),padB=quietPadding(b.peak,false);
  if(padA<0||padB<0)return;
  const rmsA=a.rms.slice(0,a.rms.length-padA),rmsB=b.rms.slice(padB);
  const left=edgeGrid(rmsA,true),right=edgeGrid(rmsB,false);
  if(!left||!right)return;
  const period=(left.period+right.period)/2;
  const beats=style==='short'?2:style==='flow'?4:8;
  if(Math.abs(left.period-right.period)*beats+Math.max(left.residual,right.residual)>3.1)return;
  const anchor=((left.offset+right.offset)%period+period)%period;
  const guess=Math.round(anchor+period*(beats-(anchor>period*.55?1:0)));
  // At most ±2 centiseconds from the stable local grid. Compare actual
  // transients where both decks are audible, not just two nominal BPMs.
  let n=guess,cost=Infinity;
  for(let d=-2;d<=2;d++){
    const overlap=guess+d;
    if(overlap<45||overlap>590)continue;
    const between=(p:number)=>p>=overlap*.20&&p<=overlap*.80;
    const x=left.pulses.map(p=>overlap-p).filter(between);
    const y=right.pulses;
    if(!x.length)continue;
    const gaps=x.map(p=>Math.min(...y.map(q=>Math.abs(p-q))));
    if(gaps.some(g=>g>2.3))continue;
    const penalty=average(gaps.map(sq))+.12*Math.abs(d);
    if(penalty<cost){n=overlap;cost=penalty}
  }
  if(!Number.isFinite(cost))return;
  const secEnd=a.frames/a.rate-padA/100,secStart=padB/100;
  // Guard only trusted, local timing. A known backing vocal counts too.
  if((a.voice!==undefined&&a.voice+.20>secEnd-n/100) ||
     (b.voice!==undefined&&b.voice-.20<secStart+n/100))return;
  const x=rmsA.slice(-n),y=rmsB.slice(0,n);
  const energy=(v:number[])=>Math.sqrt(average(v.map(sq)));
  // An apparent match several beats away behind silence isn't a join.
  if(Math.max(...x.slice(-60))<.006||Math.max(...y.slice(0,60))<.006)return;
  const ratio=energy(x)/energy(y);
  if(!Number.isFinite(ratio)||ratio<.48||ratio>2.1)return;
  // Soft, simultaneous sustains are a poor place to add a second voice.
  const thick=(v:number[])=>{const floor=Math.max(...v)*.32; return v.filter(s=>s>floor).length/v.length;};
  if(thick(x)>.64&&thick(y)>.64)return;
  const out:number[]=[], into:number[]=[];
  // 22.05 kHz bins alternate between 220/221 samples. Include neighbours
  // so rounding the phase cannot hide a transient just across a bin edge.
  const bounds=(v:number[])=>v.map((x,i)=>Math.max(x,v[i-1]??0,v[i+1]??0));
  const pa=bounds(a.peak.slice(0,1200-padA)).slice(-n),pb=bounds(b.peak.slice(padB)).slice(0,n);
  const turns=Array.from({length:n+1},(_,i)=>{
    const u=clip((i/n-.06)/.88);
    return (3-2*u)*sq(u)*Math.PI/2;
  });
  // Bound the sum even for correlated masters. The cosine at the *left*
  // and sine at the *right* dominate every linearly interpolated sample.
  // Smooth gain reduction with a 60 ms look-ahead and 170 ms release.
  const safety=turns.map((u,i)=>i===n?1:Math.min(1,
    .98/(pa[i]*Math.cos(u)+pb[i]*Math.sin(turns[i+1])||1e-6)));
  for(let i=0;i<=n;i++){
    let trim=1;
    for(let j=Math.max(0,i-18);j<=Math.min(n,i+6);j++){
      const distance=j<i?i-j-1:j-i;
      trim=Math.min(trim,safety[j]+(1-safety[j])*(distance/(j<i?17:6)));
    }
    out.push(trim*Math.cos(turns[i]));into.push(trim*Math.sin(turns[i]));
  }
  // Avoid discontinuities at the splice when the original is already hot.
  // The renderer extends any edge attenuation 200 ms into the solo region.
  return {beats,bpm:Math.round(6000/period),overlap:Math.round(n*a.rate/100),
    trimA:Math.round(padA*a.rate/100),trimB:Math.round(padB*a.rate/100),out,into};
}

export function renderRange(a:Edge,b:Edge,join:Join|undefined,whole:boolean) {
  const overlap=join?.overlap??0;
  const endA=a.frames-(join?.trimA??0),startB=join?.trimB??0;
  const firstB=endA-overlap;
  const total=firstB+b.frames-startB;
  const start=whole?0:Math.max(0,firstB-4*a.rate);
  const end=whole?total:Math.min(total,endA+4*a.rate);
  return {start,end,firstB,overlap,endA,startB};
}

export function gainAt(values:number[],t:number) {
  const pos=clip(t)*(values.length-1);
  const index=Math.min(values.length-2,Math.floor(pos));
  return values[index]+(values[index+1]-values[index])*(pos-index);
}
