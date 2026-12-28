// Puts the on-device detector next to the web app and creates your .env file. Run once: npm run setup
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), from = join(root, 'node_modules/@mediapipe/tasks-vision'), to = join(root, 'web/vendor');
mkdirSync(join(to, 'wasm'), { recursive: true });
copyFileSync(join(from, 'vision_bundle.mjs'), join(to, 'vision_bundle.mjs'));
for (const f of readdirSync(join(from, 'wasm'))) if (/^vision_wasm_/.test(f) && !f.includes('module')) cpSync(join(from, 'wasm', f), join(to, 'wasm', f));
console.log('ok  detector code');

const model = join(to, 'efficientdet_lite0.tflite');
if (!existsSync(model) || statSync(model).size < 1e6) {
  const r = await fetch('https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/latest/efficientdet_lite0.tflite');
  if (!r.ok) throw new Error(`The detector model did not download: ${r.status}`);
  writeFileSync(model, Buffer.from(await r.arrayBuffer()));
}
console.log('ok  detector model', (statSync(model).size / 1e6).toFixed(1), 'MB');
if (!existsSync(join(root, '.env'))) { copyFileSync(join(root, '.env.example'), join(root, '.env')); console.log('ok  .env created, put your API key there'); }
console.log('\nNext: npm run demo   (no key needed)   or   npm start');
