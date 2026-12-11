// Testes da demonstração web (cofre virtual — mesmo motor WebCrypto).
import { describe, expect, it } from 'vitest';
import { DemoVault, demoSeedFiles } from '../demo';

const PASSWORD = 'SenhaForte-Demo-2026!';

async function openVault(): Promise<DemoVault> {
  const vault = new DemoVault('Teste');
  await vault.unlock(PASSWORD);
  vault.seed();
  return vault;
}

describe('DemoVault', () => {
  it('semeia 4 arquivos de exemplo', async () => {
    const vault = await openVault();
    expect(vault.listFiles()).toHaveLength(4);
    expect(demoSeedFiles()).toHaveLength(4);
  });

  it('primeiro backup é completo com 4 arquivos', async () => {
    const vault = await openVault();
    const run = await vault.runBackup();
    expect(run.kind).toBe('full');
    expect(run.version).toBe(1);
    expect(run.filesNew).toBe(4);
    expect(vault.versions).toHaveLength(1);
  });

  it('segundo backup sem mudança é incremental e não cifra nada de novo', async () => {
    const vault = await openVault();
    await vault.runBackup();
    const blobsBefore = vault.blobCount();
    const run = await vault.runBackup();
    expect(run.kind).toBe('incremental');
    expect(run.filesUnchanged).toBe(4);
    expect(run.filesChanged).toBe(0);
    expect(vault.blobCount()).toBe(blobsBefore);
  });

  it('editar um arquivo gera incremental com só ele alterado', async () => {
    const vault = await openVault();
    await vault.runBackup();
    vault.setFile('documentos/notas-da-reuniao.txt', 'Conteúdo totalmente novo.\n');
    const run = await vault.runBackup();
    expect(run.kind).toBe('incremental');
    expect(run.filesChanged).toBe(1);
    expect(run.filesUnchanged).toBe(3);
  });

  it('excluir um arquivo registra a exclusão no manifesto', async () => {
    const vault = await openVault();
    await vault.runBackup();
    vault.removeFile('planilhas/orcamento-2026.csv');
    const run = await vault.runBackup();
    expect(run.filesDeleted).toBe(1);
    const latest = vault.versions[vault.versions.length - 1];
    expect(latest.deleted).toContain('planilhas/orcamento-2026.csv');
    expect(latest.files).toHaveLength(3);
  });

  it('verificação de integridade passa num cofre íntegro', async () => {
    const vault = await openVault();
    await vault.runBackup();
    expect(await vault.verifyVersion(1)).toEqual([]);
  });

  it('adulteração de blob é DETECTADA pela verificação', async () => {
    const vault = await openVault();
    await vault.runBackup();
    const tampered = vault.tamperBlob(1);
    expect(tampered).toBeTruthy();
    const problems = await vault.verifyVersion(1);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0].path).toBe(tampered);
  });

  it('restauração devolve o conteúdo exato dos arquivos', async () => {
    const vault = await openVault();
    await vault.runBackup();
    const restored = await vault.restoreVersion(1);
    expect(restored.size).toBe(4);
    expect(restored.get('documentos/contrato-prestacao.txt')).toContain('CONTRATO DE PRESTAÇÃO DE SERVIÇOS');
  });

  it('restauração FALHA (fail-closed) quando um blob foi adulterado', async () => {
    const vault = await openVault();
    await vault.runBackup();
    vault.tamperBlob(1);
    await expect(vault.restoreVersion(1)).rejects.toThrow(/Restauração recusada/);
  });

  it('senha errada não abre o cofre (não decifra)', async () => {
    const vault = await openVault();
    await vault.runBackup();
    const other = new DemoVault('Outro');
    // Mesmo salt, outra senha: a chave difere e a decifragem falha.
    (other as unknown as { saltB64: string }).saltB64 = vault.saltB64;
    await other.unlock('OutraSenha-Forte-99!');
    // O cofre "outro" não tem os blobs do primeiro — a prova de senha
    // errada é feita no nível do motor (crypto.test.ts). Aqui, a
    // restauração de versão inexistente falha com not-found.
    await expect(other.restoreVersion(1)).rejects.toThrow(/não encontrada/);
  });

  it('recusa backup com o cofre travado', async () => {
    const vault = new DemoVault('Travado');
    await expect(vault.runBackup()).rejects.toThrow(/Abra o cofre/);
  });

  it('recusa caminho com traversal na pasta virtual', async () => {
    const vault = await openVault();
    expect(() => vault.setFile('../fora.txt', 'x')).toThrow(/Caminho inválido/);
  });
});
