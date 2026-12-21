// Backup Guard — validação de entrada com Zod (baseline A9).
//
// Toda entrada que vem de fora — do renderer, de um arquivo do cofre, de
// um formulário — passa por estes schemas ANTES de ser usada. Entrada
// inválida é rejeitada com erro claro, nunca executada nem gravada.

import { z } from 'zod';
import { KDF_ITERATIONS } from './crypto';

export const vaultNameSchema = z
  .string()
  .trim()
  .min(1, 'Dê um nome ao cofre.')
  .max(80, 'O nome do cofre tem no máximo 80 caracteres.');

export const passwordSchema = z
  .string()
  .min(12, 'A senha do cofre precisa ter ao menos 12 caracteres.')
  .max(256, 'A senha do cofre tem no máximo 256 caracteres.')
  .refine((value) => !/^\s|\s$/.test(value), 'A senha não pode começar nem terminar com espaço.');

const hhmm = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido — use HH:MM, ex.: 02:00.');

export const scheduleSchema = z.object({
  frequency: z.enum(['daily', 'weekly', 'disabled']),
  time: hhmm,
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  enabled: z.boolean(),
  retention: z.number().int().min(1).max(365),
});

export const vaultHeaderSchema = z.object({
  format: z.literal('backup-guard-vault/1'),
  vaultId: z.string().uuid('Identificador do cofre inválido.'),
  createdAt: z.string().datetime('Data de criação inválida.'),
  kdf: z.object({
    algo: z.literal('PBKDF2-SHA-512'),
    iterations: z.number().int().min(KDF_ITERATIONS).max(2_000_000),
    saltB64: z.string().min(20).max(64),
  }),
  name: vaultNameSchema,
  verifier: z
    .object({
      algo: z.literal('AES-256-GCM'),
      // IV(12) + ciphertext + tag(16) em base64; teto folgado, sem lixo.
      dataB64: z.string().min(40).max(512).regex(/^[A-Za-z0-9+/]+={0,2}$/),
    })
    .optional(),
});

export const vaultConfigSchema = z.object({
  header: vaultHeaderSchema,
  sourceDir: z.string().min(1).max(4096),
  vaultDir: z.string().min(1).max(4096),
  schedule: scheduleSchema,
});

export const restoreRequestSchema = z.object({
  version: z.number().int().min(1),
  targetDir: z.string().min(1).max(4096),
  /** Se true, sobrescreve arquivos que já existem no destino. */
  overwrite: z.boolean(),
});

export const newVaultRequestSchema = z.object({
  name: vaultNameSchema,
  sourceDir: z.string().min(1).max(4096),
  vaultDir: z.string().min(1).max(4096),
  password: passwordSchema,
  passwordConfirm: z.string(),
}).refine((value) => value.password === value.passwordConfirm, {
  message: 'As senhas não conferem.',
  path: ['passwordConfirm'],
});

export type NewVaultRequest = z.infer<typeof newVaultRequestSchema>;
export type RestoreRequest = z.infer<typeof restoreRequestSchema>;

/** Abertura de cofre pelo IPC: caminho, senha e origem, com tetos. */
export const openVaultRequestSchema = z.object({
  vaultDir: z.string().min(1).max(4096),
  password: z.string().min(12).max(256),
  sourceDir: z.string().min(1).max(4096),
});

/** Restauracao pelo IPC: pedido + cofre de origem. */
export const restoreComCofreSchema = restoreRequestSchema.extend({
  vaultDir: z.string().min(1).max(4096),
});

/** Caminho de pasta pelo IPC, com teto. */
export const caminhoSchema = z.string().min(1).max(4096);

/** Numero de versao pelo IPC. */
export const versaoSchema = z.number().int().min(1);
