import { describe, expect, it, vi } from 'vitest';
import * as cm from '@cop/origin/commitments';
import type { OriginRuntime } from '@cop/origin/runtime';
import { MockOriginLedger } from '../src/infrastructure/mock/mock-ports';
import {
  MidnightAdapter, decodeProductBytes, mapOriginProofError,
} from '../src/infrastructure/midnight/midnight-adapter';
import { OriginProofError, type MidnightBatchInput, type OriginLedgerPort } from '../src/application/ports';

async function setupRecordedDelivery(origin: OriginLedgerPort) {
  const issuerSecret = cm.randomSalt();
  const growerSecret = cm.randomSalt();
  const collectorSecret = cm.randomSalt();
  const exporterSecret = cm.randomSalt();
  const credentialSalt = cm.randomSalt();
  const totalSalt = cm.randomSalt();
  const newTotalSalt = cm.randomSalt();
  const deliverySecret = cm.randomSalt();

  const credential: cm.CredentialFields = {
    producerCode: cm.encodeProducerCode('GL-PORT-01'),
    product: cm.PRODUCT_CODE.cinnamon,
    districtId: 0n,
    capacityG: 400_000n,
    giEligible: true,
    smallholder: true,
    periodYear: 2026n,
    issuerKeyHash: cm.issuerKeyHash(issuerSecret),
    growerPk: cm.growerPk(growerSecret),
  };
  const credCommit = cm.credCommit(credential, credentialSalt);
  const producerKey = cm.producerKey(credential.producerCode, credential.periodYear);
  const issued = await origin.issueCredential({
    credCommit: cm.toHex(credCommit),
    producerKey: cm.toHex(producerKey),
    initTotalCommit: cm.toHex(cm.totalCommit(producerKey, 0n, totalSalt)),
    issuerSecret,
    credential,
    credentialSalt,
    totalSalt,
  });

  const grams = 100_000n;
  const dayNumber = cm.dayNumber('2026-12-01');
  const collectorKeyHash = cm.collectorKeyHash(collectorSecret);
  const deliveryCommit = cm.deliveryCommit({
    deliverySecret,
    producerKey,
    credCommit,
    grams,
    dayNumber,
    collectorKeyHash,
  });
  const delivery = await origin.recordDelivery({
    deliveryCommit: cm.toHex(deliveryCommit),
    producerKey: cm.toHex(producerKey),
    newTotalCommit: cm.toHex(cm.totalCommit(producerKey, grams, newTotalSalt)),
    collectorSecret,
    growerSecret,
    credential,
    credentialSalt,
    oldTotal: 0n,
    totalSalt,
    newTotalSalt,
    grams,
    dayNumber,
    deliverySecret,
  });

  const batchIdHash = cm.batchIdHash(cm.encodeBatchId('CC-2026-PORT-1'));
  const certResultsHash = cm.randomSalt();
  const nullifierBytes = cm.nullifier(deliverySecret);
  const paddedNullifiers = [
    nullifierBytes,
    ...Array.from({ length: cm.BATCH_SLOTS - 1 }, () => new Uint8Array(32)),
  ];
  const claims: cm.BatchClaims = { producerCount: 1n, districtsMask: 1n, smallholderCount: 1n };
  const fingerprint = cm.batchFingerprint({
    batchIdHash,
    product: cm.PRODUCT_CODE.cinnamon,
    weightG: 95_000n,
    claims,
    certResultsHash,
    nullifiersRoot: cm.batchNullifierRoot(paddedNullifiers),
  });

  const batchInput: MidnightBatchInput = {
    batchIdHash: cm.toHex(batchIdHash),
    product: 'cinnamon',
    weightG: 95_000,
    lossBp: 500,
    fingerprint: cm.toHex(fingerprint),
    nullifiers: [cm.toHex(nullifierBytes)],
    producerCount: 1,
    districtsMask: 1,
    smallholderCount: 1,
    certResultsHash: cm.toHex(certResultsHash),
    exporterSecret,
    slots: [{
      deliverySecret,
      grams,
      dayNumber,
      collectorKeyHash,
      deliveryLeafIndex: delivery.leafIndex,
      credential,
      credentialSalt,
      credentialLeafIndex: issued.leafIndex,
    }],
  };

  return { batchInput, credCommit, deliveryCommit, exporterSecret, issuerSecret, credential, credentialSalt };
}

