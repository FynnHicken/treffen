/**
 * Tisch-Geräusche, synthetisch erzeugt (keine fremden Audiodateien): Holz auf Holz, Aufnehmen, Würfel.
 * Browser erlauben Ton erst nach einer Geste – `unlock()` hängt sich an den ersten Tipp/Klick.
 *
 * Würfel (Engine 2.9): Jeder Aufprall wird neu zusammengesetzt aus
 *   Würfel-Material (Klangset: Kunststoff, Holz, Stein, Metall) × Unterlage (Brett, Tisch, Kante, Würfel, Becher)
 *   × Zufall (Tonhöhe, Härte, Abklingen, manchmal ein zweiter Kanten-Tick) – kein Wurf klingt wie der andere.
 * Das Klangset wählt das Spiel (`startTable({ diceSound })`) oder jeder Spieler selbst (🔊-Knopf, wird gemerkt).
 */
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let muted = false;

function audio(): AudioContext | null {
    if (muted) return null;
    if (!ctx) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
}

function noiseBuffer(c: AudioContext): AudioBuffer {
    if (noise) return noise;
    noise = c.createBuffer(1, c.sampleRate * 0.25, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noise;
}

export function setMuted(v: boolean): void {
    muted = v;
}

export function isMuted(): boolean {
    return muted;
}

export function unlockAudioOnGesture(target: EventTarget = window): void {
    const once = () => { audio(); target.removeEventListener('pointerdown', once); };
    target.addEventListener('pointerdown', once);
}

/**
 * Kurzer Holz-„Klack“: gefiltertes Rauschen (Anschlag) + gedämpfter Resonanzton (Holzkörper).
 * volume 0..1, pitch ~1 (Figur auf Brett), höher = kleiner/härter.
 */
export function knock(volume = 0.6, pitch = 1): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    const out = c.createGain();
    out.gain.value = volume * 0.9;
    out.connect(c.destination);

    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900 * pitch * (0.9 + Math.random() * 0.2);
    bp.Q.value = 1.4;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.9, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(bp).connect(ng).connect(out);
    src.start(t);
    src.stop(t + 0.08);

    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420 * pitch * (0.95 + Math.random() * 0.1), t);
    osc.frequency.exponentialRampToValueAtTime(260 * pitch, t + 0.09);
    const og = c.createGain();
    og.gain.setValueAtTime(0.45, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(og).connect(out);
    osc.start(t);
    osc.stop(t + 0.14);
}

/** Leises Aufnehmen (Figur löst sich vom Brett). */
export function lift(volume = 0.35): void {
    knock(volume * 0.5, 1.6);
}

export function vibrate(ms: number | number[]): void {
    try { navigator.vibrate?.(ms); } catch { /* nicht unterstützt */ }
}

// ---------- Würfel ----------

/** Worauf ein Würfel trifft. */
export type DiceSurface = 'board' | 'table' | 'rim' | 'die' | 'cup';

/** Klang eines Würfel-Materials (eigene Sets: `registerDiceSound`). */
export interface DiceSound {
    label: string;
    icon: string;
    /** Anschlag: Mitte des Rausch-Klicks (Hz), Güte, Abklingzeit (s) */
    click: number; q: number; clickDecay: number;
    /** Eigenschwingungen des Würfels (Hz), Lautstärke, Abklingzeit (s) – lang + laut = metallisch */
    ring: number[]; ringGain: number; ringDecay: number;
    /** Gesamtlautstärke (schwere Würfel lauter) */
    gain: number;
}

interface Surface {
    /** Helligkeit des Anschlags, Tiefpass (Hz), Dumpfton der Unterlage (Hz, 0 = keiner), dessen Stärke und Länge */
    bright: number; lp: number; body: number; bodyGain: number; bodyDecay: number;
    /** Dämpfung der Würfel-Eigenschwingung (Pappe schluckt, Tischplatte lässt klingen) */
    damp: number; gain: number;
}

const SURFACES: Record<DiceSurface, Surface> = {
    board: { bright: 0.75, lp: 3800, body: 165, bodyGain: 0.55, bodyDecay: 0.05, damp: 0.55, gain: 0.95 },  // Karton
    table: { bright: 1, lp: 7500, body: 230, bodyGain: 0.5, bodyDecay: 0.09, damp: 1, gain: 1 },          // Holzplatte
    rim: { bright: 0.8, lp: 5200, body: 120, bodyGain: 0.8, bodyDecay: 0.08, damp: 0.8, gain: 1 },         // Tischkante
    die: { bright: 1.35, lp: 10000, body: 0, bodyGain: 0, bodyDecay: 0, damp: 0.7, gain: 0.7 },            // Würfel an Würfel
    cup: { bright: 0.9, lp: 2600, body: 520, bodyGain: 0.18, bodyDecay: 0.04, damp: 0.45, gain: 0.75 },    // im Becher
};

const SOUNDS: Record<string, DiceSound> = {
    kunststoff: { label: 'Kunststoff', icon: '🎲', click: 2700, q: 1.3, clickDecay: 0.022,
        ring: [1750, 4100], ringGain: 0.1, ringDecay: 0.03, gain: 0.85 },
    holz: { label: 'Holz', icon: '🪵', click: 1250, q: 0.9, clickDecay: 0.03,
        ring: [620, 1450], ringGain: 0.22, ringDecay: 0.045, gain: 0.9 },
    stein: { label: 'Stein', icon: '🪨', click: 3300, q: 0.8, clickDecay: 0.018,
        ring: [2300, 5200], ringGain: 0.16, ringDecay: 0.05, gain: 1 },
    metall: { label: 'Metall', icon: '🔩', click: 4600, q: 1.4, clickDecay: 0.04,
        ring: [1020, 2750, 4700], ringGain: 0.32, ringDecay: 0.16, gain: 0.8 },
};

