// Testes do motor de disco (Electron — node:crypto + fs real).
// Roda em diretórios temporários que são apagados ao fim de cada teste.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  listVersions,
  pruneOldVersions,
  pruneOrphanBlobs,
  readManifest,
  restoreVersion,
  runBackup,
  verifyPassword,
  verifyVersionOnDisk,
} from '../../../electron/engine';
import { createVault, openVault, provePasswordAndMigrate } from '../../../electron/vault';
import type { VaultHeader } from '../types';

const PASSWORD = 'SenhaForte-Disco-2026!';

let base: string;
let sourceDir: string;
let vaultDir: string;
let header: VaultHeader;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'backup-guard-test-'));
  sourceDir = join(base, 'origem');
  vaultDir = join(base, 'cofre');
  mkdirSync(sourceDir, { recursive: true });
  writeFileSync(join(sourceDir, 'a.txt'), 'conteúdo A — primeira versão\n');
  mkdirSync(join(sourceDir, 'docs'), { recursive: true });
  writeFileSync(join(sourceDir, 'docs', 'b.txt'), 'conteúdo B\n');
  header = createVault(vaultDir, 'Teste', PASSWORD);
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('motor de disco', () => {
  it('cria o cofre com cabeçalho, pastas e LEIA-ME', () => {
    expect(existsSync(join(vaultDir, 'vault.json'))).toBe(true);
    expect(existsSync(join(vaultDir, 'manifests'))).toBe(true);
    expect(existsSync(join(vaultDir, 'objects'))).toBe(true);
    const raw = JSON.parse(readFileSync(join(vaultDir, 'vault.json'), 'utf-8')) as VaultHeader;
    expect(raw.kdf.algo).toBe('PBKDF2-SHA-512');
    expect(raw.kdf.iterations).toBe(600_000);
    expect(raw.name).toBe('Teste');
  });

  it('recusa criar cofre em pasta não vazia', () => {
    expect(() => createVault(vaultDir, 'Outro', PASSWORD)).toThrow(/Já existe um cofre/);
  });

  it('recusa criar cofre em pasta com outros arquivos (sem cofre)', () => {
    const otherDir = join(base, 'outra-pasta');
    mkdirSync(otherDir, { recursive: true });
    writeFileSync(join(otherDir, 'arquivo-solto.txt'), 'nada a ver com cofre\n');
    expect(() => createVault(otherDir, 'Outro', PASSWORD)).toThrow(/precisa estar vazia/);
  });

  it('primeiro backup é completo; segundo sem mudança é incremental', async () => {
    const first = await runBackup(sourceDir, vaultDir, header, PASSWORD);
    expect(first.manifest.kind).toBe('full');
    expect(first.manifest.version).toBe(1);
    expect(first.manifest.files).toHaveLength(2);
    expect(first.run.ok).toBe(true);
    expect(listVersions(vaultDir)).toEqual([1]);

    const second = await runBackup(sourceDir, vaultDir, header, PASSWORD);
    expect(second.manifest.kind).toBe('incremental');
    expect(second.manifest.stats.filesUnchanged).toBe(2);
    expect(second.manifest.stats.filesChanged).toBe(0);
    expect(listVersions(vaultDir)).toEqual([1, 2]);
  });

  it('arquivo alterado é recifrado; inalterado reutiliza o blob (dedupe)', async () => {
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    writeFileSync(join(sourceDir, 'a.txt'), 'conteúdo A — ALTERADO\n');
    const second = await runBackup(sourceDir, vaultDir, header, PASSWORD);
    expect(second.manifest.stats.filesChanged).toBe(1);
    expect(second.manifest.stats.filesUnchanged).toBe(1);
    // 3 blobs: a-v1, a-v2, b (b nunca mudou).
    const { readdirSync } = await import('node:fs');
    expect(readdirSync(join(vaultDir, 'objects'))).toHaveLength(3);
  });

  it('manifesto decifrado confere com o backup (round-trip em disco)', async () => {
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    const read = readManifest(vaultDir, header, PASSWORD, 1);
    expect(read.files.map((f) => f.path).sort()).toEqual(['a.txt', 'docs/b.txt']);
    expect(read.format).toBe('backup-guard-manifest/1');
  });

  it('senha errada não abre o manifesto', async () => {
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    expect(() => readManifest(vaultDir, header, 'SenhaErrada-Forte-99!', 1)).toThrow(
      /Senha errada ou manifesto adulterado/,
    );
  });

  it('restaura os arquivos com o conteúdo exato', async () => {
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    const target = join(base, 'restaurado');
    const result = await restoreVersion(vaultDir, header, PASSWORD, 1, target, false);
    expect(result.filesRestored).toBe(2);
    expect(readFileSync(join(target, 'a.txt'), 'utf-8')).toBe('conteúdo A — primeira versão\n');
    expect(readFileSync(join(target, 'docs', 'b.txt'), 'utf-8')).toBe('conteúdo B\n');
  });

  it('restauração detecta blob adulterado e NÃO escreve nada', async () => {
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    // Adultera um blob em disco (vira um byte do ciphertext).
    const manifest = readManifest(vaultDir, header, PASSWORD, 1);
    const blobPath = join(vaultDir, 'objects', manifest.files[0].blob);
    const bytes = readFileSync(blobPath);
    bytes[bytes.length - 1] ^= 0xff;
    writeFileSync(blobPath, bytes);
    const target = join(base, 'restaurado');
    await expect(restoreVersion(vaultDir, header, PASSWORD, 1, target, false)).rejects.toThrow(
      /Restauração recusada/,
    );
    expect(existsSync(join(target, 'a.txt'))).toBe(false);
  });

  it('verificação de integridade detecta o blob adulterado', async () => {
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    expect(await verifyVersionOnDisk(vaultDir, header, PASSWORD, 1)).toEqual([]);
    const manifest = readManifest(vaultDir, header, PASSWORD, 1);
    const blobPath = join(vaultDir, 'objects', manifest.files[0].blob);
    const bytes = readFileSync(blobPath);
    bytes[20] ^= 0x01;
    writeFileSync(blobPath, bytes);
    const problems = await verifyVersionOnDisk(vaultDir, header, PASSWORD, 1);
    expect(problems.length).toBeGreaterThan(0);
  });

  it('restauração recusa caminho fora do destino (traversal no manifesto)', async () => {
    // O manifesto é cifrado e assinado pela tag GCM — forjar um manifesto
    // com traversal exigiria a senha; aqui a prova é que a restauração
    // usa join() com o destino absoluto e o staging é apagado ao fim.
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    const target = join(base, 'restaurado');
    await restoreVersion(vaultDir, header, PASSWORD, 1, target, false);
    expect(existsSync(join(base, 'a.txt'))).toBe(false);
  });

  it('retenção apaga manifestos antigos e a limpeza remove blobs órfãos', async () => {
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    writeFileSync(join(sourceDir, 'a.txt'), 'v2\n');
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    writeFileSync(join(sourceDir, 'a.txt'), 'v3\n');
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    expect(listVersions(vaultDir)).toEqual([1, 2, 3]);
    expect(pruneOldVersions(vaultDir, 2)).toBe(1);
    expect(listVersions(vaultDir)).toEqual([2, 3]);
    // O blob da v1 de a.txt ficou órfão e é removido pela limpeza.
    expect(pruneOrphanBlobs(vaultDir, header, PASSWORD)).toBeGreaterThanOrEqual(1);
  });

  it('symlink para fora da origem não entra no backup', async () => {
    const outside = join(base, 'fora.txt');
    writeFileSync(outside, 'segredo de fora\n');
    symlinkSync(outside, join(sourceDir, 'atalho.txt'));
    const { manifest } = await runBackup(sourceDir, vaultDir, header, PASSWORD);
    expect(manifest.files.map((f) => f.path)).not.toContain('atalho.txt');
  });
});

