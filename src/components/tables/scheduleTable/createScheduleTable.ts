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
  defaultScheduleCellLayout,
  mapMatchUpToCellData,
  DEFAULT_SCHEDULE_CELL_CONFIG,
} from 'courthive-components';

// constants and types
import type { ScheduleCellConfig, ScheduleCellLayout, ScheduleCellLayoutLabels } from 'courthive-components';
import { MINIMUM_SCHEDULE_COLUMNS } from 'src/common/constants/baseConstants';
import type { ScheduleSearchOutcome } from './scheduleGridState';

const { SCHEDULE_STATE } = factoryConstants.scheduleConstants;

const COURT_PREFIX = 'C|';
const MIN_ROWS_COUNT = 10;
const TIME_COL_WIDTH_PX = 50;
const MIN_COURT_WIDTH_PX = 110;
const STRIP_CELL_HEIGHT_PX = 80;
/**
 * The fixed layouts (Tiles, Cards, Draw) are sized in rem, so their court columns are too: below the
 * floor a name is mostly ellipsis, and above the ceiling a tile is mostly empty.
 */
const LAYOUT_MIN_COURT_WIDTH_REM = 12.5;
const LAYOUT_MAX_COURT_WIDTH_REM = 24;
/** Must match the `gap` the stylesheet gives a fixed-layout grid and its Now strip. */
const LAYOUT_GAP_PX = 8;

/**
 * A phone shows one court at a time (CA, 2026-12-13): the court fills the width, a swipe or the
 * picker above the grid moves to the next, and the cells are Tiles whatever the court count, because
 * the width that decides against Tiles on a desktop is not shared between courts here.
 */
const PHONE_QUERY = '(max-width: 768px)';
const PHONE_TIME_COL_WIDTH_PX = 32;
const SINGLE_COURT_HOST_CLASS = 'chp-schedule-host--single';

/** The Now strip is rebuilt with the grid; its height observer has to go with it. */
let stripHeightObserver: ResizeObserver | null = null;
/** The court a phone is showing. The grid is rebuilt on every live score, and must come back to it. */
let shownCourtId: string | undefined;

function isPhone(): boolean {
  return typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches;
}

