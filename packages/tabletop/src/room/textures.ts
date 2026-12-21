/** Gemalte Oberflächen für das Spielezimmer – alles selbst erzeugt (keine fremden Bilder, keine Lizenzfragen). */
import * as THREE from 'three';
import { seededRandom } from '../engine/materials';

type Ctx = CanvasRenderingContext2D;

function paint(w: number, h: number, draw: (c: Ctx, w: number, h: number) => void, scale = 1): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
    const c = cv.getContext('2d')!;
    c.scale(cv.width / w, cv.height / h);
    draw(c, w, h);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
}

/** Maserung entlang y in fast Weiß – die Holzfarbe kommt aus den Eckpunkten. Kachelt nahtlos. */
function grain(c: Ctx, x0: number, w: number, h: number, rnd: () => number, lines: number, strength = 1): void {
    c.save();
    c.beginPath(); c.rect(x0, 0, w, h); c.clip();
    for (let i = 0; i < lines; i++) {
        const bx = x0 + rnd() * w, amp = 1 + rnd() * 5, k = 1 + Math.floor(rnd() * 3), ph = rnd() * 7;
        c.strokeStyle = rnd() < 0.7 ? `rgba(45,30,18,${(0.05 + rnd() * 0.17) * strength})` : `rgba(255,240,215,${0.1 * strength})`;
        c.lineWidth = 0.5 + rnd() * 2.4;
        for (const off of [-w, 0, w]) {
            c.beginPath();
            for (let y = 0; y <= h; y += 8) {
                const a = (y / h) * Math.PI * 2;
                c.lineTo(bx + off + Math.sin(a * k + ph) * amp + Math.sin(a * (k + 2) + ph * 2) * amp * 0.4, y);
            }
            c.stroke();
        }
    }
    c.restore();
}

export function grainTexture(scale: number): THREE.CanvasTexture {
    return paint(512, 512, (c, w, h) => {
        c.fillStyle = '#e9e2da'; c.fillRect(0, 0, w, h);
        grain(c, 0, w, h, seededRandom(11), 150);
    }, scale);
}

/** Dielenboden: versetzte Bretter, jede etwas anders getönt */
export function floorTexture(scale: number): THREE.CanvasTexture {
    const rnd = seededRandom(23);
    return paint(1024, 1024, (c, w, h) => {
        const n = 8, pw = w / n;
        for (let p = 0; p < n; p++) {
            const x = p * pw, cut = rnd() * h;
            for (const [y0, len] of [[cut, h * 0.52], [cut + h * 0.52, h * 0.48]]) {
                const l = 60 + rnd() * 16, tone = `hsl(${28 + rnd() * 6},${26 + rnd() * 8}%,${l}%)`;
                for (const off of [0, -h]) {
                    c.fillStyle = tone; c.fillRect(x, y0 + off, pw, len);
                    c.fillStyle = 'rgba(35,20,10,.6)'; c.fillRect(x, y0 + off, pw, 2.5);
                }
            }
            grain(c, x, pw, h, rnd, 34, 1.3);
            c.fillStyle = 'rgba(35,20,10,.65)'; c.fillRect(x, 0, 2.5, h);
            c.fillStyle = 'rgba(255,235,200,.16)'; c.fillRect(x + 3, 0, 1.5, h);
        }
    }, scale);
}

/** Tapete: ruhiges Rankenmuster Ton in Ton */
export function wallpaperTexture(scale: number): THREE.CanvasTexture {
    return paint(256, 256, (c, w, h) => {
        c.fillStyle = '#d6d6d6'; c.fillRect(0, 0, w, h);
        const motif = (x: number, y: number) => {
            c.save(); c.translate(x, y);
            c.fillStyle = 'rgba(255,255,255,.3)';
            for (const s of [-1, 1]) for (const [oy, len, a] of [[-20, 40, 0.5], [6, 48, 0.8], [30, 30, 1.2]]) {
                c.save(); c.translate(0, oy); c.scale(s, 1); c.rotate(a);
                c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(12, -len * 0.55, 0, -len); c.quadraticCurveTo(-10, -len * 0.5, 0, 0); c.fill();
                c.restore();
            }
            c.beginPath(); c.moveTo(0, 48); c.quadraticCurveTo(10, 10, 0, -62); c.quadraticCurveTo(-10, 10, 0, 48); c.fill();
            c.restore();
        };
        for (const [x, y] of [[64, 64], [192, 192], [64, 320], [192, -64]]) motif(x, y);
    }, scale);
}

