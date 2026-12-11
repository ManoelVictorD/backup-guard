// Testes de validação de entrada (Zod — baseline A9).
import { describe, expect, it } from 'vitest';
import {
  newVaultRequestSchema,
  passwordSchema,
  restoreRequestSchema,
  scheduleSchema,
  vaultHeaderSchema,
} from '../validate';

describe('passwordSchema', () => {
  it('aceita senha de 12+ caracteres', () => {
    expect(passwordSchema.safeParse('SenhaForte-123').success).toBe(true);
  });

  it('recusa senha curta', () => {
    expect(passwordSchema.safeParse('curta').success).toBe(false);
  });

  it('recusa senha com espaço no início ou no fim', () => {
    expect(passwordSchema.safeParse(' SenhaForte-123').success).toBe(false);
    expect(passwordSchema.safeParse('SenhaForte-123 ').success).toBe(false);
  });
});

describe('scheduleSchema', () => {
  const base = { frequency: 'daily', time: '02:00', weekdays: [1, 2, 3, 4, 5], enabled: true, retention: 7 };

  it('aceita agendamento válido', () => {
    expect(scheduleSchema.safeParse(base).success).toBe(true);
  });

  it('recusa horário inválido', () => {
    expect(scheduleSchema.safeParse({ ...base, time: '25:00' }).success).toBe(false);
    expect(scheduleSchema.safeParse({ ...base, time: '2:00' }).success).toBe(false);
  });

  it('recusa retenção fora da faixa', () => {
    expect(scheduleSchema.safeParse({ ...base, retention: 0 }).success).toBe(false);
    expect(scheduleSchema.safeParse({ ...base, retention: 366 }).success).toBe(false);
  });

  it('recusa frequência desconhecida', () => {
    expect(scheduleSchema.safeParse({ ...base, frequency: 'hourly' }).success).toBe(false);
  });

  it('recusa dia da semana fora de 0–6', () => {
    expect(scheduleSchema.safeParse({ ...base, weekdays: [7] }).success).toBe(false);
  });
});

describe('vaultHeaderSchema', () => {
  const base = {
    format: 'backup-guard-vault/1',
    vaultId: '00000000-0000-4000-8000-000000000000',
    createdAt: '2026-12-11T02:00:00.000Z',
    kdf: { algo: 'PBKDF2-SHA-512', iterations: 600_000, saltB64: 'AAAAAAAAAAAAAAAAAAAAAA==' },
    name: 'Meus documentos',
  };

  it('aceita cabeçalho válido', () => {
    expect(vaultHeaderSchema.safeParse(base).success).toBe(true);
  });

  it('recusa KDF com iterações abaixo do mínimo', () => {
    const weak = { ...base, kdf: { ...base.kdf, iterations: 1000 } };
    expect(vaultHeaderSchema.safeParse(weak).success).toBe(false);
  });

  it('recusa outro algoritmo de KDF', () => {
    const other = { ...base, kdf: { ...base.kdf, algo: 'MD5' } };
    expect(vaultHeaderSchema.safeParse(other).success).toBe(false);
  });

  it('recusa vaultId que não é UUID', () => {
    expect(vaultHeaderSchema.safeParse({ ...base, vaultId: 'abc' }).success).toBe(false);
  });
});

describe('newVaultRequestSchema', () => {
  const base = {
    name: 'Meus documentos',
    sourceDir: '/home/manoel/documentos',
    vaultDir: '/home/manoel/cofre',
    password: 'Senha forte de teste 123',
    passwordConfirm: 'Senha forte de teste 123',
  };

  it('aceita pedido válido', () => {
    expect(newVaultRequestSchema.safeParse(base).success).toBe(true);
  });

  it('recusa quando a confirmação difere', () => {
    const result = newVaultRequestSchema.safeParse({ ...base, passwordConfirm: 'Outra senha de teste 123' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toMatch(/não conferem/);
    }
  });

  it('recusa senha fraca', () => {
    expect(newVaultRequestSchema.safeParse({ ...base, password: 'curta', passwordConfirm: 'curta' }).success).toBe(false);
  });
});

describe('restoreRequestSchema', () => {
  it('aceita pedido válido', () => {
    expect(restoreRequestSchema.safeParse({ version: 2, targetDir: '/tmp/restore', overwrite: false }).success).toBe(true);
  });

  it('recusa versão 0', () => {
    expect(restoreRequestSchema.safeParse({ version: 0, targetDir: '/tmp/restore', overwrite: false }).success).toBe(false);
  });
});
