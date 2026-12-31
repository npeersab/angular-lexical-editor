import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  effect,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FORMAT_TEXT_COMMAND } from 'lexical';
import { type LaEditorController } from '@npeersab/lexical-angular';
import { LaLinkEditorComponent } from './link-editor';
import { LaToolbarButtonComponent } from './toolbar-button';
import { handleToolbarFocusin, handleToolbarKeydown, syncToolbarTabStops } from './toolbar-nav';

/**
 * The bubble (floating) menu: appears above a non-collapsed selection inside
 * the editor and offers the text formats plus the link editor.
 *
 * Visibility is driven by two listeners:
 * - a document-level `selectionchange` — the primary driver: it fires for
 *   every DOM selection change (collapsed, moved outside the editor, ...),
 *   which editor commits alone cannot guarantee. (Lexical clones the last
 *   in-editor selection when the DOM selection leaves the editor — the
 *   "restore on focus" path — so a commit may never fire for an outside
 *   selection, and commit-only visibility would stay stale.)
 * - an editor update listener — re-positions when content commits move the
 *   selection rect under a stable selection (e.g. a toolbar block change).
 *
 * Rules:
 * - shown while the selection is a non-collapsed range whose common ancestor
 *   is inside the editor root;
 * - hidden when it collapses or leaves the editor;
 * - frozen while its link popover is open (the popover's input owns the DOM
 *   selection meanwhile — hiding then would close the editor under the user).
 *
 * Positioning is `position: fixed` + `transform: translate(-50%,
 * calc(-100% - 8px))` — centered above the selection rect without measuring
 * the menu itself. The keyboard/ARIA toolbar pass has shipped; viewport
 * clamping remains deferred (plan §9).
 */
@Component({
  selector: 'la-bubble-menu',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LaToolbarButtonComponent, LaLinkEditorComponent],
  template: `
    @if (visible()) {
      <div
        #menuEl
        class="la-bubble-menu"
        role="toolbar"
        aria-label="Text formatting"
        [style.left.px]="position().left"
        [style.top.px]="position().top"
        (keydown)="onToolbarKeydown($event)"
        (focusin)="onToolbarFocusin($event)"
      >
        <la-toolbar-button
          [controller]="controller()"
          [command]="formatCommand"
          payload="bold"
          mark="bold"
          label="Bold"
          ><strong>B</strong></la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [command]="formatCommand"
          payload="italic"
          mark="italic"
          label="Italic"
          ><em>I</em></la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [command]="formatCommand"
          payload="underline"
          mark="underline"
          label="Underline"
          ><u>U</u></la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [command]="formatCommand"
          payload="strikethrough"
          mark="strikethrough"
          label="Strikethrough"
          ><s>S</s></la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [command]="formatCommand"
          payload="code"
          mark="code"
          label="Inline code"
          >&lt;/&gt;</la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [handler]="toggleLinkEditor"
          mark="link"
          [expanded]="linkOpen()"
          label="Link"
          >🔗</la-toolbar-button
        >
        @if (linkOpen()) {
          <div class="la-bubble-menu__link">
            <la-link-editor [controller]="controller()" (dismiss)="closeLinkEditor()" />
          </div>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .la-bubble-menu {
      position: fixed;
      transform: translate(-50%, calc(-100% - 8px));
      display: flex;
      align-items: center;
      gap: 0.125rem;
      padding: 0.25rem;
      background: var(--la-ui-bg, #ffffff);
      border: 1px solid var(--la-ui-border, #d0d7de);
      border-radius: 0.375rem;
      box-shadow: 0 4px 12px rgba(31, 35, 40, 0.15);
      z-index: 1000;
    }
    .la-bubble-menu__link {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
    }
  `,
})
export class LaBubbleMenuComponent {
  readonly controller = input<LaEditorController | undefined>(undefined);

  private readonly menuEl = viewChild<ElementRef<HTMLElement>>('menuEl');

  protected readonly formatCommand = FORMAT_TEXT_COMMAND;

  private readonly visible = signal(false);
  private readonly position = signal({ left: 0, top: 0 });
  private readonly linkOpen = signal(false);

  protected readonly toggleLinkEditor = (): void => {
    const open = !this.linkOpen();
    this.setLinkOpen(open);
    if (!open) {
      this.focusEditorRoot();
    }
  };

  /**
   * Closes the popover from its own side (Apply/Remove/Escape/✕).
   */
  protected readonly closeLinkEditor = (): void => {
    this.setLinkOpen(false);
    this.focusEditorRoot();
  };

