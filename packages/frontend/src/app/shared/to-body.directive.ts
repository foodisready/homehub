import { Directive, ElementRef, OnDestroy, afterNextRender, inject } from '@angular/core';

/**
 * Moves its element to the end of <body>: a sheet or overlay that covers the screen, wherever its component sits.
 * Inside the wall display's enlarged rooms (`zoom: 1.18`), a fixed sheet was enlarged with them and its top went
 * off the kitchen tablet's screen (2026-12-11). Angular still binds and removes it as before.
 */
@Directive({ selector: '[hhToBody]', standalone: true })
export class ToBodyDirective implements OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterNextRender(() => document.body.appendChild(this.el.nativeElement));
  }

  ngOnDestroy(): void { this.el.nativeElement.remove(); }
}
