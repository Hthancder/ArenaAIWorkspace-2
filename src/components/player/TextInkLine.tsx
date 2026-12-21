import React,{useCallback,useContext,useEffect,useMemo,useState} from 'react';
import {Text,type StyleProp,type TextStyle} from 'react-native';
import type {LyricWord} from '../../types/music';
import {AppActivity} from '../../services/appActivity';
import {inkFrame,makeInkTimeline,cipherChar} from '../../services/lyrics/lyricInk';
import {perfCount} from '../../services/perfProbe';
import {luminance} from '../../theme/colorMath';
import {LyricTime} from './LyricMotion';

const LEAD=.08;
const FLICKER=14;
const TYPE_HZ=20;

export const TextInkLine=React.memo(function TextInkLine({
  words,offset,playing,textStyle,accent,mode,
}:{
  words:LyricWord[];offset:number;playing:boolean;textStyle:StyleProp<TextStyle>;accent:string;
  mode:'typewriter'|'scramble';
}) {
  perfCount('render:TextInkLine');
  const clock=useContext(LyricTime);
  const model=useMemo(()=>makeInkTimeline(words),[words]);
  const read=useCallback(()=>{
    const now=clock.now(playing), local=now-offset;
    // Restore the original typewriter's cadence while waking only when a
    // glyph actually changes. Seek/pause still read the exact clock position.
    const time=(mode==='typewriter'&&playing ? Math.floor(local*TYPE_HZ+.00001)/TYPE_HZ : local)+LEAD;
    const {shown,cursor,next}=inkFrame(model,time);
    const animate=mode==='scramble'&&playing&&time>=model.begin&&time<model.finish;
    const tick=animate?Math.floor(now*FLICKER):0;
    const edge=mode==='typewriter'
      ? Math.ceil((next-LEAD)*TYPE_HZ-.00001)/TYPE_HZ+offset : next+offset-LEAD;
    return {model,shown,cursor,tick,next:Math.min(edge,animate?(tick+1)/FLICKER:Infinity),now};
  },[clock,model,mode,offset,playing]);
  const [frame,setFrame]=useState(read);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const update=()=>{
      if(timer)clearTimeout(timer);
      timer=undefined;
      if(!AppActivity.isActive())return;
      const value=read();
      setFrame(last=>last.model===value.model&&last.shown===value.shown&&last.tick===value.tick?last:value);
      if(playing&&Number.isFinite(value.next)){
        const ms=(value.next-value.now)*1000/Math.max(.1,clock.rate());
        timer=setTimeout(()=>{
          perfCount('wake:TextInkLine');
          update();
        },Math.max(16,Math.min(2500,ms+1)));
      }
    };
    update();
    const offClock=clock.subscribe(update),offActive=AppActivity.subscribe(update);
    return ()=>{
      if(timer)clearTimeout(timer);
      offClock();offActive();
    };
  },[clock,playing,read]);
  const {shown,cursor,tick}=frame.model===model?frame:read();
  const {full,ends}=model;
  if(shown>=full.length)return <Text style={textStyle}><Text style={{color:'#fff'}}>{full}</Text></Text>;
  const title=<Text style={{color:'#fff'}}>{full.slice(0,shown)}</Text>;
  if(mode==='typewriter') {
    const end=ends[cursor]??full.length;
    return <Text style={textStyle}>
      {title}
      <Text style={{color:luminance(accent)>.55?'#111116':'#fff',backgroundColor:accent}}>{full.slice(shown,end)}</Text>
      <Text style={{color:'rgba(255,255,255,.16)'}}>{full.slice(end)}</Text>
    </Text>;
  }
  const end=ends[Math.min(cursor+3,ends.length-1)]??full.length;
  let cipher='',from=shown;
  for(let i=cursor;i<Math.min(cursor+4,ends.length);i++){
    const glyph=full.slice(from,ends[i]);
    // These substitutions deliberately avoid splitting or substituting human
    // language glyphs. Only plain ASCII letters and digits take the cipher.
    cipher+=/^[A-Za-z0-9]$/.test(glyph)?cipherChar(glyph,tick*31+from*7):glyph;
    from=ends[i];
  }
  return <Text style={textStyle}>
    {title}
    <Text style={{color:accent,textShadowColor:accent,textShadowRadius:8}}>{cipher}</Text>
    <Text style={{color:'rgba(255,255,255,.16)'}}>{full.slice(end)}</Text>
  </Text>;
});
