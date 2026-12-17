/** Regressão design 16/12/2026: metade inferior vazia no desktop e
 * horário AM/PM. Painel em duas colunas e hh:mm 24h mascarado.
 * 17/12/2026: as abas foram extraídas de App.tsx para src/components/
 * (monolito de UI), então o teste lê os componentes onde o JSX vive. */
import { describe, expect, it } from 'vitest';
import agendamento from '../../components/AgendamentoTab.tsx?raw';
import painel from '../../components/PainelTab.tsx?raw';
import { readFileSync } from 'node:fs';
const css = readFileSync('src/index.css', 'utf8');
describe('design: desktop e horário pt-BR', () => {
  it('painel em grade de duas colunas no desktop', () => {
    expect(painel).toContain('painel-grid');
    expect(css).toContain('.painel-grid');
    expect(css).toContain('max-width: 1280px');
  });
  it('horário hh:mm sem input nativo', () => {
    expect(agendamento).not.toContain('type="time"');
    expect(agendamento).toContain('placeholder="hh:mm"');
  });
});
