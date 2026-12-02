#!/usr/bin/env node
/**
 * HomeHub's GitHub traffic, kept. GitHub shows a repository's views and clones for 14 days only, so this
 * runs daily (.github/workflows/traffic.yml), adds them to a history kept in a secret gist, and writes
 * that gist's dashboard: views, clones by others, where visitors came from, stars and forks.
 *
 * Clones count our own release builds: every build job checks the code out (about 20 per release). So
 * each day's checkouts by this repository's own GitHub Actions jobs are counted and taken off, leaving
 * an estimate of clones by others. Uniques are estimated the same way (each job runs on its own machine).
 *
 * Env:
 *   TRAFFIC_TOKEN    a token that can read the repository's traffic and Actions, and write gists
 *   REPO             owner/name (GITHUB_REPOSITORY in Actions)
 *   TRAFFIC_GIST_ID  the gist to keep it in (a secret in Actions: its id opens it); without one, the gist
 *                    with this repository's description is used, or a secret gist is made
 *   DRY_RUN=1        read GitHub and write the gist's files to ./traffic-out instead
 *
 * No packages: Node 20 or later.
 */
import { mkdir, writeFile } from 'node:fs/promises';

export const HISTORY_FILE = 'history.json';
export const DASHBOARD_FILE = 'dashboard.md';
const API = 'https://api.github.com';

// ── Pure parts, tested in collect.test.mjs ──────────────────────

/** The UTC day of an ISO time: "2026-12-02". */
export const dayOf = (iso) => iso.slice(0, 10);

/**
 * Checkouts by this repository's own jobs, per UTC day: a job with an actions/checkout step that ran.
 * `jobs`: GitHub's job objects ({ started_at, steps: [{ name, conclusion }] }).
 */
export function ourCheckoutsByDay(jobs) {
  const out = {};
  for (const j of jobs) {
    if (!j.started_at) continue;
    const checkedOut = (j.steps ?? []).some((s) => /actions\/checkout/i.test(s.name ?? '') && s.conclusion !== 'skipped' && s.conclusion !== null);
    if (!checkedOut) continue;
    const d = dayOf(j.started_at);
    out[d] = (out[d] ?? 0) + 1;
  }
  return out;
}

/**
 * The history with what GitHub shows now added: its last 14 days replace what was kept for those days
 * (today's count grows until the day ends); older days stay as they were.
 * `now`: { views, clones (GitHub's per-day lists), ours (ourCheckoutsByDay), referrers, paths, repo, at }.
 */
export function merge(history, now) {
  const days = { ...(history?.days ?? {}) };
  const touch = (d) => (days[d] = { ...(days[d] ?? {}) });
  for (const v of now.views) Object.assign(touch(dayOf(v.timestamp)), { views: v.count, visitors: v.uniques });
  for (const c of now.clones) Object.assign(touch(dayOf(c.timestamp)), { clones: c.count, cloners: c.uniques });
  // Our checkouts, for the days GitHub still shows, so each day is counted the same way.
  const shown = new Set([...now.views, ...now.clones].map((x) => dayOf(x.timestamp)));
  for (const [d, n] of Object.entries(now.ours)) if (shown.has(d) || days[d]) touch(d).ours = n;
  const today = dayOf(now.at);
  Object.assign(touch(today), { stars: now.repo.stars, forks: now.repo.forks, watchers: now.repo.watchers });
  return {
    repo: now.repo.name,
    updated: now.at,
    days: Object.fromEntries(Object.entries(days).sort(([a], [b]) => a.localeCompare(b))),
    referrers: now.referrers,
    paths: now.paths,
  };
}

/** A day's clones by others, estimated: GitHub's count less our own jobs' checkouts. */
export const othersClones = (d) => Math.max(0, (d.clones ?? 0) - (d.ours ?? 0));
export const othersCloners = (d) => Math.max(0, (d.cloners ?? 0) - (d.ours ?? 0));

