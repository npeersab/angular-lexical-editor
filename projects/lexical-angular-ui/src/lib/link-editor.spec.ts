import { ComponentFixture, TestBed } from '@angular/core/testing';
import { $getRoot, $getNodeByKey, $isElementNode, $isTextNode, type LexicalNode } from 'lexical';
import { LaEditorController, TOGGLE_LINK_COMMAND } from '@npeersab/lexical-angular';
import { LaLinkEditorComponent } from './link-editor';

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

describe('LaLinkEditorComponent', () => {
  let fixture: ComponentFixture<LaLinkEditorComponent>;
  let component: LaLinkEditorComponent;
  let host: HTMLElement;
  let controller: LaEditorController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LaLinkEditorComponent],
    }).compileComponents();
    host = document.createElement('div');
    document.body.appendChild(host);
    controller = new LaEditorController({ historyDelay: 0 });
    controller.mount(host);
    controller.setHtml('<p>Some selectable text</p>');
  });

  afterEach(() => {
    controller.destroy();
    host.remove();
    // The autofocus specs attach the fixture root to the document; remove()
    // is a no-op for the detached ones.
    fixture.nativeElement.remove();
    fixture.destroy();
  });

  /**
   * (Re)create the component — consumers render it conditionally, so each
   * open is a fresh instance.
   *
   * `attach` puts the fixture root in the document BEFORE the first render:
   * `focus()` is a no-op on a detached element, and the autofocus render
   * hook runs with the first render — a popover only autofocuses when it is
   * actually on screen, exactly as in a real app.
   */
  function createEditor(attach = false): LaLinkEditorComponent {
    fixture = TestBed.createComponent(LaLinkEditorComponent);
    component = fixture.componentInstance;
    if (attach) {
      document.body.appendChild(fixture.nativeElement);
    }
    fixture.componentRef.setInput('controller', controller);
    fixture.detectChanges();
    return component;
  }

  function input(): HTMLInputElement {
    return fixture.nativeElement.querySelector('input');
  }

  function applyButton(): HTMLButtonElement {
    const found = fixture.nativeElement.querySelector('.la-link-editor__button--primary');
    if (found === null) {
      throw new Error('no apply button');
    }
    return found as HTMLButtonElement;
  }

  it('applies the URL as a link and emits dismiss', async () => {
    await selectWholeText(controller);
    createEditor();
    const closeSpy = jasmine.createSpy('dismiss');
    component.dismiss.subscribe(closeSpy);

    component.url.set('https://example.com');
    fixture.detectChanges();
    applyButton().click();
    await tick();

    expect(controller.html()).toContain('href="https://example.com"');
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('formats bare domains through formatUrl', async () => {
    await selectWholeText(controller);
    createEditor();

    component.url.set('example.com');
    fixture.detectChanges();
    applyButton().click();
    await tick();

    expect(controller.html()).toContain('href="https://example.com"');
  });

  it('prefills from the selection’s current link', async () => {
    await selectWholeText(controller);
    controller.exec(TOGGLE_LINK_COMMAND, 'https://example.com');
    await tick();

    const created = createEditor();
    expect(created.url()).toBe('https://example.com');
    expect(created.hasLink()).toBe(true);
    // The Remove button only shows when there is a link to remove.
    expect(fixture.nativeElement.textContent).toContain('Remove');
  });

  it('remove unwraps the link and emits dismiss', async () => {
    await selectWholeText(controller);
    controller.exec(TOGGLE_LINK_COMMAND, 'https://example.com');
    await tick();
    await selectWholeText(controller);

    createEditor();
    const closeSpy = jasmine.createSpy('dismiss');
    component.dismiss.subscribe(closeSpy);

    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ) as HTMLButtonElement[];
    const removeButton = buttons.find((b) => b.textContent === 'Remove');
    expect(removeButton).toBeTruthy();
    removeButton?.click();
    await tick();

    expect(controller.html()).not.toContain('<a');
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('apply is disabled for an empty URL', () => {
    createEditor();
    expect(applyButton().disabled).toBe(true);
  });

  it('escape emits dismiss', () => {
    createEditor();
    const closeSpy = jasmine.createSpy('dismiss');
    component.dismiss.subscribe(closeSpy);

    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('enter applies', async () => {
    await selectWholeText(controller);
    createEditor();

    component.url.set('https://example.com');
    fixture.detectChanges();
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await tick();

    expect(controller.html()).toContain('href="https://example.com"');
  });

  it('focuses the URL input when it opens', async () => {
    await selectWholeText(controller);
    createEditor(true);
    // The autofocus rides `afterNextRender` (the function API the class
    // hooks do not replace in zoneless): flush the scheduler so the render
    // hook runs.
    await fixture.whenStable();
    fixture.detectChanges();

    expect(document.activeElement).toBe(input());
  });

  it('selects the prefilled URL when it opens', async () => {
    await selectWholeText(controller);
    controller.exec(TOGGLE_LINK_COMMAND, 'https://example.com');
    await tick();

    createEditor(true);
    await fixture.whenStable();
    fixture.detectChanges();

    const inputEl = input();
    expect(inputEl.value).toBe('https://example.com');
    expect(document.activeElement).toBe(inputEl);
    // The autofocus also selects the content, so typing replaces the URL.
    expect(inputEl.selectionStart).toBe(0);
    expect(inputEl.selectionEnd).toBe(inputEl.value.length);
  });
});
