// Backup Guard — preload (contextBridge, baseline D2).
//
// A única ponte entre o renderer e o main. Expõe funções nomeadas; o
// processo main revalida todos os argumentos de novo (nunca se confia no
// renderer). Nenhum acesso direto a `fs`, `child_process` ou `require` no
// renderer — `nodeIntegration` desligado, `contextIsolation` ligado.

import { contextBridge, ipcRenderer } from 'electron';
import type { Manifest, RunRecord, Schedule, VaultHeader } from '../src/lib/types';

export interface VaultSummary {
  header: VaultHeader;
  sourceDir: string;
  versions: number[];
  latestVersion: number | null;
  schedule: Schedule;
  runs: RunRecord[];
  keychainAvailable: boolean;
}

export interface BackupGuardApi {
  openFolderDialog: () => Promise<string | null>;
  createVault: (request: { name: string; sourceDir: string; vaultDir: string; password: string }) => Promise<VaultHeader>;
  openVault: (request: { vaultDir: string; password: string; sourceDir: string }) => Promise<VaultSummary>;
  getVault: (vaultDir: string) => Promise<VaultSummary | null>;
  closeVault: (vaultDir: string) => Promise<boolean>;
  runBackup: (vaultDir: string) => Promise<RunRecord>;
  listManifests: (vaultDir: string) => Promise<Manifest[]>;
  verifyVersion: (vaultDir: string, version: number) => Promise<{ path: string; problem: string }[]>;
  restoreVersion: (request: { vaultDir: string; version: number; targetDir: string; overwrite: boolean }) => Promise<{ filesRestored: number; bytesRestored: number }>;
  setSchedule: (vaultDir: string, schedule: Schedule) => Promise<Schedule>;
  storeSchedulePassword: (vaultDir: string, password: string) => Promise<boolean>;
  clearSchedulePassword: (vaultDir: string) => Promise<boolean>;
  onBackupProgress: (callback: (progress: { phase: string; filesDone: number; filesTotal: number }) => void) => () => void;
  appInfo: () => Promise<{ version: string; platform: string; electron: string; chrome: string; node: string; keychainAvailable: boolean }>;
}

const api: BackupGuardApi = {
  openFolderDialog: () => ipcRenderer.invoke('dialog:open-folder'),
  createVault: (request) => ipcRenderer.invoke('vault:create', request),
  openVault: (request) => ipcRenderer.invoke('vault:open', request),
  getVault: (vaultDir) => ipcRenderer.invoke('vault:get', vaultDir),
  closeVault: (vaultDir) => ipcRenderer.invoke('vault:close', vaultDir),
  runBackup: (vaultDir) => ipcRenderer.invoke('backup:run', vaultDir),
  listManifests: (vaultDir) => ipcRenderer.invoke('backup:manifests', vaultDir),
  verifyVersion: (vaultDir, version) => ipcRenderer.invoke('backup:verify', vaultDir, version),
  restoreVersion: (request) => ipcRenderer.invoke('backup:restore', request),
  setSchedule: (vaultDir, schedule) => ipcRenderer.invoke('schedule:set', vaultDir, schedule),
  storeSchedulePassword: (vaultDir, password) => ipcRenderer.invoke('schedule:store-password', vaultDir, password),
  clearSchedulePassword: (vaultDir) => ipcRenderer.invoke('schedule:clear-password', vaultDir),
  onBackupProgress: (callback) => {
    const listener = (_event: unknown, progress: { phase: string; filesDone: number; filesTotal: number }) => callback(progress);
    ipcRenderer.on('backup:progress', listener);
    return () => ipcRenderer.removeListener('backup:progress', listener);
  },
  appInfo: () => ipcRenderer.invoke('app:info'),
};

contextBridge.exposeInMainWorld('backupGuard', api);

declare global {
  interface Window {
    backupGuard: BackupGuardApi;
  }
}
