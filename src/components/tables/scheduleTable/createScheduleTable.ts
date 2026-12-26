import { buildCellLayoutSwitch, DEFAULT_PUBLIC_CELL_LAYOUT, getCellLayout } from './scheduleCellLayout';
import { computeScheduleSearch, shouldShowActiveStrip } from './scheduleGridState';
import { scheduleGovernor, factoryConstants } from 'competition-factory';
import { dropDownButton } from 'src/components/buttons/dropDownButton';
import { searchInput } from 'src/components/controlBar/searchInput';
import { removeAllChildNodes } from 'src/services/dom/transformers';
import { getLiveRelayScore } from 'src/services/liveRelayScores';
import { withLiveScore } from 'src/services/liveScoreDisplay';
import { context } from 'src/common/context';
import { t } from 'src/i18n/i18n';
import dayjs from 'dayjs';
import {
  buildActiveStripPanel,
  buildScheduleGridCell,
  mapMatchUpToCellData,
  DEFAULT_SCHEDULE_CELL_CONFIG,
} from 'courthive-components';

// constants and types
import type { ScheduleCellConfig, ScheduleCellLayout, ScheduleCellLayoutLabels } from 'courthive-components';
import type { ScheduleSearchOutcome } from './scheduleGridState';
import type { PublicCellLayout } from './scheduleCellLayout';

const { SCHEDULE_STATE } = factoryConstants.scheduleConstants;

const COURT_PREFIX = 'C|';
const STRIP_CELL_HEIGHT_PX = 80;
/**
 * The layouts (Cards, Tiles, Draw) are sized in rem, so their court columns are too: below the floor a
 * name is mostly ellipsis, and above the ceiling a card is mostly empty.
 */
const LAYOUT_MIN_COURT_WIDTH_REM = 12.5;
const LAYOUT_MAX_COURT_WIDTH_REM = 24;
/** Must match the `gap` the stylesheet gives the grid and its Now strip. */
const LAYOUT_GAP_PX = 8;

/**
 * A phone shows one court at a time (CA, 2026-12-13): the court fills the width, and a swipe or the
 * picker above the grid moves to the next. Its cells are the viewer's layout, Cards unless they chose
 * otherwise, as on a desktop (CA, 2026-12-26).
 */
const PHONE_QUERY = '(max-width: 768px)';
const SINGLE_COURT_HOST_CLASS = 'chp-schedule-host--single';

/** The Now strip is rebuilt with the grid; its height observer has to go with it. */
let stripHeightObserver: ResizeObserver | null = null;
let frameFitObserver: ResizeObserver | null = null;
/** The court a phone is showing. The grid is rebuilt on every live score, and must come back to it. */
let shownCourtId: string | undefined;

/**
 * Where the reader is in the schedule, kept across a rebuild. A live score redraws the grid from memory, and an
 * official result refetches and rebuilds the whole tab; both replace the scrolling frame, which used to put the
 * reader back on the first day, at the far left, with every score (CA, 2026-12-26: court 19 of 19 jumped to
 * court 1). A rebuild of the same day restores the frame's scroll; choosing another day starts at the top left.
 */
const held: { tournamentId?: string; date?: string; left: number; top: number } = { left: 0, top: 0 };

const FRAME_CLASS = 'chp-schedule';

function holdScroll(gridEl: HTMLElement): void {
  const frame = gridEl.querySelector<HTMLElement>(`.${FRAME_CLASS}`);
  if (!frame) return;
  held.left = frame.scrollLeft;
  held.top = frame.scrollTop;
}
/** The layout on screen: the viewer's stored choice when the page opens, then whatever they switch to. */
let shownLayout: PublicCellLayout = DEFAULT_PUBLIC_CELL_LAYOUT;

function isPhone(): boolean {
  return typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches;
}

interface ScheduleData {
  dateMatchUps?: any[];
  completedMatchUps?: any[];
  courtsData?: any[];
  mappedParticipants?: Record<string, any>;
}

