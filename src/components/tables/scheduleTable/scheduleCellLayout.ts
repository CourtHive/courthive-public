import type { ScheduleCellLayout } from 'courthive-components';

/**
 * How the public schedule draws each matchUp (CA, 2026-12-26): Cards by default, on every device, and the viewer
 * may switch to Tiles. The choice is kept on their device. Neither the classic ruled table nor Draw is offered here.
 */
export const PUBLIC_CELL_LAYOUTS = ['cards', 'tiles'] as const;
export type PublicCellLayout = (typeof PUBLIC_CELL_LAYOUTS)[number] & ScheduleCellLayout;

export const DEFAULT_PUBLIC_CELL_LAYOUT: PublicCellLayout = 'cards';
export const CELL_LAYOUT_STORAGE_KEY = 'chp_schedule_cell_layout';
const PRESSED = 'aria-pressed';

function isPublicCellLayout(value: unknown): value is PublicCellLayout {
  return typeof value === 'string' && (PUBLIC_CELL_LAYOUTS as readonly string[]).includes(value);
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    // A browser that refuses storage (private mode, blocked cookies) still gets the default.
    return undefined;
  }
}

/** The viewer's layout, or Cards. A stored value that is no longer offered (an old "classic" or "draw") reads as Cards. */
export function getCellLayout(): PublicCellLayout {
  let stored: string | null | undefined;
  try {
    stored = storage()?.getItem(CELL_LAYOUT_STORAGE_KEY);
  } catch {
    stored = undefined;
  }
  return isPublicCellLayout(stored) ? stored : DEFAULT_PUBLIC_CELL_LAYOUT;
}

export function setCellLayout(layout: PublicCellLayout): void {
  if (!isPublicCellLayout(layout)) return;
  try {
    storage()?.setItem(CELL_LAYOUT_STORAGE_KEY, layout);
  } catch {
    // Not kept, but this page still shows the choice.
  }
}

/**
 * The layout switch above the grid: one pressed button among two, so the current choice is visible without
 * opening anything, and each button is a 44 × 44 px target on a phone (design standards, section 8).
 */
export function buildCellLayoutSwitch({
  current,
  labels,
  groupLabel,
  onChange,
}: {
  current: PublicCellLayout;
  labels: Record<PublicCellLayout, string>;
  groupLabel: string;
  onChange: (layout: PublicCellLayout) => void;
}): HTMLElement {
  const group = document.createElement('div');
  group.className = 'chp-layout-switch';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', groupLabel);

  const buttons = PUBLIC_CELL_LAYOUTS.map((layout) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chp-layout-switch__option';
    button.dataset.layout = layout;
    button.textContent = labels[layout];
    button.setAttribute(PRESSED, String(layout === current));
    button.addEventListener('click', () => {
      if (button.getAttribute(PRESSED) === 'true') return;
      for (const other of buttons) other.setAttribute(PRESSED, String(other === button));
      setCellLayout(layout);
      onChange(layout);
    });
    return button;
  });

  group.append(...buttons);
  return group;
}
