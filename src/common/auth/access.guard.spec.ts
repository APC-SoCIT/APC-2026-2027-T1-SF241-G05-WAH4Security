import { actorAllowed, parseBearer } from './access.guard';
import type { Principal } from './principal';

const TOKEN = 'A'.repeat(43);

describe('parseBearer', () => {
  it('extracts a well-formed bearer token', () => {
    expect(parseBearer(`Bearer ${TOKEN}`)).toBe(TOKEN);
  });
  it.each([undefined, ''])('reports a missing header (%p)', (h) => {
    expect(parseBearer(h)).toBe('missing');
  });
  it.each([
    `Basic ${Buffer.from('client:secret').toString('base64')}`, // service credentials are not accepted here
    `bearer ${TOKEN}`,
    `Bearer ${TOKEN}x`,
    `Bearer ${'A'.repeat(42)}`,
    `Bearer ${TOKEN} extra`,
    'Bearer ' + 'A'.repeat(42) + '=',
  ])('rejects malformed header %p', (h) => {
    expect(parseBearer(h)).toBe('malformed');
  });
  it('rejects repeated Authorization headers', () => {
    expect(parseBearer([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`])).toBe('malformed');
  });
});

describe('actorAllowed', () => {
  const p = (over: Partial<Principal>): Principal => ({
    userId: 'u',
    sessionId: 's',
    serviceId: null,
    adminScope: null,
    adminFacilityId: null,
    ...over,
  });
  const central = p({ adminScope: 'Central' });
  const facility = p({ adminScope: 'Facility', adminFacilityId: 'f1' });
  const plain = p({});
  const appSession = p({ adminScope: 'Central', serviceId: 'svc' });

  it('Central-only endpoints admit only Central Administrators on a portal session', () => {
    expect([central, facility, plain, appSession].map((x) => actorAllowed(x, ['CentralAdministrator']))).toEqual([true, false, false, false]);
  });
  it('Facility-only endpoints admit only Facility Administrators with a facility, on a portal session', () => {
    expect([central, facility, plain, p({ adminScope: 'Facility' })].map((x) => actorAllowed(x, ['FacilityAdministrator']))).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });
  it('shared endpoints (decision 14) admit either administrator', () => {
    expect([central, facility, plain].map((x) => actorAllowed(x, ['CentralAdministrator', 'FacilityAdministrator']))).toEqual([true, true, false]);
  });
  it('ServiceUser endpoints admit any signed-in user', () => {
    expect([central, facility, plain, appSession].every((x) => actorAllowed(x, ['ServiceUser']))).toBe(true);
  });
});
