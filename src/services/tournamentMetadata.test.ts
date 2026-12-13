import { buildTournamentMetadata, FACTORY_SKILLS, FACTORY_SKILLS_INDEX, scriptSafeJson } from './tournamentMetadata';
import { describe, expect, it } from 'vitest';

const PAGE = 'https://courthive.net/pub/#/tournament/t-1';

const info = {
  tournamentId: 't-1',
  tournamentName: 'Club Open',
  startDate: '2026-06-12',
  endDate: '2026-06-14',
  venues: [{ venueName: 'Center Club' }, { venueName: 'North Courts' }],
  eventInfo: [{ eventName: "Men's Singles" }, { eventName: "Women's Singles" }],
  parentOrganisation: { organisationName: 'City Tennis' },
  onlineResources: [{ name: 'tournamentImage', identifier: 'https://example.org/open.png' }],
};

describe('buildTournamentMetadata', () => {
  it('describes the tournament from its published info', () => {
    const metadata = buildTournamentMetadata(info, PAGE, 'CourtHive');
    expect(metadata?.title).toEqual('Club Open · CourtHive');
    expect(metadata?.description).toEqual(
      'Club Open, 2026-06-12 to 2026-06-14, at Center Club, North Courts, 2 events. Draws, order of play and results.',
    );
    expect(metadata?.image).toEqual('https://example.org/open.png');
    expect(metadata?.url).toEqual(PAGE);
  });

  it('names the tournament as a schema.org SportsEvent, and links the page to the factory skills', () => {
    const graph = (buildTournamentMetadata(info, PAGE)?.jsonLd as any)['@graph'];
    const [event, page] = graph;
    expect(event['@type']).toEqual('SportsEvent');
    expect(event.name).toEqual('Club Open');
    expect(event.startDate).toEqual('2026-06-12');
    expect(event.location.map((place: any) => place.name)).toEqual(['Center Club', 'North Courts']);
    expect(event.organizer.name).toEqual('City Tennis');
    expect(event.subEvent).toHaveLength(2);
    expect(page['@type']).toEqual('WebPage');
    expect(page.about['@id']).toEqual(event['@id']);
    expect(page.significantLink).toEqual([FACTORY_SKILLS_INDEX, FACTORY_SKILLS]);
  });

  it('leaves out what was not published, and an image that is not a web address', () => {
    const metadata = buildTournamentMetadata(
      {
        tournamentId: 't-2',
        tournamentName: 'Junior Cup',
        onlineResources: [{ name: 'tournamentImage', identifier: 'court-svg' }],
      },
      PAGE,
    );
    const [event] = (metadata?.jsonLd as any)['@graph'];
    expect(metadata?.description).toEqual('Junior Cup. Draws, order of play and results.');
    expect(metadata?.image).toBeUndefined();
    for (const absent of ['startDate', 'endDate', 'location', 'organizer', 'image', 'subEvent']) {
      expect(event).not.toHaveProperty(absent);
    }
  });

  it('describes nothing without an id and a name', () => {
    expect(buildTournamentMetadata({ tournamentName: 'No id' }, PAGE)).toBeUndefined();
    expect(buildTournamentMetadata({ tournamentId: 't-3', tournamentName: '  ' }, PAGE)).toBeUndefined();
  });
});

describe('scriptSafeJson', () => {
  it('cannot close the script element it is written into', () => {
    const hostile = { name: '</script><script>alert(1)</script> & <!--' };
    const json = scriptSafeJson(hostile);
    expect(json).not.toMatch(/[<>&]/);
    // and it is still the same data
    expect(JSON.parse(json)).toEqual(hostile);
  });
});
