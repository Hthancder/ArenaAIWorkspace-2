// Local references and one-shot disclosure. No durable grant, network, assistant history,
// handle made out of a date, or serialized copy of a journal page.
import {dateForDay,type ListeningCalendar} from '../library/listeningCalendar';
import {type JournalPage,searchJournal} from '../library/journal';
import {listeningLines} from '../library/journalArchive';

export const MAX_JOURNAL_DAYS=12;
export type DayRef=Readonly<{day:string}>;
export type DayChoice=Readonly<{day:string;stats:readonly string[];note:string}>;
type Selection=Readonly<{stats:boolean;note:boolean}>;

export function inputDay(raw:string){
  const local=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw.trim());
  return local?[local[3],local[2].padStart(2,'0'),local[1].padStart(2,'0')].join('-'):raw.trim();
}

export function checkRange(from:string,through:string,today:string){
  if(!dateForDay(from)||!dateForDay(through)||from>through||through>today)throw Error('range');
}

function playsOf(history:ListeningCalendar|undefined,day:string){
  return JSON.stringify((history?.plays.get(day)??[]).map(e=>[e.id,e.playedAt,e.listenedSec,e.track.source,e.track.id]));
}

function stamp(page:JournalPage) {
  return [page.version,page.saved?.version,page.saved?.updatedAt,page.draft?.version].join(':');
}

/** Date-only results for a specific local search. A pasted date or a reference from a
 * different local draft cannot be exchanged, even if the dates happen to be equal. */
export function journalMatches(from:string,through:string,today:string,query:string,
  notes:readonly JournalPage[],calendar?:ListeningCalendar) {
  checkRange(from,through,today);
  const inside=(day:string)=>day>=from&&day<=through&&!!dateForDay(day);
  const relevant=notes.filter(p=>inside(p.day));
  const versions=new Map(relevant.map(p=>[p.day,stamp(p)]));
  const text=new Map(relevant.flatMap(p=>p.saved?.text.trim()?[[p.day,p.saved] as const]:[]));
  const scoped=calendar?{...calendar,plays:new Map([...calendar.plays].filter(([d])=>inside(d)))}:undefined;
  const dates=query.trim()?searchJournal(query,scoped,text):
    [...new Set([...text.keys(),...scoped?.plays.keys()??[]])].sort().reverse();
  const refs=Object.freeze(dates.map(day=>Object.freeze({day})));
  const plays=new Map(dates.map(day=>[day,playsOf(calendar,day)]));
  let used=false;
  return Object.freeze({refs,choose(selected:readonly DayRef[],read:(day:string)=>JournalPage,latest?:ListeningCalendar){
    if(used||!selected.length||selected.length>MAX_JOURNAL_DAYS||new Set(selected).size!==selected.length||
      selected.some(ref=>!refs.includes(ref)))throw Error('expired');
    used=true;
    return selected.map(ref=>{
      const page=read(ref.day);
      if(page.day!==ref.day||playsOf(latest,ref.day)!==plays.get(ref.day)||
        (versions.has(ref.day)?stamp(page)!==versions.get(ref.day):page.version!==0))throw Error('expired');
      return page;
    });
  }});
}

/** Only real text and the user's displayed summary are eligible. No object spreads from
 * storage: future fields, artwork, paths, photos, mood, drafts and event IDs stay out. */
export function dayChoice(page:JournalPage,vi:boolean,history?:ListeningCalendar):DayChoice {
  return Object.freeze({day:page.day,stats:Object.freeze(history?listeningLines(history,page.day,vi):[]),
    note:page.saved?.text.trim()?page.saved.text:''});
}

export function prepareJournalGrant(pages:readonly JournalPage[],vi:boolean,calendar?:ListeningCalendar){
  if(!pages.length||pages.length>MAX_JOURNAL_DAYS||new Set(pages.map(p=>p.day)).size!==pages.length)throw Error('expired');
  const revisions=pages.map(stamp),events=pages.map(p=>playsOf(calendar,p.day));
  const choices=Object.freeze(pages.map(page=>dayChoice(page,vi,calendar)));
  let issued=false,retired=false;
  const assertFresh=(fresh:readonly JournalPage[],history?:ListeningCalendar)=>{
    if(retired||fresh.length!==choices.length||fresh.some((page,i)=>stamp(page)!==revisions[i]||playsOf(history,page.day)!==events[i]||
        JSON.stringify(dayChoice(page,vi,history))!==JSON.stringify(choices[i]))){
      retired=true;throw Error('expired');
    }
  };
  return Object.freeze({choices,assertFresh,retire(){retired=true;},
    approve(question:string,fields:readonly Selection[]){
      if(issued||retired||fields.length!==choices.length||!question.trim()||question.length>1000)throw Error('expired');
      const days=choices.map(({day,stats,note},i)=>{
        const f=fields[i];
        if(!f||typeof f.stats!=='boolean'||typeof f.note!=='boolean'||(f.stats&&!stats.length)||(f.note&&!note))throw Error('expired');
        return f.stats||f.note?{day,...(f.stats?{summary:stats}:{}),...(f.note?{note}:{})}:undefined;
      }).filter(Boolean);
      if(!days.length)throw Error('empty');
      issued=true;
      const payload=JSON.stringify({question:question.trim(),days});
      let spent=false;
      return Object.freeze({payload,notes:fields.some(f=>f.note),listening:fields.some(f=>f.stats),
        consume(fresh:readonly JournalPage[],history?:ListeningCalendar){
          if(spent)throw Error('expired');
          spent=true;
          assertFresh(fresh,history);
        }});
    }});
}
