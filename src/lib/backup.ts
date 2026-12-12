// Backup Guard — lógica pura do backup (sem I/O, sem Electron).
//
// Estas funções são o coração do produto e rodam iguais na demo web e no
// app de desktop: o planejamento (completo x incremental), a verificação
// de integridade e o plano de restauração. Tudo aqui é testável sem disco
// e sem janela — os testes cobrem cada ramo.

import {
  BackupError,
  MANIFEST_FORMAT,
  MAX_FILE_BYTES,
  MAX_FILES_PER_BACKUP,
  MAX_PATH_LENGTH,
  type BackupPlan,
  type Manifest,
  type ManifestFile,
  type SourceFile,
} from './types';

/**
 * Valida um caminho relativo de arquivo dentro da origem.
 * Rejeita: vazio, absoluto, `..`, barra invertida, NUL, controle, longo
 * demais e `.`/`..` como segmento. É a barreira contra path traversal
 * (baseline A9/A10/B11): caminho que vem de fora — do manifesto de um
 * cofre que pode ter sido adulterado — nunca é confiado sem passar aqui.
 */
export function isSafeRelativePath(path: string): boolean {
  if (typeof path !== 'string') return false;
  if (path.length === 0 || path.length > MAX_PATH_LENGTH) return false;
  if (path.startsWith('/') || path.startsWith('\\')) return false;
  if (path.includes('\\') || path.includes('\0')) return false;
  // Caracteres de controle (U+0000–U+001F, U+007F) não entram em caminho:
  // checagem por código, sem regex de controle (o ESLint proíbe a regex).
  for (let i = 0; i < path.length; i += 1) {
    const code = path.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  const segments = path.split('/');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment.includes('..')) return false;
    // Windows: ADS (arquivo:stream), nomes reservados (CON, PRN, AUX, NUL,
    // COM1-9, LPT1-9) e segmento terminando em ponto/espaço são armadilhas
    // de restauração — recusados em qualquer plataforma (auditoria 12/12).
    if (segment.includes(':')) return false;
    if (/[. ]$/.test(segment)) return false;
    const base = segment.split('.')[0]?.toUpperCase() ?? '';
    if (['CON', 'PRN', 'AUX', 'NUL'].includes(base) || /^(COM|LPT)[1-9]$/.test(base)) return false;
  }
  return true;
}

/** O nome do blob de um conteúdo é o próprio hash: dedupe por construção. */
export function blobNameFor(sha256: string): string {
  return `${sha256}.bgenc`;
}

/**
 * Planeja o próximo backup a partir do manifesto anterior (ou null no
 * primeiro backup) e da lista atual de arquivos da origem.
 *
 * Regra: arquivo com mesmo caminho E mesmo hash é "inalterado" — o blob
 * já existe no cofre e não é cifrado de novo. Arquivo novo ou com hash
 * diferente vai para `toEncrypt`. Arquivo que sumiu vai para `deleted`.
 * Dois arquivos com o mesmo conteúdo compartilham o blob (deduplicação).
 */
export function planBackup(previous: Manifest | null, current: SourceFile[]): BackupPlan {
  if (current.length > MAX_FILES_PER_BACKUP) {
    throw new BackupError('too-many-files', `O backup suporta até ${MAX_FILES_PER_BACKUP.toLocaleString('pt-BR')} arquivos por execução.`);
  }
  const seen = new Set<string>();
  for (const file of current) {
    if (!isSafeRelativePath(file.path)) {
      throw new BackupError('unsafe-path', `Caminho inválido na origem: ${file.path}`);
    }
    if (seen.has(file.path)) {
      throw new BackupError('duplicate-path', `Caminho duplicado na origem: ${file.path}`);
    }
    seen.add(file.path);
    if (!Number.isInteger(file.size) || file.size < 0) {
      throw new BackupError('invalid-file', `Tamanho inválido para o arquivo: ${file.path}`);
    }
    if (!/^[0-9a-f]{64}$/.test(file.sha256)) {
      throw new BackupError('invalid-hash', `Hash SHA-256 inválido para o arquivo: ${file.path}`);
    }
  }

  if (previous === null) {
    return { kind: 'full', parentVersion: null, toEncrypt: current, unchanged: [], deleted: [] };
  }

  const prevByPath = new Map(previous.files.map((f) => [f.path, f]));
  const toEncrypt: SourceFile[] = [];
  const unchanged: SourceFile[] = [];
  const currentPaths = new Set<string>();
  for (const file of current) {
    currentPaths.add(file.path);
    const prev = prevByPath.get(file.path);
    if (prev && prev.sha256 === file.sha256) unchanged.push(file);
    else toEncrypt.push(file);
  }
  const deleted = previous.files.filter((f) => !currentPaths.has(f.path)).map((f) => f.path);
  return { kind: 'incremental', parentVersion: previous.version, toEncrypt, unchanged, deleted };
}

