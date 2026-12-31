import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { $findMatchingParent, $getSelection, $isRangeSelection } from 'lexical';
import { formatUrl } from '@lexical/link';
import {
  $isLinkNode,
  TOGGLE_LINK_COMMAND,
  type LaEditorController,
} from '@npeersab/lexical-angular';

/**
 * The link editor: a self-contained popover form (URL input, Apply, Remove).
 *
 * Consumers own open/close — render it conditionally and listen for
 * {@link dismiss} (the default toolbar and the bubble menu each wrap it that
 * way). On creation it prefills from the selection's current link; Apply
 * dispatches `TOGGLE_LINK_COMMAND` with {@link formatUrl}'d input (bare
 * domain → `https://`, email → `mailto:`), Remove dispatches the `null`
 * payload.
 *
 * URL safety is the core's job, not this form's: the command stores the URL
 * as given, and `LinkNode.sanitizeUrl` neutralizes dangerous schemes on every
 * DOM write/export channel.
 */
@Component({
  selector: 'la-link-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="la-link-editor" role="group" aria-label="Edit link">
      <input
        #urlInput
        class="la-link-editor__input"
        type="text"
        placeholder="https://…"
        aria-label="Link URL"
        [value]="url()"
        (input)="url.set($any($event.target).value)"
        (keydown.enter)="apply()"
        (keydown.escape)="dismiss.emit()"
      />
      <button
        type="button"
        class="la-link-editor__button la-link-editor__button--primary"
        [disabled]="url().trim() === ''"
        (click)="apply()"
      >
        Apply
      </button>
      @if (hasLink()) {
        <button type="button" class="la-link-editor__button" (click)="remove()">Remove</button>
      }
      <button
        type="button"
        class="la-link-editor__button la-link-editor__button--close"
        aria-label="Close link editor"
        (click)="dismiss.emit()"
      >
        ✕
      </button>
    </div>
  `,
  styles: `
    .la-link-editor {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.375rem;
      background: var(--la-ui-bg, #ffffff);
      border: 1px solid var(--la-ui-border, #d0d7de);
      border-radius: 0.375rem;
      box-shadow: 0 4px 12px rgba(31, 35, 40, 0.15);
    }
    .la-link-editor__input {
      min-width: 12rem;
      padding: 0.25rem 0.5rem;
      border: 1px solid var(--la-ui-border, #d0d7de);
      border-radius: 0.25rem;
      font: inherit;
      color: inherit;
    }
    .la-link-editor__input:focus-visible {
      outline: 2px solid var(--la-ui-focus, #4c8bf5);
      outline-offset: -1px;
    }
    .la-link-editor__button {
      padding: 0.25rem 0.625rem;
      border: 1px solid var(--la-ui-border, #d0d7de);
      border-radius: 0.25rem;
      background: transparent;
      color: var(--la-ui-fg, #1f2328);
      font: inherit;
      cursor: pointer;
    }
    .la-link-editor__button:hover:not(:disabled) {
      background: var(--la-ui-hover-bg, rgba(31, 35, 40, 0.08));
    }
    .la-link-editor__button:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .la-link-editor__button--primary {
      background: var(--la-ui-primary, #4c8bf5);
      border-color: var(--la-ui-primary, #4c8bf5);
      color: #ffffff;
    }
    .la-link-editor__button--primary:hover:not(:disabled) {
      background: var(--la-ui-primary-hover, #3a76d4);
    }
    .la-link-editor__button--close {
      border-color: transparent;
    }
  `,
})
export class LaLinkEditorComponent implements OnInit {
  readonly controller = input<LaEditorController | undefined>(undefined);
  /**
   * Emitted when the consumer should close the popover (after apply/remove or
   * Escape). Named `dismiss`, not `close`, so the binding cannot be confused
   * with the native `close` DOM event (`@angular-eslint/no-output-native`).
   */
  readonly dismiss = output<void>();

  private readonly urlInput = viewChild.required<ElementRef<HTMLInputElement>>('urlInput');

  readonly url = signal('');
  /** Whether the selection currently sits in a link (drives the Remove button). */
  readonly hasLink = signal(false);

  constructor() {
    // Focus once the popover is on screen. afterNextRender is the function
    // API the class-based ngAfterRender hooks do not replace in zoneless
    // apps (M0 finding) — and the constructor is an injection context.
    afterNextRender(() => {
      const input = this.urlInput();
      input.nativeElement.focus();
      input.nativeElement.select();
    });
  }

  ngOnInit(): void {
    // Prefill from the selection's current link. The read runs outside any
    // editor update (single-argument `editor.read` is force-commit mode —
    // never nest it inside one; see the core's `LaEditorController.read`
    // docs).
    const current = this.controller()?.read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        return null;
      }
      const link = $findMatchingParent(selection.anchor.getNode(), $isLinkNode);
      return link !== null ? link.getURL() : null;
    });
    // `!= null` covers both the no-controller case (`?.` yields undefined)
    // and the no-link case (the read yields null).
    if (current != null) {
      this.url.set(current);
      this.hasLink.set(true);
    }
  }

  protected apply(): void {
    const url = this.url().trim();
    const controller = this.controller();
    if (controller === undefined || url === '') {
      return;
    }
    controller.exec(TOGGLE_LINK_COMMAND, formatUrl(url));
    this.dismiss.emit();
  }

  protected remove(): void {
    this.controller()?.exec(TOGGLE_LINK_COMMAND, null);
    this.dismiss.emit();
  }
}
