/**
 * HomeHub Shopping's Ask (2026-12-27): the answer to a question, from the trips kept on this phone (demo-home.ts),
 * in the language on screen. Questions about the trips are read by chat-read.ts; anything else is a "how do I…?"
 * (chat-help.ts), and what's neither says what it can answer, with questions to tap. Plain logic, no Angular, and
 * nothing leaves the phone.
 */
import { CATEGORY_NAME, locale, money, type Category } from '../features/shopping/shopping-logic';
import { listJoin, t, uiLang } from '../shared/ui-lang';
import { boughtOf, pricesOf, rhythmOf, sameKey, type DemoState, type DemoTrip, type Prices } from './demo-home';
import { HAN, findItem, fold, leftOver, period, readAsk, words, type Ask, type Known, type Period } from './chat-read';
import { kitchenView } from './demo-kitchen';
import { helpFor, type Reply } from './chat-help';
import { returnsView, untilText } from '../features/shopping/returns-logic';

export type { Reply } from './chat-help';
type Guess = (name: string) => Category | null;

const DAY_MS = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / DAY_MS);
/** Sentences one after another: a space between them, none in Chinese. */
const gap = () => (uiLang() === 'yue' || uiLang() === 'zh' ? '' : ' ');
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A thing's name inside an English sentence: "eggs", not "Eggs" as the list has it (as HomeHub's Chat says it). */
const inSentence = (name: string) => (uiLang() === 'en' && /^[A-Z][a-z]+(?:\s|$)/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);

/** "this month", "in November", "so far": a time as the answers say it. */
function periodWords(p: Period): string {
  switch (p.kind) {
    case 'today': return t('today|period');
    case 'yesterday': return t('yesterday|period');
    case 'this_week': return t('this week|period');
    case 'last_week': return t('last week|period');
    case 'this_month': return t('this month|period');
    case 'last_month': return t('last month|period');
    case 'this_year': return t('this year|period');
    case 'last_year': return t('last year|period');
    case 'ever': return t('so far|period');
    case 'month': {
      const [y, m] = p.from!.split('-').map(Number);
      return t('in {month}|period', { month: new Date(y, m - 1, 1).toLocaleDateString(locale(), { month: 'long' }) });
    }
  }
}

/** "today", "yesterday", "on Saturday", "on Dec 3": the day something was bought. */
function dayWords(day: string, today: string): string {
  const n = daysBetween(day, today);
  if (n <= 0) return t('today|day');
  if (n === 1) return t('yesterday|day');
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return t('on {day}|day', { day: n < 7 ? date.toLocaleDateString(locale(), { weekday: 'long' }) : date.toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) });
}

const tripsText = (n: number) => (n === 1 ? t('1 trip') : t('{n} trips', { n }));
const timesText = (n: number) => (n === 1 ? t('once|times') : t('{n} times|times', { n }));
const inPeriod = (trips: readonly DemoTrip[], p: Period) => trips.filter((x) => (p.from === null || x.day >= p.from) && x.day <= p.to);
const sum = (trips: readonly DemoTrip[]) => trips.reduce((a, x) => a + x.totalCents, 0);
const shopKey = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');

/** A price in the unit it's kept in: "$4.49", or "$0.65 per lb" for something weighed. */
const priceIn = (cents: number, p: Prices) => (p.basis === 'lb' ? `${money(cents)} ${t('per lb')}` : money(cents));
const usualText = (p: Prices) => (p.usual!.low === p.usual!.high ? priceIn(p.usual!.median, p) : t('{low} to {high}', { low: priceIn(p.usual!.low, p), high: priceIn(p.usual!.high, p) }));

/** The things and shops the trips name, for reading a question. */
export function knownOf(s: DemoState): Known {
  const items = new Map<string, string>(), stores = new Map<string, string>();
  for (const x of [...s.trips].sort((a, b) => b.day.localeCompare(a.day))) {
    if (x.store && !stores.has(shopKey(x.store))) stores.set(shopKey(x.store), x.store);
    for (const i of x.items) if (!items.has(sameKey(i.name))) items.set(sameKey(i.name), i.name);
  }
  return { items: [...items.values()], stores: [...stores.values()], listed: s.items.map((i) => i.name) };
}

