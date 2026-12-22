/**
 * Das Spielezimmer um den Tisch: Dielen, Teppich, Kamin, Bücherwände, Fenster, Sofa. Alles per Code gebaut.
 *
 * Maßstab: 1 Einheit ≈ 5,4 cm (ein Monopoly-Brett ist 9,2 breit), Tischhöhe 75 cm = Boden bei −14.
 * Jeder Platz schaut auf eine andere Wand: Platz unten (+z) auf den Kamin, die anderen auf Fenster, Tür und Sofa.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { seededRandom } from '../engine/materials';
import { ClockHands, fireMaterial, flickerMaterial, windowMaterial } from './alive';
import { Baker, type UvRect } from './bake';
import {
    BOXES, SPINES, brickTexture, fireTexture, floorTexture, gameBoxTexture, glowTexture, grainTexture, pictureTexture,
    rugTexture, spineTexture, wallpaperTexture,
} from './textures';

export const FLOOR_Y = -14;
const HEIGHT = 48;
/** So weit bleibt die Kamera von den Wänden weg (Regale, Kaminsims) */
const CAMERA_MARGIN = 7;
/** Mitte des Zifferblatts über dem Boden bzw. vor der Kaminwand */
const CLOCK_Y = 22.15, CLOCK_Z = 5.75;

const WALNUT = '#80624a', DARK = '#57402f', OAK = '#a08263', PAPER = '#5d7265', BRASS = '#c9a765';
const BOOKS = ['#7a4038', '#3a5166', '#45604f', '#8a6a45', '#5f465a', '#a88f62', '#4a4d5e', '#8a5a44', '#c4b697', '#566a5c', '#69404a', '#466670'];

export interface Room {
    group: THREE.Group;
    /** halbe Innenmaße, in denen sich die Kamera bewegen darf */
    limitX: number;
    limitZ: number;
    /** vor jedem Bild: Flammen weiterbewegen, Uhr stellen */
    update(): void;
    /** Ist das Feuer bzw. die Uhr im Bild? (nur dann lohnt sich Neuzeichnen) */
    sees(what: 'fire' | 'clock', camera: THREE.Camera): boolean;
    /** Maße der Tischplatte (Breite, Tiefe): ihr Schatten auf Teppich und Möbeln */
    setTable(w: number, d: number): void;
    dispose(): void;
}

