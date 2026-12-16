import {SceneArrival} from '../motion/SceneArrival';
import {Ionicons} from '@expo/vector-icons';
import React,{useMemo,useRef,useState} from 'react';
import {Platform,ScrollView,Text,TextInput,View,useColorScheme,useWindowDimensions} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';
import type {Track} from '../../types/music';
import {extractArtworkColors} from '../../services/artwork/artworkColors';
import {deviceArtwork} from '../../services/audio/devicePlayback';
import {StorageService} from '../../services/storage/storageService';
import {useSpaces,useSpaceHold,withCurrentSpaces} from '../../services/spaces/runtime';
import {activePack,THEME_PACKS,type ThemePack} from '../../services/ui/appearance';
import {appendStyle,applyStyle,choices,fitInk,legible,packVisual,portable,readBook,readVisual,isCurrentStyle,removeOwned,styleFontFallback,styleName,
  signatureColors,signaturePatch,signatures,undoStyle,uniqueName,visualOf,
  type Book,type Owned,type StylePatch,type Visual} from '../../services/ui/signature';
import {importStyle,shareStyle} from '../../services/ui/styleTransfer';
import {resolveFontFamily} from '../../constants/theme';
import {DARK_UI,LIGHT_UI,resolveScheme,T as UI,themedSheet,type UiScheme} from '../../theme/ui';
import {resolveBackdropColor} from '../ambient/AppBackdrop';
import {SheetModal} from '../ui/SheetModal';
import {Tap} from '../ui/Tap';
import {LookPreview} from './LookPreview';

