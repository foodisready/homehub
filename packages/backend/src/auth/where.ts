/**
 * Where someone is using HomeHub from, for Settings → People ("Last used 5 min ago · on home Wi-Fi") and
 * for "Home Wi-Fi only", which keeps a family member's HomeHub at home.
 *
 *   home       the home network (192.168…, 10…, the home's own IPv6), straight to HomeHub's page
 *   tailscale  through Tailscale: away from home, or a phone with Tailscale on at home using the
 *              https://….ts.net address. The two can't be told apart; both are "through Tailscale".
 *   internet   anywhere else (a port opened on the router)
 *   local      HomeHub's own services and the HomeHub computer itself
 *
 * Only addresses the person can't write themselves count. The page's nginx (a container on HomeHub)
 * sets X-Real-IP to whoever connected to it, overwriting any sent; reached through `tailscale serve`
 * on the HomeHub computer, that's Docker's port forwarder, and Tailscale's own X-Forwarded-For entry,
 * second from the end (nginx appends its own), is the phone. That entry can't be told from one a phone
 * wrote over IPv6, so it can only ever say "through Tailscale", never "home". Headers are believed only
 * from nginx or the computer itself: anyone reaching the backend's port directly is judged by their
 * connection.
 */
import type { IncomingHttpHeaders } from 'http';

export type Where = 'home' | 'tailscale' | 'internet' | 'local';

const plain = (a: string) => a.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');

function v4(a: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  return m ? m.slice(1).map(Number) : null;
}

const loopback = (a: string) => a === '::1' || v4(a)?.[0] === 127;
/** Docker's networks on HomeHub, where the page's nginx and the other containers are. */
const container = (a: string) => { const n = v4(a); return !!n && n[0] === 172 && n[1] >= 16 && n[1] <= 31; };
/** Tailscale's addresses: 100.64.0.0/10, and fd7a:115c:a1e0::/48. Headscale uses the same. */
export const isTailscale = (a: string) => {
  const n = v4(a);
  return n ? n[0] === 100 && n[1] >= 64 && n[1] <= 127 : a.startsWith('fd7a:115c:a1e0:');
};
/** The home network: private IPv4, and IPv6 link-local and unique-local (other than Tailscale's). */
const lan = (a: string) => {
  const n = v4(a);
  if (n) return n[0] === 10 || (n[0] === 192 && n[1] === 168) || (n[0] === 172 && n[1] >= 16 && n[1] <= 31) || (n[0] === 169 && n[1] === 254);
  return /^fe[89ab]/.test(a) || (/^f[cd]/.test(a) && !isTailscale(a));
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** Where a request (or a live-updates connection) came from: its connection's address and its headers. */
export function whereFrom(connection: string | undefined, headers: IncomingHttpHeaders): Where {
  const from = plain(connection ?? '');
  if (!from) return 'internet';
  if (isTailscale(from)) return 'tailscale';
  if (!loopback(from) && !container(from)) return lan(from) ? 'home' : 'internet';

  // Through the page's nginx, or something on the HomeHub computer.
  const real = plain(first(headers['x-real-ip']));
  if (!real) return 'local';
  if (isTailscale(real)) return 'tailscale';
  if (loopback(real) || container(real)) {
    // nginx was reached through Docker's port forwarder on the HomeHub computer: `tailscale serve`, which
    // names the phone in X-Forwarded-For, but also anything reaching the page's port over IPv6, whose
    // X-Forwarded-For is whatever it wrote. So this is never "home": through Tailscale when the entry says
    // so (written by Tailscale, or by someone not at home either way), else not known to be at home.
    const hops = first(headers['x-forwarded-for']).split(',').map(plain).filter(Boolean);
    const phone = hops.at(-2);
    return phone && isTailscale(phone) ? 'tailscale' : 'internet';
  }
  return lan(real) ? 'home' : 'internet';
}

/** Allowed for someone set to "Home Wi-Fi only". */
export const atHome = (w: Where) => w === 'home' || w === 'local';
