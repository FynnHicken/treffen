/** Urkunden (Bild auf Karton, belastet: rote Hypothekenseite), Ereigniskarten, Häuser und Hotels, Figuren auf farbigem Sockel. */
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { CARD_H, CARD_T, type Layout, type PieceSpec } from '@treffen/tabletop';

export const MATERIAL = new URL('material', document.baseURI).href;
const W = CARD_H * 240 / 373;

const DEED: Record<number, string> = {
    1: '01_braun_badstrasse', 3: '02_braun_turmstrasse', 5: '03_bahnhof_suedbahnhof', 6: '04_hellblau_chausseestrasse',
    8: '05_hellblau_elisenstrasse', 9: '06_hellblau_poststrasse', 11: '07_pink_seestrasse', 12: '08_werk_elektrizitaetswerk',
    13: '09_pink_hafenstrasse', 14: '10_pink_neuestrasse', 15: '11_bahnhof_westbahnhof', 16: '12_orange_muenchenerstrasse',
    18: '13_orange_wienerstrasse', 19: '14_orange_berlinerstrasse', 21: '15_rot_theaterstrasse', 23: '16_rot_museumstrasse',
    24: '17_rot_opernplatz', 25: '18_bahnhof_nordbahnhof', 26: '19_gelb_lessingstrasse', 27: '20_gelb_schillerstrasse',
    28: '21_werk_wasserwerk', 29: '22_gelb_goethestrasse', 31: '23_gruen_rathausplatz', 32: '24_gruen_hauptstrasse',
    34: '25_gruen_bahnhofstrasse', 35: '26_bahnhof_hauptbahnhof', 37: '27_dunkelblau_parkstrasse', 39: '28_dunkelblau_schlossallee'
};

const redraw = () => (window as any).__tisch?.table.invalidate();
const textures = new Map<string, THREE.Texture>();
export function texture(path: string): THREE.Texture {
    let t = textures.get(path);
    if (!t) {
        t = new THREE.TextureLoader().load(`${MATERIAL}/${path}`, redraw);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        textures.set(path, t);
    }
    return t;
}

const cardGeo = new THREE.BoxGeometry(W, CARD_T, CARD_H);
const edge = new THREE.MeshStandardMaterial({ color: 0xf3efe4, roughness: 0.8 });
let back: THREE.Material | null = null;

function deed(sq: number, show: string | null, catalog: Record<string, CardText>): THREE.Object3D {
    back ??= new THREE.MeshStandardMaterial({ map: texture('cards/hypothek_rueckseite.png'), roughness: 0.6 });
    const front = show?.startsWith('m') ? mortgaged(show, catalog[show])
        : new THREE.MeshStandardMaterial({ map: texture(`cards/${DEED[sq]}.png`), roughness: 0.6 });
    const m = new THREE.Mesh(cardGeo, [edge, edge, front, back, edge, edge]);
    m.position.y = CARD_T / 2;
    m.castShadow = m.receiveShadow = true;
    const g = new THREE.Group();
    g.add(m);
    return g;
}

// ---------- gezeichnete Karten: Hypothek, Ereignis, Gemeinschaft ----------
interface CardText { title: string; text?: string; icon?: string; deck?: 'chance' | 'chest'; got?: number; back?: number }
const FONT = 'system-ui, sans-serif', EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", system-ui';
const DECKS = { chance: { color: '#c2571a', sign: '?', name: 'Ereignis' }, chest: { color: '#1f6f8b', sign: '!', name: 'Gemeinschaft' } };
const drawn = new Map<string, THREE.Material>();

