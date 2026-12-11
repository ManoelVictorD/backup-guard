// Backup Guard — motor de backup em disco (processo main do Electron).
//
// Criptografia com node:crypto (mesmos parâmetros do motor WebCrypto da
// demo: PBKDF2-SHA-512 com 600.000 iterações → AES-256-GCM, IV de 12 bytes
// aleatório, tag de 16 bytes). O formato do cofre é idêntico nos dois
// lados: um cofre criado no desktop pode ser verificado pela demo web e
// vice-versa (o conteúdo cifrado é o mesmo).
//
// Garantias de segurança (baseline):
// - A senha nunca é gravada em disco em claro nem vai para log (A11).
// - Symlink que escape da origem é rejeitado; `..` não atravessa a raiz;
//   a restauração só escreve dentro da pasta de destino (D2/A9).
// - A decifragem falha se QUALQUER byte do blob ou do manifesto tiver
//   sido adulterado (tag GCM) — e a restauração aborta antes de escrever
//   qualquer arquivo (fail-closed).
// - Arquivo com mais de 1 GiB é recusado com erro claro, nunca lido em
//   memória de uma vez: hash e cifra são feitos por stream.

import { createCipheriv, createDecipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto';
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { buildManifest, isSafeRelativePath, planBackup, validateManifest, verifyVersion } from '../src/lib/backup';
import { KDF_ITERATIONS } from '../src/lib/crypto';
import {
  BackupError,
  MAX_FILE_BYTES,
  type Manifest,
  type RunRecord,
  type SourceFile,
  type VaultHeader,
} from '../src/lib/types';

export const IV_BYTES = 12;

export interface BackupProgress {
  phase: 'varrendo' | 'cifrando' | 'gravando-manifesto' | 'concluído';
  filesDone: number;
  filesTotal: number;
}

export type ProgressCallback = (progress: BackupProgress) => void;

function deriveKeyNode(password: string, salt: Buffer): Buffer {
  return pbkdf2Sync(password, salt, KDF_ITERATIONS, 32, 'sha512');
}

/** SHA-256 de um arquivo, por stream (nunca carrega o arquivo inteiro). */
export async function hashFile(filePath: string): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk: Buffer | string) => hash.update(chunk));
    stream.on('error', rejectPromise);
    stream.on('end', () => resolvePromise(hash.digest('hex')));
  });
}

/** Cifra um arquivo por stream para o destino. Devolve o tamanho cifrado. */
async function encryptFile(key: Buffer, sourcePath: string, destPath: string): Promise<number> {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  return new Promise((resolvePromise, rejectPromise) => {
    const input = createReadStream(sourcePath);
    const output = createWriteStream(destPath);
    output.write(iv);
    let bytes = IV_BYTES;
    cipher.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      output.write(chunk);
    });
    cipher.on('end', () => {
      const tag = cipher.getAuthTag();
      bytes += tag.length;
      output.write(tag);
      output.end(() => resolvePromise(bytes));
    });
    cipher.on('error', rejectPromise);
    input.on('error', rejectPromise);
    output.on('error', rejectPromise);
    input.pipe(cipher);
  });
}

/** Decifra um blob para o destino, verificando a tag GCM. Falha se adulterado. */
async function decryptFile(key: Buffer, sourcePath: string, destPath: string): Promise<void> {
  const fd = openSync(sourcePath, 'r');
  try {
    const stat = statSync(sourcePath);
    if (stat.size <= IV_BYTES + 16) {
      throw new BackupError('invalid-blob', 'Blob cifrado inválido: curto demais.');
    }
    const iv = Buffer.alloc(IV_BYTES);
    readSync(fd, iv, 0, IV_BYTES, 0);
    const tag = Buffer.alloc(16);
    readSync(fd, tag, 0, 16, stat.size - 16);
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    await new Promise<void>((resolvePromise, rejectPromise) => {
      const input = createReadStream(sourcePath, { start: IV_BYTES, end: stat.size - 17 });
      const output = createWriteStream(destPath);
      input.on('error', rejectPromise);
      output.on('error', rejectPromise);
      output.on('finish', resolvePromise);
      decipher.on('error', rejectPromise);
      input.pipe(decipher).pipe(output);
    });
  } finally {
    closeSync(fd);
  }
}

