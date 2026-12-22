/**
 * Tisch-Geräusche, synthetisch erzeugt (keine fremden Audiodateien):
 * Holz auf Holz, Papier, Würfelbecher, Schritte, Rauswurf, Zielhaus, Zugwechsel & Fanfare.
 * Browser erlauben Ton erst nach einer Geste – `unlockAudioOnGesture()` hängt sich an jeden Tipp/Klick.
 *
 * Würfel (Engine 2.13): Jeder Aufprall wird neu zusammengesetzt aus
 *   Würfel-Material (Klangset: Kunststoff, Holz, Stein, Metall) × Unterlage (Brett, Tisch, Kante, Würfel, Becher)
 *   × Zufall (Tonhöhe, Härte, Abklingen, manchmal ein zweiter Kanten-Tick) – kein Wurf klingt wie der andere.
 * Das Klangset wählt das Spiel (`startTable({ diceSound })`) oder jeder Spieler selbst (🎲-Knopf, wird gemerkt).
 */
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let muted = false;
/** Letzte Berührung (Browser geben Ton nur kurz danach frei) */
let lastGesture = -Infinity;

function audio(): AudioContext | null {
    if (muted) return null;
    if (!ctx) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
    }
    if (ctx.state !== 'running') {              // 'suspended' oder am iPhone 'interrupted' (Anruf, Sperrbildschirm)
        void ctx.resume().catch(() => undefined);
        // Noch gesperrt: Töne auslassen – sonst stauen sie sich und kommen beim Freischalten alle auf einmal
        if (performance.now() - lastGesture > 1000) return null;
    }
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
    // Capture: Becher und Figuren halten pointerdown an, bevor es beim Fenster ankommt. Am Handy zählt erst das
    // Loslassen als Geste. Bleibt angemeldet, weil das Handy den Ton nach einer Pause wieder sperren kann.
    const unlock = () => { lastGesture = performance.now(); audio(); };
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) {
        target.addEventListener(type, unlock, { capture: true, passive: true });
    }
}

/** Hilfsfunktion: weicher Marimba-/Holzklang-Ton zu Zeitpunkt `at`. */
function tone(
    c: AudioContext,
    freq: number,
    at: number,
    dur: number,
    vol: number,
    type: OscillatorType = 'triangle',
    endFreq?: number
): void {
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), at + dur);
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(c.destination);
    osc.start(at);
    osc.stop(at + dur + 0.02);
}

/**
 * Kurzer Holz-„Klack“: gefiltertes Rauschen (Anschlag) + gedämpfter Resonanzton (Holzkörper).
 * volume 0..1, höher = kleiner/härter. Für Figuren auf dem Brett: `place`.
 */
export function knock(volume = 0.6, pitch = 1): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    const out = c.createGain();
    out.gain.value = volume * 0.85;
    out.connect(c.destination);

    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850 * pitch * (0.9 + Math.random() * 0.2);
    bp.Q.value = 1.5;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.85, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(bp).connect(ng).connect(out);
    src.start(t);
    src.stop(t + 0.08);

    const osc = c.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(410 * pitch * (0.94 + Math.random() * 0.12), t);
    osc.frequency.exponentialRampToValueAtTime(250 * pitch, t + 0.09);
    const og = c.createGain();
    og.gain.setValueAtTime(0.45, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(og).connect(out);
    osc.start(t);
    osc.stop(t + 0.14);
}

/**
 * Figur setzt auf dem Brett auf: dumpfes, weiches „Tock“ aus Karton und Holz (Engine 2.15).
 * Bewusst tief und ohne hellen Anschlag – der helle Klack gehört den Würfeln (`diceHit`, früher `knock`).
 */
export function place(volume = 0.6, pitch = 1): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime, v = 0.96 + Math.random() * 0.08;
    const out = c.createGain();
    out.gain.value = volume;
    out.connect(c.destination);
    // Karton gibt nach: sehr kurzes, gedämpftes Rauschen
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 850 * pitch * v;
    lp.Q.value = 0.4;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(0.75, t + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    src.connect(lp).connect(ng).connect(out);
    src.start(t, Math.random() * 0.1);
    src.stop(t + 0.06);
    // Körper: Brett schwingt kurz mit, darüber leise der Holzfuß der Figur
    const body = (freq: number, end: number, gain: number, dur: number) => {
        const osc = c.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * pitch * v, t);
        osc.frequency.exponentialRampToValueAtTime(end * pitch * v, t + dur * 0.6);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(gain, t + 0.003);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(g).connect(out);
        osc.start(t);
        osc.stop(t + dur + 0.02);
    };
    body(235, 155, 0.7, 0.1);
    body(470, 380, 0.4, 0.06);          // hörbar auch auf Handy-Lautsprechern
}

/** Leises Aufnehmen (Figur löst sich vom Brett). */
export function lift(volume = 0.35): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    tone(c, 520, t, 0.06, volume * 0.25, 'sine', 760);
    place(volume * 0.35, 1.5);
}

/** Papier: kurzes, weiches Rauschen ohne Holzton. `freq` Mitte des Rauschens, `dur` Länge in Sekunden. */
function paper(volume: number, freq: number, endFreq: number, dur: number): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    const v = 0.88 + Math.random() * 0.24;                // jede Karte etwas anders
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq * v, t);
    bp.frequency.exponentialRampToValueAtTime(endFreq * v, t + dur);
    bp.Q.value = 0.7;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(volume, t + dur * 0.2);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp).connect(g).connect(c.destination);
    src.start(t, Math.random() * 0.1);
    src.stop(t + dur + 0.02);
}