type Choice = {id:string;name:string;visual:Visual; legacy?:ThemePack};
const catalog=(vi:boolean):Choice[]=>[
  ...THEME_PACKS.map(pk=>({id:pk.id,name:vi?pk.vi:pk.en,visual:packVisual(pk),legacy:pk})),...signatures
];
const message=(code:string,vi:boolean)=>{
  const reasons:Record<string,[string,string]>={
    extension:['Chọn tệp .holysic-style.json.','Choose a .holysic-style.json file.'],
    size:['Tệp vượt quá 64 KiB.','File larger than 64 KiB.'],
    duplicate:['Tệp có khóa trùng.','Duplicate field in file.'],
    format:['Tệp không đúng định dạng.','Invalid style file.'],
    name:['Tên cần 1–48 ký tự, không dùng đường dẫn.','Use 1–48 characters, without paths.'],
    version:['Chưa hỗ trợ phiên bản tệp này.','Unsupported style version.'],
    field:['Tệp chứa trường không được phép.','File contains a disallowed field.'],
    value:['Giá trị không được hỗ trợ.','Unsupported option.'],
    percent:['Mức màu bìa phải là số nguyên 0–100.','Use an integer from 0 to 100.'],
    colour:['Màu cần đủ sáu chữ số, ví dụ #0B1525.','Use six-digit colours, e.g. #0B1525.'],
    contrast:['Chữ khó đọc trên nền này.','Text is difficult to read on this background.'],
    share:['Không thể mở chia sẻ.','Could not open sharing.'],
    changed:['Chưa lưu được. Hãy thử lại hoặc mở lại để xem thay đổi mới.','Not saved. Retry or reopen to review newer changes.'],
  };
  return (reasons[code]??reasons.format)[vi?0:1];
};
function decode(raw:string){try{return readBook(raw)}catch{return undefined}}
function currentChoice(p:ReturnType<typeof useHolySic>['rawPrefs'],all:Choice[],book:Book){
  const sig=readVisual(p.signatureVisual);
  if(!sig)return all.find(s=>s.id===activePack(p)?.id);
  const recent=all.find(s=>s.id===book.recent[0]);
  const same=(s:Choice)=>!s.legacy&&isCurrentStyle(p,s.visual);
  return recent&&same(recent)?recent:all.find(same);
}
// A listener can change colours and type without ever choosing a preset.
// Start with that global design, not Halo Noir, a sampled cover, or an active Space.
function customVisual(p:ReturnType<typeof useHolySic>['rawPrefs'],scheme:UiScheme):Visual {
  const saved=readVisual(p.signatureVisual);
  // Global font/colour edits can supersede the values in a Signature.
  // Project these into the custom copy only; don't rewrite the source file.
  if(saved)return {...saved,scheme:p.themeMode,body:p.fontStyle,
    title:p.headingFont==='serif'?'serif':saved.title&&saved.title!=='serif'?saved.title:p.fontStyle,
    accent:/^#[\da-f]{6}$/i.test(p.accentColor)?fitInk(p.accentColor,saved.background):saved.accent};
  const base=scheme==='light'?LIGHT_UI:DARK_UI;
  const background=p.pureBlack?(scheme==='dark'?'#000000':base.bg)
    :p.appBackdrop==='color'?resolveBackdropColor(p.appBgColor,scheme)??base.bg:base.bg;
  const accent=/^#[\da-f]{6}$/i.test(p.accentColor)?p.accentColor:'#E9C98B';
  return {scheme:p.themeMode,background,foreground:fitInk(base.text,background),accent:fitInk(accent,background),
    coverPercent:p.appBackdrop==='artwork'&&!p.pureBlack?100:0,body:p.fontStyle,
    title:p.headingFont==='serif'?'serif':p.fontStyle};
}
function useStyling(){
  const {rawPrefs:p,palette,showToast,saveAppearance}=useHolySic();
  const vi=p.language==='vi',t=(v:string,e:string)=>vi?v:e;
  const book=useMemo(()=>decode(p.signatureStyles),[p.signatureStyles]);
  const all=useMemo(()=>[...catalog(vi),...book?.items??[]],[vi,book]);
  const current=book && currentChoice(p,all,book);
  const writing=useRef(false);
  const [saving,setSaving]=useState(false);
  const write=async(next:Book,patch:StylePatch={},append?:{item:Owned;onConflict:(suggestion:string)=>void})=>{
    if(!book || writing.current)return false;
    writing.current=true;
    setSaving(true);
    const commit=async()=>{
      const expect={signatureStyles:p.signatureStyles};
      for(const k of Object.keys(patch) as (keyof StylePatch)[])Object.assign(expect,{[k]:p[k]});
      if(append){
        // Never carry over a stale shelf/undo record on a second import.
        // Destructive operations still require the precise original revision.
        const latest=await StorageService.readSetupPrefs();
        if(!latest)return false;
        const live=readBook(latest.signatureStyles);
        const result=appendStyle(live,append.item,catalog(vi).map(item=>item.name));
        if(!result.next){append.onConflict(result.suggestion);return false;}
        next=result.next;
        expect.signatureStyles=latest.signatureStyles;
      }
      return saveAppearance({...patch,signatureStyles:JSON.stringify({...next,revision:next.revision+1})},undefined,expect);
    };
    try {
      const locks=Platform.OS==='web'&&typeof navigator!=='undefined'?navigator.locks:undefined;
      return locks?.request ? await locks.request('holysic.signature.styles',commit) : await commit();
    }catch{return false}finally{writing.current=false;setSaving(false)}
  };
  const undo=async()=>{
    if(!book)return;
    const plan=undoStyle(p,book);
    if(!plan||!Object.keys(plan.patch).length){
      showToast(t('Các mục này đã được chỉnh sau đó.','All fields were edited later.'));return;
    }
    const ok=await write(plan.book,plan.patch);
    showToast(!ok?message('changed',vi):plan.skipped.length
      ?plan.skipped.some(k=>k==='headingFont'||k==='fontStyle')?t('Đã giữ thay đổi chữ mới hơn.','Kept your newer font.')
        :t('Đã giữ các chỉnh sửa mới hơn.','Kept newer edits.')
      :t('Đã hoàn tác phong cách.','Style restored.'));
  };
  return {p,vi,t,book,all,current,palette,saving,write,undo};
}

export function SignatureEntry({onLyrics}:{onLyrics:()=>void}){
  const {t,book,current,palette,saving,undo}=useStyling();
  const [open,setOpen]=useState(false);
  const launch=useRef<View>(null);
  const close=()=>{setOpen(false);requestAnimationFrame(()=>launch.current?.focus())};
  return <View style={{marginTop:8,marginBottom:8}}>
    <Tap ref={launch} accessibilityRole="button" accessibilityLabel={t('Phong cách','Styles')}
      onPress={()=>setOpen(true)} style={styles.entry}>
      <View style={{flex:1,gap:5}}>
        <Text style={styles.head}>{t('Phong cách','Styles')}</Text>
        <Text style={styles.note}>{current?.name??t('Tùy chỉnh','Custom')} · {t('Xem thử & tinh chỉnh','Preview & fine-tune')}</Text>
      </View>
      <View style={[styles.swatch,{backgroundColor:current?.visual.background??UI.bg}]}>
        <Text style={{color:current?.visual.accent??palette.accent,fontSize:18,fontWeight:'700'}}>Aa</Text>
      </View>
      <Ionicons name="chevron-forward" color={UI.text2} size={18}/>
    </Tap>
    {!!book?.undo && <Tap accessibilityRole="button" disabled={saving} onPress={undo} style={styles.undo}>
      <Text style={[styles.label,{color:fitInk(palette.accent,UI.bg)}]}>{t('Hoàn tác phong cách','Undo style')}</Text>
    </Tap>}
    {open && <Studio onClose={close} onLyrics={()=>{setOpen(false);setTimeout(onLyrics,Platform.OS==='ios'?420:0)}}/>}
  </View>;
}

type Section='colour'|'font'|'surface'|'feedback';
const optionLabels:Record<string,string>={
  light:'Sáng',dark:'Tối',auto:'Hệ thống',system:'Hệ thống',inter:'Inter',rounded:'Bo tròn',mono:'Đơn cách',serif:'Serif',
  regular:'Vừa',compact:'Gọn',roomy:'Rộng',small:'Nhỏ',medium:'Vừa',large:'Lớn',solid:'Đục',soft:'Êm',clear:'Trong',
  still:'Tĩnh',quick:'Nhanh',off:'Tắt',subtle:'Nhẹ',full:'Đầy đủ'
};
function Studio({onClose,onLyrics}:{onClose:()=>void;onLyrics:()=>void}){
  const {p,vi,t,book,all,current,palette,saving,write}=useStyling();
  const {ambient,currentTrack,likedTracks,downloads,history,perfSaver,showToast}=useHolySic();
  const {width,height,fontScale}=useWindowDimensions();
  const spaces=useSpaces();
  const space=spaces.result.item;
  useSpaceHold();
  const [samples]=useState(()=>{
    const found=new Map<string,Track>();
    for(const s of [currentTrack,...likedTracks.slice(0,15),...Object.values(downloads).slice(0,15).map(d=>d.track),
        ...history.slice(0,10).map(e=>e.track)]){
      if(!s)continue;
      const key=s.source+':'+s.id;
      if(!found.has(key))found.set(key,{...s,artworkUrl:deviceArtwork(s,downloads[s.id]?.artworkLocalUri)});
    }
    return [...found.values()];
  });
  const [sample,setSample]=useState(0);
  // Only the local artwork vetted above. No network request, player change or captured tint.
  const uri=samples[sample]?.artworkUrl;
  const [tint,setTint]=useState<{uri:string;color?:string}>();
  React.useEffect(()=>{
    if(!uri || !/^(file:\/\/\/|blob:|data:image\/(?:png|jpe?g|webp);base64,)/i.test(uri))return;
    let valid=true;
    void extractArtworkColors(uri).then(colors=>{if(valid)setTint({uri,color:colors?.primary})}).catch(()=>{});
    return ()=>{valid=false};
  },[uri]);
  const cover=tint?.uri===uri?tint?.color:undefined;
  const [scene,setScene]=useState<'home'|'player'|'lyrics'>('home');
  const [mine,setMine]=useState(!!current?.id.startsWith('own-'));
  const [expanded,setExpanded]=useState(false);
  const [more,setMore]=useState(false);
  const [large,setLarge]=useState(false);
  const scheme=resolveScheme(p.themeMode,useColorScheme());
  const [selected,select]=useState<Choice>(()=>current??{id:'',name:t('Tùy chỉnh','Custom'),visual:customVisual(p,scheme)});
  const [draft,setDraft]=useState(selected.visual);
  const [section,setSection]=useState<Section|'none'|'menu'>('none');
  const [manage,setManage]=useState<'copy'|'rename'|'delete'|'update'|'import'|'export'>();
  const [name,setName]=useState('');
  const priorSelection=useRef(selected);
  const [leave,setLeave]=useState<'close'|'lyrics'|Choice>();
  const [notice,setNotice]=useState('');
  const [progress,setProgress]=useState(false);
  const [fallback,setFallback]=useState(false);
  const [applyToBase,setApplyToBase]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  const scroll=useRef<ScrollView>(null);
  const owned=book?.items.find(s=>s.id===selected.id);
  const linked=owned?spaces.book.items.filter(s=>s.visual.signatureId===owned.id):[];
  const masked=space&&(space.visual.tone||space.visual.signatureId||'signatureSnapshot' in space.visual);
  const reduced=ambient.reduceMotion||ambient.lowPower||perfSaver.active;
  const busy=saving||progress;
  const changed=JSON.stringify(selected.visual)!==JSON.stringify(draft);
  const dirty=changed||!!manage;
  const legacy=selected.legacy&&!changed?selected.legacy:undefined;
  const data=useMemo(()=>{
    try{
      const value=visualOf(draft);
      if(!legacy&&!legible(value))return {value,error:message('contrast',vi)};
      return {value,error:''};
    }catch(e){return {value:undefined,error:message((e as Error).message,vi)}}
  },[draft,legacy,vi]);
  const same=!changed&&selected.id===(current?.id??'');
  // Renaming, deleting and sharing never activate a font. Do not block them
  // behind an unrelated consent or prompt again on a look already in use.
  // Changing only movement on the active look does not install a font.
  // Keep the warning for imports, copies and actual typeface changes.
  const currentType=!manage && selected.id===(current?.id??'') &&
    selected.visual.body===draft.body && selected.visual.title===draft.title;
  const needsFont=!legacy&&!same&&!currentType&&styleFontFallback(draft)&&
    manage!=='export'&&manage!=='rename'&&manage!=='delete';
  const groups=[t('Màu','Colour'),(draft.body||draft.title)&&t('Chữ','Type'),
    (draft.radius||draft.glass||draft.density)&&t('Bề mặt','Surfaces'),(draft.transition||draft.vibration)&&t('Phản hồi','Feedback')].filter(Boolean);
  const canApply=!!book && !data.error && (!needsFont || fallback) && !busy;
  // A partial hex entry or low-contrast change must not flash the current theme
  // over the sample or reset a previous valid adjustment.
  const lastValid=useRef(selected.visual);
  React.useEffect(()=>{if(data.value&&!data.error)lastValid.current=data.value},[data]);
  const preview=data.value&&!data.error?data.value:lastValid.current;
  const patch=legacy?{...legacy.patch,signatureVisual:''}:same||!legible(preview)?undefined:signaturePatch(preview,p);
  // Legacy gradients, private backdrops and media never travel with the file.
  // Show the actual portable projection before creating a copy or sharing it.
  const projecting=manage==='copy'||manage==='export';
  const show={...p,...(projecting&&legible(preview)?signaturePatch(preview,p):patch)};
  const ink=fitInk(palette.accent,UI.bg);
  const stacked=large||fontScale>1.25;
  const naming=manage==='copy'||manage==='rename'||manage==='import';
  let nameError='',resolvedName='',collision=false;
  if(naming){
    try{
      const typed=styleName(name);
      resolvedName=uniqueName(typed,all.filter(s=>manage!=='rename'||s.id!==owned?.id).map(s=>s.name));
      collision=resolvedName!==typed;
    }catch{nameError=message('name',vi)}
  }
  const visual=signatureColors(preview,false,cover);
  const list=mine?book?.items??[]:all.filter(o=>!o.id.startsWith('own-'));
  const compact=[...new Set([current,...(book?.recent??[]).map(id=>list.find(s=>s.id===id)),
    ...signatures,list[0]].filter((x):x is Choice=>!!x&&list.some(s=>s.id===x.id)))].filter((s,i,a)=>a.findIndex(x=>x.id===s.id)===i).slice(0,3);
  // Do not move the selected tile under the listener's finger.
  const options=expanded||mine?list:compact.some(o=>o.id===selected.id)||!list.includes(selected)?
    compact:[...compact.slice(0,2),selected];
  const goTop=()=>requestAnimationFrame(()=>scroll.current?.scrollTo({y:0,animated:!reduced}));
  const load=(s:Choice)=>{
    lastValid.current=s.visual;
    select(s);setDraft(s.visual);setSection('none');setManage(undefined);setMore(false);
    setError('');setNotice('');setFallback(false);setApplyToBase(false);setLeave(undefined);goTop();
  };
  const go=(target:'close'|'lyrics'|Choice,discard=false)=>{
    if(busy)return;
    if(dirty&&!discard){setLeave(target);goTop();return;}
    if(target==='close')onClose();
    else if(target==='lyrics')onLyrics();
    else load(target);
  };
  const edit=(delta:Partial<Visual>)=>{
    if(busy)return;
    setDraft({...draft,...delta});setNotice('');setError('');setApplyToBase(false);
    if(('title' in delta&&delta.title!==draft.title)||('body' in delta&&delta.body!==draft.body))setFallback(false);
  };
  const button=(label:string,fn:()=>void,on=false,disabled=false,primary=false)=>(
    <Tap key={label} accessibilityRole="button" accessibilityLabel={label} disabled={disabled||busy}
      accessibilityState={{selected:on,disabled:disabled||busy}} onPress={fn}
      style={[styles.action,on&&{borderColor:ink},primary&&{backgroundColor:palette.accent,minHeight:50},
        (disabled||busy)&&{opacity:.58}]}>
      <Text style={[styles.label,{color:primary?fitInk(palette.onAccent,palette.accent):on?ink:UI.text}]}>{on?'✓ ':''}{label}</Text>
    </Tap>
  );
  const row=(label:string,icon:React.ComponentProps<typeof Ionicons>['name'],fn:()=>void,disabled=false,danger=false)=>(
    <Tap accessibilityRole="button" accessibilityLabel={label} disabled={disabled||busy} feedback="opacity"
      style={[styles.row,styles.line,(disabled||busy)&&{opacity:.58}]} onPress={fn}>
      <Ionicons name={icon} color={danger?UI.danger:UI.text2} size={20}/>
      <Text style={[styles.copy,{flex:1},danger&&{color:UI.danger}]}>{label}</Text>
      <Ionicons name="chevron-forward" color={UI.text2} size={16}/>
    </Tap>);
  const segment=(key:keyof typeof choices,label:string)=>(
    <View key={key} style={{gap:5}}><Text style={styles.note}>{label}</Text>
      <View style={styles.wrap}>{choices[key].map(v=>button(vi?
        key==='glass'&&v==='soft'?'Nhẹ':optionLabels[v]:v[0].toUpperCase()+v.slice(1),
        ()=>edit({[key]:v}),draft[key]===v))}</View>
    </View>);
  const color=(key:'background'|'foreground'|'accent'|'secondary',label:string)=>(
    <View key={key} style={styles.colorRow}><Text style={styles.copy}>{label}</Text>
      <TextInput style={styles.input} editable={!busy} accessibilityLabel={label} value={draft[key]??''}
        autoCapitalize="characters" autoCorrect={false} placeholder="#RRGGBB" placeholderTextColor={UI.text3}
        onChangeText={v=>edit({[key]:key==='secondary'&&!v?undefined:v})}/>
    </View>);
  const apply=async()=>{
    if(!book||!patch||!canApply||manage||same)return;
    if(masked&&!applyToBase){setApplyToBase(true);return;}
    const plan=applyStyle(p,book,selected.id,patch);
    if(!plan){onClose();return;}
    if(!await write(plan.book,plan.patch)){setError(message('changed',vi));return;}
    showToast(t('Đã áp dụng phong cách.','Style applied.'));
    onClose();
  };
  const store=async()=>{
    if(!book||!manage||busy||nameError)return;
    if(!canApply && manage!=='delete' && manage!=='rename')return;
    try{
      let items=book.items, target:Owned|undefined;
      let removed:Book|undefined;
      if(manage==='delete'){
        removed=removeOwned(book,selected.id,new Set(spaces.book.items.map(s=>s.visual.signatureId??'')));
      }else if(owned && (manage==='rename'||manage==='update')){
        const newName=manage==='rename'?resolvedName:owned.name;
        const saved={id:owned.id,...portable(newName,manage==='update'?draft:owned.visual)};
        target=saved;items=items.map(x=>x.id===owned.id?saved:x);
      }else if(manage==='copy'||manage==='import'){
        target={id:'own-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),...portable(resolvedName,draft)};
      }else return;
      const next=removed??{...book,items};
      let suggestion='';
      const append=(manage==='copy'||manage==='import')&&target
        ?{item:target,onConflict:(s:string)=>{suggestion=s}}:undefined;
      const ok=manage==='delete'||manage==='update'?
        await withCurrentSpaces(spaces.book,()=>write(next)):await write(next,{},append);
      if(suggestion){
        setName(suggestion);
        setError(t('Tên vừa được dùng. Xem lại tên gợi ý rồi lưu.','That name was just taken. Review the suggested name and save again.'));
        return;
      }
      if(!ok){setError(message('changed',vi));return}
      load(target??all[0]);setMine(!!target);
      if(append&&fallback)setFallback(true);
      setNotice(manage==='update'&&linked.length?t('Đã cập nhật các Không gian liên kết.','Linked spaces updated.'):
        target?t('Đã lưu mẫu. Giao diện chưa đổi.','Saved. Appearance unchanged.'):
        t('Đã xóa mẫu. Giao diện đang dùng vẫn được giữ.','Removed. Current appearance retained.'));
    }catch(e){setError(message((e as Error).message,vi))}
  };
  const transfer=async(receive:boolean)=>{
    if(lock.current||busy)return;
    lock.current=true;setProgress(true);setError('');setNotice('');
    try{
      if(receive){
        const item=await importStyle();
        if(!item)return;
        if(!legible(item.visual)){setError(message('contrast',vi));return}
        priorSelection.current=selected;
        load({...item,id:'incoming'});setManage('import');setName(uniqueName(item.name,all.map(x=>x.name)));
      }else{
        await shareStyle(portable(selected.name,draft));setManage(undefined);
      }
    }catch(e){setError(message((e as Error).message,vi))}
    finally{lock.current=false;setProgress(false)}
  };
  const open=(op:typeof manage)=>{
    setError('');setNotice('');setManage(op);goTop();
    if(op==='copy')setName(uniqueName(selected.name,all.map(x=>x.name)));
    if(op==='rename')setName(selected.name);
  };
  return <SheetModal visible onClose={()=>leave?setLeave(undefined):go('close')} title={t('Phong cách','Styles')}
    closeLabel={t('Đóng','Close')} canGestureClose={()=>!busy}>
    <ScrollView ref={scroll} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled"
      contentContainerStyle={{paddingHorizontal:16,gap:14,paddingTop:12,paddingBottom:72}}>
      {!book?<Text accessibilityRole="alert" style={styles.copy}>{t('Chưa đọc được mẫu. Dữ liệu cũ vẫn còn.','Cannot read styles. Stored data left untouched.')}</Text>
      :leave?<>
        <Text style={styles.head}>{t('Bỏ thay đổi chưa lưu?','Discard unsaved changes?')}</Text>
        {button(t('Tiếp tục sửa','Keep editing'),()=>setLeave(undefined),false,false,true)}
        {button(t('Bỏ thay đổi','Discard changes'),()=>go(leave,true))}
      </>:<>
        <View style={styles.rail}>
          {(['home','player','lyrics'] as const).map((key,i)=>{
            const label=(vi?['Trang chủ','Trình phát','Lời']:['Home','Player','Lyrics'])[i];
            return <Tap key={key} accessibilityRole="button" accessibilityLabel={label} feedback="opacity"
              accessibilityState={{selected:scene===key}} aria-selected={scene===key} disabled={busy}
              onPress={()=>setScene(key)} style={[styles.tab,scene===key&&styles.tabOn]}>
              <Text style={[styles.label,{fontSize:14},scene!==key&&{color:UI.text2,fontWeight:'400'}]}>{label}</Text>
            </Tap>;
          })}
        </View>
        <View>
          {scene==='lyrics'?<View testID="hs-personal-signature-lyrics"
            style={{backgroundColor:visual.bg,borderRadius:18,padding:20,gap:10,minHeight:154,justifyContent:'center'}}>
            <Text style={{color:visual.sub,fontSize:14}}>{t('Lời mẫu','Sample lyrics')} · 01:28</Text>
            <Text style={{color:visual.text,fontSize:26,fontWeight:'600',fontFamily:resolveFontFamily(preview.body??p.fontStyle)}}>
              {t('Gió khẽ mở cửa đêm','A breeze lets the night in')}</Text>
            <Text style={{color:visual.accent,fontSize:19,fontFamily:resolveFontFamily(preview.body??p.fontStyle)}}>
              {t('Trăng lặng bên thềm','Moonlight on the doorstep')}</Text>
          </View>:<LookPreview prefs={show} scene={scene} track={samples[sample]} cover={cover} compact={width<350||height<500} reduced={reduced}/>}
          <View style={styles.row}>
            <Text accessibilityLiveRegion="polite" style={[styles.note,{flex:1}]}
              onLayout={e=>{if(e.nativeEvent.layout.height>28)setLarge(true)}}>
              {projecting?t('Bản xem trước','Preview'):same?t('Đang dùng','In use'):t('Đang thử','Preview')} · {selected.name}{changed?' *':''}</Text>
            {samples.length>1&&<Tap accessibilityRole="button" accessibilityLabel={t('Đổi bài xem thử','Another sample')}
              onPress={()=>setSample((sample+1)%samples.length)} style={styles.tool} disabled={busy}>
              <Ionicons name="shuffle" color={UI.text} size={21}/>
            </Tap>}
          </View>
          {scene==='lyrics'&&row(t('Chỉnh riêng lời bài hát','Lyrics settings'),'musical-notes-outline',()=>go('lyrics'))}
        </View>
        {perfSaver.active&&<Text style={styles.note}>{t('Đang tạm giảm hiệu ứng để tiết kiệm pin.','Effects reduced temporarily to save power.')}</Text>}
        {!!notice && <Text accessibilityLiveRegion="polite" style={styles.copy}>{notice}</Text>}
        {!manage&&<>
          <View>
            <View style={[styles.row,{flexWrap:'wrap',columnGap:18,rowGap:2}]}>
              {[false,true].map(own=><Tap key={String(own)} accessibilityRole="button" disabled={busy}
                accessibilityState={{selected:mine===own}} aria-selected={mine===own} feedback="opacity"
                onPress={()=>setMine(own)} style={[styles.source,mine===own&&{borderBottomColor:ink}]}>
                <Text style={{fontSize:16,fontWeight:mine===own?'700':'400',color:mine===own?UI.text:UI.text2}}>
                  {own?t('Của tôi','Mine'):t('Có sẵn','Built in')}</Text>
              </Tap>)}
              {!mine&&<Tap accessibilityRole="button" accessibilityState={{expanded}} feedback="opacity"
                accessibilityLabel={expanded?t('Gọn','Fewer'):t('Tất cả','All')} disabled={busy}
                onPress={()=>setExpanded(!expanded)} style={[styles.row,{marginLeft:'auto',gap:3}]}>
                <Text style={styles.note}>{expanded?t('Gọn','Fewer'):t('Tất cả','All')+(stacked?'':' · '+list.length)}</Text>
                <Ionicons name={expanded?'chevron-up':'chevron-down'} color={UI.text2} size={16}/>
              </Tap>}
            </View>
            {mine&&!list.length?<Text style={[styles.note,{paddingVertical:14}]}>
              {t('Bạn chưa có mẫu riêng. Lưu mẫu đang xem hoặc nhập từ tệp.','No saved styles yet. Save this look or import a file.')}</Text>
            :<View style={[styles.wrap,{marginTop:12}]}>
              {options.map(s=>{
                const on=s.id===selected.id;
                return <Tap accessibilityRole="button" key={s.id} accessibilityLabel={s.name}
                  accessibilityState={{selected:on}} aria-selected={on} onPress={()=>go(s)} disabled={busy}
                  style={[styles.tile,{backgroundColor:s.visual.background,borderColor:on?ink:UI.fg(.2)},
                    !expanded&&!mine&&width>=365&&{flexBasis:98}, stacked&&styles.tileStacked]}>
                  <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:10}}>
                    <Text style={{color:fitInk(s.visual.accent,s.visual.background),fontFamily:resolveFontFamily(s.visual.title??'system'),
                      fontSize:24,fontWeight:'500'}}>Aa</Text>
                    {on&&<Ionicons name="checkmark-circle" color={s.visual.accent} size={18}/>}
                  </View>
                  <Text style={{color:fitInk(s.visual.foreground,s.visual.background),maxWidth:'100%',flexShrink:1,
                    fontFamily:resolveFontFamily(s.visual.body??'system'),fontSize:14,fontWeight:'500'}}>{s.name}</Text>
                </Tap>;
              })}
            </View>}
          </View>
          <Tap accessibilityRole="button" accessibilityLabel={t('Tinh chỉnh','Fine-tune')} disabled={busy} feedback="opacity"
            accessibilityState={{expanded:section!=='none'}} style={[styles.row,styles.line]}
            onPress={()=>setSection(section==='none'?'menu':'none')}>
            <Ionicons name="options-outline" color={UI.text2} size={21}/>
            <Text style={[styles.copy,{flex:1}]}>{t('Tinh chỉnh','Fine-tune')}</Text>
            <Ionicons name={section==='none'?'chevron-down':'chevron-up'} color={UI.text2} size={17}/>
          </Tap>
          {section!=='none'&&<>
            <View style={styles.wrap}>{(['colour','font','surface','feedback'] as Section[]).map((s,i)=>
              button((vi?['Màu','Chữ','Bề mặt','Phản hồi']:['Colour','Type','Surfaces','Feedback'])[i],()=>setSection(s),s===section))}</View>
            {section==='colour'&&<>
              {segment('scheme',t('Giao diện','Appearance'))}
              {color('background',t('Nền','Background'))}{color('foreground',t('Chữ trên nền','Foreground'))}
              {color('accent',t('Nhấn chính','Accent'))}{color('secondary',t('Nhấn phụ','Secondary'))}
              <View style={styles.colorRow}><Text style={styles.copy}>{t('Màu bìa (%)','Cover tint (%)')}</Text>
                <TextInput style={styles.input} editable={!busy} keyboardType="number-pad" accessibilityLabel={t('Màu bìa (%)','Cover tint (%)')}
                  value={Number.isNaN(draft.coverPercent)?'':String(draft.coverPercent)}
                  onChangeText={v=>edit({coverPercent:/^\d{1,3}$/.test(v)?Number(v):NaN})}/>
              </View>
            </>}
            {section==='font'&&<>
              {segment('title',t('Tiêu đề','Headings'))}{segment('body',t('Nội dung','Body'))}
              <Text style={{color:UI.text,fontFamily:resolveFontFamily(draft.body??p.fontStyle),fontSize:19}}>Ma má mà mả mã mạ · Night 01:28 ♫ 🌙</Text>
            </>}
            {section==='surface'&&<>{segment('density',t('Mật độ','Density'))}{segment('radius',t('Bo góc','Corners'))}
              {segment('glass',t('Kính','Glass'))}</>}
            {section==='feedback'&&<>{segment('transition',t('Chuyển cảnh','Transition'))}
              <SceneArrival key={show.motionFx} inline id="transition-preview" level={reduced?'off':show.motionFx}>
                <Text style={styles.note}>{reduced
                  ?t('Đang hạn chế chuyển động.','System motion reduction is active.')
                  :show.motionFx==='off'?t('Đổi thẻ và ảnh bìa ngay, không chuyển động.','Tabs and covers change immediately.')
                  :show.motionFx==='low'?t('Đổi thẻ và ảnh bìa bằng một nhịp mờ nhanh.','A short fade between tabs and covers.')
                  :t('Thẻ mới trượt lên, ảnh bìa nhẹ nhàng hiện ra.','Tabs lift in and artwork eases into view.')}</Text>
              </SceneArrival>
              {p.haptics==='off'?<Text style={styles.note}>{t('Rung đã tắt. Mẫu không tự bật lại.','Haptics off. A style cannot enable them.')}</Text>:segment('vibration',t('Rung','Haptics'))}</>}
          </>}
        </>}
        {data.error?<><Text accessibilityRole="alert" style={styles.copy}>{data.error}</Text>
          <Text style={styles.note}>{t('Đang giữ bản xem thử gần nhất.','Showing the last valid preview.')}</Text>
          {data.value&&manage!=='import'&&button(t('Thử màu dễ đọc','Preview readable colours'),()=>edit({
            foreground:fitInk(draft.foreground,draft.background),accent:fitInk(draft.accent,draft.background)}))}
        </>:null}
        {changed&&!manage&&row(t('Bỏ tinh chỉnh','Reset adjustments'),'arrow-undo-outline',()=>load(selected))}
        {needsFont&&<>
          <Text style={styles.note}>{t('Inter hoặc chữ bo tròn có thể dùng phông hệ thống trên thiết bị này.',
            'Inter or rounded text may use system fonts on this device.')}</Text>
          {button(t('Cho phép phông hệ thống nếu thiếu phông','Allow system fallback if font unavailable'),()=>setFallback(!fallback),fallback)}
        </>}
        {masked && space && <Text style={styles.note}>{t('Màu của Không gian vẫn ưu tiên: ','Space colours still take priority: ')}{space.name}</Text>}
        {manage?<>
          {manage==='import' && <Text style={styles.note}>{t('Bao gồm: ','Includes: ')}{groups.join(' · ')}</Text>}
          {manage==='import'&&<Text style={styles.copy}>{t('Xem trước tệp · Chưa áp dụng. Giá trị thiếu dùng cài đặt chung.','File preview · Not applied. Missing values inherit global settings.')}</Text>}
          {naming&&<View style={{gap:7}}>
            <Text style={styles.note}>{t('Tên mẫu','Style name')}</Text>
            <TextInput value={name} editable={!busy} onChangeText={v=>{setName(v);setError('')}} style={[styles.input,{width:'100%'}]}
              accessibilityLabel={t('Tên mẫu','Style name')} autoCorrect={false} maxLength={512}/>
            {collision&&<Text accessibilityLiveRegion="polite" style={styles.note}>
              {t('Tên đã có. Sẽ lưu là: ','Name taken. Will save as: ')}{resolvedName}</Text>}
            {!!nameError&&<Text accessibilityRole="alert" style={styles.copy}>{nameError}</Text>}
            {!!error&&<Text accessibilityRole="alert" style={styles.copy}>{error}</Text>}
          </View>}
          {manage==='delete'&&<Text style={styles.copy}>{t('Chỉ xóa bản lưu, giữ giao diện đang hiển thị.','Only delete the saved copy. The current look stays.')}</Text>}
          {(manage==='update'||manage==='delete')&&linked.length>0&&<Text style={styles.copy}>
            {manage==='delete'?t('Giữ bản chụp hiện tại ở ','Keep a snapshot in '):t('Đổi mẫu cho ','Update style in ')}
            {linked.length}{t(' Không gian: ',' spaces: ')}{linked.map(s=>s.name).join(', ')}
          </Text>}
          {manage==='update'&&!linked.length&&<Text style={styles.copy}>{t('Cập nhật bản lưu, chưa thay đổi giao diện đang dùng.','Update saved copy only. Current look stays unchanged.')}</Text>}
          {manage==='export'&&<Text style={styles.copy}>{t('Chỉ chia sẻ tên và tùy chọn hình thức. Không kèm ảnh, hồ sơ, hiệu ứng nền riêng hay kiểu trình phát.','Only the name and visual settings. No artwork, profile, custom backdrops or player styles.')}</Text>}
          <View style={styles.wrap}>
            {button(t('Hủy','Cancel'),()=>manage==='import'?load(priorSelection.current):open(undefined))}
            {button(manage==='delete'?(linked.length?t('Xóa và giữ bản chụp','Remove and keep snapshot'):t('Xác nhận xóa','Confirm removal')):manage==='export'?t('Chia sẻ tệp','Share file'):
              manage==='import'?t('Lưu bản nhập','Save imported copy'):t('Lưu mẫu','Save style'),
              ()=>manage==='export'?transfer(false):store(),false,!!nameError||(manage!=='delete'&&manage!=='rename'&&!canApply),true)}
          </View>
        </>:<>
          {!same&&button(applyToBase?t('Sửa bản chung','Apply to global settings'):t('Dùng phong cách này','Use this style'),apply,false,!canApply,true)}
          <View>
            {owned&&changed&&row(t('Cập nhật mẫu','Update style'),'checkmark-outline',()=>open('update'),!canApply)}
            {row(t('Lưu thành mẫu','Save as style'),'bookmark-outline',()=>open('copy'),!canApply)}
            <Tap accessibilityRole="button" accessibilityLabel={t('Quản lý mẫu','Manage styles')} disabled={busy}
              accessibilityState={{expanded:more}} style={[styles.row,styles.line]} feedback="opacity" onPress={()=>setMore(!more)}>
              <Ionicons name="ellipsis-horizontal" color={UI.text2} size={20}/>
              <Text style={[styles.copy,{flex:1}]}>{t('Quản lý mẫu','Manage styles')}</Text>
              <Ionicons name={more?'chevron-up':'chevron-down'} color={UI.text2} size={17}/>
            </Tap>
            {more&&<>
              {owned&&!changed&&row(t('Đổi tên','Rename'),'pencil-outline',()=>open('rename'))}
              {!changed&&row(t('Nhập tệp','Import file'),'download-outline',()=>transfer(true))}
              {row(t('Xuất tệp','Export file'),'share-outline',()=>open('export'),!!data.error)}
              {owned&&!changed&&row(t('Xóa mẫu','Remove style'),'trash-outline',()=>open('delete'),false,true)}
            </>}
          </View>
        </>}
        {!!error&&!naming && <Text accessibilityRole="alert" style={styles.copy}>{error}</Text>}
      </>}
    </ScrollView>
  </SheetModal>;
}

