/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const tesseractRoot = path.dirname(require.resolve('tesseract.js/package.json'));
const coreRoot = path.dirname(require.resolve('tesseract.js-core/package.json', {
  paths: [tesseractRoot],
}));
const languageRoot = path.dirname(require.resolve('@tesseract.js-data/eng/package.json'));
const target = path.join(root, 'public', 'ocr');

fs.mkdirSync(target, { recursive: true });
for (const [source, name] of [
  [path.join(tesseractRoot, 'dist', 'worker.min.js'), 'worker.min.js'],
  ...['', '-simd', '-relaxedsimd'].map((suffix) => {
    const name = `tesseract-core${suffix}-lstm.wasm.js`;
    return [path.join(coreRoot, name), name];
  }),
  [path.join(languageRoot, '4.0.0_best_int', 'eng.traineddata.gz'), 'eng.traineddata.gz'],
]) {
  fs.copyFileSync(source, path.join(target, name));
}
