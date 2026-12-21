// Device-wide controls, independent of the look, playlist, output route and player clock.
export const tools = ['lyrics','queue','audioLab','sleep'] as const;
export type Tool = typeof tools[number];
export type Hand = 'standard'|'left'|'right';
export type Toolbar = {hand:Hand; priority:Tool; order:Tool[]|null; custom:boolean; lower:boolean};
export const swipes = ['like','download','next','last'] as const;
export type Swipe = typeof swipes[number];
export type Slots = [Swipe|null,Swipe|null,Swipe|null,Swipe|null]; // right pair, then left
export const coverChoices = ['none','like','lyrics','queue','menu'] as const;
export type CoverAction = typeof coverChoices[number];
export type Controls = {toolbar:Toolbar; slots:Slots; double:CoverAction; hold:CoverAction};
export type Book = Controls & {version:1; revision:number};
export const defaultControls:Book = {
  version:1,revision:0,
  toolbar:{hand:'standard',priority:'queue',order:null,custom:false,lower:false},
  slots:[...swipes],double:'none',hold:'none',
};
const minimalOrder:Tool[]=['lyrics','queue','sleep','audioLab'];
const known=<T extends string>(a:readonly T[],v:unknown):v is T=>a.includes(v as T);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

export function normalizeOrder(raw:unknown):Tool[]{
  const present=Array.isArray(raw)?raw.filter((k):k is Tool=>known(tools,k)):[];
  return [...new Set([...present,...tools])];
}
export function deckOrder(bar:Toolbar,minimal=false,visible:(tool:Tool)=>boolean=()=>true):Tool[]{
  // Minimal used to put Sleep before Audio Lab. Do not rewrite an untouched toolbar.
  return (bar.order??(minimal?minimalOrder:tools)).filter(visible);
}
export function withPriority(bar:Toolbar,hand:Hand,priority=bar.priority):Toolbar{
  const others=deckOrder(bar).filter(k=>k!==priority);
  const order=hand==='standard'?null:hand==='left'?[priority,...others]:[...others,priority];
  return {...bar,hand,priority,order,custom:false};
}
export function placeTool(bar:Toolbar,from:number,to:number,swap=false):Toolbar{
  const order=deckOrder(bar);
  if(from===to||!order[from]||!order[to])return bar;
  if(swap)[order[from],order[to]]=[order[to],order[from]];
  else order.splice(to,0,...order.splice(from,1));
  return {...bar,order,custom:true};
}
/** Move existing commands rather than cloning them. An existing occupant trades places. */
export function assignSlot(slots:Slots,i:number,next:Swipe|null):Slots {
  if(!Number.isInteger(i)||i<0||i>3||slots[i]===next)return slots;
  const out:Slots=[...slots];
  const source=next===null?-1:slots.indexOf(next);
  if(source!==-1)out[source]=slots[i];
  out[i]=next;
  return out;
}
export function canUseCover(style:string){
  return ['FLAGSHIP','POSTER','LIQUID','TURNTABLE'].includes(style);
}
export function lowerBy(bar:Toolbar,portrait:boolean,height:number,fontScale:number,padding:number,inset:number){
  // Move only unused gutter *above* the safe area into the gap before the toolbar.
  if(!bar.lower||!portrait||height<640||fontScale>1.15)return 0;
  return Math.min(24,Math.max(0,padding-inset-4));
}
export function decodeControls(raw:string|null):Book{
  if(raw===null)return defaultControls;
  const v=JSON.parse(raw);
  if(v?.version!==1||!Number.isSafeInteger(v.revision)||v.revision<0)throw Error('unsupported_controls');
  const t=v.toolbar;
  const seen=new Set<Swipe>();
  const slots:Slots=Array.isArray(v.slots)?[null,null,null,null]:[...swipes];
  for(let i=0;i<4;i++){
    const s=v.slots?.[i];
    if(known(swipes,s)&&!seen.has(s)){slots[i]=s;seen.add(s);}
  }
  const hand:Hand=t?.hand==='left'||t?.hand==='right'?t.hand:'standard';
  const bar:Toolbar={
    ...(t && typeof t==='object'&&!Array.isArray(t)?t:{}),
    hand,priority:known(tools,t?.priority)?t.priority:'queue',
    order:Array.isArray(t?.order)?normalizeOrder(t.order):null,
    custom:Array.isArray(t?.order)&&t?.custom===true,lower:t?.lower===true,
  };
  return {...v,toolbar:bar.order?bar:withPriority(bar,hand),slots,
    double:known(coverChoices,v.double)?v.double:'none',hold:known(coverChoices,v.hold)?v.hold:'none'};
}

// Changing the preferred edge and its dependent order is one choice. Lower reach
// is independent; a swipe pair swapping sides does need all four slots together.
const groups=['toolbar','lower','slots','double','hold'] as const;
export type Group=typeof groups[number];
function field(value:Controls,key:Group){
  const t=value.toolbar;
  if(key==='toolbar')return [t.hand,t.priority,t.order,t.custom];
  if(key==='lower')return t.lower;
  return value[key];
}
export function copyField<T extends Controls>(target:T,from:Controls,key:Group):T{
  if(key==='toolbar'){
    const {hand,priority,order,custom}=from.toolbar;
    return {...target,toolbar:{...target.toolbar,hand,priority,order,custom}};
  }
  if(key==='lower')return {...target,toolbar:{...target.toolbar,lower:from.toolbar.lower}};
  return {...target,[key]:from[key]};
}
export function changes(a:Controls,b:Controls){return groups.filter(k=>!same(field(a,k),field(b,k)));}
export function mergeControls(base:Book,want:Controls,latest:Book){
  let next={...latest};
  const conflicts:Group[]=[];
  const changed=changes(base,want);
  for(const key of changed){
    const recent=field(latest,key);
    if(!same(field(base,key),recent)&&!same(recent,field(want,key)))conflicts.push(key);
    next=copyField(next,want,key);
  }
  if(changes(next,latest).length)next.revision++;
  return {next,conflicts};
}

// Preserve identity even with duplicate song IDs, sorted lists or repeated references.
export function originalPositions<T extends object>(original:T[],shown:T[]):number[]{
  if(original===shown)return shown.map((_,i)=>i);
  const byItem=new Map<T,number[]>();
  for(let i=original.length-1;i>=0;i--){
    const item=original[i],rows=byItem.get(item)??[];
    rows.push(i);byItem.set(item,rows);
  }
  return shown.map(item=>byItem.get(item)?.pop()??-1);
}

/** No long-press timer. Decide on release so a pan, interruption or sheet always wins. */
export function coverRecognizer(){
  let down:{x:number;y:number;t:number}|null=null,prior:{x:number;y:number;t:number}|undefined=undefined;
  function cancel(){down=null;prior=undefined;}
  function move(x:number,y:number){
    if(down&&Math.hypot(down.x-x,down.y-y)>10)cancel();
  }
  return {cancel,move,start(x:number,y:number,t:number){
    if(down){cancel();return;}
    down={x,y,t};
  },end(x:number,y:number,t:number):'double'|'hold'|undefined{
    move(x,y);
    if(!down)return;
    const start=down;down=null;
    const previous=prior;
    prior=undefined;
    if(t-start.t>=450)return 'hold';
    if(previous&&t-previous.t<=280&&t>=previous.t&&Math.hypot(previous.x-x,previous.y-y)<=10)return 'double';
    prior={x,y,t};
  }};
}
