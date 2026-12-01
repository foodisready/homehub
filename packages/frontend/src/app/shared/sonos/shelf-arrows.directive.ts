import { AfterViewInit, Directive, ElementRef, OnDestroy, Renderer2, inject } from '@angular/core';

/**
 * ‹ › buttons on a row of tiles that scrolls sideways, for a mouse: a wheel scrolls the page, not the
 * row. Only where there's a mouse; a phone or tablet swipes. Each button shows only while there's more
 * that way. The styles are in styles.css (.shelf-arrow), since these buttons are added here.
 */
@Directive({ selector: '[appShelfArrows]', standalone: true })
export class ShelfArrowsDirective implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly r = inject(Renderer2);
  private prev?: HTMLButtonElement;
  private next?: HTMLButtonElement;
  private resize?: ResizeObserver;
  private added?: MutationObserver;
  private readonly onScroll = () => this.update();

  ngAfterViewInit(): void {
    if (typeof matchMedia !== 'function' || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    this.prev = this.button('‹', 'Scroll back', -1);
    this.next = this.button('›', 'Scroll on', 1);
    this.host.insertBefore(this.prev, this.host.firstChild);
    this.host.appendChild(this.next);
    this.host.addEventListener('scroll', this.onScroll, { passive: true });
    if (typeof ResizeObserver === 'function') { this.resize = new ResizeObserver(() => this.update()); this.resize.observe(this.host); }
    // Tiles arrive after the row (a shelf opened, the next 50): keep the › button last.
    this.added = new MutationObserver(() => {
      if (this.next && this.host.lastChild !== this.next) this.host.appendChild(this.next);
      if (this.prev && this.host.firstChild !== this.prev) this.host.insertBefore(this.prev, this.host.firstChild);
      this.update();
    });
    this.added.observe(this.host, { childList: true });
    this.update();
  }

  ngOnDestroy(): void {
    this.host.removeEventListener('scroll', this.onScroll);
    this.resize?.disconnect();
    this.added?.disconnect();
  }

  private button(text: string, label: string, way: 1 | -1): HTMLButtonElement {
    const b = this.r.createElement('button') as HTMLButtonElement;
    b.type = 'button';
    b.className = `shelf-arrow ${way < 0 ? 'back' : 'on'}`;
    b.textContent = text;
    b.setAttribute('aria-label', label);
    // Keyboard and screen readers scroll the row themselves; these are for the mouse.
    b.tabIndex = -1;
    b.addEventListener('click', () => this.host.scrollBy({ left: way * Math.max(120, this.host.clientWidth * 0.85), behavior: 'smooth' }));
    return b;
  }

  private update(): void {
    if (!this.prev || !this.next) return;
    const { scrollLeft, scrollWidth, clientWidth } = this.host;
    this.prev.hidden = scrollLeft <= 2;
    this.next.hidden = scrollLeft + clientWidth >= scrollWidth - 2;
  }
}
