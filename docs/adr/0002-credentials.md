# ADR 0002: Producer credentials on Midnight (issueCredential, revokeCredential)

- Date: 2026-12-08
- Decided by: team (task N2), implemented by M1

**Context:** Task N2 adds the first circuits that touch producer data: a GI issuer registers a
producer's credential, and can later revoke it. The credential must be provable later (deliveries,
batches) without revealing who the producer is. Design §6.2 gives the hashes; several details were
open: field encodings, who may revoke, repeat revocation, re-registration, and how the demo gets an
issuer.

**Decision:**

- **D1 Card fields** are exactly the §6.2 credCommit fields, in this order (struct `CredentialFields`
  in `contracts/origin/src/origin.compact`):

  | Field | Compact type | Encoding |
  |---|---|---|
  | producerCode | `Bytes<32>` | see D2 |
  | product | `Uint<8>` | see D2 |
  | districtId | `Uint<8>` | rulebook district id = bit position in `districtsMask`, must be 0..31 |
  | capacityG | `Uint<64>` | integer grams for the period, must be > 0 |
  | giEligible | `Boolean` | |
  | smallholder | `Boolean` | |
  | periodYear | `Uint<16>` | must equal the ledger's `currentYear` at issue time |
  | issuerKeyHash | `Bytes<32>` | `H('cop:issuer', issuerSecret)` of the issuing GI issuer |
  | growerPk | `Bytes<32>` | `H('cop:grower', growerSecret)` |

- **D2 Encodings.**
  - `product` is a small number: `0 = cinnamon`, `1 = pepper` (`PRODUCT_CODE` in
    `contracts/origin/src/commitments.ts`). Codes are never reordered; new products are appended.
  - `producerCode` is hashed off-chain into 32 bytes:
    `SHA-256(UTF-8("cop:pcode:" + producerCode))`, no trimming or case folding (validate upstream).
  - Hashes and commitments (`tag(s)` = Compact `pad(32, s)`: UTF-8 bytes, zero-padded to 32):

    ```
    issuerKeyHash  = persistentHash<Vector<2,Bytes<32>>>([tag("cop:issuer"), issuerSecret])
    growerPk       = persistentHash<Vector<2,Bytes<32>>>([tag("cop:grower"), growerSecret])
    credCommit     = persistentCommit<[Bytes<32>, CredentialFields]>([tag("cop:cred"), fields], salt)
    producerKey    = persistentHash<[Bytes<32>, Bytes<32>, Uint<16>]>([tag("cop:pkey"), producerCode, periodYear])
    totalCommit    = persistentCommit<[Bytes<32>, Bytes<32>, Uint<64>]>([tag("cop:tot"), producerKey, totalG], salt_t)
    revocationCode = persistentHash<Vector<2,Bytes<32>>>([tag("cop:rev"), credCommit])
    ```

    Salts are 32 random bytes from a CSPRNG. `commitments.ts` reproduces every value with
    `@midnight-ntwrk/compact-runtime` (`persistentHash`, `persistentCommit`) and is tested
    byte-for-byte against the contract's pure circuits.

- **D3 Only the issuing issuer may revoke.** `revokeCredential(revocationCode)` takes the credential
  opening as a witness, recomputes `credCommit`, and asserts that the opening's `issuerKeyHash`
  equals `H('cop:issuer', issuerSecret)` of the caller, who must still be in `issuerKeys`.
- **D4 No double revocation.** Revoking a code already in `revoked` is refused.
- **D5 No re-registration in the same year.** `issueCredential` refuses a `producerKey` already in
  `producerTotals`; revocation does not remove it, so a revoked producer can register again only
  in a later `periodYear`.
- **D6 Demo GI issuer.** `pnpm contract:deploy` registers one demo GI issuer. Its secret is
  generated into the git-ignored `secrets/demo-gi-issuer.hex` (mode 0600) on first deploy and
  reused afterwards; it is never printed or committed. Only its key hash goes into
  `contracts/origin/deployments/<network>.json`.
- **D7 The issuer's key hash is public in issue/revoke transactions.** `Set.member` places its
  argument in the public transcript, so the compiler requires `disclose()` on the caller's issuer
  key hash. Accepted: issuer key hashes are already public in `issuerKeys`, and issuers are public
  authorities also published on Cardano. Issuer identity is not on the private-data list.
- **Credential sanity checks.** `issueCredential` also requires `districtId < 32` (it is used as a
  bit position in `districtsMask`) and `capacityG > 0`.

**Role mapping (for later tasks):** admin, GI issuer, collector, grower and exporter each have their
own 32-byte secret, with key hashes tagged `cop:admin`, `cop:issuer`, `cop:collector`, `cop:grower`
(growerPk) and `cop:exporter`. The backend picks the secret matching the logged-in user's role
(demo role switcher, design §9.2) and puts only that secret, plus the call's openings and salts,
into call-scoped private state for one contract call, then clears it.

**Alternatives:**

- Hide which issuer acted by keeping issuer keys in a Merkle tree and proving membership with a
  path: rejected for the hackathon. It changes the N1 ledger, adds a path witness to every call,
  and hides little, since there are only a few public issuers.
- Encode `producerCode` as zero-padded UTF-8 instead of a hash: rejected, since it caps the length
  at 32 bytes and invites encoding mismatches. A hash has a fixed size.
- Allow any registered issuer to revoke: rejected (D3). Issuers are only accountable for their own
  credentials.
- Re-registration after revocation in the same year: rejected (D5). It would reset the producer's
  running total and let them exceed capacity.

**Consequences:**

- Assert messages: `UNREGISTERED_ISSUER` matches the shared reason code. The other messages
  (`issuer mismatch`, `credential commitment mismatch`, `wrong period`, `producer key mismatch`,
  `initial total mismatch`, `invalid credential`, `producer already registered`,
  `credentials full`, `not credential issuer`, `revocation code mismatch`, `already revoked`) are
  contract-internal. The MidnightAdapter (N3) maps them to `PROOF_FAILED` or to a pre-check code;
  no new shared codes.
- The backend (N3) imports `commitments.ts` to compute every public input and opening before a call.
  The `PRODUCT_CODE` mapping may later move into packages/shared in its own PR.
- `revokeCredential` does not prove the credential is in the tree. Revoking a commitment that was
  never issued is harmless, because only its own issuer can produce one.
- Privacy limit: producer codes are likely guessable (for example `CIN-GALLE-0001`). Anyone who
  guesses one can compute its `producerKey` and see when its `producerTotals` entry changes. The
  amounts stay hidden in `totalCommit`. This matches the pseudonymous `producerKey` of §6.2.
