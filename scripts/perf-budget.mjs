// perf-budget.mjs — onda 6 (16/12/2026): orcamento de bytes da UI
// (scripts/perf-budget.json). Budget = medido +15% (ratchet);
// estouro = exit 1. Performance budget real no CI, nao mencao.
// 17/12/2026: testes (__tests__/*.test.*) fora da conta — nao sao
// entregues ao usuario; contar teste como UI punia cobertura nova.
// Teto re-baselineado MENOR (167727 -> 121539): ratchet apertado.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(raiz, 'scripts', 'perf-budget.json'), 'utf8'));
const ehTeste = (p) => p.includes('__tests__') || /\.(test|spec)\./.test(p);
function bytes(p) {
  if (ehTeste(p)) return 0;
  const st = statSync(p);
  if (st.isFile()) return st.size;
  return readdirSync(p).reduce((s, n) => s + bytes(join(p, n)), 0);
}
let total = 0;
for (const rel of cfg.paths) { const b = bytes(join(raiz, rel)); console.log(`${rel}: ${b} bytes`); total += b; }
console.log(`total ${total} bytes; budget ${cfg.maxBytes} bytes (${cfg.nota})`);
if (total > cfg.maxBytes) { console.error('PERF BUDGET ESTOURADO'); process.exit(1); }
console.log('OK: dentro do orcamento de performance.');
