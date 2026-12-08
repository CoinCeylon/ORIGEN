// Simulator tests for the N1 admin circuits (design §7.2, §7.6).
import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { pureCircuits } from '../managed/origin/contract/index.js';
import { OriginSimulator } from './simulator.js';

const secret = (): Uint8Array => new Uint8Array(randomBytes(32));
const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');

const ADMIN_SECRET = secret();
const ADMIN = { adminSecret: ADMIN_SECRET };
const NOT_ADMIN = { adminSecret: secret() };

const ROLES = [
  { circuit: 'registerIssuer', set: 'issuerKeys', derive: pureCircuits.issuerKey },
  { circuit: 'registerCollector', set: 'collectorKeys', derive: pureCircuits.collectorKey },
  { circuit: 'registerExporter', set: 'exporterKeys', derive: pureCircuits.exporterKey },
] as const;

describe('origin contract (simulator)', () => {
  let sim: OriginSimulator;

  beforeEach(async () => {
    sim = await OriginSimulator.deploy(pureCircuits.adminKey(ADMIN_SECRET));
  });

  describe('constructor', () => {
    it('stores adminKeyHash and starts with empty state', () => {
      const l = sim.ledger;
      expect(hex(l.adminKeyHash)).toBe(hex(pureCircuits.adminKey(ADMIN_SECRET)));
      expect(l.currentYear).toBe(0n);
      expect(l.issuerKeys.isEmpty()).toBe(true);
      expect(l.collectorKeys.isEmpty()).toBe(true);
      expect(l.exporterKeys.isEmpty()).toBe(true);
      expect(l.revoked.isEmpty()).toBe(true);
      expect(l.spent.isEmpty()).toBe(true);
      expect(l.producerTotals.isEmpty()).toBe(true);
      expect(l.batches.isEmpty()).toBe(true);
      expect(l.credentials.firstFree()).toBe(0n);
      expect(l.deliveries.firstFree()).toBe(0n);
    });
  });

  describe('key derivation', () => {
    it('separates domains: the same secret gives a different hash per role', () => {
      const sk = secret();
      const hashes = [pureCircuits.adminKey, pureCircuits.issuerKey, pureCircuits.collectorKey, pureCircuits.exporterKey].map(
        (f) => hex(f(sk)),
      );
      expect(new Set(hashes).size).toBe(4);
    });

    it('is deterministic', () => {
      const sk = secret();
      expect(hex(pureCircuits.issuerKey(sk))).toBe(hex(pureCircuits.issuerKey(sk)));
    });
  });

  describe('setYear', () => {
    it('admin sets currentYear', async () => {
      await sim.call('setYear', ADMIN, 2026n);
      expect(sim.ledger.currentYear).toBe(2026n);
    });

    it('admin can change the year again (no monotonic rule)', async () => {
      await sim.call('setYear', ADMIN, 2026n);
      await sim.call('setYear', ADMIN, 2027n);
      expect(sim.ledger.currentYear).toBe(2027n);
      await sim.call('setYear', ADMIN, 2025n);
      expect(sim.ledger.currentYear).toBe(2025n);
    });

    it('non-admin cannot set the year', async () => {
      await sim.call('setYear', ADMIN, 2026n);
      await expect(sim.call('setYear', NOT_ADMIN, 2030n)).rejects.toThrow(/not admin/);
      expect(sim.ledger.currentYear).toBe(2026n);
    });

    it('fails when no admin secret is supplied', async () => {
      await expect(sim.call('setYear', {}, 2026n)).rejects.toThrow(/adminSecret not set/);
      expect(sim.ledger.currentYear).toBe(0n);
    });

    it('rejects an issuer secret in place of the admin secret', async () => {
      // A key registered under another role must not unlock admin circuits.
      const sk = secret();
      await sim.call('registerIssuer', ADMIN, pureCircuits.issuerKey(sk));
      await expect(sim.call('setYear', { adminSecret: sk }, 2030n)).rejects.toThrow(/not admin/);
    });
  });

  describe.each(ROLES)('$circuit', ({ circuit, set, derive }) => {
    it('admin registers a key hash into its own set only', async () => {
      const k = derive(secret());
      await sim.call(circuit, ADMIN, k);
      const l = sim.ledger;
      expect(l[set].member(k)).toBe(true);
      expect(l[set].size()).toBe(1n);
      const others = ROLES.filter((r) => r.set !== set).map((r) => l[r.set].size());
      expect(others).toEqual([0n, 0n]);
    });

    it('wrong admin secret fails and leaves the set unchanged', async () => {
      const k = derive(secret());
      await expect(sim.call(circuit, NOT_ADMIN, k)).rejects.toThrow(/not admin/);
      expect(sim.ledger[set].member(k)).toBe(false);
      expect(sim.ledger[set].isEmpty()).toBe(true);
    });

    it('registering the same key twice fails', async () => {
      const k = derive(secret());
      await sim.call(circuit, ADMIN, k);
      await expect(sim.call(circuit, ADMIN, k)).rejects.toThrow(/already registered/);
      expect(sim.ledger[set].size()).toBe(1n);
    });

    it('registers several distinct keys', async () => {
      const keys = [derive(secret()), derive(secret()), derive(secret())];
      for (const k of keys) await sim.call(circuit, ADMIN, k);
      expect(sim.ledger[set].size()).toBe(3n);
      for (const k of keys) expect(sim.ledger[set].member(k)).toBe(true);
    });
  });

  it('role sets are independent: one key hash can be registered under each role', async () => {
    const k = secret(); // raw 32 bytes, not tied to a role
    for (const { circuit } of ROLES) await sim.call(circuit, ADMIN, k);
    for (const { set } of ROLES) expect(sim.ledger[set].member(k)).toBe(true);
  });
});
