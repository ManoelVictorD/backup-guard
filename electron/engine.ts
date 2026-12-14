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
  fsyncSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { dirname, join, resolve, sep } from 'node:path';
import { buildManifest, isSafeRelativePath, planBackup, validateManifest, verifyVersion } from '../src/lib/backup';
import { KDF_ITERATIONS, KDF_ITERATIONS_MAX } from '../src/lib/crypto';
import {
  BackupError,
  MAX_FILE_BYTES,
  MAX_FILES_PER_BACKUP,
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

function deriveKeyNode(password: string, header: VaultHeader): Buffer {
  const salt = Buffer.from(header.kdf.saltB64, 'base64');
  if (salt.length < 16) {
    throw new BackupError('corrupt-header', 'Cabeçalho do cofre inválido: sal curto demais.');
  }
  // Iterações do cabeçalho são honradas (validadas na abertura: nunca
  // abaixo do piso de 600 mil — sem downgrade silencioso; acima do
  // teto é erro tratado, não DoS de CPU na abertura).
  const iterations = Math.floor(header.kdf.iterations) || KDF_ITERATIONS;
  if (iterations < KDF_ITERATIONS || iterations > KDF_ITERATIONS_MAX) {
    throw new BackupError('corrupt-header', 'Cabeçalho do cofre inválido: iterações do KDF fora da faixa.');
  }
  return pbkdf2Sync(password, salt, iterations, 32, 'sha512');
}

const VERIFIER_PLAINTEXT_PREFIX = 'backup-guard-verifier/1:';

/** Cria o verificador de senha do cabeçalho (constante + vaultId
 * cifrados com a chave derivada). Ver VaultHeader.verifier. */
export function createPasswordVerifier(header: VaultHeader, password: string): string {
  const key = deriveKeyNode(password, header);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(`${VERIFIER_PLAINTEXT_PREFIX}${header.vaultId}`, 'utf-8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString('base64');
}

/** Prova a senha contra o verificador. Sem verificador devolve false
 * (quem chama decide a migração); senha errada/adulteração = false,
 * nunca exceção crua nem sucesso parcial. */
export function verifyPassword(header: VaultHeader, password: string): boolean {
  if (!header.verifier || header.verifier.algo !== 'AES-256-GCM') return false;
  let packed: Buffer;
  try {
    packed = Buffer.from(header.verifier.dataB64, 'base64');
  } catch {
    return false;
  }
  if (packed.length < IV_BYTES + 16 || packed.length > 512) return false;
  try {
    const key = deriveKeyNode(password, header);
    const decipher = createDecipheriv('aes-256-gcm', key, packed.subarray(0, IV_BYTES), { authTagLength: 16 });
    decipher.setAuthTag(packed.subarray(packed.length - 16));
    const plaintext = Buffer.concat([
      decipher.update(packed.subarray(IV_BYTES, packed.length - 16)),
      decipher.final(),
    ]);
    return plaintext.toString('utf-8') === `${VERIFIER_PLAINTEXT_PREFIX}${header.vaultId}`;
  } catch {
    return false;
  }
}

/** Trava por cofre: backup manual e agendado nunca disputam versão/tmp. */
const vaultLocks = new Map<string, Promise<unknown>>();
async function withVaultLock<T>(vaultDir: string, fn: () => Promise<T>): Promise<T> {
  const key = resolve(vaultDir);
  const previous = vaultLocks.get(key) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  vaultLocks.set(key, run.catch(() => undefined));
  try {
    return await run;
  } finally {
    if (vaultLocks.get(key) === run.catch(() => undefined)) vaultLocks.delete(key);
  }
}

function assertValidVersion(version: number): void {
  if (!Number.isInteger(version) || version < 1 || version > 1_000_000) {
    throw new BackupError('invalid-version', 'Versão inválida.');
  }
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
  // 'wx': destino tmp pré-plantado (symlink) nunca é truncado/seguido.
  const output = createWriteStream(destPath, { flags: 'wx' });
  let bytes = IV_BYTES;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bytes += chunk.length;
      cb(null, chunk);
    },
  });
  try {
    await new Promise<void>((res, rej) => {
      output.once('error', rej);
      output.write(iv, (err) => (err ? rej(err) : res()));
    });
    // pipeline respeita backpressure (arquivo de 1 GiB não enche a memória).
    await pipeline(createReadStream(sourcePath), cipher, counter, output, { end: false });
    const tag = cipher.getAuthTag();
    bytes += tag.length;
    await new Promise<void>((res, rej) => {
      output.once('error', rej);
      output.write(tag, (err) => (err ? rej(err) : res()));
    });
    await new Promise<void>((res, rej) => {
      output.once('error', rej);
      output.end(() => res());
    });
    // fsync antes do rename: crash não deixa manifesto apontando para
    // blob que não chegou ao disco.
    const fd = openSync(destPath, 'r');
    try { fsyncSync(fd); } finally { closeSync(fd); }
    return bytes;
  } catch (err) {
    output.destroy();
    rmSync(destPath, { force: true });
    throw err;
  }
}