/** Teppich mit Bordüren und Medaillon */
export function rugTexture(scale: number): THREE.CanvasTexture {
    const rnd = seededRandom(5);
    const t = paint(1024, 800, (c, w, h) => {
        const frame = (i: number, col: string) => { c.fillStyle = col; c.fillRect(i, i, w - 2 * i, h - 2 * i); };
        frame(0, '#b5a27c'); frame(12, '#452a28'); frame(22, '#333f4a'); frame(98, '#b09a70'); frame(104, '#452a28'); frame(114, '#6d3a36');
        const flower = (x: number, y: number, r: number, a: string, b: string) => {
            for (let i = 0; i < 8; i++) {
                const q = (i / 8) * Math.PI * 2;
                c.fillStyle = i % 2 ? a : b;
                c.beginPath(); c.ellipse(x + Math.cos(q) * r * 0.6, y + Math.sin(q) * r * 0.6, r * 0.42, r * 0.2, q, 0, 7); c.fill();
            }
            c.fillStyle = '#c2b08a'; c.beginPath(); c.arc(x, y, r * 0.24, 0, 7); c.fill();
        };
        // Bordüre
        const nx = 21, ny = 16;
        for (let i = 0; i <= nx; i++) for (const y of [61, h - 61]) flower(61 + (i * (w - 122)) / nx, y, i % 2 ? 15 : 21, '#a5855c', '#8a5148');
        for (let i = 1; i < ny; i++) for (const x of [61, w - 61]) flower(x, 61 + (i * (h - 122)) / ny, i % 2 ? 15 : 21, '#a5855c', '#8a5148');
        // Streublüten
        for (let y = 0; y < 13; y++) for (let x = 0; x < 19; x++) {
            flower(152 + x * 40, 152 + y * 41.3, (x + y) % 2 ? 7 : 12, '#9c8258', '#475866');
        }
        // Ecken und Medaillon
        const diamond = (x: number, y: number, rx: number, ry: number, col: string) => {
            c.fillStyle = col; c.beginPath();
            for (let i = 0; i <= 96; i++) {
                const q = (i / 96) * Math.PI * 2, k = 1 + 0.07 * Math.cos(q * 16);
                c.lineTo(x + Math.cos(q) * rx * k, y + Math.sin(q) * ry * k);
            }
            c.fill();
        };
        c.save(); c.beginPath(); c.rect(116, 116, w - 232, h - 232); c.clip();
        for (const [x, y] of [[116, 116], [w - 116, 116], [116, h - 116], [w - 116, h - 116]]) {
            diamond(x, y, 178, 150, '#b09a70'); diamond(x, y, 168, 140, '#333f4a'); flower(x + (x < w / 2 ? 62 : -62), y + (y < h / 2 ? 52 : -52), 38, '#a5855c', '#8a5148');
        }
        c.restore();
        diamond(w / 2, h / 2, 250, 190, '#b09a70'); diamond(w / 2, h / 2, 238, 179, '#333f4a');
        diamond(w / 2, h / 2, 170, 125, '#a5855c'); diamond(w / 2, h / 2, 160, 116, '#5f3431');
        flower(w / 2, h / 2, 82, '#b09a70', '#475866');
        // Gewebe
        for (let y = 0; y < h; y += 3) { c.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.12})`; c.fillRect(0, y, w, 1.2); }
        for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '255,235,200' : '20,8,4'},.09)`; c.fillRect(rnd() * w, rnd() * h, 7, 2); }
    }, scale);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
}

export const SPINES = 32;
/** 32 Buchrücken nebeneinander, hell – die Farbe kommt aus den Eckpunkten; Gold ist aufgemalt */
export function spineTexture(scale: number): THREE.CanvasTexture {
    const rnd = seededRandom(31);
    return paint(1024, 256, (c, w, h) => {
        const pw = w / SPINES;
        for (let i = 0; i < SPINES; i++) {
            const x = i * pw;
            // runder Rücken: Ränder dunkler
            const g = c.createLinearGradient(x, 0, x + pw, 0);
            g.addColorStop(0, '#6a6a6a'); g.addColorStop(0.3, '#f4f4f4'); g.addColorStop(0.65, '#e2e2e2'); g.addColorStop(1, '#5c5c5c');
            c.fillStyle = g; c.fillRect(x, 0, pw, h);
            const deco = rnd() < 0.72 ? '#ffe3a0' : '#4a4a4a';
            c.fillStyle = deco;
            const style = i % 5;
            if (style < 3) for (const y of [0.08, 0.12, 0.8, 0.9]) c.fillRect(x + 2, h * y, pw - 4, y === 0.12 ? 2 : 4);
            if (style === 1) for (let k = 0; k < 4; k++) { c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(x, h * (0.2 + k * 0.17), pw, 5); c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(x, h * (0.2 + k * 0.17) - 3, pw, 3); }
            if (style === 2 || style === 4) { c.fillStyle = 'rgba(25,20,18,.75)'; c.fillRect(x + 3, h * 0.2, pw - 6, h * 0.24); }
            // Titel als Striche (hochkant)
            c.fillStyle = style === 1 ? deco : '#ffe9b8';
            const len = 0.12 + rnd() * 0.1;
            c.fillRect(x + pw * 0.38, h * 0.23, 3, h * len); c.fillRect(x + pw * 0.56, h * 0.25, 2.5, h * len * 0.7);
            c.fillStyle = 'rgba(0,0,0,.16)';
            for (let k = 0; k < 8; k++) c.fillRect(x + rnd() * pw, rnd() * h, 1, 8 + rnd() * 20);
        }
    }, scale);
}

