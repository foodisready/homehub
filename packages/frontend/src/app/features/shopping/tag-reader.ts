import type { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { shrink } from './photo';
import { readPriceOnPhone } from './price-reader';
import type { ReadPrice } from './price-tag-text';
import { t } from '../../shared/ui-lang';

/**
 * A photo of a shelf tag or a scale's sticker, read: its price, and the thing's name when the tag gives one. Claude
 * reads it when HomeHub has it (the plan or the household's key) and can be reached; otherwise, or if asking fails
 * for no connection, the phone reads it itself (price-reader.ts). For Shop mode's 📷 on a row, and for scanning a
 * tag to add something that isn't on the list (scan-tag.component.ts). note: what's happening meanwhile.
 */
export async function readTagPhoto(file: File, o: { canRead: boolean; offline: boolean; http: HttpClient; note: (text: string) => void }): Promise<ReadPrice | { error: string }> {
  let p: { data: string; type: string };
  try { p = await shrink(file); } catch { return { error: t('The photo couldn’t be opened. Type the price instead.') }; }
  if (o.canRead && !o.offline) {
    try {
      return await firstValueFrom(o.http.post<ReadPrice>('/api/shopping/price-tag', { photo: { data: p.data, type: p.type } }));
    } catch (err) {
      const e = err as { status?: number; error?: { error?: string } };
      if (e?.status !== 0) return { error: e?.error?.error ?? t('The price couldn’t be read. Type it instead.') };
    }
  }
  o.note(t('Reading the price on this phone…'));
  try {
    const got = await readPriceOnPhone(`data:${p.type};base64,${p.data}`, (pr) => {
      if (pr < 1) o.note(t('Getting the price reader ready, the first time only… {n}%', { n: Math.round(pr * 100) }));
    });
    return got ?? { error: t('No price found in the photo. Try closer, with the price filling more of it, or type it.') };
  } catch {
    return { error: o.offline || !navigator.onLine
      ? t('The price reader isn’t on this phone yet: use 📷 once with a signal. Type the price for now.')
      : t('The price couldn’t be read. Type it instead.') };
  }
}
