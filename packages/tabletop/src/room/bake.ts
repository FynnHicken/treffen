/**
 * Kulisse mit eingerechnetem Licht: Alle festen Teile des Zimmers landen in wenigen großen Netzen (eins je Material),
 * das Licht von Kamin, Lampen und Tischlampe wird einmal beim Aufbau in die Eckpunkt-Farben gerechnet.
 * Dadurch braucht der Raum keine echten Lichtquellen und keine Schatten – am Handy so billig wie ein Foto.
 */
import * as THREE from 'three';

export interface BakedLight {
    pos: THREE.Vector3;
    color: THREE.Color;
    power: number;
    /** Entfernung, bei der noch die Hälfte ankommt */
    reach: number;
}

/** [u0, v0, u1, v1] – Ausschnitt eines Bildes */
export type UvRect = [number, number, number, number];

export interface PartOptions {
    /** Helligkeit (Verdeckung): fest, oder je Punkt aus der Lage im Bauteil (−0,5 … 0,5) */
    ao?: number | ((x: number, y: number, z: number) => number);
    /** Bildausschnitt für die Vorderseite (+z); sonst Kacheln in Weltgröße */
    rect?: UvRect;
    /** größte Kantenlänge eines Teilstücks (kleiner = feinere Lichtverläufe) */
    seg?: number;
    /** nur diese Seiten bauen: + und − je Achse, z. B. "+z+y" */
    faces?: string;
    /** Drehung um die eigene Mitte (Bogenmaß) */
    rot?: [number, number, number];
    /** Kacheln je Einheit */
    tile?: number;
    /** leuchtet selbst: Licht wird nicht eingerechnet */
    glow?: boolean;
}

interface Buffers { pos: number[]; uv: number[]; col: number[]; idx: number[]; shade: number[] }

const FACES: [string, number, number, number][] = [   // Name, Achse der Normalen, u-Achse, v-Achse
    ['x', 0, 2, 1], ['y', 1, 0, 2], ['z', 2, 0, 1],
];

/** Größer wird kein Tisch (halbe Kantenlänge) – nur so weit wird der Tischschatten vorbereitet */
const TABLE_MAX = 16;

export class Baker {
    private parts = new Map<string, Buffers>();
    private frame = new THREE.Matrix4();
    private lights: BakedLight[] = [];
    private lamp = { y: 11.5, cos: Math.cos(Math.PI / 3), power: 0, color: new THREE.Color() };
    private p = new THREE.Vector3();
    private n = new THREE.Vector3();
    private l = new THREE.Vector3();
    private c = new THREE.Color();
    /** Lampenlicht am zuletzt gerechneten Punkt; under: wo der Strahl zur Lampe die Tischebene trifft */
    private lit = new THREE.Color();
    private under: [number, number] | null = null;

    /** @param rnd Zufall mit Startwert, damit der Raum bei allen gleich aussieht */
    constructor(private rnd: () => number, private sky: THREE.Color, private ground: THREE.Color) {}

    addLight(x: number, y: number, z: number, color: number, power: number, reach: number): void {
        this.lights.push({ pos: new THREE.Vector3(x, y, z), color: new THREE.Color(color), power, reach });
    }

    /** Lampe über dem Tisch; die Tischplatte wirft ihren Schatten in den Raum (Maße später über den TableShadow). */
    setLamp(y: number, color: number, power: number): void {
        this.lamp = { ...this.lamp, y, power, color: new THREE.Color(color) };
    }

    /** Bezugssystem für die folgenden Teile (z. B. eine Wand) */
    setFrame(m: THREE.Matrix4): void {
        this.frame.copy(m);
    }