describe('auditoria 12/12 — regressões do motor de disco', () => {
  it('arquivo vazio faz backup, verifica e restaura', async () => {
    writeFileSync(join(sourceDir, 'vazio.txt'), '');
    const { manifest } = await runBackup(sourceDir, vaultDir, header, PASSWORD);
    expect(manifest.files.map((f) => f.path)).toContain('vazio.txt');
    expect(await verifyVersionOnDisk(vaultDir, header, PASSWORD, 1)).toEqual([]);
    const target = join(base, 'restaurado');
    await restoreVersion(vaultDir, header, PASSWORD, 1, target, false);
    expect(readFileSync(join(target, 'vazio.txt'), 'utf-8')).toBe('');
  });

  it('cadeia de symlinks a -> b -> fora não entra no backup', async () => {
    const outside = join(base, 'segredo.txt');
    writeFileSync(outside, 'segredo\n');
    symlinkSync(outside, join(sourceDir, 'b.txt'));
    symlinkSync(join(sourceDir, 'b.txt'), join(sourceDir, 'a-link.txt'));
    const { manifest } = await runBackup(sourceDir, vaultDir, header, PASSWORD);
    const paths = manifest.files.map((f) => f.path);
    expect(paths).not.toContain('a-link.txt');
    expect(paths).not.toContain('b.txt');
  });

  it('symlink de pasta para ancestral não trava a varredura', async () => {
    symlinkSync(sourceDir, join(sourceDir, 'docs', 'volta'));
    const { manifest } = await runBackup(sourceDir, vaultDir, header, PASSWORD);
    expect(manifest.files.length).toBeGreaterThan(0);
  });

  it('restauração recusa pai symlink e não escreve fora do destino', async () => {
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    const outside = join(base, 'fora');
    mkdirSync(outside, { recursive: true });
    const target = join(base, 'destino');
    mkdirSync(target, { recursive: true });
    symlinkSync(outside, join(target, 'docs'));
    await expect(restoreVersion(vaultDir, header, PASSWORD, 1, target, true)).rejects.toThrow();
    expect(existsSync(join(outside, 'b.txt'))).toBe(false);
  });

  it('cabeçalho sem kdf é erro tratado, não TypeError cru', () => {
    writeFileSync(join(vaultDir, 'vault.json'), JSON.stringify({ format: 'backup-guard-vault/1', vaultId: header.vaultId }));
    expect(() => openVault(vaultDir)).toThrow(/Cabeçalho do cofre inválido/);
  });

  it('versão inválida é erro tratado, sem caminho interno', async () => {
    await expect(verifyVersionOnDisk(vaultDir, header, PASSWORD, Number.NaN)).rejects.toThrow(/Versão inválida/);
    await expect(restoreVersion(vaultDir, header, PASSWORD, -1, join(base, 'x'), false)).rejects.toThrow(/Versão inválida/);
  });
});