/**
 * Read-only public schedule. Renders a schedule2-style CSS court grid (one
 * column per court, time-ordered rows) using the courthive-components
 * `buildScheduleGridCell`, with a live "Now" strip (`buildActiveStripPanel`)
 * pinned above it *on today's date only*. Courts with no scheduled matchUps on
 * the selected date are hidden — only courts in active use appear.
 *
 * Cells are clickable: the popover carries the matchUp into its draw (event →
 * draw → structure) and offers the crowd-scoring launch, mirroring TMX's grid
 * cell menu. A participant search dims the cells that do not match, keeping the
 * court/time geometry intact.
 */
export function createScheduleTable(params?: { data?: ScheduleData }) {
  const data = params?.data ?? {};
  const matchUps = (data.dateMatchUps ?? []).concat(...(data.completedMatchUps ?? []));
  const scheduleDates = collectScheduleDates(matchUps);

  const headerEl = document.getElementById('scheduleHeader');
  const gridEl = document.getElementById('tournamentSchedule');
  if (gridEl) holdScroll(gridEl);
  if (gridEl) removeAllChildNodes(gridEl);
  if (headerEl) removeAllChildNodes(headerEl);

  if (!scheduleDates.length || !gridEl) {
    if (gridEl) renderEmptyState(gridEl);
    return { courtsCount: 0 };
  }

  const tournamentId: string = context.tournamentId;
  // A rebuild of the tournament being read stays on the day being read.
  const sameView = held.tournamentId === tournamentId && !!held.date && scheduleDates.includes(held.date);
  let currentDate = sameView && held.date ? held.date : scheduleDates[0];
  let search = '';
  shownLayout = getCellLayout();

  const renderForDate = (scheduledDate: string) => {
    if (held.tournamentId === tournamentId && held.date === scheduledDate) holdScroll(gridEl);
    else Object.assign(held, { tournamentId, date: scheduledDate, left: 0, top: 0 });
    currentDate = scheduledDate;
    const courtsData = withLiveScoresForToday(courtsForDate(data, scheduledDate), scheduledDate);
    const rows =
      scheduleGovernor.courtGridRows({
        courtsData,
        courtPrefix: COURT_PREFIX,
        // Not padded: a row of empty outlines says nothing to a spectator, so the grid ends where the
        // day's order of play does.
        minRowsCount: 1,
        scheduledDate,
      }).rows ?? [];
    const dateMatchUps = courtsData.flatMap((court) => court.matchUps ?? []);
    renderScheduleGrid({
      gridEl,
      courtsData,
      rows,
      tournamentId,
      showActiveStrip: shouldShowActiveStrip({ scheduledDate }),
      searchOutcome: computeScheduleSearch({ matchUps: dateMatchUps, search }),
    });
  };

  if (headerEl) {
    headerEl.appendChild(buildDateSelector(scheduleDates, renderForDate));
    headerEl.appendChild(
      searchInput({
        onChange: (value) => {
          search = value;
          renderForDate(currentDate);
        },
        placeholder: t('search.participants'),
        id: 'scheduleSearch',
      }),
    );
    headerEl.appendChild(
      buildCellLayoutSwitch({
        current: shownLayout,
        groupLabel: t('schedule.layout'),
        labels: { cards: t('schedule.layoutCards'), tiles: t('schedule.layoutTiles') },
        onChange: (layout) => {
          shownLayout = layout;
          renderForDate(currentDate);
        },
      }),
    );
    const venueZoneLabel = buildVenueZoneLabel(context.localTimeZone);
    if (venueZoneLabel) headerEl.appendChild(venueZoneLabel);
  }
  renderForDate(currentDate);
  // Live relay scores re-render the current date from the data already held (see tabDisplay).
  context.rerenderSchedule = () => renderForDate(currentDate);
  // Rotating a phone, or narrowing a window, crosses between the two views.
  if (typeof matchMedia === 'function') matchMedia(PHONE_QUERY).onchange = () => context.rerenderSchedule?.();

  return { courtsCount: courtsForDate(data, scheduleDates[0]).length };
}