export function createRoom(o: { mobile: boolean; anisotropy: number }): Room {
    const rnd = seededRandom(2024);
    const W = 38, D = 35;
    const b = new Baker(rnd, new THREE.Color(0.19, 0.17, 0.15), new THREE.Color(0.11, 0.095, 0.08));

    // ---------- Licht ----------
    b.setLamp(11.5, 0xffe2c4, 1.0);
    b.addLight(0, FLOOR_Y + 5, -D + 5.5, 0xffa766, 1.7, 10);          // Kaminfeuer
    b.addLight(-W + 9, FLOOR_Y + 30, D - 9, 0xffcf9c, 1.2, 15);      // Stehlampe am Sofa
    b.addLight(W - 6, FLOOR_Y + 24, -17, 0xffcf9c, 1.0, 11);          // Lampe auf der Anrichte
    for (const x of [-10, 10]) b.addLight(x, FLOOR_Y + 27, D - 4, 0xffd2a2, 0.75, 11);     // Wandleuchten an der Tür
    for (const x of [-7, 7]) b.addLight(x, FLOOR_Y + 32, -D + 7, 0xffd2a2, 0.6, 11);       // Leuchten über dem Kamin
    b.addLight(W - 2, FLOOR_Y + 22, 4, 0x6f8fd0, 0.35, 12);           // Mondlicht

    // ---------- Boden, Teppich ----------
    const base = new THREE.Matrix4().makeTranslation(0, FLOOR_Y, 0);
    b.setFrame(base);
    const corner = (hw: number, hd: number) => (x: number, _y: number, z: number) => {
        const d = Math.min((0.5 - Math.abs(x)) * 2 * hw, (0.5 - Math.abs(z)) * 2 * hd);
        return 1 - 0.5 * Math.exp(-d / 3.5);
    };
    b.box('boden', 0, -0.5, 0, 2 * W, 1, 2 * D, '#c9b09a', { faces: '+y', seg: 2, tile: 1 / 24, ao: corner(W, D) });
    b.box('teppich', 0, 0.12, 0, 50, 0.24, 40, '#ffffff', { faces: '+x-x+z-z', seg: 3, rect: [0, 0, 1, 0.01] });
    rug(b, 50, 40);

    // ---------- Wände ----------
    const wall = (rot: number, x: number, z: number) =>
        b.setFrame(new THREE.Matrix4().makeRotationY(rot).setPosition(x, FLOOR_Y, z));
    wall(0, 0, -D); shell(b, W); fireplaceWall(b, W, D, rnd);
    wall(-Math.PI / 2, W, 0); shell(b, D); windowWall(b, D, rnd);
    wall(Math.PI, 0, D); shell(b, W); doorWall(b, W, rnd);
    wall(Math.PI / 2, -W, 0); shell(b, D); sofaWall(b, D, rnd);

    // ---------- Materialien ----------
    const s = o.mobile ? 0.5 : 1, textures: THREE.Texture[] = [];
    const tex = (t: THREE.Texture) => { t.anisotropy = Math.min(o.mobile ? 2 : 4, o.anisotropy); textures.push(t); return t; };
    const maps: Record<string, () => THREE.Texture> = {
        holz: () => grainTexture(s), boden: () => floorTexture(s), tapete: () => wallpaperTexture(s), teppich: () => rugTexture(s),
        buecher: () => spineTexture(s), spiele: () => gameBoxTexture(s), bilder: () => pictureTexture(s),
        stein: () => brickTexture(s), schein: () => glowTexture(),
    };
    const time = { value: 0 };
    const { group, shadow } = b.finish(name => name === 'fenster' ? windowMaterial()
        : name === 'feuer' ? fireMaterial(tex(fireTexture()), time)
        : name === 'feuerschein' ? flickerMaterial(tex(glowTexture()), time) : new THREE.MeshBasicMaterial({
        map: maps[name] ? tex(maps[name]()) : null, vertexColors: true,
        ...(name === 'schein'
            ? { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } : {}),
    }));
    group.name = 'raum';
    group.renderOrder = 1;          // nach Tisch und Brett zeichnen: was sie verdecken, kostet dann nichts
    const clock = new ClockHands(0, FLOOR_Y + CLOCK_Y, -D + CLOCK_Z);
    group.add(clock.group);
    const fire = new THREE.Sphere(new THREE.Vector3(0, FLOOR_Y + 5, -D + 3), 5), dial = new THREE.Sphere(clock.group.position.clone(), 1.4);
    const frustum = new THREE.Frustum(), view = new THREE.Matrix4();
    return {
        update() { time.value = (performance.now() / 1000) % 3600; clock.set(); },
        sees(what, camera) {
            frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
            return frustum.intersectsSphere(what === 'fire' ? fire : dial);
        },
        setTable: (w, d) => shadow.set(w / 2, d / 2),
        group, limitX: W - CAMERA_MARGIN, limitZ: D - CAMERA_MARGIN,
        dispose() {
            clock.dispose();
            group.remove(clock.group);
            for (const m of group.children as THREE.Mesh[]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
            for (const t of textures) t.dispose();
        },
    };
}

/** Teppich-Oberseite: ein Bild über die ganze Fläche */
function rug(b: Baker, w: number, d: number): void {
    const g = new THREE.PlaneGeometry(w, d, 25, 20);
    g.rotateX(-Math.PI / 2);
    b.shape('teppich', g, 0, 0.24, 0, '#c9c4be');
}

/** Tapete, Holzvertäfelung, Fuß- und Deckenleiste. Wand-Koordinaten: x nach rechts, y ab Boden, z in den Raum */
function shell(b: Baker, half: number): void {
    const w = 2 * half, panelH = 15;
    const edge = (x: number, y: number) => (1 - 0.45 * Math.exp(-(0.5 - Math.abs(x)) * w / 4)) * (1 - 0.35 * Math.exp(-(0.5 - y) * HEIGHT / 8));
    b.box('tapete', 0, HEIGHT / 2, -0.5, w, HEIGHT, 1, PAPER, { faces: '+z', seg: 2.5, tile: 1 / 6, ao: edge });
    b.box('holz', 0, panelH / 2, 0, w, panelH, 0.5, WALNUT, { faces: '+z+y', seg: 2.5, ao: x => 1 - 0.45 * Math.exp(-(0.5 - Math.abs(x)) * w / 4) });
    b.box('holz', 0, panelH + 0.3, 0.3, w, 0.7, 1.2, WALNUT, { seg: 4 });
    b.box('holz', 0, 1, 0.4, w, 2, 0.7, DARK, { faces: '+z+y', seg: 4 });
    b.box('holz', 0, HEIGHT - 1, 0.6, w, 2, 1.6, WALNUT, { faces: '+z-y', seg: 4 });
    const n = Math.round(w / 7.5), pw = w / n;
    for (let i = 0; i < n; i++) panel(b, -half + pw * (i + 0.5), 8.3, 0.25, pw - 1.6, 10.4, WALNUT);
}

/** Kassette: eingelassenes Feld mit Rahmenleisten */
function panel(b: Baker, x: number, y: number, z: number, w: number, h: number, color: string): void {
    const t = 0.35;
    b.box('holz', x, y, z + 0.02, w, h, 0.05, color, { faces: '+z', ao: (_x, yy) => 0.82 - 0.16 * yy });
    b.box('holz', x, y + h / 2, z + 0.12, w + t, t, 0.35, color, { ao: 0.8 });
    b.box('holz', x, y - h / 2, z + 0.12, w + t, t, 0.35, color, { ao: 1.25 });
    for (const s of [-1, 1]) b.box('holz', x + s * w / 2, y, z + 0.12, t, h - t, 0.35, color, { ao: 1.05 });
}

// ---------- Regale ----------
function shelf(b: Baker, x: number, w: number, h: number, rnd: () => number, games: number, step = 0): void {
    // step: Gesims eine Spur versetzt, damit es nicht deckungsgleich in das des Nachbarregals ragt
    const d = 4.6, t = 0.55, foot = 2, rows = Math.round((h - foot) / 6.4), rh = (h - foot - 1) / rows, z = d / 2 + 0.3;
    b.box('holz', x, h / 2, 0.98, w - 0.1, h, 0.1, DARK, { faces: '+z', ao: 0.45 });
    for (const s of [-1, 1]) b.box('holz', x + s * (w / 2 - t / 2), h / 2, z, t, h, d, WALNUT);
    b.box('holz', x, foot / 2, z + 0.05, w - 0.12, foot, d, WALNUT);
    b.box('holz', x, h - step, z + 0.25 - step, w + 0.9, 0.8, d + 0.9, WALNUT);
    b.box('holz', x, h - 0.75 - step, z + 0.1 - step, w + 0.4, 0.7, d + 0.3, DARK);
    for (let r = 0; r < rows; r++) {
        const y = foot + r * rh;
        b.box('holz', x, y + t / 2, z, w - 2 * t, t, d - 0.15, WALNUT, { ao: (_x, _y, zz) => 0.6 + 0.8 * Math.max(0, zz) });
        const x0 = x - w / 2 + t + 0.15, x1 = x + w / 2 - t - 0.15;
        if (rnd() < games) gameRow(b, x0, x1, y + t, z, rh - t, rnd);
        else bookRow(b, x0, x1, y + t, z, rh - t, rnd);
    }
}

const shade = (front: number) => (_x: number, y: number, z: number) => (z < 0 ? 0.3 : 1) * front * (0.82 - 0.36 * y);

function book(b: Baker, x: number, y: number, z: number, w: number, h: number, d: number, rnd: () => number, rot?: [number, number, number]): void {
    const i = Math.floor(rnd() * SPINES), color = new THREE.Color(BOOKS[Math.floor(rnd() * BOOKS.length)]).multiplyScalar(0.85 + rnd() * 0.55);
    const r: UvRect = [(i + 0.03) / SPINES, 0, (i + 0.97) / SPINES, 1];
    b.box('buecher', x, y, z, w, h, d, color, { rect: r, faces: '+z+x-x+y', ao: shade(0.95 + rnd() * 0.15), rot });
}

function bookRow(b: Baker, x0: number, x1: number, y: number, z: number, room: number, rnd: () => number): void {
    let x = x0, series = 0, sh = 0, sw = 0;
    while (x < x1 - 0.4) {
        const left = x1 - x, dice = rnd();
        if (series <= 0 && dice < 0.05 && left > 4) {            // liegender Stapel
            let yy = y;
            const n = 2 + Math.floor(rnd() * 3);
            for (let k = 0; k < n; k++) {
                const t = 0.5 + rnd() * 0.4, l = 3.3 + rnd() * 0.8;
                b.box('buecher', x + 1.9 + (rnd() - 0.5) * 0.3, yy + t / 2, z + 0.4, l, t, 2.8, BOOKS[Math.floor(rnd() * BOOKS.length)], { rect: [0.02, 0.45, 0.028, 0.5], ao: shade(1) });
                yy += t;
            }
            x += 4.1;
            continue;
        }
        if (series <= 0 && dice < 0.1 && left > 3.5) { ornament(b, x + 1.5, y, z + 0.6, rnd); x += 3.1; continue; }
        if (series <= 0) { series = 1 + Math.floor(rnd() * 5); sh = Math.min(room - 0.5, 3.5 + rnd() * 1.9); sw = 0.42 + rnd() * 0.55; }
        const w = Math.min(left, sw + rnd() * 0.08), h = sh - rnd() * 0.12;
        const lean = series === 1 && rnd() < 0.22 && left > 1.8;
        if (lean) { book(b, x + w / 2 + 0.45, y + h / 2 - 0.02, z + 0.35, w, h, 3, rnd, [0, 0, 0.17]); x += w + 0.95; }
        else { book(b, x + w / 2, y + h / 2, z + 0.35 + rnd() * 0.3, w - 0.03, h, 3, rnd); x += w; }
        series--;
    }
}

function gameRow(b: Baker, x0: number, x1: number, y: number, z: number, room: number, rnd: () => number): void {
    let x = x0;
    while (x1 - x > 4.6) {
        const w = Math.min(x1 - x, 5.2 + rnd() * 1.1);
        gameStack(b, x + w / 2, y, z + 0.4, w - 0.25, room - 0.6 - rnd() * 1.3, rnd);
        x += w;
    }
    if (x1 - x > 1) bookRow(b, x, x1, y, z, room, rnd);
}

function gameStack(b: Baker, x: number, y: number, z: number, w: number, max: number, rnd: () => number, depth = 3.6): void {
    let yy = y;
    for (;;) {
        const h = 0.95 + rnd() * 0.65;
        if (yy + h > y + max) break;
        const i = Math.floor(rnd() * BOXES), u = (i % 4) / 4, v = 1 - (Math.floor(i / 4) + 1) / 3;
        const ww = w * (0.86 + rnd() * 0.14);
        b.box('spiele', x + (rnd() - 0.5) * (w - ww), yy + h / 2, z + rnd() * 0.25, ww, h - 0.04, depth, '#ffffff',
            { rect: [u + 0.004, v + 0.01, u + 0.246, v + 0.325], ao: shade(1.05), rot: [0, (rnd() - 0.5) * 0.06, 0] });
        yy += h;
    }
}

const lathe = (pts: [number, number][], seg = 18) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), seg);

