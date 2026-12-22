/**
 * Geldscheine zum Anfassen (Engine 2.8, Server: tabletop_server/money.py).
 *
 *  - Was wo liegt, steht im Spielstand (`play.money`: Feld → {Wert: Anzahl}), die Plätze sind Felder mit `zone: "money"`.
 *  - Schein ziehen → genau diesen Schein auf ein erlaubtes Ziel legen (`play.pays`). Antippen → erstes Ziel:
 *    steht dort ein fester Betrag (`exact`), geht der ganze Betrag hin, sonst dieser eine Schein.
 *  - Wird Geld bewegt (MONEY_MOVED), fliegen die Scheine bei allen sichtbar hinüber.
 *  - Die eigene Summe steht klein neben dem eigenen Geld – die der anderen muss man schätzen wie am echten Tisch.
 */
import * as THREE from 'three';
import type { TableScene } from '../engine/TableScene';
import type { TableClient } from '../net/TableClient';
import type { FieldSpec, Pay, TableState } from '../net/state';
import { cardLift, cardPlace, vibrate } from '../audio/sfx';

export const NOTE_W = 0.92;
export const NOTE_D = 0.46;
const THICK = 0.012;
const MAX_SHOWN = 12;                 // mehr Scheine sieht man im Stapel ohnehin nicht
const VALUES = [500, 100, 50, 20, 10, 5, 1];
/** Feste Plätze beim eigenen Geld: hinten (innen) die großen, vorn die kleinen Scheine */
const SLOTS: Record<number, [number, number]> = {
    500: [-1.0, -0.29], 100: [0, -0.29], 50: [1.0, -0.29], 20: [-1.5, 0.25], 10: [-0.5, 0.25], 5: [0.5, 0.25], 1: [1.5, 0.25]
};
const PLAIN: Record<number, string> = { 500: '#e2a13c', 100: '#e9d9a6', 50: '#8fb7dd', 20: '#9ccc9c', 10: '#f0d75a', 5: '#e9a0b4', 1: '#f2f0e6' };

export interface MoneyLayerOptions {
    surfaceY: () => number;
    /** Bild eines Scheins (Standard: schlicht gezeichnet) */
    noteUrl?: (value: number) => string;
}

interface Flight { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; yaw0: number; yaw1: number; t: number; delay: number }

export class MoneyLayer {
    private group = new THREE.Group();
    private air = new THREE.Group();
    private geo = new THREE.BoxGeometry(NOTE_W, THICK, NOTE_D);
    private mats = new Map<number, THREE.Material[]>();
    private keys = new Map<string, string>();
    private stacks = new Map<string, THREE.Group>();
    private flights: Flight[] = [];
    /** Felder, bei denen gerade Scheine landen: erst danach den neuen Stand zeigen */
    private landing = new Map<string, number>();
    private held: { mesh: THREE.Mesh; from: string; note: number; goal: THREE.Vector3; target: Pay | null } | null = null;
    private rings: THREE.Mesh[] = [];
    private glow: THREE.Mesh;
    private sum: THREE.Mesh;
    private sumText = '';
    private running = false;
    private state: TableState | null = null;