/** Varre a origem (recursiva, sem seguir symlink que escape da raiz). */
export async function walkSource(root: string): Promise<SourceFile[]> {
  const absoluteRoot = resolve(root);
  const out: SourceFile[] = [];
  const stack: string[] = [absoluteRoot];
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      throw new BackupError('unreadable-dir', 'Não foi possível ler uma pasta da origem.');
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      const rel = relative(absoluteRoot, full).split(sep).join('/');
      if (entry.name === '.backup-guard') continue;
      if (entry.isSymbolicLink()) {
        // Symlink: só vale se apontar para dentro da raiz; fora dela, ignora.
        let real: string;
        try {
          real = resolve(dirname(full), readlinkSync(full));
        } catch {
          continue;
        }
        if (!isInside(absoluteRoot, real)) continue;
        const stat = statSync(real);
        if (stat.isDirectory()) stack.push(full);
        else if (stat.isFile()) out.push(await toSourceFile(full, rel));
        continue;
      }
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        out.push(await toSourceFile(full, rel));
      }
    }
  }
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return out;
}

function isInside(root: string, candidate: string): boolean {
  const prefix = root.endsWith(sep) ? root : root + sep;
  return candidate === root || candidate.startsWith(prefix);
}

async function toSourceFile(full: string, rel: string): Promise<SourceFile> {
  if (!isSafeRelativePath(rel)) {
    throw new BackupError('unsafe-path', `Caminho inválido na origem: ${rel}`);
  }
  const stat = statSync(full);
  if (stat.size > MAX_FILE_BYTES) {
    throw new BackupError('file-too-large', `Arquivo maior que 1 GiB — fora do limite do Backup Guard: ${rel}`);
  }
  return { path: rel, size: stat.size, mtimeMs: stat.mtimeMs, sha256: await hashFile(full) };
}

export interface VaultPaths {
  header: string;
  manifestsDir: string;
  objectsDir: string;
  latest: string;
  schedule: string;
}

export function vaultPaths(vaultDir: string): VaultPaths {
  return {
    header: join(vaultDir, 'vault.json'),
    manifestsDir: join(vaultDir, 'manifests'),
    objectsDir: join(vaultDir, 'objects'),
    latest: join(vaultDir, 'latest.json'),
    schedule: join(vaultDir, 'schedule.json'),
  };
}

export function readHeader(vaultDir: string): VaultHeader {
  const paths = vaultPaths(vaultDir);
  if (!existsSync(paths.header)) {
    throw new BackupError('not-a-vault', 'Esta pasta não é um cofre do Backup Guard.');
  }
  try {
    return JSON.parse(readFileSync(paths.header, 'utf-8')) as VaultHeader;
  } catch {
    throw new BackupError('corrupt-header', 'Cabeçalho do cofre ilegível — o cofre pode estar corrompido.');
  }
}

export function listVersions(vaultDir: string): number[] {
  const paths = vaultPaths(vaultDir);
  if (!existsSync(paths.manifestsDir)) return [];
  return readdirSync(paths.manifestsDir)
    .filter((name) => /^v\d+\.bgenc$/.test(name))
    .map((name) => Number(name.slice(1, -6)))
    .sort((a, b) => a - b);
}

function manifestPath(vaultDir: string, version: number): string {
  return join(vaultPaths(vaultDir).manifestsDir, `v${String(version).padStart(4, '0')}.bgenc`);
}

/** Decifra e valida o manifesto de uma versão. */
export function readManifest(vaultDir: string, header: VaultHeader, password: string, version: number): Manifest {
  const key = deriveKeyNode(password, Buffer.from(header.kdf.saltB64, 'base64'));
  const packed = readFileSync(manifestPath(vaultDir, version));
  if (packed.length <= IV_BYTES + 16) {
    throw new BackupError('invalid-manifest', 'Manifesto cifrado inválido.');
  }
  const iv = packed.subarray(0, IV_BYTES);
  const tag = packed.subarray(packed.length - 16);
  const ciphertext = packed.subarray(IV_BYTES, packed.length - 16);
  let plaintext: Buffer;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new BackupError('wrong-password-or-corrupt', 'Senha errada ou manifesto adulterado — não foi possível abrir esta versão.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext.toString('utf-8'));
  } catch {
    throw new BackupError('invalid-manifest', 'Manifesto decifrado não é JSON válido.');
  }
  return validateManifest(parsed, header.vaultId);
}

