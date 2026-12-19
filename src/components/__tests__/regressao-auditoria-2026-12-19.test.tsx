// Regressao da auditoria especializada de 2026-12-19 (AUD-04 e AUD-05):
// aria-allowed-attr, aria-prohibited-attr, color-contrast e estilo
// inline bloqueado pela CSP (style-src 'self').
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../../App';
import { PasswordMeter } from '../PasswordMeter';

const raiz = process.cwd();

function luminancia(hex: string): number {
  const canais = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * canais[0] + 0.7152 * canais[1] + 0.0722 * canais[2];
}
function contraste(a: string, b: string): number {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
function variavel(css: string, nome: string): string {
  const m = css.match(new RegExp(`${nome}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`variavel ${nome} ausente`);
  return m[1];
}

describe('regressao 2026-12-19 aria e CSP', () => {
  it('aria-allowed-attr: navegacao sem aria-selected, com aria-current', () => {
    render(<App />);
    expect(document.querySelector('[aria-selected]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Painel' }))
      .toHaveAttribute('aria-current', 'page');
  });

  it('aria-prohibited-attr: medidor com role meter e valores', () => {
    render(<PasswordMeter password="senha-muito-forte-123!" />);
    const medidor = screen.getByRole('meter');
    expect(medidor).toHaveAttribute('aria-valuemin', '0');
    expect(medidor).toHaveAttribute('aria-valuemax', '4');
    expect(Number(medidor.getAttribute('aria-valuenow'))).toBeGreaterThan(0);
  });

  it('CSP: nenhum estilo inline no index.html, elevacao em arquivo', () => {
    const html = readFileSync(join(raiz, 'index.html'), 'utf8');
    expect(html).not.toContain('<style');
    expect(html).toContain('href="./elevacao-a11y.css"');
    expect(html).toContain("style-src 'self'");
    const css = readFileSync(join(raiz, 'public/elevacao-a11y.css'), 'utf8');
    expect(css).toContain('.skip-link');
  });

  it('color-contrast: ambar e texto fraco em AA de verdade', () => {
    const css = readFileSync(join(raiz, 'src/index.css'), 'utf8');
    expect(contraste('#ffffff', variavel(css, '--amber'))).toBeGreaterThanOrEqual(4.5);
    expect(contraste(variavel(css, '--ink-faint'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contraste(variavel(css, '--ink-faint'), '#e8eef4')).toBeGreaterThanOrEqual(4.5);
  });
});
