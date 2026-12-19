// Local composer state only. One-turn exclusions describe what NOT to use;
// they are never serialized to the conversation, backup or provider payload.
export const DJ_TURN_SOURCES=['profile','history','notes','player','library','listening'] as const;
export type TurnSource=typeof DJ_TURN_SOURCES[number];
export interface DjDraftLease {
  readonly authority:string;
  readonly connection:number;
  readonly sessions:number;
  readonly notes:number;
}
export interface TypedDjDraft { readonly text:string; readonly lease?:DjDraftLease }
export interface DjDraftBoundary { readonly messageOnly:boolean; readonly omitted:readonly TurnSource[] }
export interface ParkedDjDraft<B> extends DjDraftBoundary {
  readonly base:B;
  readonly text:string;
  readonly lease:DjDraftLease;
}

export function sameDjDraftLease(a?:DjDraftLease,b?:DjDraftLease):boolean{
  return !!a&&!!b&&a.authority===b.authority&&a.connection===b.connection&&
    a.sessions===b.sessions&&a.notes===b.notes;
}

export function parkDjDraft<B>(base:B,text:string,typed:TypedDjDraft|undefined,
  lease:DjDraftLease|undefined,messageOnly:boolean,omitted:ReadonlySet<TurnSource>):ParkedDjDraft<B>|undefined{
  // Typing can precede the first settings read. Binding unbound text to a
  // freshly verified lease is safe; a draft with an older lease is not.
  if(!lease||!typed||typed.text!==text||!text.trim()||text.length>2000||
    (typed.lease&&!sameDjDraftLease(typed.lease,lease)))return;
  return {base,text,lease,messageOnly,omitted:DJ_TURN_SOURCES.filter(s=>omitted.has(s))};
}

export function restoreDjDraft<B>(saved:ParkedDjDraft<B>|undefined,base:B,lease:DjDraftLease|undefined,
  same:(a:B,b:B)=>boolean):ParkedDjDraft<B>|undefined{
  return saved&&sameDjDraftLease(saved.lease,lease)&&same(saved.base,base)?saved:undefined;
}