function painted(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.Material {
    let mat = drawn.get(key);
    if (!mat) {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        draw(c.getContext('2d')!);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
        drawn.set(key, mat);
    }
    return mat;
}

/** Text umbrechen und mittig um (x, y) setzen; wird kleiner, bis er in `maxH` passt */
function block(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, maxH: number, size: number, weight = 600): void {
    for (; size > 14; size -= 2) {
        g.font = `${weight} ${size}px ${FONT}`;
        const lines: string[] = [''];
        for (const word of text.split(' ')) {
            const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
            if (g.measureText(next).width > maxW && lines[lines.length - 1]) lines.push(word); else lines[lines.length - 1] = next;
        }
        const lh = size * 1.28;
        if (lines.length * lh > maxH || lines.some(l => g.measureText(l).width > maxW)) continue;
        lines.forEach((l, i) => g.fillText(l, x, y + (i - (lines.length - 1) / 2) * lh));
        return;
    }
}

function mortgaged(key: string, c: CardText): THREE.Material {
    return painted(key, 360, 560, g => {
        g.fillStyle = '#a32118'; g.fillRect(0, 0, 360, 560);
        g.lineWidth = 8; g.strokeStyle = '#f6ddc8'; g.strokeRect(20, 20, 320, 520);
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff3e4';
        block(g, 'HYPOTHEK', 180, 92, 290, 80, 52, 800);
        block(g, c.title, 180, 200, 290, 110, 42, 700);
        g.globalAlpha = 0.85;
        block(g, 'Keine Miete, bis sie ausgelöst ist', 180, 312, 280, 90, 28, 500);
        g.globalAlpha = 1;
        block(g, `Bekommen: ${c.got} M`, 180, 418, 290, 44, 30, 600);
        block(g, `Auslösen: ${c.back} M`, 180, 472, 290, 50, 36, 800);
    });
}

/** Quer liegende Karte (Stapel in der Brettmitte) */
export const EVENT_W = 1.5, EVENT_D = 1.0;
const eventGeo = new THREE.BoxGeometry(EVENT_W, CARD_T, EVENT_D);

function eventCard(deck: 'chance' | 'chest', key: string | null, c: CardText | undefined): THREE.Object3D {
    const d = DECKS[deck];
    const reverse = painted(`${deck}-back`, 768, 512, g => {
        g.fillStyle = d.color; g.fillRect(0, 0, 768, 512);
        g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 14;
        for (let k = -512; k < 768; k += 56) { g.beginPath(); g.moveTo(k, 512); g.lineTo(k + 512, 0); g.stroke(); }
        g.beginPath(); g.arc(384, 236, 132, 0, Math.PI * 2); g.fillStyle = '#fdf6e6'; g.fill();
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = d.color;
        g.font = `800 190px ${FONT}`; g.fillText(d.sign, 384, 246);
        g.fillStyle = '#fdf6e6'; g.font = `800 52px ${FONT}`; g.fillText(d.name.toUpperCase(), 384, 440);
    });
    const front = !c || !key ? reverse : painted(key, 960, 640, g => {
        g.fillStyle = '#fdf6e6'; g.fillRect(0, 0, 960, 640);
        g.fillStyle = d.color; g.fillRect(0, 0, 960, 112);
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fdf6e6';
        g.font = `800 56px ${FONT}`; g.fillText(d.name, 480, 60);
        g.font = `150px ${EMOJI}`; g.fillStyle = '#2b1c10'; g.fillText(c.icon ?? '', 142, 382);
        block(g, c.text ?? '', 592, 376, 660, 470, 76, 650);
        g.lineWidth = 10; g.strokeStyle = d.color; g.strokeRect(5, 5, 950, 630);
    });
    const m = new THREE.Mesh(eventGeo, [edge, edge, front, reverse, edge, edge]);
    m.position.y = CARD_T / 2;
    m.castShadow = m.receiveShadow = true;
    const g = new THREE.Group();
    g.add(m);
    g.userData.card = { w: EVENT_W, h: EVENT_D };
    return g;
}

// ---------- Häuser und Hotels ----------
function hut(w: number, d: number, wall: number, roof: number): THREE.BufferGeometry {
    const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(d / 2, wall),
        new THREE.Vector2(0, wall + roof), new THREE.Vector2(-d / 2, wall)]);
    const geo = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
    geo.translate(0, 0.006, -w / 2);
    geo.rotateY(Math.PI / 2);
    return geo;
}
const houseGeo = hut(0.12, 0.14, 0.085, 0.07), hotelGeo = hut(0.21, 0.17, 0.15, 0.08);
const houseMat = new THREE.MeshStandardMaterial({ color: 0x2f9e55, roughness: 0.38 });
const hotelMat = new THREE.MeshStandardMaterial({ color: 0xc22f27, roughness: 0.38 });

function building(hotel: boolean): THREE.Object3D {
    const m = new THREE.Mesh(hotel ? hotelGeo : houseGeo, hotel ? hotelMat : houseMat);
    m.castShadow = m.receiveShadow = true;
    const g = new THREE.Group();
    g.add(m);
    g.userData.hit = { r: 0.17, h: 0.3 };
    return g;
}

const models = new Map<string, Promise<THREE.BufferGeometry>>();
function model(name: string): Promise<THREE.BufferGeometry> {
    let p = models.get(name);
    if (!p) {
        p = new OBJLoader().loadAsync(`${MATERIAL}/models/token_${name}.obj`).then(o => {
            let geo: THREE.BufferGeometry | null = null;
            o.traverse(c => { geo ??= (c as THREE.Mesh).geometry ?? null; });
            const g = geo! as THREE.BufferGeometry;
            g.computeBoundingBox();
            const b = g.boundingBox!, size = b.getSize(new THREE.Vector3());
            g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
            const k = 0.62 / Math.max(size.x, size.y, size.z);
            g.scale(k, k, k);
            return g;
        });
        models.set(name, p);
    }
    return p;
}

const metal = new THREE.MeshStandardMaterial({ color: 0xd9dce2, metalness: 0.85, roughness: 0.32, envMapIntensity: 3.2 });
const footGeo = new THREE.CylinderGeometry(0.21, 0.23, 0.05, 40);

function token(name: string, color: string): THREE.Object3D {
    const g = new THREE.Group();
    const foot = new THREE.Mesh(footGeo, new THREE.MeshStandardMaterial({ color, roughness: 0.45 }));
    foot.position.y = 0.025;
    foot.castShadow = foot.receiveShadow = true;
    g.add(foot);
    model(name).then(geo => {
        const m = new THREE.Mesh(geo, metal);
        m.position.y = 0.05;
        m.rotation.y = -Math.PI / 2;                 // Modelle schauen nach +z, gelaufen wird auf dem Feld nach links
        m.castShadow = true;
        m.userData.pieceId = g.userData.pieceId;
        g.add(m);
        redraw();
    }).catch(() => undefined);                       // ohne Modell bleibt der farbige Sockel
    return g;
}

export function createPiece(id: string, spec: PieceSpec, layout: Layout, show: string | null = null): THREE.Object3D {
    const catalog = (layout as Layout & { cards: Record<string, CardText> }).cards;
    if (spec.kind === 'house' || spec.kind === 'hotel') return building(spec.kind === 'hotel');
    if (id.startsWith('chance') || id.startsWith('chest')) return eventCard(id.startsWith('chance') ? 'chance' : 'chest', show, show ? catalog[show] : undefined);
    return spec.kind === 'card' ? deed(Number(id.slice(4)), show, catalog) : token((spec as PieceSpec & { model: string }).model, spec.color ?? '#999');
}
