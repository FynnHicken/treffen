/**
 * Brett „Aale und Rolltreppen“: bedruckter Karton unter Wasser – 100 Felder in Schlangenlinie, Rolltreppen (hoch)
 * und Aale (runter) selbst gezeichnet auf Canvas. Felder, Rolltreppen und Aale kommen aus dem Server-Layout
 * (games/aale/server/layout.py: board.escalators / board.eels als [von, nach]).
 */
import * as THREE from 'three';
import { seededRandom, type Layout } from '@treffen/tabletop';

export const BOARD_THICKNESS = 0.12;

export function createBoard(layout: Layout, anisotropy: number, hiRes: boolean): THREE.Group {
    const b = layout.board!;
    const w = (b.w as number) ?? b.size, d = (b.d as number) ?? b.size;
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, BOARD_THICKNESS, d),
        new THREE.MeshStandardMaterial({ color: 0x123a52, roughness: 0.85 }));
    body.position.y = BOARD_THICKNESS / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const tex = new THREE.CanvasTexture(drawBoard(layout, w, d, hiRes ? 2048 : 1536));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
        new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.4 }));
    top.rotation.x = -Math.PI / 2;
    top.position.y = BOARD_THICKNESS + 0.0005;
    top.receiveShadow = true;
    group.add(top);
    return group;
}

type P = { x: number; y: number };

function drawBoard(layout: Layout, w: number, d: number, px: number): HTMLCanvasElement {
    const k = px / Math.max(w, d);
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * k);
    cv.height = Math.round(d * k);
    const c = cv.getContext('2d')!;
    const S = (layout.board?.spacing ?? 0.8) * k;
    const pal = layout.palette ?? {};
    const at = (id: string): P => {
        const f = layout.fields[id];
        return { x: (f.x + w / 2) * k, y: (f.z + d / 2) * k };
    };

    // Meer: Verlauf von hell (vorn) nach tief (hinten), Lichtflecken, Blasen
    const sea = c.createLinearGradient(0, cv.height, 0, 0);
    sea.addColorStop(0, '#5fc3d6');
    sea.addColorStop(1, '#1d5f86');
    c.fillStyle = sea;
    c.fillRect(0, 0, cv.width, cv.height);
    const rnd = seededRandom(7);
    for (let i = 0; i < 40; i++) {
        const x = rnd() * cv.width, y = rnd() * cv.height, r = (0.2 + rnd() * 0.6) * S;
        c.beginPath();
        c.arc(x, y, r * 0.18, 0, Math.PI * 2);
        c.strokeStyle = 'rgba(255,255,255,0.35)';
        c.lineWidth = Math.max(1, S * 0.02);
        c.stroke();
    }

    // Felder
    const font = (sz: number) => `700 ${Math.round(sz)}px system-ui, "Segoe UI", sans-serif`;
    for (let n = 1; n <= 100; n++) {
        const p = at(`f${n}`);
        const col = pal[layout.fields[`f${n}`].color ?? ''] ?? '#eee';
        c.fillStyle = col;
        c.fillRect(p.x - S / 2, p.y - S / 2, S, S);
        c.strokeStyle = 'rgba(10,40,60,0.55)';
        c.lineWidth = Math.max(1, S * 0.02);
        c.strokeRect(p.x - S / 2, p.y - S / 2, S, S);
        c.fillStyle = 'rgba(15,45,65,0.75)';
        c.font = font(S * 0.24);
        c.textAlign = 'left';
        c.textBaseline = 'top';
        c.fillText(String(n), p.x - S * 0.44, p.y - S * 0.44);
    }
    // Ziel (100) und Start hervorheben
    const g = at('f100');
    c.fillStyle = 'rgba(255,215,90,0.85)';
    c.fillRect(g.x - S / 2, g.y - S / 2, S, S);
    c.font = font(S * 0.45);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('🏁', g.x, g.y + S * 0.08);
    const s = at('start');
    c.beginPath();
    c.ellipse(s.x, s.y, S * 0.62, S * 0.55, 0, 0, Math.PI * 2);
    c.fillStyle = '#f0d9a0';
    c.fill();
    c.strokeStyle = 'rgba(120,80,30,0.6)';
    c.lineWidth = Math.max(1.5, S * 0.03);
    c.stroke();
    c.fillStyle = 'rgba(90,60,20,0.8)';
    c.font = font(S * 0.2);
    c.fillText('START', s.x, s.y + S * 0.4);

    // Grenze ums Raster
    const a = at('f1'), z = at('f91');
    c.strokeStyle = 'rgba(8,30,45,0.9)';
    c.lineWidth = Math.max(2, S * 0.05);
    c.strokeRect(a.x - S / 2, z.y - S / 2, S * 10, a.y - z.y + S);

    const pairs = (key: string) => ((layout.board?.[key] as [number, number][] | undefined) ?? []);
    for (const [from, to] of pairs('escalators')) drawEscalator(c, at(`f${from}`), at(`f${to}`), S);
    for (const [from, to] of pairs('eels')) drawEel(c, at(`f${from}`), at(`f${to}`), S, from);
    return cv;
}

