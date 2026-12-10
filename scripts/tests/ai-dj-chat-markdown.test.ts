import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {chatBlocks,chatInline,safeChatLink} from '../../src/services/ai-dj/chatMarkdown';

test('fenced code is literal on every prefix, including a missing closing fence',()=>{
  const full='# Music\n- **Tempo**\n2. `swing`\n> echo\n```js\n**not bold**\n\n  hi\n```';
  for(let i=0;i<=full.length;i++)for(const b of chatBlocks(full.slice(0,i)))if(b.kind!=='code')chatInline(b.text,true);
  assert.deepEqual(chatBlocks(full).map(b=>b.kind),['heading','item','item','quote','code']);
  assert.equal(chatBlocks(full).at(-1)?.text,'**not bold**\n\n  hi');
  assert.equal(chatBlocks('```js\nlet a =').at(-1)?.text,'let a =');
});
test('unfinished emphasis styles the draft, while a final unmatched delimiter is literal',()=>{
  assert.deepEqual(chatInline('**tem',true),[{kind:'bold',text:'tem'}]);
  assert.deepEqual(chatInline('**tem'),[{kind:'text',text:'**tem'}]);
  assert.deepEqual(chatInline('**tempo** / `a`').map(p=>p.kind),['bold','text','code']);
});
test('only a completed, credential-free HTTP(S) link gets an action; HTML/images are never parsed',()=>{
  for(const raw of ['javascript:alert(1)','file:///x','https://user:pw@test.invalid/','//host.invalid','https://x.invalid/\n'])assert.equal(safeChatLink(raw),undefined);
  assert.deepEqual(chatInline('[book](https://example.org/a_(b))')[0],{kind:'link',text:'book',href:'https://example.org/a_(b)'});
  assert.ok(chatInline('[book](https://examp',true).every(p=>p.kind==='text'));
  assert.ok(chatInline('<img onerror=alert(1)> [x](javascript:alert(1))').every(p=>p.kind==='text'));
});
