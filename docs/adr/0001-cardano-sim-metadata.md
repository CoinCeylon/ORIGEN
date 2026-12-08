# ADR 0001: Encode the simulation flag as Cardano metadata integer 1

- Date: 2026-12-08
- Decided by: F1 implementation

**Context:** Cardano transaction metadata does not support JSON booleans. Mesh rejects `sim: true` during metadata encoding.
**Decision:** Keep `sim: true` in the application record schema, encode it as integer `1` in Cardano metadata, and decode `1` back to `true` when reading records.
**Alternatives:** Drop the flag or encode it as text; both would depart further from the shared record schema.
**Consequences:** Chain explorers show `sim` as `1`; adapter callers continue to receive `sim: true`.
