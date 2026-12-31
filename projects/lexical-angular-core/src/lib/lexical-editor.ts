import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  forwardRef,
  inject,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  Output,
  PLATFORM_ID,
  ViewChild,
} from '@angular/core';
import { isPlatformServer } from '@angular/common';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';
import { LaEditorController, type LaEditorConfig } from './editor.controller';

/**
 * Headless `<la-editor>` component: a thin lifecycle wrapper around
 * {@link LaEditorController}.
 *
 * - Mounts the controller's Lexical editor on an internal `contenteditable`
 *   host outside `NgZone` (the `NgZone` injection is optional, so the
 *   component also works in zoneless apps — the configuration verified by
 *   this repo's tests).
 * - SSR-safe: on the server the editor is **not** mounted (Lexical needs a
 *   real DOM). The editable surface renders empty, and values written through
 *   `writeValue`/`setDisabledState` buffer until the client mounts after
 *   hydration — see the README's SSR section.
 * - Implements `ControlValueAccessor`: HTML in via `writeValue` (sanitized),
 *   HTML out via `onChange` on genuine content edits only — programmatic
 *   imports and seeding never echo back into the forms layer.
 * - Exposes the controller through `(ready)` and the `controller` property
 *   (available after `ngOnInit`) for programmatic use: `exec`, signals,
 *   undo/redo, ...
 *
 * `[config]` is read at init and must not change afterwards: Lexical's node
 * set is fixed at editor construction (there is no runtime node registration).
 */
@Component({
  selector: 'la-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => LexicalEditorComponent),
      multi: true,
    },
  ],
  template: `
    <div
      #root
      class="la-editor__content"
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      [attr.aria-label]="ariaLabel ?? null"
      (blur)="handleBlur()"
    ></div>
  `,
  styles: `
    :host {
      display: block;
    }
    .la-editor__content {
      min-height: 10rem;
      padding: 0.75rem 1rem;
      border: 1px solid var(--la-border, #d0d7de);
      border-radius: 0.375rem;
      outline: none;
      line-height: 1.6;
      font-size: 1rem;
    }
    .la-editor__content:focus {
      border-color: var(--la-border-focus, #4c8bf5);
      box-shadow: 0 0 0 3px var(--la-focus-ring, rgba(76, 139, 245, 0.2));
    }
  `,
})
export class LexicalEditorComponent implements OnInit, OnDestroy, ControlValueAccessor {
  @ViewChild('root', { static: true })
  private readonly rootRef!: ElementRef<HTMLDivElement>;

  /** Editor configuration — fixed at init (see class docs). */
  @Input() config: LaEditorConfig = {};

  /**
   * Accessible name for the editing surface. The root is a `role="textbox"`
   * multiline control (Lexical sets no ARIA attributes of its own); give it
   * a label so screen readers announce what is being edited.
   */
  @Input() ariaLabel: string | undefined;

  /** Emits the controller once the editor is mounted and its signals are live. */
  @Output()
  readonly ready = new EventEmitter<LaEditorController>();

  /**
   * The controller. Available after `ngOnInit` on the client, cleared on
   * destroy. On the server `ngOnInit` skips mounting (see the SSR note above),
   * so this stays `undefined` there.
   */
  controller: LaEditorController | undefined;

  /**
   * Injected optionally so the component also works in zoneless apps (the
   * configuration verified by this repo's tests). When an `NgZone` is present
   * the editor is mounted outside it, so per-keystroke Lexical events don't
   * trigger change-detection passes; when absent (zoneless) the signals alone
   * drive change detection.
   */
  private readonly zone = inject(NgZone, { optional: true });

  /** Distinguishes the server (SSR) platform from the client, for the mount guard below. */
  private readonly platformId = inject(PLATFORM_ID);

  private onChange: (value: string) => void = () => {};
  private onTouched: () => void = () => {};

  /**
   * A `writeValue` that lands before `ngOnInit` (forms directives may write
   * the initial value during their own `ngOnChanges`) is stashed here and
   * applied right after mount, so ordering can't lose the initial value.
   */
  private pendingValue: string | null | undefined;

  /**
   * Same buffer for `setDisabledState`: Angular's `setUpControlValueAccessor`
   * calls `writeValue()` and `setDisabledState()` back-to-back, and hook
   * ordering between a component and the form directives on its element is
   * not guaranteed — so a control disabled at init can deliver the flag
   * before mount. Without this, such an editor mounts editable and accepts
   * input into a disabled model.
   */
  private pendingDisabled: boolean | undefined;

  ngOnInit(): void {
    // SSR: Lexical needs a real DOM, so skip mounting entirely on the server.
    // The editable surface renders empty; `writeValue`/`setDisabledState` calls
    // buffer (`pendingValue`/`pendingDisabled`) and apply when the client mounts
    // after hydration. `(ready)` does not fire on the server.
    if (isPlatformServer(this.platformId)) {
      return;
    }

    const controller = new LaEditorController(this.config);
    controller.onUpdate = ({ html }) => this.onChange(html);

    const doMount = (): void => {
      controller.mount(this.rootRef.nativeElement);
      if (this.pendingValue !== undefined) {
        controller.setHtml(this.pendingValue ?? '');
        this.pendingValue = undefined;
      }
      if (this.pendingDisabled !== undefined) {
        controller.editor.setEditable(!this.pendingDisabled);
        this.pendingDisabled = undefined;
      }
    };

    if (this.zone) {
      this.zone.runOutsideAngular(doMount);
    } else {
      doMount();
    }

    this.controller = controller;
    this.ready.emit(controller);
  }

  ngOnDestroy(): void {
    this.controller?.destroy();
    this.controller = undefined;
  }

  // --- ControlValueAccessor -------------------------------------------------

  /** Import HTML into the editor (sanitized by the controller). */
  writeValue(value: string | null): void {
    if (this.controller === undefined) {
      this.pendingValue = value;
      return;
    }
    this.controller.setHtml(value ?? '');
  }

  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  /**
   * `isDisabled` is the *control's* disabled state — the inverse of Lexical's
   * `editable`. Angular calls this on every control setup (including with
   * `false` for an enabled control), so inverting matters: passing the flag
   * straight through would make a freshly bound, enabled editor read-only and
   * silently swallow all keyboard input (DOM event handlers are gated on
   * `editor.isEditable()`).
   *
   * A call that lands before mount is buffered (`pendingDisabled`) and applied
   * right after mount — see the field docs for why the ordering is not
   * guaranteed.
   */
  setDisabledState(isDisabled: boolean): void {
    if (this.controller === undefined) {
      this.pendingDisabled = isDisabled;
      return;
    }
    this.controller.editor.setEditable(!isDisabled);
  }

  private handleBlur(): void {
    this.onTouched();
  }
}
