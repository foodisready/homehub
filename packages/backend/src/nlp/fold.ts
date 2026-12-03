/**
 * How HomeHub compares names: shared by device and scene lookup (find-device.ts) and the Cantonese,
 * Mandarin and Vietnamese commands (native-commands.ts). Kept apart so neither imports the other for it.
 */

/** A name as HomeHub compares it: lower case, no possessive 's, no leading my or the. */
export const normalize = (name: string) =>
  name.toLowerCase().replace(/['’]s\b/g, '').replace(/[_-]+/g, ' ').trim().replace(/^(my|the)\s+/, '');

/**
 * Simplified characters that appear in home names, as the traditional ones nicknames are written in.
 * And 妳 (a feminine "you" in song titles) as 你: Spotify has Beyond's 真的愛妳, said as 真的愛你 (2026-12-03).
 */
const S2T: Record<string, string> = Object.fromEntries(
  [...'开開关關灯燈厅廳门門厨廚书書边邊头頭楼樓区區细細写寫办辦闭閉灭滅闩閂个個后後车車库庫阳陽卧臥风風电電视視机機热熱气氣饭飯园園帘簾间間儿兒画畫龙龍盏盞乐樂欢歡时時妳你'.matchAll(/(.)(.)/g)]
    .map(([, s, t]) => [s, t]),
);

/** Lower case, no accents (đ as d), traditional characters: "Đèn Bếp" and "den bep", 厨房灯 and 廚房燈, fold the same. */
export const fold = (text: string) =>
  normalize(text)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^\x00-\x7f]/g, (c) => S2T[c] ?? c)
    .replace(/\s+/g, ' ');
