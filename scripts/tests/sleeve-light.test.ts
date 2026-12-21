import test from 'node:test';
import assert from 'node:assert/strict';
import { reflectionStrength, sleeveLighting } from '../../src/services/artwork/sleeveLighting';

type Pixel = [number, number, number];
function grid(w: number, h: number, at: (x: number, y: number) => Pixel) {
  return Array.from({length: w * h}, (_, i) => at(i % w, Math.floor(i / w)));
}

test('six lights follow the visible crop, not the centre subject or hidden sidebars', () => {
  const blue: Pixel = [0, 0, 145];
  const red: Pixel = [180, 0, 0];
  const light = sleeveLighting(grid(20, 20, (x,y) =>
    x >= 5 && x <= 14 && y >= 5 && y <= 14 ? red : blue), 20);
  assert.equal(light.rim?.length,6);
  assert.ok(light.rim!.every(c => c === light.rim![0] && c.startsWith('#0000')));
  assert.deepEqual(light.rimY,[50,50]);
  for (const sample of [
    sleeveLighting(grid(40,20,x => x < 10 || x >= 30 ? red : blue),40),
    sleeveLighting(grid(20,40,(_,y) => y < 10 || y >= 30 ? red : blue),20),
    sleeveLighting(grid(32,32,x => x < 8 || x >= 24 ? red : blue),32,2),
    sleeveLighting(grid(32,32,(_,y) => y < 8 || y >= 24 ? red : blue),32,.5),
  ]) assert.deepEqual(sample.rim,light.rim);
});

test('edge highlights move independently; blank, white, and nonspatial covers stay conservative', () => {
  const scene = sleeveLighting(grid(20,20,(x,y) =>
    x < 4 && y === 5 ? [240,40,20] : x >= 16 && y === 14 ? [30,215,30] : [4,4,4]),20);
  assert.ok(scene.rimY![0] < 50 && scene.rimY![1] > 50);
  assert.notEqual(scene.rim![2], scene.rim![3]);
  for (const c of [0,80,255]) {
    const plain = sleeveLighting(grid(24,24,()=>[c,c,c]),24);
    assert.ok(plain.rim?.every(v => /^#(..)\1\1$/.test(v)));
    assert.ok(Math.abs(plain.floorLuma! - c/255) < 1e-10);
    assert.ok(reflectionStrength(plain,true) < reflectionStrength(plain,false));
    if (c === 255) assert.ok(reflectionStrength(plain,true) < .21);
    if (c === 0) assert.ok(reflectionStrength(plain,true) > .60);
  }
  assert.deepEqual(sleeveLighting([],0),{});
  assert.deepEqual(sleeveLighting(grid(2,3,()=>[1,2,3]),2),{});
});
