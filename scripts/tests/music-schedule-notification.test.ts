import assert from 'node:assert/strict';
import { publishAiConnection } from '../../src/services/net/aiAvailability';
import type { MusicSchedule } from '../../src/services/ai-dj/musicSchedule';

function fixture(path: string, exports: unknown) {
  const id = require.resolve(path);
  require.cache[id] = {id, filename:id, loaded:true, exports} as NodeModule;
}

async function run() {
  let enabled = true;
  const calls: unknown[] = [];
  fixture('react-native',{Platform:{OS:'ios'}});
  fixture('@react-native-async-storage/async-storage',{
    getItem:async()=>JSON.stringify({version:1,masterEnabled:enabled,enabledFeatureIds:['ai-dj']}),
  });
  fixture('../../modules/holysic-notify',{HolySicNotifyModule:{
    syncDjReminders:async()=>true,
    syncDjReadyAlerts:async (keep: string[], fresh: unknown[])=>{calls.push({keep,fresh});return true;},
    beginDjWork:async()=>true, isDjWorkActive:async()=>true, endDjWork:async()=>undefined,
  }});
  const {syncDjNotifications}: typeof import('../../src/services/notify/djScheduleReminders') =
    require('../../src/services/notify/djScheduleReminders');

  const now = Date.now();
  const row: MusicSchedule = {id:'one',rev:2,anchor:now-60000,expires:now+60000,runs:1,limit:1,
    timing:'once',zone:'UTC',date:'2026-12-11',time:'01:00',interval:60,goal:15,nextAt:null,
    paused:false,readyAlertLanguage:'vi',receipt:{at:now,state:'ready',trackIds:['song'],readyNotice:true}};
  const id = 'holysic.dj-ready.one.'+row.anchor+'.'+now;
  await syncDjNotifications([row],[row],[]);
  assert.deepEqual(calls.pop(),{keep:[],fresh:[]},'unknown connectivity');
  publishAiConnection(true);
  await syncDjNotifications([row],[row],[]);
  assert.deepEqual(calls.pop(),{keep:[id],fresh:[{id,vi:true}]});
  await syncDjNotifications([row],[row],[row]);
  assert.deepEqual(calls.pop(),{keep:[id],fresh:[]});

  // A row that lost eligibility during source/blacklist validation must remove its OS entry.
  await syncDjNotifications([row],[],[row]);
  assert.deepEqual(calls.pop(),{keep:[],fresh:[]});
  publishAiConnection(false);
  await syncDjNotifications([row],[row],[]);
  assert.deepEqual(calls.pop(),{keep:[],fresh:[]},'offline cancels pending reminders');
  publishAiConnection(true);
  await syncDjNotifications([row],[row],[row]);
  assert.deepEqual(calls.pop(),{keep:[id],fresh:[]},'reconnect does not replay a ready alert');
  enabled = false;
  await syncDjNotifications([row],[row],[]);
  assert.deepEqual(calls.pop(),{keep:[],fresh:[]});
  console.log('PASS iOS bridge reconciliation: fresh receipt, no replay, source revocation and AI disabled');
}
void run();
