import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateSrc = fs.readFileSync(path.join(root, 'src', 'core', 'state.js'), 'utf8');
const m = stateSrc.match(/APP_VER\s*=\s*'([^']+)'/);
if (!m) {
  console.error('Could not find APP_VER in src/core/state.js');
  process.exit(1);
}
const ver = m[1];
const builtPath = path.join(root, 'dist', 'app.html');
if (!fs.existsSync(builtPath)) {
  console.error('Missing dist/app.html — run vite build first');
  process.exit(1);
}
let html = fs.readFileSync(builtPath, 'utf8');
const marker = `<!-- const APP_VER='${ver}' -->`;
if (!html.includes(marker)) {
  html = html.replace(/<\/body>/i, `${marker}</body>`);
}
fs.writeFileSync(path.join(root, 'dist', 'index.html'), html, 'utf8');
fs.writeFileSync(path.join(root, 'index.html'), html, 'utf8');
console.log(`Synced dist/index.html & index.html (${Buffer.byteLength(html, 'utf8')} B, v${ver})`);
