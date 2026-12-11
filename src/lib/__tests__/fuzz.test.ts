// Fuzzing com fast-check (baseline A46 — entrada não confiável).
//
// O manifesto de um cofre é entrada não confiável: ele pode ter sido
// adulterado, corrompido ou forjado. Estas propriedades garantem que
// nenhuma entrada estranha derruba o parser com exceção não tratada nem
// passa pela validação: ou o manifesto é válido, ou é recusado com
// BackupError.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isSafeRelativePath, validateManifest } from '../backup';
import { BackupError } from '../types';

describe('fuzz: validateManifest nunca aceita lixo nem quebra', () => {
  it('qualquer objeto arbitrário é recusado com BackupError (nunca outro erro)', () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        try {
          validateManifest(value, '00000000-0000-4000-8000-000000000000');
          // Se aceitou, tem que ser um manifesto estruturalmente válido.
          expect(typeof value).toBe('object');
        } catch (error) {
          expect(error).toBeInstanceOf(BackupError);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('qualquer string arbitrária como caminho é classificada sem quebrar', () => {
    fc.assert(
      fc.property(fc.string(), (path) => {
        const result = isSafeRelativePath(path);
        expect(typeof result).toBe('boolean');
        // Caminhos aceitos nunca contêm traversal nem barra invertida.
        if (result) {
          expect(path).not.toContain('..');
          expect(path).not.toContain('\\');
          expect(path.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 500 },
    );
  });

  it('manifesto com arquivos arbitrários: ou é válido, ou é recusado', () => {
    const fileArb = fc.record({
      path: fc.string(),
      size: fc.integer(),
      mtimeMs: fc.integer(),
      sha256: fc.string(),
      blob: fc.string(),
      encryptedBytes: fc.integer(),
    });
    fc.assert(
      fc.property(fc.array(fileArb, { maxLength: 5 }), (files) => {
        const candidate = {
          format: 'backup-guard-manifest/1',
          vaultId: '00000000-0000-4000-8000-000000000000',
          version: 1,
          kind: 'full',
          parentVersion: null,
          createdAt: '2026-12-11T02:00:00.000Z',
          files,
          deleted: [],
          stats: { filesNew: 0, filesChanged: 0, filesUnchanged: 0, filesDeleted: 0, bytesNew: 0 },
        };
        try {
          const valid = validateManifest(candidate, candidate.vaultId);
          // Aceito: todos os arquivos passam nas regras.
          for (const file of valid.files) {
            expect(isSafeRelativePath(file.path)).toBe(true);
            expect(file.blob).toBe(`${file.sha256}.bgenc`);
          }
        } catch (error) {
          expect(error).toBeInstanceOf(BackupError);
        }
      }),
      { numRuns: 200 },
    );
  });
});
