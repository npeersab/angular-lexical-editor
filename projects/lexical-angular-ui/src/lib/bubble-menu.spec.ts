import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LaEditorController } from '@npeersab/lexical-angular';
import { LaBubbleMenuComponent } from './bubble-menu';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('LaBubbleMenuComponent', () => {
  let fixture: ComponentFixture<LaBubbleMenuComponent>;
  let component: LaBubbleMenuComponent;
  let host: HTMLElement;
  let scroller: HTMLElement;
  let outside: HTMLElement;
  let controller: LaEditorController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LaBubbleMenuComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(LaBubbleMenuComponent);
    component = fixture.componentInstance;
    host = document.createElement('div');
    // The real `<la-editor>` root is contenteditable (its template provides
    // the attribute; Lexical's `setRootElement` only styles the element).
    // The spec harness must mirror that precondition — without it the root
    // is not script-focusable and the focus-restoration specs cannot assert
    // what they pin.
    host.contentEditable = 'true';
    // The editor sits inside a short scrollable box so the reposition spec
    // can move the selection's rect with a real scroll. With the one-paragraph
    // default content the box never overflows, so the other specs are
    // unaffected.
    scroller = document.createElement('div');
    scroller.style.height = '60px';
    scroller.style.overflowY = 'auto';
    scroller.appendChild(host);
    document.body.appendChild(scroller);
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
    scroller.remove();
    outside.remove();
    // The keyboard-nav specs attach the fixture root to the document; the
    // remove() is a no-op for the others.
    fixture.nativeElement.remove();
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

  it('repositions on scroll and resize', async () => {
    // Tall content so the 60px scroller actually overflows and scrolling
    // moves the selection's rect for real.
    controller.setHtml(
      Array.from({ length: 12 }, (_, index) => `<p>paragraph ${index}</p>`).join(''),
    );
    const range = selectEditorText();
    await selectionPass();
    fixture.detectChanges();

    const menu = fixture.nativeElement.querySelector('.la-bubble-menu');
    expect(menu).not.toBeNull();
    const top1 = parseFloat((menu as HTMLElement).style.top);
    expect(top1).toBeCloseTo(range.getBoundingClientRect().top, 0);

    // Scroll: the rect moves; the scroll listener (window, capture) must
    // re-resolve the position to the new rect. The dispatch guarantees
    // delivery — a real programmatic scroll also fires the event, and the
    // duplicate sync is a no-op (signals skip equal values).
    scroller.scrollTop = 40;
    scroller.dispatchEvent(new Event('scroll'));
    await tick();
    fixture.detectChanges();

    const top2 = parseFloat(menu!.style.top);
    expect(top2).toBeCloseTo(range.getBoundingClientRect().top, 0);
    expect(top2).toBeLessThan(top1);

    // Resize: move the rect again, but only fire `resize` — synchronously,
    // before the queued scroll event can land — so the reposition can only
    // have come from the resize listener.
    scroller.scrollTop = 80;
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();

    const top3 = parseFloat(menu!.style.top);
    expect(top3).toBeCloseTo(range.getBoundingClientRect().top, 0);
    expect(top3).toBeLessThan(top2);
  });

  it('registers and tears down all four listeners with the controller', async () => {
    // Detach the harness controller first: the effect's cleanup removes the
    // listeners registered in beforeEach (unspied — fine), and the spies
    // below capture exactly the registrations this spec drives.
    fixture.componentRef.setInput('controller', undefined);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const winAdd = spyOn(window, 'addEventListener').and.callThrough();
    const winRemove = spyOn(window, 'removeEventListener').and.callThrough();
    const docAdd = spyOn(document, 'addEventListener').and.callThrough();
    const docRemove = spyOn(document, 'removeEventListener').and.callThrough();

    // Wrap the update-listener registration so the off-functions the effect
    // captures are observable: the real registration still runs, and the
    // effect stores the wrapper (which calls through to it).
    const realRegister = controller.editor.registerUpdateListener.bind(controller.editor);
    const offUpdates: jasmine.Spy[] = [];
    const registerSpy = spyOn(controller.editor, 'registerUpdateListener').and.callFake(
      (listener: Parameters<LaEditorController['editor']['registerUpdateListener']>[0]) => {
        const off = realRegister(listener);
        const wrapper = jasmine.createSpy('offUpdate', off);
        offUpdates.push(wrapper);
        return wrapper;
      },
    );

    /** The captured `sync` references, one per listener type. */
    const captured = (): {
      scroll: EventListener;
      resize: EventListener;
      selectionchange: EventListener;
    } => {
      const scroll = winAdd.calls
        .allArgs()
        .find(
          ([type, , opts]) =>
            type === 'scroll' && (opts as AddEventListenerOptions | undefined)?.capture === true,
        );
      const resize = winAdd.calls
        .allArgs()
        .find(
          ([type, , opts]) =>
            type === 'resize' && (opts as AddEventListenerOptions | undefined)?.passive === true,
        );
      const selectionchange = docAdd.calls.allArgs().find(([type]) => type === 'selectionchange');
      expect(scroll).toBeTruthy();
      expect(resize).toBeTruthy();
      expect(selectionchange).toBeTruthy();
      return {
        scroll: scroll![1] as EventListener,
        resize: resize![1] as EventListener,
        selectionchange: selectionchange![1] as EventListener,
      };
    };

    const settle = async (): Promise<void> => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    // --- Registration -------------------------------------------------------
    fixture.componentRef.setInput('controller', controller);
    await settle();

    const refs = captured();
    expect(registerSpy).toHaveBeenCalledTimes(1);
    expect(offUpdates.length).toBe(1);

    // --- Controller swap: cleanup runs, nothing re-registers ----------------
    fixture.componentRef.setInput('controller', undefined);
    await settle();

    expect(winRemove).toHaveBeenCalledWith('scroll', refs.scroll, { capture: true });
    expect(winRemove).toHaveBeenCalledWith('resize', refs.resize);
    expect(docRemove).toHaveBeenCalledWith('selectionchange', refs.selectionchange);
    expect(offUpdates[0]).toHaveBeenCalledTimes(1);
    // The undefined controller registers nothing.
    expect(winAdd.calls.allArgs().filter(([type]) => type === 'scroll').length).toBe(1);

    // --- Swap back: the same handler re-registers ---------------------------
    fixture.componentRef.setInput('controller', controller);
    await settle();

    expect(winAdd.calls.allArgs().filter(([type]) => type === 'scroll').length).toBe(2);
    expect(registerSpy).toHaveBeenCalledTimes(2);
    expect(offUpdates.length).toBe(2);

    // --- Destroy: the effect's cleanup runs with the component -------------
    fixture.destroy();

    expect(winRemove).toHaveBeenCalledWith('scroll', refs.scroll, { capture: true });
    expect(winRemove).toHaveBeenCalledWith('resize', refs.resize);
    expect(docRemove).toHaveBeenCalledWith('selectionchange', refs.selectionchange);
    expect(offUpdates[1]).toHaveBeenCalledTimes(1);
  });

  // --- Keyboard support (APG toolbar pattern) --------------------------------

  it('is a single tab stop with arrow-key navigation', async () => {
    selectEditorText();
    await selectionPass();
    fixture.detectChanges();
    // Let the tab-stop seed effect run (it rides the visibility signal and
    // the menu element query).
    await fixture.whenStable();
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);

    const menuButton = (label: string): HTMLButtonElement => {
      const found = fixture.nativeElement.querySelector(`button[aria-label="${label}"]`);
      if (found === null) {
        throw new Error(`no button labelled "${label}"`);
      }
      return found as HTMLButtonElement;
    };
    const root = fixture.nativeElement as HTMLElement;
    const tabStops = (): HTMLButtonElement[] =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('la-toolbar-button button')).filter(
        (b) => b.tabIndex === 0,
      );

    // Seeded when the menu appears: one stop on the first button.
    expect(tabStops().length).toBe(1);
    expect(tabStops()[0].getAttribute('aria-label')).toBe('Bold');

    const pressKey = (key: string, from: HTMLElement): void => {
      from.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    };

    menuButton('Bold').focus();
    pressKey('ArrowRight', menuButton('Bold'));
    expect(document.activeElement).toBe(menuButton('Italic'));
    expect(menuButton('Italic').tabIndex).toBe(0);
    expect(menuButton('Bold').tabIndex).toBe(-1);

    // Wrap + End jump.
    pressKey('ArrowLeft', menuButton('Italic'));
    pressKey('ArrowLeft', menuButton('Bold'));
    expect(document.activeElement).toBe(menuButton('Link'));
    pressKey('Home', menuButton('Link'));
    expect(document.activeElement).toBe(menuButton('Bold'));
  });

  it('returns focus to the editor root when the popover closes', async () => {
    selectEditorText();
    await selectionPass();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);

    const linkButton = fixture.nativeElement.querySelector(
      'button[aria-label="Link"]',
    ) as HTMLButtonElement;
    linkButton.click();
    fixture.detectChanges();
    // The popover's input autofocuses — it owns focus + the DOM selection
    // while open.
    await fixture.whenStable();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input');
    expect(document.activeElement).toBe(input);

    closeViaCross();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('la-link-editor')).toBeNull();
    // The close re-resolves against the DOM selection (inside the input, so
    // outside the editor) — the menu hides — and focus lands back on the
    // editor root, where Lexical restores the selection on focus.
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(host);
  });

  /** Click the popover's ✕ (the consumer-side close path). */
  function closeViaCross(): void {
    const close = fixture.nativeElement.querySelector(
      'button[aria-label="Close link editor"]',
    ) as HTMLButtonElement;
    expect(close).toBeTruthy();
    close.click();
  }
});
