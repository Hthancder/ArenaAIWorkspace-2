import React,{useEffect,useRef,useState} from 'react';
import {Text,TextInput,View} from 'react-native';
import {Tap} from '../ui/Tap';
import {T as UI,themedSheet} from '../../theme/ui';
import type {Track} from '../../types/music';
import type {AiDjAgentProposal} from '../../services/ai-dj/agent';
import {startPreview,swapPreview,undoPreview,previewAlternates,reconcilePreview,type PreviewInverse,type PreviewSlot} from '../../services/ai-dj/previewSubstitution';

export function AiDjPreviewSwap({id,proposal,rows,vi,blocked,validate,search,apply,lockedLast=false}:{
  id:string;proposal:AiDjAgentProposal;rows:readonly Track[];vi:boolean;blocked:(t:Track)=>boolean;lockedLast?:boolean;
  validate:(proposal:AiDjAgentProposal,tracks:readonly Track[])=>Promise<boolean>;
  search:(q:string,signal:AbortSignal)=>Promise<readonly Track[]>;
  apply:(old:AiDjAgentProposal,tracks:readonly Track[])=>Promise<AiDjAgentProposal|undefined>|AiDjAgentProposal|undefined;
}){
  const current=useRef(proposal);const board=useRef(startPreview(id,proposal.tracks));
  const [open,setOpen]=useState(false),[slot,setSlot]=useState<PreviewSlot>(),[choice,setChoice]=useState<Track>();
  const [remote,setRemote]=useState<readonly Track[]>([]),[q,setQ]=useState(''),[status,setStatus]=useState('');
  const [undos,setUndos]=useState<readonly PreviewInverse[]>([]),[busy,setBusy]=useState(false);
  const alive=useRef(true),claim=useRef(false),generation=useRef(0),abort=useRef<AbortController|null>(null);
  const tr=(v:string,e:string)=>vi?v:e;
  const stale=()=>tr('Bản xem trước đã thay đổi. Hãy chọn lại.','The preview changed. Select the track again.');
  const cancel=()=>{++generation.current;abort.current?.abort();claim.current=false;setBusy(false);setChoice(undefined);setSlot(undefined);setQ('');setStatus('');setOpen(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;++generation.current;abort.current?.abort();};},[]);
  useEffect(()=>{if(current.current!==proposal){
    const old=current.current;
    const same=old.proposalId===proposal.proposalId && board.current.owner===id;
    // Never restore a formerly private row after another editor dropped its provenance.
    const privateBefore=new Set([...(old.libraryTrackIds??[]),...(old.libraryTrackOrigins??[]).map(x=>x.trackId)]);
    const stillHasOrigin=(track:Track)=>!privateBefore.has(track.id) || (!!proposal.libraryRecipient &&
      old.libraryRecipient===proposal.libraryRecipient && old.libraryTrackOrigins?.some(a=>a.trackId===track.id &&
        proposal.libraryTrackOrigins?.some(b=>b.trackId===a.trackId&&b.collection===a.collection&&b.playlistId===a.playlistId)));
    current.current=proposal;board.current=same?reconcilePreview(board.current,proposal.tracks):startPreview(id,proposal.tracks);
    setUndos(u=>same?u.filter(inv=>stillHasOrigin(inv.previous)&&stillHasOrigin(inv.replacement)&&board.current.slots.some(s=>s.key===inv.key&&s.edit===inv.edit&&s.track===inv.replacement)):[]);cancel();
  }},[id,proposal]);
  const versions=[...proposal.tracks,...rows,...remote];
  const label=(t:Track)=>{
    const same=versions.some(r=>r.id!==t.id&&r.title===t.title&&r.artist===t.artist);
    // Display the actual release label, never guess an edition from the title or rank.
    return t.title+' · '+t.artist+(same&&t.album?' · '+t.album:'');
  };
  const options=previewAlternates([...rows,...remote],board.current,proposal.libraryTrackIds??[],blocked);
  const enter=()=>{if(claim.current)return false;claim.current=true;setBusy(true);return true;};
  const leave=(g:number)=>{if(alive.current&&generation.current===g){claim.current=false;setBusy(false);}};
  const change=async(inverse?:PreviewInverse)=>{
    if(!enter())return;const g=generation.current,old=current.current;
    try{
      const b=board.current,pair=inverse?[inverse.previous,inverse.replacement]:slot&&choice?[slot.track,choice]:[];
      const target=inverse?inverse.key:slot?.key;
      if(!pair.length || (lockedLast&&target===b.slots.at(-1)?.key) || !await validate(old,[...old.tracks,...pair]) ||
        !alive.current||generation.current!==g||old!==current.current){if(alive.current&&generation.current===g)setStatus(stale());return;}
      const applied=!inverse&&slot&&choice?swapPreview(b,slot.key,slot,choice,options,t=>!blocked(t)):undefined;
      const next=inverse?undoPreview(b,inverse,t=>!blocked(t)):applied?.board;
      if(!next){setStatus(stale());return;}
      const edited=await apply(old,next.slots.map(s=>s.track));if(!edited){setStatus(stale());return;}
      board.current=next;current.current=edited;
      setUndos(u=>[...u.filter(x=>x.key!==target),...(applied?[applied.inverse]:[])]);
      setStatus(inverse?tr('Đã hoàn tác đúng vị trí.','Restored that occurrence.'):tr('Đã thay đúng vị trí trong bản xem trước.','Replaced that occurrence in the preview.'));
      setSlot(undefined);setChoice(undefined);setOpen(false);setQ('');
    }catch{if(alive.current&&generation.current===g)setStatus(stale());}finally{leave(g);}
  };
  const lookup=async()=>{if(!q.trim()||!enter())return;const g=generation.current;const ac=new AbortController();abort.current=ac;
    try{const found=await search(q.trim(),ac.signal);if(!alive.current||generation.current!==g)return;
      setRemote(found);setStatus(found.length?'':tr('Không có kết quả phù hợp.','No eligible results.'));
    }catch{if(alive.current&&generation.current===g)setStatus(stale());}finally{leave(g);}
  };
  const button=(label:string,fn:()=>void,disabled=busy)=><Tap key={label} accessibilityRole="button" accessibilityLabel={label}
      style={st.action} disabled={disabled} onPress={fn}><Text style={st.actionText}>{label}</Text></Tap>;
  return <View style={st.root}>
    {!open?button(tr('Thay một bài trong bản xem trước','Replace one preview track'),()=>{setStatus('');setOpen(true);}):<>
      <Text style={st.hint}>{tr('Chỉ sửa bản xem trước này. Playlist và hàng chờ không đổi.','Only this preview changes. Your playlist and queue stay untouched.')}</Text>
      {!slot?board.current.slots.map((s,i)=>button((i+1)+'. '+label(s.track),()=>{setSlot(s);setChoice(undefined);},busy||(lockedLast&&i===board.current.slots.length-1))):
        choice?<><Text style={st.hint}>{label(slot.track)} → {label(choice)}</Text>
        {button(tr('Xác nhận thay bài này','Confirm this replacement'),()=>void change())}</>:
        <><Text style={st.hint}>{tr('Chọn bài thay cho','Choose a replacement for')} {slot.track.title}:</Text>
        {options.map((t,i)=>button((i+1)+'. '+label(t),()=>setChoice(t)))}
        <Text style={st.hint}>{tr('Tìm thêm: chỉ từ khoá bạn nhập được gửi tới danh mục iTunes.','Search more: only the words you enter are sent to the public iTunes catalogue.')}</Text>
        <TextInput style={st.input} value={q} maxLength={100} onChangeText={setQ} accessibilityLabel={tr('Từ khoá tìm bài thay thế','Replacement search terms')}/>
        {button(tr('Tìm bài thay thế','Search for alternatives'),()=>void lookup(),busy||!q.trim())}</>}
      {button(tr('Huỷ thay bài','Cancel replacement'),cancel,false)}
    </>}
    {undos.map(inv=>{const i=board.current.slots.findIndex(s=>s.key===inv.key);
      return button(tr('Hoàn tác thay bài ở vị trí ','Undo replacement at position ')+(i+1),()=>void change(inv));})}
    {!!status&&<Text accessibilityLiveRegion="polite" style={st.hint}>{status}</Text>}
  </View>;
}
const st=themedSheet(()=>({root:{gap:4},hint:{color:UI.text2,fontSize:12},action:{paddingVertical:6},actionText:{color:UI.gold,fontSize:12},input:{color:UI.text,borderWidth:1,borderColor:UI.fg(0.15),borderRadius:8,padding:6}}));
