/**
 * Würfelgeräusche, synthetisch (keine fremden Audiodateien): massive Plastikwürfel auf einem dicken Hartholztisch.
 *
 * Ein so kleiner, steifer Würfel klingt selbst nicht hörbar nach. Zu hören ist der Stoß (ein Druckpuls von Bruchteilen
 * einer Millisekunde: je härter die Partner, desto kürzer und heller) und wie das Getroffene ihn verschluckt. Eine dicke
 * Platte hat dafür sehr viele, stark gedämpfte Eigentöne dicht an dicht – deshalb hier Dutzende zufällige statt weniger
 * fester: Einzelne herausstechende Töne klingen sofort hohl, nach Bambus oder Blech.
 */
import { audio } from './sfx';

export type DiceSurface = 'table' | 'board' | 'die' | 'cup';

interface Material {
    /** Dauer des Stoßes in ms und wie laut er selbst zu hören ist */
    contact: number; click: number;
    /** Nachgeben des Materials: Lautstärke, Tonbereich (Hz), Abfall zu den Höhen (Exponent), Abklingzeit bei 200 Hz (s) */
    body: number; from: number; to: number; tilt: number; decay: number;
    seconds: number;
}

/** Klangwerte an einer Stelle, zum Abstimmen */
export const DICE_SOUND: { surfaces: Record<DiceSurface, Material>; room: number; level: number } = {
    surfaces: {
        table: { contact: 0.3, click: 0.9, body: 1, from: 170, to: 5000, tilt: 0.05, decay: 0.012, seconds: 0.09 },
        board: { contact: 0.36, click: 0.9, body: 0.9, from: 260, to: 4500, tilt: 0.05, decay: 0.008, seconds: 0.06 },
        die: { contact: 0.17, click: 1, body: 0.25, from: 900, to: 7000, tilt: 0.1, decay: 0.004, seconds: 0.03 },
        cup: { contact: 0.55, click: 0.8, body: 1, from: 220, to: 2600, tilt: 0.1, decay: 0.008, seconds: 0.06 }
    },
    room: 0.08,
    level: 1.4
};
const MODES = 90;
const VARIANTS = 10;
const RATE = 44100;

/** Ein Aufschlag als Kurve (−1…1). Reine Rechnung, damit sie sich ohne Lautsprecher prüfen lässt. */
export function renderHit(surface: DiceSurface, rnd: () => number = Math.random): Float32Array {
    const m = DICE_SOUND.surfaces[surface];
    const one = new Float32Array(Math.round(m.seconds * RATE));
    // Druckpuls: Der Würfel wird schlagartig gebremst – eine einzelne Auf-ab-Schwingung
    const n = Math.max(4, m.contact / 1000 * RATE * (0.85 + rnd() * 0.3));
    for (let i = 0; i < n; i++) one[i] += m.click * Math.sin(2 * Math.PI * i / n) * Math.sin(Math.PI * i / n);
    // Material: viele dicht liegende, sofort gedämpfte Töne (gleichmäßig über den Bereich verteilt, zufällig verstimmt)
    const scale = m.body * 1.6 / Math.sqrt(MODES);
    for (let k = 0; k < MODES; k++) {
        const hz = m.from * Math.pow(m.to / m.from, (k + rnd()) / MODES);
        const amp = scale * (rnd() * 2 - 1) * Math.pow(hz / m.from, -m.tilt);
        const tau = m.decay * Math.sqrt(200 / hz);
        const w = 2 * Math.PI * hz / RATE, r = Math.exp(-1 / (tau * RATE));
        const c = 2 * r * Math.cos(w), rr = r * r;
        let y1 = 0, y2 = -amp * Math.sin(w) / r;       // Schwingung per Rekursion statt Math.sin je Abtastwert
        for (let i = 0; i < one.length; i++) {
            const y = c * y1 - rr * y2;
            one[i] += y * Math.min(1, i / (n / 2));
            y2 = y1; y1 = y;
        }
    }
    // Ein Würfel trifft fast nie ganz flach: Ecke, dann Kante oder Fläche ein paar Millisekunden später
    const out = one.slice();
    for (let j = 0, at = 0, amp = 1; j < 2; j++) {
        at += Math.round((0.0015 + rnd() * 0.006) * RATE);
        amp *= 0.25 + rnd() * 0.4;
        for (let i = at; i < out.length; i++) out[i] += one[i - at] * amp;
    }
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    const fade = Math.round(0.008 * RATE);
    for (let i = 0; i < out.length; i++) out[i] *= Math.min(1, (out.length - i) / fade) / peak;
    return out;
}

