// Original local illustration. No remote album artwork or player metadata is needed.
import React,{useRef,useState} from 'react';
import {Text,View,useWindowDimensions} from 'react-native';
import Svg,{Circle,G,Path,Rect} from 'react-native-svg';
import {DISPLAY_SERIF} from '../../constants/theme';
import {Ionicons} from '@expo/vector-icons';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {liveQueueLookup,type DjTurnActivity,type DjTurnStep} from './djTurnActivity';
import type { CatalogueComparison } from '../../services/ai-dj/catalogueEvidence';
import type { Track } from '../../types/music';
import { DjDraftAudition } from './DjDraftAudition';
import {remainingGoalLabel} from '../../services/ai-dj/partialGoal';

// A seven-inch record slipping out of its printed sleeve, echoing HolySic's halo.
function Sleeve(){
 return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
   <Svg width={132} height={102} viewBox="0 0 132 102">
     <G rotation={-8} origin="64,52">
       <Circle cx={86} cy={53} r={39} fill="#17171D" stroke="#53535B" strokeWidth={0.8}/>
       {[36,34,32,30,26,24,22,19].map(r=><Circle key={r} cx={86} cy={53} r={r} fill="none" stroke="#48474B" strokeWidth={0.65}/>)}
       <Path d="M86 53L89 16A37 37 0 0 1 104 21ZM86 53L104 85A37 37 0 0 1 92 89Z" fill="#FFFFFF" opacity={0.08}/>
       <Circle cx={86} cy={53} r={14.5} fill="#FCE6AB"/>
       <Circle cx={86} cy={53} r={11.5} fill="#EBA853"/>
       <Circle cx={86} cy={53} r={2.3} fill="#17171D"/>
       <Rect x={8} y={13} width={74} height={80} rx={2} fill="#050509" opacity={0.24}/>
       <Rect x={8} y={11} width={74} height={79} rx={2} fill="#F5C751"/>
       <Path d="M8 51H82V88Q82 90 80 90H10Q8 90 8 88Z" fill="#EB8951"/>
       <Circle cx={45} cy={51} r={21} fill="#FFE9AD"/>
       {[0,1,2,3,4,5,6].map(i=><Path key={i}
         d={'M8 '+(49+4*i)+'Q25 '+(35+4*i)+' 45 '+(50+4*i)+'T82 '+(49+4*i)}
         fill="none" stroke="#2B2531" strokeWidth={2.1}/>)}
       <Path d="M15 19H35M15 22H27M71 83H76" stroke="#2B2531" strokeWidth={1.4}/>
       <Path d="M11 12V89" stroke="#392316" opacity={0.2}/>
     </G>
   </Svg>
 </View>;
}

export function DjChatInvite({vi}:{vi:boolean}){
 const {height,fontScale}=useWindowDimensions();
 return <View style={s.invite} testID="dj-listening-room">
   {height>=540 && fontScale<1.7 && <Sleeve/>}
   <Text accessibilityRole="header" style={s.headline}>{vi?'Hôm nay nghe gì?':'What shall we play?'}</Text>
 </View>;
}
// Tool labels come from the application's registered operations, not model prose/payloads.
const toolNames:Readonly<Record<string,readonly [string,string]>>={
 'dj-search-catalogue':['Tra danh mục nhạc','Search the catalogue'],
 'dj-now-playing':['Xem bài đang phát','Read now playing'],
 'dj-read-queue':['Xem hàng chờ','Read the queue'],
 'dj-propose-queue':['Chuẩn bị đề xuất nhạc','Prepare a music proposal'],
 'dj-last-proposal':['Xem đề xuất vừa rồi','Read the last proposal'],
 'dj-find-saved-tracks':['Tìm trong nhạc đã lưu','Search saved music'],
 'dj-suggest-memory':['Kiểm tra đề nghị ghi nhớ','Check note suggestion'],
 'dj-propose-schedule-edit':['Đề xuất sửa lịch','Propose schedule change'],
 'dj-recall-personal-notes':['Tìm ghi nhớ liên quan','Find relevant notes'],
 'dj-recall-listening-day':['Xem lại một ngày nghe','Review a listening day'],
 'dj-compare-recordings':['So sánh bản thu','Compare recordings'],
 'dj-inspect-selection':['Kiểm tra mục đã chọn','Check the selected item'],
};
export const toolActivityName=(id:string,vi:boolean)=>toolNames[id]?.[vi?0:1]??(vi?'Công cụ DJ':'DJ tool');

