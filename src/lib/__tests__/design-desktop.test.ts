/** Regressão design 16/12/2026: metade inferior vazia no desktop e
 * horário AM/PM. Painel em duas colunas e hh:mm 24h mascarado. */
import { describe, expect, it } from 'vitest';
import app from '../../App.tsx?raw';
import { readFileSync } from 'node:fs';
const css = readFileSync('src/index.css', 'utf8');
describe('design: desktop e horário pt-BR', () => {
  it('painel em grade de duas colunas no desktop', () => {
    expect(app).toContain('painel-grid');
    expect(css).toContain('.painel-grid');
    expect(css).toContain('max-width: 1280px');
  });
  it('horário hh:mm sem input nativo', () => {
    expect(app).not.toContain('type="time"');
    expect(app).toContain('placeholder="hh:mm"');
  });
});