/**
 * Constrói o manifesto da nova versão a partir do plano e dos blobs
 * cifrados nesta execução. Arquivos inalterados herdam a entrada do
 * manifesto anterior (mesmo blob, sem recifrar).
 */
export function buildManifest(
  vaultId: string,
  version: number,
  plan: BackupPlan,
  previous: Manifest | null,
  encryptedSizes: Map<string, number>,
  now: Date = new Date(),
): Manifest {
  const prevByPath = new Map((previous?.files ?? []).map((f) => [f.path, f]));
  const files: ManifestFile[] = [];
  let filesNew = 0;
  let filesChanged = 0;
  let bytesNew = 0;
  for (const file of [...plan.toEncrypt, ...plan.unchanged]) {
    const prev = prevByPath.get(file.path);
    const isUnchanged = prev !== undefined && prev.sha256 === file.sha256;
    if (isUnchanged && prev) {
      files.push(prev);
    } else {
      if (prev) filesChanged += 1;
      else filesNew += 1;
      const encryptedBytes = encryptedSizes.get(file.sha256);
      if (encryptedBytes === undefined) {
        throw new BackupError('missing-blob', `Sem blob cifrado para o arquivo: ${file.path}`);
      }
      bytesNew += encryptedBytes;
      files.push({
        path: file.path,
        size: file.size,
        mtimeMs: file.mtimeMs,
        sha256: file.sha256,
        blob: blobNameFor(file.sha256),
        encryptedBytes,
      });
    }
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    format: MANIFEST_FORMAT,
    vaultId,
    version,
    kind: plan.kind,
    parentVersion: plan.parentVersion,
    createdAt: now.toISOString(),
    files,
    deleted: plan.deleted,
    stats: {
      filesNew,
      filesChanged,
      filesUnchanged: plan.unchanged.length,
      filesDeleted: plan.deleted.length,
      bytesNew,
    },
  };
}

/** Valida a estrutura de um manifesto decifrado (nunca confiar no cofre). */
export function validateManifest(value: unknown, expectedVaultId: string): Manifest {
  if (typeof value !== 'object' || value === null) {
    throw new BackupError('invalid-manifest', 'Manifesto inválido: não é um objeto.');
  }
  const m = value as Record<string, unknown>;
  if (m.format !== MANIFEST_FORMAT) {
    throw new BackupError('invalid-manifest', 'Manifesto inválido: formato desconhecido.');
  }
  if (m.vaultId !== expectedVaultId) {
    throw new BackupError('invalid-manifest', 'Manifesto de outro cofre — recusa por segurança.');
  }
  if (!Number.isInteger(m.version) || (m.version as number) < 1) {
    throw new BackupError('invalid-manifest', 'Manifesto inválido: versão fora da faixa.');
  }
  if (m.kind !== 'full' && m.kind !== 'incremental') {
    throw new BackupError('invalid-manifest', 'Manifesto inválido: tipo desconhecido.');
  }
  if (!Array.isArray(m.files)) {
    throw new BackupError('invalid-manifest', 'Manifesto inválido: lista de arquivos ausente.');
  }
  if (m.files.length > MAX_FILES_PER_BACKUP) {
    throw new BackupError('invalid-manifest', 'Manifesto inválido: arquivos demais.');
  }
  const seen = new Set<string>();
  for (const rawFile of m.files as unknown[]) {
    // Entrada null/string é manifesto inválido, nunca TypeError cru.
    if (typeof rawFile !== 'object' || rawFile === null) {
      throw new BackupError('invalid-manifest', 'Manifesto inválido: entrada de arquivo não é objeto.');
    }
    const file = rawFile as Record<string, unknown>;
    if (typeof file.path !== 'string' || !isSafeRelativePath(file.path)) {
      throw new BackupError('invalid-manifest', 'Manifesto inválido: caminho de arquivo inseguro.');
    }
    if (seen.has(file.path)) {
      throw new BackupError('invalid-manifest', 'Manifesto inválido: caminho duplicado.');
    }
    seen.add(file.path);
    if (typeof file.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256)) {
      throw new BackupError('invalid-manifest', 'Manifesto inválido: hash fora do formato.');
    }
    if (file.blob !== blobNameFor(file.sha256)) {
      throw new BackupError('invalid-manifest', 'Manifesto inválido: blob não corresponde ao hash.');
    }
    if (!Number.isInteger(file.size) || (file.size as number) < 0 || (file.size as number) > MAX_FILE_BYTES) {
      throw new BackupError('invalid-manifest', 'Manifesto inválido: tamanho fora da faixa.');
    }
    if (!Number.isInteger(file.encryptedBytes) || (file.encryptedBytes as number) < 0
      || (file.encryptedBytes as number) > MAX_FILE_BYTES + 1024) {
      throw new BackupError('invalid-manifest', 'Manifesto inválido: tamanho cifrado fora da faixa.');
    }
    if (typeof file.mtimeMs !== 'number' || !Number.isFinite(file.mtimeMs) || file.mtimeMs < 0) {
      throw new BackupError('invalid-manifest', 'Manifesto inválido: mtime fora da faixa.');
    }
  }
  if (!Array.isArray(m.deleted) || m.deleted.length > MAX_FILES_PER_BACKUP) {
    throw new BackupError('invalid-manifest', 'Manifesto inválido: lista de excluídos ausente.');
  }
  for (const path of m.deleted as unknown[]) {
    if (typeof path !== 'string' || !isSafeRelativePath(path)) {
      throw new BackupError('invalid-manifest', 'Manifesto inválido: caminho excluído inseguro.');
    }
  }
  return value as Manifest;
}

