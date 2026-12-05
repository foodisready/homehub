/** What devices are doing, and temperatures indoors (nlp/state-question.ts, nlp/status.ts, nlp/indoor.ts). */
import type { Entry } from './entry';

export const statesArea = {
} as const satisfies Record<string, Entry>;
