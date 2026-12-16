import React,{useEffect,useRef,useState} from 'react';
import {AppState,Platform,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';
import {useUi} from '../../theme/ui';
import {hasContent, JournalConflict, journalWriter, MOODS, NOTE_LIMIT, noteText,
  type JournalBody,type JournalPage,type Mood} from '../../services/library/journal';
import {journal} from '../../services/library/journalStore';
import {PHOTO_LIMIT,photoKey,type JournalPhoto} from '../../services/library/journalAssets';
import {chooseJournalPicture} from '../../services/library/journalPicker';
import {JournalPhotos} from './JournalPhotos';
import {Tap} from '../ui/Tap';
import {Action,Confirm,dayTitle,focusJournal,stamp} from './JournalActions';

type Status='clean'|'writing'|'draft'|'saving'|'failed'|'empty';
export function JournalEditor({initial,done}:{initial:JournalPage;done:()=>void}) {
  const {prefs,activeTab}=useHolySic(),u=useUi(),{height,width,fontScale}=useWindowDimensions();
  const vi=prefs.language==='vi',say=(v:string,e:string)=>vi?v:e;
  const [writer]=useState(()=>journalWriter(journal,initial));
  const base=initial.draft??initial.saved;
  const [body,setBody]=useState<JournalBody>({text:base?.text??'',mood:base?.mood??null,photos:base?.photos??[]});
  const [picking,setPicking]=useState(false),[photoError,setPhotoError]=useState(false);
  const picker=useRef(false),pending=useRef(new Map<string,JournalPhoto>()).current;
  const [status,setStatus]=useState<Status>(initial.draft?'draft':'clean');
  const [busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false);
  const [conflict,setConflict]=useState<JournalPage|null>(initial.draft&&initial.draft.base!==(initial.saved?.version??0)?initial:null);
  const [clipped,setClipped]=useState(false);
  const back=useRef<View>(null);
  const edit=useRef({live:true,locked:false,dirty:false,version:0,body,conflict,base:initial,timer:undefined as ReturnType<typeof setTimeout>|undefined}).current;
  const cancel=()=>{clearTimeout(edit.timer);edit.timer=undefined;};
  function close(){
    edit.dirty=false;edit.locked=true;writer.invalidate();cancel();done();
  }
  async function write(type:'draft'|'save'|'delete',leave=false){
    if(edit.locked||edit.conflict)return;
    cancel();
    if(type==='draft'&&!edit.dirty){if(leave)close();return;}
    const ticket=++edit.version;
    edit.locked=leave;
    if(edit.live){
      setBusy(leave);
      setStatus(type==='draft'?'writing':'saving');
    }
    try{
      const current=await writer.put(type==='delete'?{type}:{type,value:edit.body,assets:new Map(pending)});
      if(!current||ticket!==edit.version)return;
      edit.base=current;edit.dirty=false;
      if(!edit.live)return;
      if(leave){close();return;}
      const latest=current.draft??current.saved;
      if(latest){
        // Keep a non-overlapping edit merged from another tab visible while typing.
        edit.body={text:latest.text,mood:latest.mood,photos:latest.photos};
        setBody(edit.body);
      }
      setStatus(current.draft?'draft':current.saved?'clean':'empty');
    }catch(error){
      if(!edit.live||ticket!==edit.version)return;
      if(error instanceof JournalConflict){
        edit.conflict=error.current;setConflict(error.current);
      }
      edit.locked=false;setBusy(false);setConfirm(false);setStatus('failed');
    }
  }
  function change(next:JournalBody){
    if(edit.locked||edit.conflict)return;
    cancel();writer.invalidate();++edit.version;
    for(const key of pending.keys())if(!next.photos?.includes(key))pending.delete(key);
    edit.body=next;edit.dirty=true;
    setBody(next);setConfirm(false);setStatus('writing');
    edit.timer=setTimeout(()=>void write('draft'),750);
  }
  async function pick(){
    if(picker.current||edit.locked||edit.conflict||(edit.body.photos?.length??0)>=PHOTO_LIMIT)return;
    setPicking(true);picker.current=true;setPhotoError(false);setConfirm(false);
    try{
      const result=await chooseJournalPicture();
      if(!result||!edit.live||edit.locked||edit.conflict)return;
      const key=photoKey(initial.day);
      pending.set(key,result);
      change({...edit.body,photos:[...(edit.body.photos??[]),key]});
      // Persist a newly chosen image promptly. Text still uses the 750 ms debounce.
      void write('draft');
    }catch{if(edit.live)setPhotoError(true);}
    finally{picker.current=false;if(edit.live)setPicking(false);}
  }
  // A hidden tab may stay mounted. Flush on both app and in-app navigation, and
  // keep editing in place on failure. Never let the old timer run after cancel/delete.
  useEffect(()=>{
    edit.live=true;
    const frame=requestAnimationFrame(()=>focusJournal(back.current));
    const flush=()=>{if(edit.dirty)void write('draft');};
    const app=AppState.addEventListener('change',state=>{if(state!=='active')flush();});
    if(Platform.OS==='web')window.addEventListener('pagehide',flush);
    return ()=>{
      edit.live=false;cancelAnimationFrame(frame);app.remove();cancel();flush();
      if(Platform.OS==='web')window.removeEventListener('pagehide',flush);
    };
  },[]);
  useEffect(()=>{if(activeTab!=='library'&&edit.dirty)void write('draft');},[activeTab]);

  const text={fontSize:16,color:u.text},secondary={fontSize:14,color:u.text2};
  const statusLine={
    clean:say('Chỉ lưu trên máy','Only on this device'),writing:say('Đang lưu nháp…','Saving draft…'),
    draft:say('Đã lưu nháp','Draft saved'),saving:say('Đang lưu…','Saving…'),
    failed:say('Chưa lưu được. Nội dung sửa vẫn còn.','Couldn’t save. Your changes are still here.'),
    empty:say('Nháp trống, chưa lưu','Empty draft, not saved'),
  }[status];
  const canSave=hasContent(body)||!!edit.base.saved;
  const comparison=conflict&&[conflict.saved,conflict.draft].filter(item=>!!item);
  return <View style={{gap:12}} testID="journal-editor">
    <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
      <Action ref={back} id="journal-editor-back" icon="chevron-back" label={say('Quay lại và giữ nháp','Back and keep draft')}
        disabled={busy||picking||!!conflict} run={()=>void write('draft',true)}/>
      <Text accessibilityRole="header" style={[text,{flex:1,fontWeight:'600'}]} accessibilityLabel={dayTitle(initial.day,vi)}>
        {width<360||fontScale>1.25?initial.day.split('-').reverse().join('/'):dayTitle(initial.day,vi)}</Text>
    </View>
    <View style={{gap:7}}>
      <TextInput testID="journal-note" accessibilityLabel={say('Ghi chú trong ngày','Note for this day')}
        placeholder={say('Bạn muốn nhớ điều gì về hôm nay?','What would you like to remember?')}
        multiline value={body.text} editable={!busy&&!conflict} onChangeText={value=>{
          const {text}=noteText(value);setClipped(value.length!==text.length);change({...edit.body,text});
        }} placeholderTextColor={u.text2} textAlignVertical="top" style={[text,{padding:14,
          backgroundColor:u.field,borderRadius:16,minHeight:Math.max(116,Math.min(190,height*.23)),maxHeight:Math.max(140,height*.45)}]}/>
      <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:4}}>
        <Text accessibilityLiveRegion="polite" testID="journal-status" style={[secondary,{flexShrink:1}]}>{conflict?
          say('Nhật ký đã thay đổi.','Journal changed.'):statusLine}</Text>
        <Text style={secondary}>{noteText(body.text).count}/{NOTE_LIMIT}</Text>
      </View>
      {clipped&&<Text style={secondary}>{say('Đã chạm giới hạn 2.000 ký tự.','You reached the 2,000 character limit.')}</Text>}
    </View>
    {conflict?<View style={{gap:8}}>
      <Text style={[text,{fontWeight:'600'}]}>{say('Đang có trên máy','Currently on this device')}</Text>
      {comparison&&comparison.length?comparison.map(item=><View key={item.version} style={{gap:4}}>
        <Text style={secondary}>{item===conflict.draft?say('Nháp','Draft'):say('Đã lưu','Saved')} · {stamp(item.updatedAt,vi)}</Text>
        {!!item.mood&&<Text style={text}>{MOODS[item.mood][vi?0:1]}</Text>}
        <Text selectable style={text}>{item.text}</Text>
        <JournalPhotos vi={vi} keys={item.photos}/>
      </View>):<Text style={text}>{say('Ngày này đã bị xóa.','This day was deleted.')}</Text>}
      <Action id="journal-reload" label={say('Bỏ phần sửa, xem bản trên máy','Discard changes and reload')} run={close}/>
      <Action id="journal-keep-edit" label={say('Tiếp tục với nội dung của tôi','Keep editing my version')} main run={()=>{
        writer.compare(conflict);edit.base=conflict;edit.conflict=null;setConflict(null);change(edit.body);
      }}/>
    </View>:<>
      {status==='failed'&&<View style={{gap:4}}>
        <Action id="journal-retry" label={say('Thử lưu nháp lại','Retry saving draft')} run={()=>void write('draft')}/>
        <Action id="journal-drop-changes" label={say('Bỏ phần chưa lưu','Discard unsaved changes')} run={close}/>
      </View>}
      <Text style={[text,{fontWeight:'600',marginTop:6}]}>{say('Cảm xúc · tùy chọn','Mood · optional')}</Text>
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:7}}>
        {(Object.keys(MOODS) as Mood[]).map(mood=>{
          const selected=mood===body.mood,label=MOODS[mood][vi?0:1];
          return <Tap feedback="opacity" key={mood} testID={'journal-mood-'+mood} accessibilityRole="checkbox"
            accessibilityLabel={label} accessibilityState={{checked:selected}} aria-checked={selected} disabled={busy}
            onPress={()=>change({...edit.body,mood:selected?null:mood})}
            style={{minHeight:44,maxWidth:'100%',paddingHorizontal:12,paddingVertical:8,borderRadius:15,justifyContent:'center',
              borderWidth:1,borderColor:selected?u.text:u.borderStrong}}>
            <Text style={text}>{selected?'✓ ':''}{label}</Text>
          </Tap>;
        })}
      </View>
      <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap'}}>
        <Text style={[text,{fontWeight:'600'}]}>{say('Ảnh','Photos')} · {body.photos?.length??0}/{PHOTO_LIMIT}</Text>
        {(body.photos?.length??0)<PHOTO_LIMIT&&<Action id="journal-add-photo" disabled={picking||busy}
          label={picking?say('Đang xử lý…','Processing…'):say('Thêm ảnh','Add photo')} run={()=>void pick()}/>}
      </View>
      <JournalPhotos vi={vi} keys={body.photos??[]} pending={pending} disabled={busy||picking}
        remove={id=>{setPhotoError(false);change({...edit.body,photos:edit.body.photos?.filter(key=>key!==id)});}}/>
      {photoError&&<Text accessibilityRole="alert" testID="journal-photo-error" style={secondary}>
        {say('Chưa thêm được ảnh. Thử ảnh khác, ghi chú vẫn còn.','Couldn’t add the photo. Try another. Your note is still here.')}
      </Text>}
      {confirm?<Confirm vi={vi} working={busy} label={say('Xóa ghi chú và nháp của ngày này? Lượt nghe vẫn còn.',
        'Delete the entry and draft for this day? Your plays will remain.')} run={()=>void write('delete',true)} cancel={()=>setConfirm(false)}/>:
      <Action id="journal-save" main disabled={!canSave||busy||picking} label={say('Lưu','Save')}
        run={()=>{if(!hasContent(edit.body))setConfirm(true);else void write('save',true);}}/>}
    </>}
  </View>;
}