    private shade(p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color): THREE.Color {
        out.copy(this.ground).lerp(this.sky, n.y * 0.5 + 0.5);
        for (const s of this.lights) {
            const l = this.l.subVectors(s.pos, p);
            const d2 = l.lengthSq();
            const facing = Math.max(0, n.dot(l) / Math.sqrt(d2 + 1e-6) * 0.8 + 0.2);      // weicher als echt: indirektes Licht
            const f = s.power * facing / (1 + d2 / (s.reach * s.reach));
            out.r += s.color.r * f; out.g += s.color.g * f; out.b += s.color.b * f;
        }
        const a = this.lamp;
        const l = this.l.set(-p.x, a.y - p.y, -p.z);
        const d = l.length();
        l.divideScalar(d);
        const f = a.power * Math.max(0, n.dot(l) * 0.85 + 0.15) * THREE.MathUtils.smoothstep(l.y, a.cos - 0.12, a.cos + 0.3) / (1 + d * d / 900);
        this.lit.copy(a.color).multiplyScalar(f);
        // Geht der Strahl zur Lampe vielleicht durch die Tischplatte? Das rechnet erst TableShadow (Tischgröße wechselt je Spiel)
        const k = a.y / (a.y - p.y);
        this.under = p.y < 0 && f > 0 && Math.max(Math.abs(p.x * k), Math.abs(p.z * k)) < TABLE_MAX ? [Math.abs(p.x * k), Math.abs(p.z * k)] : null;
        if (!this.under) out.add(this.lit);
        return out;
    }

    private buffers(mat: string): Buffers {
        let b = this.parts.get(mat);
        if (!b) this.parts.set(mat, b = { pos: [], uv: [], col: [], idx: [], shade: [] });
        return b;
    }

    private vertex(b: Buffers, m: THREE.Matrix4, nm: THREE.Matrix3, color: THREE.Color, ao: number, glow: boolean, u: number, v: number): void {
        const p = this.p.applyMatrix4(m), n = this.n.applyMatrix3(nm).normalize();
        b.pos.push(p.x, p.y, p.z);
        b.uv.push(u, v);
        if (glow) b.col.push(color.r * ao, color.g * ao, color.b * ao);
        else {
            const c = this.shade(p, n, this.c);
            b.col.push(c.r * color.r * ao, c.g * color.g * ao, c.b * color.b * ao);
            if (this.under) b.shade.push(b.col.length - 3, ...this.under, this.lit.r * color.r * ao, this.lit.g * color.g * ao, this.lit.b * color.b * ao);
        }
    }

