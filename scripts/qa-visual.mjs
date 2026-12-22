// qa-visual.mjs: QA visual real em 3 viewports (desktop 1440x900,
// tablet 768x1024, mobile 390x844) sobre o build web em dist/.
// Em cada viewport: console/pageerror/requestfailed silenciosos,
// axe-core WCAG 2.1 A/AA reprovando critical/serious, zero overflow
// horizontal e screenshot comparado por pixel com a baseline
// versionada em tests/visual-baselines/ (teto em scripts/qa-visual.json).
// A captura injeta a fonte deterministica versionada (subset DejaVu
// Sans, mesma do qa-visual dos repos irmaos) so para o screenshot,
// depois de axe e overflow na tipografia real. A data do navegador e
// fixada para a tela nao mudar com a virada do dia sem regressao real.
// Uso: npm run build:web && node scripts/qa-visual.mjs
// Baseline nova so com --update-baselines apos revisao visual dos PNGs.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(RAIZ, 'scripts', 'qa-visual.json'), 'utf8'));
const VIEWPORTS = [
  { nome: 'desktop', width: 1440, height: 900 },
  { nome: 'tablet', width: 768, height: 1024 },
  { nome: 'mobile', width: 390, height: 844 },
];
const MAX_DIFF = cfg.maxDiff ?? 0.08;
const BASELINES = join(RAIZ, 'tests', 'visual-baselines');
const ACTUAL = join(RAIZ, 'visual-actual');
const atualizar = process.argv.includes('--update-baselines');
const DATA_FIXA_QA = '2026-12-22T12:00:00';

if (!existsSync(join(RAIZ, 'dist', 'index.html'))) {
  console.error('FALHOU: dist/index.html ausente. Rode npm run build:web antes do qa-visual.');
  process.exit(2);
}

const requireTools = createRequire(join(RAIZ, 'package.json'));
const { chromium } = requireTools('playwright-core');
const axePath = requireTools.resolve('axe-core/axe.min.js');

function findChromium() {
  const candidates = [];
  if (process.env.CHROMIUM_EXECUTABLE) candidates.push(process.env.CHROMIUM_EXECUTABLE);
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  const cache = join(homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of readdirSync(cache).sort().reverse()) {
      candidates.push(join(cache, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'));
      candidates.push(join(cache, entry, 'chrome-linux', 'chrome'));
      candidates.push(join(cache, entry, 'chrome-linux64', 'chrome'));
    }
  } catch { /* sem cache local */ }
  candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('nao e PNG');
  let off = 8; let width = 0; let height = 0; let colorType = 6; let bitDepth = 8;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off); const tipo = buf.toString('ascii', off + 4, off + 8);
    const dados = buf.subarray(off + 8, off + 8 + len);
    if (tipo === 'IHDR') {
      width = dados.readUInt32BE(0); height = dados.readUInt32BE(4);
      bitDepth = dados[8]; colorType = dados[9];
      if (dados[12] !== 0) throw new Error('PNG interlacado nao suportado');
    } else if (tipo === 'IDAT') idat.push(dados);
    else if (tipo === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8 || ![2, 6].includes(colorType)) throw new Error(`PNG nao suportado: ${bitDepth}/${colorType}`);
  const canais = colorType === 6 ? 4 : 3;
  const bruto = inflateSync(Buffer.concat(idat));
  const stride = width * canais;
  const pixels = Buffer.alloc(width * height * 4);
  let pos = 0; const anterior = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filtro = bruto[pos++];
    const linha = Buffer.from(bruto.subarray(pos, pos + stride)); pos += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= canais ? linha[i - canais] : 0;
      const b = anterior[i];
      const c = i >= canais ? anterior[i - canais] : 0;
      let v = linha[i];
      if (filtro === 1) v += a;
      else if (filtro === 2) v += b;
      else if (filtro === 3) v += (a + b) >> 1;
      else if (filtro === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filtro !== 0) throw new Error(`filtro PNG ${filtro}`);
      linha[i] = v & 0xff;
    }
    linha.copy(anterior);
    for (let x = 0; x < width; x++) {
      const s = x * canais; const d = (y * width + x) * 4;
      pixels[d] = linha[s]; pixels[d + 1] = linha[s + 1]; pixels[d + 2] = linha[s + 2];
      pixels[d + 3] = canais === 4 ? linha[s + 3] : 255;
    }
  }
  return { width, height, pixels };
}

function diffRatio(atual, baseline) {
  if (atual.width !== baseline.width || atual.height !== baseline.height) return 1;
  let diff = 0;
  for (let i = 0; i < atual.pixels.length; i += 4) {
    if (Math.abs(atual.pixels[i] - baseline.pixels[i]) > 16
      || Math.abs(atual.pixels[i + 1] - baseline.pixels[i + 1]) > 16
      || Math.abs(atual.pixels[i + 2] - baseline.pixels[i + 2]) > 16) diff++;
  }
  return diff / (atual.width * atual.height);
}

