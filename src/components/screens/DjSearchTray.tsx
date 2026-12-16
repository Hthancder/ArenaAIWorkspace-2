import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Text,View,useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import type {CatalogueEvidenceItem} from '../../services/ai-dj/catalogueEvidence';
import type {Track} from '../../types/music';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {DjDraftAudition} from './DjDraftAudition';
import {checkboxKeys} from './ScheduleJobEditor';

type Props={
  rows:readonly CatalogueEvidenceItem[];
  first:React.Ref<View>;
  active:boolean;
  vi:boolean;
  validate:(track:Track)=>Promise<boolean>;
  commit:(tracks:readonly Track[],schedule:boolean,owned:()=>boolean)=>Promise<boolean>;
};
/** This is a set-list, not checkboxes over a sorted array. Picking 3 then 1 is
 * intentionally different from picking 1 then 3. Nothing is persisted here. */
export function DjSearchTray({rows,first,active,vi,validate,commit}:Props){
  const [order,setOrder]=useState<number[]>([]);
  const [pending,setPending]=useState(false),[expired,setExpired]=useState(false);
  const owner=useRef(false),ticket=useRef(false);
  useEffect(()=>{owner.current=true;return ()=>{owner.current=false}},[rows]);
  useEffect(()=>{if(!active)setOrder([])},[active]);
  const tracks=useMemo(()=>rows.map(r=>r.track),[rows]);
  const {width,fontScale}=useWindowDimensions();
  const compact=width/fontScale<355;
  const t=(v:string,e:string)=>vi?v:e;
  const off=!active||pending;
  const apply=async(schedule:boolean)=>{
    if(!order.length||off||ticket.current||schedule&&order.length!==1)return;
    ticket.current=true;setPending(true);setExpired(false);
    try{
      if(!await commit(order.map(i=>tracks[i]),schedule,()=>owner.current)&&owner.current)setExpired(true);
    }catch{if(owner.current)setExpired(true)}
    finally{ticket.current=false;if(owner.current)setPending(false)}
  };
  return <DjDraftAudition active={active&&!pending} vi={vi} tracks={tracks} validate={validate}>
    {sample=><View testID="dj-search-tray">
      {rows.map(({row,track},i)=>{
        const n=order.indexOf(i)+1;
        const toggle=()=>{if(!off&&!ticket.current)setOrder(old=>old.includes(i)?old.filter(k=>k!==i):old.concat(i))};
        const meta=[row.artist,row.edition].filter(Boolean).join(' · ');
        return <View ref={i?undefined:first} collapsable={i!==0} key={row.key} style={s.line}>
          <Tap {...checkboxKeys(off,toggle)} testID={'dj-pick-result-'+i} disabled={off} onPress={toggle} feedback="opacity"
            accessibilityRole="checkbox" accessibilityState={{checked:!!n,disabled:off}}
            accessibilityLabel={(i+1)+'. '+row.title+', '+meta+(n?t(', đã chọn thứ ',', selected as ')+n:'')}
            accessibilityHint={t('Bản nháp giữ thứ tự bạn chọn.','The draft follows your selection order.')} style={s.track}>
            <View style={[s.index,n>0&&s.numbered]}>
              <Text maxFontSizeMultiplier={1.2} style={n?s.rank:s.num}>{i+1}</Text>
            </View>
            <View style={s.words}>
              <Text style={[s.title,n>0&&s.picked]}>{row.title}</Text>
              {!!meta&&<Text style={s.meta}>{meta}</Text>}
            </View>
          </Tap>
          {track.source==='itunes'?sample(track,i):null}
        </View>;
      })}
      {order.length>0?<View style={[s.actions,compact&&s.tiny]}>
        {order.length>1&&<Text accessibilityLiveRegion="polite" testID="dj-search-order" style={s.order}>
          {t('Thứ tự nghe: ','Playing order: ')+order.map(i=>i+1).join(' → ')}
        </Text>}
        <Tap testID="dj-search-build" accessibilityRole="button" disabled={off} onPress={()=>void apply(false)}
          style={s.build}><Ionicons color={UI.bg} size={16} name="list-outline"/>
          <Text style={s.buildText}>{t('Tạo bản nháp','Make draft')+' · '+order.length}</Text></Tap>
        {order.length===1?<Tap testID="dj-search-alarm" accessibilityRole="button" disabled={off}
          onPress={()=>void apply(true)} style={s.alt}><Ionicons name="time-outline" color={UI.gold} size={17}/>
          <Text style={s.gold}>{t('Hẹn phát','Schedule')}</Text></Tap>:
        <Tap testID="dj-search-clear" accessibilityRole="button" disabled={off} onPress={()=>setOrder([])} style={s.alt}>
          <Text style={s.meta}>{t('Bỏ chọn','Clear')}</Text></Tap>}
      </View>:<Text style={s.help}>{t('Chạm vào bài theo thứ tự bạn muốn nghe.','Tap tracks in listening order.')}</Text>}
      {expired&&<Text style={s.meta} accessibilityRole="alert">{t('Danh sách đã thay đổi. Mở lại để chọn.','List changed. Reopen to select.')}</Text>}
    </View>}
  </DjDraftAudition>;
}
const s=themedSheet(()=>({
  line:{flexDirection:'row',alignItems:'center',minHeight:54},track:{flexDirection:'row',flex:1,minHeight:50,alignItems:'center',gap:9,paddingVertical:6},
  words:{flex:1,gap:2},index:{width:24,height:24,borderRadius:12,borderWidth:1,borderColor:UI.fg(.32),alignItems:'center',justifyContent:'center'},
  numbered:{backgroundColor:UI.gold,borderColor:UI.gold},rank:{color:UI.bg,fontSize:13,fontWeight:'700',fontVariant:['tabular-nums']},
  num:{color:UI.text2,fontSize:13,fontVariant:['tabular-nums']},title:{fontSize:15,fontWeight:'600',color:UI.text},meta:{fontSize:13,color:UI.text2},
  picked:{color:UI.gold},help:{fontSize:13,color:UI.text2,paddingVertical:8},actions:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:6,paddingTop:10},
  order:{width:'100%',fontSize:13,color:UI.text2,paddingBottom:2},tiny:{gap:2},build:{minHeight:44,borderRadius:12,paddingHorizontal:12,flexDirection:'row',alignItems:'center',gap:7,backgroundColor:UI.gold},
  buildText:{fontSize:14,color:UI.bg,fontWeight:'700',flexShrink:1},alt:{minHeight:44,paddingHorizontal:8,flexDirection:'row',alignItems:'center',gap:6},
  gold:{fontSize:14,color:UI.gold,fontWeight:'600',flexShrink:1},
}));