function collectScheduleDates(matchUps: any[]): string[] {
  const dates: string[] = [];
  for (const matchUp of matchUps) {
    const scheduledDate = matchUp?.schedule?.scheduledDate;
    if (scheduledDate && !dates.includes(scheduledDate)) dates.push(scheduledDate);
  }
  return dates.sort((a, b) => a.localeCompare(b));
}

/**
 * "All times &lt;zone&gt;" — what the clock on this page means.
 *
 * Every time shown here is a bare venue wall clock: `scheduledTime` is stored as
 * `HH:MM` with no zone and is rendered through untouched, so the digits are
 * already correct **at the venue**. Nothing is converted, and nothing should be.
 *
 * What was missing is that a public schedule is read from anywhere. "09:00" is
 * right for the spectator in the building and unreadable for the one deciding
 * whether to stream it — the number carries no statement about which clock it is
 * on. This says so once, at the top, rather than per row.
 *
 * **Returns null when the tournament has no zone set**, which is most of them.
 * That is deliberate: an unlabelled schedule makes no claim, while a guessed
 * label ("your zone, probably") would make a false one. TMX shows the TD a
 * prompt to set it; the public site should not invent an answer on their behalf.
 */
function venueZoneLabelText(localTimeZone?: string): string | null {
  if (typeof localTimeZone !== 'string' || !localTimeZone.trim()) return null;
  return `All times ${localTimeZone}`;
}

function buildVenueZoneLabel(localTimeZone?: string): HTMLElement | null {
  const text = venueZoneLabelText(localTimeZone);
  if (!text) return null;

  const label = document.createElement('div');
  label.className = 'chp-schedule-zone';
  label.dataset.zone = localTimeZone as string;
  label.textContent = text;
  return label;
}

function buildDateSelector(scheduleDates: string[], renderForDate: (date: string) => void): HTMLElement {
  const formatDate = (dateString: string) => dayjs(dateString).format('dddd MMM D');
  const options = scheduleDates.map((dateString) => ({
    onClick: () => renderForDate(dateString),
    label: formatDate(dateString),
    value: dateString,
    close: true,
  }));
  return dropDownButton({
    button: {
      label: formatDate(scheduleDates[0]),
      id: 'dateSelector',
      modifyLabel: true,
      selection: true,
      options,
    },
  });
}

/** Hydrate side participants and keep only courts with matchUps on the date (auto-hide empty courts). */
/**
 * Today's courts carry live scores — a tracker's, or a crowd session a TD promoted — as display copies, so the Now
 * strip reads LIVE and the grid shows the score. Any other day is shown as published: a live score is about now.
 */
function withLiveScoresForToday(courtsData: any[], scheduledDate: string): any[] {
  if (!shouldShowActiveStrip({ scheduledDate })) return courtsData;
  return courtsData.map((court) => ({
    ...court,
    matchUps: (court.matchUps ?? []).map((matchUp: any) =>
      withLiveScore(matchUp, getLiveRelayScore(matchUp?.matchUpId)),
    ),
  }));
}

/**
 * Say that a live score is unofficial. Every layout already prints the status and fills a live cell, so
 * it needs only the explanation, on the status it prints.
 */
function markLiveTracked(gridCell: HTMLElement): void {
  const status = gridCell.querySelector<HTMLElement>('.spl-gc-status') ?? gridCell;
  status.title = t('schedule.liveTooltip');
}