/** The thing bought most often (with a price), and whether it's been bought at more than one shop: for questions to tap. */
function favourite(s: DemoState): { name: string; shops: number } | null {
  const by = new Map<string, { name: string; n: number; shops: Set<string> }>();
  for (const x of s.trips) if (x.kind === 'groceries') for (const i of x.items) {
    if (!i.priceCents) continue;
    const k = sameKey(i.name), e = by.get(k) ?? { name: i.name, n: 0, shops: new Set<string>() };
    e.n++; if (x.store) e.shops.add(shopKey(x.store)); by.set(k, e);
  }
  const best = [...by.values()].sort((a, b) => b.n - a.n || b.shops.size - a.shops.size)[0];
  return best ? { name: best.name, shops: best.shops.size } : null;
}

/** Questions to tap: about the trips when there are some, and how to use it. */
export function starterChips(s: DemoState): string[] {
  const out: string[] = [];
  if (s.trips.length) {
    out.push(t('How much did I spend this month?'));
    const fav = favourite(s);
    if (fav) {
      out.push(t('How much did {item} cost last time?', { item: inSentence(fav.name) }));
      if (fav.shops > 1) out.push(t('Where’s the best price for {item}?', { item: inSentence(fav.name) }));
    }
    if (s.trips.some((x) => x.kind === 'dining')) out.push(t('How much on eating out this month?'));
  }
  out.push(t('How do I scan a price tag?'), t('How do I keep my list safe?'));
  if (!s.trips.length) out.push(t('How does Shop mode work?'));
  return out.slice(0, 6);
}

/** Hello: what it can answer. */
export function hello(s: DemoState): Reply {
  return { text: t('Ask me about your shopping, or how to use HomeHub Shopping. I answer right here on your phone, and nothing is sent.'), chips: starterChips(s) };
}

/**
 * The answer to what was typed. Waits only for what's loaded on first use: the recipe book, for what to cook and
 * for a thing named in another language than the trips (雞蛋 for "Eggs", by the book's ingredient names).
 */
export async function answer(text: string, s: DemoState, today: string, guess: Guess): Promise<Reply> {
  const known = knownOf(s);
  let ask = readAsk(text, known, today);
  if (s.trips.length && (ask.q === 'unknown_item' || (ask.q === 'none' && !helpFor(text)))) {
    const said = ask.q === 'unknown_item' ? ask.said : leftOver(text);
    const item = said ? await otherLanguage(said, known.items) : null;
    if (item) ask = ask.q === 'none' ? { q: 'price', item } : readAsk(`${text} ${item}`, known, today);
  }
  if (ask.q === 'hello') return hello(s);
  if (ask.q === 'thanks') return { text: t('You’re welcome. Ask me anything else about your shopping.') };
  if (ask.q === 'list' || ask.q === 'on_list' || ask.q === 'add') return aboutList(ask, s);
  if (ask.q === 'kitchen' || ask.q === 'freezer') return aboutKitchen(ask.q, s, today, guess);
  if (ask.q === 'recipes') return whatToCook(s, today, guess);
  if (ask.q === 'returns' || ask.q === 'return_item') return aboutReturns(ask, s, today, guess);
  if (ask.q === 'none') {
    return helpFor(text) ?? { text: t('I didn’t understand that. I can answer questions like these:'), chips: starterChips(s), actions: [{ label: t('✉️ Ask us by email'), do: 'feedback' }] };
  }
  // "How much is a price tag?" isn't a thing's price: a "how do I…?" answers it, when one does.
  if (ask.q === 'unknown_item') { const help = helpFor(text); if (help) return help; }
  if (!s.trips.length) {
    return { text: t('There are no trips saved yet. After Done shopping, I can tell you what you spent and what things cost.'), actions: [{ label: t('Try with a sample list'), do: 'sample' }] };
  }
  return fromTrips(ask, s, today, guess);
}

