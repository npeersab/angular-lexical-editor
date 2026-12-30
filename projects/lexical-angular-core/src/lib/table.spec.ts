import {
  $createTableCellNode,
  $createTableNodeWithDimensions,
  $deleteTableColumnAtSelection,
  $deleteTableRowAtSelection,
  $insertTableColumnAtSelection,
  $insertTableRowAtSelection,
  $isTableCellNode,
  $isTableNode,
  $isTableSelection,
  $mergeCells,
  $unmergeCell,
  INSERT_TABLE_COMMAND,
  type TableCellNode,
  type TableNode,
} from '@lexical/table';
import {
  $createTextNode,
  $getSelection,
  $getRoot,
  $isElementNode,
  $isRangeSelection,
  type LexicalNode,
} from 'lexical';
import { LaEditorController } from './editor.controller';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Put a real DOM selection at the start of the first paragraph. */
function selectFirstParagraph(host: HTMLElement): void {
  host.focus();
  const paragraphEl = host.querySelector('p');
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

/** Per-row cell counts of the first table, if any (a 2×3 table → [3, 3]). */
function tableGrid(controller: LaEditorController): number[] | null {
  const grid: number[] = [];
  controller.read(() => {
    const walk = (node: LexicalNode): void => {
      if ($isTableNode(node)) {
        for (const row of node.getChildren()) {
          grid.push($isElementNode(row) ? row.getChildrenSize() : 0);
        }
        return;
      }
      if ($isElementNode(node)) {
        node.getChildren().forEach(walk);
      }
    };
    walk($getRoot());
  });
  return grid.length > 0 ? grid : null;
}

/** Key of the table cell containing the selection anchor, or null. */
function selectedCellKey(controller: LaEditorController): string | null {
  return controller.read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      return null;
    }
    let node: LexicalNode | null = selection.anchor.getNode();
    // The cell node's type is 'tablecell' — match via the type guard, not a
    // string literal.
    while (node !== null && !$isTableCellNode(node)) {
      node = node.getParent();
    }
    return node?.getKey() ?? null;
  });
}

/** Key of the cell at (row, col) of the first table, or null. */
function cellKey(controller: LaEditorController, row: number, col: number): string | null {
  return controller.read(() => {
    const holder: { table: TableNode | null } = { table: null };
    const walk = (node: LexicalNode): void => {
      if ($isTableNode(node)) {
        holder.table = node;
        return;
      }
      if ($isElementNode(node)) {
        node.getChildren().forEach(walk);
      }
    };
    walk($getRoot());
    const rowNode = holder.table?.getChildren()[row];
    return $isElementNode(rowNode) ? (rowNode.getChildAtIndex(col)?.getKey() ?? null) : null;
  });
}

/** Every cell of the first table: spans + text content. */
function tableCells(
  controller: LaEditorController,
): { colSpan: number; rowSpan: number; text: string }[] {
  return controller.read(() => {
    const cells: { colSpan: number; rowSpan: number; text: string }[] = [];
    const holder: { table: TableNode | null } = { table: null };
    const walk = (node: LexicalNode): void => {
      if ($isTableNode(node)) {
        holder.table = node;
        return;
      }
      if ($isElementNode(node)) {
        node.getChildren().forEach(walk);
      }
    };
    walk($getRoot());
    if (holder.table !== null) {
      const collect = (node: LexicalNode): void => {
        if ($isTableCellNode(node)) {
          cells.push({
            colSpan: node.getColSpan(),
            rowSpan: node.getRowSpan(),
            text: node.getTextContent(),
          });
          return;
        }
        if ($isElementNode(node)) {
          node.getChildren().forEach(collect);
        }
      };
      holder.table.getChildren().forEach(collect);
    }
    return cells;
  });
}

