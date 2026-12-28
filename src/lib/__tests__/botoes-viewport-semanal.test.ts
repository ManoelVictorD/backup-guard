import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Semanal 28/12, frente C: nenhuma aba essencial escondida atras de
// rolagem interna sem indicacao nas larguras estreitas.
const css = readFileSync('src/index.css', 'utf8');

describe('abas sem rolagem interna escondida', () => {
  it('a barra de abas quebra em linhas', () => {
    const tabs = css.slice(css.indexOf('.tabs {'), css.indexOf('.tabs button'));
    expect(tabs).toContain('flex-wrap: wrap');
    expect(tabs).not.toContain('overflow-x: auto');
  });
  it('cada aba mantem alvo de toque de 44px', () => {
    expect(css).toContain('--alvo-toque: 44px');
    expect(css).toContain('min-height: var(--alvo-toque)');
  });
});