function fromTrips(ask: Exclude<Ask, { q: 'hello' | 'thanks' | 'none' | 'list' | 'on_list' | 'add' | 'kitchen' | 'freezer' | 'recipes' | 'returns' | 'return_item' }>, s: DemoState, today: string, guess: Guess): Reply {
  switch (ask.q) {
    case 'spent': return spent(ask, s, today, guess);
    case 'dining': return dining(ask.period ?? period('this_month', today), s);
    case 'top_items': return topItems(ask.period ?? period('this_month', today), s);
    case 'tax': {
      const p = ask.period ?? period('this_month', today);
      const groceries = inPeriod(s.trips, p).filter((x) => x.kind === 'groceries');
      if (!groceries.length) return { text: t('No groceries were saved {period}.', { period: periodWords(p) }) };
      return { text: t('Tax on groceries came to {amount} {period}.', { amount: money(groceries.reduce((a, x) => a + (x.taxCents ?? 0), 0)), period: periodWords(p) }) };
    }
    case 'unknown_item': {
      const fav = favourite(s);
      if (ask.said) return { text: t('I don’t see “{item}” in your trips yet. Once a trip with it is saved, I can tell you its price.', { item: ask.said }), ...(fav ? { chips: [t('How much did {item} cost last time?', { item: inSentence(fav.name) })] } : {}) };
      return { text: t('Which thing? Ask with its name, like this:'), chips: fav ? [t('How much did {item} cost last time?', { item: inSentence(fav.name) })] : starterChips(s) };
    }
    default: return aboutItem(ask, s, today);
  }
}

/** Can still return (returns-logic.ts): what can still go back, or by when one thing can. */
function aboutReturns(ask: Extract<Ask, { q: 'returns' | 'return_item' }>, s: DemoState, today: string, guess: Guess): Reply {
  const v = returnsView(s.trips, s.returnDays ?? {}, today, guess);
  const open = [{ label: t('Open Spending'), do: 'tab:spending' as const }];
  const askFirst = v.ask ? t('First, tell me how long {store} gives for returns: Spending asks, at the top.', { store: v.ask }) : '';
  if (ask.q === 'return_item') {
    const key = sameKey(ask.item), l = v.items.find((x) => sameKey(x.name) === key);
    if (l) return { text: l.daysLeft <= 0 ? t('Today is the last day to return {item} to {store}.', { item: inSentence(l.name), store: l.store }) : t('{item} can go back to {store} {until}.', { item: capital(inSentence(l.name)), store: l.store, until: untilText(l) }), actions: open };
    const returned = s.trips.some((x) => x.items.some((i) => sameKey(i.name) === key && i.ret === 'returned'));
    return { text: [returned ? t('{item} is marked as returned.', { item: capital(inSentence(ask.item)) }) : t('{item} isn’t among the things that can still go back.', { item: capital(inSentence(ask.item)) }), askFirst].filter(Boolean).join(gap()), actions: open };
  }
  if (!v.items.length) {
    return { text: [t('Nothing bought recently can still go back, as far as I know. Things for the home, personal care and the like at $15 or more are counted, and anything ordered online.'), askFirst].filter(Boolean).join(gap()), ...(askFirst ? { actions: open } : {}) };
  }
  const lines = v.items.slice(0, 5).map((l) => t('{item} ({store}, {price}) {until}', { item: l.name, store: l.store, price: money(l.priceCents), until: untilText(l) }));
  const more = v.items.length > 5 ? (v.items.length === 6 ? t('and 1 more') : t('and {n} more', { n: v.items.length - 5 })) : '';
  return { text: [t('You can still return: {items}.', { items: lines.join(gap() ? '; ' : '；') }), more, askFirst].filter(Boolean).join(gap()), actions: open };
}

