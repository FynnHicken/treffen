import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAuthStore, getClientIp, parseCookies } from '../auth.js';

function mkTempDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'treffen-auth-test-'));
}

test('Erster Account wird automatisch Admin, zweiter normaler User, Passwort wird mit scrypt gehasht', () => {
    const dir = mkTempDir();
    try {
        const store = createAuthStore({ dataDir: dir, adminUsersEnv: '' });
        assert.equal(store.hasAnyAdmin(), false);

        const r1 = store.register({ username: 'Luk', password: 'supersecret123', displayName: 'Luk', color: '#38bdf8' });
        assert.equal(r1.ok, true);
        assert.equal(r1.user.role, 'admin');
        assert.ok(r1.token);

        const r2 = store.register({ username: 'Fynn', password: 'anothersecret', displayName: 'Fynn' });
        assert.equal(r2.ok, true);
        assert.equal(r2.user.role, 'user');

        // Passwort darf niemals im Klartext in auth-db.json stehen
        const rawDb = fs.readFileSync(path.join(dir, 'auth-db.json'), 'utf8');
        assert.equal(rawDb.includes('supersecret123'), false);
        assert.equal(rawDb.includes('scrypt$'), true);

        // Login mit falschem / richtigem Passwort
        const badLogin = store.login({ username: 'luk', password: 'wrongpassword' });
        assert.equal(badLogin.ok, false);
        assert.equal(badLogin.status, 401);

        const okLogin = store.login({ username: 'LUK', password: 'supersecret123' });
        assert.equal(okLogin.ok, true);
        assert.equal(okLogin.user.role, 'admin');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Rollenverwaltung, letzter-Admin-Schutz und Einmal-Passwort-Reset-Code', () => {
    const dir = mkTempDir();
    try {
        const store = createAuthStore({ dataDir: dir, adminUsersEnv: '' });
        const adminReg = store.register({ username: 'admin1', password: 'password123' });
        const userReg = store.register({ username: 'spieler1', password: 'password456' });

        const adminReq = { headers: { cookie: `treffen_session=${adminReg.token}` } };
        const userReq = { headers: { cookie: `treffen_session=${userReg.token}` } };

        const adminObj = store.getUserFromRequest(adminReq);
        const userObj = store.getUserFromRequest(userReq);
        assert.equal(adminObj.role, 'admin');
        assert.equal(userObj.role, 'user');

        // Normaler User darf keine Rollen ändern
        const denied = store.setUserRole(userObj, adminObj.id, 'user');
        assert.equal(denied.ok, false);
        assert.equal(denied.status, 403);

        // Letzter Admin darf sich nicht selbst herabstufen
        const lastAdmin = store.setUserRole(adminObj, adminObj.id, 'user');
        assert.equal(lastAdmin.ok, false);
        assert.equal(lastAdmin.status, 400);

        // Profil-Sync aktualisiert Daten und bleibt nach Neustart erhalten
        const upd = store.updateProfile(userObj, { displayName: 'ProSpieler', color: '#22c55e' });
        assert.equal(upd.ok, true);
        assert.equal(upd.user.displayName, 'ProSpieler');
        assert.equal(upd.user.color, '#22c55e');

        // Einmal-Reset-Code für spieler1
        const rc = store.createPasswordResetCode(userObj.id);
        assert.equal(rc.ok, true);
        assert.ok(rc.resetCode);

        const resetRes = store.resetPasswordWithCode({
            username: 'spieler1',
            resetCode: rc.resetCode,
            newPassword: 'newpassword789'
        });
        assert.equal(resetRes.ok, true);

        // Alter Code ist verbraucht, neues Passwort funktioniert
        const reuse = store.resetPasswordWithCode({
            username: 'spieler1',
            resetCode: rc.resetCode,
            newPassword: 'anotherpassword'
        });
        assert.equal(reuse.ok, false);

        const storeReloaded = createAuthStore({ dataDir: dir, adminUsersEnv: '' });
        const loginNew = storeReloaded.login({ username: 'spieler1', password: 'newpassword789' });
        assert.equal(loginNew.ok, true);
        assert.equal(loginNew.user.displayName, 'ProSpieler');
        assert.equal(loginNew.user.color, '#22c55e');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Beschädigte Kontodatei: Konten gesperrt, niemand wird Admin, Datei bleibt unverändert', () => {
    const dir = mkTempDir();
    const file = path.join(dir, 'auth-db.json');
    try {
        createAuthStore({ dataDir: dir, adminUsersEnv: '' }).register({ username: 'luk', password: 'geheim1' });
        const good = fs.readFileSync(file, 'utf8');
        for (const bad of [good.slice(0, -20), '', '{"users":{}}']) {
            fs.writeFileSync(file, bad);
            const store = createAuthStore({ dataDir: dir, adminUsersEnv: '' });
            assert.equal(store.register({ username: 'fremder', password: 'geheim1' }).status, 503);
            assert.equal(store.login({ username: 'luk', password: 'geheim1' }).status, 503);
            assert.equal(store.hasAnyAdmin(), true, 'Host-Tickets dürfen jetzt keine Updates auslösen');
            assert.equal(fs.readFileSync(file, 'utf8'), bad);
        }
        fs.writeFileSync(file, good);
        assert.equal(createAuthStore({ dataDir: dir, adminUsersEnv: '' }).login({ username: 'luk', password: 'geheim1' }).ok, true);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Login-Bremse: gefälschtes X-Forwarded-For hilft nicht, Fehlversuche zählen auch pro Konto', () => {
    const req = (xff, extra = {}) => ({ headers: { 'x-forwarded-for': xff, ...extra }, socket: { remoteAddress: '172.18.0.2' } });
    assert.equal(getClientIp(req('1.2.3.4, 9.9.9.9'), {}), '9.9.9.9');
    assert.equal(getClientIp(req('1.2.3.4, 9.9.9.9, 172.18.0.5'), { TREFFEN_PROXY_HOPS: '2' }), '9.9.9.9');
    assert.equal(getClientIp(req('9.9.9.9'), { TREFFEN_PROXY_HOPS: '2' }), '9.9.9.9');
    assert.equal(getClientIp(req(''), {}), '172.18.0.2');
    assert.equal(getClientIp(req('1.1.1.1', { 'fly-client-ip': '8.8.8.8' }), { FLY_APP_NAME: 'treffen' }), '8.8.8.8');
    assert.equal(getClientIp(req('1.1.1.1', { 'fly-client-ip': '8.8.8.8' }), {}), '1.1.1.1', 'außerhalb von Fly nicht vertrauen');

    const dir = mkTempDir();
    try {
        const store = createAuthStore({ dataDir: dir, adminUsersEnv: '' });
        store.register({ username: 'luk', password: 'geheim1', ip: 'a' });
        store.register({ username: 'fynn', password: 'geheim2', ip: 'a' });
        const tries = Array.from({ length: 20 }, (_, i) => store.login({ username: 'luk', password: 'falsch', ip: `10.0.0.${i}` }).status);
        assert.equal(tries.filter(s => s === 401).length, 12);
        assert.equal(tries.at(-1), 429);
        assert.equal(store.login({ username: 'fynn', password: 'geheim2', ip: 'b' }).ok, true, 'andere Konten bleiben frei');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Kaputt kodiertes Cookie bricht die Anfrage nicht ab', () => {
    assert.deepEqual(parseCookies('x=%; treffen_session=abc'), { x: '%', treffen_session: 'abc' });
});
