const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const tess = createRequire(require.resolve('tesseract.js/package.json'));
const core = path.dirname(tess.resolve('tesseract.js-core/package.json'));
const destination = path.resolve('frontend/public/static/ocr');
fs.mkdirSync(path.join(destination, 'core'), { recursive: true });
fs.mkdirSync(path.join(destination, 'lang'), { recursive: true });
fs.copyFileSync(path.join(path.dirname(require.resolve('tesseract.js/package.json')), 'dist/worker.min.js'), path.join(destination, 'worker.min.js'));
for (const variant of ['lstm', 'simd-lstm', 'relaxedsimd-lstm']) {
  const name = `tesseract-core-${variant}.wasm.js`;
  fs.copyFileSync(path.join(core, name), path.join(destination, 'core', name));
}
for (const language of ['por', 'eng']) {
  const root = path.dirname(require.resolve(`@tesseract.js-data/${language}/package.json`));
  fs.copyFileSync(path.join(root, '4.0.0_best_int', `${language}.traineddata.gz`), path.join(destination, 'lang', `${language}.traineddata.gz`));
}
fs.copyFileSync(path.join(core, 'LICENSE'), path.join(destination, 'core/LICENSE.txt'));
fs.copyFileSync(path.join(path.dirname(require.resolve('tesseract.js/package.json')), 'dist/worker.min.js.LICENSE.txt'), path.join(destination, 'worker.LICENSE.txt'));
