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

test('comparison tables preserve literal pipes, code, link safety and heading depth on every prefix',()=>{
  const text='## Một buổi tối\n| Bản thu | Mô tả | Thời lượng |\n|:---|:---:|---:|\n| Live | Guitar \\| bass | 4:12 |\n| Studio | \x60C|G\x60 | 3:54 |\n\n### Kết\n---\n> Nhỏ\n> Nữa';
  for(let i=0;i<=text.length;i++)chatBlocks(text.slice(0,i));
  const rows=chatBlocks(text);
  assert.deepEqual(rows.map(b=>b.kind),['heading','table','heading','rule','quote']);
  assert.equal(rows[0].kind==='heading'&&rows[0].depth,2);
  assert.equal(rows[2].kind==='heading'&&rows[2].depth,3);
  assert.equal(rows[4].text,'Nhỏ\nNữa');
  const t=rows[1];
  assert.ok(t.kind==='table');
  assert.deepEqual(t.align,['left','center','right']);
  assert.deepEqual(chatInline(t.rows[1][1]),[{text:'Guitar | bass',kind:'text'}]);
  assert.deepEqual(chatInline(t.rows[2][1]),[{text:'C|G',kind:'code'}]);
  assert.deepEqual(chatInline('**hát*',true),[{text:'hát',kind:'bold'}]);
  assert.deepEqual(chatInline('track_name _Live_'),[{text:'track_name ',kind:'text'},{text:'Live',kind:'italic'}]);
});
test('a pipe is not enough to create a table and code fences stay literal',()=>{
  const tab='A | B\n---|---\nx | y';
  assert.equal(chatBlocks(tab)[0].kind,'table');
  assert.equal(chatBlocks('\x60\x60\x60\n'+tab+'\n\x60\x60\x60')[0].kind,'code');
  for(const s of ['A | B','a | b\n---|---|---\nx | y | z','a | b\n---|---\nx | y | z','C | G\nD | Em'])
    assert.equal(chatBlocks(s)[0].kind,'paragraph');
});
