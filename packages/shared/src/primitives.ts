import { z } from 'zod';

/** Weight in whole grams. Never floats near a proof or the database. */
export const Grams = z.number().int().nonnegative();
export type Grams = z.infer<typeof Grams>;

/** Percentage in basis points: 100 = 1%, 10_000 = 100%. */
export const BasisPoints = z.number().int().min(0).max(10_000);
export type BasisPoints = z.infer<typeof BasisPoints>;

/** 32 bytes as 64 lowercase hex chars (hashes, commitments, public keys). */
export const Hex32 = z.string().regex(/^[0-9a-f]{64}$/, 'expected 64 lowercase hex chars');
export type Hex32 = z.infer<typeof Hex32>;

/** ISO date, e.g. 2026-12-03. */
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
export type IsoDate = z.infer<typeof IsoDate>;

export const Product = z.enum(['cinnamon', 'pepper']);
export type Product = z.infer<typeof Product>;

export const Role = z.enum(['gi_issuer', 'cert_issuer', 'collector', 'exporter', 'admin']);
export type Role = z.infer<typeof Role>;

/** Simulated issuer roles (design §8.3): GI issuer, EDB-role mark issuer, SLSI-role inspection, Dept. of Export Agriculture. */
export const IssuerRole = z.enum(['gi', 'edb', 'slsi', 'dea']);
export type IssuerRole = z.infer<typeof IssuerRole>;
