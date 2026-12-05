/** Setting things up from Chat, and the list of what can be said (nlp/setup-tools.ts, nlp/command-list.ts). */
import type { Entry } from './entry';

export const setupArea = {
} as const satisfies Record<string, Entry>;
