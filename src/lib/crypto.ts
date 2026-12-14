// Backup Guard — criptografia (motor compartilhado: demo web + Electron).
//
// AES-256-GCM com chave derivada da senha por PBKDF2-SHA-512 (600.000
// iterações, sal de 16 bytes). Nada de criptografia inventada: só as
// primitivas do WebCrypto (navegador) e do node:crypto (Electron), que
// implementam os mesmos algoritmos — o formato do cofre é idêntico nos
// dois lados e pode ser verificado de forma independente.
//
// Formato de um blob cifrado (em disco ou em memória):
//   [12 bytes IV aleatório][ciphertext + tag GCM de 16 bytes]
// A tag GCM é verificada na decifragem: qualquer bit adulterado (ou a
// senha errada) faz a decifragem FALHAR — nunca devolve dado corrompido
// como se estivesse certo (fail-closed, baseline A10/A30).

export const KDF_ITERATIONS = 600_000;
/** Teto de iterações aceito de um cabeçalho (anti-DoS na abertura). */
export const KDF_ITERATIONS_MAX = 2_000_000;
export const KDF_HASH = 'SHA-512';
export const SALT_BYTES = 16;
export const IV_BYTES = 12;
export const KEY_BITS = 256;

/** SubtleCrypto do ambiente (navegador ou Node ≥ 19). Falha alto se ausente. */
export function subtle(): SubtleCrypto {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || !cryptoObj.subtle) {
    throw new Error('WebCrypto indisponível neste ambiente — sem ele não há backup seguro.');
  }
  return cryptoObj.subtle;
}

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

export function newSalt(): Uint8Array {
  return randomBytes(SALT_BYTES);
}

/** Deriva a chave do cofre a partir da senha e do sal.
 * `iterations` vem do cabeçalho do cofre (auditoria 14/12: a web
 * ignorava o header e derivava sempre 600 mil — cofre futuro com mais
 * iterações não abriria na demo). Piso e teto são impostos aqui:
 * abaixo do piso é downgrade, acima do teto é DoS na abertura. */
export async function deriveKey(
  password: string,
  salt: Uint8Array,
  iterations: number = KDF_ITERATIONS,
): Promise<CryptoKey> {
  if (!Number.isInteger(iterations) || iterations < KDF_ITERATIONS || iterations > KDF_ITERATIONS_MAX) {
    throw new Error('Iterações do KDF inválidas no cabeçalho do cofre.');
  }
  if (typeof password !== 'string' || password.length < 12) {
    throw new Error('A senha do cofre precisa ter ao menos 12 caracteres.');
  }
  if (!(salt instanceof Uint8Array) || salt.length < SALT_BYTES) {
    throw new Error('Sal inválido: precisa ter ao menos 16 bytes.');
  }
  const base = await subtle().importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );
  return subtle().deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: KDF_HASH },
    base,
    { name: 'AES-GCM', length: KEY_BITS },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Cifra bytes: devolve IV + ciphertext com a tag GCM anexada. */
export async function encryptBytes(key: CryptoKey, plaintext: Uint8Array): Promise<Uint8Array> {
  const iv = randomBytes(IV_BYTES);
  const ciphertext = await subtle().encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, plaintext as BufferSource);
  const out = new Uint8Array(IV_BYTES + ciphertext.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(ciphertext), IV_BYTES);
  return out;
}

/**
 * Decifra bytes cifrados por {@link encryptBytes}.
 * Lança erro se a senha estiver errada ou se QUALQUER byte tiver sido
 * adulterado — a tag GCM não mente.
 */
export async function decryptBytes(key: CryptoKey, packed: Uint8Array): Promise<Uint8Array> {
  if (!(packed instanceof Uint8Array) || packed.length < IV_BYTES + 16) {
    throw new Error('Blob cifrado inválido: curto demais para conter IV + tag GCM.');
  }
  const iv = packed.slice(0, IV_BYTES);
  const ciphertext = packed.slice(IV_BYTES);
  const plaintext = await subtle().decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ciphertext as BufferSource,
  );
  return new Uint8Array(plaintext);
}

/** SHA-256 de bytes, em hexadecimal minúsculo. */
export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await subtle().digest('SHA-256', data as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function utf8Encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function utf8Decode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** Mede a força da senha do cofre (0–4) para o medidor da interface. */
export function passwordStrength(password: string): { score: number; label: string; tips: string[] } {
  const tips: string[] = [];
  let score = 0;
  if (password.length >= 12) score += 1;
  else tips.push('Use ao menos 12 caracteres.');
  if (password.length >= 16) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  else tips.push('Misture maiúsculas e minúsculas.');
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
  else tips.push('Inclua números e símbolos.');
  const labels = ['Muito fraca', 'Fraca', 'Razoável', 'Forte', 'Muito forte'];
  return { score, label: labels[score] ?? 'Fraca', tips };
}

/** Deriva a chave honrando os parâmetros do cabeçalho do cofre
 * (algo, iterações e sal) — o caminho que a demo web deve usar ao
 * abrir um cofre existente, em vez de assumir os padrões atuais. */
export async function deriveKeyFromHeader(
  password: string,
  header: { kdf: { algo: string; iterations: number; saltB64: string } },
): Promise<CryptoKey> {
  if (!header || !header.kdf || header.kdf.algo !== 'PBKDF2-SHA-512') {
    throw new Error('Cabeçalho do cofre inválido: algoritmo de KDF desconhecido.');
  }
  return deriveKey(password, fromBase64(header.kdf.saltB64), header.kdf.iterations);
}