function spent(ask: Extract<Ask, { q: 'spent' }>, s: DemoState, today: string, guess: Guess): Reply {
  // A shop or a thing: since the first trip, unless a time is asked; the total or a kind: this month.
  if (ask.store) {
    const p = ask.period ?? period('ever', today);
    const at = inPeriod(s.trips, p).filter((x) => x.store && shopKey(x.store) === shopKey(ask.store!));
    if (!at.length) return { text: t('No trips to {store} were saved {period}.', { store: ask.store, period: periodWords(p) }) };
    return { text: t('{amount} at {store} {period}, {trips}.', { amount: money(sum(at)), store: ask.store, period: periodWords(p), trips: tripsText(at.length) }) };
  }
  if (ask.item) {
    const p = ask.period ?? period('ever', today);
    const key = sameKey(ask.item), item = inSentence(ask.item);
    const lines = inPeriod(s.trips, p).flatMap((x) => x.items.filter((i) => sameKey(i.name) === key && i.priceCents !== null));
    if (!lines.length) return { text: t('You didn’t buy {item} {period}.', { item, period: periodWords(p) }) };
    return { text: t('You spent {amount} on {item} {period}, {times}.', { amount: money(lines.reduce((a, i) => a + i.priceCents!, 0)), item, period: periodWords(p), times: timesText(lines.length) }) };
  }
  const p = ask.period ?? period('this_month', today);
  const all = inPeriod(s.trips, p), groceries = all.filter((x) => x.kind === 'groceries');
  if (ask.category) {
    const cents = groceries.flatMap((x) => x.items).filter((i) => i.priceCents !== null && (i.category ?? guess(i.name) ?? 'other') === ask.category).reduce((a, i) => a + i.priceCents!, 0);
    return { text: t('{kind}: {amount} {period}.', { kind: t(CATEGORY_NAME[ask.category]), amount: money(cents), period: periodWords(p) }), actions: [{ label: t('Open Spending'), do: 'tab:spending' }] };
  }
  const out = sum(all.filter((x) => x.kind === 'dining')), ordered = sum(all.filter((x) => x.kind === 'online'));
  const parts = [groceries.length
    ? t('You spent {amount} on groceries {period}, {trips}.', { amount: money(sum(groceries)), period: periodWords(p), trips: tripsText(groceries.length) })
    : t('No groceries were saved {period}.', { period: periodWords(p) })];
  if (out) parts.push(t('Eating out: {amount} more.', { amount: money(out) }));
  if (ordered) parts.push(t('Online orders: {amount} more.', { amount: money(ordered) }));
  return { text: parts.join(gap()), actions: [{ label: t('Open Spending'), do: 'tab:spending' }] };
}

function dining(p: Period, s: DemoState): Reply {
  const meals = inPeriod(s.trips, p).filter((x) => x.kind === 'dining');
  if (!meals.length) return { text: t('No meals out were saved {period}.', { period: periodWords(p) }) };
  const parts = [t('Eating out came to {amount} {period}, {meals}.', { amount: money(sum(meals)), period: periodWords(p), meals: meals.length === 1 ? t('1 meal') : t('{n} meals', { n: meals.length }) })];
  const tips = meals.reduce((a, x) => a + (x.tipCents ?? 0), 0);
  if (tips) parts.push(t('Tips: {amount}.', { amount: money(tips) }));
  const places = new Map<string, { store: string; cents: number }>();
  for (const x of meals) if (x.store) { const e = places.get(shopKey(x.store)) ?? { store: x.store, cents: 0 }; e.cents += x.totalCents; places.set(shopKey(x.store), e); }
  const top = [...places.values()].sort((a, b) => b.cents - a.cents);
  if (meals.length > 1 && top.length > 1) parts.push(t('Most at {store} ({amount}).', { store: top[0].store, amount: money(top[0].cents) }));
  return { text: parts.join(gap()) };
}

function topItems(p: Period, s: DemoState): Reply {
  const groceries = inPeriod(s.trips, p).filter((x) => x.kind === 'groceries');
  if (!groceries.length) return { text: t('No groceries were saved {period}.', { period: periodWords(p) }) };
  const by = new Map<string, { name: string; cents: number }>();
  for (const i of groceries.flatMap((x) => x.items)) {
    if (!i.priceCents || i.priceCents < 0) continue;
    const e = by.get(sameKey(i.name)) ?? { name: i.name, cents: 0 };
    e.cents += i.priceCents; by.set(sameKey(i.name), e);
  }
  if (!by.size) return { text: t('The trips {period} were saved with only their totals, so I can’t tell what they were spent on.', { period: periodWords(p) }) };
  const top = [...by.values()].sort((a, b) => b.cents - a.cents).slice(0, 3).map((e) => `${e.name} ${money(e.cents)}`);
  return { text: t('What you spent most on {period}: {items}.', { period: periodWords(p), items: listJoin(top) }) };
}

