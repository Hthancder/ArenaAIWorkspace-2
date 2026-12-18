import test from 'node:test';
import assert from 'node:assert/strict';
import type {Track} from '../../src/types/music';
import {bindScheduleOutput,playScheduledRecording,type ScheduleOutput} from '../../src/services/ai-dj/schedulePlayback';
import {registerScheduledLibrary,recordingFor,validScheduleRecording,rankScheduleSongs,scheduleRecordingDisplay,selectedScheduleRecording,type ScheduledLibrary} from '../../src/services/ai-dj/scheduledTrack';
import {claimsScheduledAction,explicitPlayMismatch} from '../../src/services/ai-dj/toolPreview';

const track:Track={id:'lf:Downloads/private/Song.flac',localIdentity:'opaque',title:'Đường về',artist:'An Nhiên',
  album:'Live',durationSec:197,source:'local',artworkUrl:''};
const pick=recordingFor(track,'local','v1')!;
const stream={url:'blob:owned',source:'offline' as const,sourceLabel:'device',codec:'wav',qualityLabel:'wav',diagnostics:[]};

test('Scheduled song: exact version is not a URL, reusable path, title-only match, model instruction or fallback authority',()=>{
  assert.ok(validScheduleRecording(pick));
  assert(!JSON.stringify(pick).includes('private'));
  const studio=recordingFor({...track,id:'lf:new',album:'Studio'},'local','v2')!;
  const remote=recordingFor({...track,source:'innertube',id:'yt-a9Z_xz09tXZ'},'innertube')!;
  assert(validScheduleRecording(remote));
  assert.equal(validScheduleRecording({...remote,id:'yt-anotherId11'}),false);
  assert.equal(validScheduleRecording({...remote,title:remote.title+' 2'}),false);
  for(const extra of [{url:'https://example.invalid'},{uri:'blob:other'},{id:'lf:song.wav'},{stamp:'fake'},{source:'__proto__'},{duration:-1}])
    assert(!validScheduleRecording({...pick,...extra}));
  assert(!recordingFor({...track,isLive:true},'local','v1'));
  assert(!recordingFor({...track,source:'innertube',id:'yt-a9Z_xz09tXZ',videoId:'by-another'},'innertube'));
  assert.notEqual(pick.stamp,recordingFor(track,'local','v2')?.stamp);
  assert.notEqual(pick.stamp,recordingFor({...track,title:'Reprise'},'local','v1')?.stamp);
  assert.deepEqual(rankScheduleSongs([studio,pick,pick],'Đường về của An Nhiên'),[studio,pick]);
  assert.deepEqual(rankScheduleSongs([studio,pick],'duong ve live'),[pick]);
  assert.deepEqual(rankScheduleSongs([studio,pick],'Đường xa'),[]);
});
test('A scheduling contradiction can only withhold a wrong tool, never approve a play',()=>{
  assert(explicitPlayMismatch('mix','Lúc 07:04 phát cho anh bài Đường về của An Nhiên nhé.'));
  assert(explicitPlayMismatch('mix','At 6pm play the song Old town.'));
  for(const message of ['Đừng phát bài nào, chỉ chuẩn bị mix.','Tìm danh sách phát bài tập yoga','Soạn một playlist rồi phát bài đầu sau.'])
    assert(!explicitPlayMismatch('mix',message));
  assert(!explicitPlayMismatch('play','Lúc 07:04 phát cho anh bài Đường về của An Nhiên nhé.'));
  for(const text of ['Miu đã đặt lịch phát bài này','Đã hẹn giờ rồi anh nhé','I have scheduled this for you.','✅ Miu đã lên lịch.'])
    assert(claimsScheduledAction(text),text);
  for(const text of ['Anh có muốn hẹn giờ?','Ca sĩ đã đặt lịch diễn', 'I have a song for you.','Mình chưa đặt lịch nào.'])
    assert(!claimsScheduledAction(text),text);
});
test('Foreground transaction: paused/active, interaction, withdrawal, generation mismatch, media failure and uncertain acknowledgement',async()=>{
  for(const mode of ['ok','busy','missing','blocked','withdrawn','replaced','user','sample','offline','foreground','not-ready',
      'bad-media','bad-open','unconfirmed','unknown','no-preview','early','revoked','new-epoch']){
    const calls:string[]=[];
    let live=true,claimed=true,reads=0,epoch=1,finish:(()=>void)|undefined;
    const load:ScheduledLibrary={
      local:async()=>[pick],sources:()=>[],search:async()=>[],probe:async()=>'ready',listen:async()=>{},
      resolve:async p=>{
        assert.equal(p,pick);reads++;
        if(mode==='missing'||mode==='blocked')return mode;
        if(mode==='revoked'&&reads===2)return 'blocked';
        return {pick:p,track,uri:mode==='replaced'&&reads>1?'blob:changed':stream.url,current:()=>live};
      }
    };
    const player:ScheduleOutput={
      guard:()=>({check:()=>undefined,attach:()=>undefined}),
      state:()=>mode==='busy'||mode==='offline'||mode==='foreground'?mode:undefined,
      capture:()=>{const initial=epoch;return ()=>initial===epoch},
      borrow:interrupt=>{finish=interrupt;return mode==='sample'?null:()=>{calls.push('release')}},
      stream:async()=>{
        if(mode==='withdrawn')claimed=false;
        return {...stream,isPreview:mode==='no-preview'};
      },
      stage:async(_stream,t)=>{
        calls.push('stage');assert.equal(t,track);
        if(mode==='bad-open')return 'failed';
        return {stream,ready:()=>mode!=='not-ready',dispose(){calls.push('dispose')},
          async arm(){
            calls.push('arm');
            if(mode==='user')finish?.();
            if(mode==='bad-media')return 'unavailable';
            if(mode==='early')live=false;
            if(mode==='new-epoch')epoch++;
          }};
      },
      publish(t){calls.push('publish');assert.equal(t,track);if(mode==='unknown')throw Error('lost acknowledgement')},
      audible:async()=>mode!=='unconfirmed',
    };
    const unmount=registerScheduledLibrary(load),close=bindScheduleOutput(player);
    try{
      const answer=await playScheduledRecording(pick,async()=>claimed);
      const issued=mode==='ok'||mode==='unconfirmed'||mode==='unknown';
      assert.equal(calls.filter(s=>s==='publish').length,Number(issued),mode);
      assert.equal(answer==='started',mode==='ok',mode);
      assert.equal(answer==='uncertain',mode==='unconfirmed'||mode==='unknown',mode);
      if(calls.includes('stage'))assert.equal(calls.filter(s=>s==='release').length,1,mode);
      if(!issued&&calls.includes('arm'))assert(calls.includes('dispose'),mode);
    }finally{unmount();close()}
  }
});