/**
 * Verifica a integridade de uma versão: para cada arquivo do manifesto,
 * o hash do conteúdo decifrado tem que ser EXATAMENTE o hash registrado.
 * Devolve a lista de arquivos com problema — vazia significa íntegro.
 * Nunca lança por arquivo ruim: a verificação é o relatório, não o crash.
 */
export function verifyVersion(
  manifest: Manifest,
  decryptedHashes: Map<string, string>,
): { path: string; problem: 'ausente' | 'hash-diferente' }[] {
  const problems: { path: string; problem: 'ausente' | 'hash-diferente' }[] = [];
  for (const file of manifest.files) {
    const actual = decryptedHashes.get(file.sha256);
    if (actual === undefined) problems.push({ path: file.path, problem: 'ausente' });
    else if (actual !== file.sha256) problems.push({ path: file.path, problem: 'hash-diferente' });
  }
  return problems;
}

/**
 * Plano de restauração: a lista de arquivos a escrever, já com o caminho
 * de destino resolvido de forma segura. Qualquer caminho que escape do
 * destino (mesmo que o manifesto esteja adulterado) aborta a restauração
 * inteira — fail-closed.
 */
export function buildRestorePlan(manifest: Manifest, targetDir: string): { path: string; blob: string; sha256: string }[] {
  if (typeof targetDir !== 'string' || targetDir.length === 0) {
    throw new BackupError('invalid-target', 'Pasta de destino inválida.');
  }
  return manifest.files.map((file) => {
    if (!isSafeRelativePath(file.path)) {
      throw new BackupError('unsafe-path', `Restauração recusada: caminho inseguro no manifesto: ${file.path}`);
    }
    return { path: file.path, blob: file.blob, sha256: file.sha256 };
  });
}

/**
 * Retenção: dadas as versões existentes (ordenadas), devolve as que devem
 * ser APAGADAS para manter no máximo `keep` versões. Nunca apaga a versão
 * mais recente. `keep` menor que 1 é tratado como 1.
 */
export function pruneVersions(versions: number[], keep: number): number[] {
  const safeKeep = Math.max(1, Math.floor(keep));
  const sorted = [...versions].sort((a, b) => a - b);
  if (sorted.length <= safeKeep) return [];
  return sorted.slice(0, sorted.length - safeKeep);
}

/** Próxima versão: 1 se não há nenhuma, senão a maior + 1. */
export function nextVersion(versions: number[]): number {
  return versions.length === 0 ? 1 : Math.max(...versions) + 1;
}