function vase(b: Baker, x: number, y: number, z: number, k: number, color: string): void {
    b.shape('farbe', lathe([[0, 0], [0.55, 0], [0.62, 0.15], [1, 1.1], [0.95, 1.8], [0.45, 2.6], [0.4, 3], [0.6, 3.3]].map(p => [p[0] * k, p[1] * k])), x, y, z, color, { ao: (_x, yy) => 0.85 + yy * 0.3 });
}

function ornament(b: Baker, x: number, y: number, z: number, rnd: () => number): void {
    const k = rnd();
    if (k < 0.35) vase(b, x, y, z, 1, ['#4f7f86', '#b5653c', '#d9c9a5'][Math.floor(rnd() * 3)]);
    else if (k < 0.6) {                                          // Globus
        b.shape('farbe', new THREE.SphereGeometry(1.25, 20, 14), x, y + 2.1, z, '#4d7a8c');
        b.shape('farbe', new THREE.TorusGeometry(1.45, 0.09, 6, 28), x, y + 2.1, z, BRASS, { rot: [0, 0.5, 0.4] });
        b.shape('farbe', lathe([[0, 0], [0.9, 0], [0.8, 0.2], [0.2, 0.4], [0.18, 0.8]]), x, y, z, BRASS);
    } else if (k < 0.8) {                                        // großer Holzwürfel mit Augen
        b.box('farbe', x, y + 1, z, 2, 2, 2, '#e8dcc0', { rot: [0, 0.5, 0] });
        for (const [u, v] of [[-0.55, -0.55], [0, 0], [0.55, 0.55], [-0.55, 0.55], [0.55, -0.55]]) {
            const p = new THREE.Vector3(u, v, 1.01).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.5);
            b.shape('farbe', new THREE.CircleGeometry(0.2, 12), x + p.x, y + 1 + p.y, z + p.z, '#2a1c14', { rot: [0, 0.5, 0] });
        }
    } else {                                                     // Spielfigur
        b.shape('farbe', lathe([[0, 0], [0.95, 0], [0.95, 0.35], [0.42, 1.1], [0.36, 2], [0.6, 2.1], [0.3, 2.25]]), x, y, z, '#a8322a');
        b.shape('farbe', new THREE.SphereGeometry(0.62, 16, 12), x, y + 2.75, z, '#a8322a');
    }
}

