// Run from the project root with Node's --require, without installing a second TS toolchain.
// This loader only transpiles test imports. Run npm run typecheck separately.
const ts = require('typescript');
const fs = require('node:fs');
for (const ext of ['.ts', '.tsx']) {
  require.extensions[ext] = (module, fileName) => {
    const {outputText} = ts.transpileModule(fs.readFileSync(fileName, 'utf8'), {
      fileName,
      compilerOptions: {
        target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
      },
    });
    module._compile(outputText, fileName);
  };
}
