// Testes de formatação em pt-BR.
import { describe, expect, it } from 'vitest';
import { formatBytes, formatDate, formatDateTime, formatDurationMs } from '../format';

describe('formatBytes', () => {
  it('bytes', () => {
    expect(formatBytes(512)).toBe('512 B');
  });

  it('KB com vírgula decimal', () => {
    expect(formatBytes(1536)).toBe('1,5 KB');
  });

  it('MB', () => {
    expect(formatBytes(2 * 1024 * 1024)).toBe('2 MB');
  });

  it('valor inválido vira travessão', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
  });
});

describe('formatDateTime / formatDate', () => {
  it('formata data ISO em pt-BR', () => {
    expect(formatDateTime('2026-12-11T02:00:00.000Z')).toMatch(/11\/12\/2026/);
    expect(formatDate('2026-12-11T02:00:00.000Z')).toBe('11/12/2026');
  });

  it('data inválida vira travessão', () => {
    expect(formatDateTime('não-é-data')).toBe('—');
  });
});

describe('formatDurationMs', () => {
  it('milissegundos, segundos e minutos', () => {
    expect(formatDurationMs(250)).toBe('250 ms');
    expect(formatDurationMs(1500)).toBe('1,5 s');
    expect(formatDurationMs(90_000)).toBe('1 min 30 s');
  });
});
