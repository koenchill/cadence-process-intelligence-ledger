import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { openDatabase } from "./store.ts";

export const BACKUP_SCHEMA = "sqlite-backup/1";
export const BACKUP_ENCRYPTION = "aes-256-gcm";

/** Shown by the import dialog. A delete does not erase copies already exported. */
export const DELETED_DATA_BACKUP_NOTICE =
  "Deleted data stays in encrypted backups until those backups age out.";

export type EncryptedBackup = {
  schema: typeof BACKUP_SCHEMA;
  algorithm: typeof BACKUP_ENCRYPTION;
  backupId: string;
  ivHex: string;
  ciphertextHex: string;
};

export class BackupDecryptError extends Error {
  constructor() {
    super("backup ciphertext could not be decrypted");
    this.name = "BackupDecryptError";
  }
}

export type RestoreResult = {
  method: "encrypted-export-v1";
  /** Decrypt, write, and open. D1 Time Travel is a separate production path. */
  recoveryMs: number;
  productionPath: "d1-time-travel";
};

/**
 * Weekly export for the local SQLite file. Checkpoint, close, then encrypt the main file.
 * Production point-in-time recovery remains D1 Time Travel once that database exists.
 */
export function exportDatabaseFile(path: string, key: Buffer, backupId: string): EncryptedBackup {
  assertKey(key);
  assertBackupId(backupId);
  const db = openDatabase(path);
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
  return encrypt(readFileSync(path), key, backupId);
}

export function restoreDatabase(
  backup: EncryptedBackup,
  key: Buffer,
  backupId: string,
  destination: string,
): RestoreResult {
  assertKey(key);
  assertBackupId(backupId);
  if (existsSync(destination)) throw new Error("restore destination already exists");
  const started = performance.now();
  const bytes = decrypt(backup, key, backupId);
  writeFileSync(destination, bytes);
  const db = openDatabase(destination);
  db.close();
  return {
    method: "encrypted-export-v1",
    recoveryMs: performance.now() - started,
    productionPath: "d1-time-travel",
  };
}

function encrypt(bytes: Buffer, key: Buffer, backupId: string): EncryptedBackup {
  const iv = randomBytes(12);
  const cipher = createCipheriv(BACKUP_ENCRYPTION, key, iv);
  cipher.setAAD(Buffer.from(backupId, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
  return {
    schema: BACKUP_SCHEMA,
    algorithm: BACKUP_ENCRYPTION,
    backupId,
    ivHex: iv.toString("hex"),
    ciphertextHex: ciphertext.toString("hex"),
  };
}

function decrypt(backup: EncryptedBackup, key: Buffer, backupId: string): Buffer {
  if (backup.schema !== BACKUP_SCHEMA || backup.algorithm !== BACKUP_ENCRYPTION) throw new BackupDecryptError();
  if (backup.backupId !== backupId) throw new BackupDecryptError();
  try {
    const iv = Buffer.from(backup.ivHex, "hex");
    const payload = Buffer.from(backup.ciphertextHex, "hex");
    if (iv.length !== 12 || payload.length <= 16) throw new BackupDecryptError();
    const tag = payload.subarray(payload.length - 16);
    const body = payload.subarray(0, payload.length - 16);
    const decipher = createDecipheriv(BACKUP_ENCRYPTION, key, iv);
    decipher.setAAD(Buffer.from(backupId, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch (error) {
    if (error instanceof BackupDecryptError) throw error;
    throw new BackupDecryptError();
  }
}

function assertKey(key: Buffer): void {
  if (key.length !== 32) throw new TypeError("backup key must be 32 bytes");
}

function assertBackupId(backupId: string): void {
  if (backupId.trim() === "" || backupId.length > 128) throw new TypeError("backup id is required");
  if (/[\u0000-\u001f]/.test(backupId)) throw new TypeError("backup id cannot include control characters");
}