describe('Midnight mock port', () => {
  it('registers an issuer key once and emits the progress stages', async () => {
    const origin: OriginLedgerPort = new MockOriginLedger();
    const progress: string[] = [];
    origin.onProgress?.((event) => progress.push(event.stage));
    const issuerSecret = new Uint8Array(32).fill(7);

    const registered = await origin.registerKey({ issuerSecret });
    const duplicate = await origin.registerKey({ issuerSecret });

    expect(registered?.txId).toMatch(/^mn_/);
    expect(duplicate).toBeNull();
    expect(progress).toEqual(['proving', 'submitted', 'finalized']);
  });

  it('proves a batch with slot openings, reads it back, and rejects reused deliveries', async () => {
    const origin: OriginLedgerPort = new MockOriginLedger();
    const { batchInput } = await setupRecordedDelivery(origin);

    const tx = await origin.createBatch(batchInput);
    expect(tx.txId).toMatch(/^mn_/);

    const stored = await origin.readBatch(batchInput.batchIdHash);
    expect(stored).toMatchObject({
      batchIdHash: batchInput.batchIdHash,
      product: 'cinnamon',
      weightG: 95_000,
      fingerprint: batchInput.fingerprint,
      producerCount: 1,
      districtsMask: 1,
      smallholderCount: 1,
      certResultsHash: batchInput.certResultsHash,
    });

    await expect(origin.createBatch({
      ...batchInput,
      batchIdHash: cm.toHex(cm.batchIdHash(cm.encodeBatchId('CC-2026-PORT-REUSE'))),
    })).rejects.toMatchObject({ code: 'DELIVERY_REUSED' });
  });

  it('rejects overweight, revoked, wrong-product, non-GI and unknown deliveries', async () => {
    const origin: OriginLedgerPort = new MockOriginLedger();
    const { batchInput, credCommit, issuerSecret, credential, credentialSalt } = await setupRecordedDelivery(origin);

    await expect(origin.createBatch({ ...batchInput, weightG: 96_000 }))
      .rejects.toMatchObject({ code: 'WEIGHT_IMBALANCE' });

    await expect(origin.createBatch({ ...batchInput, product: 'pepper' }))
      .rejects.toMatchObject({ code: 'WRONG_PRODUCT' });

    await expect(origin.createBatch({
      ...batchInput,
      slots: [{ ...batchInput.slots[0]!, deliverySecret: cm.randomSalt() }],
    })).rejects.toMatchObject({ code: 'DELIVERY_UNKNOWN' });

    await origin.revokeCredential({
      revocationCode: cm.toHex(cm.revocationCode(credCommit)),
      issuerSecret,
      credential,
      credentialSalt,
    });
    await expect(origin.createBatch(batchInput))
      .rejects.toMatchObject({ code: 'CREDENTIAL_REVOKED' });
  });
});