const buffers = new Map<DiceSurface, AudioBuffer[]>();

function variants(surface: DiceSurface): AudioBuffer[] {
    let list = buffers.get(surface);
    if (!list) {
        list = Array.from({ length: VARIANTS }, () => {
            const data = renderHit(surface);
            const b = new AudioBuffer({ length: data.length, sampleRate: RATE });
            b.getChannelData(0).set(data);
            return b;
        });
        buffers.set(surface, list);
    }
    return list;
}

/** Klänge vorab berechnen, damit der erste Wurf nicht ruckelt */
export function prepareDiceSounds(): void {
    if (typeof AudioBuffer === 'undefined') return;
    (Object.keys(DICE_SOUND.surfaces) as DiceSurface[]).forEach(variants);
}

let bus: { ctx: AudioContext; input: GainNode } | null = null;

/** Gemeinsamer Ausgang: etwas Raumhall (Wohnzimmer) und eine Bremse, wenn viele Aufschläge zusammenfallen */
function output(c: AudioContext): GainNode {
    if (bus?.ctx === c) return bus.input;
    const input = c.createGain();
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -10;
    limit.ratio.value = 6;
    limit.attack.value = 0.002;
    limit.release.value = 0.08;
    const room = c.createConvolver();
    const len = Math.round(c.sampleRate * 0.32);
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
            lp += (Math.random() * 2 - 1 - lp) * 0.35;                  // Möbel und Teppich schlucken Höhen
            d[i] = i < c.sampleRate * 0.006 ? 0 : lp * Math.exp(-i / (c.sampleRate * 0.06));
        }
    }
    room.buffer = ir;
    const wet = c.createGain();
    wet.gain.value = DICE_SOUND.room;
    input.connect(limit);
    input.connect(room).connect(wet).connect(limit);
    const level = c.createGain();
    level.gain.value = DICE_SOUND.level;               // die Bremse hebt den Pegel selbst an
    limit.connect(level).connect(c.destination);
    bus = { ctx: c, input };
    return input;
}

/**
 * Ein Würfel trifft auf etwas.
 * strength 0..1 (leise = auch dumpfer) · pan −1 (links) … 1 (rechts) · delay: Sekunden bis zum Aufschlag
 */
export function diceHit(surface: DiceSurface, strength: number, pan = 0, delay = 0): void {
    const c = audio();
    if (!c || strength <= 0) return;
    const s = Math.min(1, strength);
    const list = variants(surface);
    const src = c.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    const soft = c.createBiquadFilter();
    soft.type = 'lowpass';
    soft.frequency.value = 1800 + 12000 * Math.pow(s, 0.7);
    const gain = c.createGain();
    gain.gain.value = s * 0.8;
    src.connect(soft).connect(gain);
    if (c.createStereoPanner) {
        const p = c.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, pan));
        gain.connect(p).connect(output(c));
    } else gain.connect(output(c));
    src.start(c.currentTime + Math.max(0, delay));
}

/** Ein Schwung im Becher: Die Würfel schlagen kurz nacheinander an Leder und aneinander. */
export function diceRattle(count: number, strength: number, pan = 0): void {
    const hits = count + (Math.random() < 0.6 ? 1 : 0);
    let t = 0;
    for (let i = 0; i < hits; i++) {
        const s = strength * (0.6 + Math.random() * 0.4);
        diceHit('cup', s, pan, t);
        if (count > 1 && Math.random() < 0.6) diceHit('die', s * 0.55, pan, t + 0.004 + Math.random() * 0.012);
        t += 0.014 + Math.random() * 0.03;
    }
}
