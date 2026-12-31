import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  viewChild,
} from '@angular/core';
import { type AnyLexicalCommand } from 'lexical';
import { type LaEditorController } from '@npeersab/lexical-angular';

/**
 * The toolbar primitive: a button wired to a {@link LaEditorController}.
 *
 * Two dispatch modes:
 * - `command` (+ optional `payload`) — dispatches through
 *   `controller.exec` (the headless command channel);
 * - `handler` — an arbitrary callback for dispatches that need a decision
 *   first (e.g. toggling a list off when its type is already active). Takes
 *   precedence when both are set.
 *
 * Pressed state: with `mark`, the button is pressed while that mark is in
 * `controller.activeMarks()` (and reports `aria-pressed`); with `active`, the
 * boolean overrides the mark lookup (for state the marks don't carry, like a
 * specific heading tag). Disclosure buttons (ones controlling a popover) set
 * `expanded`, reported as `aria-expanded`.
 *
 * Every button `(mousedown).preventDefault()`s: without it, clicking the
 * button moves focus and collapses the editor selection the command would
 * act on — the standard editor-toolbar trick.
 */
@Component({
  selector: 'la-toolbar-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #button
      type="button"
      class="la-toolbar-button"
      [class.la-toolbar-button--active]="pressed()"
      [disabled]="disabled()"
      [attr.aria-pressed]="mark() === undefined && active() === undefined ? null : ariaPressed()"
      [attr.aria-expanded]="ariaExpanded()"
      [attr.aria-label]="label() || null"
      [title]="label() || null"
      (click)="onClick()"
      (mousedown)="keepSelection($event)"
    >
      <ng-content />
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .la-toolbar-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 2rem;
      height: 2rem;
      padding: 0 0.375rem;
      border: none;
      border-radius: 0.25rem;
      background: transparent;
      color: var(--la-ui-fg, #1f2328);
      font: inherit;
      cursor: pointer;
    }
    .la-toolbar-button:hover:not(:disabled) {
      background: var(--la-ui-hover-bg, rgba(31, 35, 40, 0.08));
    }
    .la-toolbar-button--active {
      background: var(--la-ui-active-bg, rgba(76, 139, 245, 0.18));
      color: var(--la-ui-active-fg, #0a3069);
    }
    .la-toolbar-button:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .la-toolbar-button:focus-visible {
      outline: 2px solid var(--la-ui-focus, #4c8bf5);
      outline-offset: -2px;
    }
  `,
})
export class LaToolbarButtonComponent {
  /** The controller to act on. Every action no-ops while it is undefined. */
  readonly controller = input<LaEditorController | undefined>(undefined);
  /** Command dispatched on click (see class docs for the dispatch modes). */
  readonly command = input<AnyLexicalCommand | undefined>(undefined);
  /** Payload for `command`. */
  readonly payload = input<unknown>(undefined);
  /** Custom click logic; takes precedence over `command`. */
  readonly handler = input<(() => void) | undefined>(undefined);
  /** Mark whose presence in `activeMarks` means "pressed". */
  readonly mark = input<string | undefined>(undefined);
  /** Explicit pressed state; overrides the `mark` lookup when set. */
  readonly active = input<boolean | undefined>(undefined);
  /**
   * Disclosure state for buttons that control a popover (e.g. the link
   * editor) — rendered as `aria-expanded`. Leave undefined for plain
   * action/toggle buttons.
   */
  readonly expanded = input<boolean | undefined>(undefined);
  readonly disabled = input(false);
  /** Accessible name (aria-label + title); the projected content stays visible. */
  readonly label = input('');

  private readonly buttonRef = viewChild.required<ElementRef<HTMLButtonElement>>('button');

  /**
   * Moves DOM focus to the button. The packaged toolbars use it to return
   * focus to the disclosure button when the link editor popover closes —
   * the popover's DOM (and its focused control) disappears with the
   * popover, and focus would otherwise fall to the body.
   */
  focus(): void {
    this.buttonRef().nativeElement.focus();
  }

  protected readonly pressed = computed(() => {
    const override = this.active();
    if (override !== undefined) {
      return override;
    }
    const mark = this.mark();
    return mark !== undefined && (this.controller()?.activeMarks().has(mark) ?? false);
  });

  /** `aria-pressed` value: only rendered for mark-driven buttons (see template). */
  protected readonly ariaPressed = computed(() => String(this.pressed()));

  /** `aria-expanded` value: null (attribute absent) unless `expanded` is set. */
  protected readonly ariaExpanded = computed(() => {
    const expanded = this.expanded();
    return expanded === undefined ? null : String(expanded);
  });

  protected onClick(): void {
    // Without a controller the button is inert — handler included: it is an
    // editor control, and every action no-ops while the controller is
    // undefined (see class docs).
    const controller = this.controller();
    if (controller === undefined || this.disabled()) {
      return;
    }
    const handler = this.handler();
    if (handler !== undefined) {
      handler();
      return;
    }
    const command = this.command();
    if (command !== undefined) {
      controller.exec(command, this.payload());
    }
  }

  /** Keeps the editor selection alive across the click (see class docs). */
  protected keepSelection(event: MouseEvent): void {
    event.preventDefault();
  }
}