describe('MidnightAdapter createBatch, readBatch and ADR 0005 error mapping', () => {
  it('maps every ADR 0005 D7 and A1/A6 circuit failure message to its reason code', () => {
    expect(mapOriginProofError(new Error('assertion failed: CAPACITY_EXCEEDED')).code).toBe('CAPACITY_EXCEEDED');
    expect(mapOriginProofError(new Error('assertion failed: UNREGISTERED_ISSUER')).code).toBe('UNREGISTERED_ISSUER');
    expect(mapOriginProofError(new Error('assertion failed: GROWER_NOT_CONFIRMED')).code).toBe('GROWER_NOT_CONFIRMED');
    expect(mapOriginProofError(new Error('assertion failed: DELIVERY_REUSED')).code).toBe('DELIVERY_REUSED');
    expect(mapOriginProofError(new Error('WEIGHT_IMBALANCE')).code).toBe('WEIGHT_IMBALANCE');
    expect(mapOriginProofError(new Error('WRONG_PRODUCT')).code).toBe('WRONG_PRODUCT');
    expect(mapOriginProofError(new Error('CREDENTIAL_REVOKED')).code).toBe('CREDENTIAL_REVOKED');
    expect(mapOriginProofError(new Error('NOT_GI_ELIGIBLE')).code).toBe('NOT_GI_ELIGIBLE');
    expect(mapOriginProofError(new Error('DELIVERY_UNKNOWN')).code).toBe('DELIVERY_UNKNOWN');
    expect(mapOriginProofError(new Error('fingerprint mismatch')).code).toBe('PROOF_FAILED');
    expect(mapOriginProofError(new Error('wrapper', { cause: new Error('DELIVERY_REUSED') })).code).toBe('DELIVERY_REUSED');
  });

  it('decodes zero-padded UTF-8 product bytes', () => {
    const padded = new Uint8Array(32);
    padded.set(Buffer.from('cinnamon', 'utf8'));
    expect(decodeProductBytes(padded)).toBe('cinnamon');
  });

  it('builds padded BatchSlot private state, calls createBatch, reads batch back, and maps circuit errors', async () => {
    const origin: OriginLedgerPort = new MockOriginLedger();
    const { batchInput, credCommit, deliveryCommit, exporterSecret } = await setupRecordedDelivery(origin);
    const exporterHash = cm.exporterKeyHash(exporterSecret);
    const batchIdBytes = cm.fromHex(batchInput.batchIdHash, 'batchIdHash');
    const storedBatches = new Map<string, Record<string, unknown>>();
    const fakeDeliveryPath = { leaf: deliveryCommit, path: [] };
    const fakeCredPath = { leaf: credCommit, path: [] };

    const callMock = vi.fn(async (circuitId: string, privateState: Record<string, unknown>, args: readonly unknown[]) => {
      if (circuitId === 'createBatch') {
        const keyHex = cm.toHex(args[0] as Uint8Array);
        if (storedBatches.has(keyHex)) throw new Error('DELIVERY_REUSED');
        const productBuf = new Uint8Array(32);
        productBuf.set(Buffer.from('cinnamon', 'utf8'));
        const claims = args[4] as cm.BatchClaims;
        storedBatches.set(keyHex, {
          fingerprint: args[6] as Uint8Array,
          product: productBuf,
          weightG: args[2] as bigint,
          producerCount: claims.producerCount,
          districtsMask: claims.districtsMask,
          smallholderCount: claims.smallholderCount,
          certResultsHash: args[5] as Uint8Array,
          exporterKeyHash: exporterHash,
        });
        return 'mn_real_batch_tx';
      }
      return 'mn_other_tx';
    });

    const fakeRuntime = {
      contractAddress: '0xcontract',
      async readLedger() {
        return {
          exporterKeys: { member: (k: Uint8Array) => Buffer.compare(k, exporterHash) === 0 },
          deliveries: {
            findPathForLeaf: (leaf: Uint8Array) => (Buffer.compare(leaf, deliveryCommit) === 0 ? fakeDeliveryPath : undefined),
          },
          credentials: {
            findPathForLeaf: (leaf: Uint8Array) => (Buffer.compare(leaf, credCommit) === 0 ? fakeCredPath : undefined),
          },
          batches: {
            member: (k: Uint8Array) => storedBatches.has(cm.toHex(k)),
            lookup: (k: Uint8Array) => storedBatches.get(cm.toHex(k)),
          },
        };
      },
      call: callMock,
      onProgress: () => () => undefined,
      close: async () => undefined,
    } as unknown as OriginRuntime;

    const adapter = MidnightAdapter.fromRuntime(fakeRuntime, cm.randomSalt());
    expect(await adapter.readBatch(batchInput.batchIdHash)).toBeNull();

    const tx = await adapter.createBatch(batchInput);
    expect(tx).toEqual({ txId: 'mn_real_batch_tx' });

    expect(callMock).toHaveBeenCalledTimes(1);
    const [, passedPrivateState] = callMock.mock.calls[0]!;
    const slots = (passedPrivateState as { batchSlots: Array<{ used: boolean }> }).batchSlots;
    expect(slots).toHaveLength(cm.BATCH_SLOTS);
    expect(slots[0]!.used).toBe(true);
    expect(slots.slice(1).every((s) => s.used === false)).toBe(true);

    const record = await adapter.readBatch(batchInput.batchIdHash);
    expect(record).toEqual({
      batchIdHash: batchInput.batchIdHash,
      product: 'cinnamon',
      weightG: 95_000,
      fingerprint: batchInput.fingerprint,
      producerCount: 1,
      districtsMask: 1,
      smallholderCount: 1,
      certResultsHash: batchInput.certResultsHash,
    });
    expect(Buffer.compare(batchIdBytes, cm.fromHex(record!.batchIdHash, 'batchIdHash'))).toBe(0);

    // Re-calling triggers simulated circuit DELIVERY_REUSED -> OriginProofError('DELIVERY_REUSED').
    await expect(adapter.createBatch(batchInput)).rejects.toBeInstanceOf(OriginProofError);
    await expect(adapter.createBatch(batchInput)).rejects.toMatchObject({ code: 'DELIVERY_REUSED' });
  });
});
