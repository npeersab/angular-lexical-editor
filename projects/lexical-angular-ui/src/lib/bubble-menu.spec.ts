import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LaEditorController } from '@npeersab/lexical-angular';
import { LaBubbleMenuComponent } from './bubble-menu';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('LaBubbleMenuComponent', () => {
  let fixture: ComponentFixture<LaBubbleMenuComponent>;
  let component: LaBubbleMenuComponent;
  let host: HTMLElement;
  let outside: HTMLElement;
  let controller: LaEditorController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LaBubbleMenuComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(LaBubbleMenuComponent);
    component = fixture.componentInstance;
    host = document.createElement('div');
    document.body.appendChild(host);
    outside = document.createElement('div');
    outside.innerHTML = '<p>outside text</p>';
    document.body.appendChild(outside);
    controller = new LaEditorController({ historyDelay: 0 });
    controller.mount(host);
    controller.setHtml('<p>Some selectable text</p>');
    fixture.componentRef.setInput('controller', controller);
    fixture.detectChanges();
    // Let the controller effect run (it registers the update listener the
    // visibility rides on).
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    controller.destroy();
    host.remove();
    outside.remove();
    fixture.destroy();
  });

  /**
   * The first TEXT node under `root` (the editor wraps text in spans, so
   * `firstChild` may be an element — and Range offsets on an element count
   * child nodes, not characters).
   */
  function firstTextNode(root: ParentNode): Text {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const node = walker.nextNode();
    if (node === null) {
      throw new Error('no text node rendered');
    }
    return node as Text;
  }

  /** Put a real DOM selection over the editor's first text node. */
  function selectEditorText(): Range {
    host.focus();
    const textNode = firstTextNode(host);
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, textNode.length);
    const domSelection = window.getSelection();
    domSelection?.removeAllRanges();
    domSelection?.addRange(range);
    return range;
  }

  /** Put a real DOM selection outside the editor. */
  function selectOutsideText(): void {
    const textNode = firstTextNode(outside);
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, textNode.length);
    const domSelection = window.getSelection();
    domSelection?.removeAllRanges();
    domSelection?.addRange(range);
  }

  /**
   * Let the listeners re-resolve: `selectionchange` fires as a task after the
   * DOM selection moves (the primary driver), and the empty update gives the
   * commit path a chance too. Both are harmless when they no-op.
   */
  async function selectionPass(): Promise<void> {
    controller.update(() => {});
    await tick();
  }

  function menu(): HTMLElement | null {
    return fixture.nativeElement.querySelector('.la-bubble-menu');
  }

  it('is hidden without a selection', () => {
    expect(menu()).toBeNull();
  });

  it('shows above a selection inside the editor', async () => {
    const range = selectEditorText();
    await selectionPass();
    fixture.detectChanges();

    const element = menu();
    expect(element).not.toBeNull();
    const rect = range.getBoundingClientRect();
    expect(parseFloat(element!.style.left)).toBeCloseTo(rect.left + rect.width / 2, 0);
    expect(parseFloat(element!.style.top)).toBeCloseTo(rect.top, 0);
  });

  it('hides when the selection collapses', async () => {
    const range = selectEditorText();
    await selectionPass();
    fixture.detectChanges();
    expect(menu()).not.toBeNull();

    range.collapse(true);
    await selectionPass();
    fixture.detectChanges();
    expect(menu()).toBeNull();
  });

  it('hides when the selection leaves the editor', async () => {
    selectEditorText();
    await selectionPass();
    fixture.detectChanges();
    expect(menu()).not.toBeNull();

    selectOutsideText();
    await selectionPass();
    fixture.detectChanges();
    expect(menu()).toBeNull();
  });

  it('stays frozen while its link popover is open, resumes hiding after close', async () => {
    selectEditorText();
    await selectionPass();
    fixture.detectChanges();
    expect(menu()).not.toBeNull();

    // Open the link popover from the bubble menu.
    const linkButton = fixture.nativeElement.querySelector(
      'button[aria-label="Link"]',
    ) as HTMLButtonElement;
    expect(linkButton).toBeTruthy();
    linkButton.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('la-link-editor')).not.toBeNull();

    // While the popover is open its input owns the DOM selection — a
    // selection leaving the editor must NOT hide the menu (the popover
    // would vanish from under the user mid-edit).
    selectOutsideText();
    await selectionPass();
    fixture.detectChanges();
    expect(menu()).not.toBeNull();

    // Closing the popover resumes the visibility rules. Prove it: a fresh
    // selection inside the editor re-shows the menu (the freeze is over),
    // then a selection leaving the editor hides it again.
    const closeButton = fixture.nativeElement.querySelector(
      'button[aria-label="Close link editor"]',
    ) as HTMLButtonElement;
    closeButton.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('la-link-editor')).toBeNull();
    // The close re-resolves immediately (the DOM selection is outside the
    // editor at this point) — no stale menu left between the close and the
    // next DOM event.
    expect(menu()).toBeNull();

    selectEditorText();
    await selectionPass();
    fixture.detectChanges();
    expect(menu()).not.toBeNull();

    selectOutsideText();
    await selectionPass();
    fixture.detectChanges();
    expect(menu()).toBeNull();
  });

  it('re-resolves when the link button itself closes the popover', async () => {
    selectEditorText();
    await selectionPass();
    fixture.detectChanges();
    expect(menu()).not.toBeNull();

    const linkButton = fixture.nativeElement.querySelector(
      'button[aria-label="Link"]',
    ) as HTMLButtonElement;

    // Open the popover (autofocus moves the DOM selection into its input).
    linkButton.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('la-link-editor')).not.toBeNull();

    // Freeze: the selection leaves the editor while the popover is open.
    selectOutsideText();
    await selectionPass();
    fixture.detectChanges();
    expect(menu()).not.toBeNull();

    // Close via the link button itself (not the ✕): the menu must
    // re-resolve at the moment of close — the selection is outside.
    linkButton.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('la-link-editor')).toBeNull();
    expect(menu()).toBeNull();
  });

  it('formats through the bubble button', async () => {
    selectEditorText();
    await selectionPass();
    fixture.detectChanges();

    const bold = fixture.nativeElement.querySelector('button[aria-label="Bold"]');
    expect(bold).toBeTruthy();
    bold.click();
    await tick();
    fixture.detectChanges();

    expect(controller.activeMarks().has('bold')).toBe(true);
  });
});
