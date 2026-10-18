# Rollback drill

A code rollback records the deploy id and returns no reversed migrations.

`packages/db/test/migration.test.ts` checks three steps:

1. Expand adds a column. A later code rollback leaves the column and its values in place.
2. Migrate backfills the new column. Contract cannot run until expand and migrate are recorded.
3. Contract drops the column. A later code rollback does not put the column back.
4. A failed statement leaves no ledger row and no partial table.

The same test copies a commitment, its salt ciphertext, the baseline sign-off, and the candidate finding. A new analysis row under another engine version does not change those bytes. Restoring the encrypted export yields the same comparison.
