---
paths:
  - "apps/backend/**"
---
# Backend rules (M4)
- domain/ has no I/O and is unit-tested. application/ = use cases. infrastructure/ implements ports (OriginLedgerPort, PublicRegistryPort, AnomalyPort, KeyStorePort). api/ = routes + zod.
- zod on every input and on public outputs. Drizzle for DB; one migration per PR, never edit an applied migration.
- Proofs and chain confirmations are always async jobs (pg-boss); HTTP never waits on a proof.
- Every chain write has an idempotency key in ops.chain_txs.
- Repositories enforce partyId from the token; never rely on the UI for access control.
- pino logs redact secrets, salts, phones and opening fields.
