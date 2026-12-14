import { Rulebook } from '../rulebook';
import cinnamonV1 from './cinnamon.v1.json';
import pepperV1 from './pepper.v1.json';

/** Parsed at import time: a broken rulebook file fails fast. */
export const RULEBOOKS: Record<string, Rulebook> = {
  cinnamon: Rulebook.parse(cinnamonV1),
  pepper: Rulebook.parse(pepperV1),
};