/** Rolltreppe: zwei Handläufe, Stufen dazwischen, Pfeil nach oben. */
function drawEscalator(c: CanvasRenderingContext2D, lo: P, hi: P, S: number): void {
    const dx = hi.x - lo.x, dy = hi.y - lo.y, len = Math.hypot(dx, dy);
    c.save();
    c.translate(lo.x, lo.y);
    c.rotate(Math.atan2(dy, dx));
    const half = S * 0.2;
    c.fillStyle = 'rgba(70,80,92,0.9)';
    c.fillRect(0, -half, len, half * 2);
    // Stufen
    c.strokeStyle = 'rgba(200,210,220,0.95)';
    c.lineWidth = Math.max(1, S * 0.03);
    for (let t = S * 0.18; t < len - S * 0.1; t += S * 0.16) {
        c.beginPath(); c.moveTo(t, -half * 0.8); c.lineTo(t, half * 0.8); c.stroke();
    }
    // Handläufe (schwarzer Gummi)
    c.strokeStyle = '#1a1a1a';
    c.lineWidth = Math.max(2, S * 0.07);
    c.lineCap = 'round';
    for (const sgn of [-1, 1]) {
        c.beginPath(); c.moveTo(0, sgn * half); c.lineTo(len, sgn * half); c.stroke();
    }
    // Pfeil am oberen Ende
    c.fillStyle = '#ffd23f';
    c.beginPath();
    c.moveTo(len + S * 0.05, 0);
    c.lineTo(len - S * 0.22, -half * 1.15);
    c.lineTo(len - S * 0.22, half * 1.15);
    c.closePath();
    c.fill();
    c.restore();
}

/** Aal: gewellter Körper vom Kopf (Startfeld) zum Schwanz, Flossensaum, Augen und kleine Blitze. */
function drawEel(c: CanvasRenderingContext2D, head: P, tail: P, S: number, seed: number): void {
    const dx = tail.x - head.x, dy = tail.y - head.y, len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    const waves = Math.max(1.5, len / (S * 1.6));
    const amp = S * 0.32;
    const N = 80;
    const pt = (t: number, off = 0): P => {
        const wv = Math.sin(t * waves * Math.PI * 2) * amp * Math.sin(Math.PI * Math.min(1, t * 1.4));
        return { x: head.x + dx * t + nx * (wv + off), y: head.y + dy * t + ny * (wv + off) };
    };
    const width = (t: number) => S * (0.16 * (1 - t) + 0.03);
    const hue = ['#3f7d3a', '#5b6b2e', '#2f6b5e'][seed % 3];
    // Körper als Fläche
    c.beginPath();
    for (let i = 0; i <= N; i++) { const t = i / N, p = pt(t, width(t)); i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }
    for (let i = N; i >= 0; i--) { const t = i / N, p = pt(t, -width(t)); c.lineTo(p.x, p.y); }
    c.closePath();
    c.fillStyle = hue;
    c.fill();
    c.strokeStyle = 'rgba(10,30,10,0.8)';
    c.lineWidth = Math.max(1.5, S * 0.025);
    c.stroke();
    // Bauchstreifen
    c.beginPath();
    for (let i = 4; i <= N - 4; i++) { const p = pt(i / N, -width(i / N) * 0.45); i > 4 ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }
    c.strokeStyle = 'rgba(230,220,120,0.7)';
    c.lineWidth = Math.max(1, S * 0.04);
    c.stroke();
    // Kopf
    const h = pt(0);
    c.beginPath();
    c.ellipse(h.x, h.y, S * 0.24, S * 0.19, Math.atan2(dy, dx), 0, Math.PI * 2);
    c.fillStyle = hue;
    c.fill();
    c.stroke();
    for (const sgn of [-1, 1]) {
        const ex = h.x + nx * sgn * S * 0.09 - (dx / len) * S * 0.05, ey = h.y + ny * sgn * S * 0.09 - (dy / len) * S * 0.05;
        c.beginPath(); c.arc(ex, ey, S * 0.055, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill();
        c.beginPath(); c.arc(ex, ey, S * 0.028, 0, Math.PI * 2); c.fillStyle = '#111'; c.fill();
    }
    // Blitze neben dem Kopf
    c.strokeStyle = '#ffe14d';
    c.lineWidth = Math.max(1.5, S * 0.035);
    for (const sgn of [-1, 1]) {
        const bx = h.x + nx * sgn * S * 0.34, by = h.y + ny * sgn * S * 0.34;
        c.beginPath();
        c.moveTo(bx - S * 0.06, by - S * 0.1); c.lineTo(bx + S * 0.03, by - S * 0.01);
        c.lineTo(bx - S * 0.03, by + S * 0.01); c.lineTo(bx + S * 0.06, by + S * 0.1);
        c.stroke();
    }
}