/** How a grid of `courtCount` courts is drawn on this device. */
function scheduleView(courtCount: number, phone: boolean): { layout: ScheduleCellLayout; single: boolean } {
  if (phone) return { layout: 'tiles', single: true };
  return { layout: defaultScheduleCellLayout(courtCount), single: false };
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
  if (gridEl) removeAllChildNodes(gridEl);
  if (headerEl) removeAllChildNodes(headerEl);

  if (!scheduleDates.length || !gridEl) {
    if (gridEl) renderEmptyState(gridEl);
    return { courtsCount: 0 };
  }

  const tournamentId: string = context.tournamentId;
  let currentDate = scheduleDates[0];
  let search = '';

  const renderForDate = (scheduledDate: string) => {
    currentDate = scheduledDate;
    const courtsData = withLiveScoresForToday(courtsForDate(data, scheduledDate), scheduledDate);
    const rows =
      scheduleGovernor.courtGridRows({
        courtsData,
        courtPrefix: COURT_PREFIX,
        // The classic table is padded to a full page of ruled rows. Tiles are not: a row of empty
        // outlines says nothing to a spectator, so the grid ends where the day's order of play does.
        minRowsCount: scheduleView(courtsData.length, isPhone()).layout === 'classic' ? MIN_ROWS_COUNT : 1,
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
 * Say that a live score is unofficial.
 *
 * A fixed layout already prints the status and fills a live cell, so it needs only the explanation, on
 * the status it prints. The classic cell shows the score but no status, so it gets a LIVE tag of ours.
 */
function markLiveTracked(gridCell: HTMLElement): void {
  if (gridCell.classList.contains('spl-grid-cell--layout')) {
    const status = gridCell.querySelector<HTMLElement>('.spl-gc-status') ?? gridCell;
    status.title = t('schedule.liveTooltip');
    return;
  }
  const tag = document.createElement('span');
  tag.className = 'chp-live-tag';
  tag.textContent = t('schedule.live');
  tag.title = t('schedule.liveTooltip');
  (gridCell.querySelector('.spl-grid-cell__score') ?? gridCell).prepend(tag);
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
 * The classic cell is a ruled table, so it pads to a minimum column count and lets every column share
 * the width. A fixed layout draws separate tiles: padding it would push real courts off a laptop screen
 * to make room for empty ones, so it has exactly one column per court, each between the floor and the
 * ceiling, and whatever width is left stays empty at the end.
 */
function gridTemplate(
  courtCount: number,
  layout: ScheduleCellLayout = 'classic',
  single = false,
): { totalColumns: number; gridTemplateColumns: string; minWidth: string } {
  if (single) {
    // One court per screen: the width of the schedule (`cqi`, see the stylesheet) less the row-number
    // column and a gap on each side of the court.
    const court = `calc(100cqi - ${PHONE_TIME_COL_WIDTH_PX + 2 * LAYOUT_GAP_PX}px)`;
    const gridTemplateColumns = `${PHONE_TIME_COL_WIDTH_PX}px repeat(${courtCount}, ${court})`;
    // Every court and the gap before it is one screen less the row-number column and a gap.
    const step = `(100cqi - ${PHONE_TIME_COL_WIDTH_PX + LAYOUT_GAP_PX}px)`;
    const minWidth = `calc(${PHONE_TIME_COL_WIDTH_PX + LAYOUT_GAP_PX}px + ${courtCount} * ${step})`;
    return { totalColumns: courtCount, gridTemplateColumns, minWidth };
  }
  if (layout !== 'classic') {
    const gridTemplateColumns = `${TIME_COL_WIDTH_PX}px repeat(${courtCount}, minmax(${LAYOUT_MIN_COURT_WIDTH_REM}rem, ${LAYOUT_MAX_COURT_WIDTH_REM}rem))`;
    const fixedPx = TIME_COL_WIDTH_PX + courtCount * LAYOUT_GAP_PX;
    const minWidth = `calc(${fixedPx}px + ${courtCount * LAYOUT_MIN_COURT_WIDTH_REM}rem)`;
    return { totalColumns: courtCount, gridTemplateColumns, minWidth };
  }
  const emptyCalc = MINIMUM_SCHEDULE_COLUMNS - courtCount;
  const emptyCount = emptyCalc <= 0 ? 1 : emptyCalc;
  const totalColumns = courtCount + emptyCount;
  const gridTemplateColumns = `${TIME_COL_WIDTH_PX}px repeat(${totalColumns}, minmax(${MIN_COURT_WIDTH_PX}px, 1fr))`;
  const minWidth = `${TIME_COL_WIDTH_PX + totalColumns * MIN_COURT_WIDTH_PX}px`;
  return { totalColumns, gridTemplateColumns, minWidth };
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
  // Tiles while the courts fit at their width, the classic cell above that: the same rule TMX starts from.
  const { layout, single } = scheduleView(courtCount, isPhone());
  const { totalColumns, gridTemplateColumns, minWidth } = gridTemplate(courtCount, layout, single);
  gridEl.classList.toggle(SINGLE_COURT_HOST_CLASS, single);

  const wrapper = document.createElement('div');
  wrapper.className = 'chp-schedule';
  wrapper.dataset.cellLayout = layout;
  if (layout !== 'classic') wrapper.classList.add('chp-schedule--fixed');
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
        spacerLabel: t('schedule.now'),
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

  appendHeaderRow(grid, courtsData, totalColumns - courtCount);
  appendDataRows(grid, courtsData, rows, totalColumns - courtCount, searchOutcome, layout);
  wireCellMenu(grid, courtsData, tournamentId);

  wrapper.appendChild(grid);
  if (single) gridEl.appendChild(buildCourtPicker(wrapper, grid, courtsData, searchOutcome));
  gridEl.appendChild(wrapper);
  if (single) wrapper.dispatchEvent(new Event(SHOW_COURT_EVENT));

  if (searchOutcome.active && searchOutcome.matchCount === 0) {
    const notice = document.createElement('div');
    notice.className = 'chp-schedule-notice';
    notice.textContent = t('search.noResults');
    gridEl.appendChild(notice);
  }
}

const SHOW_COURT_EVENT = 'chp:show-court';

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
 * Measured, not assumed: a fixed-layout strip cell is taller than the classic one, and every layout
 * grows with the reader's font size. The constant set above is only the value before first layout.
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

function appendHeaderRow(grid: HTMLElement, courtsData: any[], emptyCount: number): void {
  const corner = document.createElement('div');
  corner.className = 'chp-schedule-corner';
  grid.appendChild(corner);

  for (const court of courtsData) {
    const header = document.createElement('div');
    header.className = 'chp-schedule-court-header';
    header.textContent = court.courtName ?? court.courtId;
    grid.appendChild(header);
  }

  for (let i = 0; i < emptyCount; i++) {
    grid.appendChild(emptyHeaderCell());
  }
}

function emptyHeaderCell(): HTMLElement {
  const cell = document.createElement('div');
  cell.className = 'chp-schedule-court-header chp-schedule-court-header--empty';
  return cell;
}

function appendDataRows(
  grid: HTMLElement,
  courtsData: any[],
  rows: any[],
  emptyCount: number,
  searchOutcome: ScheduleSearchOutcome,
  layout: ScheduleCellLayout,
): void {
  rows.forEach((row, rowIndex) => {
    const rowNumber = document.createElement('div');
    rowNumber.className = 'chp-schedule-rownum';
    rowNumber.textContent = String(rowIndex + 1);
    grid.appendChild(rowNumber);

    courtsData.forEach((_court, courtIndex) => {
      grid.appendChild(courtCellElement(row?.[`${COURT_PREFIX}${courtIndex}`], searchOutcome, layout));
    });

    for (let i = 0; i < emptyCount; i++) {
      const empty = document.createElement('div');
      empty.className = 'chp-schedule-cell chp-schedule-cell--empty';
      grid.appendChild(empty);
    }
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
 * than removed (see `computeScheduleSearch`); matching ones are outlined so a
 * hit is findable in a wide grid without scanning every column.
 */
function applySearchState(element: HTMLElement, matchUpId: string, searchOutcome: ScheduleSearchOutcome): void {
  if (!searchOutcome.active || !matchUpId) return;
  if (searchOutcome.matchedIds.has(matchUpId)) element.classList.add('chp-schedule-cell--match');
  else element.classList.add('chp-schedule-cell--dimmed');
}

/**
 * A fixed-layout cell paints a search hit itself (`spl-cell--search-match`), with text colours chosen
 * for that fill; the classic cell has no such state and is outlined by its wrapper instead.
 */
function applySearchFill(gridCell: HTMLElement, matchUpId: string, searchOutcome: ScheduleSearchOutcome): void {
  if (!searchOutcome.active || !matchUpId || !gridCell.classList.contains('spl-grid-cell--layout')) return;
  if (searchOutcome.matchedIds.has(matchUpId)) gridCell.classList.add('spl-cell--search-match');
}

/** The words the fixed layouts print. Read at render time, so a locale change is never a stale snapshot. */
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
  if (layout === 'classic') return DEFAULT_SCHEDULE_CELL_CONFIG;
  return { ...DEFAULT_SCHEDULE_CELL_CONFIG, layout, compact, layoutLabels: cellLayoutLabels() };
}

/** Build the courthive-components `.spl-grid-cell`, surfacing the factory schedule state for status styling. */
function buildGridCell(matchUp: any, layout: ScheduleCellLayout = 'classic', compact = false): HTMLElement {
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