function describeStep(step:DjTurnStep,vi:boolean,live=false):string{
 if(step.phase==='running')return vi?'Đang thực hiện':'In progress';
 if(step.phase==='blocked')return vi?'Chưa thực hiện':'Not run';
 if(step.phase==='unconfirmed')return vi?'Chưa xác nhận kết quả':'Outcome unconfirmed';
 if(step.phase==='failed')return vi?'Không hoàn tất':'Failed';
 const queue=live&&step.tool==='dj-read-queue'?liveQueueLookup(step):undefined;
 if(queue){
   if(queue.status==='unavailable')return vi?'Không đọc được hàng chờ':'Queue unavailable';
   if(queue.status==='query_required')return vi?'Chưa có từ khóa phù hợp':'A search phrase is needed';
   if('count' in queue){
     if(queue.status==='empty')return vi?'Không có bài khớp trong phần sắp phát':'No matches in the upcoming queue';
     if(queue.status==='partial')return queue.count
       ?(vi?`Ít nhất ${queue.count} vị trí khớp · mới xem một phần`:`At least ${queue.count} matching ${queue.count===1?'position':'positions'} · partial scan`)
       :(vi?'Chưa thấy bài khớp trong phần đã xem':'No matches in the part checked');
     return vi?`${queue.count} vị trí khớp trong hàng chờ`:`${queue.count} matching ${queue.count===1?'position':'positions'} in the queue`;
   }
 }
 if(step.outcome==='unavailable')return vi?'Nguồn chưa sẵn sàng':'Source unavailable';
 if(step.outcome==='unaccepted')return vi?'Chưa tạo được đề xuất':'No preview prepared';
 if(step.tool==='dj-propose-queue' && step.count!==undefined)return vi?'Đã chuẩn bị '+step.count+' bài':step.count+' tracks prepared';
 if(step.outcome==='empty'||step.count===0)return vi?'Không có kết quả':'No matches';
 if(step.count!==undefined)return (vi?step.count+' kết quả':step.count+' matches')+(step.outcome==='partial'?(vi?' · một phần':' · partial'):'');
 return vi?'Đã kiểm tra':'Checked';
}
export type DjEvidenceRow={readonly key:string;readonly title:string;readonly artist:string;readonly edition?:string;readonly selected?:boolean};
export interface DjReceiptEvidence {
 readonly revision:string;
 readonly selected?:readonly string[];
 canOpen:(ordinal:number)=>boolean;
 read:(ordinal:number)=>Promise<readonly DjEvidenceRow[]|undefined>;
}
type OpenResults={ordinal:number;rows?:readonly DjEvidenceRow[];unavailable?:boolean};

