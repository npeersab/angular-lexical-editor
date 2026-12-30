import {Component, computed, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
  type TextFormatType,
} from 'lexical';
import {
  LaEditorController,
  LexicalEditorComponent,
} from '@npeersab/lexical-angular';

@Component({
  selector: 'app-root',
  imports: [LexicalEditorComponent, FormsModule],
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  /** Set from the `<la-editor>` `(ready)` output. */
  protected readonly controller = signal<LaEditorController | undefined>(
    undefined,
  );

  /**
   * Two-way bound form value (HTML) — demonstrates the ControlValueAccessor
   * integration: the initial value is imported into the editor, user edits
   * flow back here, and nothing else echoes.
   */
  protected readonly content = signal(
    '<p>Hello from the demo. Select some text and try the buttons.</p>',
  );

  protected readonly activeMarks = computed(() => {
    const marks = this.controller()?.activeMarks();
    return marks !== undefined && marks.size > 0
      ? [...marks].join(', ')
      : '(none)';
  });

  protected readonly toggleFormat = (format: TextFormatType): void => {
    this.controller()?.exec(FORMAT_TEXT_COMMAND, format);
  };

  protected readonly undo = (): void => {
    this.controller()?.exec(UNDO_COMMAND, undefined);
  };

  protected readonly redo = (): void => {
    this.controller()?.exec(REDO_COMMAND, undefined);
  };
}