function aboutItem(ask: Extract<Ask, { q: 'price' | 'cheapest' | 'last' | 'trend' | 'good_price' }>, s: DemoState, today: string): Reply {
  const item = inSentence(ask.item), key = sameKey(ask.item);
  const bought = boughtOf(key, s.trips);
  const p = pricesOf(key, s.trips, today);
  const lastLine = (pr: Prices) => pr.last.store
    ? t('Last time, {item} cost {price} at {store}, {when}.', { item, price: priceIn(pr.last.value, pr), store: pr.last.store, when: dayWords(pr.last.day, today) })
    : t('Last time, {item} cost {price}, {when}.', { item, price: priceIn(pr.last.value, pr), when: dayWords(pr.last.day, today) });

  if (ask.q === 'last') {
    const last = bought[bought.length - 1];
    if (!last) return { text: t('{item} isn’t on a grocery trip saved here.', { item: capital(item) }) };
    const ago = daysBetween(last.day, today);
    const parts = [last.store
      ? t('You last bought {item} {when}, at {store}.', { item, when: dayWords(last.day, today), store: last.store })
      : t('You last bought {item} {when}.', { item, when: dayWords(last.day, today) })];
    if (ago > 7) parts.push(t('That’s {n} days ago.', { n: ago }));
    const r = rhythmOf(bought.map((b) => b.day), today);
    if (r?.steady) parts.push(t('You buy it about every {n} days.', { n: r.every }));
    return { text: parts.join(gap()) };
  }

  if (!p) {
    const last = bought[bought.length - 1];
    return { text: last ? t('You bought {item} {when}, but no price was saved for it.', { item, when: dayWords(last.day, today) }) : t('{item} isn’t on a grocery trip saved here.', { item: capital(item) }) };
  }
  const follow = (not?: 'cheapest' | 'last') => [
    ...(not !== 'cheapest' && p.stores.length > 1 ? [t('Where’s the best price for {item}?', { item })] : []),
    ...(not !== 'last' ? [t('When did I last buy {item}?', { item })] : []),
  ];

  switch (ask.q) {
    case 'price': {
      const parts = [lastLine(p)];
      if (p.usual) parts.push(t('It’s usually {price}.', { price: usualText(p) }));
      return { text: parts.join(gap()), chips: follow() };
    }
    case 'cheapest': {
      if (!p.stores.length) return { text: t('Your trips with {item} don’t say which shop.', { item }) };
      if (p.stores.length === 1) return { text: t('You’ve only bought {item} at {store}, usually {price}.', { item, store: p.stores[0].store, price: priceIn(p.stores[0].median, p) }) };
      const [best, ...rest] = p.stores;
      return {
        text: [t('Cheapest at {store}: usually {price}.', { store: best.store, price: priceIn(best.median, p) }),
          t('Then {shops}.', { shops: listJoin(rest.slice(0, 3).map((x) => `${x.store} ${priceIn(x.median, p)}`)) })].join(gap()),
        chips: follow('cheapest'),
      };
    }
    case 'trend': {
      if (!p.usual) return { text: [lastLine(p), t('There aren’t enough trips with {item} yet to tell: it takes three in six months.', { item })].join(gap()) };
      const r = p.last.value / p.usual.median - 1;
      const values = { item, last: priceIn(p.last.value, p), when: dayWords(p.last.day, today), usual: usualText(p) };
      return { text: r > 0.1 ? t('Yes: last time {item} cost {last}, {when}, more than the usual {usual}.', values)
        : r < -0.1 ? t('No, it’s down: last time {item} cost {last}, {when}, less than the usual {usual}.', values)
          : t('About the same: last time {item} cost {last}, {when}, and it’s usually {usual}.', values) };
    }
    case 'good_price': {
      const price = priceIn(ask.cents, p);
      if (!p.usual) return { text: [lastLine(p), t('After three trips with it, I can tell you if a price is good.')].join(gap()) };
      const values = { price, item, usual: usualText(p) };
      if (ask.cents < p.usual.low) return { text: t('Yes, {price} is a good price for {item}: it’s usually {usual}.', values) };
      if (ask.cents <= p.usual.high) return { text: t('{price} is about usual for {item} ({usual}).', values) };
      const best = p.stores[0];
      const parts = [t('{price} is more than usual for {item}: it’s usually {usual}.', values)];
      if (p.stores.length > 1 && best.median < ask.cents) parts.push(t('{store} is usually cheaper, at {price}.', { store: best.store, price: priceIn(best.median, p) }));
      return { text: parts.join(gap()) };
    }
  }
}

/** "Eggs" in the trips for 雞蛋 asked, or 雞蛋 for "eggs": by the recipe book's ingredient names in each language. */
async function otherLanguage(said: string, items: readonly string[]): Promise<string | null> {
  const { ingredientWords } = await import('./demo-recipes');
  const all = ingredientWords();
  const names = all.flatMap((w) => [w.en, w.yue, w.zh, w.vi]).filter(Boolean);
  const hit = findItem(said, names);
  if (!hit) return null;
  const w = all.find((x) => [x.en, x.yue, x.zh, x.vi].includes(hit))!;
  for (const n of [w.en, w.yue, w.zh, w.vi]) { const item = n && findItem(n, items); if (item) return item; }
  return null;
}

