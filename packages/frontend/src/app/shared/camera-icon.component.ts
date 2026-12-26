import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * A camera, drawn in the text's colour, for the buttons that take a photo of a price tag (2026-12-26). The 📷 emoji
 * they had is dark grey on most phones and hard to see on HomeHub's dark buttons. Its size follows the text.
 */
@Component({
  selector: 'app-camera-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:inline-flex;vertical-align:middle;line-height:1' },
  template: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" style="width:1.4em;height:1.4em;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><path d="M4 7.5h3.2l1.6-2.5h6.4l1.6 2.5H20a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5V9A1.5 1.5 0 0 1 4 7.5z"/><circle cx="12" cy="13.5" r="3.6"/></svg>`,
})
export class CameraIconComponent {}