function writeManifest(vaultDir: string, header: VaultHeader, password: string, manifest: Manifest): void {
  const key = deriveKeyNode(password, Buffer.from(header.kdf.saltB64, 'base64'));
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(manifest), 'utf-8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const packed = Buffer.concat([iv, ciphertext, tag]);
  mkdirSync(vaultPaths(vaultDir).manifestsDir, { recursive: true });
  const tmp = `${manifestPath(vaultDir, manifest.version)}.tmp`;
  writeFileSync(tmp, packed);
  renameSync(tmp, manifestPath(vaultDir, manifest.version));
  writeFileSync(vaultPaths(vaultDir).latest, JSON.stringify({ version: manifest.version }));
}

/**
 * Executa um backup (completo no primeiro, incremental depois).
 * Devolve o manifesto da nova versão e o registro da execução.
 */
export async function runBackup(
  sourceDir: string,
  vaultDir: string,
  header: VaultHeader,
  password: string,
  onProgress: ProgressCallback = () => undefined,
): Promise<{ manifest: Manifest; run: RunRecord }> {
  const startedAt = new Date();
  const key = deriveKeyNode(password, Buffer.from(header.kdf.saltB64, 'base64'));
  const versions = listVersions(vaultDir);
  const previous = versions.length > 0
    ? readManifest(vaultDir, header, password, versions[versions.length - 1])
    : null;

  onProgress({ phase: 'varrendo', filesDone: 0, filesTotal: 0 });
  const current = await walkSource(sourceDir);
  const plan = planBackup(previous, current);
  onProgress({ phase: 'cifrando', filesDone: 0, filesTotal: plan.toEncrypt.length });

  mkdirSync(vaultPaths(vaultDir).objectsDir, { recursive: true });
  const encryptedSizes = new Map<string, number>();
  const byHash = new Map<string, SourceFile>();
  for (const file of plan.toEncrypt) byHash.set(file.sha256, file);
  let done = 0;
  for (const [sha256, file] of byHash) {
    const blobPath = join(vaultPaths(vaultDir).objectsDir, `${sha256}.bgenc`);
    if (!existsSync(blobPath)) {
      const tmp = `${blobPath}.tmp`;
      const bytes = await encryptFile(key, join(sourceDir, ...file.path.split('/')), tmp);
      renameSync(tmp, blobPath);
      encryptedSizes.set(sha256, bytes);
    } else {
      encryptedSizes.set(sha256, statSync(blobPath).size);
    }
    done += 1;
    onProgress({ phase: 'cifrando', filesDone: done, filesTotal: plan.toEncrypt.length });
  }

  onProgress({ phase: 'gravando-manifesto', filesDone: done, filesTotal: plan.toEncrypt.length });
  const version = versions.length === 0 ? 1 : Math.max(...versions) + 1;
  const manifest = buildManifest(header.vaultId, version, plan, previous, encryptedSizes);
  writeManifest(vaultDir, header, password, manifest);
  const finishedAt = new Date();
  const run: RunRecord = {
    id: `${manifest.version}-${startedAt.getTime()}`,
    version: manifest.version,
    kind: manifest.kind,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    filesNew: manifest.stats.filesNew,
    filesChanged: manifest.stats.filesChanged,
    filesUnchanged: manifest.stats.filesUnchanged,
    filesDeleted: manifest.stats.filesDeleted,
    bytesNew: manifest.stats.bytesNew,
    ok: true,
  };
  onProgress({ phase: 'concluído', filesDone: done, filesTotal: plan.toEncrypt.length });
  return { manifest, run };
}

/**
 * Restaura uma versão para a pasta de destino.
 * Fail-closed: primeiro decifra E verifica o hash de TODOS os arquivos;
 * só depois escreve o primeiro byte. Se qualquer arquivo falhar, nada é
 * escrito e a restauração é recusada com a lista de problemas.
 */
