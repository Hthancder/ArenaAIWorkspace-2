// Native-branch JS tests with synthetic Keyboard events. Not an iPhone run.
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const ts = require('typescript');

function load(file, modules = {}, globals = {}) {
  const source = fs.readFileSync(require.resolve('../../src/' + file), 'utf8');
  const exports = {};
  const {outputText} = ts.transpileModule(source, {
    fileName:file, compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  });
  vm.runInNewContext(outputText,{exports,require:id=>modules[id],...globals});
  return exports;
}
const file='components/screens/djRoomViewport.ts';
const {roomInsets,tailIntent}=load(file);
const sheet={x:0,y:132,width:390,height:712};
const docked={screenX:0,screenY:506,width:390,height:338};

test('iOS page sheet, docked keyboard and no duplicated home indicator',()=>{
  const v=roomInsets(sheet,844,34,docked);
  assert.equal(v.overlap,338);
  assert.equal(v.roomHeight,374);
  assert.equal(v.dockBottom,6);
  assert.equal(sheet.y+v.roomHeight,docked.screenY);
  assert.equal(roomInsets(sheet,844,34).dockBottom,34);
  assert.equal(roomInsets(sheet,844,34,{...docked,screenY:844}).overlap,0);
  assert.equal(roomInsets(sheet,844,34,{...docked,screenY:0}).overlap,0);
  assert.equal(roomInsets(sheet,844,34,{...docked,height:0}).overlap,0);
});
test('iPad centered sheet and floating keyboard do not reserve a full-screen inset',()=>{
  const ipad={x:200,y:170,width:680,height:500};
  assert.equal(roomInsets(ipad,844,34,docked).overlap,164);
  assert.equal(roomInsets(ipad,844,34).dockBottom,12);
  assert.equal(roomInsets(ipad,844,34,{...docked,width:198}).overlap,0);
  assert.equal(roomInsets(ipad,844,34,{...docked,height:205}).overlap,0);
});
test('a small backward scroll opts out; only a forward return to the end opts in',()=>{
  const event=(y,height,viewport=600)=>({contentOffset:{y},contentSize:{height},layoutMeasurement:{height:viewport}});
  assert.equal(tailIntent(event(779,1400),800,1400,false),false);
  assert.equal(tailIntent(event(793,1400),779,1400,false),undefined);
  assert.equal(tailIntent(event(799,1400),793,1400,false),true);
  assert.equal(tailIntent(event(780,1400,620),800,1400,false,600),undefined);
  assert.equal(tailIntent(event(757,1418),796,1400,true),false);
  assert.equal(tailIntent(event(757,1418),796,1400,false),false);
  assert.equal(tailIntent(event(720,1365),796,1400,false),undefined);
  assert.equal(tailIntent(event(720,1365),796,1400,true),false);
  assert.equal(tailIntent(event(820,1418),757,1418,true),true);
  assert.equal(tailIntent(event(-25,500),0,500,true),undefined);
});
test('actual iOS hook: will frame, duplicate signal, dictation bar, hide, teardown and stale measurements',()=>{
  for(const motion of [false,true]){
    const callbacks=new Map(), animations=[], slots=[],measures=[];
    let cleanup;
    const rn={Platform:{OS:'ios'},Keyboard:{
      metrics:()=>undefined, addListener:(event,fn)=>{callbacks.set(event,fn);return {remove(){callbacks.delete(event)}}},
      scheduleLayoutAnimation:e=>animations.push(e),
    }};
    let i=0;
    const react={useRef:value=>slots[i++]={current:value},
      useState:()=>{const n=i++;return [slots[n],value=>{slots[n]=typeof value==='function'?value(slots[n]):value}]},
      useCallback:f=>f,useLayoutEffect:f=>{cleanup=f()}};
    const {useDjRoomViewport}=load(file,{react,'react-native':rn});
    const room=useDjRoomViewport(true,390,844,34,motion);
    room.ref.current={measureInWindow:f=>measures.push(f)};
    room.onLayout();
    const a={endCoordinates:docked,isEventFromThisApp:true,duration:250};
    callbacks.get('keyboardWillChangeFrame')(a);
    callbacks.get('keyboardWillShow')(a);
    callbacks.get('keyboardDidShow')(a);
    assert.equal(slots[3],docked);
    measures.at(-1)(0,132,390,712);
    measures[0](0,500,390,344);
    assert.equal(slots[2].height,712);
    callbacks.get('keyboardWillChangeFrame')({...a,endCoordinates:{...docked,screenY:475,height:369}});
    assert.equal(slots[3].screenY,475);
    callbacks.get('keyboardWillHide')(a);
    assert.equal(slots[3],undefined);
    callbacks.get('keyboardDidHide')(a);
    assert.equal(animations.length,motion?3:0);
    cleanup();
    measures.at(-1)(0,400,390,444);
    assert.equal(slots[2].height,712);
    assert.equal(callbacks.size,0);
  }
});
test('Miu and Markdown consume one filtered projection per publication and withdraw it together',()=>{
  let scheduled,parses=0;
  const stream=load('services/ai-dj/chatStreamPresentation.ts',{},{
    setTimeout:f=>{scheduled=f;return 1},clearTimeout:()=>{},
  });
  const companion=load('components/screens/DjCompanion.tsx',{
    react:{memo:f=>f},'../../theme/ui':{themedSheet:()=>({})},
    '../../services/ai-dj/chatStreamPresentation':stream,
    '../../services/ai-dj/agent':{streamedReplyPresentation:raw=>{parses++;return {text:raw,cues:['cue']}}},
    '../../services/ai-dj/musicMemoryIntent':{safeDjVisibleStream:text=>text.split('!')[0]},
    '../../services/ai-dj/djCompanion':{djBeat:text=>({at:text.length,shape:'short'})},
    '../../services/ai-dj/djExpression':{expressionAt:(_,length)=>length?'happy':undefined},
  });
  const source=companion.createDjVisibleStream(),a=[],b=[],present=[],prompts=[];
  source.subscribePresence(()=>present.push(source.hasText()));
  source.subscribeMiuPrompt(()=>prompts.push(source.getMiuPrompt()));
  source.subscribe(()=>a.push(source.getFrame()));
  source.subscribe(()=>b.push(source.getFrame()));
  for(let i=0;i<90;i++)source.append('a');
  scheduled();
  assert.equal(parses,2); // empty initial frame + one publication, not one per reader
  assert.equal(a[0],b[0]);
  assert.equal(a[0].expression,'happy');
  assert.equal(source.beats.read().at,90);
  assert.equal(source.replayedPrefix(),false);
  source.append('!hidden');scheduled();
  assert.equal(a[1].text,'a'.repeat(90));
  assert.equal(a[1].expression,undefined);
  source.show(false);
  assert.equal(source.getFrame().text,'');
  assert.equal(source.getFrame().expression,undefined);
  assert.equal(source.beats.read(),undefined);
  source.show(true);scheduled();
  assert.equal(source.getFrame().text,'a'.repeat(90));
  assert.equal(source.beats.read(),undefined,'reopening does not repeat the last syllable');
  assert.equal(source.replayedPrefix(),true);
  source.clear();
  assert.equal(source.checkpoint(),'');
  assert.deepEqual(present,[true,false,true,false]);
  assert.deepEqual(prompts,['happy',true,false,true,false]);
});
