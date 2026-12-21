import type {DjTurnActivity,DjTurnStep} from './djTurnActivity';

// Tools, the listener's goal and the provider's final answer have separate
// lifecycles. This projection is for display only. It cannot authorize a
// write, resume a job or restore the actual results of a private query.
export type DjTurnOutcome='ready'|'partial'|'interrupted'|'stopped'|'failed'|'unconfirmed';
export function problem(step:DjTurnStep){
  if(step.phase==='done')return step.outcome==='unavailable'||step.outcome==='unaccepted'?step.outcome:undefined;
  return step.phase==='running'?undefined:step.phase;
}
function useful(step:DjTurnStep){
  if(step.phase!=='done'||problem(step)||step.outcome==='empty')return false;
  switch(step.tool){
    case 'dj-search-catalogue':case 'dj-propose-queue':case 'dj-web-read':case 'dj-web-search':
      return (step.count??0)>0;
    // A second attempt delivered a validated result for this tool. That
    // alone is not a save, a playback change or a completed user goal.
    default:return true;
  }
}
export function toolProgress(log:DjTurnActivity){
  const repaired=new Set<number>();
  const later=new Set<string>();
  let unresolved: DjTurnStep|undefined;
  let draft:number|undefined, search:number|undefined;
  for(let i=log.steps.length-1;i>=0;i--){
    const step=log.steps[i], why=problem(step);
    if(why){
      if(why!=='unconfirmed' && later.has(step.tool))repaired.add(step.ordinal);
      else if(!unresolved)unresolved=step;
    }else if(useful(step)){
      later.add(step.tool);
      if(step.tool==='dj-propose-queue')draft??=step.count;
      if(step.tool==='dj-search-catalogue')search??=step.count;
    }
  }
  return {repaired,unresolved,draft,search};
}
export const issueCaption=(step:DjTurnStep,vi:boolean)=>{
  switch(problem(step)){
    case 'unavailable':return vi?'Nguồn chưa sẵn sàng':'Source unavailable';
    case 'unaccepted':return step.tool==='dj-fit-selection'?
      (vi?'Chưa khớp điều kiện':'Constraints not met'):(vi?'Chưa tạo được đề xuất':'No preview prepared');
    case 'blocked':return step.tool==='dj-suggest-memory'?(vi?'Chưa lưu ghi chú':'Note not saved'):
      step.tool==='dj-recall-personal-notes'?(vi?'Chưa tra ghi chú':'Notes not checked'):
      vi?'Không thực hiện được':'Could not run';
    case 'unconfirmed':return vi?'Chưa rõ kết quả công cụ':'Tool result unknown';
    default:return vi?'Một thao tác gặp lỗi':'A tool failed';
  }
};
export function pendingReadCaption(log:DjTurnActivity,vi:boolean){
  const {draft,search:count}=toolProgress(log);
  if(draft)return vi?'Đã chuẩn bị '+draft+' bài':draft===1?'1 track prepared':draft+' tracks prepared';
  if(count)return vi?'Đã tìm thấy '+count+' bài':count===1?'Found 1 track':'Found '+count+' tracks';
  if(log.steps.some(s=>s.phase==='done'&&s.tool==='dj-search-catalogue'&&s.outcome==='empty'))
    return vi?'Lượt tìm không có kết quả':'No search results';
}

// A model may say “Done” after a rejected action. Never ask another model
// to adjudicate that statement. The app owns negative receipts as well.
// Preserve specialist wording for actual verified results and partial goals.
export function unresolvedReply(log:DjTurnActivity,vi:boolean){
  if(!log.steps.length||!log.steps.every(s=>!!problem(s)))return;
  const step=log.steps[log.steps.length-1];
  if(step.tool==='dj-suggest-memory')return vi
    ?'Miu chưa lưu ghi chú này. Không xác minh được nội dung cần nhớ.'
    :'Miu did not save this note. The requested detail could not be verified.';
  if(step.tool==='dj-recall-personal-notes')return vi
    ?'Chưa xác minh được mục cần tra trong Bộ nhớ. Bạn có thể nêu rõ chủ đề hoặc cụm từ.'
    :'The note lookup was not verified. Try naming a topic or phrase.';
  if(step.tool==='dj-propose-queue'&&step.outcome==='unaccepted')return vi
    ?'Không có bài phù hợp trong những kết quả đã kiểm tra để tạo bản nháp. Hàng chờ không thay đổi.'
    :'No verified tracks were eligible for this draft. The queue is unchanged.';
  if(step.phase==='blocked'){
    switch(step.tool){
      case 'dj-propose-schedule':return vi
        ?'Chưa tạo lịch. Bạn muốn hẹn lúc nào và chạy bao nhiêu lần?'
        :'No schedule was created. When should it run, and how many times?';
      case 'dj-propose-schedule-edit':return vi
        ?'Lịch vẫn như cũ. Bạn muốn đổi giờ hay số lần còn lại?'
        :'The schedule is unchanged. Which time or number of remaining runs would you like?';
      case 'dj-propose-role':return vi
        ?'Chưa thay đổi vai trò. Bạn muốn Miu trò chuyện theo cách nào?'
        :'The role is unchanged. How would you like Miu to talk to you?';
      case 'dj-plan-player':return vi
        ?'Trình phát chưa đổi. Bạn muốn tua đến đâu hay dừng nhạc khi nào?'
        :'Playback is unchanged. Where should I seek, or when should the music stop?';
      case 'dj-plan-next':return vi
        ?'Hàng chờ chưa đổi. Bạn muốn đưa bài nào lên trước?'
        :'The queue is unchanged. Which track should come next?';
      case 'dj-search-catalogue':return vi
        ?'Miu chưa tra được. Bạn cho mình tên bài, nghệ sĩ hoặc thể loại nhé.'
        :'No lookup yet. Try a title, artist, or genre.';
      default:return vi?'Miu chưa làm được bước này. Bạn nói rõ thêm một chút nhé.'
        :'Miu could not complete this step. Could you clarify what you need?';
    }
  }
  if(step.phase==='failed')return vi
    ?'Thao tác đã dừng mà chưa trả về kết quả có thể xác minh.'
    :'The action stopped without a verifiable result.';
  if(step.tool==='dj-search-catalogue'&&step.outcome==='unavailable')return vi
    ?'Nguồn nhạc chưa phản hồi. Miu chưa thể xác minh kết quả tìm kiếm.'
    :'The music source did not respond. Miu could not verify the search results.';
}