test('Schedule selection shows only the exact local edition, without storing review hints or altering its stamp',()=>{
  const older=recordingFor({...track,releaseYear:2012},'local','v1')!;
  const newer=recordingFor({...track,id:'second-file',releaseYear:2024},'local','v2')!;
  assert.deepEqual(scheduleRecordingDisplay(older),{year:2012});
  assert.deepEqual(scheduleRecordingDisplay(newer),{year:2024});
  const selected=selectedScheduleRecording(newer,2);
  assert.deepEqual(scheduleRecordingDisplay(selected),{year:2024,copy:2});
  assert.deepEqual(scheduleRecordingDisplay(newer),{year:2024},'selected copy hint never mutates lookup row');
  assert.ok(validScheduleRecording(selected));
  assert.equal(JSON.stringify(selected),JSON.stringify(newer),'schedule wire/storage schema does not acquire age or list position');
  assert.equal(scheduleRecordingDisplay(JSON.parse(JSON.stringify(selected))),undefined,'no guessed display hint after cold load');
  assert.equal(scheduleRecordingDisplay(recordingFor({...track,releaseYear:2024,id:'sc-12',source:'soundcloud'},'soundcloud')!),undefined);
  assert.equal(scheduleRecordingDisplay(recordingFor({...track,releaseYear:1999.8},'local','v1')!),undefined);
});
