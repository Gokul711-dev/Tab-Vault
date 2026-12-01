// Static guard checks that need no network or dependencies.
// Not a substitute for loading the extension in Chrome or for a real linter.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const problems = [];
const fail = (msg) => problems.push(msg);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (['node_modules', '.git', 'tests', 'scripts', 'dist'].includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

// --- manifest ---
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const ALLOWED = ['alarms', 'contextMenus', 'sidePanel', 'storage', 'tabs'];
if (manifest.manifest_version !== 3) fail('manifest_version must be 3');
if (JSON.stringify([...manifest.permissions].sort()) !== JSON.stringify(ALLOWED)) fail(`permissions must be exactly: ${ALLOWED.join(', ')}`);
for (const key of ['host_permissions', 'optional_permissions', 'optional_host_permissions']) {
  if (manifest[key] && manifest[key].length) fail(`${key} must be empty`);
}
for (const key of ['content_scripts', 'externally_connectable', 'web_accessible_resources', 'commands']) {
  if (manifest[key]) fail(`${key} is not allowed in the MVP`);
}
const referenced = [
  manifest.action?.default_popup, manifest.side_panel?.default_path, manifest.options_page, manifest.background?.service_worker,
  ...Object.values(manifest.icons ?? {}), ...Object.values(manifest.action?.default_icon ?? {})
];
for (const f of referenced) if (!f || !existsSync(join(root, f))) fail(`manifest references a missing file: ${f}`);

// --- syntax ---
const files = walk(root);
for (const f of files.filter((p) => p.endsWith('.js') || p.endsWith('.mjs'))) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) fail(`syntax error in ${relative(root, f)}: ${r.stderr.split('\n')[0]}`);
}

// --- forbidden patterns in shipped source ---
const RULES = [
  [/\beval\s*\(/, 'eval'],
  [/new\s+Function\s*\(/, 'new Function'],
  [/\.(innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/, 'HTML string injection'],
  [/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/, 'network API'],
  [/chrome\.(scripting|history|cookies|webRequest|debugger|downloads|notifications)\b/, 'unapproved Chrome API'],
  [/\bimport\s*\(\s*['"`]https?:/, 'remote import'],
  [/localStorage|sessionStorage/, 'web storage (use chrome.storage.local)']
];
for (const f of files.filter((p) => /\.(js|mjs)$/.test(p))) {
  const text = readFileSync(f, 'utf8');
  for (const [re, label] of RULES) if (re.test(text)) fail(`${relative(root, f)} uses ${label}`);
}
for (const f of files.filter((p) => p.endsWith('.html'))) {
  const text = readFileSync(f, 'utf8');
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(text)) fail(`${relative(root, f)} has an inline script`);
  if (/(src|href)=["']https?:/i.test(text)) fail(`${relative(root, f)} loads a remote resource`);
  if (/\son[a-z]+=/i.test(text)) fail(`${relative(root, f)} has an inline event handler`);
}
for (const f of files.filter((p) => p.endsWith('.css'))) {
  if (/url\(\s*["']?https?:|@import\s+url\(\s*["']?https?:/i.test(readFileSync(f, 'utf8'))) fail(`${relative(root, f)} loads a remote resource`);
}

if (problems.length) {
  console.error(`check failed (${problems.length}):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`check passed: manifest permissions, ${files.filter((p) => /\.(js|mjs)$/.test(p)).length} JS files syntax-checked, guard patterns clean.`);
