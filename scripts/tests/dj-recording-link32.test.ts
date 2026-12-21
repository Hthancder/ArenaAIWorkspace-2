import test from 'node:test';
import assert from 'node:assert/strict';
import {linkScheduleSong,linkedScheduleSong,linkedMenuPlan,planForPickedSong,scheduleMenuTrack} from '../../src/services/ai-dj/scheduleLink';
import {recordingFor,sameScheduleEdition} from '../../src/services/ai-dj/scheduledTrack';
import {scheduleProposalPlan,scheduleProposalSchema} from '../../src/services/ai-dj/scheduleProposal';
import type {Track} from '../../src/types/music';

const t={id:'recording-id',source:'apple',title:'Lời ca',artist:'Bình',album:'Live',durationSec:182} as unknown as Track;
const pick=recordingFor(t,'download','version-1')!;
test('timed song handoff only exists on the exact menu and job object, not a serialized schedule',()=>{
  assert(pick);
  const menu=scheduleMenuTrack(t,pick,true);
  const plan=linkedMenuPlan(menu)!;
  assert(plan?.job);assert.equal(plan.delayMinutes,30);assert.equal(plan.limit,1);
  assert.equal(plan.playApproved,undefined);assert.equal(plan.recording,undefined);
  assert.equal(linkedScheduleSong(plan.job)?.pick,pick);
  assert.equal(linkedMenuPlan(t),undefined);assert.equal(linkedMenuPlan({...menu}),undefined);
  assert.equal(linkedScheduleSong({...plan.job}),undefined);
  assert.equal(linkedScheduleSong(JSON.parse(JSON.stringify(plan)).job),undefined);
  for(const value of [pick.stamp,pick.id,t.title,'version-1'])assert(!JSON.stringify(plan).includes(value));
  const label='x'.repeat(79)+'🎶';
  assert.equal(planForPickedSong(false,pick,label).job?.query?.length,79);
  const approved={...plan,job:{...plan.job},playApproved:true as const,recording:pick};
  linkScheduleSong(approved,{origin:'current',pick});
  assert.equal(linkedScheduleSong(approved.job),undefined);
});
test('same-label replacement is not the requested recording or download generation',()=>{
  assert(sameScheduleEdition(t,{...t}));
  for(const change of [{id:'changed'},{album:'Studio'},{durationSec:18},{localIdentity:'new'}])assert(!sameScheduleEdition(t,{...t,...change}));
  assert.notEqual(recordingFor(t,'download','version-2')!.stamp,pick.stamp);
});
test('references take no model-issued ID or title; only a last-list request may carry a position',()=>{
  const evidence='Sau 30 phút phát bài số 3 vừa tìm.';
  const base={kind:'play',evidence,timing:'once',delayMinutes:30,reference:'last',position:3};
  const plan=(wire:Record<string,unknown>)=>{
    const parsed=scheduleProposalSchema.parse(wire);
    return parsed.ok?scheduleProposalPlan(parsed.value,String(wire.evidence)):undefined;
  };
  assert(plan(base));assert(plan({...base,reference:'current',position:null,evidence:'Play this song 30 minutes later.'}));
  for(const change of [{kind:'mix'},{query:'phát'},{source:'audius'},{id:'recording'},{position:null},{position:0},{position:41},
    {position:2},{position:3.2},{reference:'current'},{reference:null},{reference:'last mix'}])assert(!plan({...base,...change}),JSON.stringify(change));
});
