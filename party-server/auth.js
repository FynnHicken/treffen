// ============================================================================
// Treffen – Optionales Konto-, Session- & Admin-System (lokal pro Host)
//
// Sicherheitsmodell:
// - Passwörter werden nie im Klartext gespeichert: scrypt + eigener 16-Byte-Salt
//   + timingSafeEqual.
// - Sessions laufen über zufällige 32-Byte-Tokens in HttpOnly-Cookies
//   (SameSite=Lax, Secure bei HTTPS).
// - Rate-Limiting pro IP für Login/Registrierung/Passwort-Reset, dazu Fehlversuche pro
//   Konto (greift auch, wenn jemand seine IP wechselt oder fälscht).
// - Ist auth-db.json da, aber unlesbar, bleibt das Konto-System gesperrt (503), statt leer
//   neu zu starten: Sonst würde der nächste Registrierte Admin und die Datei überschrieben.
// - Admin-Bootstrap ohne Secrets im Git-Repo:
//     1) Optional über Env-Var TREFFEN_ADMIN_USERS (kommagetrennte Usernamen).
//     2) Wenn kein Admin existiert und TREFFEN_ADMIN_USERS leer ist, wird der
//        allererste registrierte Account auf diesem Host automatisch Admin.
// ============================================================================

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const SESSION_COOKIE_NAME = 'treffen_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 Tage
const RESET_CODE_TTL_MS = 15 * 60 * 1000;       // 15 Minuten
const RATE_WINDOW_MS = 60 * 1000;               // 1 Minute
const RATE_MAX_ATTEMPTS = 12;
const RATE_MAX_BUCKETS = 1000;                  // darüber werden abgelaufene Einträge entfernt

const MAX_AVATAR_LEN = 65536;
const SAFE_AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const SAFE_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const USERNAME_RE = /^[a-zA-Z0-9_-]{2,20}$/;

function sanitizeColor(val) {
    if (typeof val === 'string' && SAFE_COLOR_RE.test(val.trim())) {
        return val.trim().toLowerCase();
    }
    return '#6366f1';
}

function sanitizeAvatar(val) {
    if (typeof val !== 'string' || !val) return '';
    const trimmed = val.trim();
    if (trimmed.length > MAX_AVATAR_LEN) return '';
    return SAFE_AVATAR_RE.test(trimmed) ? trimmed : '';
}

function sanitizeDisplayName(val, fallback) {
    if (typeof val !== 'string') return fallback;
    const clean = val.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
    return clean || fallback;
}

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
    return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
    if (typeof storedHash !== 'string' || !storedHash.startsWith('scrypt$')) return false;
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    try {
        const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
        const expected = Buffer.from(expectedHex, 'hex');
        if (derived.length !== expected.length) return false;
        return crypto.timingSafeEqual(derived, expected);
    } catch {
        return false;
    }
}

export function parseCookies(cookieHeader) {
    const out = {};
    if (typeof cookieHeader !== 'string' || !cookieHeader) return out;
    for (const part of cookieHeader.split(';')) {
        const idx = part.indexOf('=');
        if (idx <= 0) continue;
        const key = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (!key) continue;
        try {
            out[key] = decodeURIComponent(val);
        } catch {
            out[key] = val;   // fremdes, kaputt kodiertes Cookie darf die Anfrage nicht abbrechen
        }
    }
    return out;
}

export function isHttpsRequest(req) {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    return proto === 'https' || Boolean(req.socket && req.socket.encrypted);
}

/**
 * IP des Aufrufers fürs Rate-Limit. Jeder Proxy hängt an X-Forwarded-For hinten an, alles davor kann der
 * Aufrufer selbst erfinden. Darum zählt der Eintrag, den unser äußerster Proxy geschrieben hat:
 * TREFFEN_PROXY_HOPS = Zahl der eigenen Proxys (1 = Hub-Nginx, 2 = Caddy davor).
 * Auf Fly.io setzt der Fly-Proxy Fly-Client-IP selbst.
 */
export function getClientIp(req, env = process.env) {
    if (env.FLY_APP_NAME) {
        const fly = String(req.headers['fly-client-ip'] || '').trim();
        if (fly) return fly;
    }
    const hops = Math.max(1, parseInt(env.TREFFEN_PROXY_HOPS || '1', 10) || 1);
    const chain = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean);
    return chain[Math.max(0, chain.length - hops)] || (req.socket && req.socket.remoteAddress) || 'unknown';
}