const styles=themedSheet(()=>({
  entry:{flexDirection:'row',gap:12,alignItems:'center',paddingVertical:UI.spacing??14,minHeight:64},
  swatch:{width:46,height:46,borderRadius:UI.radius??14,borderWidth:1,borderColor:UI.fg(.2),alignItems:'center',justifyContent:'center'},
  head:{fontSize:22,fontWeight:'700',color:UI.text},
  copy:{fontSize:16,lineHeight:23,color:UI.text,flexShrink:1},
  note:{fontSize:14,lineHeight:20,color:UI.text2},
  wrap:{flexDirection:'row',gap:8,flexWrap:'wrap',alignItems:'stretch'},
  rail:{flexDirection:'row',alignItems:'stretch',borderRadius:14,padding:3,backgroundColor:UI.fg(.06)},
  tab:{minHeight:44,flex:1,justifyContent:'center',alignItems:'center',paddingVertical:6,borderRadius:11},
  tabOn:{backgroundColor:UI.fg(.12)},
  row:{flexDirection:'row',alignItems:'center',gap:12,minHeight:44},
  tool:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  line:{borderTopWidth:1,borderTopColor:UI.fg(.1),paddingVertical:12,minHeight:50},
  source:{minHeight:44,justifyContent:'center',borderBottomWidth:2,borderBottomColor:'transparent'},
  action:{minHeight:44,backgroundColor:UI.fg(.06),borderRadius:14,borderWidth:1,borderColor:'transparent',
    paddingHorizontal:13,paddingVertical:10,justifyContent:'center',alignItems:'center',maxWidth:'100%'},
  label:{color:UI.text,fontSize:15,fontWeight:'600',textAlign:'center',flexShrink:1},
  tile:{padding:10,minHeight:84,gap:8,borderWidth:2,borderRadius:UI.radius??14,flexGrow:1,flexBasis:126,
    maxWidth:'100%',justifyContent:'space-between'},
  tileStacked:{flexBasis:'100%',flexDirection:'row',alignItems:'center',justifyContent:'flex-start',minHeight:58,gap:12},
  undo:{minHeight:44,justifyContent:'center',alignSelf:'flex-start'},
  colorRow:{flexDirection:'row',gap:8,alignItems:'center',justifyContent:'space-between',flexWrap:'wrap'},
  input:{width:132,minHeight:46,borderRadius:12,paddingHorizontal:12,color:UI.text,backgroundColor:UI.fg(.08),fontSize:16},
}));
