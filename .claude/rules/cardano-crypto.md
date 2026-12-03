---
paths:
  - "packages/crypto/**"
  - "apps/backend/src/infrastructure/cardano/**"
---
# Crypto + Cardano rules (M2)
- Canonical JSON = RFC 8785 (JCS). Hashes SHA-256, signatures Ed25519 via @noble/*.
- Off-chain primitives and in-circuit hashes are never mixed.
- Cardano metadata under label 20261: every string <= 64 bytes (chunk longer values), fields v, t, sim on every record.
- One whitelisting function per record type; never spread DB rows into metadata.