/** The days from `from` to `to`, inclusive, as "YYYY-MM-DD". */
export function dayRange(from, to) {
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

function sum(days, list, f) {
  return list.reduce((n, d) => n + (days[d] ? f(days[d]) : 0), 0);
}

/** The gist's page: totals, charts of the last 30 days, the last 14 days by day, and where people came from. */
export function render(h) {
  const keys = Object.keys(h.days);
  const last = dayOf(h.updated);
  const first = keys[0] ?? last;
  const back = (n) => dayRange(new Date(Date.parse(`${last}T00:00:00Z`) - (n - 1) * 86_400_000).toISOString().slice(0, 10), last);
  const all = dayRange(first, last);
  const latest = [...keys].reverse().find((d) => h.days[d].stars !== undefined);
  const stars = latest ? h.days[latest] : {};
  const row = (label, list) => `| ${label} | ${sum(h.days, list, (d) => d.views ?? 0)} | ${sum(h.days, list, (d) => d.visitors ?? 0)} | ${sum(h.days, list, othersClones)} | ${sum(h.days, list, (d) => d.clones ?? 0)} |`;
  const d30 = back(30);
  const short = (d) => d.slice(5);
  const series = (f) => d30.map((d) => (h.days[d] ? f(h.days[d]) : 0)).join(', ');

  const lines = [
    `# ${h.repo} on GitHub`,
    '',
    `Updated ${h.updated.replace('T', ' ').slice(0, 16)} UTC, kept since ${first}. ★ ${stars.stars ?? 0} stars · ${stars.forks ?? 0} forks · ${stars.watchers ?? 0} watching.`,
    '',
    '| | Page views | Visitors (summed by day) | Clones by others (est.) | All clones |',
    '|---|---:|---:|---:|---:|',
    row('Last 7 days', back(7)),
    row('Last 30 days', d30),
    row(`Since ${first}`, all),
    '',
    '**Clones by others** is GitHub\'s clone count less the checkouts by this repository\'s own GitHub Actions jobs that day (release builds check the code out about 20 times each). Other automated clones, such as Dependabot\'s, still count, so treat it as an upper bound. Visitors are GitHub\'s unique visitors for each day, added up, so one person visiting on three days counts three times.',
    '',
    '## Page views, last 30 days',
    '',
    '```mermaid',
    'xychart-beta',
    `  x-axis [${d30.map(short).join(', ')}]`,
    '  y-axis "Views"',
    `  bar [${series((d) => d.views ?? 0)}]`,
    '```',
    '',
    '## Clones by others (est.), last 30 days',
    '',
    '```mermaid',
    'xychart-beta',
    `  x-axis [${d30.map(short).join(', ')}]`,
    '  y-axis "Clones"',
    `  bar [${series(othersClones)}]`,
    '```',
    '',
    '## Last 14 days',
    '',
    '| Day | Views | Visitors | Clones | Cloners | Our jobs\' checkouts | Clones by others (est.) |',
    '|---|---:|---:|---:|---:|---:|---:|',
    ...back(14).reverse().map((d) => {
      const x = h.days[d] ?? {};
      return `| ${d} | ${x.views ?? 0} | ${x.visitors ?? 0} | ${x.clones ?? 0} | ${x.cloners ?? 0} | ${x.ours ?? 0} | ${othersClones(x)} |`;
    }),
    '',
    '## Where visitors came from (GitHub\'s last 14 days)',
    '',
    ...(h.referrers?.length
      ? ['| Site | Views | Visitors |', '|---|---:|---:|', ...h.referrers.map((r) => `| ${r.referrer} | ${r.count} | ${r.uniques} |`)]
      : ['No other sites have sent visitors.']),
    '',
    '## Most viewed pages (GitHub\'s last 14 days)',
    '',
    ...(h.paths?.length
      ? ['| Page | Views | Visitors |', '|---|---:|---:|', ...h.paths.slice(0, 10).map((p) => `| ${p.title || p.path} | ${p.count} | ${p.uniques} |`)]
      : ['No page views.']),
    '',
    'Installs aren\'t counted here: HomeHub installs as container images, and GitHub doesn\'t report how often those are downloaded. See docs/TRAFFIC.md.',
    '',
  ];
  return lines.join('\n');
}

// ── Talking to GitHub ───────────────────────────────────────────

async function gh(token, path, init = {}) {
  let r;
  // GitHub's API answers 5xx now and then: try again, up to three times, a little later each time.
  for (let attempt = 1; ; attempt++) {
    r = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
      ...init,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'homehub-traffic', ...(init.headers ?? {}) },
    });
    if (r.status < 500 || attempt === 3) break;
    await new Promise((ok) => setTimeout(ok, attempt * 3000));
  }
  if (!r.ok) {
    const why = await r.text().catch(() => '');
    const hint = r.status === 403 || r.status === 404
      ? ' The token needs read access to the repository\'s Administration (traffic) and Actions, and read and write access to Gists. See docs/TRAFFIC.md.'
      : '';
    // Never the gist's id, even in an error: it opens the gist, and the Actions log is public.
    throw new Error(`GitHub ${init.method ?? 'GET'} ${path.replace(/gists\/[^/?]+/, 'gists/…')}: ${r.status} ${why.slice(0, 200).replace(/[0-9a-f]{20,}/g, '…')}${hint}`);
  }
  return r.status === 204 ? null : r.json();
}

