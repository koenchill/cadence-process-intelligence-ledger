import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const SALT_ENCRYPTION = "aes-256-gcm";

export type EncryptedSalt = {
  algorithm: typeof SALT_ENCRYPTION;
  ivHex: string;
  ciphertextHex: string;
};

export class SaltDecryptError extends Error {
  constructor() {
    super("salt ciphertext could not be decrypted");
    this.name = "SaltDecryptError";
  }
}

export function commitmentAad(ownerId: string, scenarioId: string): string {
  return `${ownerId}\u001f${scenarioId}`;
}

export function encryptSalt(salt: Buffer, key: Buffer, aad: string): EncryptedSalt {
  assertKey(key);
  if (salt.length !== 32) throw new TypeError("salt must be 32 bytes");
  const iv = randomBytes(12);
  const cipher = createCipheriv(SALT_ENCRYPTION, key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(salt), cipher.final(), cipher.getAuthTag()]);
  return { algorithm: SALT_ENCRYPTION, ivHex: iv.toString("hex"), ciphertextHex: ciphertext.toString("hex") };
}

export function decryptSalt(encrypted: EncryptedSalt, key: Buffer, aad: string): Buffer {
  assertKey(key);
  if (encrypted.algorithm !== SALT_ENCRYPTION) throw new SaltDecryptError();
  try {
    const iv = Buffer.from(encrypted.ivHex, "hex");
    const payload = Buffer.from(encrypted.ciphertextHex, "hex");
    if (iv.length !== 12 || payload.length <= 16) throw new SaltDecryptError();
    const tag = payload.subarray(payload.length - 16);
    const body = payload.subarray(0, payload.length - 16);
    const decipher = createDecipheriv(SALT_ENCRYPTION, key, iv);
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch (error) {
    if (error instanceof SaltDecryptError) throw error;
    throw new SaltDecryptError();
  }
}

function assertKey(key: Buffer): void {
  if (key.length !== 32) throw new TypeError("application key must be 32 bytes");
}
