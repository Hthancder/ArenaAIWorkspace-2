/** Local per-conversation choice. Only application-authored instructions may cross the provider boundary. */
export type ConversationMode = 'standard' | 'quick' | 'guide';
export function validConversationMode(value:unknown):value is ConversationMode {
  return value==='standard'||value==='quick'||value==='guide';
}
export function conversationModeInstruction(mode?:ConversationMode):string {
  if(mode==='quick')return 'Lead with one usable pick or direct answer. If there are several verified options, give one brief contrast that helps the listener decide. Skip background unless asked. Use at most two short sentences unless the user requests detail.';
  if(mode==='guide')return 'Help the listener learn how to choose: answer first, then explain one meaningful distinction supported by the available information. Offer a listening question or a cue to listen for, not an unverified claim about the recording. Do not invent musical properties. Prefer a compact explanation to a bare list.';
  return 'Keep replies short and conversational: two or three sentences. No lists of everything you searched for, no markdown headings.';
}
