// Simulator tests for issueCredential / revokeCredential (design §7.2, §7.6; ADR 0002).
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { pureCircuits } from '../managed/origin/contract/index.js';
import * as cm from '../src/commitments.js';
import type { OriginPrivateState } from '../src/witnesses.js';
import { OriginSimulator } from './simulator.js';

const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
const YEAR = 2026n;

const ADMIN_SECRET = cm.randomSalt();
const ADMIN = { adminSecret: ADMIN_SECRET };

/** Everything the backend would hold for one producer credential. */
type Issued = {
  fields: cm.CredentialFields;
  salt: Uint8Array;
  totalSalt: Uint8Array;
  cc: Uint8Array;
  pk: Uint8Array;
  init: Uint8Array;
};

function makeCredential(issuerSecret: Uint8Array, overrides: Partial<cm.CredentialFields> = {}, code = `CIN-GALLE-${Math.random()}`): Issued {
  const fields: cm.CredentialFields = {
    producerCode: cm.encodeProducerCode(code),
    product: cm.PRODUCT_CODE.cinnamon,
    districtId: 0n,
    capacityG: 500_000n,
    giEligible: true,
    smallholder: true,
    periodYear: YEAR,
    issuerKeyHash: cm.issuerKeyHash(issuerSecret),
    growerPk: cm.growerPk(cm.randomSalt()),
    ...overrides,
  };
  const salt = cm.randomSalt();
  const totalSalt = cm.randomSalt();
  const cc = cm.credCommit(fields, salt);
  const pk = cm.producerKey(fields.producerCode, fields.periodYear);
  return { fields, salt, totalSalt, cc, pk, init: cm.totalCommit(pk, 0n, totalSalt) };
}

const asIssuer = (issuerSecret: Uint8Array, c: Issued): OriginPrivateState => ({
  issuerSecret,
  credential: c.fields,
  credentialSalt: c.salt,
  totalSalt: c.totalSalt,
});

