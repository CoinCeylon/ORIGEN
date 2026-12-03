---
paths:
  - "contracts/**"
---
# Midnight contract rules (M1)
- Compact syntax, ledger ADTs and stdlib names must match the compiler pinned in docs/VERSIONS.md. Check the Compact reference; do not guess.
- Disclose only the public inputs listed in docs/design.md §7.2. Everything else stays private.
- Domain-separated hashes with "cop:" tags (design §6.2).
- Every circuit gets simulator tests for success and each failure case.