export const BOXES = 12;
/** 12 Spieleschachteln von der Seite (4 × 3), erfundene Muster ohne Markennamen */
export function gameBoxTexture(scale: number): THREE.CanvasTexture {
    const rnd = seededRandom(44);
    const cols = ['#b5382f', '#2c6e8f', '#e0a63a', '#3f7d4e', '#7b3f73', '#d9773a', '#27405e', '#c9b48a', '#8f2f45', '#4f8a86', '#e6d8b8', '#5b4a8a'];
    return paint(1024, 384, (c, w, h) => {
        const bw = w / 4, bh = h / 3;
        for (let i = 0; i < BOXES; i++) {
            const x = (i % 4) * bw, y = Math.floor(i / 4) * bh, light = i === 7 || i === 10 || i === 2;
            c.save(); c.beginPath(); c.rect(x, y, bw, bh); c.clip();
            c.fillStyle = cols[i]; c.fillRect(x, y, bw, bh);
            c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(x, y, bw, 6);
            c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(x, y + bh * 0.62, bw, 3); c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(x, y + bh * 0.62, bw, bh);
            const ink = light ? '#3a2418' : '#fbeecb', acc = cols[(i + 5) % 12];
            // Zeichen links
            c.translate(x + 40, y + bh * 0.42); c.fillStyle = acc; c.strokeStyle = ink; c.lineWidth = 4;
            c.beginPath();
            if (i % 4 === 0) c.arc(0, 0, 22, 0, 7);
            else if (i % 4 === 1) c.rect(-20, -20, 40, 40);
            else if (i % 4 === 2) for (let k = 0; k < 6; k++) c.lineTo(Math.cos(k * 1.047) * 25, Math.sin(k * 1.047) * 25);
            else for (let k = 0; k < 10; k++) { const r = k % 2 ? 11 : 26; c.lineTo(Math.sin(k * 0.628) * r, -Math.cos(k * 0.628) * r); }
            c.closePath(); c.fill(); c.stroke();
            // „Titel“ als Klötzchen in Buchstabengröße
            c.fillStyle = ink;
            let tx = 42;
            for (let k = 0; k < 5 + (i % 3) && tx < bw - 70; k++) { const lw = 10 + rnd() * 9; c.fillRect(tx, -15, lw, 28); tx += lw + 5; }
            c.globalAlpha = 0.6; c.fillRect(42, 22, 70 + rnd() * 50, 4);
            c.restore();
        }
    }, scale);
}

