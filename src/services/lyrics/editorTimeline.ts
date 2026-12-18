import {lrcStampTimes,type LrcRow} from './lrcEdit';

type Mark = {time:number; word:boolean};
export type EditorTimeline={marks:readonly Mark[];missing:readonly number[];outside:readonly number[]};

export function editorTimeline(rows:readonly LrcRow[],text:string,offset:number,duration:number):EditorTimeline {
  const marks:Mark[]=[], missing:number[]=[], outside:number[]=[];
  let raw:string[]|undefined;
  const scale=Number.isFinite(duration)&&duration>0&&Number.isFinite(offset);
  rows.forEach((row,index)=>{
    if(row.time===null){missing.push(index);return;}
    if(!scale)return;
    const starts=row.stamps>1?lrcStampTimes((raw??=text.split('\n'))[row.line]??''):[row.time];
    let unsound=false;
    for(const at of starts){
      const time=at+offset;
      if(!Number.isFinite(time)||time<0||time>duration){unsound=true;continue;}
      marks.push({time,word:row.wordTimed});
    }
    if(unsound)outside.push(index);
  });
  return {marks,missing,outside};
}

// Rendering budget only: do not quantize edits. Keep the precise position
// of the winning start, and prefer a word-timed marker in a shared pixel.
export function editorTickPaths(marks:readonly Mark[],duration:number,width:number) {
  if(!Number.isFinite(duration)||duration<=0||!Number.isFinite(width)||width<12||!marks.length)
    return {line:'',words:''};
  const columns=Math.min(240,Math.max(1,Math.floor(width/2.25)));
  const slots:(Mark|undefined)[]=new Array(columns);
  for(const mark of marks){
    const i=Math.min(columns-1,Math.floor(mark.time/duration*columns));
    const prev=slots[i];
    if(!prev||mark.word&&!prev.word||mark.word===prev.word&&mark.time<prev.time)slots[i]=mark;
  }
  let line='',words='';
  for(const m of slots){
    if(!m)continue;
    const x=Math.min(width-1,Math.max(1,m.time/duration*width)).toFixed(2);
    if(m.word)words+='M'+x+' 1V15';else line+='M'+x+' 5V11';
  }
  return {line,words};
}

export function nextEditorIssue(rows:readonly number[],after:number) {
  return rows.find(index=>index>after)??rows[0];
}
