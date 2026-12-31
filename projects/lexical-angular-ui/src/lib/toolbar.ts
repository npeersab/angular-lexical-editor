import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  effect,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {
  $createParagraphNode,
  $findMatchingParent,
  $getSelection,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
  type ElementNode,
} from 'lexical';
import {
  $createHeadingNode,
  $createQuoteNode,
  $isHeadingNode,
  type HeadingTagType,
} from '@lexical/rich-text';
import {
  $isListNode,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
  type ListType,
} from '@lexical/list';
import { $setBlocksType } from '@lexical/selection';
import { type LaEditorController } from '@npeersab/lexical-angular';
import { LaLinkEditorComponent } from './link-editor';
import { LaToolbarButtonComponent } from './toolbar-button';
import { handleToolbarFocusin, handleToolbarKeydown, syncToolbarTabStops } from './toolbar-nav';

/**
 * The default toolbar: a ready-to-use, styled toolbar built on the
 * {@link LaToolbarButtonComponent} primitive — history, text formats, block
 * types, lists and a link editor popover.
 *
 * It consumes only the core's signals and commands (the package's contract):
 * every action goes through `controller.exec` / `controller.update`, and the
 * block/list pressed states are resolved from commits through a registered
 * update listener — never read during render (a single-argument `editor.read`
 * force-commits, which must not run inside a change-detection pass).
 *
 * Block states are precise, not coarse: the `heading`/`list` marks say
 * *that* a heading/list is active; this toolbar tracks the actual tag/type so
 * H1/H2/H3 and bullet/number buttons light up individually, and re-clicking
 * the active list type dispatches `REMOVE_LIST_COMMAND` (toggle-off — the
 * insert commands alone only re-create the same type).
 */
@Component({
  selector: 'la-toolbar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LaToolbarButtonComponent, LaLinkEditorComponent],
  template: `
    <div
      #toolbarEl
      class="la-toolbar"
      role="toolbar"
      aria-label="Formatting options"
      (keydown)="onToolbarKeydown($event)"
      (focusin)="onToolbarFocusin($event)"
    >
      <div class="la-toolbar__group">
        <la-toolbar-button
          [controller]="controller()"
          [command]="undoCommand"
          label="Undo"
          [disabled]="!controller()?.canUndo()"
          >↩ Undo</la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [command]="redoCommand"
          label="Redo"
          [disabled]="!controller()?.canRedo()"
          >↪ Redo</la-toolbar-button
        >
      </div>

      <div class="la-toolbar__group">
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
      </div>

      <div class="la-toolbar__group">
        <la-toolbar-button [controller]="controller()" [handler]="toParagraph" label="Paragraph"
          >Normal text</la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [handler]="toH1"
          [active]="isHeading('h1')"
          label="Heading 1"
          >H1</la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [handler]="toH2"
          [active]="isHeading('h2')"
          label="Heading 2"
          >H2</la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [handler]="toH3"
          [active]="isHeading('h3')"
          label="Heading 3"
          >H3</la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [handler]="toQuote"
          mark="quote"
          label="Quote"
          >❝</la-toolbar-button
        >
      </div>

      <div class="la-toolbar__group">
        <la-toolbar-button
          [controller]="controller()"
          [handler]="toBulletList"
          [active]="isList('bullet')"
          label="Bulleted list"
          >• List</la-toolbar-button
        >
        <la-toolbar-button
          [controller]="controller()"
          [handler]="toNumberList"
          [active]="isList('number')"
          label="Numbered list"
          >1. List</la-toolbar-button
        >
      </div>

      <div class="la-toolbar__group">
        <la-toolbar-button
          #linkButton
          [controller]="controller()"
          [handler]="toggleLinkEditor"
          mark="link"
          [expanded]="linkOpen()"
          label="Link"
          >🔗 Link</la-toolbar-button
        >
      </div>
    </div>

    @if (linkOpen()) {
      <div class="la-toolbar__link-popover">
        <la-link-editor [controller]="controller()" (dismiss)="onLinkEditorClose()" />
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      position: relative;
    }
    .la-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem;
      padding: 0.25rem;
      border: 1px solid var(--la-ui-border, #d0d7de);
      border-radius: 0.375rem;
      background: var(--la-ui-bg, #ffffff);
    }
    .la-toolbar__group {
      display: flex;
      align-items: center;
      gap: 0.125rem;
    }
    .la-toolbar__group + .la-toolbar__group {
      border-left: 1px solid var(--la-ui-border, #d0d7de);
      margin-left: 0.125rem;
      padding-left: 0.375rem;
    }
    .la-toolbar__link-popover {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
      z-index: 20;
    }
  `,
})
export class LaToolbarComponent {
  readonly controller = input<LaEditorController | undefined>(undefined);

  private readonly toolbarEl = viewChild<ElementRef<HTMLElement>>('toolbarEl');
  private readonly linkButton = viewChild<LaToolbarButtonComponent>('linkButton');

