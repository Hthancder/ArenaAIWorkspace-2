// Cover-adaptive button ink, including installations that retained Legacy mode.
const test = require('node:test');
const assert = require('node:assert/strict');
const mod = require('node:module'), original = mod._load;
mod._load = function(name,...args) {
  if(name==='react-native') return {Platform:{OS:'web'}};
  return original.call(this,name,...args);
};
const {buildArtworkPalette,buildPaletteFromArtColors,paletteForLightUi,relativeLuminance} = require('../../src/constants/theme.ts');
mod._load=original;
test('legacy Player, lyrics and light controls stay readable over the whole hue wheel',()=>{
  for(let hue=0;hue<360;hue++) {
    const p=buildArtworkPalette('track-'+hue,hue);
    const art=buildPaletteFromArtColors({hue,sat:.8,mono:false,primary:p.accent,secondary:p.seed});
    for(const {accent,onAccent} of [p,art,paletteForLightUi(p),paletteForLightUi(art)]){
      const [lo,hi]=[accent,onAccent].map(relativeLuminance).sort((a,b)=>a-b);
      assert.ok((hi+.05)/(lo+.05)>=4.5,[hue,accent,onAccent].join(':'));
    }
  }
});