/** Vier Bilder für die Wände (2 × 2): Berge, Schiff, Wald, Stillleben */
export function pictureTexture(scale: number): THREE.CanvasTexture {
    const rnd = seededRandom(77);
    return paint(1024, 768, (c, w, h) => {
        const W = w / 2, H = h / 2;
        const scene = (ix: number, iy: number, draw: () => void) => {
            c.save(); c.beginPath(); c.rect(ix * W, iy * H, W, H); c.clip(); c.translate(ix * W, iy * H); draw();
            for (let i = 0; i < 700; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '255,230,180' : '30,15,8'},.05)`; c.fillRect(rnd() * W, rnd() * H, 14, 3); }
            const v = c.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.65);
            v.addColorStop(0, 'rgba(30,15,5,0)'); v.addColorStop(1, 'rgba(30,15,5,.5)'); c.fillStyle = v; c.fillRect(0, 0, W, H);
            c.restore();
        };
        const sky = (a: string, b: string) => { const g = c.createLinearGradient(0, 0, 0, H * 0.75); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, H); };
        const ridge = (y: number, amp: number, col: string, step: number) => {
            c.fillStyle = col; c.beginPath(); c.moveTo(0, H); let yy = y;
            for (let x = 0; x <= W + step; x += step) { yy = y - rnd() * amp; c.lineTo(x, yy); }
            c.lineTo(W, H); c.fill();
        };
        scene(0, 0, () => {
            sky('#6d86a0', '#f0c890');
            c.fillStyle = '#ffe9b5'; c.beginPath(); c.arc(W * 0.68, H * 0.42, 24, 0, 7); c.fill();
            ridge(H * 0.6, 130, '#7b8798', 62); ridge(H * 0.72, 90, '#56665f', 48); ridge(H * 0.84, 40, '#38462f', 30);
            c.fillStyle = '#c9b07a'; c.beginPath(); c.ellipse(W * 0.4, H * 0.97, 150, 24, 0, 0, 7); c.fill();
        });
        scene(1, 0, () => {
            sky('#4e6473', '#d8b98a');
            c.fillStyle = '#3b5a63'; c.fillRect(0, H * 0.68, W, H);
            for (let i = 0; i < 70; i++) { c.strokeStyle = `rgba(230,225,200,${rnd() * 0.4})`; c.lineWidth = 2; const x = rnd() * W, y = H * (0.7 + rnd() * 0.3); c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 15, y - 6, x + 32, y); c.stroke(); }
            c.fillStyle = '#4a2c1a'; c.beginPath(); c.moveTo(165, 262); c.lineTo(355, 254); c.lineTo(325, 300); c.lineTo(195, 300); c.fill();
            c.fillRect(214, 90, 6, 170); c.fillRect(286, 105, 6, 155);
            c.fillStyle = '#efe0bd';
            for (const [x, y, s] of [[217, 100, 1], [217, 165, 1.2], [289, 115, 0.85], [289, 172, 1.05]]) { c.beginPath(); c.moveTo(x - 38 * s, y); c.quadraticCurveTo(x + 8, y + 26, x - 42 * s, y + 56); c.lineTo(x + 36 * s, y + 56); c.quadraticCurveTo(x + 56 * s, y + 26, x + 34 * s, y); c.fill(); }
        });
        scene(0, 1, () => {
            sky('#8a9a78', '#e6d59a'); ridge(H * 0.75, 30, '#55683f', 40);
            for (let i = 0; i < 26; i++) {
                const x = rnd() * W, s = 0.5 + (i / 26) * 0.9, y = H * (0.68 + (i / 26) * 0.3);
                c.fillStyle = `hsl(${95 + rnd() * 30},28%,${34 - i * 0.7}%)`;
                for (let k = 0; k < 4; k++) { c.beginPath(); c.moveTo(x, y - (150 - k * 26) * s); c.lineTo(x - (18 + k * 11) * s, y - (90 - k * 30) * s); c.lineTo(x + (18 + k * 11) * s, y - (90 - k * 30) * s); c.fill(); }
            }
        });
        scene(1, 1, () => {
            sky('#3c2a20', '#6b4a32'); c.fillStyle = '#7a4a2a'; c.fillRect(0, H * 0.72, W, H);
            c.fillStyle = '#3f6f74'; c.beginPath(); c.ellipse(W * 0.38, H * 0.6, 48, 66, 0, 0, 7); c.fill(); c.fillRect(W * 0.38 - 18, H * 0.32, 36, 50);
            for (const [x, y, r, col] of [[290, 280, 32, '#c8452f'], [340, 292, 28, '#d9962f'], [250, 300, 27, '#9fae3f'], [390, 285, 30, '#b8392f']] as const) {
                c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.fillStyle = 'rgba(255,240,200,.4)'; c.beginPath(); c.arc(x - 9, y - 10, 7, 0, 7); c.fill();
            }
            for (let i = 0; i < 15; i++) { c.fillStyle = ['#e8c7b0', '#d8705a', '#f0dfb0'][i % 3]; c.beginPath(); c.arc(W * 0.38 + (rnd() - 0.5) * 130, 65 + rnd() * 70, 14, 0, 7); c.fill(); }
        });
    }, scale);
}

/** Blick aus dem Fenster: Abend, Hügel, ein Dorf mit Lichtern */
export function windowTexture(scale: number): THREE.CanvasTexture {
    const rnd = seededRandom(9);
    return paint(512, 512, (c, w, h) => {
        const g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#101d3c'); g.addColorStop(0.55, '#34486e'); g.addColorStop(0.75, '#8a6f80'); g.addColorStop(1, '#2a2a3a');
        c.fillStyle = g; c.fillRect(0, 0, w, h);
        for (let i = 0; i < 130; i++) { c.fillStyle = `rgba(255,250,230,${0.3 + rnd() * 0.7})`; const r = 0.6 + rnd() * 1.3; c.beginPath(); c.arc(rnd() * w, rnd() * h * 0.55, r, 0, 7); c.fill(); }
        const m = c.createRadialGradient(370, 120, 14, 370, 120, 100);
        m.addColorStop(0, 'rgba(255,248,220,.6)'); m.addColorStop(1, 'rgba(255,248,220,0)'); c.fillStyle = m; c.fillRect(0, 0, w, h);
        c.fillStyle = '#fff6dc'; c.beginPath(); c.arc(370, 120, 21, 0, 7); c.fill();
        for (const [y, a, col] of [[350, 34, '#2b3450'], [395, 26, '#1d2438'], [440, 18, '#131826']] as const) {
            c.fillStyle = col; c.beginPath(); c.moveTo(0, h);
            for (let x = 0; x <= w; x += 8) c.lineTo(x, y + Math.sin(x * 0.012 + y) * a + Math.sin(x * 0.031 + y) * a * 0.4);
            c.lineTo(w, h); c.fill();
        }
        for (let i = 0; i < 26; i++) { c.fillStyle = rnd() < 0.8 ? '#ffc66a' : '#ffe9b0'; c.fillRect(60 + rnd() * 330, 408 + rnd() * 46, 4, 5); }
    }, scale);
}

/** Naturstein/Klinker für den Kamin */
export function brickTexture(scale: number): THREE.CanvasTexture {
    const rnd = seededRandom(61);
    return paint(512, 512, (c, w, h) => {
        c.fillStyle = '#8d8478'; c.fillRect(0, 0, w, h);
        const rows = 12, rh = h / rows, bw = w / 6;
        for (let r = 0; r < rows; r++) for (let i = -1; i < 7; i++) {
            const x = i * bw + (r % 2) * bw / 2, seed = ((i + 6) % 6) * 13 + r * 7, l = 58 + ((seed * 37) % 24);
            c.fillStyle = `hsl(${16 + (seed % 9)},${22 + (seed % 12)}%,${l}%)`;
            c.fillRect(x + 2.5, r * rh + 2.5, bw - 5, rh - 5);
            c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(x + 2.5, r * rh + 2.5, bw - 5, 3);
            c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(x + 2.5, (r + 1) * rh - 6, bw - 5, 3.5);
        }
        for (let i = 0; i < 1800; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},.07)`; c.fillRect(rnd() * w, rnd() * h, 3, 2); }
    }, scale);
}

