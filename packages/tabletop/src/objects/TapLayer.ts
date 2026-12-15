/**
 * Antippen statt Knöpfe (Engine 2.8): Felder aus `play.taps` schicken beim Antippen ihre Aktion an die Regeln.
 * Was dort zu sehen ist (Handschlag, Glocke …), zeichnet das Brett des Spiels.
 */
import type { TableScene } from '../engine/TableScene';
import type { TableClient } from '../net/TableClient';
import type { Tap } from '../net/state';
import { knock, vibrate } from '../audio/sfx';

export class TapLayer {
    constructor(private table: TableScene, private client: TableClient, private surfaceY: () => number) {
        const container = table.renderer.domElement.parentElement!;
        container.addEventListener('pointerdown', ev => {
            const tap = ev.pointerType === 'mouse' && ev.button !== 0 ? null : this.find(ev.clientX, ev.clientY);
            if (!tap) return;
            const up = (e: PointerEvent) => {
                window.removeEventListener('pointerup', up);
                window.removeEventListener('pointercancel', up);
                if (e.type === 'pointercancel' || Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) > 10) return;
                const { field: _field, ...act } = this.find(e.clientX, e.clientY) ?? tap;
                this.client.act(act);
                knock(0.35, 0.8);
                vibrate(14);
            };
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
        });
    }

    private find(x: number, y: number): Tap | null {
        const s = this.client.state;
        if (s?.status !== 'playing' || this.client.me?.seat == null) return null;
        const p = this.table.pickPlane(x, y, this.surfaceY());
        return p && (s.play?.taps ?? []).find(t => {
            const f = s.layout.fields[t.field];
            return f && Math.hypot(f.x - p.x, f.z - p.z) < (f.r ?? 0.5);
        }) || null;
    }
}
