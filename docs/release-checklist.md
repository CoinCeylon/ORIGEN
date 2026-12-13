# Release Checklist

Status is pending until a developer records the results from the intended release environment. Do not treat mock tests as real-chain verification.

## Automated checks

Run the package checks without a configured Postgres test URL; backend tests then use temporary in-memory PGlite:

```bash
pnpm install --frozen-lockfile
env -u TEST_DATABASE_URL pnpm test
pnpm typecheck
pnpm lint
pnpm ai:test
pnpm ai:lint
pnpm e2e
```

Record the run date and CI link before marking this section complete.

## Real-stack rehearsal

With the intended Midnight and Cardano Preprod backend, web app, synthetic demo configuration, and funded test wallets already prepared, run the real end-to-end suite five times. The changing `E2E_RUN_ID` keeps the synthetic producer and batch IDs distinct between runs.

```bash
for run in 1 2 3 4 5; do
  export E2E_RUN_ID="$(date +%s)"
  printf 'Real-stack rehearsal %s/5 (run id %s)\n' "$run" "$E2E_RUN_ID"
  pnpm e2e:real || exit 1
done
```

`pnpm e2e:real` requires the real backend and web app to be running. It writes synthetic records to the configured backend database and test networks. It exercises the end-to-end scenarios, not the individual A7–A16 attack cases; record those results separately in [security.md](security.md).

| Run | Result | Date / run ID | Notes |
|---|---|---|---|
| 1 | Pending |  |  |
| 2 | Pending |  |  |
| 3 | Pending |  |  |
| 4 | Pending |  |  |
| 5 | Pending |  |  |

## Demo reset and recording

- [ ] Rehearse the documented mock demo reset in [runbook.md](runbook.md).
- [ ] Record the complete synthetic-data flow on video and save a backup outside the repository.
- [ ] Confirm the recording contains no secrets, real personal data, or private key material.

The manual mock reset does not reset Cardano Preprod. Do not reset a shared database or chain environment for this checklist.

## Documentation and release handoff

- [ ] README, runbook, ADR index, `docs/ai-method.md`, and `docs/security.md` reviewed.
- [ ] Security table records each A1–A18 result as a pass or a written limitation.
- [ ] CI is green on `develop`, with one review completed.
- [ ] Developer completes the `develop` → `main` promotion and `v1.0` tag after the checks above are recorded.

No release result is pre-filled: CI, the real-stack rehearsals, video backup, and Git promotion must be completed by the developer.