// ---------- Kleine Lichter ----------
function glow(b: Baker, x: number, y: number, z: number, r: number, color: string, power: number): void {
    b.shape('schein', new THREE.PlaneGeometry(2 * r, 2 * r), x, y, z, color, { glow: true, ao: power });
}

function candle(b: Baker, x: number, y: number, z: number, h: number): void {
    b.shape('farbe', new THREE.CylinderGeometry(0.75, 0.6, 0.25, 16), x, y + 0.12, z, BRASS);
    b.shape('farbe', new THREE.CylinderGeometry(0.32, 0.32, h, 12), x, y + 0.2 + h / 2, z, '#efe2c4', { ao: (_x, yy) => 1.3 + yy });
    b.shape('leuchtet', lathe([[0, 0], [0.13, 0.2], [0.1, 0.5], [0, 0.95]], 8), x, y + 0.25 + h, z, '#ffd27a', { glow: true, ao: 2.4 });
    glow(b, x, y + 0.7 + h, z + 0.3, 2.6, '#ff9a3c', 0.42);
}

function shade3d(b: Baker, x: number, y: number, z: number, r0: number, r1: number, h: number): void {
    b.shape('leuchtet', new THREE.CylinderGeometry(r0, r1, h, 28, 3, true), x, y, z, '#ffbe74', { glow: true, ao: (_x, yy) => 1.15 - Math.abs(yy + 0.1) * 0.75 });
    for (const [yy, r] of [[h / 2, r0], [-h / 2, r1]]) b.shape('farbe', new THREE.TorusGeometry(r, 0.09, 6, 28), x, y + yy, z, BRASS, { rot: [Math.PI / 2, 0, 0] });
}

