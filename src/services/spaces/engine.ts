import {decide,nextBoundary,type Port,type Book} from './model';
import {makeGate} from './gate';

export type Result=ReturnType<typeof decide>&{port?:Port; next?:number};
type Timer=ReturnType<typeof setTimeout>;
export function engine(now:()=>Date,publish:(result:Result)=>void,gate:Pick<ReturnType<typeof makeGate>,'request'|'clear'>,
  evidence?:(port?:Port)=>void){
  let book:Book|undefined;
  let front=false,raw:Port|undefined,stable:Port|undefined;
  let settling:Timer|undefined,boundary:Timer|undefined;
  function refresh(){
    if(!front||!book)return;
    clearTimeout(boundary);
    const date=now();
    const result=decide(book,date,stable);
    if(!result.manual&&settling!==undefined)return;
    const next=nextBoundary(book,date);
    if(next)boundary=setTimeout(gate.request,Math.min(2147483647,Math.max(10,next-date.getTime()+10)));
    publish({...result,port:stable,next});
  }
  function route(value?:Port){
    if(raw===value)return;
    raw=value;
    clearTimeout(settling);
    settling=undefined;
    if(!front)return;
    evidence?.(undefined);
    settling=setTimeout(()=>{
      stable=raw;settling=undefined;
      evidence?.(stable);
      gate.request();
    },2000);
  }
  function foreground(active:boolean,value?:Port){
    if(front===active)return;
    front=active;
    clearTimeout(boundary);
    clearTimeout(settling);
    settling=undefined;
    raw=stable=undefined;
    evidence?.(undefined);
    if(front){route(value);gate.request()}
  }
  function load(data:Book,immediate=false){
    book=data;
    if(immediate){gate.clear();refresh()}else gate.request();
  }
  return {refresh,route,foreground,load};
}
