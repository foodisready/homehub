# GitHub traffic history

GitHub shows how many people view and clone the repository, but only for the last 14 days. A daily GitHub Action, **Traffic history** (`.github/workflows/traffic.yml`), saves those numbers before they're gone. It keeps them in a secret gist, with a dashboard page.

## What the dashboard shows

- **Page views and visitors:** last 7 days, last 30 days, and everything kept so far, plus a chart of the last 30 days.
- **Clones by others (estimated):** GitHub's clone count less the checkouts made by this repository's own GitHub Actions jobs that day. Every release build checks the code out about 20 times, so without this the clone count is mostly our own builds.
- **The last 14 days, day by day:** views, visitors, clones, cloners, our own jobs' checkouts, and the estimate.
- **Where visitors came from and the most viewed pages:** GitHub's last-14-day lists.
- **Stars, forks and people watching.**

Treat **Clones by others** as an upper bound. Code-search crawlers, archives, AI scrapers and Dependabot also clone public repositories, without ever visiting the page. In December 2026 there were 50 to 200 such clones a day and almost no page views. So clones far above page views are mostly automated. Page views and visitors are the better sign of real interest.

**Visitors** adds up GitHub's unique visitors for each day, so one person visiting on three days counts three times.

**Installs aren't counted.** HomeHub installs as container images from GitHub's registry (ghcr.io), and GitHub doesn't report how often those are downloaded. Counting installs would need each HomeHub to report itself. That should only happen if the household agrees, so it's left for later.

## Setting it up

The workflow needs a token that can read the repository's traffic and Actions, and write gists. The workflow's own token can't read traffic.

1. **Make the token.** On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens**, and select **Generate new token**.
   - **Name:** HomeHub traffic
   - **Expiration:** up to a year. Put a reminder in your calendar: the workflow fails once the token expires.
   - **Repository access:** Only select repositories → `foodisready/homehub`
   - **Repository permissions:** Administration: Read-only (traffic), and Actions: Read-only. Metadata: Read-only is added by itself.
   - **Account permissions:** Gists: Read and write.
2. **Save it as a repository secret.** Run `gh secret set TRAFFIC_TOKEN` and paste the token when asked, or use **Settings → Secrets and variables → Actions → New repository secret**.
3. **Run it once.** Run `gh workflow run traffic.yml`, or select **Run workflow** under **Actions → Traffic history**. The first run makes a secret gist named "foodisready/homehub GitHub traffic (HomeHub)". Find it under **Your gists** on GitHub (your profile picture → **Your gists**). The run never prints its link: this repository is public, so its Actions logs are too, and the link is all it takes to open a secret gist.
4. **Optional: save the gist's ID** as a repository *secret*, so the workflow doesn't have to look the gist up by its name: `gh secret set TRAFFIC_GIST_ID` and paste the ID, the last part of the gist's address. Not a variable: variables show in the logs.

After that, it runs every day at 06:17 UTC. Open the gist to see the dashboard (`dashboard.md`); `history.json` holds every day kept.

A secret gist isn't listed anywhere, but anyone with its link can open it, so don't share the link. The numbers aren't sensitive, but they're yours.

## Running it on a computer

```bash
TRAFFIC_TOKEN=<token> REPO=foodisready/homehub DRY_RUN=1 node scripts/traffic/collect.mjs
```

`DRY_RUN=1` writes the dashboard and the history to `./traffic-out` instead of the gist. The tests: `node --test scripts/traffic/*.test.mjs`.
