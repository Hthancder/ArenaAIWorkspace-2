// A projection, never a second job record. Unlike the editor's read (which can
// prune an expired job), merely visiting Home must not change durable data.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {decodeMixWorkspace} from './mixWorkspace';
import {MIX_WORKSPACE_KEY} from './mixWorkspaceStore';
import {mixRunOwner} from './mixRunOwner';
import {assertStoredMixAccess} from './mixReadOnlyAccess';

export type MixHomeKind='idle'|'collecting'|'ranking'|'working'|'draft'|'ready'|'check'|'withheld'|'leased';
export async function readMixHomeStatus():Promise<{kind:MixHomeKind;refreshAt?:number}> {
  try {
    const job=decodeMixWorkspace(await AsyncStorage.getItem(MIX_WORKSPACE_KEY)).job;
    const now=Date.now();
    if(!job||now<job.createdAt||now>=job.expiresAt)return {kind:'idle'};
    const expiry={refreshAt:job.expiresAt};
    try {
      await assertStoredMixAccess(job);
    }catch{return {kind:'withheld',...expiry};}
    if(Date.now()>=job.expiresAt)return {kind:'idle'};
    if(mixRunOwner.running())return {kind:job.stage==='collecting'||job.stage==='ranking'?job.stage:'working',...expiry};
    if(job.stage==='saving')return {kind:'check',...expiry};
    if(job.busyUntil&&job.busyUntil>Date.now())return {kind:'leased',refreshAt:Math.min(job.busyUntil,job.expiresAt)};
    return {kind:job.stage==='ready'?'ready':'draft',...expiry};
  }catch{return {kind:'idle'};}
}
const labels:Record<Exclude<MixHomeKind,'idle'>,readonly [string,string]>={
  collecting:['Đang tìm bài','Finding tracks'],ranking:['Đang xếp bài','Arranging tracks'],
  working:['Đang xử lý bản mix','Updating mix'],draft:['Có bản nháp chưa xong','Unfinished draft'],
  ready:['Sẵn sàng để duyệt','Ready to review'],check:['Kiểm tra lần lưu cuối','Check the last save'],
  withheld:['Bản nháp đang ẩn','Draft details hidden'],leased:['Bản nháp đang khoá','Draft temporarily locked'],
};
export const mixHomeLabel=(kind:MixHomeKind,vi:boolean)=>kind==='idle'?'':labels[kind][vi?0:1];
