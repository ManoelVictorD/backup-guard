// Backup Guard — tipos do domínio (compartilhados entre web e Electron).
//
// Um cofre é uma pasta com:
//   vault.json            — cabeçalho EM CLARO: id, sal (base64), parâmetros
//                           do KDF e versão atual. O sal em claro é o padrão
//                           (como o cabeçalho do LUKS): sem ele não dá para
//                           derivar a chave; ele sozinho não ajuda a quebrar
//                           a senha.
//   manifests/vNNNN.bgenc — manifesto da versão N, CIFRADO com a chave do
//                           cofre (AES-256-GCM). Lista arquivos + hashes.
//   objects/<sha256>.bgenc — conteúdo cifrado, endereçado pelo hash do
//                           conteúdo em claro (deduplicação natural: o mesmo
//                           conteúdo, em qualquer arquivo, ocupa um só blob).
//   schedule.json         — agendamento EM CLARO (sem segredo): frequência,
//                           horário e dias. A senha do agendamento vive no
//                           chaveiro do sistema (Electron safeStorage),
//                           nunca aqui.
//   latest.json           — número da versão mais recente (em claro, sem dado
//                           sensível).

export const MANIFEST_FORMAT = 'backup-guard-manifest/1';
export const VAULT_FORMAT = 'backup-guard-vault/1';
export const MAX_FILE_BYTES = 1024 * 1024 * 1024; // 1 GiB por arquivo
export const MAX_FILES_PER_BACKUP = 200_000;
export const MAX_PATH_LENGTH = 1024;
export const RETENTION_DEFAULT = 7;

/** Uma entrada de arquivo dentro de um manifesto. */
export interface ManifestFile {
  /** Caminho relativo à raiz da origem, sempre com `/`. */
  path: string;
  size: number;
  mtimeMs: number;
  /** SHA-256 do conteúdo EM CLARO (é o endereço do blob). */
  sha256: string;
  /** Nome do blob cifrado dentro de objects/. */
  blob: string;
  /** Tamanho do blob cifrado (IV + ciphertext + tag). */
  encryptedBytes: number;
}

export type BackupKind = 'full' | 'incremental';

export interface Manifest {
  format: typeof MANIFEST_FORMAT;
  vaultId: string;
  version: number;
  kind: BackupKind;
  /** Versão-pai (null no backup completo inicial). */
  parentVersion: number | null;
  createdAt: string;
  /** Arquivos presentes nesta versão (estado completo da origem). */
  files: ManifestFile[];
  /** Caminhos que existiam na versão-pai e sumiram nesta. */
  deleted: string[];
  /** Totais da execução (para o histórico). */
  stats: {
    filesNew: number;
    filesChanged: number;
    filesUnchanged: number;
    filesDeleted: number;
    bytesNew: number;
  };
}

export interface VaultHeader {
  format: typeof VAULT_FORMAT;
  vaultId: string;
  createdAt: string;
  kdf: { algo: 'PBKDF2-SHA-512'; iterations: number; saltB64: string };
  /** Nome de exibição dado pelo usuário. */
  name: string;
  /**
   * Verificador de senha (auditoria 14/12): constante conhecida cifrada
   * com a chave derivada (IV + ciphertext + tag GCM, base64). Prova a
   * senha mesmo com zero versões — sem ele, qualquer senha abria um
   * cofre vazio e um erro de digitação virava a senha do 1º backup.
   * Opcional só para compatibilidade: cofre antigo sem verificador
   * continua abrindo e ganha um na primeira abertura provada (com
   * versões, a prova é o manifesto; vazio legado, a senha digitada é
   * aceita uma vez e gravada — residual documentado no THREAT-MODEL).
   * Não enfraquece o KDF: testar senha continua custando o PBKDF2
   * inteiro, como já custava decifrar um manifesto.
   */
  verifier?: { algo: 'AES-256-GCM'; dataB64: string };
}

export type ScheduleFrequency = 'daily' | 'weekly' | 'disabled';

export interface Schedule {
  frequency: ScheduleFrequency;
  /** Horário local "HH:MM". */
  time: string;
  /** Dias da semana (0 = domingo) — só vale para weekly. */
  weekdays: number[];
  enabled: boolean;
  retention: number;
}

export interface VaultConfig {
  header: VaultHeader;
  /** Pasta de origem (caminho absoluto, só no desktop). */
  sourceDir: string;
  /** Pasta do cofre (caminho absoluto, só no desktop). */
  vaultDir: string;
  schedule: Schedule;
}

/** Um arquivo da origem, pronto para o planejamento do backup. */
export interface SourceFile {
  path: string;
  size: number;
  mtimeMs: number;
  sha256: string;
}

/** Resultado do planejamento: o que entra no próximo backup. */
export interface BackupPlan {
  kind: BackupKind;
  parentVersion: number | null;
  toEncrypt: SourceFile[];
  unchanged: SourceFile[];
  deleted: string[];
}

export interface RunRecord {
  id: string;
  version: number;
  kind: BackupKind;
  startedAt: string;
  finishedAt: string;
  filesNew: number;
  filesChanged: number;
  filesUnchanged: number;
  filesDeleted: number;
  bytesNew: number;
  ok: boolean;
  error?: string;
}

/** Erros do domínio — mensagem segura para exibir (sem caminho interno). */
export class BackupError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'BackupError';
    this.code = code;
  }
}
