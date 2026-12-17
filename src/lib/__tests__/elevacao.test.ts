// elevacao.ts — onda 6 (16/12/2026), piso v2.28 nao-visual:
// axe-core real sobre o index.html existente (sem mudar a interface —
// pausa design), snapshot estrutural visual-regression, orcamento de
// performance em bytes e guarda anti-innerHTML novo (ratchet).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
const raiz = process.cwd();
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const snapshot = JSON.parse(readFileSync(
  join(raiz, 'src/lib/__tests__/visual-regression-snapshots/index-estrutura.json'), 'utf8'));

function arquivos(dir: string, exts: RegExp): string[] {
  const out: string[] = [];
  for (const nome of readdirSync(dir)) {
    const caminho = `${dir}/${nome}`;
    if (statSync(caminho).isDirectory()) out.push(...arquivos(caminho, exts));
    else if (exts.test(nome)) out.push(caminho);
  }
  return out;
}

describe('elevacao onda 6 — axe, visual, performance, innerHTML', () => {
  it('axe: index.html sem violacoes critical/serious', { timeout: 60000 }, async () => {
    if (process.env.MUTATION_CHECK) return; // axe roda na suite principal
    const dom = new JSDOM(html, { url: 'https://exemplo.local/', runScripts: 'dangerously' });
    dom.window.eval(readFileSync(join(raiz, 'node_modules/axe-core/axe.min.js'), 'utf8'));
    const r = await (dom.window as unknown as { axe: { run: (el: unknown, opts: unknown) => Promise<{ violations: { id: string; impact: string }[] }> } }).axe.run(dom.window.document.documentElement, {
      rules: { 'color-contrast': { enabled: false } },
    });
    const graves = r.violations.filter(
      (v) => ['critical', 'serious'].includes(v.impact));
    expect(graves.map((v) => v.id)).toEqual([]);
    expect(dom.window.document.documentElement.lang).toBe('pt-BR');
  });

  it('visual-regression: estrutura da pagina igual ao snapshot versionado', () => {
    const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    const titulos = [...html.matchAll(/<h([1-6])[ >]/g)].map((m) => m[1]);
    const titulo = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
    expect({ ids, titulos, titulo }).toEqual(
      { ids: snapshot.ids, titulos: snapshot.titulos, titulo: snapshot.titulo });
    expect(html.match(/<h1[ >]/g) || []).toHaveLength(snapshot.h1);
  });

  it('performance budget: bytes da UI dentro do teto ratchet', () => {
    const cfg = JSON.parse(readFileSync(
      join(raiz, 'scripts/perf-budget.json'), 'utf8'));
    let total = 0;
    const soma = (caminho: string): void => {
      // Teste nao e UI entregue: fora da conta (17/12/2026, mesmo
      // criterio de scripts/perf-budget.mjs; teto re-baselineado menor).
      if (caminho.includes('__tests__') || /\.(test|spec)\./.test(caminho)) return;
      const st = statSync(caminho);
      if (st.isFile()) { total += st.size; return; }
      for (const nome of readdirSync(caminho)) soma(`${caminho}/${nome}`);
    };
    for (const rel of cfg.paths) soma(join(raiz, rel));
    expect(total).toBeLessThanOrEqual(cfg.maxBytes);
  });

  it('innerHTML nao cresce alem do ratchet e sem eval/document.write', () => {
    let ocorrencias = 0;
    for (const dir of ["src"]) {
      for (const arquivo of arquivos(
        join(raiz, dir),
        /\.(js|mjs|ts|tsx)$/)) {
        if (/\.test\.|__tests__/.test(arquivo)) continue;
        const codigo = readFileSync(arquivo, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        ocorrencias += (codigo.match(/\.innerHTML\s*=/g) || []).length;
        expect(codigo, arquivo).not.toMatch(/\beval\s*\(/);
        expect(codigo, arquivo).not.toContain('document.write');
        expect(codigo, arquivo).not.toContain('dangerouslySetInnerHTML');
      }
    }
    expect(ocorrencias).toBeLessThanOrEqual(0);
  });
});