function courtsForDate(data: ScheduleData, scheduledDate: string): any[] {
  const mappedParticipants = data.mappedParticipants ?? {};
  const onDate = (matchUp: any) => matchUp.schedule?.scheduledDate === scheduledDate;

  return (data.courtsData ?? [])
    .map((court) => {
      const { matchUps = [], ...details } = court;
      const dayMatchUps = matchUps.filter(onDate);
      for (const matchUp of dayMatchUps) hydrateSideParticipants(matchUp, mappedParticipants);
      return { ...details, matchUps: dayMatchUps };
    })
    .filter((court) => court.matchUps.length > 0);
}

function hydrateSideParticipants(matchUp: any, mappedParticipants: Record<string, any>): void {
  for (const side of matchUp.sides ?? []) {
    if (!side.participantId) continue;
    side.participant = mappedParticipants[side.participantId];
    const individualIds = side.participant?.individualParticipantIds;
    if (individualIds) {
      side.participant.individualParticipants = individualIds.map((id: string) => mappedParticipants[id]);
    }
  }
}

/**
 * The column tracks the grid and the Now strip share.
 *
 * The cells are separate cards: padding the grid would push real courts off a laptop screen to make
 * room for empty ones, so it has exactly one column per court, each between the floor and the ceiling,
 * and whatever width is left stays empty at the end. There is no row-number column (CA, 2026-12-26):
 * the courts start at the left edge.
 */
function gridTemplate(courtCount: number, single = false): { gridTemplateColumns: string; minWidth: string } {
  const gaps = Math.max(courtCount - 1, 0) * LAYOUT_GAP_PX;
  if (single) {
    // One court per screen: the width of the schedule (`cqi`, see the stylesheet) less a gap on each side.
    // The stylesheet pads the grid by that gap at both ends, so the first and last courts get it too.
    const court = `(100cqi - ${2 * LAYOUT_GAP_PX}px)`;
    const gridTemplateColumns = `repeat(${courtCount}, calc${court})`;
    const minWidth = `calc(${gaps + 2 * LAYOUT_GAP_PX}px + ${courtCount} * ${court})`;
    return { gridTemplateColumns, minWidth };
  }
  const gridTemplateColumns = `repeat(${courtCount}, minmax(${LAYOUT_MIN_COURT_WIDTH_REM}rem, ${LAYOUT_MAX_COURT_WIDTH_REM}rem))`;
  const minWidth = `calc(${gaps}px + ${courtCount * LAYOUT_MIN_COURT_WIDTH_REM}rem)`;
  return { gridTemplateColumns, minWidth };
}

