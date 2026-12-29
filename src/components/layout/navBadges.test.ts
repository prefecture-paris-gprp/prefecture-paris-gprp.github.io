import { navTargetOf } from './navBadges';

describe('navTargetOf', () => {
  const t = ['/', '/notifications', '/budget', '/budget/compte/abc', '/contacts', '/permis', '/permis/depot'];
  it('onglet le plus précis', () => {
    expect(navTargetOf('/budget?onglet=acces', t)).toBe('/budget');
    expect(navTargetOf('/budget/compte/abc?x=1', t)).toBe('/budget/compte/abc');
    expect(navTargetOf('/permis/depot', t)).toBe('/permis/depot');
    expect(navTargetOf('/permis', t)).toBe('/permis');
    expect(navTargetOf('/contacts?id=1', t)).toBe('/contacts');
  });
  it('fiche d’un élément : compte sur la liste', () => {
    expect(navTargetOf('/association/123?x=1', [...t, '/associations'])).toBe('/associations');
    expect(navTargetOf('/association/123', t)).toBeNull();
  });
  it('ni tableau de bord ni page inconnue', () => {
    expect(navTargetOf('/', t)).toBeNull();
    expect(navTargetOf('/inconnu/1', t)).toBeNull();
    expect(navTargetOf('/permisx', t)).toBeNull();
  });
});
