// Backup Guard — cofre no desktop (processo main).
//
// Criação e abertura do cofre. O cabeçalho (vault.json) guarda o sal em
// claro e os parâmetros do KDF — sem segredo. A senha NUNCA é gravada em
// disco em claro:
// - durante a sessão, ela vive só na memória do processo main;
// - para o backup agendado (quando o app não está aberto com o cofre
//   desbloqueado), ela é guardada no chaveiro do sistema via
//   Electron safeStorage (DPAPI no Windows, Keychain no macOS, Secret
//   Service no Linux). Se o chaveiro não estiver disponível, o agendamento
//   fica indisponível e a interface avisa — nunca há fallback para
//   arquivo em claro (fail-closed).

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { newSalt, toBase64 } from '../src/lib/crypto';
import { BackupError, type VaultHeader } from '../src/lib/types';
import { vaultHeaderSchema } from '../src/lib/validate';
import { createPasswordVerifier, listVersions, readManifest, vaultPaths, verifyPassword } from './engine';

export interface VaultInfo {
  vaultId: string;
  name: string;
  createdAt: string;
  versions: number[];
  latestVersion: number | null;
}

/** Cria um cofre novo (pasta vazia ou inexistente). */
export function createVault(vaultDir: string, name: string, password: string): VaultHeader {
  if (typeof password !== 'string' || password.length < 12) {
    throw new BackupError('weak-password', 'A senha do cofre precisa ter ao menos 12 caracteres.');
  }
  if (typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 80) {
    throw new BackupError('invalid-name', 'O nome do cofre precisa ter entre 1 e 80 caracteres.');
  }
  mkdirSync(vaultDir, { recursive: true });
  const paths = vaultPaths(vaultDir);
  const entries = readdirSync(vaultDir);
  // Mensagem precisa sem reintroduzir check-then-act: a decisão usa a
  // listagem já lida (não um novo existsSync) e a escrita continua
  // exclusiva ('wx') — a 'wx' é a proteção real contra a corrida.
  if (entries.includes(basename(paths.header))) {
    throw new BackupError('vault-exists', 'Já existe um cofre nesta pasta.');
  }
  if (entries.length > 0) {
    throw new BackupError('dir-not-empty', 'A pasta do cofre precisa estar vazia.');
  }
  const header: VaultHeader = {
    format: 'backup-guard-vault/1',
    vaultId: randomUUID(),
    createdAt: new Date().toISOString(),
    kdf: { algo: 'PBKDF2-SHA-512', iterations: 600_000, saltB64: toBase64(newSalt()) },
    name: name.trim(),
  };
  // Verificador de senha desde a criação (auditoria 14/12): cofre vazio
  // prova a senha na abertura — erro de digitação não vira a senha.
  header.verifier = { algo: 'AES-256-GCM', dataB64: createPasswordVerifier(header, password) };
  mkdirSync(paths.manifestsDir, { recursive: true });
  mkdirSync(paths.objectsDir, { recursive: true });
  // Criação exclusiva ('wx'): o cabeçalho só é criado se ainda não existir —
  // sem check-then-act (TOCTOU, CWE-367, CodeQL js/file-system-race #6).
  // Se outro processo criar o arquivo entre as verificações e a escrita,
  // a escrita falha com EEXIST em vez de sobrescrever o cofre alheio.
  try {
    writeFileSync(paths.header, `${JSON.stringify(header, null, 2)}\n`, { encoding: 'utf-8', flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new BackupError('vault-exists', 'Já existe um cofre nesta pasta.');
    }
    throw err;
  }
  writeFileSync(paths.latest, JSON.stringify({ version: null }), 'utf-8');
  writeFileSync(
    join(vaultDir, 'LEIA-ME.txt'),
    'Backup Guard — cofre de backup criptografado.\n\n'
      + 'NÃO apague nem edite os arquivos desta pasta à mão: cada arquivo\n'
      + 'é cifrado com AES-256-GCM e qualquer alteração é detectada na\n'
      + 'verificação de integridade. Sem a senha do cofre, NINGUÉM — nem o\n'
      + 'autor do programa — consegue abrir este backup. Guarde a senha\n'
      + 'num gerenciador de senhas; se ela for perdida, o backup está\n'
      + 'perdido junto.\n',
    'utf-8',
  );
  return header;
}

/** Lê o cabeçalho de um cofre existente. */
export function openVault(vaultDir: string): VaultHeader {
  const paths = vaultPaths(vaultDir);
  if (!existsSync(paths.header)) {
    throw new BackupError('not-a-vault', 'Esta pasta não é um cofre do Backup Guard.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(paths.header, 'utf-8'));
  } catch {
    throw new BackupError('corrupt-header', 'Cabeçalho do cofre ilegível — o cofre pode estar corrompido.');
  }
  // Validação completa do cabeçalho (auditoria 12/12): kdf ausente, sal
  // curto ou iterações abaixo do piso são erro tratado, nunca TypeError
  // cru vazando ao renderer nem downgrade silencioso.
  const result = vaultHeaderSchema.safeParse(parsed);
  if (!result.success) {
    throw new BackupError('corrupt-header', 'Cabeçalho do cofre inválido — o cofre pode estar corrompido.');
  }
  const salt = Buffer.from(result.data.kdf.saltB64, 'base64');
  if (salt.length < 16) {
    throw new BackupError('corrupt-header', 'Cabeçalho do cofre inválido: sal curto demais.');
  }
  return result.data as VaultHeader;
}

/** Grava o cabeçalho de forma atômica (tmp exclusivo + rename). */
function writeHeaderAtomic(vaultDir: string, header: VaultHeader): void {
  const paths = vaultPaths(vaultDir);
  const tmp = `${paths.header}.tmp-${randomBytes(6).toString('hex')}`;
  writeFileSync(tmp, `${JSON.stringify(header, null, 2)}\n`, { encoding: 'utf-8', flag: 'wx' });
  renameSync(tmp, paths.header);
}

/**
 * Prova a senha na abertura e migra cofres antigos (auditoria 14/12).
 * - Com verificador: a senha tem que passar nele (mesmo com 0 versões).
 * - Sem verificador, com versões: a prova é decifrar o manifesto mais
 *   recente; provada, o cofre ganha verificador.
 * - Sem verificador e sem versões (legado vazio): não há o que provar —
 *   a senha digitada é aceita UMA vez e vira o verificador. Residual
 *   honesto: nessa primeira abertura pós-atualização, um erro de
 *   digitação ainda pode ser gravado; daí em diante, é provado.
 * Devolve o cabeçalho (possivelmente já com verificador).
 */
export function provePasswordAndMigrate(vaultDir: string, header: VaultHeader, password: string): VaultHeader {
  if (header.verifier) {
    if (!verifyPassword(header, password)) {
      throw new BackupError('wrong-password', 'Senha errada — o cofre não foi aberto.');
    }
    return header;
  }
  const versions = listVersions(vaultDir);
  if (versions.length > 0) {
    // Senha errada lança aqui e NENHUM verificador é gravado.
    readManifest(vaultDir, header, password, versions[versions.length - 1]);
  }
  const migrated: VaultHeader = {
    ...header,
    verifier: { algo: 'AES-256-GCM', dataB64: createPasswordVerifier(header, password) },
  };
  writeHeaderAtomic(vaultDir, migrated);
  return migrated;
}
