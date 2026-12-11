import assert from 'node:assert/strict';
import {describeChatDisclosure,describeMixDisclosure,mixTransferCategories} from '../../src/services/ai-dj/contextDisclosure';
for (const taste of [true,false])for(const clock of [true,false])for(const notes of [0,1,3]){
  const f={taste,clock,notes};const c=mixTransferCategories(f);const en=describeMixDisclosure(false,f),vi=describeMixDisclosure(true,f);
  assert.equal(c.includes('listening_history'),taste);assert.equal(en.includes('taste summary'),taste);assert.equal(vi.includes('tóm tắt gu nghe'),taste);
  assert.equal(c.includes('local_preference'),clock);assert.equal(en.includes('local time'),clock);assert.equal(vi.includes('giờ địa phương'),clock);
  assert.equal(c.includes('memory'),notes>0);assert.equal(en.includes('saved note'),!!notes);assert.equal(vi.includes('ghi chú'),!!notes);
  assert.deepEqual(c[0],'prompt');assert.ok(en.startsWith('If you continue'));assert.ok(vi.startsWith('Dự kiến gửi'));
}
for(const vi of [true,false]){
  const base={history:3,notes:1};const prep=describeChatDisclosure(vi,{...base,phase:'prepared'});
  const done=describeChatDisclosure(vi,{...base,phase:'answered',scopes:['library'],searched:true});
  const uncertain=describeChatDisclosure(vi,{...base,phase:'unconfirmed'});
  assert.ok(prep.startsWith(vi?'Đã chuẩn bị':'Prepared'));assert.ok(done.startsWith(vi?'Đã nhận':'Response received'));
  assert.ok(uncertain.startsWith(vi?'Không xác nhận':'Delivery unconfirmed'));assert.notEqual(prep,done);
  const picked=describeChatDisclosure(vi,{...base,phase:'answered',picked:'playlist',scopes:['library'],searched:true});
  assert.ok(picked.includes('playlist'));assert.ok(!picked.includes('3'));assert.ok(!picked.includes(vi?'Đã tra catalogue':'Searched music catalogues'));
}
console.log('PASS: 12 optional-input combinations have the same scope in the VI/EN preview and the provider gate; prepared/answered/uncertain and strict picked context stay distinct.');
