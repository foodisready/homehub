/**
 * Everything HomeHub says, once, in English, Cantonese, Mandarin and Vietnamese (docs/MESSAGE_CATALOG_PLAN.md).
 * Templates and their placeholders: messages/say.ts. Each entry lists the values it takes (`params`); the
 * tests check every language uses only those, and that every entry has all four languages.
 *
 * One file per area beside this one. To add a message: add an entry to its area's file (or a new area,
 * imported here), then use it with say('area.thing', lang, {…}).
 */
import type { Entry } from './entry';
import { power } from './power';
import { doors } from './doors';
import { confirm } from './confirm';
import { music } from './music';
import { intercom } from './intercom';
import { thermostat } from './thermostat';
import { vacuum } from './vacuum';
import { status } from './status';
import { family } from './family';
import { weatherArea } from './weather';
import { statesArea } from './states';
import { setupArea } from './setup';
import { helpArea } from './help';
import { scenes } from './scenes';
import { voice } from './voice';
import { lyricsArea } from './lyrics';
import { shopping } from './shopping';
import { purchases } from './purchases';
import { body } from './body';
import { wellbeing } from './wellbeing';

/** Every message, by id. */
export const CATALOG = { ...power, ...doors, ...confirm, ...music, ...intercom, ...thermostat, ...vacuum, ...status, ...family, ...weatherArea, ...statesArea, ...setupArea, ...helpArea, ...scenes, ...voice, ...lyricsArea, ...shopping, ...purchases, ...body, ...wellbeing } as const;

export type MessageId = keyof typeof CATALOG;

/** The values a message takes, by name; never for one that takes none. */
export type ParamsOf<Id extends MessageId> = (typeof CATALOG)[Id] extends { params: readonly (infer P)[] } ? P & string : never;

/** All entries, for tests and the export to the voice bridge and the app. */
export const ENTRIES: Readonly<Record<string, Entry>> = CATALOG;
