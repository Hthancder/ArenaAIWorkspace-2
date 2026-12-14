import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Image,Platform,Text,TextInput,View} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';
import {useUi} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {photos} from '../../services/library/journalFiles';
import {jpegUri} from '../../services/library/journalJpeg';
import {readStoredReplaySource,replaySourceAtCommit} from '../../services/library/replaySource';
import {listeningCalendar,type ListeningCalendar} from '../../services/library/listeningCalendar';
import {JOURNAL_PREFIX,type JournalPage} from '../../services/library/journal';
import {applyImport,assertAtPublication,assertFresh,offerJournalFile,pagesBetween,readImport} from '../../services/library/journalTransfer';
import {buildArchive,byteSize,listeningLines,prepareCard,renderCard,type DayCard,type DayFields,type ImportDay} from '../../services/library/journalArchive';
import {JournalImport} from './JournalImport';
import {JournalDj} from './JournalDj';
import {useAiDjEntries,withAiDjEntry} from '../../services/ai-dj/entryVisibility';
import {journalDjAvailable} from '../../services/ai-dj/journalDj';
import {Action,dayTitle,focusJournal} from './JournalActions';

type Mode='menu'|'page'|'backup'|'restore'|'dj';
type Preview={payload:string;pages:JournalPage[];card?:DayCard;detail:string};
type Props={page:JournalPage;today:string;history?:ListeningCalendar;exit:(day:string)=>void;revoke:()=>void;scrollUp:()=>void};

function Card({card}:{card:DayCard}){
  const u=useUi(),text={fontSize:16,color:u.text};
  return <View testID="journal-card-preview" style={{padding:16,gap:10,backgroundColor:u.field,borderRadius:16}}>
    <Text style={[text,{fontWeight:'600'}]}>{card.date}</Text>
    {card.stats.map((line,i)=><Text style={text} key={i}>{line}</Text>)}
    {!!card.mood&&<Text style={[text,{fontWeight:'700'}]}>{card.mood}</Text>}
    {!!card.text&&<Text selectable style={text}>{card.text}</Text>}
    {card.photos.map((bytes,i)=><Image key={i} accessible accessibilityRole={Platform.OS==='web'?undefined:'image'} accessibilityLabel={card.photoLabel+' '+(i+1)} source={{uri:jpegUri(bytes)}} resizeMode="contain" style={{width:'100%',height:218}}/>)}
  </View>;
}

