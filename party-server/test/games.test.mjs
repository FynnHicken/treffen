// Tests für die Spiel-ID-Liste (games.js): feste Liste, Liste vom Spieleserver, Rückfall bei Fehlern.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameRegistry, idsFromCatalog, STATIC_GAME_IDS, FALLBACK_SERVER_GAME_IDS } from '../games.js';

const quiet = { log() {}, warn() {} };
const okFetch = (body) => async () => ({ ok: true, status: 200, json: async () => body });

test('Ohne URL gelten feste Liste und bisherige Spieltisch-Spiele', async () => {
    const reg = createGameRegistry({ url: '', log: quiet });
    assert.equal(await reg.refresh(), false);
    for (const id of [...STATIC_GAME_IDS, ...FALLBACK_SERVER_GAME_IDS]) assert.ok(reg.isKnown(id), id);
    assert.equal(reg.isKnown('codenames2'), false);
});

test('Neues Spiel aus /api/games wird bekannt, ungültige IDs nicht', async () => {
    const body = { games: [{ id: 'mensch' }, { id: 'codenames2' }, { id: '../böse' }, { id: 7 }, null] };
    const reg = createGameRegistry({ url: 'http://x/api/games', fetchImpl: okFetch(body), log: quiet });
    assert.equal(await reg.refresh(), true);
    assert.ok(reg.isKnown('codenames2'));
    assert.ok(reg.isKnown('monopoly'), 'feste Spiele bleiben');
    assert.equal(reg.isKnown('aale'), false, 'nicht mehr gelistet');
    assert.equal(reg.isKnown('../böse'), false);
    assert.deepEqual(idsFromCatalog(body), ['mensch', 'codenames2']);
    assert.equal(new Set(reg.ids()).size, reg.ids().length, 'keine doppelten IDs');
});

test('Fehler beim Laden behält den letzten Stand', async () => {
    let fail = false;
    const fetchImpl = async () => {
        if (fail) throw new Error('weg');
        return { ok: true, status: 200, json: async () => ({ games: [{ id: 'neu' }] }) };
    };
    const reg = createGameRegistry({ url: 'http://x', fetchImpl, log: quiet });
    await reg.refresh();
    fail = true;
    assert.equal(await reg.refresh(), false);
    assert.ok(reg.isKnown('neu'));
    const empty = createGameRegistry({ url: 'http://x', fetchImpl: okFetch({ games: [] }), log: quiet });
    assert.equal(await empty.refresh(), false, 'leere Liste zählt als Fehler');
    assert.ok(empty.isKnown('aale'));
});
