/** Urkunden (Bild auf Karton) und Spielfiguren (Metallmodelle auf farbigem Sockel). */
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

function deed(sq: number): THREE.Object3D {
    back ??= new THREE.MeshStandardMaterial({ map: texture('cards/hypothek_rueckseite.png'), roughness: 0.6 });
    const front = new THREE.MeshStandardMaterial({ map: texture(`cards/${DEED[sq]}.png`), roughness: 0.6 });
    const m = new THREE.Mesh(cardGeo, [edge, edge, front, back, edge, edge]);
    m.position.y = CARD_T / 2;
    m.castShadow = m.receiveShadow = true;
    const g = new THREE.Group();
    g.add(m);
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

export function createPiece(id: string, spec: PieceSpec, _layout: Layout): THREE.Object3D {
    return spec.kind === 'card' ? deed(Number(id.slice(4))) : token((spec as PieceSpec & { model: string }).model, spec.color ?? '#999');
}
