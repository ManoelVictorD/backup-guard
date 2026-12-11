/**
 * console-check.mjs — verificação A39 (console totalmente silencioso).
 *
 * Abre a demo construída no Chromium headless com o Playwright
 * (playwright-core, devDependency — sem baixar navegador: o binário vem de
 * CHROMIUM_EXECUTABLE ou do chromium_headless_shell já instalado em
 * ~/.cache/ms-playwright; no CI usa o Chrome pré-instalado no runner).
 *
 * Captura TODAS as mensagens do console (log, info, warning, error),
 * exceções não tratadas (pageerror), requisições falhadas e qualquer
 * requisição para fora de localhost durante o carregamento + o fluxo
 * completo da demonstração (criar cofre → backup completo → editar →
 * backup incremental → simular ataque → verificar (detecta) → restaurar
 * com verificação → navegar pelas abas), e sai com código diferente de
 * zero se houver qualquer achado — imprimindo a lista completa.
 *
 * Uso:
 *   CHROMIUM_EXECUTABLE=/caminho/do/chrome node scripts/console-check.mjs <url> [timeoutMs]
 */
import { chromium } from 'playwright-core';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2];
const timeoutMs = Number(process.argv[3] || 120000);

if (!url) {
  console.error('Uso: node scripts/console-check.mjs <url> [timeoutMs]');
  process.exit(2);
}

function findChromium() {
  const candidates = [];
  if (process.env.CHROMIUM_EXECUTABLE) candidates.push(process.env.CHROMIUM_EXECUTABLE);
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  const cache = join(homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of readdirSync(cache)) {
      if (entry.startsWith('chromium-') && !entry.startsWith('chromium_headless_shell-')) {
        candidates.push(join(cache, entry, 'chrome-linux', 'chrome'));
      }
    }
    for (const entry of readdirSync(cache)) {
      if (entry.startsWith('chromium_headless_shell-')) {
        candidates.push(join(cache, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'));
      }
    }
  } catch {
    // sem cache — tenta os binários do sistema
  }
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    candidates.push(p);
  }
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

const executablePath = findChromium();
if (!executablePath) {
  console.error(
    'FALHOU: nenhum binário Chromium/Chrome encontrado.\n' +
      'Defina CHROMIUM_EXECUTABLE com o caminho do binário (ex.: o chromium_headless_shell em ~/.cache/ms-playwright).',
  );
  process.exit(2);
}

const findings = [];
const seen = new Set();
function addFinding(source, type, text) {
  const key = `${source}|${type}|${text}`;
  if (seen.has(key)) return;
  seen.add(key);
  findings.push({ source, type, text });
}

let browser;
try {
  browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('console', (msg) => {
    addFinding('console', msg.type(), msg.text());
  });
  page.on('pageerror', (error) => {
    addFinding('exception', 'error', String(error));
  });
  page.on('requestfailed', (request) => {
    addFinding('requestfailed', 'error', `${request.url()} — ${request.failure()?.errorText ?? 'falhou'}`);
  });
  page.on('request', (request) => {
    const u = new URL(request.url());
    if (u.protocol.startsWith('http') && u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') {
      addFinding('network-externa', 'error', `Requisição para fora de localhost: ${request.url()}`);
    }
  });

  await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
  await page.waitForTimeout(1500);

  // 1. Tela inicial carrega (hero do app visível).
  await page.getByText('Backup manual ou pago').waitFor({ timeout: 20000 });

  // 2. Cria o cofre de demonstração (a senha já vem preenchida).
  await page.getByTestId('criar-cofre-demo').click();
  await page.getByTestId('fazer-backup').waitFor({ timeout: timeoutMs });
  await page.waitForTimeout(500);

  // 3. Backup completo (versão 1).
  await page.getByTestId('fazer-backup').click();
  await page.getByText('Backup completo (versão 1)').waitFor({ timeout: timeoutMs });

  // 4. Simula a edição de um arquivo e roda o incremental (versão 2).
  await page.getByTestId('simular-edicao').click();
  await page.getByTestId('fazer-backup').click();
  await page.getByText('Backup incremental (versão 2)').waitFor({ timeout: timeoutMs });

  // 5. Aba de versões: simula o ataque no blob da v2 e verifica — o app
  // tem que DETECTAR a adulteração.
  await page.getByRole('button', { name: 'Versões e restauração' }).click();
  await page.getByTestId('adulterar-v2').click();
  await page.getByTestId('verificar-v2').click();
  await page.getByText(/problema\(s\) de integridade detectado/).waitFor({ timeout: timeoutMs });

  // 6. Restaura a versão 1 (íntegra) com verificação e confere o conteúdo.
  await page.getByTestId('restaurar-v1').click();
  await page.getByText('Conteúdo restaurado — versão 1').waitFor({ timeout: timeoutMs });
  await page.getByText('CONTRATO DE PRESTAÇÃO DE SERVIÇOS').waitFor({ timeout: timeoutMs });

  // 7. Navega pelas demais abas (Arquivos, Agendamento, Como protege).
  await page.getByRole('button', { name: 'Arquivos' }).click();
  await page.getByText('Arquivos da pasta virtual').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Agendamento' }).click();
  await page.getByText('Agendamento do backup').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Como protege' }).click();
  await page.getByText('Como o Backup Guard protege seus arquivos').waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
} catch (error) {
  addFinding('console-check', 'error', `Falha na interação: ${error}`);
} finally {
  if (browser) await browser.close();
}

if (findings.length > 0) {
  console.error(`FALHOU: ${findings.length} achado(s) no console/rede:`);
  for (const f of findings) console.error(`- [${f.source}] (${f.type}) ${f.text}`);
  process.exit(1);
}
console.log('OK: console totalmente silencioso (0 mensagens) e nenhuma requisição externa.');
