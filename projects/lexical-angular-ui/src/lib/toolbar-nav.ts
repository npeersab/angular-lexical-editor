/**
 * Keyboard support for the packaged toolbars, following the WAI-ARIA
 * Authoring Practices toolbar pattern: the toolbar is a single tab stop
 * (roving tabindex), arrow keys move focus between its controls with wrap,
 * Home/End jump to the ends, and disabled controls are skipped.
 *
 * The coordination lives here — in the containers — so the
 * `la-toolbar-button` primitive stays standalone-friendly: plain tabbable
 * buttons with no keyboard contract of its own (custom toolbars built from
 * the primitive keep native Tab behavior).
 *
 * @internal
 */

/**
 * Every button of the toolbar itself (the primitive's inner buttons), in
 * DOM order. Popover controls are excluded: `la-link-editor` renders its
 * own buttons (not the primitive), so they never match — the link editor's
 * input keeps its native cursor keys and its buttons keep their natural
 * tab order.
 */
function toolbarButtons(container: HTMLElement): HTMLButtonElement[] {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('la-toolbar-button button'));
}

/**
 * Arrow/Home/End navigation, wired to the container's `(keydown)`. Only
 * toolbar buttons navigate: focus on anything else (the link editor's
 * input) leaves the keys to the control itself.
 */
export function handleToolbarKeydown(
  event: KeyboardEvent,
  container: HTMLElement | undefined,
): void {
  const target = event.target;
  if (
    container === undefined ||
    !(target instanceof HTMLButtonElement) ||
    !target.closest('la-toolbar-button')
  ) {
    return;
  }
  const buttons = toolbarButtons(container).filter((button) => !button.disabled);
  const index = buttons.indexOf(target);
  if (index === -1) {
    return;
  }
  const last = buttons.length - 1;
  let next: HTMLButtonElement | undefined;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      next = buttons[index === last ? 0 : index + 1];
      break;
    case 'ArrowLeft':
    case 'ArrowUp':
      next = buttons[index === 0 ? last : index - 1];
      break;
    case 'Home':
      next = buttons[0];
      break;
    case 'End':
      next = buttons[last];
      break;
    default:
      return;
  }
  if (next === undefined || next === target) {
    return;
  }
  event.preventDefault();
  // Focusing the target fires `focusin`, which moves the roving tab stop.
  next.focus();
}

/**
 * The roving tab stop follows focus — wired to the container's
 * `(focusin)`. Focus entering through any other control (e.g. the link
 * editor's input) leaves the stops alone.
 */
export function handleToolbarFocusin(event: FocusEvent, container: HTMLElement | undefined): void {
  const target = event.target;
  if (
    container !== undefined &&
    target instanceof HTMLButtonElement &&
    target.closest('la-toolbar-button')
  ) {
    setTabStop(container, target);
  }
}

/** Makes `button` the toolbar's single tab stop; every other toolbar button leaves the tab sequence. */
function setTabStop(container: HTMLElement, button: HTMLButtonElement): void {
  for (const candidate of toolbarButtons(container)) {
    candidate.tabIndex = candidate === button ? 0 : -1;
  }
}

/**
 * Seeds or heals the roving tabindex: keep the current tab stop while it is
 * still enabled, otherwise follow DOM focus (if it sits on an enabled
 * toolbar button), otherwise the first enabled button.
 *
 * Self-healing matters: Undo/Redo toggle `disabled` as history changes, and
 * a tab stop stranded on a disabled button would make Tab skip the whole
 * toolbar. Call it after first render and whenever the button set or the
 * history state can change.
 */
export function syncToolbarTabStops(container: HTMLElement | undefined): void {
  // Server rendering has no document (and no focus); the client seeds the
  // stops right after hydration.
  if (container === undefined || typeof document === 'undefined') {
    return;
  }
  const all = toolbarButtons(container);
  const enabled = all.filter((button) => !button.disabled);
  if (enabled.length === 0) {
    return;
  }
  const current = all.find((button) => button.tabIndex === 0);
  const active = document.activeElement;
  const stop =
    current !== undefined && !current.disabled
      ? current
      : active instanceof HTMLButtonElement && enabled.includes(active)
        ? active
        : enabled[0];
  setTabStop(container, stop);
}