/** Karte oder Geldschein aufnehmen: leises Wischen nach oben. */
export function cardLift(volume = 0.22): void {
    paper(volume, 2200, 4200, 0.09);
}

/** Karte oder Geldschein ablegen: kurzer, weicher Papier-Klaps. */
export function cardPlace(volume = 0.4): void {
    paper(volume, 3000, 1100, 0.08);
}

/** Schritt-für-Schritt-Hüpfen mit leicht ansteigender Tonhöhe. */
export function step(stepIndex = 0, isFinal = false): void {
    const pitch = isFinal ? 0.96 : (0.98 + (stepIndex % 6) * 0.065);
    place(isFinal ? 0.68 : 0.42, pitch);
}

/** Klappern im Lederbecher (deutlich anders als Holzfigur). */
export function rattle(volume = 0.3): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200 * (0.85 + Math.random() * 0.35);
    bp.Q.value = 3.2;
    const ng = c.createGain();
    ng.gain.setValueAtTime(volume * 0.65, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.032);
    src.connect(bp).connect(ng).connect(c.destination);
    src.start(t);
    src.stop(t + 0.05);
    tone(c, 1150 * (0.9 + Math.random() * 0.25), t, 0.028, volume * 0.14, 'triangle', 750);
}

/** Würfel rutschen aus dem gekippten Becher: kurzes Rauschen, das heller wird. */
export function pour(): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(700, t);
    bp.frequency.exponentialRampToValueAtTime(2200, t + 0.14);
    bp.Q.value = 0.9;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
    src.connect(bp).connect(g).connect(c.destination);
    src.start(t);
    src.stop(t + 0.2);
}

/** Fahrt nach oben (Rolltreppe, Leiter): Stufen klacken, der Ton steigt. `dur` = Dauer der Fahrt in Sekunden. */
export function rideUp(dur = 0.8): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    tone(c, 95, t, dur, 0.14, 'triangle', 150);                 // Motor
    const n = Math.max(4, Math.round(dur / 0.11));
    for (let i = 0; i < n; i++) {
        tone(c, 330 * Math.pow(2, i / n), t + i * dur / n, 0.09, 0.13, 'triangle');
    }
}

/** Rutsch nach unten (Aal, Schlange): schlängelnder Ton fällt ab. `dur` = Dauer in Sekunden. */
export function rideDown(dur = 0.8): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    const osc = c.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, t);
    osc.frequency.exponentialRampToValueAtTime(150, t + dur);
    const wobble = c.createOscillator();
    wobble.frequency.value = 9;
    const depth = c.createGain();
    depth.gain.setValueAtTime(45, t);
    depth.gain.linearRampToValueAtTime(12, t + dur);
    wobble.connect(depth).connect(osc.frequency);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.03);
    g.gain.setValueAtTime(0.2, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(c.destination);
    osc.start(t);
    wobble.start(t);
    osc.stop(t + dur + 0.02);
    wobble.stop(t + dur + 0.02);
}

/** Elfenbein-Würfel prallt auf das Holzbrett. */
export function dieBounce(volume = 0.45): void {
    const c = audio();
    if (!c) return;
    knock(volume, 2.25 + Math.random() * 0.35);
}

/** Hoher Wurf (z. B. 6 gewürfelt): heller Zweiklang. */
export function rolledHigh(): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    tone(c, 784, t, 0.11, 0.16, 'triangle');       // G5
    tone(c, 1046.5, t + 0.075, 0.22, 0.18, 'triangle'); // C6
}

/** Figur geschlagen / rausgeworfen: knackiger Schlag + abfallender Rutschton. */
export function capture(): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    knock(0.75, 0.78);
    tone(c, 540, t + 0.02, 0.22, 0.22, 'triangle', 145);
    tone(c, 220, t + 0.04, 0.18, 0.15, 'sine', 95);
}

/** Figur erreicht das Zielhaus: warmer Dreiklang. */
export function goal(): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    tone(c, 523.25, t, 0.16, 0.16, 'triangle');       // C5
    tone(c, 659.25, t + 0.07, 0.18, 0.16, 'triangle'); // E5
    tone(c, 783.99, t + 0.14, 0.28, 0.18, 'triangle'); // G5
}

/** Sanftes Signal, wenn du am Zug bist. */
export function turnChime(): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    tone(c, 440, t, 0.12, 0.11, 'sine');       // A4
    tone(c, 587.33, t + 0.08, 0.18, 0.12, 'sine'); // D5
}

/** Unerlaubter Zug: gedämpftes tiefes „Mööp“/Klopfen. */
export function reject(): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    tone(c, 185, t, 0.09, 0.18, 'triangle', 140);
    tone(c, 145, t + 0.08, 0.13, 0.18, 'triangle', 105);
}

/** Spielende / Siegerehrung. */
export function win(): void {
    const c = audio();
    if (!c) return;
    const t = c.currentTime;
    tone(c, 523.25, t, 0.14, 0.16, 'triangle');        // C5
    tone(c, 659.25, t + 0.09, 0.14, 0.16, 'triangle'); // E5
    tone(c, 783.99, t + 0.18, 0.14, 0.17, 'triangle'); // G5
    tone(c, 1046.5, t + 0.28, 0.42, 0.2, 'triangle');  // C6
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
