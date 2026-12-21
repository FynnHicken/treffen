/**
 * Der leere Spieltisch: Renderer, warmes Licht, Holztisch, Kamera vom eigenen Platz, Render-on-Demand.
 *
 * Render-on-Demand: Es wird nur gezeichnet, wenn sich etwas ändert (`invalidate()`), Kamera-Gesten
 * laufen, oder ein Animator noch arbeitet. Im Leerlauf kostet der Tisch praktisch keine GPU/Akku.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { feltTexture, woodTextures } from './materials';
import { createRoom, type Room } from '../room/room';
import { Chairs, createTableFrame } from '../room/furniture';
import { grainTexture } from '../room/textures';

export interface TableSceneOptions {
    container: HTMLElement;
    /** Anzahl Sitzplätze rund um den Tisch (gleichmäßig verteilt, Platz 0 = „unten“); später: setSeats() */
    seats: number;
    /** Lage der Plätze in Grad (0 = unten, im Uhrzeigersinn von oben; 90 = links). Ohne: gleichmäßig. */
    seatAngles?: number[] | null;
    /** Kantenlänge der quadratischen Tischplatte */
    tableSize?: number;
    /** Radius des Spielbereichs, der immer ins Bild passen soll (Brett + etwas Rand) */
    focusRadius?: number;
    /** Spielezimmer um den Tisch (Standard); false = nur der Tisch im Dunkeln (Engine 2.9) */
    room?: boolean;
}

/** Wird jedes Frame aufgerufen; `true` zurückgeben, solange noch animiert wird. */
export type Animator = (dt: number) => boolean;

export const isTouchDevice = () => matchMedia('(pointer: coarse)').matches;

export class TableScene {
    readonly renderer: THREE.WebGLRenderer;
    readonly labels: CSS2DRenderer;
    readonly scene = new THREE.Scene();
    readonly camera: THREE.PerspectiveCamera;
    readonly controls: OrbitControls;
    /** Ebene der Tischoberfläche (y = 0) – für Zeiger/Ablage */
    readonly tableTop: THREE.Mesh;
    seats: number;
    readonly tableSize: number;
    focusRadius: number;
    private seatAngles: number[] | null = null;
    private seatListeners = new Set<() => void>();

    private container: HTMLElement;
    private needsRender = true;
    private frameRequested = false;
    private lastTime = performance.now();
    private animators = new Set<Animator>();
    private ownSeat = 0;
    private placemats: THREE.Mesh[] = [];
    private raycaster = new THREE.Raycaster();
    private resizeObserver: ResizeObserver;
    private room: Room | null = null;
    private chairs: Chairs | null = null;
    private fit = 0;
    /** Kaminfeuer im Leerlauf weiterbrennen lassen? Nur am PC mit Grafikkarte (Akku, langsame Geräte) */
    private ambient = false;
    private ambientAt = 0;
    private ambientSlow = 0;
    private ambientTimer = 0;
    private clockTimer = 0;
    /** Zähler für Tests/Performance-Messung */
    framesRendered = 0;

