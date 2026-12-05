/**
 * The languages HomeHub speaks. To add one: write its pack beside these, add it here, and translate
 * the message catalog (the tests list what's missing). The order is the order they're listed in.
 */
import { en } from './en';
import { yue } from './yue';
import { zh } from './zh';
import { vi } from './vi';
import type { LanguagePack } from '../pack';

export const PACKS = { en, yue, zh, vi } as const satisfies Record<string, LanguagePack>;
