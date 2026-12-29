import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync('src/components/screens/AiDjChatModal.tsx','utf8');

test('new chat errors are announced to assistive technology',()=>{
  const errorText=source.match(/\{!savedReplyNotice&&<Text([^>]*)>\{error\}<\/Text>/);
  assert.ok(errorText,'chat error text should remain rendered in the error row');
  assert.match(errorText[1],/accessibilityLiveRegion=["']polite["']/,
    'screen readers need a polite announcement when the error changes');
});