function renderScheduleGrid({
  gridEl,
  courtsData,
  rows,
  tournamentId,
  showActiveStrip,
  searchOutcome,
}: {
  gridEl: HTMLElement;
  courtsData: any[];
  rows: any[];
  tournamentId?: string;
  showActiveStrip: boolean;
  searchOutcome: ScheduleSearchOutcome;
}): void {
  removeAllChildNodes(gridEl);

  const courtCount = courtsData.length;
  const layout = shownLayout;
  const single = isPhone();
  const { gridTemplateColumns, minWidth } = gridTemplate(courtCount, single);
  gridEl.classList.toggle(SINGLE_COURT_HOST_CLASS, single);

  const wrapper = document.createElement('div');
  wrapper.className = FRAME_CLASS;
  wrapper.dataset.cellLayout = layout;
  if (single) wrapper.classList.add('chp-schedule--single');
  // The offset is what the grid's sticky column headers stick BELOW. With no
  // strip there is nothing above them, so it has to go to zero or the headers
  // float a strip-height away from the top.
  wrapper.style.setProperty('--chp-strip-offset', showActiveStrip ? `${STRIP_CELL_HEIGHT_PX + 2}px` : '0px');
  stripHeightObserver?.disconnect();
  stripHeightObserver = null;

  if (showActiveStrip) {
    const strip = buildActiveStripPanel(
      {},
      {
        cellHeight: `${STRIP_CELL_HEIGHT_PX}px`,
        // No spacer label: the schedule has no leading column, so the stylesheet hides the strip's spacer.
        // The strip's cell wrapper belongs to courthive-components, so unlike
        // the grid below there is no wrapper of ours to carry the search state —
        // it goes on the cell itself.
        renderCell: (matchUp) => {
          const payload = matchUp.payload as any;
          // The grid's layout in its compact form: the strip's own pill already states the status.
          const cell = buildGridCell(payload, layout, true);
          applySearchState(cell, payload?.matchUpId, searchOutcome);
          applySearchFill(cell, payload?.matchUpId, searchOutcome);
          return cell;
        },
      },
    );
    strip.setData({ ...buildStripData(courtsData, rows), gridTemplateColumns, minWidth });
    wireCellMenu(strip.element, courtsData, tournamentId);
    wrapper.appendChild(strip.element);
    observeStripHeight(wrapper, strip.element);
  }

  const grid = document.createElement('div');
  grid.className = 'chp-schedule-grid';
  grid.style.gridTemplateColumns = gridTemplateColumns;
  grid.style.minWidth = minWidth;

  appendHeaderRow(grid, courtsData);
  appendDataRows(grid, courtsData, rows, searchOutcome, layout);
  wireCellMenu(grid, courtsData, tournamentId);

  wrapper.appendChild(grid);
  if (single) gridEl.appendChild(buildCourtPicker(wrapper, grid, courtsData, searchOutcome));
  gridEl.appendChild(wrapper);
  // Back where the reader was (see `held`). On a phone the court picker sets the horizontal position.
  fitFrameToWindow(wrapper);
  wrapper.scrollTop = held.top;
  if (single) wrapper.dispatchEvent(new Event(SHOW_COURT_EVENT));
  else wrapper.scrollLeft = held.left;

  if (searchOutcome.active && searchOutcome.matchCount === 0) {
    const notice = document.createElement('div');
    notice.className = 'chp-schedule-notice';
    notice.textContent = t('search.noResults');
    gridEl.appendChild(notice);
  }
}

const SHOW_COURT_EVENT = 'chp:show-court';

/**
 * Size the frame to end at the bottom of the window.
 *
 * Once the hero has scrolled away, what stands above the frame is the sticky tab strip and, inside the section,
 * the date and search controls (and on a phone the court picker). The frame's ceiling is the window less those,
 * so it ends at the window's bottom edge. A fixed 82vh left a blank band below it on a tall window and ran past
 * the edge on a short one (CA, 2026-12-26). Measured, not assumed: the controls wrap with the window's width
 * and grow with the reader's font size, so the fit is redone whenever they or the tabs change size.
 */
function fitFrameToWindow(wrapper: HTMLElement): void {
  frameFitObserver?.disconnect();
  frameFitObserver = null;
  const section = wrapper.closest<HTMLElement>('.section');
  if (!section) return;
  const tabs = document.querySelector<HTMLElement>('.tabs');
  const fit = () => {
    const within = wrapper.getBoundingClientRect().top - section.getBoundingClientRect().top;
    const above = (tabs?.offsetHeight ?? 0) + within;
    wrapper.style.setProperty('--chp-schedule-above', `${Math.round(above)}px`);
  };
  fit();
  if (typeof ResizeObserver === 'undefined') return;
  frameFitObserver = new ResizeObserver(fit);
  const header = document.getElementById('scheduleHeader');
  for (const element of [tabs, header, wrapper.previousElementSibling]) {
    if (element instanceof HTMLElement) frameFitObserver.observe(element);
  }
}

/** The first court with a search hit on it, if the search is active and found one. */
function firstMatchedCourtId(courtsData: any[], searchOutcome: ScheduleSearchOutcome): string | undefined {
  if (!searchOutcome.active) return undefined;
  const hit = (court: any) => (court.matchUps ?? []).some((m: any) => searchOutcome.matchedIds.has(m?.matchUpId));
  return courtsData.find(hit)?.courtId;
}

