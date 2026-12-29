import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateSrc = fs.readFileSync(path.join(root, 'src', 'core', 'state.js'), 'utf8');
const dm = stateSrc.match(/DEV_VER\s*=\s*'([^']+)'/);
const devVer = (dm && dm[1]) || 'U.2';
const series = (devVer.match(/^[A-Za-z]+/) || ['U'])[0];

const devDir = path.join(root, 'dist-dev');
const builtPath = path.join(devDir, 'app.html');
if (!fs.existsSync(builtPath)) {
  console.error('Missing dist-dev/app.html — run vite build --mode devbench first');
  process.exit(1);
}
let html = fs.readFileSync(builtPath, 'utf8');
html = html
  .replace('content="Notas"', `content="[DEV ${devVer}] Notas"`)
  .replace('<title>Notas</title>', `<title>[DEV ${devVer}] Notas</title>`);
// Never inject <!-- const APP_VER='...' --> so Electron sync-web.js can never mistake DEV for PROD
const outDir = path.join(root, `index dev-${series}`);
fs.mkdirSync(outDir, { recursive: true });
const outFile = `index-DEV-${devVer}.html`;
const outPath = path.join(outDir, outFile);
fs.writeFileSync(outPath, html, 'utf8');
fs.rmSync(devDir, { recursive: true, force: true });
console.log(`Generated index dev-${series}/${outFile} (${Buffer.byteLength(html, 'utf8')} B, isolated DEV ${devVer})`);
