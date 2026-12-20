// Backup Guard — processo main do Electron.
//
// Responsabilidades: janela, IPC auditado (baseline D2: cada handler
// valida os argumentos e só lê/escreve dentro das pastas escolhidas pelo
// usuário), agendador local e guarda da senha em memória (nunca em disco
// em claro; para o backup agendado, a senha vai para o chaveiro do
// sistema via safeStorage).
//
// O renderer NUNCA toca o disco diretamente: toda operação passa por
// aqui. A senha vive só na memória deste processo enquanto o cofre está
// aberto; fechar o cofre (ou o app) apaga a senha da memória.

import { app, BrowserWindow, crashReporter, dialog, ipcMain, safeStorage, session, type WebContents } from 'electron';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nextRun } from '../src/lib/schedule';
import { BackupError, type Manifest, type RunRecord, type Schedule, type VaultHeader } from '../src/lib/types';
import { newVaultRequestSchema, restoreRequestSchema, scheduleSchema } from '../src/lib/validate';
import {
  listVersions,
  pruneOldVersions,
  pruneOrphanBlobs,
  readManifest,
  restoreVersion,
  runBackup,
  verifyVersionOnDisk,
} from './engine';
import { resolveSafeDir, resolveSafeNewDir } from './paths';
import { createVault, openVault, provePasswordAndMigrate } from './vault';
import { acquireVaultLock, type VaultLock } from './vault-lock';
import { isAllowedNavigation } from './navigation';

// Relatório de falha local (A128, ESP-08): o minidump fica no disco do
// usuário, na pasta de dados do app. uploadToServer false significa
// nenhum envio, nunca; envio futuro só com opt-in explícito do usuário,
// que não existe hoje. Nada sai da máquina.
crashReporter.start({ submitURL: '', uploadToServer: false, compress: true });

interface OpenVault {
  header: VaultHeader;
  vaultDir: string;
  sourceDir: string;
  password: string;
  schedule: Schedule;
  runs: RunRecord[];
  nextDue: Date | null;
  lock: VaultLock;
}

const openVaults = new Map<string, OpenVault>();
let mainWindow: BrowserWindow | null = null;

const DEFAULT_SCHEDULE: Schedule = {
  frequency: 'daily',
  time: '02:00',
  weekdays: [1, 2, 3, 4, 5],
  enabled: false,
  retention: 7,
};

function configPath(vaultDir: string): string {
  return join(vaultDir, 'config.json');
}

function runsPath(vaultDir: string): string {
  return join(vaultDir, 'runs.json');
}

function scheduleKeyPath(vaultDir: string): string {
  return join(vaultDir, 'schedule-key.b64');
}

function loadConfig(vaultDir: string): { sourceDir: string; schedule: Schedule } {
  try {
    const raw = JSON.parse(readFileSync(configPath(vaultDir), 'utf-8')) as { sourceDir?: unknown; schedule?: unknown };
    const schedule = scheduleSchema.safeParse(raw.schedule);
    return {
      sourceDir: typeof raw.sourceDir === 'string' ? raw.sourceDir : '',
      schedule: schedule.success ? schedule.data : DEFAULT_SCHEDULE,
    };
  } catch {
    return { sourceDir: '', schedule: DEFAULT_SCHEDULE };
  }
}

function saveConfig(vaultDir: string, sourceDir: string, schedule: Schedule): void {
  writeFileSync(configPath(vaultDir), `${JSON.stringify({ sourceDir, schedule }, null, 2)}\n`, 'utf-8');
}

function loadRuns(vaultDir: string): RunRecord[] {
  try {
    const raw = JSON.parse(readFileSync(runsPath(vaultDir), 'utf-8')) as unknown;
    return Array.isArray(raw) ? (raw as RunRecord[]).slice(-50) : [];
  } catch {
    return [];
  }
}

function saveRuns(vaultDir: string, runs: RunRecord[]): void {
  writeFileSync(runsPath(vaultDir), `${JSON.stringify(runs.slice(-50), null, 2)}\n`, 'utf-8');
}

