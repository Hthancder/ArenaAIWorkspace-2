// Original local illustration. No remote album artwork or player metadata is needed.
import React,{useRef,useState,useSyncExternalStore} from 'react';
import {Animated,Easing,Text,View,useWindowDimensions} from 'react-native';
import {useBarWave} from './miuMotion';
import {ListeningStage} from './DjRoomPrint';
import Svg,{Circle,G,Path,Rect} from 'react-native-svg';
import {DISPLAY_SERIF} from '../../constants/theme';
import {Ionicons} from '@expo/vector-icons';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {issueCaption,pendingReadCaption,problem,toolProgress,type DjTurnOutcome} from './djActivityStatus';
import {fitStep,musicStep,scheduleDrafted,liveQueueLookup,stepSources,stepWebReason,webTool,type DjTurnActivity,type DjTurnStep} from './djTurnActivity';
import {djWebEpoch,subscribeDjWeb} from '../../services/ai-dj/djWebSources';
import {DjToolSources} from './DjToolSources';
import type { CatalogueComparison } from '../../services/ai-dj/catalogueEvidence';
import type { Track } from '../../types/music';
import { DjDraftAudition } from './DjDraftAudition';
import {remainingGoalLabel} from '../../services/ai-dj/partialGoal';

// A seven-inch record slipping out of its printed sleeve, echoing HolySic's halo.
function Sleeve(){
 return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
   <Svg width={156} height={120} viewBox="0 0 132 102">
     <G rotation={-8} origin="64,52">
       <Circle cx={86} cy={53} r={39} fill="#17171D" stroke="#53535B" strokeWidth={0.8}/>
       {[36,34,32,30,26,24,22,19].map(r=><Circle key={r} cx={86} cy={53} r={r} fill="none" stroke="#48474B" strokeWidth={0.65}/>)}
       <Path d="M86 53L89 16A37 37 0 0 1 104 21ZM86 53L104 85A37 37 0 0 1 92 89Z" fill="#FFFFFF" opacity={0.12}/>
       <Path d="M101 19A37 37 0 0 1 121 41M122 47L122 49" fill="none" stroke="#E6DFC6" opacity={0.4} strokeWidth={0.9}/>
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

export function DjChatInvite({vi,companion,compact,voice}:{vi:boolean;voice?:'short'|'story'|'custom';companion?:React.ReactNode;compact?:boolean}){
 const {height,fontScale}=useWindowDimensions();
 return <View style={s.invite} testID="dj-listening-room">
   {!compact && height>=540 && fontScale<1.7 && (companion?<ListeningStage>{companion}</ListeningStage>:<Sleeve/>)}
   <Text accessibilityRole="header" style={s.headline}>{voice==='short'?(vi?'Chọn một bài nhé?':'Shall we pick a song?'):
     voice==='story'?(vi?'Hôm nay mình nghe gì cùng nhau?':'What shall we explore together?'):
     voice==='custom'?(vi?'Mình bắt đầu từ đâu nhỉ?':'Where shall we begin?'):
     (vi?'Hôm nay nghe gì?':'What shall we play?')}</Text>
 </View>;
}
// Tool labels come from the application's registered operations, not model prose/payloads.
const toolNames:Readonly<Record<string,readonly [string,string]>>={
 'dj-search-catalogue':['Tra danh mục nhạc','Search the catalogue'],
 'dj-now-playing':['Xem bài đang phát','Read now playing'],
 'dj-read-queue':['Xem hàng chờ','Read the queue'],
 'dj-plan-player':['Soạn điều khiển phát','Prepare player controls'],
 'dj-plan-next':['Soạn thứ tự phát tiếp','Preview upcoming order'],
 'dj-propose-queue':['Chuẩn bị đề xuất nhạc','Prepare a music proposal'],
 'dj-last-proposal':['Xem đề xuất vừa rồi','Read the last proposal'],
 'dj-find-saved-tracks':['Tìm trong nhạc đã lưu','Search saved music'],
 'dj-suggest-memory':['Kiểm tra đề nghị ghi nhớ','Check note suggestion'],
 'dj-propose-role':['Soạn vai trò','Draft role'],
 'dj-propose-schedule':['Soạn lịch theo yêu cầu','Draft a custom schedule'],
 'dj-propose-schedule-edit':['Đề xuất sửa lịch','Propose schedule change'],
 'dj-recall-personal-notes':['Tìm ghi nhớ liên quan','Find relevant notes'],
 'dj-listening-patterns':['Xem thói quen nghe','Check listening patterns'],
 'dj-song-details':['Đọc chi tiết bản thu','Read recording details'],
 'dj-recall-listening-day':['Xem lại một ngày nghe','Review a listening day'],
 'dj-compare-recordings':['So sánh bản thu','Compare recordings'],
 'dj-inspect-selection':['Kiểm tra mục đã chọn','Check the selected item'],
 'dj-fit-selection':['Xếp bài theo yêu cầu','Fit the mix to your brief'],
 'dj-web-search':['Tìm trên web','Search the web'],
 'dj-web-read':['Đọc trang web','Read a web page'],
};
export const toolActivityName=(id:string,vi:boolean)=>toolNames[id]?.[vi?0:1]??(vi?'Công cụ DJ':'DJ tool');
const toolIcons:Readonly<Record<string,keyof typeof Ionicons.glyphMap>>={
 'dj-search-catalogue':'search-outline','dj-now-playing':'musical-note-outline','dj-read-queue':'list-outline','dj-plan-next':'reorder-three-outline','dj-plan-player':'time-outline',
 'dj-propose-queue':'albums-outline','dj-last-proposal':'albums-outline','dj-find-saved-tracks':'heart-outline',
 'dj-propose-role':'person-outline','dj-propose-schedule':'calendar-outline',
 'dj-suggest-memory':'bookmark-outline','dj-propose-schedule-edit':'calendar-outline',
 'dj-listening-patterns':'stats-chart-outline','dj-song-details':'disc-outline',
 'dj-recall-personal-notes':'book-outline','dj-recall-listening-day':'time-outline',
 'dj-compare-recordings':'git-compare-outline','dj-inspect-selection':'headset-outline',
 'dj-fit-selection':'timer-outline',
 'dj-web-search':'globe-outline','dj-web-read':'reader-outline',
};
const sourceCount=(n:number,vi:boolean)=>vi?n+' nguồn web':n+(n===1?' web source':' web sources');

function describeStep(step:DjTurnStep,vi:boolean,live=false,showMusic=false):string{
 if(step.phase==='running')return vi?'Đang thực hiện':'In progress';
 if(step.phase==='blocked')return vi?'Chưa thực hiện':'Not run';
 if(step.phase==='unconfirmed')return vi?'Chưa xác nhận kết quả':'Outcome unconfirmed';
 if(step.phase==='failed')return vi?'Không hoàn tất':'Failed';
 if(webTool(step.tool)){
   const reason=stepWebReason(step,vi);
   if(reason)return reason;
   if(step.count){
     const sources=stepSources(step);
     if(!sources.length)return vi?'Nguồn đã hết hạn':'Sources expired';
     return step.tool==='dj-web-read'?'['+sources[0].id.slice(1)+']  '+sources[0].domain:sourceCount(sources.length,vi);
   }
 }
 if(step.tool==='dj-fit-selection')return fitStep(step,vi)??(step.outcome==='unaccepted'||step.outcome==='empty'?
   (vi?'Chưa xác minh được cách xếp':'No verified match'):(vi?'Đã kiểm tra':'Checked'));
 if(scheduleDrafted(step))return vi?'Đã soạn bản nháp để bạn xem':'Prepared a draft for review';
 const music=(live||showMusic)&&musicStep(step);
 if(music){
   if(music.kind==='window'){
     const {seconds,period}=music;
     if(music.order==='duration'&&seconds!==undefined){
       const date=(d:string)=>vi?d.slice(8)+'/'+d.slice(5,7):d.slice(5,7)+'/'+d.slice(8);
       const span=period?(period.start===period.end?date(period.start):date(period.start)+'–'+date(period.end))+' · ':'';
       const pad=(n:number)=>String(n).padStart(2,'0');
       const time=(seconds>=3600?Math.floor(seconds/3600)+':'+pad(Math.floor(seconds/60)%60):Math.floor(seconds/60))+':'+pad(seconds%60);
       return span+time+' · '+(vi?music.plays+' lượt nghe':music.plays+(music.plays===1?' play':' plays'))+
         (music.partial?(vi?' · một phần':' · partial'):'');
     }
     const order=music.order==='duration'?(vi?'Thời lượng nghe':'Time listened'):music.order==='recent'?(vi?'Gần đây':'Latest'):(vi?'Hay nghe':'Frequent');
     const n=music.recordings,p=music.plays;
     return order+' · '+(vi?`${p} lượt nghe, ${n} bản thu`:`${p} ${p===1?'play':'plays'}, ${n} ${n===1?'recording':'recordings'}`)+
       (music.partial?(vi?' · một phần':' · partial'):'');
   }
   if(music.kind==='saved'){
     if(music.reason==='name_required')return vi?'Cần tên playlist hoặc album trong tin nhắn':'Name the playlist or album in your message';
     if(music.reason==='ambiguous')return vi?'Nhiều playlist trùng tên':'Multiple playlists share this name';
     if(music.reason==='not_found')return vi?'Chưa tìm thấy playlist này':'Playlist not found';
     if(music.reason==='unavailable')return vi?'Chưa đọc được nhạc đã lưu':'Saved music unavailable';
     return (vi?music.count+' bài phù hợp':music.count+(music.count===1?' match':' matches'))+
       (music.partial?(vi?' · một phần':' · partial'):'');
   }
   const origin=music.source==='listening'?(vi?'Đã nghe':'Listening history'):music.source==='liked'?(vi?'Đã thích':'Liked'):'Playlist';
   return origin+(music.lyrics==='unused'?'':music.lyrics==='excerpt'?(vi?' · có trích đoạn lời':' · lyric excerpt'):
     music.lyrics==='private'?(vi?' · giữ lời riêng trên máy':' · private lyrics kept on device'):
     (vi?' · chưa có trích đoạn':' · no excerpt'));
 }
 const queue=live&&step.tool==='dj-read-queue'?liveQueueLookup(step):undefined;
 if(queue){
   if(queue.status==='unavailable')return vi?'Không đọc được hàng chờ':'Queue unavailable';
   if(queue.status==='query_required')return vi?'Chưa có từ khóa phù hợp':'A search phrase is needed';
   if(queue.status==='cursor_required')return vi?'Cần tra lại từ đầu':'Restart this lookup';
   if(queue.status==='scope_limit')return vi?'Đã xem đủ 8 bài cho lượt này':'Reached 8 tracks this turn';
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
 if(step.count!==undefined)return (vi?step.count+' kết quả':step.count+(step.count===1?' match':' matches'))+(step.outcome==='partial'?(vi?' · một phần':' · partial'):'');
 return vi?'Đã kiểm tra':'Checked';
}
export type DjEvidenceRow={readonly key:string;readonly title:string;readonly artist:string;readonly edition?:string;readonly selected?:boolean};
export interface DjReceiptEvidence {
 readonly revision:string;
 readonly selected?:readonly string[];
 renderRows?:(ordinal:number,rows:readonly DjEvidenceRow[],first:React.Ref<View>,collapse:()=>void)=>React.ReactNode;
 canOpen:(ordinal:number)=>boolean;
 read:(ordinal:number)=>Promise<readonly DjEvidenceRow[]|undefined>;
}
type OpenResults={ordinal:number;rows?:readonly DjEvidenceRow[];unavailable?:boolean};

function SearchSteps({vi,steps,evidence,live,waitingOnListener,showMusic,takeSearch,reveal}:{vi:boolean;takeSearch:()=>number|undefined;reveal?:(row:View)=>void;showMusic?:boolean;steps:DjTurnActivity['steps'];evidence?:DjReceiptEvidence;live?:boolean;waitingOnListener?:boolean}){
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
 // A direct tap on “View 5 tracks” opens the one matching snapshot. Never
 // choose a search on a multi-step turn or read again on a grant change.
 const firstResult=useRef<View>(null);
 React.useEffect(()=>{
   if(!detail?.rows||!reveal)return;
   const frame=requestAnimationFrame(()=>{if(firstResult.current)reveal(firstResult.current);});
   return ()=>cancelAnimationFrame(frame);
 },[detail?.rows,reveal]);
 React.useEffect(()=>{
   const ordinal=takeSearch();
   if(ordinal===undefined)return;
   const step=steps.find(s=>s.ordinal===ordinal);
   if(step&&evidence?.canOpen(ordinal))toggle(step);
 },[]);
 const {repaired}=toolProgress({steps,total:steps.length});
 return <>{steps.map((step,i)=>{
   const sources=webTool(step.tool)?stepSources(step):[];
   const inspect=step.tool==='dj-search-catalogue'&&step.phase==='done'&&(step.count??0)>0&&evidence?.canOpen(step.ordinal);
   const expanded=!!inspect&&detail?.ordinal===step.ordinal;
   const title=toolActivityName(step.tool,vi);
   const active=step.phase==='running';
   const waiting=active&&step.tool==='dj-web-search'&&waitingOnListener;
   const retried=repaired.has(step.ordinal);
   const issue=!active&&!retried&&!!problem(step);
   const caption=(waiting?(vi?'Chờ bạn cho phép':'Waiting for approval'):inspect
     ? (vi?(expanded?'Thu gọn '+step.count+' bài':'Xem '+step.count+' bài'):
       (expanded?'Hide ':'View ')+step.count+(step.count===1?' track':' tracks'))
     : describeStep(step,vi,live,showMusic))+
     (step.sourceRetry?(vi?' · Đã thử lại nguồn một lần':' · Retried source once'):'');
   const coverage=live||showMusic?musicStep(step):undefined;
   const observation=coverage?.kind==='window'?coverage.observed:undefined;
   const label=<View style={s.stepBody}>
     <Text style={s.stepName}><Text style={s.stepNumber}>{step.ordinal}. </Text>{title}</Text>
     <Text style={[s.stepLabel,(active||inspect)&&s.inspectLink]}>{caption}{retried?(vi?' · Đã có kết quả ở lần sau':' · A later attempt succeeded'):''}</Text>
     {observation&&<Text testID="dj-window-coverage" style={s.stepLabel}>
       {observation.days===1?(vi?'Chỉ có dữ liệu của một ngày trong phạm vi này.':'Only one listening day in these results.'):
         vi?observation.days+' ngày có nghe'+(observation.returned?' · '+observation.returned+' bản trong kết quả xuất hiện ở nhiều ngày.':'.'):
          observation.days+' listening days'+(observation.returned?' · '+observation.returned+' shown on more than one day.':'.')}
     </Text>}
   </View>;
   return <View key={step.ordinal} style={s.step} testID={'dj-activity-step-'+step.ordinal}>
     <View style={s.rail} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
       <Ionicons name={issue?'alert-circle-outline':toolIcons[step.tool]??'radio-outline'} size={17} color={active||issue?UI.gold:UI.text2}/>
       {i<steps.length-1&&<View style={s.rule}/>}
     </View>
     <View style={s.stepBody}>
       {inspect?<Tap feedback="opacity" accessibilityRole="button" accessibilityState={{expanded}} aria-expanded={expanded}
          accessibilityLabel={vi?`Bước ${step.ordinal}, ${title}: ${caption}`:`Step ${step.ordinal}, ${title}: ${caption}`}
          testID={'dj-search-results-'+step.ordinal} style={s.inspectHead} onPress={()=>toggle(step)}>
         {label}
         <Ionicons name={expanded?'chevron-up':'chevron-down'} size={15} color={UI.gold}/>
       </Tap>:<View style={s.inspectHead}>{label}</View>}
       {!!sources.length&&<DjToolSources sources={sources} vi={vi} read={step.tool==='dj-web-read'}/>}
       {expanded&&detail&&<View testID={'dj-search-detail-'+step.ordinal} style={s.results}>
         {detail.rows?evidence?.renderRows?.(step.ordinal,detail.rows,firstResult,()=>setDetail(null))??<>{detail.rows.map((row,index)=>{
           const picked=evidence?.selected?.includes(row.key);
           const meta=[row.artist,row.edition].filter(Boolean).join(' · ');
           return <View key={index+':'+row.key} ref={index===0?firstResult:undefined} collapsable={index!==0} style={s.resultRow}>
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
export type {DjTurnOutcome} from './djActivityStatus';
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
// A single transform animation for the active row only. Bar height is a
// decorative live signal, never a percent, estimated duration or audio level.
const signalLevels=[
 [.32,.46,.75,.61,.46,.61,.75,.46,.32], [.68,.6,.44,.65,.94,.65,.44,.6,.68],
 [1,.88,.63,.46,.36,.46,.63,.88,1], [.54,.72,1,.9,.74,.9,1,.72,.54],
 [.27,.33,.46,.55,.6,.55,.46,.33,.27],
];
const WaitMark=React.memo(function WaitMark({animate}:{animate:boolean}){
 const bars=useBarWave(animate,1520,signalLevels);
 return <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.signal}>
   {bars.map((scaleY,i)=><Animated.View key={i} style={[s.bar,{transform:[{scaleY}]}]}/>)}
 </View>;
});
// Open on a user tap or at a real phase boundary, never on each SSE
// packet. Keep layout fixed; leaving the app or enabling Reduce Motion
// jumps to the final state without replaying the transition on return.
function StageAppear({animate,children,detail=false}:{animate:boolean;children:React.ReactNode;detail?:boolean}){
 const [progress]=useState(()=>new Animated.Value(animate?0:1));
 React.useLayoutEffect(()=>{
   if(!animate){progress.setValue(1);return;}
   const entrance=Animated.timing(progress,{toValue:1,duration:detail?175:245,
     easing:Easing.out(Easing.cubic),isInteraction:false,useNativeDriver:true});
   entrance.start();
   return ()=>entrance.stop();
 },[animate,detail,progress]);
 const range=(outputRange:number[])=>progress.interpolate({inputRange:[0,1],outputRange});
 return <Animated.View style={[detail?s.steps:undefined,{opacity:range([.25,1]),transform:detail?
   [{translateY:range([-5,0])}]:[{translateX:range([-3,0])},{scale:range([.78,1])}]}]}>
   {children}
 </Animated.View>;
}
// Only the host's confirmed, live note receipt gets an accent; never a
// model's suggestion, replayed history or an error.
export function DjMemoryMark({animate}:{animate:boolean}){
 return <StageAppear animate={animate}>
   <Ionicons name="bookmark" size={13} color={UI.gold}/>
 </StageAppear>;
}
const phaseIcons:Partial<Record<DjLivePhase,keyof typeof Ionicons.glyphMap>>={
 preparing:'disc-outline',checking:'options-outline',writing:'pencil-outline',tool:'radio-outline',
};
const LiveMark=React.memo(function LiveMark({animate,tool,phase,ordinal}:{
 animate:boolean;tool?:string;phase?:DjLivePhase;ordinal?:number;
}){
 const name=tool?(toolIcons[tool]??'radio-outline'):phase&&phaseIcons[phase];
 if(!name)return <WaitMark animate={animate}/>;
 return <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.signal}>
   <StageAppear key={tool?tool+':'+ordinal:phase} animate={animate}>
    <Ionicons name={name} color={UI.gold} size={17}/>
   </StageAppear>
 </View>;
});
// One compact status per turn. Details are real tool events, plus optional provider-public summary.
export function DjToolReceipt({vi,log,live,phase,outcome,waiting,summary,notice,evidence,trailingMenu,showMusic,animate=false,waitingOnListener,onInspect,reveal}:{
 vi:boolean;log:DjTurnActivity;live?:boolean;showMusic?:boolean;animate?:boolean;trailingMenu?:boolean;waitingOnListener?:boolean;onInspect?:(open:boolean)=>void;reveal?:(row:View)=>void;
 phase?:DjLivePhase;outcome?:DjTurnOutcome;waiting?:boolean;summary?:string;notice?:string;evidence?:DjReceiptEvidence}){
 const [open,setOpen]=useState(false);
 const tappedSearch=useRef<{revision:string;ordinal:number}|undefined>(undefined);
 useSyncExternalStore(subscribeDjWeb,djWebEpoch,djWebEpoch);
 const active=live?log.steps.find(s=>s.phase==='running'):undefined;
 const previous=live&&!active&&(!phase||phase==='waiting'||phase==='checking')?log.steps[log.steps.length-1]:undefined;
 const prior=previous&&previous.phase!=='running'?previousMilestone(previous,vi):undefined;
 const hasDetails=log.steps.length>0||!!summary||!!notice;
 const emptySearch=log.steps.some(st=>st.tool==='dj-search-catalogue'&&st.phase==='done'&&st.outcome==='empty');
 const webSteps=log.steps.filter(step=>webTool(step.tool));
 const nSources=new Set(webSteps.flatMap(step=>stepSources(step).map(source=>source.id))).size;
 const {unresolved,draft,search}=toolProgress(log);
 const pending=outcome==='unconfirmed'&&pendingReadCaption(log,vi);
 const musicSearches=log.steps.filter(step=>step.tool==='dj-search-catalogue'&&step.phase==='done'&&step.count&&evidence?.canOpen(step.ordinal));
 const musicHint=musicSearches.length>1?(vi?'Xem các lượt tìm':'View searches'):
   musicSearches.length===1?(vi?'Xem '+musicSearches[0].count+' bài':(musicSearches[0].count===1?'View 1 track':'View '+musicSearches[0].count+' tracks')):undefined;
 function toggleDetails(){
   tappedSearch.current=!live&&!open&&log.total===1&&musicSearches.length===1&&evidence
     ? {revision:evidence.revision,ordinal:musicSearches[0].ordinal}:undefined;
   onInspect?.(!open);setOpen(!open);
 }
 // A revision remount cannot re-open an old snapshot without another tap.
 function takeSearch(){
   const pending=tappedSearch.current;
   tappedSearch.current=undefined;
   return pending&&pending.revision===evidence?.revision?pending.ordinal:undefined;
 }
 const general=vi?'Hoạt động':'Activity';
 // A failed attempt stays in the timeline, but it is not a failed goal.
 // Prefer a useful, inspectable result; never imply that a draft was saved.
 const priorDraft=draft?(vi?'Đã chuẩn bị '+draft+' bài':draft===1?'1 track prepared':draft+' tracks prepared'):undefined;
 const noMatches=emptySearch&&!musicHint&&!priorDraft&&!search?(vi?'Không có bài khớp':'No matching tracks'):undefined;
 const headline=unresolved?issueCaption(unresolved,vi):
    musicHint??(nSources?sourceCount(nSources,vi):priorDraft??noMatches??general);
 const settled=outcome==='ready'?(musicHint??outcomeText.ready[vi?0:1]):
   pending?pending:outcome?outcomeText[outcome][vi?0:1]:waiting?(vi?'Chờ bạn chọn':'Ready to review'):headline;
 const showInterruptedResult=outcome==='interrupted'&&!!musicHint&&!live;
 const head=waitingOnListener?(vi?'Chờ bạn cho phép tìm trên web':'Waiting for web search approval'):
   showInterruptedResult ? (musicHint+' · '+(vi?'Lời đáp bị ngắt':'Reply interrupted')) :
   live&&open&&active?(vi?'Đang thực hiện bước '+active.ordinal:'Running step '+active.ordinal):
   live?(active?toolActivityName(active.tool,vi)+'…':phase?phaseText[phase][vi?0:1]:(vi?'DJ đang trả lời…':'DJ is responding…')):
   (settled+' · '+log.total+(vi?' bước':log.total===1?' step':' steps'));
 const finishedSearches=open&&!live?log.steps.filter(st=>st.tool==='dj-search-catalogue'&&st.phase==='done'&&(st.count??0)>0):[];
 const countsOnly=finishedSearches.length>0&&!finishedSearches.some(st=>evidence?.canOpen(st.ordinal));
 const detailLabel=vi?'Các bước DJ đã thực hiện':'DJ activity details';
 const stopped=outcome==='stopped',issue=!live&&(!!unresolved||outcome==='interrupted'||outcome==='unconfirmed'||outcome==='failed');
 const icon=waitingOnListener?'hand-left-outline':stopped?'stop-circle-outline':showInterruptedResult?'search-outline':issue?'alert-circle-outline':
    outcome==='ready'||waiting?'list-outline':nSources?'globe-outline':musicHint||noMatches?'search-outline':
      log.total===1?(toolIcons[log.steps[0]?.tool]??'list-outline'):'list-outline';
 const contents=<>{live&&!waitingOnListener?<LiveMark animate={animate} tool={active?.tool} ordinal={active?.ordinal} phase={phase}/>:<Ionicons name={icon} size={17} color={issue||waitingOnListener?UI.gold:UI.text2}/>}
   <View style={s.statusCopy}><Text testID="dj-task-phase" accessibilityLiveRegion={live?'polite':'none'}
      style={[s.phase,live&&s.running,!!musicHint&&!live&&(!issue||showInterruptedResult)&&s.actionable]}>{head}</Text>
    {!!prior&&!open&&<Text testID="dj-last-milestone" style={s.trackMeta}>{prior}</Text>}</View>
    {hasDetails&&<Ionicons name={open?'chevron-up':'chevron-down'} size={14} color={UI.text2}/>}</>;
 if(!live&&!log.steps.length)return null;
 return <View style={s.receipt}>{hasDetails?<Tap accessibilityRole="button" aria-expanded={open} accessibilityState={{expanded:open}}
   accessibilityLabel={detailLabel+', '+head+(prior&&!open?', '+prior:'')} testID="dj-tool-receipt"
   feedback="opacity" style={[s.receiptHead,trailingMenu&&s.withMenu]} onPress={toggleDetails}>{contents}</Tap>:
   <View testID="dj-run-status" style={s.receiptHead}>{contents}</View>}
   {open&&hasDetails&&<StageAppear animate={animate} detail>{log.total>log.steps.length&&<Text style={s.stepLabel}>{vi?'Các bước gần nhất':'Latest steps'}</Text>}
    <SearchSteps showMusic={showMusic} key={evidence?.revision}
       takeSearch={takeSearch} reveal={reveal} vi={vi} steps={log.steps} evidence={evidence} live={live} waitingOnListener={waitingOnListener}/>
    {countsOnly&&<Text style={s.trackMeta} testID="dj-counts-only">{vi?'Ở đây chỉ xem được số kết quả tìm kiếm, không có danh sách bài.':'Only the search counts are available here, not the track lists.'}</Text>}
    {!live&&notice&&<Text testID="dj-reply-notice" selectable style={s.notice}>{notice}</Text>}
    {live&&!!summary&&<View><Text style={s.stepLabel}>{vi?'Tóm tắt từ mô hình':'Model summary'}</Text><Text selectable style={s.copy}>{summary}</Text></View>}
   </StageAppear>}
 </View>;
}
const s=themedSheet(()=>({
 invite:{alignItems:'center',width:'100%',gap:7},
 headline:{fontFamily:DISPLAY_SERIF,fontSize:30,lineHeight:39,fontWeight:'600',letterSpacing:-.9,color:UI.text,textAlign:'center'},
 statusCopy:{flexShrink:1,minWidth:0,gap:3},
 signal:{height:18,width:18,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 bar:{backgroundColor:UI.gold,height:17,width:2,borderRadius:1},
 phase:{fontSize:13.5,lineHeight:19,color:UI.text2,fontWeight:'500'},
 actionable:{color:UI.text,fontWeight:'600'},
 running:{fontSize:15,lineHeight:21,fontWeight:'600',color:UI.text},
 goalProgress:{alignItems:'flex-start',borderLeftColor:UI.fg(.20),borderLeftWidth:2,paddingLeft:10,paddingVertical:3},
 keptList:{alignSelf:'stretch',gap:6,paddingBottom:4},
 saveKept:{alignSelf:'flex-start',maxWidth:'100%',minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,paddingHorizontal:13,borderRadius:10,backgroundColor:UI.gold},
 saveLabel:{fontSize:13,lineHeight:19,fontWeight:'700',color:UI.bg,flexShrink:1},
 goalTitle:{fontSize:13,lineHeight:19,fontWeight:'600',color:UI.text2},
 continueAction:{minHeight:44,maxWidth:'100%',flexDirection:'row',gap:6,alignItems:'center'},
 continueLabel:{fontSize:13,lineHeight:19,fontWeight:'700',color:UI.gold,flexShrink:1},
 receipt:{alignSelf:'stretch'},receiptHead:{flexDirection:'row',alignItems:'center',alignSelf:'flex-start',gap:9,minHeight:44,paddingHorizontal:2,paddingVertical:6},
 withMenu:{marginRight:46},
 stepLabel:{fontSize:13.5,lineHeight:19,color:UI.text2},steps:{paddingBottom:6},
 step:{flexDirection:'row',alignItems:'stretch',gap:10},
 rail:{width:21,alignItems:'center',paddingTop:8,gap:4},
 rule:{flex:1,width:1,backgroundColor:UI.fg(.18),marginBottom:-3},
 copy:{color:UI.text2,fontSize:14,lineHeight:21},
 notice:{color:UI.text2,fontSize:13,lineHeight:19,borderTopWidth:1,borderTopColor:UI.fg(.13),paddingVertical:8},
 stepBody:{flex:1,minWidth:0},stepName:{fontSize:14.5,lineHeight:21,fontWeight:'600',color:UI.text},
 stepNumber:{color:UI.text2,fontWeight:'400',fontVariant:['tabular-nums']},
 inspectHead:{minHeight:44,flexDirection:'row',gap:8,alignItems:'center',paddingTop:6,paddingBottom:9,paddingRight:4},
 inspectLink:{fontWeight:'600',color:UI.gold},
 results:{marginTop:3,marginBottom:10,gap:13,paddingLeft:4},
 resultRow:{flexDirection:'row',alignItems:'baseline',gap:8},resultIndex:{minWidth:20,fontSize:12,color:UI.text2,fontVariant:['tabular-nums']},
 trackTitle:{fontSize:15,lineHeight:21,color:UI.text,fontWeight:'600'},trackMeta:{fontSize:13,lineHeight:18,color:UI.text2},
 picked:{fontSize:12.5,lineHeight:18,fontWeight:'600',color:UI.gold}
}));
