// Copies only the files Chrome needs into dist/ (no tests, scripts or docs), ready for "Load unpacked" or zipping.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
for (const item of ['manifest.json', 'popup.html', 'popup.js', 'sidepanel.html', 'sidepanel.js', 'options.html', 'options.js', 'service-worker.js', 'src', 'assets']) {
  cpSync(join(root, item), join(dist, item), { recursive: true });
}
console.log('dist/ written. Load it via chrome://extensions > Load unpacked, or zip its contents for the Web Store.');