/** Flammen (mit Alpha, wird aufaddiert) */
export function fireTexture(): THREE.CanvasTexture {
    const rnd = seededRandom(15);
    const t = paint(256, 256, (c, w, h) => {
        c.globalCompositeOperation = 'lighter';
        const tongue = (x: number, bw: number, hh: number, col: string) => {
            c.fillStyle = col; const lean = (rnd() - 0.5) * 34;
            c.beginPath(); c.moveTo(x - bw, h - 14);
            c.bezierCurveTo(x - bw * 1.2, h - hh * 0.45, x - bw * 0.1 + lean, h - hh * 0.55, x + lean, h - hh);
            c.bezierCurveTo(x + bw * 0.3 + lean, h - hh * 0.6, x + bw * 1.3, h - hh * 0.4, x + bw, h - 14); c.fill();
        };
        for (let i = 0; i < 9; i++) tongue(36 + i * 23, 20 + rnd() * 10, 80 + rnd() * 85 * Math.sin(((i + 1) / 10) * Math.PI), 'rgba(190,48,8,.6)');
        for (let i = 0; i < 8; i++) tongue(48 + i * 23, 13 + rnd() * 7, 55 + rnd() * 70 * Math.sin(((i + 1) / 9) * Math.PI), 'rgba(255,128,22,.6)');
        for (let i = 0; i < 7; i++) tongue(58 + i * 23, 8 + rnd() * 5, 34 + rnd() * 62, 'rgba(255,214,110,.7)');
    }, 0.25);           // klein gemalt = weiche Ränder (canvas.filter fehlt in Safari)
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
}

/** Weicher Lichthof */
export function glowTexture(): THREE.CanvasTexture {
    return paint(128, 128, (c, w, h) => {
        const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.42)'); g.addColorStop(0.6, 'rgba(255,255,255,.09)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g; c.fillRect(0, 0, w, h);
    });
}
