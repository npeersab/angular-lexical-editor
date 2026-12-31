import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { form, FormField } from '@angular/forms/signals';
import { By } from '@angular/platform-browser';
import { CONTROLLED_TEXT_INSERTION_COMMAND } from 'lexical';
import { LaEditorController } from './editor.controller';
import { LexicalEditorComponent } from './lexical-editor';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

@Component({
  standalone: true,
  imports: [LexicalEditorComponent, FormsModule],
  template: '<la-editor [(ngModel)]="value" />',
})
class NgModelHostComponent {
  value = '<p>initial</p>';
}

@Component({
  standalone: true,
  imports: [LexicalEditorComponent, ReactiveFormsModule],
  template: '<la-editor [formControl]="control" />',
})
class ReactiveHostComponent {
  control = new FormControl('<p>initial</p>');
}

@Component({
  standalone: true,
  imports: [LexicalEditorComponent, ReactiveFormsModule],
  template: '<la-editor [formControl]="control" />',
})
class DisabledReactiveHostComponent {
  control = new FormControl({ value: '<p>initial</p>', disabled: true });
}

@Component({
  standalone: true,
  imports: [LexicalEditorComponent, FormField],
  template: '<la-editor [formField]="formCtl.body" />',
})
class SignalFormsHostComponent {
  model = signal({ body: '<p>initial</p>' });
  formCtl = form(this.model);
}

/** Put a real DOM selection at the start of the first paragraph. */
function selectFirstParagraph(contentEl: HTMLElement): void {
  contentEl.focus();
  const paragraphEl = contentEl.querySelector('p');
  if (!paragraphEl) {
    throw new Error('no paragraph rendered');
  }
  const range = document.createRange();
  range.setStart(paragraphEl, 0);
  range.collapse(true);
  const domSelection = window.getSelection();
  domSelection?.removeAllRanges();
  domSelection?.addRange(range);
}

