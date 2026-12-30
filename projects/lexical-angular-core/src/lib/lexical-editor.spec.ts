import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  CONTROLLED_TEXT_INSERTION_COMMAND,
} from 'lexical';
import { LexicalEditorComponent } from './lexical-editor';

describe('LexicalEditorComponent', () => {
  let component: LexicalEditorComponent;
  let fixture: ComponentFixture<LexicalEditorComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LexicalEditorComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(LexicalEditorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    component.ngOnDestroy();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('seeds the empty document with a paragraph so it is immediately editable', async () => {
    // A fresh root with no children reconciles to a contenteditable with no
    // block element to place a caret in, which silently swallows the first
    // keystroke. The component must seed the canonical empty paragraph.
    await new Promise((resolve) => setTimeout(resolve, 0));

    const { root } = component.editor.getEditorState().toJSON();
    expect(root.children.length).toBe(1);
    expect(root.children[0].type).toBe('paragraph');
    expect(component.text()).toBe('');
  });

  it('applies intercepted keystrokes through the rich-text command layer', async () => {
    // An intercepted keystroke (beforeinput into an empty block) dispatches
    // CONTROLLED_TEXT_INSERTION_COMMAND; the registerRichText handler must be
    // wired for it to actually mutate the document.
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Give the editor a real DOM selection inside the seeded paragraph —
    // the state a click leaves behind — because a new update re-resolves
    // the selection from the DOM.
    const contentEl = fixture.nativeElement.querySelector(
      '.la-editor__content',
    ) as HTMLElement;
    contentEl.focus();
    const paragraphEl = contentEl.querySelector('p');
    if (!paragraphEl) {
      throw new Error('seeded paragraph was not rendered');
    }
    const range = document.createRange();
    range.setStart(paragraphEl, 0);
    range.collapse(true);
    const domSelection = window.getSelection();
    domSelection?.removeAllRanges();
    domSelection?.addRange(range);

    component.editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, 'x');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(component.text()).toBe('x');
    expect(component.html()).toContain('x');
  });

  it('exposes editor content as html and text signals', async () => {
    component.editor.update(() => {
      const root = $getRoot();
      root.clear();
      const paragraph = $createParagraphNode();
      paragraph.append($createTextNode('Hello Lexical'));
      root.append(paragraph);
    });

    // Let Lexical flush its commit (synchronous or microtask) before asserting.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(component.text()).toContain('Hello Lexical');
    expect(component.html()).toContain('Hello Lexical');
  });
});