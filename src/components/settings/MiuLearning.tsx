import React,{useEffect,useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {Tap} from '../ui/Tap';
import {useAiDjEntries} from '../../services/ai-dj/entryVisibility';
import {AI_DJ_POLICY_VERSION,aiSettingsRepository,loadAiPlatformSettings} from '../../services/ai/appRuntime';
import {customProviderConfigRepository} from '../../services/ai/providers/customProviderConfig';
import {pattern,rhythmGroups,rhythmRoute,liveMarks,type RhythmChoice} from '../../services/ai-dj/miuRhythm';
import {changeRhythm,watchRhythm,type RhythmEdit} from '../../services/ai-dj/miuRhythmStore';
import {useMiuRhythm} from '../screens/useMiuRhythm';
import {T,themedSheet} from '../../theme/ui';
import {MiuFader} from './MiuFader';

const labels:Record<RhythmChoice,[string,string]>={
  brief:['Nhờ tóm gọn','Ask for the short version'],depth:['Nhờ giải thích kỹ','Ask for more detail'],
  some:['Chọn vài bài để lưu','Save selected tracks'],whole:['Lưu trọn danh sách','Save the full list'],
  append:['Nối vào cuối hàng chờ','Add to the queue'],start:['Phát từ đầu danh sách','Play the list now'],
};

export function MiuLearning({vi,compact=false}:{vi:boolean;compact?:boolean}){
  const enabled=useAiDjEntries(),t=(a:string,b:string)=>vi?a:b;
  const {row,unavailable,retry}=useMiuRhythm(enabled);
  const [open,expand]=useState(false);
  const [busy,setBusy]=useState(false),writing=useRef(false);
  const [target,setTarget]=useState<{label:string;permit:string}>();
  const [message,notify]=useState('');
  const [saved,stamp]=useState('');
  useEffect(()=>{
    if(!open||!row?.owner||compact||!enabled){setTarget(undefined);return;}
    let generation=0;
    const refresh=()=>{
      const id=++generation;
      void Promise.all([loadAiPlatformSettings(),customProviderConfigRepository.load(true)]).then(([settings,config])=>{
        if(id!==generation)return;
        const permit=rhythmRoute(settings,config,AI_DJ_POLICY_VERSION);
        setTarget(permit&&config?{permit,label:new URL(config.baseUrl).host+' · '+config.modelId}:undefined);
      }).catch(()=>{if(id===generation)setTarget(undefined);});
    };
    refresh();const off=watchRhythm(refresh),stop=aiSettingsRepository.subscribe(refresh);
    return ()=>{++generation;off();stop();};
  },[open,!!row?.owner,enabled,compact]);
  if(!enabled)return null;
  const act=async(action:RhythmEdit)=>{
    if(!row||writing.current)return;
    setBusy(true);writing.current=true;notify('');
    try{
      const result=await changeRhythm(row,action);
      stamp('rhythm-'+result.revision);
      if(!result.owner)expand(false);
      notify(action.type==='erase'?t('Đã tắt và xoá các dấu lựa chọn. Ghi chú vẫn còn.','Off. Choice markers erased. Notes are unchanged.'):
        action.type==='mute'?t('Đã quên và ngừng học mục này.','Forgotten. This pattern is paused.'):
        action.type==='reset'?t('Bắt đầu lại từ những lựa chọn mới.','Starting fresh with your next choices.'):
        action.type==='adapt'?t('Đã bật cho giọng mặc định. Vai trò riêng vẫn được ưu tiên.','Enabled for the default voice. Your roles still take priority.'):
        t('Chỉ học trên máy.','Learning on this device only.'));
    }catch{retry();notify(t('Chưa lưu được. Kiểm tra lại cài đặt và nơi nhận.','Not saved. Check your settings and recipient.'));}
    finally{writing.current=false;setBusy(false);}
  };
  const link=(label:string,id:string,action:()=>void,danger=false)=><Tap accessibilityRole="button" accessibilityLabel={label}
    testID={'miu-rhythm-'+id} disabled={busy} onPress={action} style={s.link}>
    <Text style={[s.action,danger&&{color:T.danger}]}>{label}</Text></Tap>;
  const title=t('Học từ cách bạn chọn','Learn from your choices');
  if(!row)return unavailable?<View style={s.wrap}>
    <Text style={s.body}>{t('Chưa đọc được tuỳ chọn học trên máy.','Could not read learning preferences.')}</Text>
    {link(t('Đọc lại','Try again'),'retry',retry)}
  </View>:null;
  const on=!!row.owner,ready=!!target&&target.permit===row.permit;
  const voice=pattern(row,'voice');
  const details=t('Miu học cách bạn lưu, phát nhạc và chọn độ dài câu trả lời. Trong 30 ngày, máy chỉ giữ loại, thời điểm và mã đối chiếu lượt chọn lưu từ Chat.',
    'Miu learns how you save and play music and how long you like replies. This device keeps only choice types, times and selected-save fingerprints from Chat for 30 days.');
  const history=liveMarks(row);
  const latest=history[0];
  const note=latest?labels[latest.choice][vi?0:1]:t('Những lựa chọn đầu tiên','First choices');
  const readySummary=rhythmGroups.filter(g=>pattern(row,g)?.ready).length;
  const sub=readySummary?t('Đã có gợi ý phù hợp','Suggestions available'):t('Miu còn đang làm quen','Miu is still getting to know you');
  return <View testID={'miu-rhythm'+(compact?'-compact':'')} style={compact?s.slim:s.wrap}>
    <Tap testID="miu-rhythm-toggle" accessibilityRole="switch" accessibilityLabel={title}
      accessibilityHint={on?t('Tắt và xoá các lựa chọn đã học','Turn off and erase learned choices'):details}
      accessibilityState={{checked:on,disabled:busy}} aria-checked={on} disabled={busy} style={s.toggle}
      onPress={()=>void act({type:on?'erase':'enable'})}>
      <Text style={s.title}>{title}</Text>
      <View style={[s.switch,on&&s.active]}>
        <View style={[s.thumb,on&&{alignSelf:'flex-end',backgroundColor:T.bg}]}/>
      </View>
    </Tap>
    <Text style={s.body}>{on?t('Tắt để xoá các dấu lựa chọn. Ghi chú không bị ảnh hưởng.','Turn off to erase markers. Notes are unaffected.'):details}</Text>
    {!!message&&<Text style={s.note} accessibilityLiveRegion="polite">{message}</Text>}
    {on&&!compact&&<>
      <Tap style={s.more} accessibilityRole="button" testID="miu-rhythm-details" accessibilityState={{expanded:open}}
        aria-expanded={open} onPress={()=>expand(!open)}>
        <Text style={s.action}>{t('Miu nhận ra điều gì?','What has Miu noticed?')}</Text>
        <Ionicons name={open?'chevron-up':'chevron-down'} size={17} color={T.text2}/>
      </Tap>
      {open&&<View style={s.detail}>
        <View style={s.now}>
          <MiuFader stamp={saved||'view-rhythm-'+row.revision} voice={voice?.ready&&(voice.choice==='brief'||voice.choice==='depth')?voice.choice:undefined}/>
          <View style={s.about}>
            <Text style={s.body}>{latest?t('Lần gần nhất','Most recent'):sub}</Text>
            <Text style={s.note}>{note}</Text>
          </View>
        </View>
        <Text style={s.body}>{t('Miu cần ít nhất hai ngày chọn giống nhau. Dấu trên máy tự hết hạn sau 30 ngày.',
          'Miu looks for consistent choices on two or more days. Local markers expire after 30 days.')}</Text>
        {!history.length&&<Text style={s.note}>{t('Chưa có dấu mới. Trong Chat, mở ··· ở câu trả lời để thử “Tóm gọn” hoặc “Giải thích kỹ hơn”.',
          'No new choices yet. Open ··· on a Chat answer to try “Sum it up” or “Explain further”.')}</Text>}
        {rhythmGroups.map((group,i)=>{
          const p=pattern(row,group),muted=row.muted.includes(group);
          if(!p&&!muted)return null;
          const heading=vi?['Độ dài câu trả lời','Cách lưu nhạc','Cách phát nhạc'][i]:['Answer length','Saving music','Playback'][i];
          return <View key={group} style={s.track} testID={'miu-rhythm-group-'+group}>
            <Text style={s.note}>{heading}</Text>
            {p&&<>
              <Text style={s.body}>{labels[p.choice][vi?0:1]} · {p.count} {t('ngày','day'+(p.count>1?'s':''))}</Text>
              <Text style={s.body}>{new Date(p.latest).toLocaleDateString(vi?'vi-VN':'en-US')} · {p.ready?
                t('Có thể gợi ý','Eligible for suggestions'):t('Chưa kết luận','Not enough evidence')}</Text>
            </>}
            {group==='save'&&p?.ready&&p.choice==='some'&&<Text style={s.body}>{t(
              'Khi chỉnh mix, Miu giúp chọn bản trùng hoặc phần còn lại. Chỉ so với hai lượt chọn lưu còn nguyên playlist và biên nhận.',
              'While editing a mix, pick matching recordings or the rest. Both sampled playlists and their Chat receipts must still match.')}</Text>}
            {group==='play'&&p?.ready&&<Text style={s.body}>{t('Gợi ý đầu Chat có thể đổi theo cách bạn nghe. Không tự phát nhạc.',
              'One Chat starter may adapt to how you listen. Nothing plays automatically.')}</Text>}
            {link(muted?t('Học lại','Learn again'):t('Quên và ngừng học','Forget and pause'),group,
              ()=>void act({type:muted?'reset':'mute',group}))}
          </View>;
        })}
        {!row.muted.includes('voice')&&<View style={s.track}>
          <Text style={s.note}>{t('Áp dụng khi Miu trả lời','Adapt Miu’s replies')}</Text>
          {target?<Text style={s.body}>{t('Khi bạn bấm Gửi, ','When you send a message, ')}
            <Text style={s.note}>{target.label}</Text>{t(' chỉ nhận yêu cầu nói ngắn hoặc giải thích kỹ hơn nếu có đủ dấu. Không gửi lịch sử lựa chọn. Không thay vai trò riêng.',
              ' may receive a short-or-detailed formatting instruction once there is enough evidence. No choice history. Custom roles take priority.')}</Text>:
            <Text style={s.body}>{t('Chưa có nơi nhận Chat được phép.','No approved Chat destination.')}</Text>}
          {!!row.permit&&!ready&&<Text style={s.body}>{t('Nơi nhận hoặc quyền đã đổi. Không dùng cách trả lời đã học.','Recipient or access changed. Learned format is paused.')}</Text>}
          {target&&!ready&&link(t('Cho phép với nơi nhận này','Allow for this recipient'),'adapt',()=>void act({type:'adapt',permit:target.permit,policy:AI_DJ_POLICY_VERSION}))}
          {!!row.permit&&link(t('Chỉ học trên máy','Keep learning on device only'),'local',()=>void act({type:'local'}))}
        </View>}
      </View>}
    </>}
  </View>;
}
const s=themedSheet(()=>({
  wrap:{gap:7,borderRadius:18,padding:15,backgroundColor:T.sheet,borderColor:T.fg(.12),borderWidth:1},
  now:{flexDirection:'row',alignItems:'center',gap:12,flexWrap:'wrap'},about:{flex:1,minWidth:110,gap:3},
  slim:{gap:4,paddingVertical:6,borderTopWidth:1,borderTopColor:T.fg(.1)},
  toggle:{flexDirection:'row',alignItems:'center',gap:12,minHeight:44},
  title:{fontSize:16,fontWeight:'600',color:T.text,flex:1,minWidth:0},
  switch:{width:46,height:28,padding:3,borderRadius:15,backgroundColor:T.fg(.25),justifyContent:'center'},
  active:{backgroundColor:T.gold},
  thumb:{width:22,height:22,borderRadius:12,backgroundColor:T.text},
  more:{minHeight:44,gap:8,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  link:{minHeight:44,alignSelf:'flex-start',justifyContent:'center',maxWidth:'100%'},
  detail:{gap:10},track:{paddingTop:12,borderTopWidth:1,borderTopColor:T.fg(.12),gap:4},
  note:{color:T.text,fontWeight:'600',fontSize:14},
  action:{color:T.gold,fontSize:15,fontWeight:'600',flexShrink:1},
  body:{color:T.text2,fontSize:14,lineHeight:20,flexShrink:1},
}));
