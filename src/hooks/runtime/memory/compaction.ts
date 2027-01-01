import { BRAND, type Brand } from '../../../core/brand.js';
import { isRecord } from '../../../core/text.js';
import { readJsonState, type StateWrite, writeState } from '../state.js';

/** The state name of the counts under `<state dir>/local/` (ADR-0014). */
export const COMPACTION_STATE = 'compaction.json';

/** How many compactions on this computer kept the next step of the active feature, and how many lost it. */
export interface Compactions {
  readonly kept: number;
  readonly lost: number;
}

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

/** Reads the counts; a missing or damaged file counts as no compaction yet. */
export function readCompactions(projectDir: string, brand: Brand = BRAND): Compactions {
  const state = readJsonState(projectDir, COMPACTION_STATE, brand);
  const { kept, lost } = isRecord(state) ? state : {};
  return isCount(kept) && isCount(lost) ? { kept, lost } : { kept: 0, lost: 0 };
}

/** Counts one more compaction, by whether the next step survived it. */
export function countCompaction(projectDir: string, survived: boolean): StateWrite {
  const { kept, lost } = readCompactions(projectDir);
  const counts = survived ? { kept: kept + 1, lost } : { kept, lost: lost + 1 };
  const state = { at: new Date().toISOString(), survived, ...counts };
  return writeState(projectDir, COMPACTION_STATE, `${JSON.stringify(state)}\n`);
}
