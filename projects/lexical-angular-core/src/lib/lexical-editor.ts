import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import {
  $createParagraphNode,
  $getRoot,
  createEditor,
  LineBreakNode,
  type LexicalEditor,
  ParagraphNode,
  RootNode,
  TabNode,
  TextNode,
} from 'lexical';
import { $generateHtmlFromNodes } from '@lexical/html';
import { registerRichText } from '@lexical/rich-text';

/**
 * Headless Angular wrapper around a Lexical editor.
 *
 * Mounts a Lexical `Editor` onto a `contenteditable` host element and bridges
 * its state into Angular signals (`html` / `text`) so consumers can react to
 * content changes with `OnPush` + zoneless change detection.
 *
 * @milestone 0 spike — minimal node set (root/paragraph/text/linebreak/tab)
 * plus the `registerRichText` mutation-command layer (without it, intercepted
 * keystrokes dispatch CONTROLLED_TEXT_INSERTION_COMMAND into the void).
 * Rich-text nodes, forms integration and custom structured nodes land in
 * later milestones.
 */
@Component({
  selector: 'la-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #root class="la-editor__content" contenteditable="true"></div>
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
export class LexicalEditorComponent implements OnInit, OnDestroy {
  @ViewChild('root', { static: true })
  private readonly rootRef!: ElementRef<HTMLDivElement>;

  /**
   * Injected optionally so the component works in both zone-based and zoneless
   * apps. When an `NgZone` is present the editor is mounted outside it, so
   * per-keystroke Lexical events don't trigger change-detection passes; when
   * absent (zoneless) the signals alone drive change detection.
   */
  private readonly zone = inject(NgZone, { optional: true });

  /** The underlying Lexical editor instance (escape hatch). */
  readonly editor: LexicalEditor = createEditor({
    namespace: 'lexical-angular-editor',
    nodes: [RootNode, ParagraphNode, TextNode, LineBreakNode, TabNode],
    onError: (error) => console.error('[la-editor]', error),
  });

  /** Reactive HTML serialization of the editor content. */
  readonly html = signal('');
  /** Reactive plain-text content of the editor. */
  readonly text = signal('');

  private unregisterUpdateListener: (() => void) | undefined;
  private disposeRichText: (() => void) | undefined;

  ngOnInit(): void {
    const mount = (): void => {
      this.editor.setRootElement(this.rootRef.nativeElement);

      // Core Lexical ships the update engine and nodes, but the editing
      // behavior layer — most importantly the CONTROLLED_TEXT_INSERTION_COMMAND
      // handler that applies intercepted keystrokes — lives in
      // `registerRichText`. Without it, input into an empty block is silently
      // swallowed (beforeinput is prevented, nothing is inserted).
      this.disposeRichText = registerRichText(this.editor);

      // A root with no children is not Lexical's canonical empty document:
      // it reconciles to a contenteditable with no block element to place a
      // caret in, so the first keystroke is silently swallowed (beforeinput
      // is prevented, nothing is inserted). `createEditor` starts with an
      // empty root, so seed the canonical single empty paragraph here — the
      // same recovery Lexical applies in `setEditorState` for empty states
      // arriving from outside the editor.
      this.editor.update(() => {
        const root = $getRoot();
        if (root.getChildrenSize() === 0) {
          root.append($createParagraphNode());
        }
      });

      this.unregisterUpdateListener = this.editor.registerUpdateListener(
        ({ editorState }) => {
          editorState.read(
            () => {
              this.html.set($generateHtmlFromNodes(this.editor, null));
              this.text.set($getRoot().getTextContent());
            },
            { editor: this.editor },
          );
        },
      );
    };

    if (this.zone) {
      this.zone.runOutsideAngular(mount);
    } else {
      mount();
    }
  }

  ngOnDestroy(): void {
    this.unregisterUpdateListener?.();
    this.disposeRichText?.();
    this.editor.setRootElement(null);
  }
}