/** Which court the phone view opens on: a search hit first, else the court it was already showing. */
function courtToShow(courtsData: any[], searchOutcome: ScheduleSearchOutcome): number {
  const indexOf = (courtId?: string) => courtsData.findIndex((court) => court.courtId === courtId);
  const shown = indexOf(shownCourtId);
  const shownHasHit =
    shown >= 0 && (courtsData[shown].matchUps ?? []).some((m: any) => searchOutcome.matchedIds.has(m?.matchUpId));
  const matched = shownHasHit ? -1 : indexOf(firstMatchedCourtId(courtsData, searchOutcome));
  if (matched >= 0) return matched;
  return Math.max(shown, 0);
}

/**
 * The phone view's court picker: previous, a list of every court, next.
 *
 * The grid below still holds every court side by side and scrolls between them with a snap, so a
 * swipe works too; the picker follows the scroll and the scroll follows the picker. It sits outside
 * the scroller, so it stays put while the grid moves under it.
 */
function buildCourtPicker(
  wrapper: HTMLElement,
  grid: HTMLElement,
  courtsData: any[],
  searchOutcome: ScheduleSearchOutcome,
): HTMLElement {
  const picker = document.createElement('div');
  picker.className = 'chp-court-picker';

  const step = (label: string, glyph: string) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chp-court-picker__step';
    button.setAttribute('aria-label', label);
    button.textContent = glyph;
    return button;
  };
  const previous = step(t('schedule.previousCourt'), '‹');
  const next = step(t('schedule.nextCourt'), '›');

  const select = document.createElement('select');
  select.className = 'chp-court-picker__select';
  select.setAttribute('aria-label', t('schedule.court'));
  courtsData.forEach((court, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = court.courtName ?? court.courtId;
    select.appendChild(option);
  });

  const headers = () => Array.from(grid.querySelectorAll<HTMLElement>('.chp-schedule-court-header'));
  const reflect = (index: number) => {
    select.value = String(index);
    previous.disabled = index <= 0;
    next.disabled = index >= courtsData.length - 1;
    shownCourtId = courtsData[index]?.courtId;
  };
  const show = (index: number, behavior: ScrollBehavior) => {
    const all = headers();
    const target = all[Math.min(Math.max(index, 0), all.length - 1)];
    if (!target) return;
    wrapper.scrollTo({ left: target.offsetLeft - all[0].offsetLeft, behavior });
    reflect(all.indexOf(target));
  };
  const shownIndex = () => {
    const all = headers();
    const at = wrapper.scrollLeft + (all[0]?.offsetLeft ?? 0);
    let nearest = 0;
    all.forEach((header, index) => {
      if (Math.abs(header.offsetLeft - at) < Math.abs(all[nearest].offsetLeft - at)) nearest = index;
    });
    return nearest;
  };

  previous.addEventListener('click', () => show(shownIndex() - 1, 'smooth'));
  next.addEventListener('click', () => show(shownIndex() + 1, 'smooth'));
  select.addEventListener('change', () => show(Number(select.value), 'smooth'));
  wrapper.addEventListener('scroll', () => reflect(shownIndex()), { passive: true });
  // Fired once the grid is in the document: there is nothing to scroll before that.
  wrapper.addEventListener(SHOW_COURT_EVENT, () => show(courtToShow(courtsData, searchOutcome), 'instant'));

  picker.append(previous, select, next);
  return picker;
}

/**
 * Keep the grid's sticky court headers directly under the Now strip.
 *
 * Measured, not assumed: each layout's strip cell has its own height, and every layout grows with the
 * reader's font size. The constant set above is only the value before first layout.
 */
function observeStripHeight(wrapper: HTMLElement, stripElement: HTMLElement): void {
  if (typeof ResizeObserver === 'undefined') return;
  stripHeightObserver = new ResizeObserver(() => {
    const height = stripElement.offsetHeight;
    if (height > 0) wrapper.style.setProperty('--chp-strip-offset', `${height}px`);
  });
  stripHeightObserver.observe(stripElement);
}