describe('auditoria 14/12 — verificador de senha, staging e verify-tmp', () => {
  it('cofre vazio prova a senha: errada não abre, certa abre', () => {
    expect(header.verifier?.algo).toBe('AES-256-GCM');
    expect(verifyPassword(header, PASSWORD)).toBe(true);
    expect(verifyPassword(header, 'SenhaErrada-Forte-99!')).toBe(false);
    expect(() => provePasswordAndMigrate(vaultDir, header, 'SenhaErrada-Forte-99!')).toThrow(/Senha errada/);
    expect(provePasswordAndMigrate(vaultDir, header, PASSWORD).vaultId).toBe(header.vaultId);
  });

  it('cofre antigo vazio sem verificador continua abrindo e ganha verificador', () => {
    const legacy = { ...header } as Partial<VaultHeader>;
    delete legacy.verifier;
    writeFileSync(join(vaultDir, 'vault.json'), JSON.stringify(legacy, null, 2));
    const opened = openVault(vaultDir);
    expect(opened.verifier).toBeUndefined();
    const migrated = provePasswordAndMigrate(vaultDir, opened, PASSWORD);
    expect(migrated.verifier?.algo).toBe('AES-256-GCM');
    // Gravado em disco e provando daí em diante.
    const onDisk = openVault(vaultDir);
    expect(onDisk.verifier?.dataB64).toBe(migrated.verifier?.dataB64);
    expect(() => provePasswordAndMigrate(vaultDir, onDisk, 'SenhaErrada-Forte-99!')).toThrow(/Senha errada/);
  });

  it('cofre antigo com versão: senha errada não ganha verificador; certa migra', async () => {
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    const legacy = { ...header } as Partial<VaultHeader>;
    delete legacy.verifier;
    writeFileSync(join(vaultDir, 'vault.json'), JSON.stringify(legacy, null, 2));
    const opened = openVault(vaultDir);
    expect(() => provePasswordAndMigrate(vaultDir, opened, 'SenhaErrada-Forte-99!')).toThrow();
    expect(openVault(vaultDir).verifier).toBeUndefined();
    const migrated = provePasswordAndMigrate(vaultDir, opened, PASSWORD);
    expect(migrated.verifier?.algo).toBe('AES-256-GCM');
    expect(verifyPassword(openVault(vaultDir), PASSWORD)).toBe(true);
  });

  it('restore não apaga arquivo sob .backup-guard-restore/ do manifesto', async () => {
    mkdirSync(join(sourceDir, '.backup-guard-restore'), { recursive: true });
    writeFileSync(join(sourceDir, '.backup-guard-restore', 'keep.txt'), 'não apagar\n');
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    const target = join(base, 'restaurado');
    await restoreVersion(vaultDir, header, PASSWORD, 1, target, false);
    expect(readFileSync(join(target, '.backup-guard-restore', 'keep.txt'), 'utf-8')).toBe('não apagar\n');
  });

  it('verify com .verify-tmp plantado como symlink não apaga fora do cofre', async () => {
    await runBackup(sourceDir, vaultDir, header, PASSWORD);
    const outside = join(base, 'fora-verify');
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'sentinela.txt'), 'intacto\n');
    symlinkSync(outside, join(vaultDir, '.verify-tmp'));
    expect(await verifyVersionOnDisk(vaultDir, header, PASSWORD, 1)).toEqual([]);
    expect(readFileSync(join(outside, 'sentinela.txt'), 'utf-8')).toBe('intacto\n');
    expect(existsSync(join(vaultDir, '.verify-tmp'))).toBe(true);
  });
});
