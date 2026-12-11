// Backup Guard — demonstração web (GitHub Pages).
//
// O MESMO motor de criptografia do desktop (WebCrypto: PBKDF2-SHA-512 +
// AES-256-GCM), operando sobre um sistema de arquivos VIRTUAL em memória.
// Nada sai do navegador: nenhum arquivo, senha ou conteúdo é enviado para
// lugar nenhum. A demo prova o fluxo completo — criar cofre, backup
// completo, editar arquivo, backup incremental, adulterar um blob,
// verificar a integridade (o app DETECTA) e restaurar uma versão
// anterior com verificação de hash.
//
// A demo existe para que qualquer pessoa teste o produto sem instalar
// nada; o app de desktop faz exatamente as mesmas operações, em disco.

import { buildManifest, planBackup, validateManifest, verifyVersion } from './backup';
import {
  decryptBytes,
  deriveKey,
  encryptBytes,
  fromBase64,
  newSalt,
  sha256Hex,
  toBase64,
  utf8Decode,
  utf8Encode,
} from './crypto';
import { blobNameFor, isSafeRelativePath } from './backup';
import {
  BackupError,
  MANIFEST_FORMAT,
  type Manifest,
  type RunRecord,
  type SourceFile,
} from './types';

export interface DemoFile {
  path: string;
  content: Uint8Array;
  mtimeMs: number;
}

