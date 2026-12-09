// Simulator tests for recordDelivery (design §7.2, §7.4, §7.6, §15.3 A1/A5; ADR 0003).
import { beforeEach, describe, expect, it } from 'vitest';
import { pureCircuits } from '../managed/origin/contract/index.js';
import * as cm from '../src/commitments.js';
import type { OriginPrivateState } from '../src/witnesses.js';
import { OriginSimulator } from './simulator.js';

const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
const YEAR = 2026n;
const KG = 1_000n;

const ADMIN = { adminSecret: cm.randomSalt() };

/** What the backend holds for one producer: credential opening, grower secret and running total. */
type Producer = {
  fields: cm.CredentialFields;
  salt: Uint8Array;
  cc: Uint8Array;
  pk: Uint8Array;
  growerSecret: Uint8Array;
  totalG: bigint;
  totalSalt: Uint8Array;
};

/** One delivery's public inputs and the private state that proves it. */
type Call = { ps: OriginPrivateState; dc: Uint8Array; pk: Uint8Array; newTotalCommit: Uint8Array };

describe('recordDelivery (simulator)', () => {
  let sim: OriginSimulator;
  let issuer: Uint8Array;
  let collector: Uint8Array;
  /** credCommit leaves in insertion order, as the backend keeps them (leafIndex column). */
  let leaves: Uint8Array[];

  /** A producer's private records, without issuing the credential on the ledger. */
  function makeProducer(capacityG = 400n * KG, code = `CIN-GALLE-${leaves.length}`, periodYear = YEAR): Producer {
    const growerSecret = cm.randomSalt();
    const fields: cm.CredentialFields = {
      producerCode: cm.encodeProducerCode(code),
      product: cm.PRODUCT_CODE.cinnamon,
      districtId: 3n,
      capacityG,
      giEligible: true,
      smallholder: true,
      periodYear,
      issuerKeyHash: cm.issuerKeyHash(issuer),
      growerPk: cm.growerPk(growerSecret),
    };
    const salt = cm.randomSalt();
    const totalSalt = cm.randomSalt();
    const cc = cm.credCommit(fields, salt);
    const pk = cm.producerKey(fields.producerCode, periodYear);
    return { fields, salt, cc, pk, growerSecret, totalG: 0n, totalSalt };
  }

  async function issue(capacityG?: bigint): Promise<Producer> {
    const p = makeProducer(capacityG);
    await sim.call(
      'issueCredential',
      { issuerSecret: issuer, credential: p.fields, credentialSalt: p.salt, totalSalt: p.totalSalt },
      p.cc,
      p.pk,
      cm.totalCommit(p.pk, 0n, p.totalSalt),
    );
    leaves.push(p.cc);
    return p;
  }

  /** Builds a recordDelivery call exactly as the backend would; `o` overrides any private input. */
  function build(p: Producer, grams: bigint, o: Partial<OriginPrivateState> = {}, date = '2026-12-03'): Call {
    const ps: OriginPrivateState = {
      collectorSecret: collector,
      growerSecret: p.growerSecret,
      credential: p.fields,
      credentialSalt: p.salt,
      credentialPath: o.credentialPath ?? cm.credentialPath(leaves, leaves.findIndex((l) => hex(l) === hex(p.cc))),
      oldTotal: p.totalG,
      totalSalt: p.totalSalt,
      newTotalSalt: cm.randomSalt(),
      grams,
      dayNumber: cm.dayNumber(date),
      deliverySecret: cm.randomSalt(),
      ...o,
    };
    const dc = cm.deliveryCommit({
      deliverySecret: ps.deliverySecret!,
      producerKey: p.pk,
      credCommit: p.cc,
      grams: ps.grams!,
      dayNumber: ps.dayNumber!,
      collectorKeyHash: cm.collectorKeyHash(ps.collectorSecret!),
    });
    const newTotalCommit = cm.totalCommit(p.pk, ps.oldTotal! + ps.grams!, ps.newTotalSalt!);
    return { ps, dc, pk: p.pk, newTotalCommit };
  }

  const submit = (c: Call) => sim.call('recordDelivery', c.ps, c.dc, c.pk, c.newTotalCommit);

  /** Records a delivery and updates the producer's private running total, like the backend does. */
  async function record(p: Producer, grams: bigint): Promise<Call> {
    const c = build(p, grams);
    await submit(c);
    p.totalG += grams;
    p.totalSalt = c.ps.newTotalSalt!;
    return c;
  }

  /** Nothing changed: delivery count and the producer's total commitment as before. */
  function expectUnchanged(p: Producer, deliveries: bigint) {
    expect(sim.ledger.deliveries.firstFree()).toBe(deliveries);
    expect(hex(sim.ledger.producerTotals.lookup(p.pk))).toBe(hex(cm.totalCommit(p.pk, p.totalG, p.totalSalt)));
  }

  beforeEach(async () => {
    sim = await OriginSimulator.deploy(cm.adminKeyHash(ADMIN.adminSecret));
    await sim.call('setYear', ADMIN, YEAR);
    issuer = cm.randomSalt();
    collector = cm.randomSalt();
    leaves = [];
    await sim.call('registerIssuer', ADMIN, cm.issuerKeyHash(issuer));
    await sim.call('registerCollector', ADMIN, cm.collectorKeyHash(collector));
  });

  describe('success', () => {
    it('150 kg + 200 kg on 400 kg capacity: leaves inserted, counter updated', async () => {
      const p = await issue();
      const first = await record(p, 150n * KG);
      expect(sim.ledger.deliveries.firstFree()).toBe(1n);
      expect(hex(sim.ledger.producerTotals.lookup(p.pk))).toBe(hex(first.newTotalCommit));

      const second = await record(p, 200n * KG);
      const l = sim.ledger;
      expect(l.deliveries.firstFree()).toBe(2n);
      expect(l.deliveries.findPathForLeaf(first.dc)).toBeDefined();
      expect(l.deliveries.findPathForLeaf(second.dc)).toBeDefined();
      // Map.insert overwrites: still one entry for the producer, now Commit(350 kg).
      expect(l.producerTotals.size()).toBe(1n);
      expect(hex(l.producerTotals.lookup(p.pk))).toBe(hex(cm.totalCommit(p.pk, 350n * KG, p.totalSalt)));
    });

    it('fills capacity exactly (old + grams == capacityG)', async () => {
      const p = await issue();
      await record(p, 400n * KG);
      expectUnchanged(p, 1n);
    });

    it('one counter per producer across collectors (D8)', async () => {
      const other = cm.randomSalt();
      await sim.call('registerCollector', ADMIN, cm.collectorKeyHash(other));
      const p = await issue();
      await record(p, 300n * KG);
      const c = build(p, 150n * KG, { collectorSecret: other });
      await expect(submit(c)).rejects.toThrow(/CAPACITY_EXCEEDED/);
      const ok = build(p, 100n * KG, { collectorSecret: other });
      await submit(ok);
      expect(sim.ledger.deliveries.firstFree()).toBe(2n);
    });

    it('works for a producer that is not the last leaf (historic roots)', async () => {
      const a = await issue();
      await issue();
      await issue();
      await record(a, 10n * KG);
      // A path computed before later credentials were added is still accepted.
      const early = build(a, 5n * KG, { credentialPath: cm.credentialPath(leaves.slice(0, 1), 0) });
      await submit(early);
      expect(sim.ledger.deliveries.firstFree()).toBe(2n);
    });
  });

  describe('failures', () => {
    it('A1: producer at 330/400 kg cannot record 200 kg more', async () => {
      const p = await issue();
      await record(p, 330n * KG);
      await expect(submit(build(p, 200n * KG))).rejects.toThrow(/CAPACITY_EXCEEDED/);
      expectUnchanged(p, 1n);
    });

    it('grams = 0 is refused', async () => {
      const p = await issue();
      await expect(submit(build(p, 0n))).rejects.toThrow(/grams must be positive/);
      expectUnchanged(p, 0n);
    });

    it('wrong grower secret is refused', async () => {
      const p = await issue();
      await expect(submit(build(p, 10n * KG, { growerSecret: cm.randomSalt() }))).rejects.toThrow(/GROWER_NOT_CONFIRMED/);
      expectUnchanged(p, 0n);
    });

    it('A5: a revoked producer cannot record (D11)', async () => {
      const p = await issue();
      await record(p, 10n * KG);
      await sim.call(
        'revokeCredential',
        { issuerSecret: issuer, credential: p.fields, credentialSalt: p.salt },
        cm.revocationCode(p.cc),
      );
      await expect(submit(build(p, 10n * KG))).rejects.toThrow(/CREDENTIAL_REVOKED/);
      expectUnchanged(p, 1n);
    });

    it('unregistered collector is refused', async () => {
      const p = await issue();
      await expect(submit(build(p, 10n * KG, { collectorSecret: cm.randomSalt() }))).rejects.toThrow(/collector not registered/);
      expectUnchanged(p, 0n);
    });

    it('wrong old total (value) is refused', async () => {
      const p = await issue();
      await record(p, 300n * KG);
      // Claims 0 kg so far, which would allow 200 kg more.
      await expect(submit(build(p, 200n * KG, { oldTotal: 0n }))).rejects.toThrow(/old total mismatch/);
      expectUnchanged(p, 1n);
    });

    it('wrong old total (salt) is refused', async () => {
      const p = await issue();
      await expect(submit(build(p, 10n * KG, { totalSalt: cm.randomSalt() }))).rejects.toThrow(/old total mismatch/);
      expectUnchanged(p, 0n);
    });

    it('wrong new total is refused', async () => {
      const p = await issue();
      const c = build(p, 100n * KG);
      // Commits to a smaller total than old + grams.
      const cheat = { ...c, newTotalCommit: cm.totalCommit(p.pk, 1n * KG, c.ps.newTotalSalt!) };
      await expect(submit(cheat)).rejects.toThrow(/new total mismatch/);
      await expect(submit({ ...c, newTotalCommit: cm.randomSalt() })).rejects.toThrow(/new total mismatch/);
      expectUnchanged(p, 0n);
    });

    it('wrong year: credential of an older period is refused', async () => {
      const p = await issue();
      await sim.call('setYear', ADMIN, YEAR + 1n);
      await expect(submit(build(p, 10n * KG))).rejects.toThrow(/wrong period/);
      expectUnchanged(p, 0n);
    });

    it('producer not in the tree: a well-formed credential that was never issued', async () => {
      await issue();
      const ghost = makeProducer(400n * KG, 'CIN-GHOST-0001');
      // Its own path (as if it were leaf 1) leads to a root the contract never had.
      const c = build(ghost, 10n * KG, { credentialPath: cm.credentialPath([...leaves, ghost.cc], 1) });
      await expect(submit(c)).rejects.toThrow(/credential not in tree/);
      expect(sim.ledger.deliveries.firstFree()).toBe(0n);
    });

    it('producer not in the tree: a real path for another leaf is refused', async () => {
      const a = await issue();
      const b = await issue();
      const c = build(b, 10n * KG, { credentialPath: cm.credentialPath(leaves, 0) });
      await expect(submit(c)).rejects.toThrow(/credential path leaf mismatch/);
      expectUnchanged(a, 0n);
    });

    it('producerKey that does not match the opening is refused', async () => {
      const a = await issue();
      const b = await issue();
      const c = build(a, 10n * KG);
      await expect(submit({ ...c, pk: b.pk })).rejects.toThrow(/producer key mismatch/);
      expectUnchanged(a, 0n);
    });

    it('delivery commitment that does not recompute is refused', async () => {
      const p = await issue();
      const c = build(p, 10n * KG);
      await expect(submit({ ...c, dc: cm.randomSalt() })).rejects.toThrow(/delivery commitment mismatch/);
      // Same commitment but a different weight in the opening.
      await expect(submit({ ...c, ps: { ...c.ps, grams: 11n * KG }, newTotalCommit: cm.totalCommit(p.pk, 11n * KG, c.ps.newTotalSalt!) }))
        .rejects.toThrow(/delivery commitment mismatch/);
      expectUnchanged(p, 0n);
    });

    it('fails when a witness is missing from private state', async () => {
      const p = await issue();
      const c = build(p, 10n * KG);
      const { growerSecret: _omit, ...rest } = c.ps;
      await expect(submit({ ...c, ps: rest })).rejects.toThrow(/growerSecret not set/);
    });
  });

  describe('commitments.ts matches the contract', () => {
    it('deliveryCommit equals the pure circuit (random inputs)', () => {
      for (let i = 0; i < 25; i++) {
        const [s, pk, cc, ck] = [cm.randomSalt(), cm.randomSalt(), cm.randomSalt(), cm.randomSalt()];
        const grams = BigInt(i) * 98_765n + 1n;
        const day = BigInt(i * 2_600);
        expect(hex(cm.deliveryCommit({ deliverySecret: s, producerKey: pk, credCommit: cc, grams, dayNumber: day, collectorKeyHash: ck })))
          .toBe(hex(pureCircuits.deliveryCommit(s, pk, cc, grams, day, ck)));
      }
    });

    it('credentialPath equals the ledger path for every leaf', async () => {
      for (let i = 0; i < 5; i++) await issue();
      leaves.forEach((leaf, i) => {
        const ours = cm.credentialPath(leaves, i);
        const ledgers = sim.ledger.credentials.pathForLeaf(BigInt(i), leaf);
        expect(ours.leaf).toEqual(ledgers.leaf);
        expect(ours.path).toEqual(ledgers.path);
      });
    });

    it('deliveryPath equals the ledger path', async () => {
      const p = await issue();
      const a = await record(p, 1n * KG);
      const b = await record(p, 2n * KG);
      const dl = [a.dc, b.dc];
      expect(cm.deliveryPath(dl, 1).path).toEqual(sim.ledger.deliveries.pathForLeaf(1n, b.dc).path);
    });

    it('dayNumber counts UTC days since 2026-01-01 (D7)', () => {
      expect(cm.dayNumber('2026-01-01')).toBe(0n);
      expect(cm.dayNumber('2026-12-03')).toBe(336n);
      expect(cm.dayNumber('2027-01-01')).toBe(365n);
      expect(cm.dayNumber('2028-03-01')).toBe(790n); // 2028 is a leap year
      expect(() => cm.dayNumber('2025-12-31')).toThrow(/out of range/);
      expect(() => cm.dayNumber('2026-02-30')).toThrow(/not a calendar date/);
      expect(() => cm.dayNumber('03/12/2026')).toThrow(/YYYY-MM-DD/);
    });

    it('credentialPath rejects an index outside the leaves', () => {
      expect(() => cm.credentialPath([cm.randomSalt()], 1)).toThrow(/out of range/);
    });
  });
});
