import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
  type TextFormatType,
} from 'lexical';
import {
  $createCalloutNode,
  $createCollapsibleContainerNode,
  $createCollapsibleTitleNode,
  $createEmbedNode,
  $createImageNode,
  INSERT_TABLE_COMMAND,
  type LaEditorConfig,
  LaEditorController,
  LexicalEditorComponent,
  TOGGLE_COLLAPSIBLE_COMMAND,
} from '@npeersab/lexical-angular';
import { $createBannerNode, BannerNode } from './banner-node';

/**
 * Offline demo image: an inline SVG data URI. Images allow `data:image/*`
 * (scripts never run in an `<img>` context); embeds never allow `data:`.
 */
const DEMO_IMAGE_SRC =
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='90'><rect width='160' height='90' rx='8' fill='%234a90d9'/><text x='80' y='52' text-anchor='middle' fill='white' font-family='sans-serif' font-size='14'>demo image</text></svg>";

@Component({
  selector: 'app-root',
  imports: [LexicalEditorComponent, FormsModule],
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  /** Set from the `<la-editor>` `(ready)` output. */
  protected readonly controller = signal<LaEditorController | undefined>(undefined);

  /**
   * Two-way bound form value (HTML) — demonstrates the ControlValueAccessor
   * integration: the initial value is imported into the editor, user edits
   * flow back here, and nothing else echoes.
   */
  protected readonly content = signal(
    '<p>Hello from the demo. Select some text and try the buttons.</p>',
  );

  /**
   * Editor configuration — read once at init (the node set is fixed at
   * editor construction). `nodes` is the consumer mechanism for custom
   * blocks: `BannerNode` (banner-node.ts) is defined by this demo, not
   * shipped by the library.
   */
  protected readonly editorConfig: LaEditorConfig = { nodes: [BannerNode] };

  protected readonly activeMarks = computed(() => {
    const marks = this.controller()?.activeMarks();
    return marks !== undefined && marks.size > 0 ? [...marks].join(', ') : '(none)';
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

  // --- Structured content (M2) ------------------------------------------

  /** Inserts at the selection — click into the editor first. */
  protected readonly insertTable = (): void => {
    this.controller()?.exec(INSERT_TABLE_COMMAND, {
      rows: '2',
      columns: '3',
      includeHeaders: false,
    });
  };

  protected readonly insertCallout = (): void => {
    this.controller()?.update(() => {
      const callout = $createCalloutNode('info');
      callout.append($createParagraphNode().append($createTextNode('Callout — edit me.')));
      $getRoot().append(callout);
    });
  };

  protected readonly insertCollapsible = (): void => {
    this.controller()?.update(() => {
      const container = $createCollapsibleContainerNode(true);
      container.append($createCollapsibleTitleNode().append($createTextNode('Show more')));
      container.append($createParagraphNode().append($createTextNode('Hidden while closed.')));
      $getRoot().append(container);
    });
  };

  /** Toggles the collapsible containing the selection — click inside one. */
  protected readonly toggleCollapsible = (): void => {
    this.controller()?.exec(TOGGLE_COLLAPSIBLE_COMMAND);
  };

  protected readonly insertImage = (): void => {
    this.controller()?.update(() => {
      $getRoot().append($createImageNode(DEMO_IMAGE_SRC, 'Demo image'));
    });
  };

  protected readonly insertEmbed = (): void => {
    this.controller()?.update(() => {
      $getRoot().append($createEmbedNode('https://example.com/'));
    });
  };

  /** A consumer-defined custom block — see banner-node.ts. */
  protected readonly insertBanner = (): void => {
    this.controller()?.update(() => {
      const banner = $createBannerNode('tip');
      banner.append($createParagraphNode().append($createTextNode('Custom block — edit me.')));
      $getRoot().append(banner);
    });
  };
}