function randomVaultId(): string {
  if (typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function demoSeedFiles(): DemoFile[] {
  const now = Date.now();
  const files: Array<[string, string]> = [
    ['documentos/contrato-prestacao.txt', 'CONTRATO DE PRESTAÇÃO DE SERVIÇOS\n\nContratante: Ana Souza\nValor mensal: R$ 2.400,00\nInício: 01/12/2026\n\nCláusula 1 — o prestador entrega o relatório até o dia 5.\n'],
    ['documentos/notas-da-reuniao.txt', 'Reunião 09/12 — pendências:\n- Enviar proposta até sexta\n- Revisar orçamento de janeiro\n- Ligar para o contador\n'],
    ['planilhas/orcamento-2026.csv', 'mes,receita,despesa\n2026-10,18400,12900\n2026-11,19850,14120\n2026-12,22300,15200\n'],
    ['fotos/legenda-viagem.txt', 'Viagem a Ouro Preto, novembro de 2026.\nFotos originais guardadas nesta pasta.\n'],
  ];
  return files.map(([path, text], i) => ({
    path,
    content: utf8Encode(text),
    mtimeMs: now - i * 3_600_000,
  }));
}

export class DemoVault {
  readonly name: string;
  readonly vaultId: string;
  readonly saltB64: string;
  private key: CryptoKey | null = null;
  private files = new Map<string, DemoFile>();
  private blobs = new Map<string, Uint8Array>();
  private manifests: Manifest[] = [];
  private runs: RunRecord[] = [];

  constructor(name: string) {
    this.name = name;
    this.vaultId = randomVaultId();
    this.saltB64 = toBase64(newSalt());
  }

  async unlock(password: string): Promise<void> {
    this.key = await deriveKey(password, fromBase64(this.saltB64));
  }

  get locked(): boolean {
    return this.key === null;
  }

  get versions(): Manifest[] {
    return [...this.manifests];
  }

  get history(): RunRecord[] {
    return [...this.runs];
  }

  listFiles(): DemoFile[] {
    return [...this.files.values()].sort((a, b) => (a.path < b.path ? -1 : 1));
  }

  setFile(path: string, text: string): void {
    if (!isSafeRelativePath(path)) {
      throw new BackupError('unsafe-path', `Caminho inválido: ${path}`);
    }
    this.files.set(path, { path, content: utf8Encode(text), mtimeMs: Date.now() });
  }

  removeFile(path: string): void {
    this.files.delete(path);
  }

  seed(): void {
    for (const file of demoSeedFiles()) this.files.set(file.path, file);
  }

  /** Executa um backup da pasta virtual. */
  async runBackup(): Promise<RunRecord> {
    if (!this.key) throw new BackupError('vault-locked', 'Abra o cofre com a senha antes de rodar o backup.');
    const startedAt = new Date();
    const current: SourceFile[] = [];
    for (const file of this.files.values()) {
      current.push({ path: file.path, size: file.content.length, mtimeMs: file.mtimeMs, sha256: await sha256Hex(file.content) });
    }
    current.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const previous = this.manifests.length > 0 ? this.manifests[this.manifests.length - 1] : null;
    const plan = planBackup(previous, current);
    const encryptedSizes = new Map<string, number>();
    const byHash = new Map<string, DemoFile>();
    for (const file of plan.toEncrypt) {
      const demo = this.files.get(file.path);
      if (demo) byHash.set(file.sha256, demo);
    }
    for (const [sha256, demo] of byHash) {
      if (!this.blobs.has(sha256)) {
        const packed = await encryptBytes(this.key, demo.content);
        this.blobs.set(sha256, packed);
        encryptedSizes.set(sha256, packed.length);
      } else {
        encryptedSizes.set(sha256, (this.blobs.get(sha256) as Uint8Array).length);
      }
    }
    const version = this.manifests.length === 0 ? 1 : this.manifests[this.manifests.length - 1].version + 1;
    const manifest = buildManifest(this.vaultId, version, plan, previous, encryptedSizes);
    // O manifesto é cifrado e guardado cifrado — aqui ele é decifrado de
    // volta para provar que o ciclo cifra/decifra funciona.
    const packedManifest = await encryptBytes(this.key, utf8Encode(JSON.stringify(manifest)));
    const opened = validateManifest(
      JSON.parse(utf8Decode(await decryptBytes(this.key, packedManifest))),
      this.vaultId,
    );
    if (opened.version !== manifest.version) {
      throw new BackupError('internal', 'Falha interna: manifesto decifrado diferente do gravado.');
    }
    this.manifests.push(manifest);
    const finishedAt = new Date();
    const run: RunRecord = {
      id: `${version}-${startedAt.getTime()}`,
      version,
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
    this.runs.push(run);
    return run;
  }

  /** Verifica a integridade de uma versão (decifra e confere cada hash). */
  async verifyVersion(version: number): Promise<{ path: string; problem: string }[]> {
    if (!this.key) throw new BackupError('vault-locked', 'Abra o cofre com a senha antes de verificar.');
    const manifest = this.manifests.find((m) => m.version === version);
    if (!manifest) throw new BackupError('not-found', `Versão ${version} não encontrada.`);
    const problems: { path: string; problem: string }[] = [];
    const hashes = new Map<string, string>();
    for (const file of manifest.files) {
      const blob = this.blobs.get(file.sha256);
      if (!blob) {
        problems.push({ path: file.path, problem: 'blob ausente no cofre' });
        continue;
      }
      try {
        const plain = await decryptBytes(this.key, blob);
        hashes.set(file.sha256, await sha256Hex(plain));
      } catch {
        problems.push({ path: file.path, problem: 'falha na decifragem — blob adulterado' });
      }
    }
    for (const problem of verifyVersion(manifest, hashes)) {
      if (problem.problem === 'ausente') continue;
      problems.push({ path: problem.path, problem: 'hash do conteúdo diferente do manifesto' });
    }
    return problems;
  }

  /**
   * Adultera um blob (demonstração de ataque): vira um byte do cifrado.
   * Escolhe um blob que SÓ esta versão usa (o conteúdo é endereçado pelo
   * hash: um blob compartilhado com outra versão adulteraria as duas — a
   * deduplicação por conteúdo é real, e a demonstração não pode mentir
   * sobre ela). Prefere o arquivo que mudou nesta versão.
   */
  tamperBlob(version: number): string | null {
    const manifest = this.manifests.find((m) => m.version === version);
    if (!manifest || manifest.files.length === 0) return null;
    const previous = this.manifests.find((m) => m.version === manifest.parentVersion);
    const previousBlobs = new Set((previous?.files ?? []).map((f) => f.sha256));
    const target =
      manifest.files.find((f) => !previousBlobs.has(f.sha256)) ?? manifest.files[0];
    const blob = this.blobs.get(target.sha256);
    if (!blob) return null;
    const corrupted = new Uint8Array(blob);
    corrupted[corrupted.length - 1] ^= 0xff;
    this.blobs.set(target.sha256, corrupted);
    return target.path;
  }

  /**
   * Restaura uma versão: decifra tudo, confere cada hash e só então
   * devolve os arquivos. Se qualquer arquivo falhar, nada é devolvido.
   */
  async restoreVersion(version: number): Promise<Map<string, string>> {
    if (!this.key) throw new BackupError('vault-locked', 'Abra o cofre com a senha antes de restaurar.');
    const manifest = this.manifests.find((m) => m.version === version);
    if (!manifest) throw new BackupError('not-found', `Versão ${version} não encontrada.`);
    const restored = new Map<string, string>();
    for (const file of manifest.files) {
      const blob = this.blobs.get(file.sha256);
      if (!blob) throw new BackupError('integrity-failed', `Restauração recusada: blob ausente (${file.path}).`);
      let plain: Uint8Array;
      try {
        plain = await decryptBytes(this.key, blob);
      } catch {
        throw new BackupError('integrity-failed', `Restauração recusada: ${file.path} falhou na decifragem — adulterado.`);
      }
      if ((await sha256Hex(plain)) !== file.sha256) {
        throw new BackupError('integrity-failed', `Restauração recusada: hash de ${file.path} não confere.`);
      }
      restored.set(file.path, utf8Decode(plain));
    }
    return restored;
  }

  blobCount(): number {
    return this.blobs.size;
  }

  manifestFormat(): string {
    return MANIFEST_FORMAT;
  }

  blobName(sha256: string): string {
    return blobNameFor(sha256);
  }
}