const more = (names: string[], most: number) => (names.length > most ? t('{list} and {n} more', { list: listJoin(names.slice(0, most)), n: names.length - most }) : listJoin(names));

function aboutList(ask: Extract<Ask, { q: 'list' | 'on_list' | 'add' }>, s: DemoState): Reply {
  const open = s.items.filter((i) => !i.ticked && !i.held), cart = s.items.filter((i) => i.ticked && !i.held);
  const openList = { label: t('Open the list'), do: 'tab:list' as const };
  if (ask.q === 'add') {
    const listed = new Set(s.items.map((i) => sameKey(i.name)));
    const fresh = ask.names.filter((n) => !listed.has(sameKey(n))), already = ask.names.filter((n) => listed.has(sameKey(n)));
    const said = already.length ? t('Already on your list: {items}.', { items: listJoin(already) }) : '';
    if (!fresh.length) return { text: said };
    return {
      text: [t('Add to your list: {items}?', { items: listJoin(fresh) }), said].filter(Boolean).join(gap()),
      actions: [{ label: fresh.length === 1 ? t('Add it') : t('Add {n}', { n: fresh.length }), do: 'add', names: fresh }],
    };
  }
  if (ask.q === 'on_list') {
    const key = sameKey(ask.item), item = inSentence(ask.item);
    const on = s.items.find((i) => sameKey(i.name) === key);
    if (on?.ticked) return { text: t('{item}: already in your cart.', { item: capital(item) }) };
    if (on) return { text: t('{item} is on your list.', { item: capital(item) }) };
    return { text: t('{item} isn’t on your list.', { item: capital(item) }), actions: [{ label: t('Add {name}', { name: ask.item }), do: 'add', names: [ask.item] }] };
  }
  if (!open.length && !cart.length) return { text: t('Your list is empty.'), actions: [openList] };
  const parts = [open.length
    ? (open.length === 1 ? t('1 thing to get: {items}.', { items: more(open.map((i) => i.name), 12) }) : t('{n} things to get: {items}.', { n: open.length, items: more(open.map((i) => i.name), 12) }))
    : t('Everything on your list is in the cart.')];
  if (open.length && cart.length) parts.push(t('{n} in the cart already.', { n: cart.length }));
  return { text: parts.join(gap()), actions: [openList] };
}

function aboutKitchen(q: 'kitchen' | 'freezer', s: DemoState, today: string, guess: Guess): Reply {
  const v = kitchenView(s, today, guess);
  const names = (things: typeof v.kitchen) => things.map((k) => (k.count > 1 ? `${k.name} ×${k.count}` : k.name));
  const open = { label: t('Open the Kitchen tab'), do: 'tab:kitchen' as const };
  if (q === 'freezer') {
    if (!v.freezer.length) return { text: t('Nothing in the freezer here. In the Kitchen tab, Freezer moves something there.'), actions: [open] };
    return { text: t('In the freezer: {items}.', { items: more(names(v.freezer), 10) }), actions: [open] };
  }
  if (!v.kitchen.length && !v.freezer.length) return { text: t('Nothing in the Kitchen tab yet. After Done shopping, the fresh food you bought shows there.'), actions: [open] };
  const parts = [];
  // Oldest first: what to use first.
  if (v.kitchen.length) parts.push(t('In the kitchen, oldest first: {items}.', { items: more(names([...v.kitchen].reverse()), 10) }));
  if (v.freezer.length) parts.push(t('In the freezer: {items}.', { items: more(names(v.freezer), 6) }));
  return { text: parts.join(gap()), actions: [open] };
}