describe('credentials (simulator)', () => {
  let sim: OriginSimulator;
  let issuerA: Uint8Array;
  let issuerB: Uint8Array;

  const issue = (secret: Uint8Array, c: Issued, ps: OriginPrivateState = asIssuer(secret, c)) =>
    sim.call('issueCredential', ps, c.cc, c.pk, c.init);
  const revoke = (secret: Uint8Array, c: Issued, code = cm.revocationCode(c.cc)) =>
    sim.call('revokeCredential', asIssuer(secret, c), code);

  /** Asserts that nothing credential-related changed. */
  const expectUntouched = (leaves = 0n, totals = 0n, revoked = 0n) => {
    expect(sim.ledger.credentials.firstFree()).toBe(leaves);
    expect(sim.ledger.producerTotals.size()).toBe(totals);
    expect(sim.ledger.revoked.size()).toBe(revoked);
  };

  beforeEach(async () => {
    sim = await OriginSimulator.deploy(cm.adminKeyHash(ADMIN_SECRET));
    await sim.call('setYear', ADMIN, YEAR);
    issuerA = cm.randomSalt();
    issuerB = cm.randomSalt();
    await sim.call('registerIssuer', ADMIN, cm.issuerKeyHash(issuerA));
    await sim.call('registerIssuer', ADMIN, cm.issuerKeyHash(issuerB));
  });

  describe('issueCredential: success', () => {
    it('inserts the leaf and sets producerTotals[producerKey] = initTotalCommit', async () => {
      const c = makeCredential(issuerA);
      await issue(issuerA, c);
      const l = sim.ledger;
      expect(l.credentials.firstFree()).toBe(1n);
      expect(l.credentials.findPathForLeaf(c.cc)).toBeDefined();
      expect(hex(l.producerTotals.lookup(c.pk))).toBe(hex(c.init));
      expect(l.revoked.isEmpty()).toBe(true);
    });

    it('issues credentials for several producers', async () => {
      const cs = [makeCredential(issuerA), makeCredential(issuerA), makeCredential(issuerB)];
      for (const [i, c] of cs.entries()) await issue(i < 2 ? issuerA : issuerB, c);
      expectUntouched(3n, 3n);
    });
  });

  describe('issueCredential: failures', () => {
    it('unregistered issuer cannot issue (A6)', async () => {
      const fake = cm.randomSalt();
      const c = makeCredential(fake);
      await expect(issue(fake, c)).rejects.toThrow(/UNREGISTERED_ISSUER/);
      expectUntouched();
    });

    it('opening naming another issuer is refused', async () => {
      const c = makeCredential(issuerB); // fields say issuer B
      await expect(issue(issuerA, c)).rejects.toThrow(/issuer mismatch/);
      expectUntouched();
    });

    it('opening that does not match credCommit is refused (changed field)', async () => {
      const c = makeCredential(issuerA);
      const tampered = { ...asIssuer(issuerA, c), credential: { ...c.fields, capacityG: c.fields.capacityG + 1n } };
      await expect(issue(issuerA, c, tampered)).rejects.toThrow(/credential commitment mismatch/);
      expectUntouched();
    });

    it('opening that does not match credCommit is refused (wrong salt)', async () => {
      const c = makeCredential(issuerA);
      await expect(issue(issuerA, c, { ...asIssuer(issuerA, c), credentialSalt: cm.randomSalt() })).rejects.toThrow(
        /credential commitment mismatch/,
      );
      expectUntouched();
    });

    it('wrong periodYear is refused', async () => {
      const c = makeCredential(issuerA, { periodYear: YEAR + 1n });
      await expect(issue(issuerA, c)).rejects.toThrow(/wrong period/);
      expectUntouched();
    });

    it('producerKey that does not match the opening is refused', async () => {
      const c = makeCredential(issuerA);
      const other = cm.producerKey(cm.encodeProducerCode('SOMEONE-ELSE'), YEAR);
      await expect(sim.call('issueCredential', asIssuer(issuerA, c), c.cc, other, c.init)).rejects.toThrow(
        /producer key mismatch/,
      );
      expectUntouched();
    });

    it('non-zero starting total is refused', async () => {
      const c = makeCredential(issuerA);
      const nonZero = cm.totalCommit(c.pk, 1n, c.totalSalt);
      await expect(sim.call('issueCredential', asIssuer(issuerA, c), c.cc, c.pk, nonZero)).rejects.toThrow(
        /initial total mismatch/,
      );
      expectUntouched();
    });

    it('same producer twice in a year is refused', async () => {
      const code = 'CIN-GALLE-0001';
      await issue(issuerA, makeCredential(issuerA, {}, code));
      const again = makeCredential(issuerA, { capacityG: 1n }, code); // new salt, same producerKey
      await expect(issue(issuerA, again)).rejects.toThrow(/producer already registered/);
      expectUntouched(1n, 1n);
    });

    it('districtId outside the 32-bit mask is refused', async () => {
      const c = makeCredential(issuerA, { districtId: 32n });
      await expect(issue(issuerA, c)).rejects.toThrow(/invalid credential/);
      expectUntouched();
    });

    it('zero capacity is refused', async () => {
      const c = makeCredential(issuerA, { capacityG: 0n });
      await expect(issue(issuerA, c)).rejects.toThrow(/invalid credential/);
      expectUntouched();
    });

    it('fails when the opening is missing from private state', async () => {
      const c = makeCredential(issuerA);
      await expect(issue(issuerA, c, { issuerSecret: issuerA })).rejects.toThrow(/not set in private state/);
      expectUntouched();
    });
  });

  describe('revokeCredential', () => {
    let c: Issued;
    beforeEach(async () => {
      c = makeCredential(issuerA, {}, 'CIN-MATARA-0042');
      await issue(issuerA, c);
    });

    it('the issuing issuer revokes: code lands in revoked', async () => {
      await revoke(issuerA, c);
      expect(sim.ledger.revoked.member(cm.revocationCode(c.cc))).toBe(true);
      expectUntouched(1n, 1n, 1n);
    });

    it('a different registered issuer cannot revoke (D3)', async () => {
      await expect(revoke(issuerB, c)).rejects.toThrow(/not credential issuer/);
      expectUntouched(1n, 1n, 0n);
    });

    it('an unregistered issuer cannot revoke', async () => {
      await expect(revoke(cm.randomSalt(), c)).rejects.toThrow(/UNREGISTERED_ISSUER/);
      expectUntouched(1n, 1n, 0n);
    });

    it('a code that does not match the opening is refused', async () => {
      await expect(revoke(issuerA, c, cm.revocationCode(cm.randomSalt()))).rejects.toThrow(/revocation code mismatch/);
      expectUntouched(1n, 1n, 0n);
    });

    it('revoking twice is refused (D4)', async () => {
      await revoke(issuerA, c);
      await expect(revoke(issuerA, c)).rejects.toThrow(/already revoked/);
      expectUntouched(1n, 1n, 1n);
    });

    it('a revoked producer cannot be re-registered in the same year (D5)', async () => {
      await revoke(issuerA, c);
      const again = makeCredential(issuerA, {}, 'CIN-MATARA-0042');
      await expect(issue(issuerA, again)).rejects.toThrow(/producer already registered/);
      expectUntouched(1n, 1n, 1n);
    });

    it('a revoked producer can register next year (D5)', async () => {
      await revoke(issuerA, c);
      await sim.call('setYear', ADMIN, YEAR + 1n);
      const next = makeCredential(issuerA, { periodYear: YEAR + 1n }, 'CIN-MATARA-0042');
      await issue(issuerA, next);
      expect(hex(sim.ledger.producerTotals.lookup(next.pk))).toBe(hex(next.init));
      expectUntouched(2n, 2n, 1n);
    });
  });

  describe('commitments.ts matches the contract', () => {
    it('every helper equals its pure circuit (random inputs)', () => {
      for (let i = 0; i < 25; i++) {
        const s = cm.randomSalt();
        const c = makeCredential(s, {
          product: BigInt(i % 2),
          districtId: BigInt(i % 32),
          capacityG: BigInt(i) * 123_457n + 1n,
          giEligible: i % 2 === 0,
          smallholder: i % 3 === 0,
          periodYear: 2020n + BigInt(i),
        });
        expect(hex(cm.adminKeyHash(s))).toBe(hex(pureCircuits.adminKey(s)));
        expect(hex(cm.issuerKeyHash(s))).toBe(hex(pureCircuits.issuerKey(s)));
        expect(hex(cm.collectorKeyHash(s))).toBe(hex(pureCircuits.collectorKey(s)));
        expect(hex(cm.exporterKeyHash(s))).toBe(hex(pureCircuits.exporterKey(s)));
        expect(hex(cm.growerPk(s))).toBe(hex(pureCircuits.growerPk(s)));
        expect(hex(c.cc)).toBe(hex(pureCircuits.credCommit(c.fields, c.salt)));
        expect(hex(c.pk)).toBe(hex(pureCircuits.producerKey(c.fields.producerCode, c.fields.periodYear)));
        const total = BigInt(i) * 1_000n;
        expect(hex(cm.totalCommit(c.pk, total, c.totalSalt))).toBe(hex(pureCircuits.totalCommit(c.pk, total, c.totalSalt)));
        expect(hex(cm.revocationCode(c.cc))).toBe(hex(pureCircuits.revocationCode(c.cc)));
      }
    });

    it('stored ledger values equal the commitments.ts values', async () => {
      const c = makeCredential(issuerA);
      await issue(issuerA, c);
      await revoke(issuerA, c);
      const l = sim.ledger;
      expect(l.credentials.findPathForLeaf(cm.credCommit(c.fields, c.salt))).toBeDefined();
      expect(hex(l.producerTotals.lookup(cm.producerKey(c.fields.producerCode, YEAR)))).toBe(
        hex(cm.totalCommit(c.pk, 0n, c.totalSalt)),
      );
      expect(l.revoked.member(cm.revocationCode(c.cc))).toBe(true);
    });

    it('encodes producer codes and products as ADR 0002 D2 says', () => {
      const expected = createHash('sha256').update('cop:pcode:CIN-GALLE-0001').digest('hex');
      expect(hex(cm.encodeProducerCode('CIN-GALLE-0001'))).toBe(expected);
      expect(cm.PRODUCT_CODE).toEqual({ cinnamon: 0n, pepper: 1n });
      expect(() => cm.encodeProducerCode('')).toThrow();
    });

    it('hides the opening: same fields with different salts give different commitments', () => {
      const c = makeCredential(issuerA);
      expect(hex(cm.credCommit(c.fields, cm.randomSalt()))).not.toBe(hex(c.cc));
      expect(hex(cm.totalCommit(c.pk, 0n, cm.randomSalt()))).not.toBe(hex(c.init));
    });
  });
});
