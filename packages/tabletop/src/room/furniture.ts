/** Echte Möbel am Tisch (werfen und empfangen Schatten): Tischgestell und Stühle. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLOOR_Y } from './room';

const place = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0) => {
    if (rx) g.rotateX(rx);
    const out = g.translate(x, y, z);
    return out.index ? out.toNonIndexed() : out;
};

/** Beine und Zarge unter der Platte (Kantenlänge `size`, Unterkante der Platte bei `y`) */
export function createTableFrame(size: number, y: number, material: THREE.Material): THREE.Mesh {
    const inset = size / 2 - 1.5, apron = 1.7, legH = y - FLOOR_Y, parts: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
        parts.push(place(new THREE.BoxGeometry(inset * 2, apron, 0.4), 0, y - apron / 2, sx * inset));
        parts.push(place(new THREE.BoxGeometry(0.4, apron, inset * 2), sx * inset, y - apron / 2, 0));
        for (const sz of [-1, 1]) {
            parts.push(place(new RoundedBoxGeometry(1.35, 3, 1.35, 2, 0.12), sx * inset, y - 1.5, sz * inset));
            const leg = new THREE.LatheGeometry([[0.4, 0], [0.5, 0.4], [0.42, 0.8], [0.62, legH * 0.55], [0.5, legH * 0.68], [0.72, legH * 0.74], [0.55, legH * 0.78], [0.6, legH - 2.9]]
                .map(p => new THREE.Vector2(p[0], p[1])), 20);
            parts.push(place(leg, sx * inset, FLOOR_Y, sz * inset));
        }
    }
    const mesh = new THREE.Mesh(mergeGeometries(parts)!, material);
    mesh.receiveShadow = true;
    return mesh;
}

/** Stuhl mit Sprossenlehne; Ursprung = Mitte der Sitzfläche am Boden, Lehne bei +z */
function chairGeometry(w: number): { wood: THREE.BufferGeometry; seat: THREE.BufferGeometry; back: number } {
    const d = 6.6, seatY = 8.1, top = 17.6, x = w / 2 - 0.4, tilt = 0.12, wood: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
        wood.push(place(new THREE.CylinderGeometry(0.38, 0.28, seatY, 10), s * x, seatY / 2, -d / 2 + 0.5));
        wood.push(place(new RoundedBoxGeometry(0.72, seatY + 0.6, 0.72, 2, 0.15), s * x, seatY / 2, d / 2 - 0.4));
        // Lehnenpfosten, leicht nach hinten geneigt
        const h = top - seatY;
        wood.push(place(new RoundedBoxGeometry(0.72, h, 0.68, 2, 0.18), s * x, seatY + h / 2, d / 2 - 0.4 + Math.sin(tilt) * h / 2, tilt));
        wood.push(place(new THREE.BoxGeometry(0.3, 0.5, d - 1), s * x, 3.2, 0));
    }
    const at = (y: number) => d / 2 - 0.4 + Math.sin(tilt) * (y - seatY);
    wood.push(place(new THREE.BoxGeometry(w - 1, 0.5, 0.3), 0, 4, -d / 2 + 0.5));
    wood.push(place(new RoundedBoxGeometry(w, 0.7, d, 2, 0.2), 0, seatY, 0));
    // gewölbtes Kopfstück, Querleiste, Sprossen
    const head = new RoundedBoxGeometry(w + 0.5, 2.2, 0.62, 4, 0.28), p = head.attributes.position;
    for (let i = 0; i < p.count; i++) {
        const k = p.getX(i) / (w / 2);
        p.setY(i, p.getY(i) + (p.getY(i) > 0 ? (1 - k * k) * 0.55 : 0));
    }
    head.computeVertexNormals();
    wood.push(place(head, 0, top - 0.5, at(top - 0.5), tilt));
    wood.push(place(new THREE.BoxGeometry(w - 1, 0.6, 0.4), 0, seatY + 1.8, at(seatY + 1.8), tilt));
    const n = Math.max(3, Math.round((w - 1.4) / 1.15));
    for (let i = 0; i < n; i++) {
        const h = top - 1.4 - (seatY + 1.8), y = seatY + 1.8 + h / 2;
        wood.push(place(new RoundedBoxGeometry(0.42, h, 0.26, 1, 0.08), (i - (n - 1) / 2) * ((w - 1.6) / n), y, at(y), tilt));
    }
    return { wood: mergeGeometries(wood)!, seat: place(new RoundedBoxGeometry(w - 0.5, 1, d - 0.7, 4, 0.45), 0, seatY + 0.7, -0.05), back: at(top) };
}

