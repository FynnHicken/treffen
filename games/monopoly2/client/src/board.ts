/** Spielbrett (Bild des Spielplans), Schachtel, Baukasten, Handelsbrett (nur beim Handeln) und die Anzeige der Versteigerung. */
import * as THREE from 'three';
import { knock, type BoardContext, type BoardHandle, type Layout, type TableState } from '@treffen/tabletop';
import { EVENT_D, EVENT_W, texture } from './pieces';

const H = 0.1;

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d')!);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
}

function flat(w: number, d: number, mat: THREE.Material, y: number, order: number): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.renderOrder = order;
    return m;
}

/** Runde Marke auf der Matte: Symbol, dazu ein Punkt je Spieler (leuchtet, wenn er eingeschlagen hat) */
function drawDisc(g: CanvasRenderingContext2D, icon: string, rim: string, dots: { color: string; on: boolean }[]): void {
    g.clearRect(0, 0, 256, 256);
    g.beginPath(); g.arc(128, 128, 120, 0, Math.PI * 2);
    g.fillStyle = '#f7ecd2'; g.fill();
    g.lineWidth = 12; g.strokeStyle = rim; g.stroke();
    g.font = '104px "Segoe UI Emoji", "Noto Color Emoji", "Apple Color Emoji", system-ui';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#4a2e1a';
    g.fillText(icon, 128, dots.length ? 116 : 136);
    dots.forEach((d, i) => {
        g.beginPath(); g.arc(128 + (i - 0.5) * 66, 200, 19, 0, Math.PI * 2);
        g.fillStyle = d.on ? d.color : 'rgba(0,0,0,0.1)'; g.fill();
        g.lineWidth = 5; g.strokeStyle = d.color; g.stroke();
    });
}