function toSummary(vault: OpenVault) {
  const versions = listVersions(vault.vaultDir);
  return {
    header: vault.header,
    sourceDir: vault.sourceDir,
    versions,
    latestVersion: versions.length > 0 ? versions[versions.length - 1] : null,
    schedule: vault.schedule,
    runs: vault.runs,
    keychainAvailable: safeStorage.isEncryptionAvailable(),
  };
}

function keychainPassword(vaultDir: string): string | null {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    if (!existsSync(scheduleKeyPath(vaultDir))) return null;
    const encrypted = Buffer.from(readFileSync(scheduleKeyPath(vaultDir), 'utf-8').trim(), 'base64');
    return safeStorage.decryptString(encrypted);
  } catch {
    return null;
  }
}

async function executeScheduledBackup(vault: OpenVault): Promise<void> {
  const password = vault.password || keychainPassword(vault.vaultDir);
  if (!password) return;
  try {
    const { manifest, run } = await runBackup(vault.sourceDir, vault.vaultDir, vault.header, password);
    void manifest;
    vault.runs.push(run);
    saveRuns(vault.vaultDir, vault.runs);
    pruneOldVersions(vault.vaultDir, vault.schedule.retention);
    pruneOrphanBlobs(vault.vaultDir, vault.header, password);
  } catch (error) {
    const run: RunRecord = {
      id: `agendado-${Date.now()}`,
      version: 0,
      kind: 'incremental',
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      filesNew: 0,
      filesChanged: 0,
      filesUnchanged: 0,
      filesDeleted: 0,
      bytesNew: 0,
      ok: false,
      error: error instanceof Error ? error.message : 'Falha no backup agendado.',
    };
    vault.runs.push(run);
    saveRuns(vault.vaultDir, vault.runs);
  }
}

function scheduleTick(): void {
  const now = new Date();
  for (const vault of openVaults.values()) {
    if (!vault.schedule.enabled || !vault.nextDue) continue;
    if (now.getTime() < vault.nextDue.getTime()) continue;
    vault.nextDue = nextRun(vault.schedule, now);
    void executeScheduledBackup(vault);
  }
}

const appIndexPath = join(__dirname, '..', '..', 'dist', 'index.html');

/** Defesa em profundidade (auditoria 14/12): renderer local nunca
 * navega para fora do bundle, nunca abre janela/webview. */
function installNavigationGuards(contents: WebContents): void {
  contents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, appIndexPath)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#E8EEF4',
    title: 'Backup Guard',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
  });
  installNavigationGuards(mainWindow.webContents);
  mainWindow.loadFile(appIndexPath);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/** Cofre aberto a partir de caminho do renderer (normalizado, D2). */
function getOpenVault(vaultDir: unknown): OpenVault | null {
  if (typeof vaultDir !== 'string') return null;
  const safe = resolveSafeDir(vaultDir);
  if (safe && openVaults.has(safe)) return openVaults.get(safe) as OpenVault;
  return openVaults.get(vaultDir) ?? null;
}