/** Decifra um blob para o destino, verificando a tag GCM. Falha se adulterado. */
async function decryptFile(key: Buffer, sourcePath: string, destPath: string): Promise<void> {
  // Abre uma vez; tamanho, IV, tag e stream vêm do mesmo fd — sem
  // janela TOCTOU entre stat e leitura (CodeQL js/file-system-race).
  const fd = openSync(sourcePath, 'r');
  const stat = fstatSync(fd);
  // Arquivo vazio: blob tem exatamente IV+tag (28 bytes) e é VÁLIDO —
  // o `<=` antigo recusava a restauração inteira por um arquivo vazio.
  if (stat.size < IV_BYTES + 16) {
    closeSync(fd);
    throw new BackupError('invalid-blob', 'Blob cifrado inválido: curto demais.');
  }
  const iv = Buffer.alloc(IV_BYTES);
  readSync(fd, iv, 0, IV_BYTES, 0);
  const tag = Buffer.alloc(16);
  readSync(fd, tag, 0, 16, stat.size - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  // Decifra para tmp irmão e só renomeia após a tag fechar: destino nunca
  // recebe plaintext parcial de blob adulterado.
  const tmp = `${destPath}.dec-${randomBytes(6).toString('hex')}`;
  try {
    if (stat.size === IV_BYTES + 16) {
      const plain = Buffer.concat([decipher.update(Buffer.alloc(0)), decipher.final()]);
      writeFileSync(tmp, plain, { flag: 'wx' });
      closeSync(fd);
    } else {
      await pipeline(
        createReadStream('', { fd, start: IV_BYTES, end: stat.size - 17, autoClose: true }),
        decipher,
        createWriteStream(tmp, { flags: 'wx' }),
      );
    }
    renameSync(tmp, destPath);
  } catch (err) {
    try { closeSync(fd); } catch { /* fd já fechado pelo stream */ }
    rmSync(tmp, { force: true });
    throw err;
  }
}

/** Varre a origem (recursiva, sem seguir symlink que escape da raiz). */
export async function walkSource(root: string): Promise<SourceFile[]> {
  // Raiz real (sem symlink): a comparação é sempre realpath x realpath.
  const absoluteRoot = realpathSync(resolve(root));
  const out: SourceFile[] = [];
  const visitedDirs = new Set<string>();
  const stack: { abs: string; rel: string }[] = [{ abs: absoluteRoot, rel: '' }];
  while (stack.length > 0) {
    const { abs: dir, rel: dirRel } = stack.pop() as { abs: string; rel: string };
    // Inode visitado não repete: symlink para ancestral não vira loop.
    try {
      const st = statSync(dir);
      const inodeKey = `${st.dev}:${st.ino}`;
      if (visitedDirs.has(inodeKey)) continue;
      visitedDirs.add(inodeKey);
    } catch {
      throw new BackupError('unreadable-dir', 'Não foi possível ler uma pasta da origem.');
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      throw new BackupError('unreadable-dir', 'Não foi possível ler uma pasta da origem.');
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      const rel = dirRel ? `${dirRel}/${entry.name}` : entry.name;
      if (entry.name === '.backup-guard') continue;
      if (out.length > MAX_FILES_PER_BACKUP) {
        throw new BackupError('too-many-files', 'Arquivos demais na origem para um backup.');
      }
      if (entry.isSymbolicLink()) {
        // Alvo REAL (cadeia inteira resolvida): a -> b -> /fora escapa da
        // resolução lexical antiga e entrava no backup (auditoria 12/12).
        let real: string;
        try {
          real = realpathSync(full);
        } catch {
          continue;
        }
        if (!isInside(absoluteRoot, real)) continue;
        const stat = statSync(real);
        if (stat.isDirectory()) stack.push({ abs: full, rel });
        else if (stat.isFile()) out.push(await toSourceFile(full, rel));
        continue;
      }
      if (entry.isDirectory()) {
        stack.push({ abs: full, rel });
      } else if (entry.isFile()) {
        out.push(await toSourceFile(full, rel));
      }
    }
  }
  if (out.length > MAX_FILES_PER_BACKUP) {
    throw new BackupError('too-many-files', 'Arquivos demais na origem para um backup.');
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
  assertValidVersion(version);
  const key = deriveKeyNode(password, header);
  const path = manifestPath(vaultDir, version);
  // Teto de tamanho antes de ler: manifesto gigante/adulterado não é
  // carregado inteiro na memória sem limite.
  let packed: Buffer;
  try {
    // Mesmo fd para tamanho e leitura: sem TOCTOU (js/file-system-race).
    const fd = openSync(path, 'r');
    try {
      if (fstatSync(fd).size > 64 * 1024 * 1024) {
        throw new BackupError('invalid-manifest', 'Manifesto ausente ou grande demais.');
      }
      packed = readFileSync(fd);
    } finally { closeSync(fd); }
  } catch (err) {
    if (err instanceof BackupError) throw err;
    throw new BackupError('invalid-manifest', 'Manifesto ausente ou grande demais.');
  }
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
  const key = deriveKeyNode(password, header);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(manifest), 'utf-8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const packed = Buffer.concat([iv, ciphertext, tag]);
  mkdirSync(vaultPaths(vaultDir).manifestsDir, { recursive: true });
  const tmp = `${manifestPath(vaultDir, manifest.version)}.tmp-${randomBytes(6).toString('hex')}`;
  const fd = openSync(tmp, 'wx');
  try {
    writeSync(fd, packed);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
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
  return withVaultLock(vaultDir, () => runBackupInner(sourceDir, vaultDir, header, password, onProgress));
}

async function runBackupInner(
  sourceDir: string,
  vaultDir: string,
  header: VaultHeader,
  password: string,
  onProgress: ProgressCallback = () => undefined,
): Promise<{ manifest: Manifest; run: RunRecord }> {
  const startedAt = new Date();
  const key = deriveKeyNode(password, header);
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
      const sourcePath = join(sourceDir, ...file.path.split('/'));
      // TOCTOU: se o arquivo mudou (ou virou symlink) entre a varredura e
      // a cifra, o hash não bate e o backup aborta em vez de nascer
      // inconsistente com o manifesto.
      if ((await hashFile(sourcePath)) !== sha256) {
        throw new BackupError('source-changed', `Arquivo mudou durante o backup: ${file.path}. Rode de novo.`);
      }
      const tmp = `${blobPath}.tmp-${randomBytes(6).toString('hex')}`;
      const bytes = await encryptFile(key, sourcePath, tmp);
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
  assertValidVersion(version);
  return withVaultLock(vaultDir, () => restoreVersionInner(vaultDir, header, password, version, targetDir, overwrite));
}

async function restoreVersionInner(
  vaultDir: string,
  header: VaultHeader,
  password: string,
  version: number,
  targetDir: string,
  overwrite: boolean,
): Promise<{ filesRestored: number; bytesRestored: number }> {
  const manifest = readManifest(vaultDir, header, password, version);
  const key = deriveKeyNode(password, header);
  mkdirSync(resolve(targetDir), { recursive: true });
  const absoluteTarget = realpathSync(resolve(targetDir));

  // Fase 1 — verificar tudo num diretório temporário dentro do destino.
  // Nome ALEATÓRIO e exclusivo (auditoria 14/12): o staging fixo antigo
  // colidia com arquivo do próprio manifesto sob ".backup-guard-restore/"
  // (restaurado e depois apagado no finally) e era alvo plantável como
  // symlink. O nome sorteado também não pode colidir com o primeiro
  // componente de nenhum caminho do manifesto.
  const manifestRoots = new Set(manifest.files.map((file) => file.path.split('/')[0]));
  let staging = '';
  for (let attempt = 0; attempt < 16 && !staging; attempt += 1) {
    const name = `.backup-guard-restore-${randomBytes(8).toString('hex')}`;
    if (manifestRoots.has(name)) continue;
    const candidate = join(absoluteTarget, name);
    try {
      mkdirSync(candidate); // exclusivo: já existe (ou symlink) = tenta outro
      staging = candidate;
    } catch { /* colisão: sorteia outro nome */ }
  }
  if (!staging) {
    throw new BackupError('restore-failed', 'Não foi possível preparar a restauração no destino.');
  }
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
      // Pai symlink dentro do destino escreveria FORA dele (auditoria
      // 12/12): qualquer componente existente do caminho que seja symlink
      // aborta a restauração; depois do mkdir, o pai real tem que estar
      // dentro do destino real.
      const relParts = file.path.split('/').slice(0, -1);
      let cursor = absoluteTarget;
      for (const part of relParts) {
        cursor = join(cursor, part);
        try {
          if (lstatSync(cursor).isSymbolicLink()) {
            throw new BackupError('unsafe-path', 'Restauração recusada: pasta de destino contém link simbólico.');
          }
        } catch (err) {
          if (err instanceof BackupError) throw err;
          break; // ainda não existe: o mkdir abaixo cria
        }
      }
      mkdirSync(dirname(dest), { recursive: true });
      if (!isInside(absoluteTarget, realpathSync(dirname(dest)))) {
        throw new BackupError('unsafe-path', 'Restauração recusada: caminho fora do destino.');
      }
      // Destino existente como symlink: remove o LINK, nunca escreve no alvo.
      try {
        if (lstatSync(dest).isSymbolicLink()) rmSync(dest, { force: true });
      } catch { /* não existe: ok */ }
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
  assertValidVersion(version);
  const manifest = readManifest(vaultDir, header, password, version);
  const key = deriveKeyNode(password, header);
  const problems: { path: string; problem: string }[] = [];
  // Diretório temporário ALEATÓRIO e exclusivo (auditoria 14/12): o
  // ".verify-tmp" fixo podia ser pré-plantado como symlink e o rmSync
  // recursivo apagaria através dele, fora do cofre. Nome sorteado +
  // mkdir exclusivo: symlink plantado nunca é seguido nem apagado.
  let tmpDir = '';
  for (let attempt = 0; attempt < 16 && !tmpDir; attempt += 1) {
    const candidate = join(vaultDir, `.verify-tmp-${randomBytes(8).toString('hex')}`);
    try {
      mkdirSync(candidate);
      tmpDir = candidate;
    } catch { /* colisão: sorteia outro nome */ }
  }
  if (!tmpDir) {
    throw new BackupError('verify-failed', 'Não foi possível preparar a verificação no cofre.');
  }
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
