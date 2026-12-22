/**
 * Würfelgeräusche, synthetisch (keine fremden Audiodateien).
 *
 * Jeder Aufschlag ist eine Summe schnell ausklingender Eigentöne: der kleine, harte Würfel klickt hell (3–8 kHz, wenige
 * Millisekunden), das getroffene Material antwortet tiefer – Tischplatte satt, Brett trockener, Lederbecher dumpf.
 * Je Material gibt es mehrere Varianten; Stärke, Helligkeit, Tonhöhe und Richtung kommen beim Abspielen dazu.
 */
import { audio } from './sfx';

export type DiceSurface = 'table' | 'board' | 'die' | 'cup';

/** Eigenton: Frequenz (Hz), Lautstärke, Abklingzeit (s, auf 1/e) */
type Mode = [number, number, number];

const DIE: Mode[] = [[2950, 0.5, 0.0045], [3620, 0.7, 0.004], [4870, 0.8, 0.0034], [5860, 0.9, 0.003], [7450, 0.5, 0.002]];
// thud: Geräuschanteil des Materials [Lautstärke, Abklingzeit s, Dämpfung 0..1] – ohne ihn klänge es nach Xylophon
const SURFACES: Record<DiceSurface, { die: number; click: number; thud: [number, number, number]; seconds: number; body: Mode[] }> = {
    table: { die: 0.5, click: 0.7, thud: [2.6, 0.013, 0.12], seconds: 0.2, body: [
        [128, 0.55, 0.034], [214, 0.75, 0.028], [352, 0.7, 0.021], [597, 0.6, 0.015], [905, 0.45, 0.011], [1420, 0.35, 0.007]] },
    board: { die: 0.55, click: 0.8, thud: [2.2, 0.007, 0.2], seconds: 0.12, body: [
        [245, 0.5, 0.014], [430, 0.65, 0.012], [760, 0.6, 0.009], [1260, 0.5, 0.006], [1980, 0.35, 0.004]] },
    die: { die: 1, click: 0.8, thud: [0.6, 0.002, 0.5], seconds: 0.06, body: [[2150, 0.3, 0.004]] },
    cup: { die: 0.55, click: 0.5, thud: [2.2, 0.008, 0.14], seconds: 0.12, body: [
        [310, 0.5, 0.013], [540, 0.7, 0.012], [870, 0.55, 0.009], [1390, 0.4, 0.006]] }
};
const VARIANTS = 6;
const RATE = 44100;

/** Ein Aufschlag als Kurve (−1…1). Reine Rechnung, damit sie sich ohne Lautsprecher prüfen lässt. */
export function renderHit(surface: DiceSurface, rnd: () => number = Math.random): Float32Array {
    const s = SURFACES[surface];
    const out = new Float32Array(Math.round(s.seconds * RATE));
    const add = ([hz, amp, tau]: Mode, level: number, detune: number) => {
        // Schwingung per Rekursion statt Math.sin je Abtastwert
        const w = 2 * Math.PI * hz * (1 + (rnd() - 0.5) * detune) / RATE;
        const r = Math.exp(-1 / (tau * (0.8 + rnd() * 0.4) * RATE));
        const a = amp * level * (0.5 + rnd());          // jede Stelle/Ecke regt andere Töne an
        const k = 2 * r * Math.cos(w), rr = r * r;
        let y1 = 0, y2 = -a * Math.sin(w) / r;
        for (let i = 0; i < out.length; i++) {
            const y = k * y1 - rr * y2;
            out[i] += y;
            y2 = y1; y1 = y;
        }
    };
    for (const m of DIE) add(m, s.die, 0.1);
    for (const m of s.body) add(m, 0.55, 0.12);
    const [level, tau, damp] = s.thud;
    for (let i = 0, lp = 0; i < out.length; i++) {
        lp += (rnd() * 2 - 1 - lp) * damp;
        out[i] += lp * level * Math.exp(-i / (tau * RATE));
    }
    // Anschlag: 2 ms Rauschen
    const n = Math.round(0.002 * RATE);
    let last = 0;
    for (let i = 0; i < n * 3; i++) {
        const v = rnd() * 2 - 1;
        out[i] += (v - last) * 0.5 * s.click * Math.exp(-i / n * 2.2);
        last = v;
    }
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    const fade = Math.round(0.01 * RATE);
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
    (Object.keys(SURFACES) as DiceSurface[]).forEach(variants);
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
    wet.gain.value = 0.22;
    input.connect(limit);
    input.connect(room).connect(wet).connect(limit);
    const level = c.createGain();
    level.gain.value = 0.9;               // die Bremse hebt den Pegel selbst an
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
    soft.frequency.value = 3000 + 13000 * Math.pow(s, 0.6);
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
