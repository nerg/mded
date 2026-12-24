import { z } from "zod";

// Password policy: long passphrases encouraged, min 12 chars.
// Real strength validation (zxcvbn-like) is also enforced client-side.
export const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(12).max(1024),
  mkSalt: z.string().regex(/^[0-9a-f]{32,64}$/i),
  wrappedDek: z.string().min(16),
  wrappedDekIv: z.string().regex(/^[0-9a-f]{24,32}$/i),
});

export const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(1024),
  totpCode: z.string().length(6).optional(),
});

export const noteUpsertSchema = z.object({
  id: z.string().uuid().optional(),
  ciphertext: z.string().min(1),
  iv: z.string().regex(/^[0-9a-f]{24,32}$/i),
  // false keeps updated_at unchanged (e.g. pinning a note isn't an edit).
  touch: z.boolean().optional(),
});