    constructor(private table: TableScene, private client: TableClient, private opts: MoneyLayerOptions) {
        table.scene.add(this.group, this.air);
        this.glow = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 1.35),
            new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.32, depthWrite: false }));
        this.glow.rotation.order = 'YXZ';
        this.glow.visible = false;
        this.sum = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.325), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
        this.sum.rotation.order = 'YXZ';
        this.sum.visible = false;
        this.sum.renderOrder = 4;
        table.scene.add(this.glow, this.sum);
        client.onEvent(ev => { if (ev.type === 'MONEY_MOVED') this.fly(ev.from, ev.to, ev.notes); });
        client.onState(s => { this.state = s; this.sync(); });
        const container = table.renderer.domElement.parentElement!;
        container.addEventListener('pointerdown', ev => this.onDown(ev), { capture: true });
    }

    // ---------- Darstellung ----------
    private material(value: number): THREE.Material[] {
        let m = this.mats.get(value);
        if (m) return m;
        const top = new THREE.MeshStandardMaterial({ color: this.opts.noteUrl ? 0xffffff : PLAIN[value], roughness: 0.85 });
        const side = new THREE.MeshStandardMaterial({ color: PLAIN[value], roughness: 0.9 });
        const use = (t: THREE.Texture) => {
            t.colorSpace = THREE.SRGBColorSpace;
            t.anisotropy = this.table.renderer.capabilities.getMaxAnisotropy();
            top.map = t;
            top.needsUpdate = true;
            this.table.invalidate();
        };
        if (this.opts.noteUrl) new THREE.TextureLoader().load(this.opts.noteUrl(value), use);
        else {
            const c = document.createElement('canvas');
            c.width = 256; c.height = 128;
            const g = c.getContext('2d')!;
            g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 128);
            g.strokeStyle = g.fillStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 5; g.strokeRect(12, 12, 232, 104);
            g.font = '800 62px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(value), 128, 66);
            use(new THREE.CanvasTexture(c));
        }
        m = [side, side, top, top, side, side];
        this.mats.set(value, m);
        return m;
    }

    private note(value: number): THREE.Mesh {
        const n = new THREE.Mesh(this.geo, this.material(value));
        n.castShadow = n.receiveShadow = true;
        return n;
    }

    private field(id: string): FieldSpec | undefined {
        return this.state?.layout.fields[id];
    }

    private yaw(f: FieldSpec): number {
        return -THREE.MathUtils.degToRad(f.angle ?? 0);
    }

    /** Liegt das Feld auf dem Brett oder auf dem Tisch daneben? */
    private floor(f: FieldSpec): number {
        const half = (this.state?.layout.board?.size ?? 0) / 2;
        return Math.max(Math.abs(f.x), Math.abs(f.z)) < half ? this.opts.surfaceY() + (f.y ?? 0) : 0.012;
    }

    private point(id: string, dx = 0, dz = 0): THREE.Vector3 {
        const f = this.field(id);
        if (!f) return new THREE.Vector3();
        const a = this.yaw(f);
        return new THREE.Vector3(f.x + Math.cos(a) * dx + Math.sin(a) * dz, this.floor(f), f.z - Math.sin(a) * dx + Math.cos(a) * dz);
    }

    private sync(): void {
        const s = this.state;
        if (!s) return;
        const money = (s.status === 'playing' || s.status === 'finished') ? s.play?.money ?? {} : {};
        for (const id of new Set([...Object.keys(money), ...this.keys.keys()])) {
            if (this.landing.has(id)) continue;
            const notes = money[id] ?? {};
            const key = JSON.stringify(notes);
            if (key !== this.keys.get(id)) this.draw(id, notes, key);
        }
        const seat = this.client.me?.seat;
        const own = seat == null ? undefined : Object.keys(money).find(id => this.field(id)?.owner === seat);
        const of = own ? this.field(own) : undefined;
        this.sum.visible = !!of;
        this.glow.visible = !!of && this.pays().some(p => p.from === own && (p.exact !== undefined || p.glow));
        if (own && of) {
            this.glow.position.copy(this.point(own)).setY(this.floor(of) + 0.004);
            this.glow.rotation.set(-Math.PI / 2, this.yaw(of), 0);
            this.sum.position.copy(this.point(own, 0, 0.72)).setY(this.floor(of) + 0.01);
            this.sum.rotation.set(-Math.PI / 2, this.yaw(of), 0);
            const total = Object.entries(money[own]).reduce((a, [v, n]) => a + Number(v) * n, 0);
            this.writeSum(total.toLocaleString('de-DE'));
        }
        this.table.invalidate();
    }

    private writeSum(text: string): void {
        if (text === this.sumText) return;
        this.sumText = text;
        const c = document.createElement('canvas');
        c.width = 256; c.height = 64;
        const g = c.getContext('2d')!;
        g.font = '800 50px system-ui, sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = 'rgba(20,10,4,0.8)'; g.fillText(text, 128, 36);
        g.fillStyle = '#ffe9c4'; g.fillText(text, 128, 33);
        const m = this.sum.material as THREE.MeshBasicMaterial;
        m.map?.dispose();
        m.map = new THREE.CanvasTexture(c);
        m.map.colorSpace = THREE.SRGBColorSpace;
        m.needsUpdate = true;
    }

    private draw(id: string, notes: Record<string, number>, key: string): void {
        const f = this.field(id);
        const old = this.stacks.get(id);
        if (old) this.group.remove(old);
        this.stacks.delete(id);
        this.keys.set(id, key);
        if (!f || key === '{}') { this.keys.delete(id); return; }
        const g = new THREE.Group();
        g.position.set(f.x, this.floor(f), f.z);
        g.rotation.y = this.yaw(f);
        const values = VALUES.filter(v => notes[v]);
        values.forEach((v, i) => {
            const n = Math.min(MAX_SHOWN, notes[v]);
            const [dx, dz] = f.fan ? [(i - (values.length - 1) / 2) * 0.24, (i % 2) * 0.16 - 0.08] : SLOTS[v];
            for (let k = 0; k < n; k++) {
                const m = this.note(v);
                const wob = Math.sin((k + 1) * 12.9898 + v) * 0.5;           // feste kleine Unordnung
                m.position.set(dx + wob * 0.05, THICK * (k + 0.5) + (f.fan ? i * THICK * 2 : 0), dz - wob * 0.03);
                m.rotation.y = wob * 0.09;
                m.userData.note = v;
                m.userData.from = id;
                g.add(m);
            }
        });
        this.group.add(g);
        this.stacks.set(id, g);
    }

    private noteSpot(id: string, value: number): THREE.Vector3 {
        const f = this.field(id);
        return f && !f.fan ? this.point(id, ...SLOTS[value]) : this.point(id);
    }

    private fly(from: string, to: string, notes: Record<string, number>): void {
        const a = this.field(from), b = this.field(to);
        if (!a || !b) return;
        let i = 0;
        for (const v of VALUES) for (let k = 0; k < Math.min(4, notes[v] ?? 0); k++) {
            const mesh = this.note(v);
            const p = this.noteSpot(from, v);
            mesh.position.copy(p);
            this.air.add(mesh);
            this.flights.push({ mesh, from: p, to: this.noteSpot(to, v), yaw0: this.yaw(a), yaw1: this.yaw(b), t: 0, delay: i++ * 0.07 });
        }
        const until = performance.now() + 420 + i * 70;
        this.landing.set(to, Math.max(this.landing.get(to) ?? 0, until));
        this.run();
    }

    // ---------- Anfassen ----------
    private pays(): Pay[] {
        const s = this.state;
        return s?.status === 'playing' && this.client.me?.seat != null ? s.play?.pays ?? [] : [];
    }

    private onDown(ev: PointerEvent): void {
        if (this.held || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
        const hit = this.table.pickObjects(ev.clientX, ev.clientY, [this.group])[0];
        const from = hit?.object.userData.from as string | undefined, note = hit?.object.userData.note as number;
        const pays = this.pays().filter(p => p.from === from);
        if (!from || !pays.length) return;
        ev.stopImmediatePropagation();
        ev.preventDefault();
        const mesh = this.note(note);
        const start = this.noteSpot(from, note);
        mesh.position.copy(start);
        mesh.rotation.y = this.yaw(this.field(from)!);
        this.air.add(mesh);
        this.held = { mesh, from, note, goal: start.clone().setY(start.y + 0.45), target: null };
        cardLift();
        vibrate(8);
        this.showTargets(pays);
        const x0 = ev.clientX, y0 = ev.clientY;
        let moved = 0;
        const move = (e: PointerEvent) => {
            const h = this.held;
            if (!h) return;
            moved = Math.max(moved, Math.hypot(e.clientX - x0, e.clientY - y0));
            const p = this.table.pickPlane(e.clientX, e.clientY, this.opts.surfaceY());
            if (!p) return;
            h.goal.set(p.x, this.opts.surfaceY() + 0.45, p.z);
            h.target = this.nearest(pays, p);
            this.client.sendPresence({ x: p.x, z: p.z, down: true });
            this.run();
        };
        const up = (e: PointerEvent) => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            const h = this.held;
            this.held = null;
            this.showTargets([]);
            if (!h) return;
            this.air.remove(h.mesh);
            this.table.invalidate();
            if (e.type === 'pointercancel') return;
            const tapped = moved < 8;
            const p = tapped ? pays.find(q => q.tap !== false) : h.target;
            if (!p) return;
            if (tapped && p.exact !== undefined) this.client.act({ type: 'pay', from: p.from, to: p.to, exact: p.exact });
            else this.client.act({ type: 'pay', from: p.from, to: p.to, note: h.note });
            vibrate(12);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        this.run();
    }

    private nearest(pays: Pay[], p: THREE.Vector3): Pay | null {
        let best: Pay | null = null, bestD = Infinity;
        for (const q of pays) {
            const f = this.field(q.to);
            const d = f ? Math.hypot(f.x - p.x, f.z - p.z) : Infinity;
            if (d < (f?.r ?? 1) && d < bestD) { best = q; bestD = d; }
        }
        return best;
    }

    private showTargets(pays: Pay[]): void {
        for (const r of this.rings) { this.table.scene.remove(r); r.geometry.dispose(); }
        this.rings = pays.map(p => {
            const f = this.field(p.to)!, r = Math.min(0.75, f.r ?? 0.6);
            const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.9, r, 48),
                new THREE.MeshBasicMaterial({ color: 0xffe6a8, transparent: true, opacity: 0.7, depthWrite: false }));
            m.rotation.x = -Math.PI / 2;
            m.position.set(f.x, this.floor(f) + 0.006, f.z);
            this.table.scene.add(m);
            return m;
        });
        this.table.invalidate();
    }

    // ---------- Bewegung ----------
    private run(): void {
        if (this.running) return;
        this.running = true;
        this.table.addAnimator(dt => {
            let busy = false;
            for (const f of [...this.flights]) {
                busy = true;
                if (f.delay > 0) { f.delay -= dt; continue; }
                f.t = Math.min(1, f.t + dt / 0.42);
                const k = 1 - Math.pow(1 - f.t, 2.2);
                f.mesh.position.lerpVectors(f.from, f.to, k);
                f.mesh.position.y += Math.sin(Math.PI * f.t) * 0.7;
                f.mesh.rotation.y = THREE.MathUtils.lerp(f.yaw0, f.yaw1, k);
                f.mesh.rotation.z = Math.sin(Math.PI * f.t) * 0.25;
                if (f.t >= 1) {
                    this.air.remove(f.mesh);
                    this.flights.splice(this.flights.indexOf(f), 1);
                    cardPlace(0.18);
                }
            }
            const now = performance.now();
            let landed = false;
            for (const [id, until] of this.landing) {
                if (now >= until) { this.landing.delete(id); landed = true; } else busy = true;
            }
            if (landed) this.sync();
            if (this.held) {
                const p = this.held.mesh.position;
                p.lerp(this.held.goal, 1 - Math.exp(-dt * 22));
                if (p.distanceTo(this.held.goal) > 0.003) busy = true;
            }
            this.running = busy;
            return busy;
        });
    }

    // ---------- Für Tests ----------
    /** Bildschirmposition des obersten Scheins eines Werts auf einem Feld */
    screenPos(id: string, value?: number): { x: number; y: number } | null {
        const notes = (this.stacks.get(id)?.children ?? []).filter(o => value === undefined || o.userData.note === value);
        const o = notes[notes.length - 1];
        if (!o) return null;
        const p = o.getWorldPosition(new THREE.Vector3()).project(this.table.camera);
        const r = this.table.renderer.domElement.getBoundingClientRect();
        return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
    }

    isResting(): boolean {
        return !this.running;
    }
}