export function JournalTools({page,today,history,exit,revoke,scrollUp}:Props){
  const {prefs,isBlocked,activeTab}=useHolySic(),u=useUi();
  const vi=prefs.language==='vi',say=(v:string,e:string)=>vi?v:e;
  const aiEnabled=useAiDjEntries();
  const canAsk=aiEnabled&&journalDjAvailable();
  const {day,saved}=page,hasPlays=!!history?.plays.get(day)?.length;
  const [mode,setMode]=useState<Mode>('menu'),[busy,setBusy]=useState(false);
  const [notice,setNotice]=useState(''),[preview,setPreview]=useState<Preview>(),[items,setItems]=useState<ImportDay[]>();
  const [fields,setFields]=useState<DayFields>({listening:hasPlays,note:false,mood:false,pictures:false});
  const [from,setFrom]=useState(day),[through,setThrough]=useState(day),[include,setInclude]=useState(false);
  const [restoredDay,setRestoredDay]=useState(day);
  const back=useRef<View>(null),state=useRef({live:true,revoked:false,locked:false,applied:0,blocked:isBlocked}).current;
  // Mount-scoped lease: once revoked, no pending reader, restore or share callback
  // can revive the frozen page. Reopening creates a different lease and fresh page.
  const current=()=>state.live&&!state.revoked;
  function invalidate(){
    if(!current())return;
    state.revoked=true;
    revoke();
  }
  const listening=mode==='page'&&fields.listening;
  const visibleStats=listening&&history?JSON.stringify(listeningLines(history,day,vi)):'';
  const observed=useRef(visibleStats);
  useLayoutEffect(()=>{
    if(activeTab!=='library'||(listening&&(state.blocked!==isBlocked||
      (observed.current!==''&&observed.current!==visibleStats))))invalidate();
    observed.current=visibleStats;state.blocked=isBlocked;
  },[activeTab,listening,visibleStats,isBlocked]);
  const top=()=>{scrollUp();requestAnimationFrame(()=>focusJournal(back.current));};
  useLayoutEffect(()=>{
    state.live=true;
    const changed=(e:StorageEvent)=>{
      if(!e.key||e.key.startsWith(JOURNAL_PREFIX))return invalidate();
      if(!listening)return;
      if(e.key==='@holysic/history_v1')return invalidate();
      if(e.key==='@holysic/preferences_v1'){
        try{
          const policy=(raw:string|null)=>JSON.stringify(JSON.parse(raw??'{}').blacklist);
          if(policy(e.oldValue)!==policy(e.newValue))invalidate();
        }catch{invalidate();}
      }
    };
    if(Platform.OS==='web')window.addEventListener('storage',changed);
    return ()=>{state.live=false;if(Platform.OS==='web')window.removeEventListener('storage',changed);};
  },[listening]);
  useEffect(top,[mode,!!preview,!!items]);
  useLayoutEffect(()=>{if(mode==='dj'&&!canAsk)setMode('menu');},[mode,canAsk]);
  function nav(next:Mode){
    if(state.locked)return;
    setNotice('');setMode(next);setPreview(undefined);setItems(undefined);
    setFields({listening:hasPlays,note:false,mood:false,pictures:false});setInclude(false);
  }
  function goBack(){
    if(state.locked)return;
    if(preview){setPreview(undefined);setNotice('');}
    else if(mode!=='menu')nav('menu');
    else exit(restoredDay);
  }
  async function work(run:()=>Promise<void>){
    if(state.locked||!current())return;
    state.locked=true;setBusy(true);setNotice('');state.applied=0;
    try{await run();}
    catch(e){
      if(!current())return;
      const error=e instanceof Error?e.message:'';
      if(error==='archive_changed'||error==='journal_conflict'||error==='replay_source_unavailable')return invalidate();
      let text=error==='archive_size'?say('Tệp vượt 32 MiB. Chọn ít ngày hơn hoặc bỏ ảnh.','File exceeds 32 MiB. Use fewer dates or exclude photos.'):
        error==='archive_range'?say('Kiểm tra khoảng ngày YYYY-MM-DD.','Check dates (YYYY-MM-DD).'):
        error==='archive_empty'?say('Không có nội dung nào được chọn.','Nothing selected.'):
        mode==='restore'?say('Không nhập được. Kiểm tra bản sao và dung lượng trống.','Couldn’t import. Check the file and free space.'):
        error.startsWith('photo_')?say('Không đọc được ảnh. Thử lại hoặc bỏ chọn ảnh.','Couldn’t read a photo. Retry or deselect photos.'):
        say('Không tạo được tệp. Hãy thử lại.','Couldn’t create the file. Try again.');
      if(state.applied)text=say('Đã nhập '+state.applied+' ngày. ','Imported '+state.applied+' days. ')+text;
      setNotice(text);setItems(undefined);setPreview(undefined);top();
    }finally{state.locked=false;if(current())setBusy(false);}
  }
  async function finalCheck(pages:JournalPage[],card?:DayCard){
    if(!current())throw Error('archive_changed');
    await assertFresh(pages);
    const source=card&&fields.listening?await readStoredReplaySource():undefined;
    return ()=>{
      if(!current())throw Error('archive_changed');
      assertAtPublication(pages);
      if(source&&card){
        const now=replaySourceAtCommit(source);
        const fresh=listeningCalendar(now.history,t=>now.blocked(t)||state.blocked(t),Date.now(),day);
        if(JSON.stringify(listeningLines(fresh,day,vi))!==JSON.stringify(card.stats))throw Error('archive_changed');
      }
    };
  }
  async function dayPreview(){
    const card=await prepareCard(day,saved,history,fields,vi,photos.read);
    const payload=renderCard(card);
    (await finalCheck([page],card))();
    setPreview({pages:[page],card,payload,detail:say('Trang này · HTML','This day · HTML')});
  }
  async function backup(){
    const pages=(await pagesBetween(from,through)).filter(x=>x.saved);
    const file=await buildArchive(pages,photos.read,include);
    if(!file.count)throw Error('archive_empty');
    const detail=say(file.count+' ngày · '+file.photos+' ảnh',file.count+' days · '+file.photos+' photos')+
      (file.skipped?say(' · bỏ '+file.skipped+' ngày chỉ có ảnh',' · '+file.skipped+' photo-only days skipped'):'');
    (await finalCheck(pages))();
    setPreview({pages,detail,payload:file.data});
  }
  async function sendFile(){
    if(!preview)return;
    await offerJournalFile(preview.payload,day,preview.card?'html':'json',async()=>{
      if(preview.card?.photos.length){
        const card=await prepareCard(day,saved,history,fields,vi,photos.read);
        if(JSON.stringify(card.photos)!==JSON.stringify(preview.card.photos))throw Error('archive_changed');
      }
      return finalCheck(preview.pages,preview.card);
    });
    if(!current())return;
    setPreview(undefined);setMode('menu');setInclude(false);setFields({listening:hasPlays,note:false,mood:false,pictures:false});
    setNotice(Platform.OS==='web'?say('Đã yêu cầu tải tệp.','Download requested.'):say('Đã đóng bảng chia sẻ.','Share sheet closed.'));
  }
  async function apply(){
    if(!items)return;
    await applyImport(items,current,n=>{state.applied=n;});
    if(!current())return;
    setRestoredDay(items.find(x=>x.choice!=='keep')?.before.day??day);
    setItems(undefined);setMode('menu');
    setNotice(say('Đã nhập '+state.applied+' ngày.','Imported '+state.applied+' days.'));
  }
  const label={dj:canAsk?say('Gửi cho DJ','Send to the DJ'):'',menu:say('Nhật ký','Journal'),page:say('Xuất một ngày','Export a day'),
    backup:say('Bản sao riêng','Private backup'),restore:say('Nhập bản sao','Import backup')};
  const body={color:u.text,fontSize:16},quiet={color:u.text2,fontSize:14};
  const option=(id:string,name:string,checked:boolean,toggle:()=>void)=>
    <Tap feedback="opacity" accessibilityRole="checkbox" testID={id} accessibilityLabel={name} accessibilityState={{checked}}
      aria-checked={checked} disabled={busy} onPress={toggle} style={{flexDirection:'row',gap:12,alignItems:'center',
        minHeight:48,borderBottomColor:u.border,borderBottomWidth:1}}>
      <Text style={[body,{flex:1}]}>{name}</Text>
      <Text style={{color:u.text,fontSize:21}}>{checked?'☑':'☐'}</Text>
    </Tap>;
  const field=(key:keyof DayFields,title:string)=>option('journal-export-'+key,title,fields[key],()=>setFields({...fields,[key]:!fields[key]}));
  return <View style={{gap:12}} testID="journal-tools-panel">
    <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
      <Action id="journal-tools-back" ref={back} icon="chevron-back" label={say('Quay lại','Back')} disabled={busy} run={goBack}/>
      <Text accessibilityRole="header" style={[body,{fontSize:20,fontWeight:'600',flex:1}]}>
        {preview?say('Xem trước','Preview'):label[mode]}</Text>
    </View>
    {!!notice&&<Text testID="journal-tools-status" accessibilityLiveRegion="polite" style={body}>{notice}</Text>}
    {busy&&<Text style={quiet} accessibilityLiveRegion="polite">{say('Đang xử lý…','Working…')}</Text>}
    {mode==='dj'?canAsk&&<JournalDj page={page} current={current} scrollUp={scrollUp}/>:preview?<View style={{gap:12}} testID="journal-file-preview">
      {preview.card?<Card card={preview.card}/>:<>
        <Text style={body}>{from} → {through}</Text>
        <Text style={quiet}>{say('Có chữ và cảm xúc đã lưu. Không có lịch sử nghe hay nháp. Tệp JSON không mã hóa.',
          'Includes saved notes and moods. No listening history or drafts. JSON file is not encrypted.')}</Text>
      </>}
      <Text style={body}>{preview.detail} · {byteSize(preview.payload).toLocaleString(vi?'vi-VN':'en-US')} bytes</Text>
      <Text style={quiet}>{say('Bạn tự quản lý các bản đã xuất. Xóa trong ứng dụng không xóa bản bên ngoài.',
        'You control exported copies. Deleting here won’t remove them.')}</Text>
      <Action id="journal-file-send" main disabled={busy} label={Platform.OS==='web'?say('Tải tệp','Download file'):
        say('Mở bảng chia sẻ','Open share sheet')} run={()=>void work(sendFile)}/>
    </View>:mode==='menu'?<>
      {(hasPlays||saved)&&<Action id="journal-export" label={say('Xuất trang · ','Export day · ')+day} disabled={busy} run={()=>nav('page')}/>}
      {canAsk&&(hasPlays||!!saved?.text.trim())&&<Action id="journal-dj" label={label.dj} disabled={busy}
        run={()=>void withAiDjEntry(()=>{if(current())nav('dj');})}/>}
      <Action id="journal-backup" label={say('Sao lưu riêng nhật ký','Back up journal separately')} disabled={busy} run={()=>nav('backup')}/>
      <Action id="journal-restore" label={label.restore} disabled={busy} run={()=>nav('restore')}/>
      <Text style={quiet}>{say('Nhật ký không có trong bản sao thư viện. Chỉ bạn mới có thể xuất riêng phần đã lưu.',
        'Library backups exclude this journal. Export saved entries separately when you choose.')}</Text>
    </>:mode==='restore'?items?<JournalImport items={items} vi={vi} busy={busy} top={top} apply={()=>void work(apply)}
      select={(i,choice)=>setItems(items.map((item,j)=>j===i?{...item,choice}:item))}/>:<>
      <Text style={body}>{say('Chọn bản sao nhật ký (.json) để xem trước. Không tự thay thế ngày đã có.',
        'Choose a journal backup (.json) to preview. Existing days are never automatically replaced.')}</Text>
      <Action id="journal-import-file" main disabled={busy} label={say('Chọn tệp','Choose file')}
        run={()=>void work(async()=>{const rows=await readImport(current);if(current())setItems(rows);})}/>
    </>:mode==='page'?<>
      <Text style={body}>{dayTitle(day,vi)}</Text>
      {hasPlays&&field('listening',say('Tóm tắt nghe','Listening summary'))}
      {!!saved?.mood&&field('mood',say('Cảm xúc','Mood'))}
      {!!saved?.text&&field('note',say('Ghi chú đã lưu','Saved note'))}
      {!!saved?.photos.length&&field('pictures',say('Ảnh đã lưu','Saved photos'))}
      <Text style={quiet}>{say('Không bao gồm bản nháp.','Drafts are never included.')}</Text>
      <Action id="journal-export-preview" main label={say('Xem trước','Preview')} disabled={busy||!Object.values(fields).some(Boolean)}
        run={()=>void work(dayPreview)}/>
    </>:<>
      <Text style={body}>{say('Chỉ sao lưu chữ và cảm xúc đã lưu trong khoảng này. Nháp không được xuất.',
        'Back up saved notes and moods in this range. Drafts are never exported.')}</Text>
      {(['from','through'] as const).map(k=><View key={k} style={{gap:5}}>
        <Text style={quiet}>{k==='from'?say('Từ ngày','From'):say('Đến ngày','Through')}</Text>
        <TextInput testID={'journal-'+k} accessibilityLabel={k==='from'?say('Từ ngày','From'):say('Đến ngày','Through')}
          autoCorrect={false} placeholder="YYYY-MM-DD" value={k==='from'?from:through} editable={!busy}
          onChangeText={k==='from'?setFrom:setThrough} style={[body,{minHeight:46,padding:10,backgroundColor:u.field,borderRadius:12}]}/>
      </View>)}
      <Action id="journal-all-days" label={say('Tất cả các ngày','All days')} disabled={busy}
        run={()=>void work(async()=>{
          const all=(await pagesBetween('1000-01-01',today)).filter(p=>p.saved);
          if(!all.length)throw Error('archive_empty');
          setFrom(all[0].day);setThrough(all[all.length-1].day);
        })}/>
      {option('journal-backup-pictures',say('Kèm ảnh riêng','Include private photos'),include,()=>setInclude(!include))}
      <Action id="journal-backup-preview" main disabled={busy} label={say('Xem kích thước và nội dung','Review contents and size')}
        run={()=>void work(backup)}/>
    </>}
  </View>;
}