describe('LexicalEditorComponent', () => {
  let created: ComponentFixture<LexicalEditorComponent>[];

  beforeEach(async () => {
    created = [];
    await TestBed.configureTestingModule({
      imports: [LexicalEditorComponent, FormsModule],
    }).compileComponents();
  });

  afterEach(() => {
    for (const fixture of created) {
      fixture.destroy();
    }
  });

  function create(): ComponentFixture<LexicalEditorComponent> {
    const fixture = TestBed.createComponent(LexicalEditorComponent);
    fixture.detectChanges();
    created.push(fixture);
    return fixture;
  }

  it('creates and mounts the controller', () => {
    const fixture = create();
    // Not just "an instance exists" — the editor must actually be attached
    // to the DOM host.
    expect(fixture.componentInstance.controller).toBeTruthy();
    expect(fixture.componentInstance.controller!.editor.getRootElement()).toBeTruthy();
  });

  it('emits the controller on ready', () => {
    const fixture = TestBed.createComponent(LexicalEditorComponent);
    let emitted: LaEditorController | undefined;
    fixture.componentInstance.ready.subscribe((controller) => {
      emitted = controller;
    });
    fixture.detectChanges();
    created.push(fixture);

    expect(emitted).toBe(fixture.componentInstance.controller);
  });

  it('exposes the editing surface as a labelled multiline textbox', () => {
    const fixture = create();
    // Lexical sets no ARIA attributes on the root — the component owns them.
    const root = fixture.nativeElement.querySelector('.la-editor__content') as HTMLElement;
    expect(root.getAttribute('role')).toBe('textbox');
    expect(root.getAttribute('aria-multiline')).toBe('true');
    expect(root.hasAttribute('aria-label')).toBe(false);

    // `setInput` (not a direct property write): the component is OnPush, and
    // only a real input-binding change marks its view dirty for re-check.
    fixture.componentRef.setInput('ariaLabel', 'Article body');
    fixture.detectChanges();
    expect(root.getAttribute('aria-label')).toBe('Article body');
  });

  it('writeValue imports HTML without echoing it back through onChange', async () => {
    const fixture = create();
    const component = fixture.componentInstance;
    const onChange = jasmine.createSpy('onChange');
    component.registerOnChange(onChange);

    component.writeValue('<h1>Title</h1><p>Hello</p>');
    await tick();

    expect(component.controller!.text()).toBe('Title\n\nHello');
    // The import runs as an internal (tagged) update — the forms layer must
    // never see it as a user change.
    expect(onChange).not.toHaveBeenCalled();
  });

  it('buffers a writeValue that lands before mount', async () => {
    // Forms directives can write the initial value during their own
    // ngOnChanges — before this component's ngOnInit has mounted the editor.
    // The buffer must carry it across, or the initial value is lost.
    const fixture = TestBed.createComponent(LexicalEditorComponent);
    created.push(fixture);
    fixture.componentInstance.writeValue('<p>early</p>');

    // ngOnInit mounts and applies the buffered value.
    fixture.detectChanges();
    await tick();

    expect(fixture.componentInstance.controller!.text()).toBe('early');
  });

  it('buffers a setDisabledState that lands before mount', () => {
    // setUpControlValueAccessor calls writeValue() and setDisabledState()
    // back-to-back, and Angular does not guarantee hook ordering between a
    // component and the form directives on its element — so a control
    // disabled at init can deliver the flag before ngOnInit mounts the
    // editor. Without the buffer, such an editor mounts editable.
    const fixture = TestBed.createComponent(LexicalEditorComponent);
    created.push(fixture);
    fixture.componentInstance.setDisabledState(true);

    // ngOnInit mounts and applies the buffered flag.
    fixture.detectChanges();

    expect(fixture.componentInstance.controller!.editor.isEditable()).toBe(false);
  });

  it('user edits propagate through onChange', async () => {
    const fixture = create();
    const component = fixture.componentInstance;
    const onChange = jasmine.createSpy('onChange');
    component.registerOnChange(onChange);
    await tick();

    const contentEl = fixture.nativeElement.querySelector('.la-editor__content') as HTMLElement;
    selectFirstParagraph(contentEl);

    component.controller!.editor.dispatchCommand(CONTROLLED_TEXT_INSERTION_COMMAND, 'x');
    await tick();

    expect(onChange).toHaveBeenCalled();
    expect(onChange.calls.mostRecent().args[0]).toContain('x');
  });

  it('marks touched on blur', () => {
    const fixture = create();
    const onTouched = jasmine.createSpy('onTouched');
    fixture.componentInstance.registerOnTouched(onTouched);

    const contentEl = fixture.nativeElement.querySelector('.la-editor__content') as HTMLElement;
    contentEl.dispatchEvent(new FocusEvent('blur'));

    expect(onTouched).toHaveBeenCalled();
  });

  it('maps the control disabled state onto editor editability', () => {
    const fixture = create();
    const editor = fixture.componentInstance.controller!.editor;
    // A freshly created editor is editable.
    expect(editor.isEditable()).toBe(true);

    // Angular calls setDisabledState with the *control's* state — the inverse
    // of Lexical's editable. Regression: passing the flag straight through
    // made an enabled editor read-only, and Lexical gates its DOM event
    // handlers on isEditable(), silently swallowing every keystroke.
    fixture.componentInstance.setDisabledState(true);
    expect(editor.isEditable()).toBe(false);

    fixture.componentInstance.setDisabledState(false);
    expect(editor.isEditable()).toBe(true);
  });

  it('round-trips through ngModel via real DOM input events', async () => {
    const hostFixture = TestBed.createComponent(NgModelHostComponent);
    hostFixture.detectChanges();
    await tick();

    const editorDebug = hostFixture.debugElement.query(By.directive(LexicalEditorComponent));
    const editorComponent = editorDebug.componentInstance as LexicalEditorComponent;
    expect(editorComponent.controller!.text()).toBe('initial');
    // Forms setup calls setDisabledState(false) for an enabled control; the
    // editor must remain editable (see the setDisabledState regression spec).
    expect(editorComponent.controller!.editor.isEditable()).toBe(true);

    // Simulate a real keystroke through the DOM event layer — NOT
    // dispatchCommand, which bypasses the isEditable gate on Lexical's event
    // handlers and would miss the whole class of bug above.
    const contentEl = editorDebug.nativeElement.querySelector('.la-editor__content') as HTMLElement;
    selectFirstParagraph(contentEl);
    contentEl.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: '!',
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
    await tick();

    expect(hostFixture.componentInstance.value).toContain('!');
    hostFixture.destroy();
  });

  it('round-trips through a reactive FormControl', async () => {
    const hostFixture = TestBed.createComponent(ReactiveHostComponent);
    hostFixture.detectChanges();
    await tick();

    const editorDebug = hostFixture.debugElement.query(By.directive(LexicalEditorComponent));
    const editorComponent = editorDebug.componentInstance as LexicalEditorComponent;
    // The control's initial value is imported into the editor.
    expect(editorComponent.controller!.text()).toBe('initial');
    // An enabled control keeps the editor editable.
    expect(editorComponent.controller!.editor.isEditable()).toBe(true);

    // A user edit flows back into control.value through the real DOM input
    // path (not dispatchCommand — see the ngModel spec for why).
    const contentEl = editorDebug.nativeElement.querySelector('.la-editor__content') as HTMLElement;
    selectFirstParagraph(contentEl);
    contentEl.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: '!',
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
    await tick();
    expect(hostFixture.componentInstance.control.value).toContain('!');

    // Disabling the control routes through setDisabledState and makes the
    // editor read-only; re-enabling restores it. This is the exact wiring the
    // setDisabledState-inversion regression broke.
    hostFixture.componentInstance.control.disable();
    await tick();
    expect(editorComponent.controller!.editor.isEditable()).toBe(false);

    hostFixture.componentInstance.control.enable();
    await tick();
    expect(editorComponent.controller!.editor.isEditable()).toBe(true);

    hostFixture.destroy();
  });

  it('mounts read-only when bound to a control disabled at init', async () => {
    // A control disabled at init receives setDisabledState(true) during form
    // setup (setUpControlValueAccessor passes control.disabled, and
    // callSetDisabledState defaults to 'always'). The editor must mount
    // read-only regardless of directive/component hook ordering — and real
    // keystrokes must not mutate the disabled model.
    const hostFixture = TestBed.createComponent(DisabledReactiveHostComponent);
    hostFixture.detectChanges();
    await tick();

    const editorDebug = hostFixture.debugElement.query(By.directive(LexicalEditorComponent));
    const editorComponent = editorDebug.componentInstance as LexicalEditorComponent;
    expect(editorComponent.controller!.editor.isEditable()).toBe(false);
    // A disabled control's value is still part of the form's value — the
    // editor imports it like any other.
    expect(editorComponent.controller!.text()).toBe('initial');

    // A real DOM input event must not reach the disabled model: Lexical's
    // event handlers are gated on isEditable().
    const contentEl = editorDebug.nativeElement.querySelector('.la-editor__content') as HTMLElement;
    selectFirstParagraph(contentEl);
    contentEl.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: '!',
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
    await tick();

    expect(hostFixture.componentInstance.control.value).toBe('<p>initial</p>');
    hostFixture.destroy();
  });

  it('interops with Signal Forms via the ControlValueAccessor path', async () => {
    // Signal Forms (`@angular/forms/signals`, stable in Angular 22+) binds a
    // field to a UI control with the `FormField` directive. For components
    // that provide a `ControlValueAccessor` it supplies a fake `NgControl`,
    // so `<la-editor>` works with Signal Forms with no extra integration —
    // this spec pins that guarantee. First-class `FormValueControl` support
    // is a separate (post-M1) decision: it must NOT be implemented alongside
    // `ControlValueAccessor` on the same component.
    const hostFixture = TestBed.createComponent(SignalFormsHostComponent);
    hostFixture.detectChanges();
    await tick();

    const editorDebug = hostFixture.debugElement.query(By.directive(LexicalEditorComponent));
    const editorComponent = editorDebug.componentInstance as LexicalEditorComponent;
    // The field's initial value is imported into the editor.
    expect(editorComponent.controller!.text()).toBe('initial');

    // A user edit flows back into the Signal Forms model through the real DOM
    // input path.
    const contentEl = editorDebug.nativeElement.querySelector('.la-editor__content') as HTMLElement;
    selectFirstParagraph(contentEl);
    contentEl.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: '!',
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    );
    await tick();

    expect(hostFixture.componentInstance.model().body).toContain('!');
    hostFixture.destroy();
  });
});
