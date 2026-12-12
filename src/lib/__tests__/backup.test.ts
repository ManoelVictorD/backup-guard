// Testes da lógica pura do backup: planejamento, manifesto, verificação,
// restauração e retenção.
import { describe, expect, it } from 'vitest';
import {
  blobNameFor,
  buildManifest,
  buildRestorePlan,
  isSafeRelativePath,
  nextVersion,
  planBackup,
  pruneVersions,
  validateManifest,
  verifyVersion,
} from '../backup';
import type { Manifest, SourceFile } from '../types';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);

function file(path: string, sha256: string, size = 100): SourceFile {
  return { path, size, mtimeMs: 1_700_000_000_000, sha256 };
}

function manifest(files: Array<{ path: string; sha256: string }>, version = 1): Manifest {
  return {
    format: 'backup-guard-manifest/1',
    vaultId: '00000000-0000-4000-8000-000000000000',
    version,
    kind: version === 1 ? 'full' : 'incremental',
    parentVersion: version === 1 ? null : version - 1,
    createdAt: '2026-12-11T02:00:00.000Z',
    files: files.map((f) => ({
      path: f.path,
      size: 100,
      mtimeMs: 1_700_000_000_000,
      sha256: f.sha256,
      blob: blobNameFor(f.sha256),
      encryptedBytes: 128,
    })),
    deleted: [],
    stats: { filesNew: files.length, filesChanged: 0, filesUnchanged: 0, filesDeleted: 0, bytesNew: 128 },
  };
}

describe('isSafeRelativePath', () => {
  it.each([
    ['documentos/contrato.txt', true],
    ['a/b/c/d.txt', true],
    ['arquivo sem extensão', true],
    ['', false],
    ['/absoluto.txt', false],
    ['..\\windows\\system32', false],
    ['../fora.txt', false],
    ['pasta/../fora.txt', false],
    ['pasta/./dentro.txt', false],
    ['pasta//dupla.txt', false],
    ['pasta\\barra.txt', false],
    ['com\0nul.txt', false],
  ])('%s → %s', (path, expected) => {
    expect(isSafeRelativePath(path)).toBe(expected);
  });
});

describe('planBackup', () => {
  it('primeiro backup é completo e cifra tudo', () => {
    const plan = planBackup(null, [file('a.txt', HASH_A), file('b.txt', HASH_B)]);
    expect(plan.kind).toBe('full');
    expect(plan.toEncrypt).toHaveLength(2);
    expect(plan.unchanged).toHaveLength(0);
    expect(plan.deleted).toHaveLength(0);
  });

  it('segundo backup sem mudança não cifra nada', () => {
    const prev = manifest([{ path: 'a.txt', sha256: HASH_A }]);
    const plan = planBackup(prev, [file('a.txt', HASH_A)]);
    expect(plan.kind).toBe('incremental');
    expect(plan.toEncrypt).toHaveLength(0);
    expect(plan.unchanged).toHaveLength(1);
  });

  it('arquivo alterado (hash diferente) vai para toEncrypt', () => {
    const prev = manifest([{ path: 'a.txt', sha256: HASH_A }]);
    const plan = planBackup(prev, [file('a.txt', HASH_B)]);
    expect(plan.toEncrypt).toHaveLength(1);
    expect(plan.unchanged).toHaveLength(0);
  });

  it('arquivo novo entra, arquivo sumido vai para deleted', () => {
    const prev = manifest([
      { path: 'a.txt', sha256: HASH_A },
      { path: 'velho.txt', sha256: HASH_B },
    ]);
    const plan = planBackup(prev, [file('a.txt', HASH_A), file('novo.txt', HASH_C)]);
    expect(plan.toEncrypt.map((f) => f.path)).toEqual(['novo.txt']);
    expect(plan.deleted).toEqual(['velho.txt']);
  });

  it('dois arquivos com o mesmo conteúdo geram o mesmo blob (dedupe)', () => {
    const plan = planBackup(null, [file('a.txt', HASH_A), file('copia-de-a.txt', HASH_A)]);
    expect(plan.toEncrypt).toHaveLength(2);
    expect(blobNameFor(plan.toEncrypt[0].sha256)).toBe(blobNameFor(plan.toEncrypt[1].sha256));
  });

  it('rejeita caminho com traversal na origem', () => {
    expect(() => planBackup(null, [file('../fora.txt', HASH_A)])).toThrow(/Caminho inválido/);
  });

  it('rejeita caminho duplicado na origem', () => {
    expect(() => planBackup(null, [file('a.txt', HASH_A), file('a.txt', HASH_A)])).toThrow(/duplicado/);
  });

  it('rejeita hash fora do formato', () => {
    expect(() => planBackup(null, [file('a.txt', 'xyz')])).toThrow(/Hash SHA-256 inválido/);
  });
});

describe('buildManifest', () => {
  it('herda o blob dos arquivos inalterados sem recifrar', () => {
    const prev = manifest([{ path: 'a.txt', sha256: HASH_A }]);
    const plan = planBackup(prev, [file('a.txt', HASH_A), file('b.txt', HASH_B)]);
    const next = buildManifest(prev.vaultId, 2, plan, prev, new Map([[HASH_B, 150]]));
    expect(next.version).toBe(2);
    expect(next.kind).toBe('incremental');
    expect(next.parentVersion).toBe(1);
    expect(next.files).toHaveLength(2);
    expect(next.files.find((f) => f.path === 'a.txt')?.blob).toBe(blobNameFor(HASH_A));
    expect(next.stats.filesUnchanged).toBe(1);
    expect(next.stats.filesNew).toBe(1);
    expect(next.stats.bytesNew).toBe(150);
  });

  it('falha se faltar o blob cifrado de um arquivo novo', () => {
    const plan = planBackup(null, [file('a.txt', HASH_A)]);
    expect(() => buildManifest('00000000-0000-4000-8000-000000000000', 1, plan, null, new Map())).toThrow(
      /Sem blob cifrado/,
    );
  });
});