describe('structured content: tables', () => {
  let host: HTMLElement;
  let controller: LaEditorController;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    controller = new LaEditorController({ historyDelay: 0 });
    controller.mount(host);
  });

  afterEach(() => {
    controller.destroy();
    host.remove();
  });

  it('inserts a table at the selection via INSERT_TABLE_COMMAND', async () => {
    await tick();
    selectFirstParagraph(host);
    await tick();

    const handled = controller.exec(INSERT_TABLE_COMMAND, {
      rows: '2',
      columns: '3',
      includeHeaders: false,
    });
    await tick();

    expect(handled).toBe(true);
    expect(tableGrid(controller)).toEqual([3, 3]);
    expect(controller.html()).toContain('<table');
    // includeHeaders: false → every cell is a plain <td>.
    expect(controller.html()).toContain('<td');
    expect(controller.html()).not.toContain('<th');
  });

  it('grows and shrinks the table through the selection-based utilities', async () => {
    await tick();
    selectFirstParagraph(host);
    await tick();
    controller.exec(INSERT_TABLE_COMMAND, {
      rows: '2',
      columns: '2',
      includeHeaders: false,
    });
    await tick();
    // The insert command selects the table's first descendant, so the
    // selection-based utilities have a cell to operate on.
    expect(tableGrid(controller)).toEqual([2, 2]);

    controller.update(() => {
      $insertTableRowAtSelection();
    });
    await tick();
    expect(tableGrid(controller)).toEqual([2, 2, 2]);

    controller.update(() => {
      $insertTableColumnAtSelection();
    });
    await tick();
    expect(tableGrid(controller)).toEqual([3, 3, 3]);

    controller.update(() => {
      $deleteTableColumnAtSelection();
    });
    await tick();
    expect(tableGrid(controller)).toEqual([2, 2, 2]);

    controller.update(() => {
      $deleteTableRowAtSelection();
    });
    await tick();
    expect(tableGrid(controller)).toEqual([2, 2]);
  });

  it('round-trips tables through the HTML boundary (setHtml + export)', async () => {
    // DOMPurify allows table markup by default, and the table nodes ship
    // importDOM/exportDOM — so <table> survives the forms value path.
    controller.setHtml(
      '<table><tbody><tr><td>a</td><td>b</td></tr>' +
        '<tr><td>c</td><td>d</td></tr></tbody></table>',
    );
    await tick();

    expect(tableGrid(controller)).toEqual([2, 2]);
    const html = controller.html();
    expect(html).toContain('<table');
    expect(html).toContain('a');
    expect(html).toContain('d');

    // And the JSON value model carries the structured nodes.
    const json = controller.json();
    expect(json).not.toBeNull();
    const types = json!.root.children.map((child) => child.type);
    expect(types).toContain('table');
  });

  it('builds a table programmatically and exports it', async () => {
    controller.update(() => {
      $getRoot().append($createTableNodeWithDimensions(2, 2, false));
    });
    await tick();

    expect(tableGrid(controller)).toEqual([2, 2]);
    expect(controller.html()).toContain('<table');
  });

  it('removes a cell appended outside a row (table transforms are wired)', async () => {
    // registerTablePlugin registers the integrity transforms: a TableCellNode
    // whose parent is not a TableRowNode is removed on commit.
    controller.update(() => {
      $getRoot().append($createTableCellNode());
    });
    await tick();

    let cellCount = 0;
    controller.read(() => {
      const walk = (node: LexicalNode): void => {
        if ($isTableCellNode(node)) {
          cellCount++;
        }
        if ($isElementNode(node)) {
          node.getChildren().forEach(walk);
        }
      };
      walk($getRoot());
    });
    expect(cellCount).toBe(0);
  });

  it('reports the table mark while the selection is inside a cell', async () => {
    await tick();
    selectFirstParagraph(host);
    await tick();
    controller.exec(INSERT_TABLE_COMMAND, {
      rows: '2',
      columns: '2',
      includeHeaders: false,
    });
    await tick();

    // INSERT_TABLE_COMMAND selects the first cell's text, so the mark must
    // already be live.
    expect(controller.activeMarks().has('table')).toBe(true);

    // ...and gone once the selection leaves the table.
    controller.setHtml('<p>outside</p>');
    await tick();
    expect(controller.activeMarks().has('table')).toBe(false);
  });

  it('moves the caret to the next cell on Tab (selection observer)', async () => {
    await tick();
    selectFirstParagraph(host);
    await tick();
    controller.exec(INSERT_TABLE_COMMAND, {
      rows: '2',
      columns: '2',
      includeHeaders: false,
    });
    await tick();

    const cells = [...host.querySelectorAll('td')];
    expect(cells.length).toBe(4);
    // The insert command leaves the caret in the first cell.
    expect(cells[0]!.contains(window.getSelection()!.anchorNode)).toBe(true);

    // A real keydown: core routes Tab through KEY_TAB_COMMAND, and the
    // observer's handler moves the caret to the adjacent cell instead of
    // letting the browser escape the editor.
    host.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();

    expect(selectedCellKey(controller)).toBe(cellKey(controller, 0, 1));
  });

  it('builds a TableSelection when dragging across cells', async () => {
    await tick();
    selectFirstParagraph(host);
    await tick();
    controller.exec(INSERT_TABLE_COMMAND, {
      rows: '2',
      columns: '2',
      includeHeaders: false,
    });
    await tick();

    const cells = [...host.querySelectorAll('td')];
    expect(cells.length).toBe(4);
    // Empty cells collapse to a couple of pixels without stylesheet input,
    // and the observer hit-tests cells via elementsFromPoint — give them real
    // geometry, as any consumer stylesheet would.
    cells.forEach((cell) => {
      cell.style.width = '60px';
      cell.style.height = '40px';
    });
    cells[0]!.scrollIntoView({ block: 'center' });
    const fire = (type: string, target: Element): void => {
      const rect = target.getBoundingClientRect();
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 1,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
        }),
      );
    };

    // pointerdown starts the drag on cell (0,0); move and up on (0,1). The
    // observer's window-level pointer handlers build a TableSelection.
    fire('pointerdown', cells[0]!);
    await tick();
    fire('pointermove', cells[1]!);
    await tick();
    fire('pointerup', cells[1]!);
    await tick();

    controller.read(() => {
      expect($isTableSelection($getSelection())).toBe(true);
    });
  });

  it('merges and unmerges cells through the selection-based utilities', async () => {
    await tick();
    selectFirstParagraph(host);
    await tick();
    controller.exec(INSERT_TABLE_COMMAND, {
      rows: '2',
      columns: '2',
      includeHeaders: false,
    });
    await tick();

    // Seed distinct content into two cells so the merge's content migration
    // is observable, then merge all four cells into one.
    controller.update(() => {
      const holder: { table: TableNode | null } = { table: null };
      const walk = (node: LexicalNode): void => {
        if ($isTableNode(node)) {
          holder.table = node;
          return;
        }
        if ($isElementNode(node)) {
          node.getChildren().forEach(walk);
        }
      };
      walk($getRoot());
      const table = holder.table;
      if (table === null) {
        throw new Error('no table rendered');
      }
      const rows = table.getChildren();
      const cellAt = (row: number, col: number): TableCellNode | null => {
        const rowNode = rows[row];
        const cell = $isElementNode(rowNode) ? rowNode.getChildAtIndex(col) : null;
        return $isTableCellNode(cell) ? cell : null;
      };
      const seed = (cell: TableCellNode | null, text: string): void => {
        if (cell === null) {
          throw new Error('missing cell');
        }
        const paragraph = cell.getFirstChild();
        if ($isElementNode(paragraph)) {
          paragraph.append($createTextNode(text));
        }
      };
      seed(cellAt(0, 0), 'A');
      seed(cellAt(1, 1), 'D');

      const cells: TableCellNode[] = [];
      for (const row of rows) {
        if ($isElementNode(row)) {
          for (const child of row.getChildren()) {
            if ($isTableCellNode(child)) {
              cells.push(child);
            }
          }
        }
      }
      expect(cells.length).toBe(4);
      expect($mergeCells(cells)).not.toBeNull();
    });
    await tick();

    // One cell remains, spanning the whole grid. The covered row is not
    // re-padded (the rowSpan covers its grid positions), and both seeded
    // texts migrated into it.
    const merged = tableCells(controller);
    expect(merged.length).toBe(1);
    expect(merged[0]!.colSpan).toBe(2);
    expect(merged[0]!.rowSpan).toBe(2);
    expect(merged[0]!.text).toContain('A');
    expect(merged[0]!.text).toContain('D');

    // The HTML export carries the spans.
    expect(controller.html()).toContain('colspan="2"');
    expect(controller.html()).toContain('rowspan="2"');

    // The selection is still inside the merged (top-left) cell, so the
    // selection-based $unmergeCell splits it back into the 2×2 grid.
    controller.update(() => {
      $unmergeCell();
    });
    await tick();

    const restored = tableCells(controller);
    expect(restored.length).toBe(4);
    expect(restored.every((cell) => cell.colSpan === 1 && cell.rowSpan === 1)).toBe(true);
    const allText = restored.map((cell) => cell.text).join(' ');
    expect(allText).toContain('A');
    expect(allText).toContain('D');
    expect(controller.html()).not.toContain('colspan="2"');
  });
});