function sconce(b: Baker, x: number, y: number, z: number): void {
    b.shape('farbe', new THREE.CylinderGeometry(0.8, 0.8, 0.3, 18), x, y - 2, z + 0.2, BRASS, { rot: [Math.PI / 2, 0, 0] });
    b.box('farbe', x, y - 1.9, z + 1, 0.25, 0.25, 1.8, BRASS);
    b.box('farbe', x, y - 1.3, z + 1.8, 0.25, 1.4, 0.25, BRASS);
    shade3d(b, x, y, z + 1.8, 0.9, 1.5, 2.3);
    glow(b, x, y, z + 0.9, 7, '#ff9d45', 0.3);
}

function picture(b: Baker, x: number, y: number, w: number, h: number, i: number): void {
    const f = 0.7, z = 0.45, u = (i % 2) / 2, v = i < 2 ? 0.5 : 0;
    b.box('bilder', x, y, z, w, h, 0.1, '#ffffff', { faces: '+z', seg: 3, rect: [u + 0.004, v + 0.004, u + 0.496, v + 0.496], ao: 1.25 });
    for (const s of [-1, 1]) {
        b.box('holz', x, y + s * (h + f) / 2, z + 0.1, w + 2 * f, f, 0.6, '#b5843f');
        b.box('holz', x + s * (w + f) / 2, y, z + 0.1, f, h, 0.6, '#b5843f');
    }
}

function plant(b: Baker, x: number, z: number, k: number, rnd: () => number): void {
    b.shape('farbe', lathe([[0, 0], [1.9 * k, 0], [2.6 * k, 4 * k], [2.75 * k, 4.2 * k], [2.4 * k, 4.2 * k], [2.2 * k, 3.7 * k], [0, 3.7 * k]]), x, 0, z, '#a0725a', { ao: (_x, y) => 0.8 + y * 0.4 });
    for (let i = 0; i < 22; i++) {                                // gebogene Blätter
        const len = (7 + rnd() * 8) * k, g = new THREE.PlaneGeometry(1.7 * k, len, 2, 7), p = g.attributes.position;
        const bend = 0.35 + rnd() * 0.9;
        for (let j = 0; j < p.count; j++) {
            const t = p.getY(j) / len + 0.5, wide = Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)) ** 0.8;
            p.setXYZ(j, p.getX(j) * wide, Math.sin(t * bend * 1.3) / (bend * 1.3) * len, (1 - Math.cos(t * bend * 1.3)) / (bend * 1.3) * len + Math.abs(p.getX(j)) * 0.3);
        }
        g.computeVertexNormals();
        const two = g.clone();                                   // Rückseite
        two.setIndex(Array.from(g.index!.array).reverse());
        two.computeVertexNormals();
        const rot: [number, number, number] = [0, rnd() * Math.PI * 2, 0], col = new THREE.Color().setHSL(0.27 + rnd() * 0.07, 0.38, 0.2 + rnd() * 0.12);
        b.shape('farbe', g, x, 3.6 * k, z, col, { rot, ao: (_x, y) => 1 + y * 0.6 });
        b.shape('farbe', two, x, 3.6 * k, z, col, { rot, ao: (_x, y) => 0.75 + y * 0.5 });
    }
}

