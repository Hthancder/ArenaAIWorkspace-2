import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverEffect, coverStage } from '../../src/components/video/coverStage';

test('cover and video preferences are independent, with a conservative light-off migration', () => {
  assert.equal(coverEffect('auto', 0), 'off');
  assert.equal(coverEffect('auto', .8), 'both');
  for (const choice of ['light','mirror','off','both'] as const) {
    for (const energy of [0, .45, 1]) assert.equal(coverEffect(choice,energy), choice);
  }
});

test('cover, subtitle, video status and transport lanes fit down to a rotated small phone', () => {
  for (const [w,h,inset,top,bottom] of [
    [320,568,16,60,14],[320,568,16,106,14],[390,844,16,95,34],[430,932,16,107,34],
    [568,320,16,60,14],[667,375,16,60,14],[844,390,47,60,21],[932,430,59,60,21],
    [768,1024,16,72,20],[1024,768,20,72,20],[1366,768,16,60,14],
  ]) for (const font of [16,25,42]) for (const note of [true,false]) for (const lyrics of [true,false]) {
    const c = coverStage(w,h,inset,inset,top,bottom,lyrics,note,font);
    const artBottom = c.artY + c.side;
    assert.ok(c.side > 120 && c.artY >= top);
    assert.ok(c.artX >= inset && c.artX+c.side <= w-inset);
    assert.ok(c.depth > 0 && artBottom + 5 + c.depth <= h-bottom);
    assert.ok(c.x + c.column <= w-inset+1 && c.column >= 240);
    assert.ok(c.centerY+30 <= h-bottom-51);
    assert.ok(c.statusY + (note ? 48 : 0) <= c.centerY-30);
    if (c.split) assert.ok(c.artX+c.side < c.x);
    else assert.ok(artBottom + 5 + c.depth <= c.textY);
    if (lyrics) {
      const height = Math.round(Math.round(font * .95 * c.scale)*1.36)*c.rows+14;
      assert.ok(c.textY >= top && c.textY + height <= c.statusY+1);
    }
  }
});
