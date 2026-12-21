/** Was im Zimmer lebt: flackerndes Feuer, Uhr mit echter Zeit, Landschaft hinter dem Fenster (mit Tiefe). */
import * as THREE from 'three';

const NOISE = /* glsl */`
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}`;

export type Uniform<T> = { value: T };

/** Das gemalte Flammenbild wird nach oben hin immer stärker verzerrt und in der Höhe gestreckt. */
export function fireMaterial(map: THREE.Texture, time: Uniform<number>): THREE.Material {
    const m = new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    m.onBeforeCompile = s => {
        s.uniforms.uTime = time;
        s.vertexShader = s.vertexShader.replace('void main() {', 'varying float vPhase;\nvoid main() {\n    vPhase = position.z * 7.3;');
        s.fragmentShader = s.fragmentShader
            .replace('void main() {', `uniform float uTime;\nvarying float vPhase;\n${NOISE}\nvoid main() {`)
            .replace('#include <map_fragment>', /* glsl */`
            vec2 f = vMapUv;
            float rise = f.y * f.y * 0.75 + f.y * 0.25;
            float sway = noise(vec2(f.x * 3.0 + vPhase, f.y * 2.4 - uTime * 1.9)) - 0.5;
            float lick = noise(vec2(f.x * 8.0 - vPhase, f.y * 5.0 - uTime * 3.4)) - 0.5;
            f.x += (sway * 0.3 + lick * 0.13) * rise;
            f.y *= 0.92 + 0.62 * (noise(vec2(f.x * 6.0 + vPhase, uTime * 2.3)) - 0.35);
            vec4 flame = texture2D(map, clamp(f, 0.0, 1.0));
            flame.a *= smoothstep(0.0, 0.07, vMapUv.x) * smoothstep(1.0, 0.93, vMapUv.x) * smoothstep(1.0, 0.85, vMapUv.y);
            diffuseColor *= flame;`);
    };
    return m;
}

/** Feuerschein auf Kamin und Boden: heller und dunkler im Takt der Flammen */
export function flickerMaterial(map: THREE.Texture, time: Uniform<number>): THREE.Material {
    const m = new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    m.onBeforeCompile = s => {
        s.uniforms.uTime = time;
        s.fragmentShader = s.fragmentShader
            .replace('void main() {', `uniform float uTime;\n${NOISE}\nvoid main() {`)
            .replace('#include <map_fragment>', `#include <map_fragment>
            diffuseColor.rgb *= 0.62 + 0.5 * noise(vec2(uTime * 2.6, 3.0)) + 0.28 * noise(vec2(uTime * 7.0, 9.0));`);
    };
    return m;
}

/**
 * Blick aus dem Fenster (Wand bei +x): Für jeden Bildpunkt wird der Sehstrahl durch die Scheibe bis zu mehreren
 * Ebenen draußen verfolgt – nahe Tannen, Dorf, Hügel, Berge, dahinter Himmel „im Unendlichen“. Bewegt sich die Kamera,
 * verschieben sie sich deshalb gegeneinander wie in echt.
 */
