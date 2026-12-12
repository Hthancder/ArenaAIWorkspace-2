import { strict as assert } from 'node:assert';
import type { Track } from '../../src/types/music';
import { compareRecordings } from '../../src/services/playback/recordingComparison';

const studio: Track = {
  id:'itunes-1', source:'itunes', title:'Về nhà (Studio)', artist:'Minh', artworkUrl:'',
  durationSec:222, isrc:'VNA010000001',
};
const live: Track = {
  ...studio, id:'itunes-2', title:'Về nhà (Live)', durationSec:306, isrc:'VNA010000002',
};
const over = compareRecordings(studio, live, 240);
assert.equal(over.relationship, 'different_recordings');
assert.equal(over.difference, -66);
assert.equal(over.canReplace, false);
assert.equal(compareRecordings(live, studio, 240).difference, 18);
const releasedAgain = {...studio, source:'deezer' as const, id:'deezer-9', album:'Tuyển tập'};
assert.equal(compareRecordings(studio, releasedAgain).relationship, 'same_recording');
assert.equal(compareRecordings(studio, {...live, isrc:studio.isrc}).relationship, 'unverified');
assert.equal(compareRecordings(studio, {...releasedAgain, artist:'Người khác'}).relationship, 'unverified');
assert.equal(compareRecordings(studio, {...releasedAgain, artists:['Minh','Khách mời']}).relationship, 'unverified');
assert.equal(compareRecordings(studio, {...releasedAgain, isrc:undefined}).relationship, 'unverified');
const unknown = compareRecordings(studio, {...live, durationEstimated:true}, 240);
assert.equal(unknown.difference, undefined);
assert.equal(unknown.canReplace, false);
assert.equal(compareRecordings(studio, {...live, durationEstimated:true}).canReplace, true);
console.log('PASS recording evidence, conflicting metadata, measured headroom and unknown duration');