export function createBoard(layout: Layout, ctx: BoardContext): BoardHandle {
    const size = layout.board!.size;
    const group = new THREE.Group();
    const side = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.7 });
    const top = new THREE.MeshStandardMaterial({ map: texture('textures/board_de_2048.png'), roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(size, H, size), [side, side, top, side, side, side]);
    body.position.y = H / 2;
    body.castShadow = body.receiveShadow = true;
    group.add(body);

    // Schachtel in der Tischecke
    const box = layout.fields.box;
    const card = new THREE.MeshStandardMaterial({ color: 0xb3261e, roughness: 0.75 });
    const tray = new THREE.Group();
    const wall = (w: number, d: number, x: number, z: number, h = 0.3) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), card);
        m.position.set(x, h / 2, z);
        m.castShadow = m.receiveShadow = true;
        tray.add(m);
    };
    wall(1.5, 1.5, 0, 0, 0.03);
    wall(1.5, 0.05, 0, 0.75); wall(1.5, 0.05, 0, -0.75); wall(0.05, 1.5, 0.75, 0); wall(0.05, 1.5, -0.75, 0);
    tray.position.set(box.x, 0, box.z);
    group.add(tray);

    // Baukasten neben dem Brett: Häuser und Hotels der Bank stehen auf seinem Boden (so hoch wie das Brett)
    const kit = new THREE.Group(), kitX = layout.fields.houses.x, kitZ = (layout.fields.houses.z + layout.fields.hotels.z) / 2;
    const pine = new THREE.MeshStandardMaterial({ color: 0x8a5a34, roughness: 0.75 }), felt = new THREE.MeshStandardMaterial({ color: 0x2c4a3a, roughness: 0.95 });
    const slab = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
        b.position.set(x, y, z);
        b.castShadow = b.receiveShadow = true;
        kit.add(b);
    };
    const KW = 1.78, KD = 1.72;
    slab(KW, H, KD, 0, H / 2, 0, felt);
    for (const k of [-1, 1]) {
        slab(KW + 0.1, H + 0.07, 0.05, 0, (H + 0.07) / 2, k * (KD / 2 + 0.025), pine);
        slab(0.05, H + 0.07, KD, k * (KW / 2 + 0.025), (H + 0.07) / 2, 0, pine);
    }
    kit.position.set(kitX, 0, kitZ - 0.04);
    group.add(kit);

    // Leuchtrahmen um den Kartenstapel, von dem ich jetzt ziehen soll
    const drawGlow = flat(EVENT_W + 0.26, EVENT_D + 0.26, new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.85, depthWrite: false }), H + 0.003, 1);
    drawGlow.rotation.order = 'YXZ';
    drawGlow.visible = false;
    group.add(drawGlow);

    // ---------- Versteigerung ----------
    const lotTex = canvasTexture(1024, 300, () => undefined);
    const lot = flat(3.0, 0.88, new THREE.MeshBasicMaterial({ map: lotTex, transparent: true, depthWrite: false }), H + 0.02, 5);
    lot.rotation.order = 'YXZ';
    lot.visible = false;
    group.add(lot);
    let lotEnds = 0, lotPlay: unknown = null, lotShown = '', lotTimer: ReturnType<typeof setInterval> | undefined, lotTick = 0;
    const paintLot = (s: TableState) => {
        const a = s.play?.auction as { name: string; bid: number; by: number | null } | undefined;
        if (!a) return;
        const left = Math.max(0, (lotEnds - performance.now()) / 1000), sec = Math.ceil(left);
        const by = a.by === null ? null : s.members.find(x => x.seat === a.by)?.name ?? '';
        const k = JSON.stringify([a, sec, by]);
        if (k === lotShown) return;
        lotShown = k;
        if (sec !== lotTick && sec <= 3 && sec > 0) knock(0.18, 1.1);        // zum Ersten, zum Zweiten …
        lotTick = sec;
        const g = (lotTex.image as HTMLCanvasElement).getContext('2d')!;
        g.clearRect(0, 0, 1024, 300);
        g.beginPath(); g.roundRect(8, 8, 1008, 284, 46); g.fillStyle = 'rgba(46, 24, 12, 0.95)'; g.fill();
        g.lineWidth = 12; g.strokeStyle = a.by === null ? '#d9b36c' : s.game.seat_colors[a.by]; g.stroke();
        g.textBaseline = 'middle'; g.textAlign = 'left';
        const line = (text: string, y: number, px: number, color: string) => {
            for (; px > 20; px -= 2) { g.font = `800 ${px}px system-ui, sans-serif`; if (g.measureText(text).width <= 720) break; }
            g.fillStyle = color; g.fillText(text, 52, y);
        };
        line(a.name, 86, 60, '#f3dfb8');
        line(by === null ? 'Wer bietet?' : `${a.bid.toLocaleString('de-DE')} M · ${by}`, 196, 82, '#ffffff');
        g.beginPath(); g.arc(894, 150, 98, 0, Math.PI * 2); g.fillStyle = sec <= 2 ? '#b3261e' : '#6a3d1e'; g.fill();
        g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = '800 116px system-ui, sans-serif'; g.fillText(String(sec), 894, 158);
        lotTex.needsUpdate = true;
        ctx.table.invalidate();
    };
    let latest: TableState | null = null;
    const updateLot = (s: TableState) => {
        latest = s;
        const on = s.status === 'playing' && !!s.play?.auction;
        if (on && s.play !== lotPlay) { lotPlay = s.play; lotEnds = performance.now() + (s.play!.timer?.left ?? 0) * 1000; }
        if (on !== lot.visible) {
            lot.visible = on;
            lotShown = '';
            clearInterval(lotTimer);
            if (on) lotTimer = setInterval(() => { if (latest) paintLot(latest); }, 120);
            else knock(0.75, 0.8);                                           // der Hammer fällt
            ctx.table.invalidate();
        }
        if (on) {
            // vor mir, zur Seite gerückt – auf der anderen liegt ein Kartenstapel
            const own = Math.max(0, ctx.table.ownSeatIndex), a = turnOf(own), x = own % 2 ? 0.5 : -0.5, z = own % 2 ? 1.76 : 1.34;
            lot.position.set(Math.cos(a) * x + Math.sin(a) * z, H + 0.02, -Math.sin(a) * x + Math.cos(a) * z);
            lot.rotation.set(-Math.PI / 2, a, 0);
            paintLot(s);
        }
    };
    const turnOf = (seat: number) => -THREE.MathUtils.degToRad(layout.fields[`hand-${Math.max(0, seat)}`]?.angle ?? 0);

    // ---------- Handelsbrett ----------
    const mat = new THREE.Group();
    mat.visible = false;
    const MW = 5.6, MD = 4.1, LIFT = (layout.board as { tray?: number }).tray ?? 0;
    // Es liegt über den Kartenstapeln: ein Brett mit eigener Dicke
    const plank = new THREE.Mesh(new THREE.BoxGeometry(MW - 0.06, LIFT - 0.004, MD - 0.06), new THREE.MeshStandardMaterial({ color: 0x3a2415, roughness: 0.8 }));
    plank.position.y = H + (LIFT - 0.004) / 2;
    plank.castShadow = plank.receiveShadow = true;
    mat.add(plank);
    const matCanvas = canvasTexture(1024, Math.round(1024 * MD / MW), () => undefined);
    mat.add(flat(MW, MD, new THREE.MeshStandardMaterial({ map: matCanvas, transparent: true, roughness: 0.95, depthWrite: false }), H + LIFT + 0.001, 2));
    const shakeTex = canvasTexture(256, 256, () => undefined), stopTex = canvasTexture(256, 256, g => drawDisc(g, '✋', '#8a3b2b', []));
    const shake = flat(1.1, 1.1, new THREE.MeshBasicMaterial({ map: shakeTex, transparent: true, depthWrite: false }), H + LIFT + 0.006, 3);
    const stop = flat(0.75, 0.75, new THREE.MeshBasicMaterial({ map: stopTex, transparent: true, depthWrite: false }), H + LIFT + 0.006, 3);
    stop.position.x = 2.35;
    mat.add(shake, stop);
    group.add(mat);

    // Preisschild am Geldplatz (Kaufen, Schulden)
    const tagTex = canvasTexture(256, 96, () => undefined);
    const tag = flat(0.95, 0.356, new THREE.MeshBasicMaterial({ map: tagTex, transparent: true, depthWrite: false }), H + 0.004, 3);
    tag.visible = false;
    tag.rotation.order = 'YXZ';
    group.add(tag);

    let key = '';
    const colors = (s: TableState) => s.game.seat_colors;
    const update = (s: TableState) => {
        updateLot(s);
        const p = s.status === 'playing' ? s.play : null;
        const pick = p?.taps?.find(x => x.type === 'draw')?.field;
        if (drawGlow.visible !== !!pick) {
            drawGlow.visible = !!pick;
            if (pick) {
                const f = layout.fields[pick];
                drawGlow.position.set(f.x, H + 0.003, f.z);
                drawGlow.rotation.set(-Math.PI / 2, -THREE.MathUtils.degToRad(f.angle ?? 0), 0);
            }
            ctx.table.invalidate();
        }
        const t = p?.trade as { a: number; b: number; ok: number[] } | undefined;
        const sale = p?.sale as { seat: number; price: number } | undefined;
        const debt = p?.debt as { from: number; to: number | null; left: number } | undefined;
        const own = ctx.table.ownSeatIndex;
        const k = JSON.stringify([t, sale, debt, own, s.members.map(m => [m.seat, m.name])]);
        if (k === key) return;
        key = k;
        const turn = (seat: number) => -THREE.MathUtils.degToRad(layout.fields[`hand-${seat}`].angle ?? 0);
        mat.visible = !!t;
        if (t) {
            mat.rotation.y = turn(t.a);
            const view = turn(own) - turn(t.a);                 // Symbole zum eigenen Platz drehen
            shake.rotation.z = view;
            stop.rotation.z = view;
            const c = matCanvas.image as HTMLCanvasElement, g = c.getContext('2d')!;
            g.clearRect(0, 0, c.width, c.height);
            const half = (seat: number, y: number, flip: boolean) => {
                g.beginPath(); g.roundRect(14, y + 10, c.width - 28, c.height / 2 - 20, 40);
                g.fillStyle = 'rgba(27, 66, 48, 0.94)'; g.fill();
                g.lineWidth = 12; g.strokeStyle = colors(s)[seat]; g.stroke();
                g.save();
                g.translate(c.width / 2, y + (flip ? 40 : c.height / 2 - 40));
                if (flip) g.rotate(Math.PI);
                g.font = '700 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
                g.fillStyle = 'rgba(255, 240, 210, 0.85)';
                g.fillText(`${s.members.find(m => m.seat === seat)?.name ?? ''} gibt`, 0, 0);
                g.restore();
            };
            half(t.b, 0, true);
            half(t.a, c.height / 2, false);
            matCanvas.needsUpdate = true;
            drawDisc((shakeTex.image as HTMLCanvasElement).getContext('2d')!, '🤝', '#c9962f',
                [t.a, t.b].map(seat => ({ color: colors(s)[seat], on: t.ok.includes(seat) })));
            shakeTex.needsUpdate = true;
        }
        const due = debt ? { field: debt.to === null ? 'bank' : `pay-${debt.to}`, n: debt.left } : sale ? { field: `pay-${sale.seat}`, n: sale.price } : null;
        tag.visible = !!due;
        if (due) {
            const f = layout.fields[due.field], a = due.field === 'bank' ? turn(own) : -THREE.MathUtils.degToRad(f.angle ?? 0);
            tag.position.set(f.x - Math.sin(a) * 0.46, H + 0.004, f.z - Math.cos(a) * 0.46);
            tag.rotation.set(-Math.PI / 2, a, 0);
            const g = (tagTex.image as HTMLCanvasElement).getContext('2d')!;
            g.clearRect(0, 0, 256, 96);
            g.beginPath(); g.roundRect(6, 6, 244, 84, 22); g.fillStyle = '#fff6dd'; g.fill();
            g.lineWidth = 7; g.strokeStyle = debt ? '#b3261e' : '#2b7a4b'; g.stroke();
            g.font = '800 58px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#2a1a0e';
            g.fillText(due.n.toLocaleString('de-DE'), 128, 51);
            tagTex.needsUpdate = true;
        }
        ctx.table.invalidate();
    };
    // Würfel bleiben im Streifen vor den Namen und rollen nicht in Geld und Karten
    return { object: group, surfaceY: H + 0.002, focusRadius: 6.7, obstacles: [{ x: 0, z: 0, w: 12.9, d: 12.9, h: 0.6 }], update };
}
