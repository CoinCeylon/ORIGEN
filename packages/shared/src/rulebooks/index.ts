import { Rulebook } from '../rulebook';
import cinnamonV1 from './cinnamon.v1.json';

/** Parsed at import time: a broken rulebook file fails fast. */
export const RULEBOOKS: Record<string, Rulebook> = {
  cinnamon: Rulebook.parse(cinnamonV1),
};
