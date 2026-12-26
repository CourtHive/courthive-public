import { TOURNAMENT_HERO, TOURNAMENT_SECTIONS } from 'src/common/constants/elementConstants';
import { displayTabContent, tabNames } from './helpers/tabDisplay';
import { getTabContentId, getTabId } from './helpers/tabIds';
import { t } from 'src/i18n/i18n';

export const tournamentFramework = () => {
  // The page runs the width of the window, inset by one fluid gutter that the navbar, hero, tabs and every
  // tab's content share (layout.css, `--chp-gutter`). There is no centred column to grow past.
  const container = document.createElement('div');
  container.className = 'chp-shell';

  // Stable mount point only. The identity band itself is data-driven and is
  // built by `buildTournamentHero` once tournamentInfo resolves, because its
  // layout depends on the artwork's aspect ratio.
  const hero = document.createElement('section');
  hero.id = TOURNAMENT_HERO;
  container.appendChild(hero);

  const tabs = document.createElement('div');
  const sections = document.createElement('div');
  sections.id = TOURNAMENT_SECTIONS;

  container.appendChild(tabs);
  container.appendChild(sections);

  // sections come after tabs in the DOM, but generate them first so they can be referenced in onclick actions
  tabNames.forEach((tabName) => {
    const section = document.createElement('section');
    section.className = 'section is-fluid is-centered';
    section.style.display = 'none';
    section.id = getTabContentId(tabName);
    // section.innerHTML = `<h1>${tabName}</h1>`;
    sections.appendChild(section);
  });

  // Left-aligned on the shared gutter, and sticky, so the tabs stay in reach on a long schedule or draw.
  tabs.className = 'tabs';
  const ul = document.createElement('ul');
  tabNames.forEach((tabName) => {
    const tab = document.createElement('li');
    tab.id = getTabId(tabName);
    tab.style.display = 'none';
    tab.className = 'menu';
    // A button, so the tabs take keyboard focus; the current one carries aria-current (tabDisplay).
    const tabLink = document.createElement('button');
    tabLink.type = 'button';
    tabLink.textContent = t(`tabs.${tabName.toLowerCase()}`);
    tabLink.onclick = () => displayTabContent(tabName, { updateUrl: true });
    tab.appendChild(tabLink);
    ul.appendChild(tab);
  });
  tabs.appendChild(ul);

  return container;
};
