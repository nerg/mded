// Client-side "zero-knowledge" cryptography.
//
// The server only ever stores ciphertext. Two independent secrets are
// derived from the user's password:
//   1. The password itself is sent once over TLS so the server can verify
//      it against an Argon2id hash (classic login authentication).
//   2. A "Master Key" (MK) is derived locally via PBKDF2-SHA256 and NEVER
//      leaves the browser. It is only used to wrap/unwrap a random
//      "Data Encryption Key" (DEK) that actually encrypts note contents.
//
// This means a compromised server (or DB leak) only exposes ciphertext and
// a wrapped DEK blob - both useless without the user's password.

const PBKDF2_ITERATIONS = 600_000; // OWASP 2023+ recommendation for PBKDF2-SHA256
const AES_KEY_LENGTH = 256;

export function randomHex(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return bufToHex(bytes.buffer);
}

export function bufToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function hexToBuf(hex: string): ArrayBuffer {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes.buffer;
}

export function bufToBase64(buf: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function base64ToBuf(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** Derives the local Master Key from the user's password. Never sent to the server. */
export async function deriveMasterKey(password: string, saltHex: string): Promise<CryptoKey> {
  const passwordKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: hexToBuf(saltHex),
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    passwordKey,
    { name: "AES-GCM", length: AES_KEY_LENGTH },
    false,
    ["encrypt", "decrypt"]
  );
}

/** Generates a brand new random Data Encryption Key used to encrypt notes. */
export async function generateDek(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: AES_KEY_LENGTH }, true, [
    "encrypt",
    "decrypt",
  ]);
}

/** Wraps (encrypts) the DEK with the Master Key so it can be safely stored server-side. */
export async function wrapDek(
  dek: CryptoKey,
  mk: CryptoKey
): Promise<{ wrappedDek: string; wrappedDekIv: string }> {
  const raw = await crypto.subtle.exportKey("raw", dek);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, mk, raw);
  return { wrappedDek: bufToBase64(ciphertext), wrappedDekIv: bufToHex(iv.buffer) };
}

/** Unwraps the DEK using the Master Key. Fails (throws) on wrong password. */
export async function unwrapDek(
  wrappedDek: string,
  wrappedDekIv: string,
  mk: CryptoKey
): Promise<CryptoKey> {
  const raw = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: hexToBuf(wrappedDekIv) },
    mk,
    base64ToBuf(wrappedDek)
  );
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM", length: AES_KEY_LENGTH }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export type NoteCategory = "private" | "work";
export const DEFAULT_NOTE_CATEGORY: NoteCategory = "private";

export interface NotePayload {
  title: string;
  content: string;
  category: NoteCategory;
  pinned?: boolean;
}

export async function encryptNote(
  dek: CryptoKey,
  payload: NotePayload
): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, dek, plaintext);
  return { ciphertext: bufToBase64(ciphertext), iv: bufToHex(iv.buffer) };
}

export async function decryptNote(
  dek: CryptoKey,
  ciphertext: string,
  iv: string
): Promise<NotePayload> {
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: hexToBuf(iv) },
    dek,
    base64ToBuf(ciphertext)
  );
  const { title, content, category = DEFAULT_NOTE_CATEGORY, pinned }: Omit<NotePayload, "category" | "pinned"> & {
    category?: unknown;
    pinned?: unknown;
  } = JSON.parse(new TextDecoder().decode(plaintext));
  if (category !== "private" && category !== "work") {
    throw new Error("Catégorie de note inconnue.");
  }
  return { title, content, category, pinned: pinned === true };
}

/** Finds the source of the title: the first level-1 heading, or first non-blank line. */
export function findTitleLine(content: string): { text: string; end: number } | null {
  const heading = /^#\s+(.+)$/m.exec(content);
  if (heading) return { text: heading[1], end: heading.index + heading[0].length };

  let start = 0;
  for (const line of content.split("\n")) {
    if (line.trim()) return { text: line, end: start + line.length };
    start += line.length + 1;
  }
  return null;
}

export function extractTitle(content: string): string {
  const title = findTitleLine(content);
  return title ? title.text.trim().slice(0, 200) : "Sans titre";
}
