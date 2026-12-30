import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  $getRoot,
  $getNodeByKey,
  $isElementNode,
  $isTextNode,
  FORMAT_TEXT_COMMAND,
  type LexicalNode,
} from 'lexical';
import { LaEditorController } from '@npeersab/lexical-angular';
import { LaToolbarButtonComponent } from './toolbar-button';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Keys of every text node in document order. Read OUTSIDE any update: the
 * single-argument `editor.read` defaults to force-commit mode, and nesting a
 * read inside an update commits mid-flight (which the dev-only freeze
 * guarantee then rejects on the next point mutation).
 */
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

describe('LaToolbarButtonComponent', () => {
  let fixture: ComponentFixture<LaToolbarButtonComponent>;
  let component: LaToolbarButtonComponent;
  let host: HTMLElement;
  let controller: LaEditorController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LaToolbarButtonComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(LaToolbarButtonComponent);
    component = fixture.componentInstance;
    host = document.createElement('div');
    document.body.appendChild(host);
    controller = new LaEditorController({ historyDelay: 0 });
    controller.mount(host);
    controller.setHtml('<p>Some selectable text</p>');
    fixture.componentRef.setInput('controller', controller);
    fixture.detectChanges();
  });

  afterEach(() => {
    controller.destroy();
    host.remove();
    fixture.destroy();
  });

  function button(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('button');
  }

  it('dispatches the command with its payload on click', async () => {
    await selectWholeText(controller);

    fixture.componentRef.setInput('command', FORMAT_TEXT_COMMAND);
    fixture.componentRef.setInput('payload', 'bold');
    fixture.detectChanges();

    button().click();
    await tick();
    fixture.detectChanges();

    expect(controller.activeMarks().has('bold')).toBe(true);
  });

  it('a handler takes precedence over the command', async () => {
    await selectWholeText(controller);
    const handler = jasmine.createSpy('handler');
    fixture.componentRef.setInput('handler', handler);
    fixture.componentRef.setInput('command', FORMAT_TEXT_COMMAND);
    fixture.componentRef.setInput('payload', 'bold');
    fixture.detectChanges();

    button().click();
    await tick();

    expect(handler).toHaveBeenCalledTimes(1);
    // The command never ran: no format was applied.
    expect(controller.activeMarks().has('bold')).toBe(false);
  });

  it('no-ops while the controller is undefined', () => {
    fixture.componentRef.setInput('controller', undefined);
    const handler = jasmine.createSpy('handler');
    fixture.componentRef.setInput('handler', handler);
    fixture.componentRef.setInput('command', FORMAT_TEXT_COMMAND);
    fixture.detectChanges();

    expect(() => button().click()).not.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });

  it('the mark drives the pressed state and aria-pressed', async () => {
    fixture.componentRef.setInput('mark', 'bold');
    fixture.detectChanges();
    expect(button().getAttribute('aria-pressed')).toBe('false');

    await selectWholeText(controller);
    fixture.componentRef.setInput('command', FORMAT_TEXT_COMMAND);
    fixture.componentRef.setInput('payload', 'bold');
    button().click();
    await tick();
    fixture.detectChanges();

    expect(button().getAttribute('aria-pressed')).toBe('true');
    expect(button().className).toContain('la-toolbar-button--active');
  });

  it('no mark means no aria-pressed (not a toggle button)', () => {
    fixture.componentRef.setInput('command', FORMAT_TEXT_COMMAND);
    fixture.detectChanges();
    expect(button().hasAttribute('aria-pressed')).toBe(false);
  });

  it('the active input overrides the mark lookup', () => {
    fixture.componentRef.setInput('mark', 'bold');
    fixture.componentRef.setInput('active', true);
    fixture.detectChanges();
    // The 'bold' mark is not active, but the explicit override wins.
    expect(button().getAttribute('aria-pressed')).toBe('true');
  });

  it('expanded renders aria-expanded; absent by default', () => {
    // Plain action buttons carry no aria-expanded (it is for disclosures).
    expect(button().hasAttribute('aria-expanded')).toBe(false);

    fixture.componentRef.setInput('expanded', false);
    fixture.detectChanges();
    expect(button().getAttribute('aria-expanded')).toBe('false');

    fixture.componentRef.setInput('expanded', true);
    fixture.detectChanges();
    expect(button().getAttribute('aria-expanded')).toBe('true');
  });

  it('prevents the default mousedown so the editor selection survives', () => {
    // Without preventDefault, clicking a toolbar button moves focus and
    // collapses the selection the command would act on.
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    button().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('disabled blocks the click', async () => {
    await selectWholeText(controller);
    fixture.componentRef.setInput('command', FORMAT_TEXT_COMMAND);
    fixture.componentRef.setInput('payload', 'bold');
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();

    button().click();
    await tick();

    expect(button().disabled).toBe(true);
    expect(controller.activeMarks().has('bold')).toBe(false);
  });
});