function registerIpc(): void {
  ipcMain.handle('dialog:open-folder', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('vault:create', (_event, request: unknown) => {
    const parsed = newVaultRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new BackupError('invalid-input', parsed.error.issues[0]?.message ?? 'Dados do cofre inválidos.');
    }
    const { name, sourceDir, vaultDir, password } = parsed.data;
    const safeSource = resolveSafeDir(sourceDir);
    if (!safeSource) throw new BackupError('invalid-input', 'Pasta de origem inválida.');
    const safeVault = resolveSafeNewDir(vaultDir);
    if (!safeVault) throw new BackupError('invalid-input', 'Pasta do cofre inválida.');
    const header = createVault(safeVault, name, password);
    saveConfig(safeVault, safeSource, DEFAULT_SCHEDULE);
    saveRuns(safeVault, []);
    return header;
  });

  ipcMain.handle('vault:open', (_event, request: unknown) => {
    const parsed = (request ?? {}) as { vaultDir?: unknown; password?: unknown; sourceDir?: unknown };
    if (typeof parsed.vaultDir !== 'string' || typeof parsed.password !== 'string' || typeof parsed.sourceDir !== 'string') {
      throw new BackupError('invalid-input', 'Dados de abertura do cofre inválidos.');
    }
    if (parsed.password.length < 12) {
      throw new BackupError('weak-password', 'A senha do cofre precisa ter ao menos 12 caracteres.');
    }
    const safeSource = resolveSafeDir(parsed.sourceDir);
    if (!safeSource) throw new BackupError('invalid-input', 'Pasta de origem inválida.');
    const safeVault = resolveSafeDir(parsed.vaultDir);
    if (!safeVault) throw new BackupError('invalid-input', 'Pasta do cofre inválida.');
    const alreadyOpen = openVaults.get(safeVault);
    if (alreadyOpen) {
      // Reabertura na mesma instância: prova a senha de novo e devolve
      // o cofre já aberto (sem disputar a trava consigo mesmo).
      provePasswordAndMigrate(safeVault, alreadyOpen.header, parsed.password);
      return toSummary(alreadyOpen);
    }
    // Trava exclusiva por cofre em disco (segunda barreira além da
    // instância única): outra instância não abre o mesmo cofre.
    const lock = acquireVaultLock(safeVault);
    let header: VaultHeader;
    try {
      // Prova da senha ANTES de qualquer operação (auditoria 14/12):
      // verificador gravado prova mesmo com zero versões; cofre antigo
      // sem verificador prova pelo manifesto (ou, vazio legado, aceita
      // uma vez) e ganha verificador — ver provePasswordAndMigrate.
      header = provePasswordAndMigrate(safeVault, openVault(safeVault), parsed.password);
    } catch (err) {
      lock.release();
      throw err;
    }
    const config = loadConfig(safeVault);
    const vault: OpenVault = {
      header,
      vaultDir: safeVault,
      sourceDir: safeSource,
      password: parsed.password,
      schedule: config.schedule,
      runs: loadRuns(safeVault),
      nextDue: null,
      lock,
    };
    vault.nextDue = nextRun(vault.schedule, new Date());
    saveConfig(safeVault, safeSource, vault.schedule);
    openVaults.set(safeVault, vault);
    return toSummary(vault);
  });

  ipcMain.handle('vault:get', (_event, vaultDir: unknown) => {
    if (typeof vaultDir !== 'string') return null;
    const vault = getOpenVault(vaultDir);
    return vault ? toSummary(vault) : null;
  });

  ipcMain.handle('vault:close', (_event, vaultDir: unknown) => {
    if (typeof vaultDir !== 'string') return false;
    const vault = getOpenVault(vaultDir);
    if (!vault) return false;
    vault.password = '';
    openVaults.delete(vault.vaultDir);
    vault.lock.release();
    return true;
  });

  ipcMain.handle('backup:run', async (_event, vaultDir: unknown) => {
    if (typeof vaultDir !== 'string') throw new BackupError('invalid-input', 'Cofre inválido.');
    const vault = getOpenVault(vaultDir);
    if (!vault || !vault.password) throw new BackupError('vault-locked', 'Abra o cofre com a senha antes de rodar o backup.');
    const { manifest, run } = await runBackup(
      vault.sourceDir,
      vault.vaultDir,
      vault.header,
      vault.password,
      (progress) => mainWindow?.webContents.send('backup:progress', progress),
    );
    void manifest;
    vault.runs.push(run);
    saveRuns(vault.vaultDir, vault.runs);
    pruneOldVersions(vault.vaultDir, vault.schedule.retention);
    pruneOrphanBlobs(vault.vaultDir, vault.header, vault.password);
    return run;
  });

  ipcMain.handle('backup:manifests', (_event, vaultDir: unknown) => {
    if (typeof vaultDir !== 'string') throw new BackupError('invalid-input', 'Cofre inválido.');
    const vault = getOpenVault(vaultDir);
    if (!vault || !vault.password) throw new BackupError('vault-locked', 'Abra o cofre com a senha antes de listar as versões.');
    const manifests: Manifest[] = [];
    for (const version of listVersions(vault.vaultDir)) {
      manifests.push(readManifest(vault.vaultDir, vault.header, vault.password, version));
    }
    return manifests;
  });

  ipcMain.handle('backup:verify', async (_event, vaultDir: unknown, version: unknown) => {
    if (typeof vaultDir !== 'string' || typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
      throw new BackupError('invalid-input', 'Dados de verificação inválidos.');
    }
    const vault = getOpenVault(vaultDir);
    if (!vault || !vault.password) throw new BackupError('vault-locked', 'Abra o cofre com a senha antes de verificar.');
    return verifyVersionOnDisk(vault.vaultDir, vault.header, vault.password, version);
  });

  ipcMain.handle('backup:restore', async (_event, request: unknown) => {
    const parsed = restoreRequestSchema.safeParse((request ?? {}) as Record<string, unknown>);
    if (!parsed.success) {
      throw new BackupError('invalid-input', parsed.error.issues[0]?.message ?? 'Dados de restauração inválidos.');
    }
    const { version, targetDir, overwrite } = parsed.data;
    const vaultDir = (request as { vaultDir?: unknown }).vaultDir;
    if (typeof vaultDir !== 'string') throw new BackupError('invalid-input', 'Cofre inválido.');
    const safeTarget = resolveSafeDir(targetDir);
    if (!safeTarget) throw new BackupError('invalid-input', 'Pasta de destino inválida.');
    const vault = getOpenVault(vaultDir);
    if (!vault || !vault.password) throw new BackupError('vault-locked', 'Abra o cofre com a senha antes de restaurar.');
    return restoreVersion(vault.vaultDir, vault.header, vault.password, version, safeTarget, overwrite);
  });

  ipcMain.handle('schedule:set', (_event, vaultDir: unknown, schedule: unknown) => {
    if (typeof vaultDir !== 'string') throw new BackupError('invalid-input', 'Cofre inválido.');
    const parsed = scheduleSchema.safeParse(schedule);
    if (!parsed.success) {
      throw new BackupError('invalid-input', parsed.error.issues[0]?.message ?? 'Agendamento inválido.');
    }
    const vault = getOpenVault(vaultDir);
    if (!vault) throw new BackupError('vault-locked', 'Abra o cofre antes de configurar o agendamento.');
    vault.schedule = parsed.data;
    vault.nextDue = nextRun(parsed.data, new Date());
    saveConfig(vault.vaultDir, vault.sourceDir, parsed.data);
    return parsed.data;
  });

  // Auditoria 12/12 (bloqueante): sem cofre aberto, o renderer escrevia/
  // apagava schedule-key.b64 em qualquer pasta. Agora exige cofre aberto
  // e a senha tem que ser a do cofre aberto; o caminho é o do cofre.
  ipcMain.handle('schedule:store-password', (_event, vaultDir: unknown, password: unknown) => {
    if (typeof vaultDir !== 'string' || typeof password !== 'string' || password.length < 12) {
      throw new BackupError('invalid-input', 'Senha inválida para o agendamento.');
    }
    const vault = getOpenVault(vaultDir);
    if (!vault || !vault.password || password !== vault.password) {
      throw new BackupError('vault-locked', 'Abra o cofre com a senha antes de guardar a senha do agendamento.');
    }
    if (!safeStorage.isEncryptionAvailable()) return false;
    const encrypted = safeStorage.encryptString(password);
    writeFileSync(scheduleKeyPath(vault.vaultDir), encrypted.toString('base64'), 'utf-8');
    return true;
  });

  ipcMain.handle('schedule:clear-password', (_event, vaultDir: unknown) => {
    const vault = getOpenVault(vaultDir);
    if (!vault) return false;
    rmSync(scheduleKeyPath(vault.vaultDir), { force: true });
    return true;
  });

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    keychainAvailable: safeStorage.isEncryptionAvailable(),
  }));
}

// Instância única (auditoria 14/12): segunda abertura foca a janela
// existente em vez de disputar cofre/versões/agendamento.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

void app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  // Permissões negadas por padrão: o app local não precisa de nenhuma
  // (câmera, microfone, geolocalização, notificações...).
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  app.on('web-contents-created', (_event, contents) => installNavigationGuards(contents));
  registerIpc();
  createWindow();
  setInterval(scheduleTick, 30_000);
  // Pasta de dados do usuário dentro do userData (nada de segredo aqui).
  mkdirSync(join(app.getPath('userData'), 'vaults'), { recursive: true });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// Fechar o app apaga as senhas da memória (o processo morre com elas).
app.on('before-quit', () => {
  for (const vault of openVaults.values()) {
    vault.password = '';
    vault.lock.release();
  }
  openVaults.clear();
});