// ---------- Die vier Wände ----------
function fireplaceWall(b: Baker, half: number, depth: number, rnd: () => number): void {
    const cw = 19, cd = 4.2, ow = 10, oh = 10.5, side = (cw - ow) / 2;
    // Kaminblock mit Öffnung
    for (const s of [-1, 1]) b.box('stein', s * (ow + side) / 2, 9.5, cd / 2, side, 19, cd, '#cbb8a2', { seg: 1.8, tile: 1 / 9 });
    b.box('stein', 0, (19 + oh) / 2, cd / 2, ow, 19 - oh, cd, '#cbb8a2', { seg: 1.8, tile: 1 / 9 });
    b.box('stein', 0, 0.35, 5, cw + 3, 0.7, 7, '#a99c8c', { seg: 1.8, tile: 1 / 9 });
    b.box('stein', 0, oh / 2, 0.3, ow, oh, 1.6, '#6d5145', { faces: '+z', seg: 1.5, tile: 1 / 9, ao: (_x, y) => 0.55 - y * 0.8 });
    for (const s of [-1, 1]) b.box('stein', s * (ow / 2 + 0.02), oh / 2, cd / 2 - 0.05, 0.16, oh, cd, '#7d5c4c', { faces: s > 0 ? '-x' : '+x', seg: 1.5, tile: 1 / 9 });
    // Sims und Abzug
    b.box('holz', 0, 19.6, cd / 2 + 0.6, cw + 3.5, 1.3, cd + 2.4, WALNUT, { seg: 3 });
    b.box('holz', 0, 18.6, cd / 2 + 0.4, cw + 1.6, 0.8, cd + 1.4, DARK, { seg: 3 });
    b.box('tapete', 0, (HEIGHT + 20) / 2, cd / 2 - 0.3, cw - 1.5, HEIGHT - 20, cd - 0.6, PAPER, { faces: '+z+x-x', seg: 2.5, tile: 1 / 6 });
    // Holzscheite, Glut, Flammen
    for (const [x, y, rz, ry] of [[-1.6, 1.5, 0.1, 0.25], [1.7, 1.5, -0.08, -0.2], [0, 2.6, 0.18, 0.05]]) {
        b.shape('farbe', new THREE.CylinderGeometry(0.75, 0.8, 5.4, 12), x, y, 2.3, '#4a2c1a', { rot: [0, ry, Math.PI / 2 + rz], ao: 0.55 });
    }
    b.box('leuchtet', 0, 0.85, 2.3, 7, 0.3, 2.2, '#ff5a14', { glow: true, ao: x => 1.5 - Math.abs(x) * 2.4 });
    for (const [x, z, w, h, p] of [[-0.6, 2, 8, 7.8, 1], [0.8, 2.7, 6.6, 6.4, 0.9], [0, 3.2, 7.4, 4.6, 0.7]]) {
        b.shape('feuer', new THREE.PlaneGeometry(w, h), x, 0.9 + h / 2, z, '#ffffff', { glow: true, ao: p * 1.5 });
    }
    b.shape('feuerschein', new THREE.PlaneGeometry(32, 32), 0, 4.5, cd + 0.4, '#ff6a1c', { glow: true, ao: 0.42 });
    b.shape('feuerschein', new THREE.PlaneGeometry(34, 24), 0, 0.85, 8, '#ff7a2c', { glow: true, ao: 0.2, rot: [-Math.PI / 2, 0, 0] });
    // Auf dem Sims: Uhr, Kerzen, Vase
    const m = 20.25, mz = cd + 0.4;
    b.box('holz', 0, m + 1.8, mz, 5, 3.6, 1.8, DARK);
    b.shape('farbe', new THREE.CylinderGeometry(1.35, 1.35, 0.2, 28), 0, m + 1.9, mz + 0.95, BRASS, { rot: [Math.PI / 2, 0, 0] });
    b.shape('farbe', new THREE.CircleGeometry(1.15, 28), 0, m + 1.9, mz + 1.07, '#f3e9cf');
    for (let i = 0; i < 12; i++) {                               // Stundenstriche; die Zeiger sind beweglich (ClockHands)
        const a = (i / 12) * Math.PI * 2, q = i % 3 === 0;
        b.box('farbe', Math.sin(a) * 0.98, m + 1.9 + Math.cos(a) * 0.98, mz + 1.08, q ? 0.11 : 0.06, q ? 0.24 : 0.16, 0.04, '#221811', { rot: [0, 0, -a] });
    }
    candle(b, -5.4, m, mz, 2.6); candle(b, -7, m, mz + 0.3, 1.7); candle(b, 5.6, m, mz, 2.1);
    vase(b, 8, m, mz, 1.1, '#4f7f86');
    b.setFrame(new THREE.Matrix4().makeTranslation(0, FLOOR_Y, cd - 0.6 - depth));
    picture(b, 0, 33, 12, 9, 0);
    sconce(b, -8.1, 33, 0.1); sconce(b, 8.1, 33, 0.1);
    b.setFrame(new THREE.Matrix4().makeTranslation(0, FLOOR_Y, -depth));
    // Bücherwände links und rechts
    for (const s of [-1, 1]) {
        const w = (half - cw / 2 - 2.4) / 2, x0 = cw / 2 + 1.6;
        for (let i = 0; i < 2; i++) shelf(b, s * (x0 + w * (i + 0.5)), w - 0.1, 41, rnd, i === 0 ? 0.15 : 0.45, i * 0.08);
    }
}