    constructor(opts: TableSceneOptions) {
        this.container = opts.container;
        this.seats = opts.seats;
        this.seatAngles = opts.seatAngles ?? null;
        this.tableSize = opts.tableSize ?? 14;
        this.focusRadius = opts.focusRadius ?? 6.2;
        const mobile = isTouchDevice();

        // ---------- Renderer ----------
        const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        r.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.75 : 2));
        r.toneMapping = THREE.ACESFilmicToneMapping;
        r.toneMappingExposure = 1.05;
        r.shadowMap.enabled = true;
        r.shadowMap.type = THREE.PCFShadowMap;
        r.domElement.style.touchAction = 'none';
        this.container.appendChild(r.domElement);

        this.labels = new CSS2DRenderer();
        Object.assign(this.labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
        this.container.appendChild(this.labels.domElement);

        // ---------- Licht: Hängelampe über dem Tisch + weiches Raumlicht ----------
        const scene = this.scene;
        scene.background = new THREE.Color(0x17100b);
        if (opts.room === false) {             // sonst spiegelt der Tisch das Zimmer (buildRoom)
            const pmrem = new THREE.PMREMGenerator(r);
            scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
            scene.environmentIntensity = 0.22;
            pmrem.dispose();
        }

        scene.add(new THREE.HemisphereLight(0xffe2c0, opts.room === false ? 0x2a1a10 : 0x5a4636, opts.room === false ? 0.6 : 0.95));

        // Mittig, damit jeder Platz gleich viel Licht/Glanz bekommt
        const lamp = new THREE.SpotLight(0xffd6a0, 700, 40, Math.PI / 3.0, 0.7, 2);
        lamp.position.set(0, 11.5, 0);
        lamp.target.position.set(0, 0, 0);
        lamp.castShadow = true;
        lamp.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
        lamp.shadow.bias = -0.0004;
        lamp.shadow.normalBias = 0.02;
        lamp.shadow.radius = 5;
        lamp.shadow.camera.near = 4;
        lamp.shadow.camera.far = 30;             // bis zu den Stühlen
        scene.add(lamp, lamp.target);

        // ---------- Tisch ----------
        this.tableTop = this.buildTable();
        this.buildPlacemats();
        if (opts.room !== false) this.buildRoom(mobile);

        // ---------- Kamera ----------
        this.camera = new THREE.PerspectiveCamera(40, 1, 1, 170)   // near = 1: genug Tiefengenauigkeit für flach aufliegende Flächen (kein Flimmern);
        const c = this.controls = new OrbitControls(this.camera, r.domElement);
        c.enableDamping = true;
        c.dampingFactor = 0.09;
        c.enablePan = false;
        c.minPolarAngle = 0.05;
        c.maxPolarAngle = Math.PI * 0.43;          // nie unter die Tischkante
        c.rotateSpeed = 0.6;
        c.zoomSpeed = 0.8;
        c.addEventListener('change', () => this.invalidate());
        r.domElement.addEventListener('dblclick', () => this.resetView());

        // Verhindert iOS-Lupe, Textauswahl und Kontextmenü beim Gedrückthalten (z. B. Würfelbecher)
        const canvasStyle = r.domElement.style as CSSStyleDeclaration & {
            webkitUserSelect?: string;
            webkitTouchCallout?: string;
        };
        canvasStyle.touchAction = 'none';
        canvasStyle.userSelect = 'none';
        canvasStyle.webkitUserSelect = 'none';
        canvasStyle.webkitTouchCallout = 'none';
        r.domElement.addEventListener('contextmenu', e => e.preventDefault());
        r.domElement.addEventListener('selectstart', e => e.preventDefault());
        r.domElement.addEventListener('touchstart', e => e.preventDefault(), { passive: false });

        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.container);
        this.resize();
        this.resetView(false);
    }

    // ---------- Render-on-Demand ----------
    invalidate(): void {
        this.needsRender = true;
        this.requestFrame();
    }

    addAnimator(fn: Animator): () => void {
        this.animators.add(fn);
        this.invalidate();
        return () => this.animators.delete(fn);
    }

    private requestFrame(): void {
        if (this.frameRequested) return;
        this.frameRequested = true;
        requestAnimationFrame(t => this.frame(t));
    }

    private frame(now: number): void {
        this.frameRequested = false;
        // Höchstens 0,25 s pro Bild: kein Springen, aber auf langsamen Geräten auch kein Zeitlupen-Effekt
        const dt = Math.min(0.25, (now - this.lastTime) / 1000);
        this.lastTime = now;
        this.limitCamera();
        let busy = this.controls.update();          // true, solange Dämpfung nachläuft
        for (const a of [...this.animators]) {
            if (a(dt)) busy = true; else this.animators.delete(a);
        }
        if (busy) this.needsRender = true;
        const full = this.needsRender, flames = this.ambientAt > 0;
        if (flames) this.checkAmbientSpeed(now);
        if (full || flames) {
            this.needsRender = false;
            this.room?.update();
            // Nur das Feuer hat sich bewegt: Schatten und Beschriftung bleiben, wie sie sind
            this.renderer.shadowMap.autoUpdate = full;
            this.chairs?.update(this.camera.position, this.ownSeat);
            this.renderer.render(this.scene, this.camera);
            if (full) this.labels.render(this.scene, this.camera);
            this.framesRendered++;
        }
        if (busy) this.requestFrame();
        else {
            this.lastTime = performance.now();
            this.scheduleFlames();
        }
    }

    /** Im Leerlauf ~20 Bilder/s, solange das Feuer im Bild ist */
    private scheduleFlames(): void {
        if (!this.ambient || this.ambientTimer || !this.room?.sees('fire', this.camera)) return;
        this.ambientTimer = window.setTimeout(() => {
            this.ambientTimer = 0;
            this.ambientAt = performance.now();
            this.requestFrame();
        }, 50);
    }

    /** Kommt das Gerät nicht hinterher, bleibt das Feuer im Leerlauf stehen (bewegt sich nur noch mit dem Tisch). */
    private checkAmbientSpeed(now: number): void {
        const late = now - this.ambientAt;
        this.ambientAt = 0;
        if (late > 1000) return;                    // Fenster war im Hintergrund
        this.ambientSlow = late > 100 ? this.ambientSlow + 1 : 0;
        if (this.ambientSlow >= 5) this.ambient = false;
    }

    /** Zur vollen Minute neu zeichnen, falls die Uhr im Bild ist */
    private scheduleClock(): void {
        this.clockTimer = window.setTimeout(() => {
            if (this.room?.sees('clock', this.camera)) this.invalidate();
            this.scheduleClock();
        }, 60_050 - (Date.now() % 60_000));
    }

    // ---------- Größe & Kamera ----------
    private resize(): void {
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        this.renderer.setSize(w, h, false);
        this.renderer.domElement.style.width = w + 'px';
        this.renderer.domElement.style.height = h + 'px';
        this.labels.setSize(w, h);
        this.camera.aspect = w / h;
        // Hochkant weiteres Sichtfeld, sonst müsste die Kamera sehr weit weg (Brett wirkt winzig)
        this.camera.fov = this.camera.aspect < 0.8 ? 58 : 40;
        this.camera.updateProjectionMatrix();
        const fit = this.fit = this.fitDistance();
        this.controls.minDistance = fit * 0.45;
        this.controls.maxDistance = fit * 1.6;
        this.invalidate();
    }

    /** Nicht durch die Wände zoomen: größter Abstand in der aktuellen Blickrichtung */
    private limitCamera(): void {
        if (!this.room) return;
        const t = this.controls.target, d = this.camera.position.clone().sub(t);
        const len = d.length() || 1;
        const reach = (v: number, at: number, lim: number) => Math.abs(v) < 1e-4 ? Infinity : (lim - Math.sign(v) * at) / Math.abs(v / len);
        this.controls.maxDistance = Math.min(this.fit * 1.6, reach(d.x, t.x, this.room.limitX), reach(d.z, t.z, this.room.limitZ));
    }

    /** Abstand, bei dem der Spielbereich (focusRadius) sicher ins Bild passt – auch hochkant am Handy. */
    private fitDistance(): number {
        const vfov = THREE.MathUtils.degToRad(this.camera.fov);
        const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
        const fov = Math.min(vfov, hfov);
        // Hochkant etwas mehr Rand: Becher und Namen an den seitlichen Plätzen sollen ganz ins Bild
        const radius = this.camera.aspect < 0.8 ? this.focusRadius * 1.1 : this.focusRadius;
        return radius / Math.sin(fov / 2);
    }

    /** Winkel (Bogenmaß) eines Sitzplatzes: Platz 0 unten (+z), im Uhrzeigersinn (von oben gesehen) weiter. */
    seatAngle(seat: number): number {
        const deg = this.seatAngles?.[seat];
        return deg != null ? THREE.MathUtils.degToRad(deg) : (seat / this.seats) * Math.PI * 2;
    }

    /** Richtung (Einheitsvektor in der Tischebene) von der Mitte zu einem Sitzplatz. */
    seatDirection(seat: number): THREE.Vector3 {
        const a = this.seatAngle(seat);
        return new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    }

    /**
     * Andere Zahl oder Lage der Plätze (Spielvariante gewechselt, Engine 2.1). Platzsets werden neu gelegt,
     * Namensschilder & Co. hören über onSeatsChanged zu.
     */
    setSeats(seats: number, angles: number[] | null = null): void {
        const same = seats === this.seats && JSON.stringify(angles ?? null) === JSON.stringify(this.seatAngles);
        if (same) return;
        this.seats = seats;
        this.seatAngles = angles;
        for (const m of this.placemats) {
            this.scene.remove(m);
            m.geometry.dispose();
            (m.material as THREE.Material).dispose();
        }
        this.placemats = [];
        this.buildPlacemats();
        this.placeChairs();
        if (this.ownSeat >= seats) this.ownSeat = 0;
        for (const fn of this.seatListeners) fn();
        this.resetView(true);
    }

    onSeatsChanged(fn: () => void): () => void {
        this.seatListeners.add(fn);
        return () => this.seatListeners.delete(fn);
    }

    /** Spielbereich, der immer ins Bild passen soll (größeres Brett → größerer Radius) */
    setFocusRadius(r: number): void {
        if (Math.abs(r - this.focusRadius) < 1e-3) return;
        this.focusRadius = r;
        this.resize();
        this.resetView(true);
    }

    /** Punkt an der Tischkante vor einem Sitzplatz (für Namensschilder, Platzsets). */
    seatPosition(seat: number, inset = 0.9): THREE.Vector3 {
        return this.seatDirection(seat).multiplyScalar(this.tableSize / 2 - inset);
    }

    get ownSeatIndex(): number {
        return this.ownSeat;
    }

    setOwnSeat(seat: number | null): void {
        const s = seat ?? 0;
        if (s === this.ownSeat) return;
        this.ownSeat = s;
        this.resetView(true);
    }

    /** Kamera zurück zum Blick vom eigenen Platz (Doppelklick/Doppeltipp). */
    resetView(animate = true): void {
        const dir = this.seatDirection(this.ownSeat);
        const dist = this.fitDistance();
        // Hochkant (Handy) steiler von oben, damit das quadratische Brett die Breite gut nutzt
        // Am PC mit Zimmer etwas flacher, damit man auch den Raum sieht
        const small = this.camera.aspect < 0.8 || this.container.clientHeight < 520;
        const polar = THREE.MathUtils.degToRad(this.camera.aspect < 0.8 ? 24 : this.room && !small ? 53 : 46);
        const target = new THREE.Vector3(0, 0, 0);
        const pos = dir.clone().multiplyScalar(Math.sin(polar) * dist).setY(Math.cos(polar) * dist);
        if (!animate) {
            this.camera.position.copy(pos);
            this.controls.target.copy(target);
            this.controls.update();
            this.invalidate();
            return;
        }
        const from = this.camera.position.clone(), fromT = this.controls.target.clone();
        let t = 0;
        this.addAnimator(dt => {
            t = Math.min(1, t + dt / 0.7);
            const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;   // easeInOutCubic
            this.camera.position.lerpVectors(from, pos, k);
            this.controls.target.lerpVectors(fromT, target, k);
            return t < 1;
        });
    }

    // ---------- Zeiger ----------
    /** Punkt auf der Tischoberfläche unter Bildschirmkoordinaten (oder null). */
    pickTable(clientX: number, clientY: number): THREE.Vector3 | null {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
        this.raycaster.setFromCamera(ndc, this.camera);
        const hit = this.raycaster.intersectObject(this.tableTop, false)[0];
        return hit ? hit.point : null;
    }

    private ndc(clientX: number, clientY: number): THREE.Vector2 {
        const rect = this.renderer.domElement.getBoundingClientRect();
        return new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    }

    /** Schnittpunkt mit der waagrechten Ebene in Höhe y (z. B. Brettoberfläche) – auch außerhalb des Tisches. */
    pickPlane(clientX: number, clientY: number, y: number): THREE.Vector3 | null {
        this.raycaster.setFromCamera(this.ndc(clientX, clientY), this.camera);
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
        return this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    }

    /** Getroffene Objekte unter Bildschirmkoordinaten (nächstes zuerst). */
    pickObjects(clientX: number, clientY: number, objects: THREE.Object3D[]): THREE.Intersection[] {
        this.raycaster.setFromCamera(this.ndc(clientX, clientY), this.camera);
        return this.raycaster.intersectObjects(objects, true);
    }

    // ---------- Platzsets in Spielerfarbe ----------
    setSeatColor(seat: number, color: string | null): void {
        const mat = this.placemats[seat]?.material as THREE.MeshStandardMaterial | undefined;
        if (!mat) return;
        // Gedeckter Filz: Spielerfarbe Richtung Holzton gemischt
        mat.color.set(color ?? '#6b5a4a').lerp(new THREE.Color('#4a2e1a'), color ? 0.55 : 0);
        mat.opacity = color ? 0.7 : 0.22;
        this.invalidate();
    }

    /** Platz (oder Plätze, z. B. Tandem), der am Zug ist: Platzset leuchtet sanft auf (null = niemand) */
    setTurnSeat(seat: number | number[] | null): void {
        const on = new Set(Array.isArray(seat) ? seat : seat === null ? [] : [seat]);
        this.placemats.forEach((m, i) => {
            const mat = m.material as THREE.MeshStandardMaterial;
            mat.emissive.set(on.has(i) ? 0xffd9a0 : 0x000000);
            mat.emissiveIntensity = on.has(i) ? 0.22 : 0;
        });
        this.invalidate();
    }

    /** Hochkant-Bildschirm? (Namensschilder rücken dann weiter nach innen) */
    get isPortrait(): boolean {
        return this.camera.aspect < 0.8;
    }

    // ---------- Aufbau ----------
    private buildTable(): THREE.Mesh {
        const size = this.tableSize, thick = 0.55, radius = 0.6;
        const { map, roughness } = woodTextures(isTouchDevice() ? 1024 : 2048);
        const aniso = this.renderer.capabilities.getMaxAnisotropy();
        for (const t of [map, roughness]) {
            t.anisotropy = aniso;
            t.repeat.set(1 / size, 1 / size);   // ExtrudeGeometry-UVs sind in Welteinheiten
        }
        const wood = new THREE.MeshPhysicalMaterial({
            map, roughnessMap: roughness, roughness: 0.62, metalness: 0,
            clearcoat: 0.18, clearcoatRoughness: 0.5    // geölt, dezenter Glanz
        });

        const shape = new THREE.Shape();
        const h = size / 2 - radius;
        shape.moveTo(-h, -size / 2);
        shape.lineTo(h, -size / 2);
        shape.quadraticCurveTo(size / 2, -size / 2, size / 2, -h);
        shape.lineTo(size / 2, h);
        shape.quadraticCurveTo(size / 2, size / 2, h, size / 2);
        shape.lineTo(-h, size / 2);
        shape.quadraticCurveTo(-size / 2, size / 2, -size / 2, h);
        shape.lineTo(-size / 2, -h);
        shape.quadraticCurveTo(-size / 2, -size / 2, -h, -size / 2);
        const geo = new THREE.ExtrudeGeometry(shape, {
            depth: thick, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 4, curveSegments: 12
        });
        geo.rotateX(-Math.PI / 2);
        geo.translate(0, -thick - 0.08, 0);       // Oberkante bei y = 0
        const table = new THREE.Mesh(geo, wood);
        table.receiveShadow = true;
        table.castShadow = true;
        this.scene.add(table);

        // Unsichtbare, exakte Ebene für Zeiger-Treffer
        const top = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ visible: false }));
        top.rotation.x = -Math.PI / 2;
        top.position.y = 0.001;
        this.scene.add(top);

        return top;
    }

    private buildRoom(mobile: boolean): void {
        this.room = createRoom({ tableSize: this.tableSize, mobile, anisotropy: this.renderer.capabilities.getMaxAnisotropy() });
        const grain = grainTexture(0.5);
        const wood = new THREE.MeshStandardMaterial({ color: '#a27350', map: grain, roughness: 0.6 });
        this.chairs = new Chairs(grain, this.tableSize);
        const gl = this.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
        const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
        this.ambient = !mobile && !/swiftshader|llvmpipe|software|basic render/i.test(gpu) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.scheduleClock();
        this.placeChairs();
        // Tisch, Figuren und Becher spiegeln das Zimmer statt eines neutralen Studios (einmal beim Aufbau gerendert)
        const pmrem = new THREE.PMREMGenerator(this.renderer), around = new THREE.Scene();
        around.add(this.room.group);
        this.scene.environment = pmrem.fromScene(around, 0.02, 0.5, 170, { position: new THREE.Vector3(0, 1, 0) }).texture;
        this.scene.environmentIntensity = 0.95;
        pmrem.dispose();
        this.scene.add(this.room.group, createTableFrame(this.tableSize, -0.68, wood), this.chairs.group);
    }

    private placeChairs(): void {
        this.chairs?.set(Array.from({ length: this.seats }, (_, s) => this.seatAngle(s)));
    }

    private buildPlacemats(): void {
        const felt = feltTexture();
        felt.repeat.set(3, 1.2);
        for (let s = 0; s < this.seats; s++) {
            const mat = new THREE.MeshStandardMaterial({ color: '#6b5a4a', map: felt, roughness: 0.95, transparent: true, opacity: 0.35 });
            const mesh = new THREE.Mesh(roundedRect(3.6, 0.95, 0.24), mat);
            mesh.rotation.x = -Math.PI / 2;
            const p = this.seatPosition(s, 0.85);
            mesh.position.set(p.x, 0.004, p.z);
            mesh.rotation.z = -this.seatAngle(s);
            mesh.receiveShadow = true;
            this.placemats.push(mesh);
            this.scene.add(mesh);
        }
    }

    dispose(): void {
        this.resizeObserver.disconnect();
        this.ambient = false;
        clearTimeout(this.ambientTimer);
        clearTimeout(this.clockTimer);
        this.controls.dispose();
        this.room?.dispose();
        this.chairs?.dispose();
        this.renderer.dispose();
        this.renderer.domElement.remove();
        this.labels.domElement.remove();
    }
}

function roundedRect(w: number, h: number, r: number): THREE.ShapeGeometry {
    const s = new THREE.Shape();
    const x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    return new THREE.ShapeGeometry(s, 8);
}