interface Chair { group: THREE.Group; mats: THREE.MeshStandardMaterial[]; out: THREE.Vector3; edge: number; tip: THREE.Vector3; opacity: number }

/**
 * Stühle an den Plätzen. Steht einer zwischen Kamera und Tischplatte (meist der eigene), wird er ausgeblendet –
 * niemand soll an einer Lehne vorbeischauen müssen.
 */
export class Chairs {
    readonly group = new THREE.Group();
    private list: Chair[] = [];

    constructor(private grain: THREE.Texture, private tableSize: number) {
        this.group.name = 'stuehle';
    }

    /** Neu stellen: Winkel der Plätze (Bogenmaß, 0 = unten/+z, wie TableScene.seatAngle) */
    set(angles: number[]): void {
        this.clear();
        const w = angles.length > 4 ? 5.2 : angles.length > 2 && angles.some(a => Math.abs(Math.sin(2 * a)) > 0.1) ? 5.2 : 6.6;
        const geo = chairGeometry(w), half = this.tableSize / 2;
        for (const a of angles) {
            const dir = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
            // Gerade an die nächste Tischkante stellen; nur an den Ecken schräg
            const quarter = Math.round(a / (Math.PI / 2)) * (Math.PI / 2), corner = Math.abs(a - quarter) > THREE.MathUtils.degToRad(40);
            const face = corner ? a : quarter;
            const out = new THREE.Vector3(-Math.sin(face), 0, Math.cos(face));
            const edge = corner ? half * 1.33 : half;
            const pos = corner ? out.clone().multiplyScalar(edge + 1) : dir.clone().multiplyScalar((half + 1) / Math.max(1e-3, dir.dot(out)));
            const chair = new THREE.Group();
            const mat = (color: string, roughness: number, map: THREE.Texture | null) =>
                new THREE.MeshStandardMaterial({ color, roughness, map, metalness: 0 });
            const mats = [mat('#a27350', 0.55, this.grain), mat('#7c9484', 0.9, null)];
            [geo.wood, geo.seat].forEach((g, i) => {
                const m = new THREE.Mesh(g, mats[i]);
                m.castShadow = m.receiveShadow = true;
                chair.add(m);
            });
            chair.position.copy(pos).setY(FLOOR_Y);
            chair.rotation.y = -face;
            this.group.add(chair);
            this.list.push({ group: chair, mats, out, edge, opacity: 1, tip: pos.clone().addScaledVector(out, geo.back).setY(FLOOR_Y + 17.9) });
        }
    }

    /** Vor jedem Bild: Stühle, die von hier aus die Platte verdecken würden, werden durchsichtig. */
    update(camera: THREE.Vector3, own: number): void {
        for (const [seat, c] of this.list.entries()) {
            // Wo trifft der Blick über die Lehne die Tischebene? Innerhalb der Kante = verdeckt etwas
            const behind = camera.dot(c.out) - c.tip.dot(c.out);
            let o = 1;
            if (behind > -2) {
                const drop = camera.y - c.tip.y;
                const hit = drop > 0.1 ? c.tip.dot(c.out) - behind * c.tip.y / drop : -Infinity;
                o = THREE.MathUtils.smoothstep(hit, c.edge - 0.2, c.edge + 1);
            }
            // Auf dem eigenen Stuhl sitzt man: von dieser Seite aus nie zu sehen
            if (seat === own) o *= 1 - THREE.MathUtils.smoothstep(camera.dot(c.out) / camera.length(), 0.1, 0.3);
            if (Math.abs(o - c.opacity) < 0.005) continue;
            c.opacity = o;
            c.group.visible = o > 0.01;
            for (const m of c.mats) {
                if (m.transparent !== o < 1) { m.transparent = o < 1; m.needsUpdate = true; }
                m.opacity = o;
            }
        }
    }

    private clear(): void {
        const geos = new Set<THREE.BufferGeometry>();
        for (const c of this.list) {
            this.group.remove(c.group);
            for (const m of c.group.children as THREE.Mesh[]) geos.add(m.geometry);
            for (const m of c.mats) m.dispose();
        }
        for (const g of geos) g.dispose();
        this.list = [];
    }

    dispose(): void {
        this.clear();
    }
}
