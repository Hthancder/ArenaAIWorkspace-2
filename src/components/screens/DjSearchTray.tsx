import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Platform,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import type {CatalogueEvidenceItem} from '../../services/ai-dj/catalogueEvidence';
import type {Track} from '../../types/music';
import {T as UI,themedSheet} from '../../theme/ui';
import {withAlpha} from '../../theme/colorMath';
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
  const pickRefs=useRef(new Map<number,View>());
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
  const clear=()=>{
    const focused=pickRefs.current.get(order[0]);
    setOrder([]);
    // “Clear” goes away when the selection is empty; keep keyboard reading in
    // the same permitted list, not on the chat composer or at document start.
    if(Platform.OS==='web'&&focused)requestAnimationFrame(()=>{if(owner.current)focused.focus?.();});
  };
  return <DjDraftAudition active={active&&!pending} vi={vi} tracks={tracks} validate={validate}>
    {sample=><View testID="dj-search-tray" style={s.tray}>
      {!order.length&&active&&<Text style={s.help}>
        {t('Chạm vào bài theo thứ tự bạn muốn nghe.','Tap tracks in listening order.')}
      </Text>}
      {rows.map(({row,track},i)=>{
        const n=order.indexOf(i)+1;
        const toggle=()=>{if(!off&&!ticket.current)setOrder(old=>old.includes(i)?old.filter(k=>k!==i):old.concat(i))};
        const meta=[row.artist,row.edition].filter(Boolean).join(' · ');
        return <View ref={i?undefined:first} collapsable={i!==0} key={row.key} style={[s.line,n>0&&s.selectedLine]}>
          <Tap ref={node=>{if(node)pickRefs.current.set(i,node);else pickRefs.current.delete(i);}}
            {...checkboxKeys(off,toggle)} testID={'dj-pick-result-'+i} disabled={off} onPress={toggle} feedback="opacity"
            accessibilityRole="checkbox" accessibilityState={{checked:!!n,disabled:off}}
            accessibilityLabel={(i+1)+'. '+row.title+', '+meta+(n?t(', đã chọn thứ ',', selected as ')+n:'')}
            accessibilityHint={t('Bản nháp giữ thứ tự bạn chọn.','The draft follows your selection order.')} style={s.track}>
            <Text style={[s.index,n>0&&s.picked]}>{String(i+1).padStart(2,'0')}</Text>
            <View style={s.words}>
              <Text style={[s.title,n>0&&s.picked]}>{row.title}</Text>
              {!!meta&&<Text style={s.meta}>{meta}</Text>}
              {n>0&&<Text style={s.orderMark} testID={'dj-result-order-'+i}>
                {t('Đã chọn thứ ','Selected as ')+n}
              </Text>}
            </View>
          </Tap>
          {track.source==='itunes'?sample(track,i):null}
        </View>;
      })}
      {order.length>0?<View style={s.actionSection}>
        {order.length>1&&<Text accessibilityLiveRegion="polite" testID="dj-search-order" style={s.order}>
          {t('Thứ tự nghe: ','Playing order: ')+order.map(i=>i+1).join(' → ')}
        </Text>}
        <View style={[s.actions,compact&&s.tiny]}>
        <Tap testID="dj-search-build" accessibilityRole="button" disabled={off} onPress={()=>void apply(false)}
          style={s.build}><Ionicons color={UI.bg} size={16} name="list-outline"/>
          <Text style={s.buildText}>{t('Tạo bản nháp','Make draft')+' · '+order.length}</Text></Tap>
        {order.length===1?<Tap testID="dj-search-alarm" accessibilityRole="button" disabled={off}
          onPress={()=>void apply(true)} style={s.alt}><Ionicons name="time-outline" color={UI.gold} size={17}/>
          <Text style={s.gold}>{t('Hẹn phát','Schedule')}</Text></Tap>:
        <Tap testID="dj-search-clear" accessibilityRole="button" disabled={off} onPress={clear} style={s.alt}>
          <Text style={s.meta}>{t('Bỏ chọn','Clear')}</Text></Tap>}
        </View>
      </View>:null}
      {expired&&<Text style={s.meta} accessibilityRole="alert">{t('Danh sách đã thay đổi. Mở lại để chọn.','List changed. Reopen to select.')}</Text>}
    </View>}
  </DjDraftAudition>;
}
const longWord=Platform.OS==='web'?{overflowWrap:'anywhere'} as const:undefined;
const s=themedSheet(()=>({
  tray:{minWidth:0},
  line:{flexDirection:'row',alignItems:'center',minWidth:0,minHeight:52,paddingLeft:3,paddingRight:2,
    borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:UI.fg(.13)},
  selectedLine:{backgroundColor:withAlpha(UI.gold,.065)},
  track:{flexDirection:'row',flex:1,minWidth:0,minHeight:52,alignItems:'center',gap:8,paddingHorizontal:3,paddingVertical:7},
  words:{flex:1,minWidth:0,gap:2},
  index:{minWidth:22,maxWidth:'25%',color:UI.text2,fontSize:11,lineHeight:16,fontWeight:'600',
    fontVariant:['tabular-nums'],textAlign:'center',...longWord},
  title:{fontSize:15,lineHeight:20,fontWeight:'600',color:UI.text,flexShrink:1,...longWord},
  meta:{fontSize:13,lineHeight:18,color:UI.text2,flexShrink:1,...longWord},
  picked:{color:UI.gold},
  orderMark:{fontSize:12,lineHeight:17,color:UI.gold,fontWeight:'600',flexShrink:1},
  help:{fontSize:13,lineHeight:19,color:UI.text2,paddingLeft:3,paddingBottom:6},
  actionSection:{gap:3,paddingTop:8},
  actions:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:5},tiny:{columnGap:3},
  order:{fontSize:13,lineHeight:19,color:UI.text2,paddingBottom:2},
  build:{minWidth:44,minHeight:44,maxWidth:'100%',borderRadius:9,paddingHorizontal:10,paddingVertical:5,
    flexDirection:'row',alignItems:'center',gap:7,backgroundColor:UI.gold},
  buildText:{fontSize:14,lineHeight:19,color:UI.bg,fontWeight:'700',flexShrink:1},
  alt:{minWidth:44,minHeight:44,maxWidth:'100%',paddingHorizontal:7,paddingVertical:5,flexDirection:'row',alignItems:'center',gap:6},
  gold:{fontSize:14,lineHeight:19,color:UI.gold,fontWeight:'600',flexShrink:1},
}));