export async function restoreVersion(
  vaultDir: string,
  header: VaultHeader,
  password: string,
  version: number,
  targetDir: string,
  overwrite: boolean,
): Promise<{ filesRestored: number; bytesRestored: number }> {
  const manifest = readManifest(vaultDir, header, password, version);
  const key = deriveKeyNode(password, Buffer.from(header.kdf.saltB64, 'base64'));
  const absoluteTarget = resolve(targetDir);
  mkdirSync(absoluteTarget, { recursive: true });

  // Fase 1 — verificar tudo num diretório temporário dentro do destino.
  const staging = join(absoluteTarget, '.backup-guard-restore');
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  const problems: string[] = [];
  try {
    for (const file of manifest.files) {
      const blobPath = join(vaultPaths(vaultDir).objectsDir, file.blob);
      if (!existsSync(blobPath)) {
        problems.push(`${file.path} (blob ausente)`);
        continue;
      }
      const staged = join(staging, ...file.path.split('/'));
      mkdirSync(dirname(staged), { recursive: true });
      try {
        await decryptFile(key, blobPath, staged);
      } catch {
        problems.push(`${file.path} (falha na decifragem — adulterado ou senha errada)`);
        continue;
      }
      const actual = await hashFile(staged);
      if (actual !== file.sha256) problems.push(`${file.path} (hash diferente do manifesto)`);
    }
    if (problems.length > 0) {
      throw new BackupError(
        'integrity-failed',
        `Restauração recusada: ${problems.length} arquivo(s) com problema de integridade. Nada foi restaurado.`,
      );
    }
    // Fase 2 — mover os arquivos verificados para o destino final.
    let filesRestored = 0;
    let bytesRestored = 0;
    for (const file of manifest.files) {
      const staged = join(staging, ...file.path.split('/'));
      const dest = join(absoluteTarget, ...file.path.split('/'));
      if (!isInside(absoluteTarget, dest)) {
        throw new BackupError('unsafe-path', 'Restauração recusada: caminho fora do destino.');
      }
      if (existsSync(dest) && !overwrite) continue;
      mkdirSync(dirname(dest), { recursive: true });
      renameSync(staged, dest);
      filesRestored += 1;
      bytesRestored += file.size;
    }
    return { filesRestored, bytesRestored };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

/**
 * Verifica a integridade de uma versão inteira (manifestos + blobs).
 * Devolve os problemas encontrados — lista vazia significa íntegro.
 */
export async function verifyVersionOnDisk(
  vaultDir: string,
  header: VaultHeader,
  password: string,
  version: number,
): Promise<{ path: string; problem: string }[]> {
  const manifest = readManifest(vaultDir, header, password, version);
  const key = deriveKeyNode(password, Buffer.from(header.kdf.saltB64, 'base64'));
  const problems: { path: string; problem: string }[] = [];
  const tmpDir = join(vaultDir, '.verify-tmp');
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  try {
    const hashes = new Map<string, string>();
    for (const file of manifest.files) {
      const blobPath = join(vaultPaths(vaultDir).objectsDir, file.blob);
      if (!existsSync(blobPath)) {
        problems.push({ path: file.path, problem: 'blob ausente no cofre' });
        continue;
      }
      const tmp = join(tmpDir, file.blob);
      try {
        await decryptFile(key, blobPath, tmp);
        hashes.set(file.sha256, await hashFile(tmp));
      } catch {
        problems.push({ path: file.path, problem: 'falha na decifragem — blob adulterado' });
      }
    }
    for (const problem of verifyVersion(manifest, hashes)) {
      if (problem.problem === 'ausente') continue; // já registrado acima
      problems.push({ path: problem.path, problem: 'hash do conteúdo diferente do manifesto' });
    }
    return problems;
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Apaga os manifestos das versões antigas conforme a retenção; devolve
 * quantas versões foram apagadas. Os blobs ficam: um blob pode ser
 * referenciado por várias versões, então a limpeza de blobs órfãos é
 * feita por {@link pruneOrphanBlobs} (com o cofre aberto, lendo os
 * manifestos que restaram).
 */
export function pruneOldVersions(vaultDir: string, keep: number): number {
  const versions = listVersions(vaultDir);
  const safeKeep = Math.max(1, Math.floor(keep));
  if (versions.length <= safeKeep) return 0;
  const toDelete = versions.slice(0, versions.length - safeKeep);
  for (const version of toDelete) {
    rmSync(manifestPath(vaultDir, version), { force: true });
  }
  return toDelete.length;
}

/** Apaga blobs que nenhuma versão existente referencia (requer senha). */
export function pruneOrphanBlobs(
  vaultDir: string,
  header: VaultHeader,
  password: string,
): number {
  const versions = listVersions(vaultDir);
  const referenced = new Set<string>();
  for (const version of versions) {
    const manifest = readManifest(vaultDir, header, password, version);
    for (const file of manifest.files) referenced.add(file.blob);
  }
  let deleted = 0;
  const objectsDir = vaultPaths(vaultDir).objectsDir;
  if (!existsSync(objectsDir)) return 0;
  for (const name of readdirSync(objectsDir)) {
    if (name.endsWith('.bgenc') && !referenced.has(name)) {
      rmSync(join(objectsDir, name), { force: true });
      deleted += 1;
    }
  }
  return deleted;
}

export function manifestFileName(version: number): string {
  return `v${String(version).padStart(4, '0')}.bgenc`;
}