export function windowMaterial(): THREE.Material {
    return new THREE.ShaderMaterial({
        vertexShader: /* glsl */`
        varying vec3 vPos;
        void main() { vPos = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0); }`,
        fragmentShader: /* glsl */`
        varying vec3 vPos;
        ${NOISE}
        vec3 srgb(float r, float g, float b) { return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }
        // Schicht im Abstand L vor dem Fenster: x = seitlich, y = Höhe
        vec2 layer(vec3 d, float L) { return (vPos + d * (L / max(d.x, 0.02))).zy; }
        float cover(float edge, float y) { float w = fwidth(edge - y) + 0.02; return smoothstep(-w, w, edge - y); }
        float pines(vec2 p, float w, float h, float seed) {        // Tannenreihe: gezackte Dreiecke
            float best = -1000.0;
            for (float k = 0.0; k < 2.0; k++) {
                float x = p.x / w + k * 0.5, i = floor(x), f = abs(fract(x) - 0.5) * 2.0;
                float t = h * (0.55 + 0.45 * hash(vec2(i, seed + k)));
                float y = (1.0 - f) * t;
                best = max(best, y + 0.9 * abs(fract(y * 0.33) - 0.5) * step(0.04, f));
            }
            return best;
        }
        void main() {
            vec3 d = normalize(vPos - cameraPosition);
            float up = d.y / max(d.x, 0.02), side = d.z / max(d.x, 0.02);
            // Himmel: hängt nur von der Blickrichtung ab
            vec3 c = mix(srgb(176.0, 130.0, 128.0), srgb(72.0, 92.0, 138.0), smoothstep(-0.02, 0.14, up));
            c = mix(c, srgb(18.0, 30.0, 62.0), smoothstep(0.1, 0.5, up));
            vec2 cell = vec2(side, up) * 46.0, id = floor(cell);
            float star = hash(id), sd = length(fract(cell) - 0.25 - 0.5 * vec2(hash(id + 7.0), hash(id + 13.0)));
            c += step(0.8, star) * smoothstep(0.1, 0.02, sd) * (star - 0.72) * 3.4 * smoothstep(0.05, 0.22, up);
            float md = length(vec2(side - 0.17, up - 0.2));
            c += vec3(0.5, 0.52, 0.6) * exp(-md * 16.0) * 0.55;
            c = mix(c, vec3(1.0, 0.95, 0.82), smoothstep(0.034, 0.031, md));
            // Berge, Hügel
            vec2 p = layer(d, 900.0);
            c = mix(c, srgb(84.0, 92.0, 128.0), cover(48.0 + 26.0 * sin(p.x * 0.011) + 13.0 * sin(p.x * 0.029 + 1.0) + 9.0 * noise(vec2(p.x * 0.06, 1.0)), p.y));
            p = layer(d, 420.0);
            c = mix(c, srgb(50.0, 60.0, 92.0), cover(6.0 + 13.0 * sin(p.x * 0.014 + 2.0) + 6.0 * sin(p.x * 0.037), p.y));
            // Dorf im Tal: Häuser mit warmen Fenstern
            p = layer(d, 230.0);
            float hill = -26.0 + 7.0 * sin(p.x * 0.018 + 4.0);
            c = mix(c, mix(srgb(24.0, 30.0, 50.0), srgb(38.0, 47.0, 74.0), smoothstep(hill - 40.0, hill, p.y)), cover(hill, p.y));
            for (float r = 0.0; r < 3.0; r++) {
                float hx = p.x / 15.0 + r * 0.37, hi = floor(hx), rnd = hash(vec2(hi, r + 2.0));
                if (rnd < 0.4) continue;
                float cx = (hi + 0.5 - r * 0.37) * 15.0, base = -26.0 + 7.0 * sin(cx * 0.018 + 4.0) - 5.0 - r * 10.0;
                vec2 q = vec2(p.x - cx, p.y - base);
                float wide = 3.6 + rnd * 2.0;
                float house = max(cover(5.0, q.y) * cover(wide, abs(q.x)), cover(5.0 + (wide + 0.8 - abs(q.x)) * 0.8, q.y) * step(5.0, q.y)) * step(0.0, q.y);
                c = mix(c, srgb(17.0, 20.0, 34.0), house);
                vec2 g = abs(vec2(abs(q.x) - 1.7, q.y - 2.6));
                float lit = smoothstep(1.0, 0.7, g.x) * smoothstep(1.2, 0.85, g.y) * step(0.25, hash(vec2(hi + step(0.0, q.x) * 9.0, r)));
                c = mix(c, vec3(1.0, 0.55, 0.16) * 1.3, lit);
                c += vec3(1.0, 0.5, 0.15) * 0.1 * exp(-length(q - vec2(0.0, 2.6)) * 0.22);
            }
            // Tannen vor dem Haus
            p = layer(d, 95.0);
            c = mix(c, srgb(16.0, 23.0, 36.0), cover(-34.0 + pines(p, 11.0, 26.0, 3.0), p.y));
            p = layer(d, 48.0);
            c = mix(c, srgb(9.0, 13.0, 21.0), cover(-33.0 + pines(p + vec2(4.0, 0.0), 13.0, 30.0, 8.0), p.y));
            gl_FragColor = vec4(c * 0.72 + vec3(0.012, 0.008, 0.004), 1.0);      // Hauch Zimmerlicht auf der Scheibe
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
        }`,
    });
}

/** Zeiger der Kaminuhr; `set` stellt sie auf die Uhrzeit des Geräts. */
export class ClockHands {
    readonly group = new THREE.Group();
    private hour: THREE.Mesh;
    private minute: THREE.Mesh;

    constructor(x: number, y: number, z: number) {
        const mat = new THREE.MeshBasicMaterial({ color: '#1c130d' });
        const hand = (w: number, len: number, dz: number) => {
            const g = new THREE.BoxGeometry(w, len, 0.04);
            g.translate(0, len / 2 - 0.12, 0);
            const m = new THREE.Mesh(g, mat);
            m.position.z = dz;
            this.group.add(m);
            return m;
        };
        this.hour = hand(0.17, 0.75, 0);
        this.minute = hand(0.11, 1.1, 0.06);
        this.group.position.set(x, y, z);
        this.set();
    }

    set(now = new Date()): void {
        const m = now.getMinutes();
        this.minute.rotation.z = -(m / 60) * Math.PI * 2;
        this.hour.rotation.z = -(((now.getHours() % 12) + m / 60) / 12) * Math.PI * 2;
    }

    dispose(): void {
        this.hour.geometry.dispose();
        this.minute.geometry.dispose();
        (this.hour.material as THREE.Material).dispose();
    }
}
