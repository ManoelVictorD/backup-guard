// Prova dos fuses do Electron no binário EMPACOTADO (ESP-08): lê o
// fuse wire gravado no executável (sentinela do @electron/fuses) e
// reprova se qualquer fuse de segurança estiver fora do esperado,
// inclusive grantFileProtocolExtraPrivileges desligado (interface por
// protocolo próprio, nunca file://). Uso:
//   node scripts/verificar-fuses.mjs <caminho-do-executavel>
import { readFileSync } from 'node:fs';

const SENTINELA = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
// Ordem do wire (@electron/fuses): 0 runAsNode, 1 cookieEncryption,
// 2 nodeOptions, 3 nodeCliInspect, 4 asarIntegrity, 5 onlyLoadAppFromAsar,
// 6 v8Snapshot (removido), 7 grantFileProtocolExtraPrivileges.
const ESPERADO = { 0: '0', 1: '1', 2: '0', 3: '0', 4: '1', 5: '1', 7: '0' };
const NOMES = {
  0: 'runAsNode', 1: 'enableCookieEncryption',
  2: 'enableNodeOptionsEnvironmentVariable', 3: 'enableNodeCliInspectArguments',
  4: 'enableEmbeddedAsarIntegrityValidation', 5: 'onlyLoadAppFromAsar',
  7: 'grantFileProtocolExtraPrivileges',
};

const caminho = process.argv[2];
if (!caminho) { console.error('uso: verificar-fuses.mjs <executavel>'); process.exit(2); }
const binario = readFileSync(caminho);
const pos = binario.indexOf(SENTINELA);
if (pos === -1) { console.error('fuse wire nao encontrado no binario'); process.exit(1); }
const inicio = pos + SENTINELA.length;
const versao = binario[inicio];
const tamanho = binario[inicio + 1];
const wire = binario.subarray(inicio + 2, inicio + 2 + tamanho).toString('latin1');
console.log(`fuse wire v${versao}: ${wire.split('').join(',')}`);
let falhou = false;
for (const [indice, esperado] of Object.entries(ESPERADO)) {
  const atual = wire[Number(indice)];
  const ok = atual === esperado;
  console.log(`${ok ? 'OK ' : 'FALHA'} ${NOMES[indice]} = ${atual ?? '(ausente)'} (esperado ${esperado})`);
  if (!ok) falhou = true;
}
if (falhou) process.exit(1);
console.log('Fuses provados no binario empacotado.');
