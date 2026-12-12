/**
 * WebCrypto AES-GCM local storage protection & salted PBKDF2 offline verifier.
 * Protects sensitive financial snapshots stored in IndexedDB at rest without
 * ever storing plaintext passwords or server password hashes on the device.
 */

const KEY_LENGTH = 256;

export interface EncryptedEnvelope {
  encrypted: true;
  iv: string; // base64
  ciphertext: string; // base64
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isSubtleCryptoAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.crypto !== 'undefined' &&
    typeof window.crypto.subtle !== 'undefined'
  );
}

export async function generateDeviceAesKey(): Promise<CryptoKey | null> {
  if (!isSubtleCryptoAvailable()) return null;
  try {
    return await window.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: KEY_LENGTH },
      false, // Non-extractable device key stored inside IndexedDB
      ['encrypt', 'decrypt']
    );
  } catch {
    return null;
  }
}

export async function encryptPayload<T>(
  data: T,
  key: CryptoKey | null
): Promise<EncryptedEnvelope | T> {
  if (!key || !isSubtleCryptoAvailable()) {
    return data;
  }
  try {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(data));
    const cipherBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );
    return {
      encrypted: true,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    };
  } catch {
    return data;
  }
}

export async function decryptPayload<T>(
  raw: EncryptedEnvelope | T,
  key: CryptoKey | null
): Promise<T | null> {
  if (!raw) return null;
  const maybeEnv = raw as EncryptedEnvelope;
  if (typeof maybeEnv === 'object' && maybeEnv.encrypted === true && maybeEnv.ciphertext) {
    if (!key || !isSubtleCryptoAvailable()) return null;
    try {
      const iv = base64ToBytes(maybeEnv.iv);
      const cipherBytes = base64ToBytes(maybeEnv.ciphertext);
      const plainBuf = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        cipherBytes
      );
      const jsonStr = new TextDecoder().decode(plainBuf);
      return JSON.parse(jsonStr) as T;
    } catch {
      return null;
    }
  }
  return raw as T;
}

/**
 * Derive a salted PBKDF2 offline password verifier ONLY after successful server login,
 * allowing previously authenticated admins to unlock Admin Mode while offline without
 * storing plaintext passwords.
 */
export async function createOfflinePasswordVerifier(
  password: string
): Promise<{ salt: string; hash: string } | null> {
  if (!isSubtleCryptoAvailable()) return null;
  try {
    const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
    const salt = bytesToBase64(saltBytes);
    const hash = await derivePbkdf2(password, saltBytes);
    return { salt, hash };
  } catch {
    return null;
  }
}

export async function verifyOfflinePassword(
  password: string,
  saltBase64: string,
  expectedHash: string
): Promise<boolean> {
  if (!isSubtleCryptoAvailable() || !saltBase64 || !expectedHash) return false;
  try {
    const saltBytes = base64ToBytes(saltBase64);
    const hash = await derivePbkdf2(password, saltBytes);
    return hash === expectedHash;
  } catch {
    return false;
  }
}

async function derivePbkdf2(password: string, saltBytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 60000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToBase64(new Uint8Array(bits));
}