export function buildSessionCookie(token, { secure = false, maxAgeSec = Math.floor(SESSION_TTL_MS / 1000) } = {}) {
    const parts = [
        `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
        'Path=/',
        'HttpOnly',
        'SameSite=Lax',
        `Max-Age=${maxAgeSec}`
    ];
    if (secure) parts.push('Secure');
    return parts.join('; ');
}

export function buildClearSessionCookie({ secure = false } = {}) {
    return buildSessionCookie('', { secure, maxAgeSec: 0 });
}

export function createAuthStore({
    dataDir = process.env.TREFFEN_DATA_DIR || path.join(process.cwd(), 'data'),
    adminUsersEnv = process.env.TREFFEN_ADMIN_USERS || ''
} = {}) {
    const dbPath = path.join(dataDir, 'auth-db.json');
    const configuredAdmins = new Set(
        String(adminUsersEnv)
            .split(',')
            .map(s => s.trim().toLowerCase())
            .filter(Boolean)
    );

    let state = { version: 1, users: [], sessions: [] };
    let broken = false;            // Datei vorhanden, aber unlesbar → nichts anlegen, nichts überschreiben
    const rateBuckets = new Map(); // "ip:…" | "user:…" -> number[]

    function load() {
        let raw;
        try {
            raw = fs.readFileSync(dbPath, 'utf8');
        } catch (err) {
            if (err.code === 'ENOENT') return;      // erster Start
            lockBroken(err);
            return;
        }
        try {
            const parsed = JSON.parse(raw);
            if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.sessions)) {
                throw new Error('unerwarteter Aufbau');
            }
            state = { version: 1, users: parsed.users, sessions: parsed.sessions };
            pruneExpiredSessions(false);
        } catch (err) {
            lockBroken(err);
        }
    }

    function lockBroken(err) {
        broken = true;
        console.error(`❌ ${dbPath} ist nicht lesbar (${err.message}). Konten sind gesperrt, die Datei bleibt ` +
            'unverändert. Datei reparieren oder aus dem Backup holen (oder löschen = neu anfangen), dann neu starten.');
    }

    function brokenError() {
        return { ok: false, status: 503, error: 'Konten sind gerade nicht verfügbar (Kontodatei beschädigt). Spielen geht weiter ohne Konto.' };
    }

    function save() {
        if (broken) return;
        try {
            fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
            const tmpPath = `${dbPath}.${process.pid}.${Date.now()}.tmp`;
            fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
            fs.renameSync(tmpPath, dbPath);
        } catch (err) {
            console.error('Fehler beim Speichern von auth-db.json:', err.message);
        }
    }

    function pruneExpiredSessions(persist = true) {
        const now = Date.now();
        const before = state.sessions.length;
        state.sessions = state.sessions.filter(s => s && s.expiresAt > now);
        if (persist && state.sessions.length !== before) save();
    }

    function recentAttempts(key, now = Date.now()) {
        return (rateBuckets.get(key) || []).filter(ts => ts > now - RATE_WINDOW_MS);
    }

    function noteAttempt(key) {
        const now = Date.now();
        if (rateBuckets.size >= RATE_MAX_BUCKETS) {
            for (const k of [...rateBuckets.keys()]) if (!recentAttempts(k, now).length) rateBuckets.delete(k);
        }
        rateBuckets.set(key, [...recentAttempts(key, now), now]);
    }

    function checkRateLimit(ip) {
        const key = `ip:${ip}`;
        if (recentAttempts(key).length >= RATE_MAX_ATTEMPTS) return false;
        noteAttempt(key);
        return true;
    }

    /** Zu viele Fehlversuche auf dieses Konto in der letzten Minute (egal von welcher IP)? */
    function accountLocked(user) {
        return Boolean(user) && recentAttempts(`user:${user.id}`).length >= RATE_MAX_ATTEMPTS;
    }

    function noteFailure(user) {
        if (user) noteAttempt(`user:${user.id}`);
    }

    function toPublicUser(u) {
        if (!u) return null;
        return {
            id: u.id,
            username: u.username,
            role: u.role === 'admin' ? 'admin' : 'user',
            displayName: u.displayName || u.username,
            avatar: u.avatar || '',
            color: u.color || '#6366f1',
            createdAt: u.createdAt,
            lastLoginAt: u.lastLoginAt || u.createdAt,
            stats: u.stats || { gamesPlayed: 0, wins: 0, byGame: {} }
        };
    }

    function hasAnyAdmin() {
        // Beschädigte Kontodatei: Es gab wohl einen Admin → Admin-Rechte nicht an andere vergeben
        return broken || state.users.some(u => u.role === 'admin');
    }

    function createSessionForUser(user) {
        pruneExpiredSessions(false);
        const token = crypto.randomBytes(32).toString('hex');
        const now = Date.now();
        state.sessions.push({
            token,
            userId: user.id,
            createdAt: now,
            expiresAt: now + SESSION_TTL_MS
        });
        // Maximal 10 parallele Sessions pro Nutzer halten
        const userSessions = state.sessions.filter(s => s.userId === user.id);
        if (userSessions.length > 10) {
            const oldest = userSessions.slice(0, userSessions.length - 10).map(s => s.token);
            state.sessions = state.sessions.filter(s => !oldest.includes(s.token));
        }
        save();
        return token;
    }

    function getUserBySessionToken(token) {
        if (!token || typeof token !== 'string') return null;
        const now = Date.now();
        const session = state.sessions.find(s => s.token === token && s.expiresAt > now);
        if (!session) return null;
        const user = state.users.find(u => u.id === session.userId);
        if (!user) return null;
        // Falls Username in TREFFEN_ADMIN_USERS steht, sicherstellen dass Rolle admin ist
        if (configuredAdmins.has(user.usernameLower) && user.role !== 'admin') {
            user.role = 'admin';
            save();
        }
        return user;
    }

    function getUserFromRequest(req) {
        const cookies = parseCookies(req.headers && req.headers.cookie);
        const token = cookies[SESSION_COOKIE_NAME];
        return getUserBySessionToken(token);
    }

    function register({ username, password, displayName, avatar, color, ip = 'unknown' }) {
        if (broken) return brokenError();
        if (!checkRateLimit(ip)) {
            return { ok: false, status: 429, error: 'Zu viele Versuche – bitte kurz warten.' };
        }
        const rawUser = typeof username === 'string' ? username.trim() : '';
        if (!USERNAME_RE.test(rawUser)) {
            return { ok: false, status: 400, error: 'Benutzername: 2–20 Zeichen (Buchstaben, Zahlen, _ oder -).' };
        }
        if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
            return { ok: false, status: 400, error: 'Passwort muss mindestens 6 Zeichen lang sein.' };
        }
        const usernameLower = rawUser.toLowerCase();
        if (state.users.some(u => u.usernameLower === usernameLower)) {
            return { ok: false, status: 409, error: 'Dieser Benutzername ist bereits vergeben.' };
        }

        const shouldBeAdmin = configuredAdmins.size > 0
            ? configuredAdmins.has(usernameLower)
            : !hasAnyAdmin();

        const now = Date.now();
        const user = {
            id: 'u_' + crypto.randomBytes(8).toString('hex'),
            username: rawUser,
            usernameLower,
            passwordHash: hashPassword(password),
            role: shouldBeAdmin ? 'admin' : 'user',
            displayName: sanitizeDisplayName(displayName, rawUser),
            avatar: sanitizeAvatar(avatar),
            color: sanitizeColor(color),
            createdAt: now,
            lastLoginAt: now,
            resetCodeHash: null,
            resetCodeExpiresAt: null,
            stats: { gamesPlayed: 0, wins: 0, byGame: {} }
        };

        state.users.push(user);
        const token = createSessionForUser(user);
        return { ok: true, status: 201, user: toPublicUser(user), token };
    }

    function login({ username, password, ip = 'unknown' }) {
        if (broken) return brokenError();
        if (!checkRateLimit(ip)) {
            return { ok: false, status: 429, error: 'Zu viele Login-Versuche – bitte 1 Minute warten.' };
        }
        const rawUser = typeof username === 'string' ? username.trim().toLowerCase() : '';
        if (!rawUser || typeof password !== 'string' || !password) {
            return { ok: false, status: 400, error: 'Bitte Benutzername und Passwort eingeben.' };
        }
        const user = state.users.find(u => u.usernameLower === rawUser);
        if (accountLocked(user)) {
            return { ok: false, status: 429, error: 'Zu viele Login-Versuche – bitte 1 Minute warten.' };
        }
        if (!user || !verifyPassword(password, user.passwordHash)) {
            noteFailure(user);
            return { ok: false, status: 401, error: 'Benutzername oder Passwort stimmt nicht.' };
        }
        if (configuredAdmins.has(user.usernameLower) && user.role !== 'admin') {
            user.role = 'admin';
        }
        user.lastLoginAt = Date.now();
        const token = createSessionForUser(user);
        return { ok: true, status: 200, user: toPublicUser(user), token };
    }

    function logout(req) {
        const cookies = parseCookies(req.headers && req.headers.cookie);
        const token = cookies[SESSION_COOKIE_NAME];
        if (token) {
            state.sessions = state.sessions.filter(s => s.token !== token);
            save();
        }
    }

    function updateProfile(user, { displayName, avatar, color }) {
        if (!user) return { ok: false, status: 401, error: 'Nicht angemeldet.' };
        if (displayName !== undefined) {
            user.displayName = sanitizeDisplayName(displayName, user.displayName || user.username);
        }
        if (avatar !== undefined) {
            user.avatar = sanitizeAvatar(avatar);
        }
        if (color !== undefined) {
            user.color = sanitizeColor(color);
        }
        save();
        return { ok: true, status: 200, user: toPublicUser(user) };
    }

    function createPasswordResetCode(targetUserId) {
        const user = state.users.find(u => u.id === targetUserId);
        if (!user) return { ok: false, status: 404, error: 'Nutzer nicht gefunden.' };
        const code = crypto.randomBytes(4).toString('hex').toUpperCase();
        user.resetCodeHash = hashPassword(code);
        user.resetCodeExpiresAt = Date.now() + RESET_CODE_TTL_MS;
        save();
        return { ok: true, status: 200, resetCode: code, expiresAt: user.resetCodeExpiresAt, username: user.username };
    }

    function resetPasswordWithCode({ username, resetCode, newPassword, ip = 'unknown' }) {
        if (broken) return brokenError();
        if (!checkRateLimit(ip)) {
            return { ok: false, status: 429, error: 'Zu viele Versuche – bitte kurz warten.' };
        }
        const rawUser = typeof username === 'string' ? username.trim().toLowerCase() : '';
        const rawCode = typeof resetCode === 'string' ? resetCode.trim().toUpperCase() : '';
        if (!rawUser || !rawCode) {
            return { ok: false, status: 400, error: 'Benutzername und Reset-Code erforderlich.' };
        }
        if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
            return { ok: false, status: 400, error: 'Neues Passwort muss mindestens 6 Zeichen lang sein.' };
        }
        const user = state.users.find(u => u.usernameLower === rawUser);
        if (accountLocked(user)) {
            return { ok: false, status: 429, error: 'Zu viele Versuche – bitte kurz warten.' };
        }
        if (!user || !user.resetCodeHash || !user.resetCodeExpiresAt || user.resetCodeExpiresAt < Date.now()) {
            return { ok: false, status: 400, error: 'Reset-Code ungültig oder abgelaufen.' };
        }
        if (!verifyPassword(rawCode, user.resetCodeHash)) {
            noteFailure(user);
            return { ok: false, status: 400, error: 'Reset-Code ungültig oder abgelaufen.' };
        }
        user.passwordHash = hashPassword(newPassword);
        user.resetCodeHash = null;
        user.resetCodeExpiresAt = null;
        // Alte Sessions nach Passwortwechsel invalidieren
        state.sessions = state.sessions.filter(s => s.userId !== user.id);
        user.lastLoginAt = Date.now();
        const token = createSessionForUser(user);
        return { ok: true, status: 200, user: toPublicUser(user), token };
    }

    function setUserRole(actorUser, targetUserId, newRole) {
        if (!actorUser || actorUser.role !== 'admin') {
            return { ok: false, status: 403, error: 'Nur Admins dürfen Rollen ändern.' };
        }
        if (newRole !== 'admin' && newRole !== 'user') {
            return { ok: false, status: 400, error: 'Ungültige Rolle.' };
        }
        const target = state.users.find(u => u.id === targetUserId);
        if (!target) return { ok: false, status: 404, error: 'Nutzer nicht gefunden.' };
        if (target.role === 'admin' && newRole !== 'admin') {
            const adminCount = state.users.filter(u => u.role === 'admin').length;
            if (adminCount <= 1) {
                return { ok: false, status: 400, error: 'Der letzte Admin kann nicht herabgestuft werden.' };
            }
        }
        target.role = newRole;
        save();
        return { ok: true, status: 200, user: toPublicUser(target) };
    }

    function listUsersForAdmin() {
        const now = Date.now();
        return state.users.map(u => ({
            id: u.id,
            username: u.username,
            displayName: u.displayName || u.username,
            role: u.role === 'admin' ? 'admin' : 'user',
            color: u.color || '#6366f1',
            createdAt: u.createdAt,
            lastLoginAt: u.lastLoginAt || u.createdAt,
            hasResetCode: Boolean(u.resetCodeHash && u.resetCodeExpiresAt && u.resetCodeExpiresAt > now)
        }));
    }

    function getCounts() {
        return {
            users: state.users.length,
            admins: state.users.filter(u => u.role === 'admin').length
        };
    }

    load();

    return {
        dbPath,
        getUserFromRequest,
        toPublicUser,
        hasAnyAdmin,
        register,
        login,
        logout,
        updateProfile,
        createPasswordResetCode,
        resetPasswordWithCode,
        setUserRole,
        listUsersForAdmin,
        getCounts
    };
}
