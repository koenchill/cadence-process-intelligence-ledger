# Restore drill

The production point-in-time path is D1 Time Travel. This repository does not have a D1 database, so that drill is not claimed here.

The drill that runs in CI is the weekly encrypted export:

1. Checkpoint the SQLite file and encrypt it with AES-256-GCM. The key is supplied by the caller and is not stored. The backup id is bound as additional data.
2. Restore writes a new file, opens it, and returns `recoveryMs`.
3. `packages/db/test/backup.test.ts` fails unless that duration is finite and under 60 seconds, and unless a dataset deleted after the export is still present in the restored file.

Deleted data stays in encrypted backups until those backups age out. The import dialog must show that sentence.

`packages/db/test/migration.test.ts` also compares the restored commitment, salt ciphertext, sign-off, and finding with the bytes from before the export. A later analysis row is not part of that comparison.