describe('validateManifest', () => {
  it('aceita um manifesto válido', () => {
    const m = manifest([{ path: 'a.txt', sha256: HASH_A }]);
    expect(validateManifest(m, m.vaultId)).toBe(m);
  });

  it('rejeita formato desconhecido', () => {
    const m = { ...manifest([]), format: 'outro/9' };
    expect(() => validateManifest(m, m.vaultId)).toThrow(/formato desconhecido/);
  });

  it('rejeita manifesto de outro cofre', () => {
    const m = manifest([{ path: 'a.txt', sha256: HASH_A }]);
    expect(() => validateManifest(m, '11111111-1111-4111-8111-111111111111')).toThrow(/outro cofre/);
  });

  it('rejeita caminho com traversal dentro do manifesto', () => {
    const m = manifest([]);
    (m.files as unknown as Array<Record<string, unknown>>).push({
      path: '../fora.txt',
      size: 1,
      mtimeMs: 1,
      sha256: HASH_A,
      blob: blobNameFor(HASH_A),
      encryptedBytes: 10,
    });
    expect(() => validateManifest(m, m.vaultId)).toThrow(/inseguro/);
  });

  it('rejeita blob que não corresponde ao hash', () => {
    const m = manifest([{ path: 'a.txt', sha256: HASH_A }]);
    (m.files[0] as unknown as Record<string, unknown>).blob = 'd41d8cd98f00b204e9800998ecf8427e.bgenc';
    expect(() => validateManifest(m, m.vaultId)).toThrow(/não corresponde/);
  });

  it('rejeita manifesto que não é objeto', () => {
    expect(() => validateManifest('texto', 'x')).toThrow(/não é um objeto/);
  });
});

describe('verifyVersion', () => {
  it('lista vazia quando tudo confere', () => {
    const m = manifest([{ path: 'a.txt', sha256: HASH_A }]);
    expect(verifyVersion(m, new Map([[HASH_A, HASH_A]]))).toEqual([]);
  });

  it('aponta blob ausente e hash diferente', () => {
    const m = manifest([
      { path: 'a.txt', sha256: HASH_A },
      { path: 'b.txt', sha256: HASH_B },
    ]);
    const problems = verifyVersion(m, new Map([[HASH_B, HASH_C]]));
    expect(problems).toHaveLength(2);
    expect(problems.find((p) => p.path === 'a.txt')?.problem).toBe('ausente');
    expect(problems.find((p) => p.path === 'b.txt')?.problem).toBe('hash-diferente');
  });
});

describe('buildRestorePlan', () => {
  it('monta o plano com blob e hash por arquivo', () => {
    const m = manifest([{ path: 'a.txt', sha256: HASH_A }]);
    const plan = buildRestorePlan(m, '/destino');
    expect(plan).toEqual([{ path: 'a.txt', blob: blobNameFor(HASH_A), sha256: HASH_A }]);
  });

  it('recusa destino vazio', () => {
    const m = manifest([]);
    expect(() => buildRestorePlan(m, '')).toThrow(/destino inválida/);
  });
});

describe('pruneVersions / nextVersion', () => {
  it('mantém as N mais recentes e lista as antigas para apagar', () => {
    expect(pruneVersions([1, 2, 3, 4, 5, 6, 7, 8], 7)).toEqual([1]);
    expect(pruneVersions([1, 2, 3], 7)).toEqual([]);
    expect(pruneVersions([1, 2, 3], 1)).toEqual([1, 2]);
  });

  it('nunca apaga a mais recente mesmo com keep 0', () => {
    expect(pruneVersions([1, 2], 0)).toEqual([1]);
  });

  it('próxima versão é a maior + 1, ou 1 quando não há nenhuma', () => {
    expect(nextVersion([])).toBe(1);
    expect(nextVersion([1, 2, 5])).toBe(6);
  });
});

describe('auditoria 12/12 — manifesto e caminhos', () => {
  it('validateManifest com entrada null lança BackupError, não TypeError', () => {
    const manifest = {
      format: 'backup-guard-manifest/1',
      vaultId: 'v1',
      version: 1,
      kind: 'full',
      parentVersion: null,
      createdAt: new Date().toISOString(),
      files: [null],
      deleted: [],
      stats: { filesNew: 0, filesChanged: 0, filesUnchanged: 0, filesDeleted: 0, bytesNew: 0 },
    };
    expect(() => validateManifest(manifest, 'v1')).toThrow(/Manifesto inválido/);
  });

  it('caminhos Windows perigosos são recusados', () => {
    for (const p of ['CON', 'docs/NUL.txt', 'arquivo:stream', 'pasta./a.txt', 'a.txt ', 'COM1']) {
      expect(isSafeRelativePath(p)).toBe(false);
    }
    expect(isSafeRelativePath('docs/relatorio.pdf')).toBe(true);
  });
});
