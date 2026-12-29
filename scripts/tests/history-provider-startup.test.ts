import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

declare const Bun: {Transpiler: new (config: {loader: 'ts'}) => {transformSync(source: string): string}};

test('the provider can initialize the listening-history updater on first render', () => {
  const source = readFileSync('src/context/HolySicContext.tsx', 'utf8');
  const declarations = [source.match(/^  const showToast = [^\n]+/m),
    source.match(/^  const setHistory=useCallback\([\s\S]*?^  \},\[[^\n]*\]\);/m)];
  assert.ok(declarations.every(Boolean));
  const initializer = declarations.map(match => match!).sort((a, b) => a.index! - b.index!)
    .map(match => match[0]).join('\n');
  const js = new Bun.Transpiler({loader:'ts'}).transformSync(`${initializer}\nreturn setHistory;`);
  const initialize = new Function('useCallback', js);
  assert.equal(typeof initialize((callback: unknown) => callback), 'function');
});