/** Every job of every run of this repository's workflows from `since` (a day), all attempts. */
async function jobsSince(token, repo, since) {
  const runs = [];
  for (let page = 1; page <= 20; page++) {
    const r = await gh(token, `/repos/${repo}/actions/runs?per_page=100&page=${page}&created=%3E%3D${since}`);
    runs.push(...r.workflow_runs);
    if (r.workflow_runs.length < 100) break;
  }
  const jobs = [];
  // Eight runs at a time: a day of releases is over a hundred runs, too slow one after another.
  const queue = [...runs];
  const worker = async () => {
    for (let run = queue.shift(); run; run = queue.shift()) await jobsOf(run);
  };
  const jobsOf = async (run) => {
    try {
      for (let page = 1; page <= 5; page++) {
        const r = await gh(token, `/repos/${repo}/actions/runs/${run.id}/jobs?filter=all&per_page=100&page=${page}`);
        jobs.push(...r.jobs);
        if (r.jobs.length < 100) break;
      }
    } catch (err) {
      // One run GitHub can't list right now: its checkouts go uncounted today, and tomorrow's run counts them.
      console.warn(`::warning::Couldn't list the jobs of run ${run.id}: ${err.message}`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return jobs;
}

async function main() {
  const token = process.env.TRAFFIC_TOKEN;
  const repo = process.env.REPO ?? process.env.GITHUB_REPOSITORY;
  const dry = process.env.DRY_RUN === '1';
  let gistId = process.env.TRAFFIC_GIST_ID?.trim() || null;
  if (!token) throw new Error('TRAFFIC_TOKEN isn\'t set. Add it as a repository secret: see docs/TRAFFIC.md.');
  if (!repo) throw new Error('REPO isn\'t set (owner/name).');

  const at = new Date().toISOString();
  const since = new Date(Date.now() - 15 * 86_400_000).toISOString().slice(0, 10);
  const [views, clones, referrers, paths, info, jobs] = await Promise.all([
    gh(token, `/repos/${repo}/traffic/views?per=day`),
    gh(token, `/repos/${repo}/traffic/clones?per=day`),
    gh(token, `/repos/${repo}/traffic/popular/referrers`),
    gh(token, `/repos/${repo}/traffic/popular/paths`),
    gh(token, `/repos/${repo}`),
    jobsSince(token, repo, since),
  ]);

  // Not saved as TRAFFIC_GIST_ID yet: the gist an earlier run made, by its description, rather than another.
  const description = `${repo} GitHub traffic (HomeHub)`;
  if (!gistId && !dry) {
    const mine = await gh(token, '/gists?per_page=100');
    gistId = mine.find((g) => g.description === description)?.id ?? null;
  }
  let history = null;
  if (gistId) {
    const gist = await gh(token, `/gists/${gistId}`);
    const file = gist.files?.[HISTORY_FILE];
    if (file) {
      // A large file comes truncated in the gist's own answer: read it whole.
      const text = file.truncated ? await (await fetch(file.raw_url)).text() : file.content;
      history = JSON.parse(text);
    }
  }
  const next = merge(history, {
    at, views: views.views, clones: clones.clones, ours: ourCheckoutsByDay(jobs), referrers, paths,
    repo: { name: repo, stars: info.stargazers_count, forks: info.forks_count, watchers: info.subscribers_count },
  });
  const files = { [DASHBOARD_FILE]: { content: render(next) }, [HISTORY_FILE]: { content: `${JSON.stringify(next, null, 1)}\n` } };

  if (dry) {
    await mkdir('traffic-out', { recursive: true });
    for (const [name, f] of Object.entries(files)) await writeFile(`traffic-out/${name}`, f.content);
    console.log(`Wrote traffic-out/${DASHBOARD_FILE} and traffic-out/${HISTORY_FILE} (${Object.keys(next.days).length} days).`);
    return;
  }
  // A secret gist's link is all it takes to open it, and this repository's Actions logs are public: in
  // Actions the link is never printed. It's under "Your gists" on GitHub, by its description.
  const inActions = process.env.GITHUB_ACTIONS === 'true';
  if (!gistId) {
    const made = await gh(token, '/gists', { method: 'POST', body: JSON.stringify({ description, public: false, files }) });
    gistId = made.id;
    console.log(inActions ? `Made a secret gist, "${description}": find it under Your gists on GitHub.` : `Made a secret gist: ${made.html_url}`);
  } else {
    await gh(token, `/gists/${gistId}`, { method: 'PATCH', body: JSON.stringify({ files }) });
  }
  const summary = `Traffic kept: ${Object.keys(next.days).length} days, in the secret gist "${description}" (under Your gists on GitHub).`;
  console.log(inActions ? summary : `${summary} https://gist.github.com/${gistId}`);
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`, { flag: 'a' });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