  protected readonly undoCommand = UNDO_COMMAND;
  protected readonly redoCommand = REDO_COMMAND;
  protected readonly formatCommand = FORMAT_TEXT_COMMAND;

  /**
   * Reactive block-context state. Resolved on every commit through the update
   * listener (never during render), so the heading/list buttons can show the
   * precise tag/type instead of the coarse `heading`/`list` marks.
   */
  private readonly headingTag = signal<HeadingTagType | null>(null);
  private readonly listType = signal<ListType | null>(null);
  protected readonly linkOpen = signal(false);

  constructor() {
    effect((onCleanup) => {
      const controller = this.controller();
      if (controller === undefined) {
        return;
      }
      const off = controller.editor.registerUpdateListener(({ editorState }) => {
        editorState.read(
          () => {
            const selection = $getSelection();
            if (!$isRangeSelection(selection)) {
              this.headingTag.set(null);
              this.listType.set(null);
              return;
            }
            const anchor = selection.anchor.getNode();
            const heading = $findMatchingParent(anchor, $isHeadingNode);
            const list = $findMatchingParent(anchor, $isListNode);
            this.headingTag.set(heading?.getTag() ?? null);
            this.listType.set(list?.getListType() ?? null);
          },
          { editor: controller.editor },
        );
      });
      onCleanup(off);
    });

    // Roving tab stop (APG toolbar pattern): seeded after first render and
    // re-resolved whenever the controller or the history signals change —
    // Undo/Redo toggling `disabled` must never strand the stop on a
    // disabled button, or Tab would skip the whole toolbar.
    //
    // `afterRenderEffect`, not `effect`: the sync reads the `disabled` state
    // the template bindings produce, and a plain effect can overtake those
    // bindings within a tick — seeding or healing against a stale DOM would
    // strand the stop exactly when this is supposed to prevent it.
    afterRenderEffect(() => {
      const controller = this.controller();
      controller?.canUndo();
      controller?.canRedo();
      syncToolbarTabStops(this.toolbarEl()?.nativeElement);
    });
  }

  // --- Keyboard support (APG toolbar pattern) --------------------------------

  /** Arrow/Home/End navigation between the toolbar's buttons. */
  protected onToolbarKeydown(event: KeyboardEvent): void {
    handleToolbarKeydown(event, this.toolbarEl()?.nativeElement);
  }

  /** The roving tab stop follows focus inside the toolbar. */
  protected onToolbarFocusin(event: FocusEvent): void {
    handleToolbarFocusin(event, this.toolbarEl()?.nativeElement);
  }

  protected readonly isHeading = (tag: HeadingTagType): boolean => this.headingTag() === tag;
  protected readonly isList = (type: ListType): boolean => this.listType() === type;

  // --- Block types ---------------------------------------------------------

  private readonly setBlocks = ($createElement: () => ElementNode): void => {
    this.controller()?.update(() => {
      $setBlocksType($getSelection(), $createElement);
    });
  };

  protected readonly toParagraph = (): void => this.setBlocks(() => $createParagraphNode());
  protected readonly toH1 = (): void => this.setBlocks(() => $createHeadingNode('h1'));
  protected readonly toH2 = (): void => this.setBlocks(() => $createHeadingNode('h2'));
  protected readonly toH3 = (): void => this.setBlocks(() => $createHeadingNode('h3'));
  protected readonly toQuote = (): void => this.setBlocks(() => $createQuoteNode());

  // --- Lists ----------------------------------------------------------------

  /**
   * Toggle semantics: re-clicking the active list type removes the list
   * (`REMOVE_LIST_COMMAND`) — the insert commands alone only re-create the
   * same type over itself.
   */
  protected readonly toggleList = (type: ListType): void => {
    const controller = this.controller();
    if (controller === undefined) {
      return;
    }
    controller.exec(
      this.listType() === type
        ? REMOVE_LIST_COMMAND
        : type === 'bullet'
          ? INSERT_UNORDERED_LIST_COMMAND
          : INSERT_ORDERED_LIST_COMMAND,
    );
  };
  protected readonly toBulletList = (): void => this.toggleList('bullet');
  protected readonly toNumberList = (): void => this.toggleList('number');

  // --- Link ------------------------------------------------------------------

  protected readonly toggleLinkEditor = (): void => {
    const open = !this.linkOpen();
    this.linkOpen.set(open);
    if (!open) {
      this.focusLinkButton();
    }
  };

  /**
   * Closes the popover from its own side (Apply/Remove/Escape/✕) and returns
   * focus to the disclosure button: the popover's DOM — with its focused
   * control — disappears with `linkOpen`, and focus would otherwise fall to
   * the body.
   */
  protected onLinkEditorClose(): void {
    this.linkOpen.set(false);
    this.focusLinkButton();
  }

  private focusLinkButton(): void {
    this.linkButton()?.focus();
  }
}