function SearchSteps({vi,steps,evidence,live}:{vi:boolean;steps:DjTurnActivity['steps'];evidence?:DjReceiptEvidence;live?:boolean}){
 const [detail,setDetail]=useState<OpenResults|null>(null);
 const request=useRef(0);
 function toggle(step:DjTurnStep){
   const token=++request.current;
   if(!evidence || detail?.ordinal===step.ordinal){setDetail(null);return;}
   setDetail({ordinal:step.ordinal});
   // This reads a host snapshot from that particular call, never re-runs a search.
   void (async()=>{
     let rows:readonly DjEvidenceRow[]|undefined;
     try{rows=await evidence.read(step.ordinal);}catch{/* unavailable is surfaced below */}
     if(token!==request.current)return;
     setDetail(rows&&rows.length===step.count?{ordinal:step.ordinal,rows}:{ordinal:step.ordinal,unavailable:true});
   })();
 }
 return <>{steps.map(step=>{
   const inspect=step.tool==='dj-search-catalogue'&&step.phase==='done'&&(step.count??0)>0&&evidence?.canOpen(step.ordinal);
   const expanded=!!inspect&&detail?.ordinal===step.ordinal;
   const title=toolActivityName(step.tool,vi);
   const caption=describeStep(step,vi,live);
   return <View key={step.ordinal} style={s.step}>
     <Text style={s.ordinal}>{String(step.ordinal).padStart(2,'0')}</Text>
     <View style={s.stepBody}>
       {inspect?<Tap feedback="opacity" accessibilityRole="button" accessibilityState={{expanded}} aria-expanded={expanded}
          accessibilityLabel={vi?`Bước ${step.ordinal}, ${title}: ${caption}`:`Step ${step.ordinal}, ${title}: ${caption}`}
          testID={'dj-search-results-'+step.ordinal} style={s.inspectHead} onPress={()=>toggle(step)}>
         <View style={s.stepBody}><Text style={s.stepName}>{title}</Text><Text style={s.inspectLink}>{caption}</Text></View>
         <Ionicons name={expanded?'chevron-up':'chevron-down'} size={15} color={UI.gold}/>
       </Tap>:<><Text style={s.stepName}>{title}</Text><Text style={s.stepLabel}>{caption}</Text></>}
       {expanded&&detail&&<View testID={'dj-search-detail-'+step.ordinal} style={s.results}>
         {detail.rows?<>{detail.rows.map((row,index)=>{
           const picked=evidence?.selected?.includes(row.key);
           const meta=[row.artist,row.edition].filter(Boolean).join(' · ');
           return <View key={index+':'+row.key} style={s.resultRow}>
             <Text style={s.resultIndex}>{index+1}.</Text><View style={s.stepBody}>
               <Text style={s.trackTitle}>{row.title}</Text>
               {!!meta&&<Text style={s.trackMeta}>{meta}</Text>}
               {picked&&<Text style={s.picked}>{vi?'Trong mix hiện tại':'In the current mix'}</Text>}
             </View>
           </View>;
         })}</>:<Text accessibilityLiveRegion="polite" style={s.trackMeta}>{detail.unavailable?
           (vi?'Không còn xem được danh sách của bước này.':'This step’s track list is no longer available.'):
           (vi?'Đang mở danh sách…':'Opening the list…')}</Text>}
       </View>}
     </View>
   </View>;
 })}</>;
}
// These labels describe signals observed by the app, not the model's internal process.
export type DjLivePhase='preparing'|'waiting'|'checking'|'tool'|'writing';
export type DjTurnOutcome='ready'|'partial'|'interrupted'|'stopped'|'failed'|'unconfirmed';
const phaseText:Record<DjLivePhase,readonly [string,string]>={
 preparing:['Đang chuẩn bị yêu cầu…','Preparing your request…'],
 checking:['Đang đối chiếu bản thu…','Checking recording matches…'],
 waiting:['Đang chờ mô hình phản hồi…','Waiting for the model…'],
 tool:['Đang xử lý bước này…','Working on this step…'],
 writing:['DJ đang viết câu trả lời…','DJ is writing a reply…'],
};
const outcomeText:Record<DjTurnOutcome,readonly [string,string]>={
 ready:['Sẵn sàng để xem','Ready to review'],partial:['Bản mix còn thiếu bài','Mix still incomplete'],
 interrupted:['Phản hồi bị ngắt','Reply interrupted'],stopped:['Đã dừng lượt này','Run stopped'],
 failed:['Lượt này chưa hoàn tất','Run did not finish'],unconfirmed:['Chưa xác nhận kết quả','Outcome unconfirmed'],
};
function previousMilestone(step:DjTurnStep,vi:boolean):string {
 if(step.tool==='dj-search-catalogue'&&step.phase==='done'&&step.count!==undefined)
   return (vi?`Lượt tìm vừa rồi: ${step.count} bài`:`Last search: ${step.count} ${step.count===1?'track':'tracks'}`)+
     (step.outcome==='partial'?(vi?' · kết quả một phần':' · partial results'):'');
 return toolActivityName(step.tool,vi)+' · '+describeStep(step,vi,true);
}
// Completed public counts belong to this exact retained draft. Reading this component
// never opens a model connection; only the caller-supplied action may start a new request.
export function DjGoalProgress({vi,ready,target,onContinue,recovered,unavailable,tracks,onReview,onSave,onEdit}:{
 vi:boolean;ready?:number;target?:number;onContinue?:()=>void;recovered?:boolean;unavailable?:boolean;
 tracks?:readonly {title:string;artist:string;album?:string}[];onReview?:()=>void;onSave?:()=>void;onEdit?:()=>void;
}){
 if(unavailable)return <Text testID="dj-goal-unavailable" accessibilityLiveRegion="polite" style={s.trackMeta}>
   {vi?'Không thể mở lại bản nháp này.':'This draft can’t be reopened.'}</Text>;
 if(ready===undefined||target===undefined||!Number.isSafeInteger(ready)||!Number.isSafeInteger(target)||ready<=0||ready>target||(!recovered&&ready===target))return null;
 const complete=ready===target;
 const remaining=remainingGoalLabel(target-ready,vi);
 const title=recovered?(complete?(vi?`Đã giữ đủ ${ready}/${target} bài`:`Kept all ${ready} of ${target} tracks`):
   (vi?`Đã giữ ${ready}/${target} bài`:`Kept ${ready} of ${target} tracks`)):
   ((vi?'Bản mix hiện có':'Current mix')+' · '+ready+'/'+target+(vi?' bài':' tracks'));
 // No local cache of restored metadata. The host reads on demand, validates every row
 // against the current source/recipient, and drops the projection when a grant changes.
 const expanded=!!(recovered&&onReview&&tracks&&tracks.length===ready);
 const reviewLabel=expanded?(vi?'Thu gọn danh sách đã giữ':'Hide kept tracks'):
   (vi?`Xem ${ready} bài đã giữ`:`View ${ready} kept ${ready===1?'track':'tracks'}`);
 return <View testID="dj-goal-progress" style={s.goalProgress}>
   <Text style={s.goalTitle}>{title}</Text>
   {recovered&&onReview&&<Tap testID="dj-review-kept-tracks" accessibilityRole="button" aria-expanded={expanded}
    accessibilityState={{expanded}} onPress={onReview} feedback="opacity" style={s.continueAction}>
    <Text style={s.continueLabel}>{reviewLabel}</Text><Ionicons name={expanded?'chevron-up':'chevron-down'} size={14} color={UI.gold}/>
   </Tap>}
   {expanded&&tracks&&<View testID="dj-kept-tracks" style={s.keptList}>{tracks.map((track,index)=>
    <View key={index} style={s.resultRow}><Text style={s.resultIndex}>{index+1}.</Text><View style={s.stepBody}>
     <Text style={s.trackTitle}>{track.title}</Text><Text style={s.trackMeta}>{[track.artist,track.album].filter(Boolean).join(' · ')}</Text>
    </View></View>)}</View>}
   {expanded&&onEdit&&<Tap testID="dj-edit-kept-mix" accessibilityRole="button" onPress={onEdit} style={s.continueAction}>
     <Ionicons name="options-outline" size={15} color={UI.gold}/><Text style={s.continueLabel}>{vi?'Mở bản nháp để chọn và chỉnh':'Open draft to choose & edit'}</Text></Tap>}
   {complete&&expanded&&onSave&&<Tap testID="dj-save-kept-mix" accessibilityRole="button" onPress={onSave} style={s.saveKept}>
     <Ionicons name="bookmark-outline" size={16} color={UI.bg}/><Text style={s.saveLabel}>{vi?'Lưu playlist':'Save playlist'}</Text>
   </Tap>}
   {!complete&&onContinue&&<><Tap testID="dj-continue-public-goal" feedback="opacity" accessibilityRole="button"
    accessibilityHint={vi?'Gửi lượt tìm mới và giữ các bài đã xác minh.':'Start a new request and keep the verified tracks.'}
    onPress={onContinue} style={s.continueAction}><Text style={s.continueLabel}>{remaining}</Text>
    <Ionicons name="arrow-forward" size={15} color={UI.gold}/></Tap>
    <Text style={s.trackMeta}>{vi?'Lượt tìm mới, giữ các bài đã có.':'Starts a new search and keeps your picks.'}</Text></>}
 </View>;
}
export function DjRecordingComparison({vi,active,comparison,validate}:{
 vi:boolean;active:boolean;comparison:CatalogueComparison;validate:(track:Track)=>Promise<boolean>;
}){
 const {relationship,leftSeconds,rightSeconds}=comparison.result;
 const verdict=relationship==='same_recording' ? (vi?'Cùng bản thu':'Same recording') :
   relationship==='different_recordings' ? (vi?'Hai bản thu khác nhau':'Different recordings') :
   (vi?'Chưa xác minh quan hệ giữa hai bản thu':'The relationship between these recordings is unverified');
 const time=(seconds:number)=>seconds>0?`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`:
   (vi?'Chưa rõ thời lượng':'Duration unknown');
 return <View testID="dj-recording-comparison" style={s.goalProgress}>
   <Text accessibilityRole="header" style={s.goalTitle}>{vi?'Đối chiếu hai bản thu':'Recording comparison'}</Text>
   <Text style={s.trackMeta}>{verdict}</Text>
   <DjDraftAudition vi={vi} active={active} tracks={comparison.rows.map(item=>item.track)} validate={validate}>{control=>
     <View>{comparison.rows.map(({row,track},index)=><View key={row.key} style={[s.resultRow,{alignItems:'center'}]}>
       <View style={s.stepBody}>
         <Text style={s.trackTitle}>{row.title}</Text>
         <Text style={s.trackMeta}>{[row.artist,row.edition].filter(Boolean).join(' · ')}</Text>
         <Text style={s.trackMeta}>{time(index===0?leftSeconds:rightSeconds)}</Text>
       </View>
       {control(track,index)}
     </View>)}</View>
   }</DjDraftAudition>
 </View>;
}
export function DjQueueTimingCard({vi,timing,onOpen}:{
 vi:boolean;timing:{known:number;unknown:number;skipped:number;variableOrder:boolean};onOpen?:()=>void;
}){
 const measured=timing.known>0;
 const clock=Math.floor(timing.known/60)+':'+String(timing.known%60).padStart(2,'0');
 return <View testID="dj-queue-timing-card" style={s.goalProgress}>
   <Text style={s.goalTitle}>{vi?'Thời lượng sau bài hiện tại':'Time after the current track'}</Text>
   {measured&&<Text style={s.trackTitle}>{vi?`${clock} đã biết`:`${clock} measured`}</Text>}
   {!!timing.unknown&&<Text style={s.trackMeta}>{vi?`${timing.unknown} bài chưa rõ thời lượng`:`${timing.unknown} tracks with unknown duration`}</Text>}
   {!!timing.skipped&&<Text style={s.trackMeta}>{vi?`${timing.skipped} bài bị bỏ qua`:`${timing.skipped} tracks excluded`}</Text>}
   {!measured&&!timing.unknown&&!timing.skipped&&<Text style={s.trackMeta}>{vi?'Hàng chờ không còn bài sau.':'No upcoming tracks.'}</Text>}
   {timing.variableOrder&&<Text style={s.trackMeta}>{vi?'Trộn hoặc lặp có thể đổi lượt phát.':'Shuffle or repeat may change actual playback.'}</Text>}
   {onOpen&&<Tap accessibilityRole="button" accessibilityLabel={vi?'Mở hàng chờ':'Open queue'} style={s.continueAction} onPress={onOpen}>
    <Text style={s.continueLabel}>{vi?'Mở hàng chờ':'Open queue'}</Text><Ionicons name="chevron-forward" size={15} color={UI.gold}/>
   </Tap>}
 </View>;
}
// One compact status per turn. Details are real tool events, plus optional provider-public summary.
export function DjToolReceipt({vi,log,live,phase,outcome,waiting,summary,evidence}:{vi:boolean;log:DjTurnActivity;live?:boolean;
 phase?:DjLivePhase;outcome?:DjTurnOutcome;waiting?:boolean;summary?:string;evidence?:DjReceiptEvidence}){
 const [open,setOpen]=useState(false);
 const active=live?log.steps.find(s=>s.phase==='running'):undefined;
 const previous=live&&!active&&(!phase||phase==='waiting'||phase==='checking')?log.steps[log.steps.length-1]:undefined;
 const prior=previous&&previous.phase!=='running'?previousMilestone(previous,vi):undefined;
 const hasDetails=log.steps.length>0||!!summary;
 const head=live?(active?toolActivityName(active.tool,vi)+'…':phase?phaseText[phase][vi?0:1]:(vi?'DJ đang trả lời…':'DJ is responding…')):
   ((outcome?outcomeText[outcome][vi?0:1]:(vi?'Hoạt động':'Activity'))+' · '+log.total+
     (vi?' bước':log.total===1?' step':' steps')+(!outcome&&waiting?(vi?' · Chờ bạn chọn':' · Ready to review'):''));
 const finishedSearches=open&&!live?log.steps.filter(st=>st.tool==='dj-search-catalogue'&&st.phase==='done'&&(st.count??0)>0):[];
 const countsOnly=finishedSearches.length>0&&!finishedSearches.some(st=>evidence?.canOpen(st.ordinal));
 const detailLabel=vi?'Các bước DJ đã thực hiện':'DJ activity details';
 const contents=<><Ionicons name={live?'radio-outline':'list-outline'} size={15} color={live?UI.gold:UI.text2}/>
   <View style={s.statusCopy}><Text testID="dj-task-phase" accessibilityLiveRegion={live?'polite':'none'} style={s.stepLabel}>{head}</Text>
    {!!prior&&!open&&<Text testID="dj-last-milestone" style={s.trackMeta}>{prior}</Text>}</View>{hasDetails&&<Ionicons name={open?'chevron-up':'chevron-down'} size={13} color={UI.text2}/>}</>;
 if(!live&&!log.steps.length)return null;
 return <View style={s.receipt}>{hasDetails?<Tap accessibilityRole="button" aria-expanded={open} accessibilityState={{expanded:open}}
   accessibilityLabel={detailLabel+', '+head+(prior&&!open?', '+prior:'')} testID="dj-tool-receipt" style={s.receiptHead} onPress={()=>setOpen(v=>!v)}>{contents}</Tap>:
   <View testID="dj-run-status" style={s.receiptHead}>{contents}</View>}
   {open&&hasDetails&&<View style={s.steps}>{log.total>log.steps.length&&<Text style={s.stepLabel}>{vi?'Các bước gần nhất':'Latest steps'}</Text>}
    <SearchSteps key={evidence?.revision} vi={vi} steps={log.steps} evidence={evidence} live={live}/>
    {countsOnly&&<Text style={s.trackMeta} testID="dj-counts-only">{vi?'Ở đây chỉ xem được số kết quả tìm kiếm, không có danh sách bài.':'Only the search counts are available here, not the track lists.'}</Text>}
    {live&&!!summary&&<View><Text style={s.stepLabel}>{vi?'Tóm tắt từ mô hình':'Model summary'}</Text><Text selectable style={s.copy}>{summary}</Text></View>}
   </View>}
 </View>;
}
const s=themedSheet(()=>({
 invite:{alignItems:'center',gap:14},
 headline:{fontFamily:DISPLAY_SERIF,fontSize:29,lineHeight:37,fontWeight:'600',letterSpacing:-.8,color:UI.text,textAlign:'center'},
 statusCopy:{flexShrink:1,minWidth:0,gap:2},
 goalProgress:{alignItems:'flex-start',borderLeftColor:UI.fg(.20),borderLeftWidth:2,paddingLeft:10,paddingVertical:3},
 keptList:{alignSelf:'stretch',gap:6,paddingBottom:4},
 saveKept:{alignSelf:'flex-start',maxWidth:'100%',minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,paddingHorizontal:13,borderRadius:10,backgroundColor:UI.gold},
 saveLabel:{fontSize:13,lineHeight:19,fontWeight:'700',color:UI.bg,flexShrink:1},
 goalTitle:{fontSize:13,lineHeight:19,fontWeight:'600',color:UI.text2},
 continueAction:{minHeight:44,maxWidth:'100%',flexDirection:'row',gap:6,alignItems:'center'},
 continueLabel:{fontSize:13,lineHeight:19,fontWeight:'700',color:UI.gold,flexShrink:1},
 receipt:{alignSelf:'stretch'},receiptHead:{flexDirection:'row',alignItems:'center',alignSelf:'flex-start',gap:7,minHeight:44,paddingHorizontal:3},
 stepLabel:{fontSize:13,lineHeight:18,color:UI.text2,fontWeight:'600'},steps:{paddingBottom:7,paddingLeft:10,borderLeftColor:UI.fg(.15),borderLeftWidth:1,gap:7},step:{flexDirection:'row',alignItems:'baseline',gap:9},ordinal:{fontSize:11,fontWeight:'700',color:UI.gold},copy:{flex:1,color:UI.text2,fontSize:13,lineHeight:19},
 stepBody:{flex:1,minWidth:0},stepName:{fontSize:13,lineHeight:19,color:UI.text2},
 inspectHead:{minHeight:44,flexDirection:'row',gap:8,alignItems:'center',paddingVertical:3,paddingRight:4},inspectLink:{fontSize:12.5,fontWeight:'700',color:UI.gold},
 results:{borderLeftColor:UI.fg(.2),borderLeftWidth:1,paddingLeft:10,marginTop:2,marginBottom:6,gap:8},
 resultRow:{flexDirection:'row',alignItems:'baseline',gap:5},resultIndex:{fontSize:11,color:UI.text2,fontVariant:['tabular-nums']},
 trackTitle:{fontSize:15,lineHeight:21,color:UI.text,fontWeight:'600'},trackMeta:{fontSize:13,lineHeight:18,color:UI.text2},
 picked:{fontSize:12.5,lineHeight:18,fontWeight:'700',color:UI.gold}
}));