  /**
   * Returns focus to the editor root when the popover closes. The input
   * held focus and the DOM selection while open, and the close re-resolves
   * visibility against that selection — so the menu normally hides here and
   * "return focus to the trigger" would be meaningless (the trigger
   * disappears with it). Focusing the root lands keyboard users back on
   * their text: Lexical restores the in-editor selection on focus (the
   * "restore on focus" path), and the menu re-shows above it by its own
   * visibility rules.
   */
  private focusEditorRoot(): void {
    this.controller()?.editor.getRootElement()?.focus();
  }

  /**
   * Open or close the link popover. On close, re-resolve visibility
   * immediately: while the popover was open its input held the DOM
   * selection/focus (autofocus; its buttons do not preventDefault mousedown)
   * and the freeze guard suspended visibility updates — and nothing else
   * re-runs `sync()` when `linkOpen` flips back to false (the effect tracks
   * the controller alone), so the menu would otherwise linger against a
   * stale selection until the next scroll/resize/selectionchange/commit.
   */
  private readonly setLinkOpen = (open: boolean): void => {
    this.linkOpen.set(open);
    if (!open) {
      this.sync();
    }
  };

  constructor() {
    effect((onCleanup) => {
      const controller = this.controller();
      if (controller === undefined) {
        this.visible.set(false);
        return;
      }
      // Scroll (capture: scrolls happen on ancestors) and resize re-resolve
      // the position; both are passive — the menu never prevents scrolling.
      // `selectionchange` is the primary visibility driver (see class docs);
      // the update listener re-positions on content commits.
      window.addEventListener('scroll', this.sync, { capture: true, passive: true });
      window.addEventListener('resize', this.sync, { passive: true });
      document.addEventListener('selectionchange', this.sync);
      const offUpdate = controller.editor.registerUpdateListener(this.sync);
      // The selection may already be live when the controller arrives.
      // `untracked`: sync reads `linkOpen`/`position` for its decision —
      // those reads must NOT become effect dependencies. The effect's
      // lifecycle is bound to the controller alone; tracked, every popover
      // toggle and every selection-driven position change would tear down
      // and re-register all four listeners mid-flight. Close-driven
      // re-resolution is explicit instead (see `closeLinkEditor`).
      untracked(() => this.sync());
      onCleanup(() => {
        offUpdate();
        window.removeEventListener('scroll', this.sync, { capture: true });
        window.removeEventListener('resize', this.sync);
        document.removeEventListener('selectionchange', this.sync);
      });
    });

    // Roving tab stop (APG toolbar pattern): seeded when the menu appears.
    // `afterRenderEffect` — the seed reads and writes DOM state (tabIndex),
    // so it must run once the menu's buttons are on screen; a plain effect
    // can overtake the template bindings that produce them. The menu's
    // buttons are never disabled, so no self-healing is needed beyond this
    // seed and the focus-follow sync.
    afterRenderEffect(() => {
      if (this.visible()) {
        syncToolbarTabStops(this.menuEl()?.nativeElement);
      }
    });
  }

  // --- Keyboard support (APG toolbar pattern) --------------------------------

  /** Arrow/Home/End navigation between the menu's buttons. */
  protected onToolbarKeydown(event: KeyboardEvent): void {
    handleToolbarKeydown(event, this.menuEl()?.nativeElement);
  }

  /** The roving tab stop follows focus inside the menu. */
  protected onToolbarFocusin(event: FocusEvent): void {
    handleToolbarFocusin(event, this.menuEl()?.nativeElement);
  }

  /**
   * Re-resolve visibility + position against the live DOM selection. Stable
   * field reference so the same function is added to and removed from the
   * listeners. Signal writes skip equal values, and position only changes
   * when the rect actually moves, so per-commit churn stays zero when the
   * selection is static.
   */
  private readonly sync = (): void => {
    const controller = this.controller();
    if (controller === undefined) {
      return;
    }
    // While the link popover is open its input owns the DOM selection;
    // keep the menu (and the popover with it) exactly as it is.
    if (this.linkOpen()) {
      return;
    }
    const root = controller.editor.getRootElement();
    const domSelection = document.getSelection();
    if (
      root === null ||
      domSelection === null ||
      domSelection.rangeCount === 0 ||
      domSelection.isCollapsed
    ) {
      this.visible.set(false);
      return;
    }
    const range = domSelection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) {
      this.visible.set(false);
      return;
    }
    const rect = range.getBoundingClientRect();
    const left = rect.left + rect.width / 2;
    const top = rect.top;
    const previous = this.position();
    if (previous.left !== left || previous.top !== top) {
      this.position.set({ left, top });
    }
    this.visible.set(true);
  };
}