function windowWall(b: Baker, half: number, rnd: () => number): void {
    // Großes Sprossenfenster
    const w = 22, h = 24, y = 27, x = 4;
    b.box('fenster', x, y, 0.35, w, h, 0.1, '#ffffff', { faces: '+z', rect: [0, 0, 1, 1], glow: true, ao: 0.62 });
    for (const s of [-1, 1]) {
        b.box('holz', x + s * (w / 2 + 0.5), y, 0.9, 1.3, h + 2.4, 1.4, '#c9b394', { seg: 4 });
        b.box('holz', x, y + s * (h / 2 + 0.5), 0.9, w - 0.3, 1.3, 1.4, '#c9b394', { seg: 4 });
    }
    b.box('holz', x, y - h / 2 - 1.2, 1.5, w + 4, 0.6, 2.8, '#c9b394', { seg: 4 });
    b.box('holz', x, y, 0.7, 0.8, h, 0.7, '#c9b394', { seg: 4 });
    for (const s of [-0.25, 0.25]) b.box('holz', x + s * w, y, 0.6, 0.35, h, 0.4, '#c9b394', { seg: 4 });
    for (const s of [-1 / 6, 1 / 6]) b.box('holz', x, y + s * h, 0.6, w, 0.35, 0.34, '#c9b394', { seg: 4 });
    // Vorhänge mit Falten
    b.shape('farbe', new THREE.CylinderGeometry(0.28, 0.28, w + 13, 10), x, y + h / 2 + 2.8, 2, BRASS, { rot: [0, 0, Math.PI / 2] });
    for (const s of [-1, 1]) {
        const cw = 6.4, ch = 39.5, g = new THREE.PlaneGeometry(cw, ch, 56, 12), p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const u = p.getX(i) / cw, v = p.getY(i) / ch + 0.5;
            p.setXYZ(i, p.getX(i) * (1 - 0.22 * Math.sin(Math.PI * Math.min(1, v * 1.25)) * 0.9), p.getY(i), Math.sin(u * 40 + Math.sin(v * 3) * 0.6) * (0.3 + 0.35 * (1 - v)));
        }
        g.computeVertexNormals();
        const folds = (xx: number) => 0.95 + 0.3 * Math.sin(xx * 40);
        b.shape('farbe', g, x + s * (w / 2 + 3.2), 20.6, 2, '#84504a', { ao: folds });
    }
    // Anrichte unter dem Fenster mit Spielen, Lampe und Pflanzen (Lampe steht bei Raum-z = −17)
    const cx = -13;
    b.box('holz', cx, 6.8, 3.4, 24, 11.6, 6, WALNUT, { seg: 3 });
    b.box('holz', cx, 12.9, 3.5, 25, 0.7, 6.8, OAK, { seg: 3 });
    b.box('holz', cx, 0.6, 3.2, 23, 1.2, 5.4, DARK, { seg: 3 });
    for (let i = 0; i < 4; i++) {
        const px = cx - 9 + i * 6;
        panel(b, px, 6.8, 6.4, 4.7, 9, WALNUT);
        b.shape('farbe', new THREE.SphereGeometry(0.28, 12, 8), px + (i % 2 ? -1.8 : 1.8), 7.4, 6.9, BRASS);
    }
    gameStack(b, cx - 7.6, 13.25, 3.4, 6, 6.2, rnd, 4.4);
    gameStack(b, cx + 5.2, 13.25, 3.4, 5.6, 3.6, rnd, 4.4);
    const lx = -17;
    b.shape('farbe', lathe([[0, 0], [1.4, 0], [1.4, 0.3], [0.5, 0.7], [0.9, 2], [1, 3], [0.4, 4.4], [0.25, 5.4]]), lx + 3.4, 13.25, 3.6, '#4f7f86', { ao: 1.2 });
    shade3d(b, lx + 3.4, 21, 3.6, 1.8, 3, 4.2);
    glow(b, lx + 3.4, 20.6, 2.4, 11, '#ff9d45', 0.32);
    vase(b, cx + 9.6, 13.25, 3.4, 1, '#d9c9a5');
    plant(b, half - 6, 5.5, 1.25, rnd);
}

