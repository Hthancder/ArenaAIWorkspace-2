import type {DjAction} from '../../services/ai-dj/djCompanion';

// Shared tempo for the listening room, not a provider timer.
export const djRoomTiming={detail:180,arrival:185,material:230,silence:650} as const;
export const djRoomEase='cubic-bezier(.23,.69,.34,1)';

export type DeskPose={
  turn:number;lift:number;eyes:number;gaze:number;disk:number;leftX:number;leftY:number;
  rightX:number;rightY:number;propX:number;propY:number;propTurn:number;lamp:number;
};
export const neutralDesk:DeskPose={
  turn:0,lift:0,eyes:1,gaze:0,disk:0,leftX:0,leftY:0,rightX:0,rightY:0,propX:0,propY:0,propTurn:0,lamp:1,
};
type DeskFrame={at:number;pose:DeskPose};
type DeskCue={ms:number;frames:readonly DeskFrame[]};
function cue(ms:number,beats:readonly [number,Partial<DeskPose>][]):DeskCue{
  return {ms,frames:[{at:0,pose:neutralDesk},...beats.map(([at,pose])=>({at,pose:{...neutralDesk,...pose}})),
    {at:1,pose:neutralDesk}]};
}

// Draw the hand first and let the face follow. Every phrase returns to the
// authored resting pose; none of these tracks expresses success or plays
// while the app merely waits for the provider.
const needle=cue(710,[
  [.22,{turn:-8,lift:-5,gaze:-2,leftX:-4,leftY:-10,disk:-13,propY:-4,lamp:.72}],
  [.42,{turn:3,lift:3,gaze:1,eyes:.38,leftX:14,leftY:2,disk:25,propTurn:-10}],
  [.67,{turn:-3,lift:-1,eyes:.95,leftX:5,leftY:-5,disk:9,propTurn:5}],
]);
const wait=cue(680,[
  [.24,{turn:7,lift:-4,gaze:3,propY:-5,lamp:.5}],
  [.46,{turn:3,lift:2,gaze:1,eyes:.26,propY:1,propTurn:-5,lamp:.92}],
  [.66,{turn:-2,lift:-1,eyes:.94,propTurn:3}],
]);
const scan=cue(770,[
  [.19,{turn:-6,lift:-2,gaze:-3,leftX:-5,leftY:-7,propX:-10,propY:-3}],
  [.5,{turn:5,lift:3,gaze:4,leftX:9,leftY:-4,propX:13,propY:2,propTurn:8}],
  [.72,{turn:-2,gaze:1,propX:2,propY:-1}],
]);
const read=cue(670,[
  [.22,{turn:-4,lift:-4,gaze:-3,leftX:4,leftY:-8,propY:-6,propTurn:-7}],
  [.5,{turn:5,lift:5,gaze:3,eyes:.46,leftX:10,leftY:2,propX:8,propTurn:4}],
  [.72,{turn:2,lift:2,leftX:4,leftY:-3}],
]);
const mix=cue(740,[
  [.18,{turn:-7,lift:-3,leftX:-3,leftY:-9,rightY:-5,disk:-18,propY:-4}],
  [.46,{turn:7,lift:3,leftX:11,leftY:1,rightX:-8,rightY:2,disk:32,propTurn:13}],
  [.67,{turn:-4,lift:-1,leftX:3,leftY:-4,disk:10,propTurn:-5}],
]);
const voice=cue(510,[
  [.23,{turn:-5,lift:-6,eyes:.94,leftY:-6,lamp:.72}],
  [.53,{turn:2,lift:1,eyes:.5,propY:2}],
  [.72,{turn:-1,lift:-1,eyes:.94}],
]);
const finish=cue(640,[
  [.2,{turn:-4,lift:-5,rightY:-8,lamp:.65}],
  [.46,{turn:6,lift:5,eyes:.07,rightY:-2,disk:10}],
  [.7,{turn:-2,lift:-2,eyes:.98,rightY:-3}],
]);
const soften=cue(630,[
  [.22,{turn:4,lift:-3,eyes:.78,leftX:3,leftY:-7,propY:-6,propTurn:6}],
  [.53,{turn:-3,lift:4,eyes:.22,leftX:2,leftY:1,propY:2,propTurn:-5}],
  [.76,{turn:-1,lift:1,eyes:.94}],
]);
export function roomCue(action:DjAction):DeskCue|undefined{
  switch(action){
    case 'preparing':return needle;
    case 'waiting':case 'listening':case 'permission':return wait;
    case 'search':case 'checking':case 'fitting':return scan;
    case 'read':case 'note':case 'schedule':return read;
    case 'mix':case 'cue':case 'tool':return mix;
    case 'speaking':return voice;
    case 'complete':case 'review':return finish;
    case 'recover':case 'stopped':case 'interrupted':case 'failed':return soften;
    default:return undefined;
  }
}
export function roomPose(track:DeskCue|undefined,t:number):DeskPose{
  if(!track||t<=0||t>=1)return neutralDesk;
  const frames=track.frames;
  const i=frames.findIndex(frame=>frame.at>=t);
  const a=frames[i-1],b=frames[i],x=(t-a.at)/(b.at-a.at),e=x*x*(3-2*x);
  return Object.fromEntries((Object.keys(neutralDesk) as (keyof DeskPose)[]).map(k=>
    [k,a.pose[k]+(b.pose[k]-a.pose[k])*e])) as DeskPose;
}

/** Motion is optional. A renderer can expose WAAPI but reject a keyframe or
 * composite mode; in that case keep the still artwork and interactive text. */
export function animateRoomElement(node:HTMLElement|null|undefined,frames:Keyframe[],options:KeyframeAnimationOptions){
  try{return node?.animate?.(frames,options);}
  catch{return undefined;}
}
