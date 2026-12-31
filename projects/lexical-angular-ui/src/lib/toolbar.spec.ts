import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  $getRoot,
  $getNodeByKey,
  $isElementNode,
  $isTextNode,
  UNDO_COMMAND,
  type LexicalNode,
} from 'lexical';
import { LaEditorController } from '@npeersab/lexical-angular';
import { LaToolbarComponent } from './toolbar';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Keys of every text node in document order (read outside any update). */
function textNodeKeys(controller: LaEditorController): string[] {
  const keys: string[] = [];
  controller.read(() => {
    const walk = (node: LexicalNode): void => {
      if ($isTextNode(node)) {
        keys.push(node.getKey());
      }
      if ($isElementNode(node)) {
        node.getChildren().forEach(walk);
      }
    };
    walk($getRoot());
  });
  return keys;
}

/** Select the whole text node at `index` through the editor selection. */
async function selectWholeText(controller: LaEditorController, index = 0): Promise<void> {
  const key = textNodeKeys(controller)[index];
  if (key === undefined) {
    throw new Error(`no text node at index ${index}`);
  }
  controller.update(() => {
    const node = $getNodeByKey(key);
    if ($isTextNode(node)) {
      node.select(0, node.getTextContentSize());
    }
  });
  await tick();
}

describe('LaToolbarComponent', () => {
  let fixture: ComponentFixture<LaToolbarComponent>;
  let component: LaToolbarComponent;
  let host: HTMLElement;
  let controller: LaEditorController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LaToolbarComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(LaToolbarComponent);
    component = fixture.componentInstance;
    host = document.createElement('div');
    document.body.appendChild(host);
    controller = new LaEditorController({ historyDelay: 0 });
    controller.mount(host);
    controller.setHtml('<p>Some selectable text</p>');
    fixture.componentRef.setInput('controller', controller);
    fixture.detectChanges();
    // Let the controller effect run (it registers the update listener the
    // heading/list pressed states ride on).
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    controller.destroy();
    host.remove();
    // The keyboard-nav specs attach the fixture root to the document; the
    // remove() is a no-op for the others.
    fixture.nativeElement.remove();
    fixture.destroy();
  });

  function button(label: string): HTMLButtonElement {
    const found = fixture.nativeElement.querySelector(`button[aria-label="${label}"]`);
    if (found === null) {
      throw new Error(`no button labelled "${label}"`);
    }
    return found as HTMLButtonElement;
  }

  it('renders the toolbar with its groups', () => {
    const toolbar = fixture.nativeElement.querySelector('[role="toolbar"]');
    expect(toolbar).not.toBeNull();
    for (const label of [
      'Undo',
      'Redo',
      'Bold',
      'Italic',
      'Underline',
      'Heading 1',
      'Bulleted list',
      'Link',
    ]) {
      expect(button(label)).toBeTruthy();
    }
  });

  it('bold applies the format and reflects the pressed state', async () => {
    await selectWholeText(controller);

    button('Bold').click();
    await tick();
    fixture.detectChanges();

    expect(controller.activeMarks().has('bold')).toBe(true);
    expect(button('Bold').getAttribute('aria-pressed')).toBe('true');
  });

  it('undo/redo bindings follow the history signals', async () => {
    expect(button('Undo').disabled).toBe(true);
    expect(button('Redo').disabled).toBe(true);

    await selectWholeText(controller);
    button('Bold').click();
    await tick();
    fixture.detectChanges();

    expect(button('Undo').disabled).toBe(false);
    expect(button('Redo').disabled).toBe(true);
  });

  it('H1 converts the selection and shows the precise heading state', async () => {
    await selectWholeText(controller);

    button('Heading 1').click();
    await tick();
    fixture.detectChanges();

    expect(controller.html()).toContain('<h1');
    expect(button('Heading 1').getAttribute('aria-pressed')).toBe('true');
    // H2/H3 stay unpressed: the state is per-tag, not the coarse 'heading' mark.
    expect(button('Heading 2').getAttribute('aria-pressed')).toBe('false');
  });

  it('the bullet list toggles on and off', async () => {
    await selectWholeText(controller);

    button('Bulleted list').click();
    await tick();
    fixture.detectChanges();
    expect(controller.html()).toContain('<ul');
    expect(button('Bulleted list').getAttribute('aria-pressed')).toBe('true');

    // Re-clicking the active type dispatches REMOVE_LIST_COMMAND.
    button('Bulleted list').click();
    await tick();
    fixture.detectChanges();
    expect(controller.html()).not.toContain('<ul');
    expect(button('Bulleted list').getAttribute('aria-pressed')).toBe('false');
  });

  it('the numbered list converts independently', async () => {
    await selectWholeText(controller);

    button('Numbered list').click();
    await tick();
    fixture.detectChanges();

    expect(controller.html()).toContain('<ol');
    expect(button('Numbered list').getAttribute('aria-pressed')).toBe('true');
  });

  it('the link button opens and closes the link editor popover', () => {
    expect(fixture.nativeElement.querySelector('la-link-editor')).toBeNull();
    expect(button('Link').getAttribute('aria-expanded')).toBe('false');

    button('Link').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('la-link-editor')).not.toBeNull();
    expect(button('Link').getAttribute('aria-expanded')).toBe('true');

    button('Link').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('la-link-editor')).toBeNull();
    expect(button('Link').getAttribute('aria-expanded')).toBe('false');
  });

  // --- Keyboard support (APG toolbar pattern) --------------------------------

  /** Dispatch a bubbling keydown at `from` (what a real key press looks like). */
  function pressKey(key: string, from: HTMLElement): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    from.dispatchEvent(event);
    return event;
  }

  function toolbarButtons(): HTMLButtonElement[] {
    const root = fixture.nativeElement as HTMLElement;
    return Array.from(root.querySelectorAll<HTMLButtonElement>('la-toolbar-button button'));
  }

  function tabStops(): HTMLButtonElement[] {
    return toolbarButtons().filter((b) => b.tabIndex === 0);
  }

  it('is a single tab stop with arrow-key navigation', () => {
    document.body.appendChild(fixture.nativeElement);

    // Seeded after first render: exactly one tab stop, on the first enabled
    // button (Undo/Redo start disabled).
    expect(tabStops().length).toBe(1);
    expect(tabStops()[0].getAttribute('aria-label')).toBe('Bold');

    // Tab lands on the stop; the stop follows focus.
    button('Bold').focus();
    expect(document.activeElement).toBe(button('Bold'));

    // Right arrow: focus + stop move to the next enabled button.
    pressKey('ArrowRight', button('Bold'));
    expect(document.activeElement).toBe(button('Italic'));
    expect(button('Italic').tabIndex).toBe(0);
    expect(button('Bold').tabIndex).toBe(-1);

    // Left arrow walks back.
    pressKey('ArrowLeft', button('Italic'));
    expect(document.activeElement).toBe(button('Bold'));

    // Wrap + skip disabled: from the first enabled button, Left lands on
    // the last enabled one — Undo/Redo are out of the navigation set.
    pressKey('ArrowLeft', button('Bold'));
    expect(document.activeElement).toBe(button('Link'));

    // Home/End jump to the ends.
    pressKey('Home', button('Link'));
    expect(document.activeElement).toBe(button('Bold'));
    pressKey('End', button('Bold'));
    expect(document.activeElement).toBe(button('Link'));
  });

  it('leaves the link editor input to its own keys', () => {
    document.body.appendChild(fixture.nativeElement);
    button('Link').click();
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(input).toBeTruthy();
    input.focus();
    const event = pressKey('ArrowRight', input);

    // The toolbar handler ignores non-button targets: the key reaches the
    // input's own cursor handling unprevented, and focus stays put.
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(input);
  });

  it('returns focus to the Link button when the popover closes', async () => {
    document.body.appendChild(fixture.nativeElement);
    button('Link').click();
    fixture.detectChanges();
    // The popover's input autofocuses (afterNextRender).
    await fixture.whenStable();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input');
    expect(document.activeElement).toBe(input);

    // Closing from the popover side (✕) returns focus to the disclosure:
    // the popover's DOM — with its focused control — disappears with the
    // close, and focus would otherwise fall to the body.
    const close = fixture.nativeElement.querySelector(
      'button[aria-label="Close link editor"]',
    ) as HTMLButtonElement;
    close.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('la-link-editor')).toBeNull();
    expect(document.activeElement).toBe(button('Link'));
  });

  it('moves the tab stop off Undo when it becomes disabled', async () => {
    document.body.appendChild(fixture.nativeElement);
    await selectWholeText(controller);
    button('Bold').click();
    await tick();
    fixture.detectChanges();
    expect(button('Undo').disabled).toBe(false);

    // Focus Undo: it becomes the roving tab stop.
    button('Undo').focus();
    expect(button('Undo').tabIndex).toBe(0);

    // Focus leaves the toolbar, then the edit is undone: canUndo flips to
    // false and Undo becomes disabled — the stop must hand over to an
    // enabled button instead of stranding Tab on a disabled one.
    (document.activeElement as HTMLElement).blur();
    controller.exec(UNDO_COMMAND);
    await tick();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(button('Undo').disabled).toBe(true);
    expect(tabStops().length).toBe(1);
    expect(tabStops()[0].disabled).toBe(false);
  });
});