/**
 * One delegated listener per container rather than a handler per cell: the grid
 * is rebuilt on every date change, search keystroke and live update, and
 * per-cell listeners would have to be torn down with it.
 *
 * The matchUp is resolved from the cell's `data-matchup-id` against the date's
 * own court data, so the popover always acts on the payload the cell was
 * rendered from.
 */
function wireCellMenu(container: HTMLElement, courtsData: any[], tournamentId?: string): void {
  if (!tournamentId) return;
  const byId = new Map<string, any>();
  for (const court of courtsData) {
    for (const matchUp of court.matchUps ?? []) {
      if (matchUp?.matchUpId) byId.set(matchUp.matchUpId, matchUp);
    }
  }

  container.addEventListener('click', (event) => {
    const cell = (event.target as HTMLElement | null)?.closest('[data-matchup-id]') as HTMLElement | null;
    const matchUpId = cell?.dataset.matchupId;
    const matchUp = matchUpId && byId.get(matchUpId);
    if (!matchUp) return;
    // Imported on first click, not at module load. The menu reaches the router
    // and the scoring-launch API client, and pulling that graph in statically
    // would drag every page renderer into the schedule module — which is both a
    // larger first paint and (measurably) an import-time `location` read in the
    // unit-test environment, where this module is loaded for its pure helpers.
    void import('./scheduleCellMenu').then(({ openScheduleCellMenu }) =>
      openScheduleCellMenu({ pointerEvent: event as MouseEvent, matchUp, tournamentId }),
    );
  });
}

function appendHeaderRow(grid: HTMLElement, courtsData: any[]): void {
  for (const court of courtsData) {
    const header = document.createElement('div');
    header.className = 'chp-schedule-court-header';
    header.textContent = court.courtName ?? court.courtId;
    grid.appendChild(header);
  }
}

function appendDataRows(
  grid: HTMLElement,
  courtsData: any[],
  rows: any[],
  searchOutcome: ScheduleSearchOutcome,
  layout: ScheduleCellLayout,
): void {
  rows.forEach((row) => {
    courtsData.forEach((_court, courtIndex) => {
      grid.appendChild(courtCellElement(row?.[`${COURT_PREFIX}${courtIndex}`], searchOutcome, layout));
    });
  });
}

function courtCellElement(matchUp: any, searchOutcome: ScheduleSearchOutcome, layout: ScheduleCellLayout): HTMLElement {
  const cell = document.createElement('div');
  cell.className = 'chp-schedule-cell';
  if (matchUp?.matchUpId) {
    cell.dataset.matchupId = matchUp.matchUpId;
    applySearchState(cell, matchUp.matchUpId, searchOutcome);
    // The Now strip needs no tag of ours: its own state pill already says LIVE.
    const gridCell = buildGridCell(matchUp, layout);
    if (matchUp?.liveTracked) markLiveTracked(gridCell);
    applySearchFill(gridCell, matchUp.matchUpId, searchOutcome);
    cell.appendChild(gridCell);
  } else {
    cell.classList.add('chp-schedule-cell--empty');
  }
  return cell;
}

/**
 * Mark a cell against the active search. Non-matching cells are dimmed rather
 * than removed (see `computeScheduleSearch`); matching ones are filled by the
 * cell itself (`applySearchFill`), so a hit is findable in a wide grid.
 */
function applySearchState(element: HTMLElement, matchUpId: string, searchOutcome: ScheduleSearchOutcome): void {
  if (!searchOutcome.active || !matchUpId) return;
  if (searchOutcome.matchedIds.has(matchUpId)) element.classList.add('chp-schedule-cell--match');
  else element.classList.add('chp-schedule-cell--dimmed');
}

/** The cell paints a search hit itself (`spl-cell--search-match`), with text colours chosen for that fill. */
function applySearchFill(gridCell: HTMLElement, matchUpId: string, searchOutcome: ScheduleSearchOutcome): void {
  if (!searchOutcome.active || !matchUpId) return;
  if (searchOutcome.matchedIds.has(matchUpId)) gridCell.classList.add('spl-cell--search-match');
}

