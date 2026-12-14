// Testes do motor de criptografia (WebCrypto: PBKDF2 + AES-256-GCM).
import { describe, expect, it } from 'vitest';
import {
  decryptBytes,
  deriveKey,
  deriveKeyFromHeader,
  KDF_ITERATIONS,
  encryptBytes,
  fromBase64,
  newSalt,
  passwordStrength,
  sha256Hex,
  toBase64,
  utf8Decode,
  utf8Encode,
} from '../crypto';

const PASSWORD = 'SenhaForte-Teste-2026!';

async function keyFor(password = PASSWORD) {
  return deriveKey(password, newSalt());
}

describe('deriveKey (PBKDF2-SHA-512)', () => {
  it('deriva a mesma chave para a mesma senha e o mesmo sal', async () => {
    const salt = newSalt();
    const a = await deriveKey(PASSWORD, salt);
    const b = await deriveKey(PASSWORD, salt);
    const plain = utf8Encode('prova');
    const packedA = await encryptBytes(a, plain);
    // A chave B tem que decifrar o que a chave A cifrou.
    expect(utf8Decode(await decryptBytes(b, packedA))).toBe('prova');
  });

  it('sal diferente gera chave diferente (não decifra)', async () => {
    const a = await deriveKey(PASSWORD, newSalt());
    const b = await deriveKey(PASSWORD, newSalt());
    const packed = await encryptBytes(a, utf8Encode('segredo'));
    await expect(decryptBytes(b, packed)).rejects.toThrow();
  });

  it('recusa senha com menos de 12 caracteres', async () => {
    await expect(deriveKey('curta123', newSalt())).rejects.toThrow(/12 caracteres/);
  });

  it('recusa sal curto demais', async () => {
    await expect(deriveKey(PASSWORD, new Uint8Array(4))).rejects.toThrow(/Sal inválido/);
  });
});

describe('encryptBytes / decryptBytes (AES-256-GCM)', () => {
  it('cifra e decifra (round-trip) sem perder byte', async () => {
    const key = await keyFor();
    const plain = utf8Encode('Documento secreto: contrato 2026 — R$ 2.400,00');
    const packed = await encryptBytes(key, plain);
    expect(packed.length).toBeGreaterThan(plain.length);
    expect(utf8Decode(await decryptBytes(key, packed))).toBe('Documento secreto: contrato 2026 — R$ 2.400,00');
  });

  it('o mesmo texto cifrado duas vezes dá dois blobs diferentes (IV aleatório)', async () => {
    const key = await keyFor();
    const plain = utf8Encode('mesmo texto');
    const a = await encryptBytes(key, plain);
    const b = await encryptBytes(key, plain);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });

  it('senha errada não decifra (tag GCM falha)', async () => {
    const packed = await encryptBytes(await keyFor(), utf8Encode('segredo'));
    await expect(decryptBytes(await keyFor('OutraSenha-Forte-99!'), packed)).rejects.toThrow();
  });

  it('um único byte adulterado no ciphertext faz a decifragem falhar', async () => {
    const key = await keyFor();
    const packed = await encryptBytes(key, utf8Encode('não mexa em mim'));
    const tampered = new Uint8Array(packed);
    tampered[tampered.length - 1] ^= 0xff;
    await expect(decryptBytes(key, tampered)).rejects.toThrow();
  });

  it('um único byte adulterado no IV faz a decifragem falhar', async () => {
    const key = await keyFor();
    const packed = await encryptBytes(key, utf8Encode('não mexa em mim'));
    const tampered = new Uint8Array(packed);
    tampered[0] ^= 0x01;
    await expect(decryptBytes(key, tampered)).rejects.toThrow();
  });

  it('blob curto demais é recusado antes de decifrar', async () => {
    const key = await keyFor();
    await expect(decryptBytes(key, new Uint8Array(10))).rejects.toThrow(/curto demais/);
  });

  it('cifra e decifra bytes binários (não só texto)', async () => {
    const key = await keyFor();
    const plain = new Uint8Array(1024);
    for (let i = 0; i < plain.length; i += 1) plain[i] = i % 256;
    const roundTripped = await decryptBytes(key, await encryptBytes(key, plain));
    expect(Buffer.from(roundTripped).equals(Buffer.from(plain))).toBe(true);
  });
});

describe('sha256Hex', () => {
  it('confere o vetor conhecido do SHA-256 ("abc")', async () => {
    expect(await sha256Hex(utf8Encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('vazio tem hash conhecido', async () => {
    expect(await sha256Hex(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });
});

describe('base64', () => {
  it('round-trip preserva os bytes', () => {
    const bytes = new Uint8Array([0, 1, 127, 128, 255]);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });
});

describe('passwordStrength', () => {
  it('senha curta é muito fraca', () => {
    expect(passwordStrength('abc').score).toBeLessThanOrEqual(1);
  });

  it('senha longa, com maiúscula, número e símbolo é forte', () => {
    const { score, label } = passwordStrength('Tr4v4-Segura!2026');
    expect(score).toBeGreaterThanOrEqual(3);
    expect(label).toMatch(/forte/i);
  });
});

describe('auditoria 12/12 — arquivo vazio', () => {
  it('blob de 28 bytes (IV+tag) decifra para vazio', async () => {
    const key = await keyFor();
    const packed = await encryptBytes(key, new Uint8Array(0));
    expect(packed.length).toBe(28);
    expect(await decryptBytes(key, packed)).toEqual(new Uint8Array(0));
  });
});

describe('auditoria 14/12 — KDF web lê as iterações do cabeçalho', () => {
  it('iterações do header são honradas (chave difere da padrão)', async () => {
    const salt = newSalt();
    const header = {
      kdf: { algo: 'PBKDF2-SHA-512', iterations: KDF_ITERATIONS + 1, saltB64: toBase64(salt) },
    };
    const fromHeader = await deriveKeyFromHeader(PASSWORD, header);
    const standard = await deriveKey(PASSWORD, salt);
    const packed = await encryptBytes(fromHeader, utf8Encode('segredo'));
    await expect(decryptBytes(standard, packed)).rejects.toThrow();
    expect(utf8Decode(await decryptBytes(fromHeader, packed))).toBe('segredo');
  });

  it('header abaixo do piso ou acima do teto é recusado (sem downgrade/DoS)', async () => {
    const saltB64 = toBase64(newSalt());
    await expect(
      deriveKeyFromHeader(PASSWORD, { kdf: { algo: 'PBKDF2-SHA-512', iterations: 1_000, saltB64 } }),
    ).rejects.toThrow(/Iterações do KDF/);
    await expect(
      deriveKeyFromHeader(PASSWORD, { kdf: { algo: 'PBKDF2-SHA-512', iterations: 99_000_000, saltB64 } }),
    ).rejects.toThrow(/Iterações do KDF/);
    await expect(
      deriveKeyFromHeader(PASSWORD, { kdf: { algo: 'PBKDF2-SHA-1', iterations: KDF_ITERATIONS, saltB64 } }),
    ).rejects.toThrow(/algoritmo de KDF/);
  });
});
