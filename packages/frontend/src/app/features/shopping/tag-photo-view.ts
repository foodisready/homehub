import { tagPhotoUrl } from './tag-photos';
import { t } from '../../shared/ui-lang';

/**
 * A price tag's photo, full screen, to show at the till (tag-photos.ts): tap it to zoom in on the small print
 * ("regular $5.59") and drag to move around; tap again to see all of it. Plain DOM, loaded the first time it's
 * opened, so the try-out's first download stays small. Closed by ✕, Escape or the phone's back button.
 */
export function openTagPhoto(itemId: number, name: string): void {
  const el = (tag: string, css: string, text = ''): HTMLElement => { const e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; };
  const box = el('div', 'position:fixed;inset:0;z-index:200;display:flex;flex-direction:column;background:#000;color:#fff');
  box.setAttribute('role', 'dialog');
  // Shop mode's back button handler leaves the cart open while this is there (shop-mode.component.ts onBack).
  box.dataset['tagPhoto'] = '';
  box.setAttribute('aria-modal', 'true');
  const top = el('div', 'flex:none;display:flex;align-items:center;gap:0.75rem;padding:calc(0.6rem + env(safe-area-inset-top,0px)) 0.9rem 0.6rem');
  const h = el('h2', 'flex:1;margin:0;font-size:1rem;font-weight:650;line-height:1.3', `🏷️ ${name}`);
  h.append(el('small', 'display:block;font-weight:400;color:#bbb;font-size:0.8rem', t('The price tag you took a photo of')));
  const x = el('button', 'flex:none;width:44px;height:44px;border-radius:50%;border:1px solid #555;background:#111;color:#fff;font-size:1.2rem', '✕');
  x.setAttribute('aria-label', t('Close'));
  top.append(h, x);
  const pic = el('div', 'flex:1;overflow:auto;display:flex;touch-action:pan-x pan-y pinch-zoom');
  const hint = el('p', 'flex:none;margin:0;padding:0.6rem 1rem calc(0.8rem + env(safe-area-inset-bottom,0px));color:#bbb;font-size:0.82rem;text-align:center', t('Tap the photo to zoom in.'));
  box.append(top, pic, hint);
  document.body.append(box);
  x.focus();

  let url: string | null = null, zoom = false;
  const cleanup = (): void => {
    box.remove();
    if (url) URL.revokeObjectURL(url);
    removeEventListener('keydown', onKey, true);
    removeEventListener('popstate', onBack, true);
  };
  // Closing goes back past the photo's own history step; the back button lands here too. It's taken off a moment
  // later, so Shop mode's own handler still sees it and leaves the cart open.
  const close = (): void => { if (history.state?.tagPhoto) history.back(); else cleanup(); };
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); } };
  const onBack = (): void => { setTimeout(cleanup, 0); };
  history.pushState({ ...(history.state ?? {}), tagPhoto: true }, '');
  addEventListener('keydown', onKey, true);
  addEventListener('popstate', onBack, true);
  x.addEventListener('click', close);

  void tagPhotoUrl(itemId).then((u) => {
    if (!box.isConnected) { if (u) URL.revokeObjectURL(u); return; }
    if (!u) { pic.append(el('span', 'margin:auto;color:#bbb', t('The photo isn’t on this phone any more.'))); return; }
    url = u;
    const img = document.createElement('img');
    img.src = u;
    img.alt = t('Price tag for {name}', { name });
    const fit = 'margin:auto;max-width:100%;max-height:100%;object-fit:contain;cursor:zoom-in';
    img.style.cssText = fit;
    img.addEventListener('click', (e) => {
      // Zoomed in on the spot tapped.
      const r = img.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      zoom = !zoom;
      img.style.cssText = zoom ? 'margin:auto;width:250%;max-width:none;cursor:zoom-out' : fit;
      if (zoom) requestAnimationFrame(() => { pic.scrollLeft = fx * img.offsetWidth - pic.clientWidth / 2; pic.scrollTop = fy * img.offsetHeight - pic.clientHeight / 2; });
      hint.textContent = zoom ? t('Drag to move around. Tap to see all of it.') : t('Tap the photo to zoom in.');
    });
    pic.append(img);
  });
}