/** The words the layouts print. Read at render time, so a locale change is never a stale snapshot. */
function cellLayoutLabels(): ScheduleCellLayoutLabels {
  return {
    final: t('schedule.cell.final'),
    retired: t('schedule.cell.retired'),
    defaulted: t('schedule.cell.defaulted'),
    walkover: t('schedule.cell.walkover'),
    doubleWalkover: t('schedule.cell.doubleWalkover'),
    abandoned: t('schedule.cell.abandoned'),
    cancelled: t('schedule.cell.cancelled'),
    live: t('schedule.cell.live'),
    called: t('schedule.cell.called'),
    waiting: t('schedule.cell.waiting'),
    tbd: t('schedule.cell.tbd'),
    bye: t('schedule.cell.bye'),
    winner: t('schedule.cell.winner'),
  };
}

function cellConfig(layout: ScheduleCellLayout, compact: boolean): ScheduleCellConfig {
  return { ...DEFAULT_SCHEDULE_CELL_CONFIG, layout, compact, layoutLabels: cellLayoutLabels() };
}

/** Build the courthive-components `.spl-grid-cell`, surfacing the factory schedule state for status styling. */
function buildGridCell(matchUp: any, layout: ScheduleCellLayout, compact = false): HTMLElement {
  const withState = { ...matchUp, scheduleState: matchUp.schedule?.[SCHEDULE_STATE] };
  const cell = buildScheduleGridCell(mapMatchUpToCellData(withState), cellConfig(layout, compact));
  // Stamped here as well as on the grid wrapper: the "Now" strip renders this
  // element directly into a component-owned cell we do not build, so this is
  // the only hook the delegated click handler has there.
  if (matchUp?.matchUpId) {
    cell.dataset.matchupId = matchUp.matchUpId;
    cell.classList.add('chp-schedule-cell-clickable');
  }
  return cell;
}

function buildStripData(courtsData: any[], rows: any[]) {
  const columns = courtsData.map((court, courtIndex) => ({
    courtId: court.courtId,
    cells: rows.map((row) => stripCell(row?.[`${COURT_PREFIX}${courtIndex}`])),
  }));
  const courts = courtsData.map((court) => ({ courtId: court.courtId, label: court.courtName ?? court.courtId }));
  return { grid: { columns }, courts };
}

function stripCell(matchUp: any) {
  if (!matchUp?.matchUpId) return null;
  return {
    matchUpId: matchUp.matchUpId,
    drawId: matchUp.drawId,
    roundNumber: matchUp.roundNumber,
    matchUpStatus: matchUp.matchUpStatus,
    winningSide: matchUp.winningSide,
    hasScore: !!(matchUp.score?.scoreStringSide1 || matchUp.score?.scoreStringSide2),
    participantIds: extractParticipantIds(matchUp),
    payload: matchUp,
  };
}

function extractParticipantIds(matchUp: any): string[] {
  const ids: string[] = [];
  for (const side of matchUp?.sides ?? []) {
    const participant = side.participant;
    if (participant?.individualParticipantIds?.length) {
      ids.push(...participant.individualParticipantIds);
    } else if (participant?.participantId) {
      ids.push(participant.participantId);
    } else if (side.participantId) {
      ids.push(side.participantId);
    }
  }
  return ids;
}

function renderEmptyState(gridEl: HTMLElement): void {
  const empty = document.createElement('div');
  empty.className = 'chp-schedule-placeholder';
  empty.textContent = 'No scheduled matches';
  gridEl.appendChild(empty);
}

/**
 * Test seam — pure helpers exposed for vitest only.
 */
export const __test__ = {
  collectScheduleDates,
  courtsForDate,
  gridTemplate,
  extractParticipantIds,
  buildStripData,
  venueZoneLabelText,
};