async function servir() {
  const dir = join(RAIZ, 'dist');
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
  const server = createServer((req, res) => {
    try {
      let path = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
      if (path === '/') path = '/index.html';
      const file = join(dir, normalize(path).replace(/^(\.\.[/\\])+/, ''));
      let body;
      try { body = readFileSync(file); } catch {
        if (extname(path) && extname(path) !== '.html') { res.writeHead(404); res.end('not found'); return; }
        body = readFileSync(join(dir, 'index.html'));
        res.writeHead(200, { 'content-type': MIME['.html'] }); res.end(body); return;
      }
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end('not found'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

async function fixarData(page) {
  await page.addInitScript((iso) => {
    const RealDate = Date;
    const fixa = new RealDate(iso).getTime();
    class DataFixa extends RealDate {
      constructor(...args) { super(...(args.length ? args : [fixa])); }
      static now() { return fixa; }
    }
    window.Date = DataFixa;
  }, DATA_FIXA_QA);
}

const executablePath = findChromium();
if (!executablePath) { console.error('FALHOU: Chromium nao encontrado.'); process.exit(2); }
mkdirSync(BASELINES, { recursive: true });
mkdirSync(ACTUAL, { recursive: true });
const falhas = [];
const { server, url } = await servir();
let browser;
try {
  browser = await chromium.launch({
    executablePath,
    args: ['--no-sandbox', '--hide-scrollbars', '--font-render-hinting=none', '--disable-lcd-text', '--force-device-scale-factor=1'],
  });
  for (const vp of VIEWPORTS) {
    const contexto = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, bypassCSP: true, reducedMotion: 'reduce' });
    const page = await contexto.newPage();
    const mensagens = [];
    page.on('console', (m) => mensagens.push(`${m.type()}: ${m.text()}`));
    page.on('pageerror', (e) => mensagens.push(`pageerror: ${e}`));
    page.on('requestfailed', (r) => mensagens.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`));
    await fixarData(page);
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await page.getByText('Backup manual ou pago').waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    const qa = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      h1: document.querySelectorAll('h1').length,
      texto: (document.body.innerText || '').trim().length,
    }));
    if (qa.overflow > 1) falhas.push(`${vp.nome}: overflow horizontal de ${qa.overflow}px`);
    if (qa.h1 === 0 || qa.texto < 50) falhas.push(`${vp.nome}: tela nao montou (h1=${qa.h1}, texto=${qa.texto})`);
    await page.addScriptTag({ path: axePath });
    const axe = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
    });
    const graves = axe.filter((v) => ['critical', 'serious'].includes(v.impact));
    if (graves.length) falhas.push(`${vp.nome}: axe critical/serious: ${JSON.stringify(graves)}`);
    console.log(`${vp.nome}: axe violacoes=${axe.length} critical/serious=${graves.length} overflow=${qa.overflow}px`);
    const fonte = (nome) => readFileSync(join(BASELINES, nome)).toString('base64');
    await page.addStyleTag({ content: `
      @font-face { font-family: "FonteQaVisual"; font-weight: 400; src: url(data:font/woff2;base64,${fonte('fonte-qa-visual.woff2')}) format("woff2"); }
      @font-face { font-family: "FonteQaVisual"; font-weight: 700; src: url(data:font/woff2;base64,${fonte('fonte-qa-visual-Bold.woff2')}) format("woff2"); }
      * { font-family: "FonteQaVisual", sans-serif !important; animation: none !important; transition: none !important; }` });
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.waitForTimeout(300);
    const shot = await page.screenshot({ type: 'png', animations: 'disabled' });
    if (mensagens.length) falhas.push(`${vp.nome}: console nao silencioso: ${mensagens.join(' | ')}`);
    await contexto.close();
    writeFileSync(join(ACTUAL, `${vp.nome}.png`), shot);
    const baselinePath = join(BASELINES, `${vp.nome}.png`);
    if (atualizar) {
      writeFileSync(baselinePath, shot);
      console.log(`${vp.nome} ${vp.width}x${vp.height}: baseline gravada (${shot.length} bytes)`);
    } else if (!existsSync(baselinePath)) {
      falhas.push(`${vp.nome}: baseline ausente em tests/visual-baselines/${vp.nome}.png`);
    } else {
      const ratio = diffRatio(decodePng(shot), decodePng(readFileSync(baselinePath)));
      console.log(`${vp.nome} ${vp.width}x${vp.height}: screenshot diff vs baseline = ${(ratio * 100).toFixed(3)}% (max ${(MAX_DIFF * 100).toFixed(1)}%)`);
      if (ratio > MAX_DIFF) falhas.push(`${vp.nome}: regressao visual ${(ratio * 100).toFixed(2)}% acima do teto`);
    }
  }
} finally {
  await browser?.close();
  server.close();
}
if (falhas.length) { console.error('FALHOU:\n- ' + falhas.join('\n- ')); process.exit(1); }
console.log('OK: qa-visual, axe sem critical/serious, console silencioso, zero overflow e screenshot dentro do teto nos 3 viewports (desktop/tablet/mobile).');
