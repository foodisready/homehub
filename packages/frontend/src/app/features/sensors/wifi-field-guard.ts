/**
 * ESP Web Tools asks for the home's Wi-Fi in a password field. Chrome took that for signing in to HomeHub and
 * offered to change the saved HomeHub password to the Wi-Fi one (2026-12-15). Chrome only offers to save from
 * password fields, so while the install dialog is open its password field becomes a text field that still shows
 * dots: the dialog reads its value the same way.
 *
 * When the dialog closes, onClosed gets the board's network name (homehub-ble-relay-2c2f48) if it got that far,
 * from Improv: HomeHub then knows which relay was just installed here.
 *
 * Returns a function that stops watching (also done when the dialog closes).
 */
export function guardWifiPassword(onClosed?: (device: string | null) => void): () => void {
  const patched = new WeakSet<Element>();
  const inner: MutationObserver[] = [];

  const patch = (root: ShadowRoot) => {
    for (const field of Array.from(root.querySelectorAll('ew-filled-text-field[name="password"]'))) {
      if (patched.has(field)) continue;
      patched.add(field);
      const f = field as HTMLElement & { type: string; autocomplete: string; updateComplete?: Promise<unknown> };
      f.type = 'text';
      f.autocomplete = 'off';
      for (const a of ['data-1p-ignore', 'data-lpignore', 'data-bwignore']) f.setAttribute(a, 'true');
      void (f.updateComplete ?? Promise.resolve()).then(() => {
        const input = f.shadowRoot?.querySelector('input');
        if (!input) return;
        input.style.setProperty('-webkit-text-security', 'disc');
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('spellcheck', 'false');
        input.setAttribute('autocapitalize', 'off');
      });
    }
  };

  const watchDialog = async (dialog: Element) => {
    // It's added before its code has loaded: wait until it's defined and has drawn itself.
    await customElements.whenDefined('ewt-install-dialog');
    await (dialog as Element & { updateComplete?: Promise<unknown> }).updateComplete;
    const root = dialog.shadowRoot;
    if (!root) return;
    patch(root);
    const o = new MutationObserver(() => patch(root));
    o.observe(root, { childList: true, subtree: true });
    inner.push(o);
    dialog.addEventListener('closed', () => {
      stop();
      // ESP Web Tools keeps what Improv said about the board (name, firmware, chip) on the dialog.
      const name = (dialog as Element & { _info?: { name?: unknown } })._info?.name;
      onClosed?.(typeof name === 'string' ? name : null);
    }, { once: true });
  };

  const outer = new MutationObserver((records) => {
    for (const r of records) {
      for (const n of Array.from(r.addedNodes)) {
        if (n instanceof Element && n.localName === 'ewt-install-dialog') {
          void watchDialog(n);
        }
      }
    }
  });
  outer.observe(document.body, { childList: true });

  function stop(): void {
    outer.disconnect();
    for (const o of inner) o.disconnect();
  }
  return stop;
}