    private matrix(x: number, y: number, z: number, rot?: [number, number, number]): THREE.Matrix4 {
        const local = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(rot ?? [0, 0, 0]))).setPosition(x, y, z);
        return local.premultiply(this.frame);
    }

    /** Quader mit Mitte (x, y, z) und Maßen (w, h, d) */
    box(mat: string, x: number, y: number, z: number, w: number, h: number, d: number, color: THREE.ColorRepresentation, o: PartOptions = {}): void {
        const b = this.buffers(mat), m = this.matrix(x, y, z, o.rot), nm = new THREE.Matrix3().getNormalMatrix(m);
        const col = new THREE.Color(color), size = [w, h, d], tile = o.tile ?? 1 / 9, seg = o.seg ?? 6;
        const ou = this.rnd(), ov = this.rnd();
        for (const [name, axis, ua, va] of FACES) for (const sign of [1, -1]) {
            const key = (sign > 0 ? '+' : '-') + name;
            if (o.faces ? !o.faces.includes(key) : false) continue;
            const su = size[ua], sv = size[va], nu = Math.max(1, Math.ceil(su / seg)), nv = Math.max(1, Math.ceil(sv / seg));
            const base = b.pos.length / 3;
            const grainU = su > sv && (mat === 'holz' || mat === 'boden');          // Maserung (v-Richtung der Kachel) läuft entlang der langen Seite
            for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
                const fu = i / nu, fv = j / nv, q = [0, 0, 0];
                q[axis] = sign * 0.5; q[ua] = fu - 0.5; q[va] = fv - 0.5;
                const ao = typeof o.ao === 'function' ? o.ao(q[0], q[1], q[2]) : o.ao ?? 1;
                this.p.set(q[0] * w, q[1] * h, q[2] * d);
                this.n.set(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0);
                let u: number, v: number;
                if (o.rect) {
                    const front = axis === 2;
                    const r = o.rect;
                    u = r[0] + (r[2] - r[0]) * (front ? (sign > 0 ? fu : 1 - fu) : 0.06);
                    v = r[1] + (r[3] - r[1]) * (front ? fv : 0.5);
                } else {
                    u = ou + (grainU ? fv * sv : fu * su) * tile;
                    v = ov + (grainU ? fu * su : fv * sv) * tile;
                }
                this.vertex(b, m, nm, col, ao, !!o.glow, u, v);
            }
            // Umlaufsinn: u × v zeigt bei x und y nach innen, bei z nach außen
            const flip = (axis === 2 ? 1 : -1) * sign < 0;
            for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
                const a = base + j * (nu + 1) + i, c = a + nu + 1;
                if (flip) b.idx.push(a, c, a + 1, a + 1, c, c + 1);
                else b.idx.push(a, a + 1, c, a + 1, c + 1, c);
            }
        }
    }

    /** Beliebige Form (Lampenschirm, Vase, Polster) */
    shape(mat: string, geo: THREE.BufferGeometry, x: number, y: number, z: number, color: THREE.ColorRepresentation, o: PartOptions = {}): void {
        const b = this.buffers(mat), m = this.matrix(x, y, z, o.rot), nm = new THREE.Matrix3().getNormalMatrix(m);
        const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv, base = b.pos.length / 3;
        const col = new THREE.Color(color);
        geo.computeBoundingBox();
        const mid = geo.boundingBox!.getCenter(new THREE.Vector3()), ext = geo.boundingBox!.getSize(new THREE.Vector3());
        for (let i = 0; i < pos.count; i++) {
            this.p.fromBufferAttribute(pos, i);
            const ao = typeof o.ao === 'function'
                ? o.ao((this.p.x - mid.x) / (ext.x || 1), (this.p.y - mid.y) / (ext.y || 1), (this.p.z - mid.z) / (ext.z || 1)) : o.ao ?? 1;
            this.n.fromBufferAttribute(nor, i);
            this.vertex(b, m, nm, col, ao, !!o.glow, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
        }
        if (geo.index) for (let i = 0; i < geo.index.count; i++) b.idx.push(base + geo.index.getX(i));
        else for (let i = 0; i < pos.count; i++) b.idx.push(base + i);
        geo.dispose();
    }

    /** Fertige Netze bauen; `materials` liefert zu jedem benutzten Namen das Material. */
    finish(materials: (name: string) => THREE.Material): { group: THREE.Group; shadow: TableShadow } {
        const shadow = new TableShadow();
        const group = new THREE.Group();
        for (const [name, b] of this.parts) {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
            g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
            g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
            g.setIndex(b.idx);
            const mesh = new THREE.Mesh(g, materials(name));
            mesh.name = `raum-${name}`;
            mesh.matrixAutoUpdate = false;
            group.add(mesh);
            shadow.add(g.attributes.color as THREE.BufferAttribute, b.shade);
        }
        this.parts.clear();
        return { group, shadow };
    }
}

/** Schatten der Tischplatte im eingerechneten Licht – lässt sich für eine andere Tischgröße schnell neu rechnen. */
export class TableShadow {
    private list: { col: THREE.BufferAttribute; base: Float32Array; pts: number[] }[] = [];

    add(col: THREE.BufferAttribute, pts: number[]): void {
        if (pts.length) this.list.push({ col, base: Float32Array.from(col.array), pts });
    }

    /** halbe Breite und Tiefe der Platte */
    set(halfW: number, halfD: number): void {
        for (const { col, base, pts } of this.list) {
            const out = col.array as Float32Array;
            for (let i = 0; i < pts.length; i += 6) {
                const at = pts[i], light = THREE.MathUtils.smoothstep(Math.max(pts[i + 1] - halfW, pts[i + 2] - halfD), -0.9, 0.9);
                for (let c = 0; c < 3; c++) out[at + c] = base[at + c] + pts[i + 3 + c] * light;
            }
            col.needsUpdate = true;
        }
    }
}
