import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const devDir = path.join(root, 'dist-dev');
const builtPath = path.join(devDir, 'app.html');
if (!fs.existsSync(builtPath)) {
  console.error('Missing dist-dev/app.html — run vite build --mode devbench first');
  process.exit(1);
}
let html = fs.readFileSync(builtPath, 'utf8');
html = html
  .replace('content="Notas"', 'content="[DEV U.1] Notas"')
  .replace('<title>Notas</title>', '<title>[DEV U.1] Notas</title>');
// Never inject <!-- const APP_VER='...' --> so Electron sync-web.js can never mistake DEV for PROD
const outPath = path.join(root, 'index-DEV-U.1.html');
fs.writeFileSync(outPath, html, 'utf8');
fs.rmSync(devDir, { recursive: true, force: true });
console.log(`Generated index-DEV-U.1.html (${Buffer.byteLength(html, 'utf8')} B, isolated DEV U.1)`);