/** What the recipe book can make with what's in the Kitchen tab, the most of it there first. */
async function whatToCook(s: DemoState, today: string, guess: Guess): Promise<Reply> {
  const v = kitchenView(s, today, guess);
  const home = [...v.kitchen, ...v.freezer].map((k) => k.name);
  const open = { label: t('Open Recipes'), do: 'tab:recipes' as const };
  if (!home.length) return { text: t('The Kitchen tab is empty, so I can’t tell what you have. Recipes has 88 dishes to look through.'), actions: [open] };
  const { recipeList } = await import('./demo-recipes');
  const lang = uiLang();
  const can = recipeList(s.items.map((i) => i.name), home).filter((r) => r.of > 0 && r.have > 0)
    .sort((a, b) => b.have / b.of - a.have / a.of || b.have - a.have).slice(0, 3);
  if (!can.length) return { text: t('Nothing in the recipe book uses what’s in your kitchen yet. Recipes has 88 dishes to look through.'), actions: [open] };
  const dishes = can.map((r) => t('{dish} ({have} of {n})', { dish: lang === 'es' || lang === 'en' ? r.names.en : r.names[lang], have: r.have, n: r.of }));
  return { text: t('With what’s in your kitchen, you could make: {dishes}.', { dishes: listJoin(dishes) }), actions: [open] };
}

/** Questions it answers, offered as one types (tryout-chat.component.ts): each is read back by chat-read.ts (chat.spec.ts). */
function catalog(): string[] {
  return [
    t('How much did I spend this month?'), t('How much did I spend last month?'), t('How much on eating out this month?'), t('What did I spend most on this month?'),
    t('What’s on my list?'), t('What can I still return?'), t('What’s in the kitchen?'), t('What’s in the freezer?'), t('What can I make for dinner?'),
    t('How do I scan a price tag?'), t('How do I keep my list safe?'), t('How does Shop mode work?'), t('How do I set a budget?'), t('How do I read a receipt?'),
    t('How do I add it to my Home Screen?'), t('How do I share my list?'), t('How do I delete a trip?'), t('Is it free?'), t('What is HomeHub Shopping?'), t('What is HomeHub?'),
  ];
}
function aboutThing(item: string): string[] {
  const i = inSentence(item);
  return [t('How much did {item} cost last time?', { item: i }), t('Where’s the best price for {item}?', { item: i }), t('When did I last buy {item}?', { item: i }),
    t('Has {item} gone up?', { item: i }), t('Is {item} on my list?', { item: i }), t('Add {item} to my list', { item: i })];
}

/** How well a question fits what's typed so far: each word typed is in it, the last one begun; 0 when it doesn't. */
function fits(typed: string, q: string): number {
  const f = fold(typed), g = fold(q);
  if (HAN.test(f)) {
    const chars = [...f.replace(/[\s?？!！。，,]/gu, '')];
    if (!chars.length) return 0;
    const hit = chars.filter((c) => g.includes(c)).length;
    return hit / chars.length >= 0.6 ? hit + (g.includes(f.replace(/[?？]/gu, '')) ? 5 : 0) : 0;
  }
  const tw = words(f), gw = words(g);
  if (!tw.length) return 0;
  const last = tw[tw.length - 1];
  const done = tw.slice(0, -1).filter((w) => gw.some((x) => x === w || x.startsWith(w))).length;
  if (done < tw.length - 1 - (tw.length >= 4 ? 1 : 0)) return 0;
  return gw.some((x) => x.startsWith(last)) ? done + 1 : 0;
}

/** Up to four questions it can answer that start like what's typed, with the visitor's own things in them. */
export function suggestFor(typed: string, s: DemoState): string[] {
  const f = fold(typed);
  if (!f || (!HAN.test(f) && f.length < 2)) return [];
  const { items } = knownOf(s);
  const typedWords = words(f).filter((w) => w.length >= 2);
  // Things the words typed begin (or, in Chinese, are in), else the one bought most.
  const named = items.filter((n) => { const k = fold(n); return HAN.test(k) ? f.includes(k) || (k.length >= 2 && k.includes(f.replace(/[?？\s]/gu, ''))) : typedWords.some((w) => words(k).some((x) => x.startsWith(w))); }).slice(0, 2);
  const fav = favourite(s)?.name;
  const things = named.length ? named : fav ? [fav] : [];
  const all = [...things.flatMap(aboutThing), ...catalog()];
  return all.map((q, i) => { const fit = fits(typed, q); return { q, i, score: fit && named.length && i < things.length * 6 ? fit + 2 : fit }; })
    .filter((x) => x.score > 0 && fold(x.q) !== f)
    .sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 4).map((x) => x.q);
}

/** Every question it offers, for chat.spec.ts. */
export function allSuggestions(s: DemoState): string[] {
  const fav = favourite(s)?.name;
  return [...(fav ? aboutThing(fav) : []), ...catalog()];
}
