// Tipos compartilhados entre o App (dono do estado) e as abas extraídas.
import type { RunRecord, Schedule } from '../lib/types';

export type Tab = 'painel' | 'arquivos' | 'versoes' | 'agendamento' | 'seguranca';

export interface DesktopSummary {
  name: string;
  vaultDir: string;
  sourceDir: string;
  versions: number[];
  latestVersion: number | null;
  schedule: Schedule;
  runs: RunRecord[];
  keychainAvailable: boolean;
}
