import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createImportListRunOwner} from '../../src/services/import/importListRunOwner';

declare const Bun: {Transpiler: new (config: {loader: 'ts'}) => {transformSync(source: string): string}};

const modal=readFileSync('src/components/merge/ImportModal.tsx','utf8');

test('picking an M3U in Link mode completes after switching to List', async () => {
  let release!: (results: unknown[]) => void;
  const pending = new Promise<unknown[]>(resolve => { release = resolve; });
  const code = modal.slice(modal.indexOf('  const [mode, setMode]'), modal.indexOf('  const paste = async'));
  const factory = new Function('useState', 'useRef', 'useEffect', 'createImportListRunOwner', 'parseM3U',
    'resolveM3U', 'DocumentPicker', 'Platform', 'stripPlaylistExt', 'pendingM3U',
    new Bun.Transpiler({loader:'ts'}).transformSync(`const visible=true, initialMode='link', initialText='', vi=false;\n${code}\nreturn {mode,busy,rows,pickM3U};`));
  type Effect = {deps: unknown[]; cleanup?: () => void};
  const state: unknown[] = [], refs: {current: unknown}[] = [], effects: Effect[] = [];
  function render() {
    let si = 0, ri = 0, ei = 0;
    const pendingEffects: (() => void)[] = [];
    const view = factory(
      (initial: unknown) => { const i = si++; if (!(i in state)) state[i] = initial; return [state[i], (v: unknown) => { state[i] = v; }]; },
      (current: unknown) => refs[ri++] ?? (refs[ri - 1] = {current}),
      (effect: () => Effect['cleanup'], deps: unknown[]) => {
        const i = ei++, old = effects[i];
        if (!old || deps.some((dep, j) => !Object.is(dep, old.deps[j]))) {
          pendingEffects.push(() => { old?.cleanup?.(); effects[i] = {deps, cleanup:effect()}; });
        }
      },
      createImportListRunOwner, () => ({entries:[{}], name:'Test'}), () => pending,
      {getDocumentAsync:async()=>({assets:[{name:'Test.m3u', file:{text:async()=> '#EXTM3U'}}]})},
      {OS:'web'}, (name: string) => name, null);
    pendingEffects.forEach(effect => effect());
    return view;
  }
  render();
  await render().pickM3U();
  assert.equal(render().mode, 'list');
  assert.equal(render().busy, true);
  release([{entry:{title:'Test song'}, options:[{id:'song'}]}]);
  await pending;
  await Promise.resolve();
  const ready = render();
  assert.equal(ready.rows[0]?.item.title, 'Test song');
  assert.equal(ready.busy, false);
});

test('a newer list query owns results; an older slow query cannot overwrite it', async () => {
  const owner=createImportListRunOwner();
  const first=owner.begin();
  let publishFirst=0;
  const delayed=Promise.resolve().then(()=>{if(owner.isCurrent(first))publishFirst++;});
  const second=owner.begin();
  await delayed;
  assert.equal(owner.isCurrent(first),false);
  assert.equal(owner.isCurrent(second),true);
  assert.equal(publishFirst,0);
  owner.cancel();
  assert.equal(owner.isCurrent(second),false);
});

test('closing or leaving list mode invalidates the current matching run', () => {
  const owner=createImportListRunOwner();
  const run=owner.begin();
  owner.cancel();
  assert.equal(owner.isCurrent(run),false);
});

test('ImportModal clears edited results and checks ownership before publishing a batch',()=>{
  assert.match(modal,/const setText=\(value:string\)=>\{stopLink\(\);stopList\(\);setRows\(\[\]\)/);
  assert.match(modal,/if\(!listOwner\.current\.isCurrent\(run\)\)return;\s*setRows\(out\)/);
  assert.match(modal,/stopLink\(\);stopList\(\);setMode\(m\)/);
  assert.match(modal,/if \(!visible\) \{ stopLink\(\); stopList\(\); \}/);
});

test('M3U matching cannot publish progress or rows after its modal session is canceled',()=>{
  const body=modal.slice(modal.indexOf('const runM3U = async'),modal.indexOf('const pickM3U = async'));
  assert.match(body,/run=listOwner\.current\.begin\(\)/);
  assert.match(body,/if \(!visible \|\| !listOwner\.current\.isCurrent\(run\)\) return;/);
  assert.match(body,/if \(listOwner\.current\.isCurrent\(run\)\) setProgress/);
  assert.match(body,/if \(!listOwner\.current\.isCurrent\(run\)\) return;\s*setRows/);
  assert.match(body,/if \(listOwner\.current\.isCurrent\(run\)\) \{ setBusy\(false\); setProgress\(null\); \}/);
  assert.match(body,/catch \{\s*if \(listOwner\.current\.isCurrent\(run\)\) setMessage/);
  const picker=modal.slice(modal.indexOf('const pickM3U = async'),modal.indexOf('const paste = async'));
  assert.match(picker,/if \(!a \|\| !visible \|\| !listOwner\.current\.isCurrent\(run\)\) return;/);
  assert.match(picker,/if \(visible && listOwner\.current\.isCurrent\(run\)\) setMessage/);
});