const STORE_KEY = 'tisch.diceSound';
let current = 'kunststoff';
let chosenByPlayer = false;
try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved && SOUNDS[saved]) { current = saved; chosenByPlayer = true; }
} catch { /* kein Speicher (privates Fenster) */ }

/** Eigenes Würfel-Klangset anmelden (z. B. „Glas“ für ein Spiel). */
export function registerDiceSound(id: string, sound: DiceSound): void {
    SOUNDS[id] = sound;
}

/** Alle Klangsets in Wechsel-Reihenfolge. */
export function diceSounds(): { id: string; label: string; icon: string }[] {
    return Object.entries(SOUNDS).map(([id, s]) => ({ id, label: s.label, icon: s.icon }));
}

export function getDiceSound(): string {
    return current;
}

/**
 * Klangset setzen. `byPlayer`: vom Spieler gewählt → wird gemerkt und schlägt die Vorgabe des Spiels.
 * Vorgabe des Spiels (byPlayer = false) gilt nur, solange der Spieler nichts gewählt hat.
 */
export function setDiceSound(id: string, byPlayer = false): void {
    if (!SOUNDS[id]) return;
    if (!byPlayer && chosenByPlayer) return;
    current = id;
    if (byPlayer) {
        chosenByPlayer = true;
        try { localStorage.setItem(STORE_KEY, id); } catch { /* egal */ }
    }
}

const jitter = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;

/**
 * Ein Würfel-Aufprall: volume 0..1 (aus der Aufprallgeschwindigkeit), surface = Unterlage.
 * Jeder Aufruf klingt etwas anders (Tonhöhe, Härte, Abklingen, Stereo-Lage, manchmal ein zweiter Tick).
 */
export function diceHit(volume: number, surface: DiceSurface = 'table', soundId?: string): void {
    const c = audio();
    if (!c) return;
    const m = SOUNDS[soundId ?? current] ?? SOUNDS.kunststoff;
    const s = SURFACES[surface];
    const t = c.currentTime + Math.random() * 0.006;
    const out = c.createGain();
    out.gain.value = Math.min(1, volume) * m.gain * s.gain * jitter(0.15);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = s.lp * jitter(0.15);
    out.connect(lp);
    let dest: AudioNode = c.destination;
    if (c.createStereoPanner) {
        const pan = c.createStereoPanner();
        pan.pan.value = (Math.random() * 2 - 1) * 0.35;
        pan.connect(c.destination);
        dest = pan;
    }
    lp.connect(dest);

    const hard = jitter(0.2);                       // trifft mit Ecke (hell) oder Fläche (dumpf)
    const tick = (at: number, level: number) => {
        // Anschlag
        const src = c.createBufferSource();
        src.buffer = noiseBuffer(c);
        src.playbackRate.value = jitter(0.1);
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = m.click * s.bright * hard * jitter(0.12);
        bp.Q.value = m.q * jitter(0.25);
        const ng = c.createGain();
        const cd = m.clickDecay * jitter(0.3);
        ng.gain.setValueAtTime(level, at);
        ng.gain.exponentialRampToValueAtTime(0.001, at + cd);
        src.connect(bp).connect(ng).connect(out);
        src.start(at, Math.random() * 0.15);
        src.stop(at + cd + 0.02);
        // Eigenschwingungen des Würfels
        const rd = m.ringDecay * s.damp * jitter(0.3);
        const detune = jitter(0.08);
        m.ring.forEach((f, i) => {
            const osc = c.createOscillator();
            osc.type = 'sine';
            osc.frequency.value = f * detune * jitter(0.03);
            const og = c.createGain();
            og.gain.setValueAtTime(level * m.ringGain / (i + 1) * jitter(0.4), at);
            og.gain.exponentialRampToValueAtTime(0.0005, at + rd / (1 + i * 0.3));
            osc.connect(og).connect(out);
            osc.start(at);
            osc.stop(at + rd + 0.02);
        });
    };
    tick(t, 0.9);
    // Manchmal kippt der Würfel nach: kurzer zweiter Tick (Kante, dann Fläche)
    if (surface !== 'cup' && Math.random() < 0.35) tick(t + 0.008 + Math.random() * 0.022, 0.25 + Math.random() * 0.35);

    // Dumpfer Ton der Unterlage (Karton „pock“, Tisch „tock“)
    if (s.body) {
        const osc = c.createOscillator();
        osc.type = 'sine';
        const f = s.body * jitter(0.15);
        osc.frequency.setValueAtTime(f * 1.4, t);
        osc.frequency.exponentialRampToValueAtTime(f, t + 0.02);
        const bg = c.createGain();
        const bd = s.bodyDecay * jitter(0.25);
        bg.gain.setValueAtTime(s.bodyGain * jitter(0.25), t);
        bg.gain.exponentialRampToValueAtTime(0.001, t + bd);
        osc.connect(bg).connect(out);
        osc.start(t);
        osc.stop(t + bd + 0.02);
    }
}

/** Rasseln im Becher: ein bis drei Würfel klackern gegeneinander und an die Wand. */
export function diceRattle(volume: number): void {
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
        const delay = i === 0 ? 0 : 10 + Math.random() * 45;
        const hit = () => diceHit(volume * (0.6 + Math.random() * 0.4), Math.random() < 0.4 ? 'die' : 'cup');
        if (delay) setTimeout(hit, delay); else hit();
    }
}