function doorWall(b: Baker, half: number, rnd: () => number): void {
    const w = 15, h = 38;
    b.box('holz', 0, h / 2, 0.7, w, h, 1, OAK, { faces: '+z', seg: 3 });
    for (const s of [-1, 1]) {
        b.box('holz', s * (w / 2 + 0.8), h / 2 + 0.5, 0.9, 1.7, h + 1, 1.7, DARK, { seg: 4 });
        panel(b, s * 3.5, 9, 1.2, 5, 12, OAK); panel(b, s * 3.5, 27, 1.2, 5, 17, OAK);
    }
    b.box('holz', 0, h + 1.3, 1.05, w + 4.6, 2, 2.1, DARK, { seg: 4 });
    b.shape('farbe', new THREE.SphereGeometry(0.55, 14, 10), 6.3, 17.6, 2, BRASS);
    b.box('farbe', 6.3, 17.2, 1.24, 0.8, 2.8, 0.15, BRASS);
    sconce(b, -10.8, 27, 0); sconce(b, 10.8, 27, 0);
    for (const s of [-1, 1]) {
        const x0 = 13.4, sw = (half - x0 - 0.8) / 2;
        for (let i = 0; i < 2; i++) shelf(b, s * (x0 + sw * (i + 0.5)), sw - 0.1, 41, rnd, 0.7, i * 0.08);
    }
}

function sofaWall(b: Baker, half: number, rnd: () => number): void {
    const leather = '#835a43', x = -2;
    const cushion = (cx: number, cy: number, cz: number, w: number, h: number, d: number, r = 0.9, color = leather, rot?: [number, number, number]) =>
        b.shape('farbe', new RoundedBoxGeometry(w, h, d, 4, r), cx, cy, cz, color, { rot, ao: (_x, y) => 0.92 + y * 0.35 });
    cushion(x, 4.4, 6.5, 35, 5, 10.5, 1);
    for (let i = -1; i <= 1; i++) {
        cushion(x + i * 9.8, 8, 7.2, 9.7, 2.9, 9.4, 1.1);
        cushion(x + i * 9.8, 12.6, 3.6, 9.7, 8, 3.4, 1.4, leather, [-0.16, 0, 0]);
    }
    for (const s of [-1, 1]) cushion(x + s * 16.7, 7.3, 6.5, 4, 9, 10.8, 1.7);
    for (const s of [-1, 1]) for (const z of [2.4, 10.6]) b.shape('farbe', new THREE.CylinderGeometry(0.5, 0.35, 2, 10), x + s * 15.6, 1, z, DARK);
    cushion(x - 12, 12.2, 6.6, 6.4, 6.4, 2, 0.95, '#b8893c', [-0.3, 0.35, 0.12]);
    cushion(x + 12, 12.2, 6.4, 6.2, 6.2, 2, 0.95, '#5f7f76', [-0.3, -0.3, -0.1]);
    picture(b, x, 29, 15, 11, 1);
    picture(b, x - 15.5, 28.5, 10, 7.5, 2);
    picture(b, x + 15.5, 28.5, 10, 7.5, 3);
    // Stehlampe (Raum-z = D − 9) und Pflanze
    const lx = -(half - 9), lz = 9;
    b.shape('farbe', lathe([[0, 0], [2.6, 0], [2.6, 0.35], [0.5, 0.8], [0.22, 1.4]]), lx, 0, lz, BRASS);
    b.shape('farbe', new THREE.CylinderGeometry(0.2, 0.2, 27, 10), lx, 14, lz, BRASS);
    shade3d(b, lx, 30, lz, 2.7, 4.4, 5.6);
    glow(b, lx, 29.5, lz - 1.5, 15, '#ff9d45', 0.34);
    plant(b, half - 6.5, 6, 1.35, rnd);
}
