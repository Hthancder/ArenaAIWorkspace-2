import test from 'node:test';
import assert from 'node:assert/strict';
import {sleeveBackdrop} from '../../src/theme/collectionTone';
import {contrast} from '../../src/services/ui/signature';
import {parseHex} from '../../src/theme/colorMath';
import type {ArtColors} from '../../src/services/artwork/artworkColors';

const sleeve=(primary:string,mono=false):ArtColors=>({
  primary,secondary:primary,dark:'#1A1513',hue:0,sat:mono?0:.8,mono,
  corners:[primary,primary,primary,primary],
});

test('same page gets restrained warm and cool material from the actual jacket',()=>{
  const base='#0A0A0F',ink='#F6F6F9';
  const warm=sleeveBackdrop(base,ink,sleeve('#C97D4A'),.35,true);
  const cool=sleeveBackdrop(base,ink,sleeve('#276E72'),.35,true);
  const [r,,b]=parseHex(warm)!;
  const [cr,,cb]=parseHex(cool)!;
  assert.ok(r>b && cb>cr);
  assert.notEqual(warm,cool);
  assert.ok(contrast(warm,ink)>7&&contrast(cool,ink)>7);
});

test('missing cover and zero user influence are neutral; extreme covers keep light/dark legible',()=>{
  const base='#0A0A0F',ink='#F6F6F9';
  assert.equal(sleeveBackdrop(base,ink,null,1,true),base);
  assert.equal(sleeveBackdrop(base,ink,sleeve('#FF00FF'),0,true),base);
  assert.equal(sleeveBackdrop(base,ink,sleeve('#FF00FF'),NaN,true),base);
  assert.ok(contrast(ink,sleeveBackdrop(base,ink,sleeve('#FFFFFF',true),1,true))>=4.5);
  assert.ok(contrast('#15131C',sleeveBackdrop('#F6F5FA','#15131C',sleeve('#000000',true),1,false))>=4.5);
});

test('custom foreground close to the WCAG threshold wins over a bright cover',()=>{
  const base='#242428',ink='#929299';
  assert.ok(contrast(ink,base)>=4.5);
  const tone=sleeveBackdrop(base,ink,sleeve('#FFFFFF'),1,true);
  assert.ok(contrast(ink,tone)>=4.5);
});
