/**
 * Zustand des Tisches im Client + Anwenden der Server-Ereignisse.
 * Gegenstück: packages/tabletop-server/tabletop_server/rooms.py (und die Test-Kopie in test_tabletop_ws.py).
 */
export interface Member {
    id: string;
    name: string;
    seat: number | null;
    color: string;
    connected: boolean;
    is_bot: boolean;
    /** Avatar-Bild aus dem Hub (nur mit Hub-Ticket), sonst null */
    avatar?: string | null;
}

/** Ablageplatz auf dem Brett (Tisch-Koordinaten, Mitte = 0,0; Platz 0 sitzt bei +z) */
export interface FieldSpec {
    x: number;
    z: number;
    kind: string;
    color?: string;
    index?: number;
    /** Zone (Engine 2.4): mehrere Gegenstände auf einem Feld – Stapel, Hand eines Platzes, Auslage */
    zone?: 'stack' | 'hand' | 'row' | string;
    owner?: number;
    up?: boolean;
    /** Hand/Auslage: Blickrichtung in Grad (wie seat_angles) */
    angle?: number;
    hidden?: boolean;
    /** mehrere Figuren stehen nebeneinander (Engine 2.8) */
    share?: boolean;
    /** liegt so viel höher als das Brett (Engine 2.15), z. B. auf einem aufgelegten Tablett */
    y?: number;
    /** feste Standplätze statt Raster (Engine 2.15), aus Blickrichtung des Felds (`angle`) */
    spots?: [number, number][];
    /** Auslage: Karten größer oder kleiner zeigen (Engine 2.15) */
    scale?: number;
    /** Fangradius als Ziel beim Ziehen/Antippen (Standard: aus dem Feldabstand) */
    r?: number;
    /** Geld als kleiner Haufen statt mit festen Plätzen je Wert */
    fan?: boolean;
}

/** Erlaubter Zug; select: Antippen hebt erst hoch (Karte lesen), walk: Figur läuft den Weg des Servers (Engine 2.8) */
export interface Move { piece: string; to: string; select?: boolean; walk?: boolean; /** erlaubt, aber kein Vorschlag: kein Ring (Engine 2.15) */ quiet?: boolean }
/** Wohin gerade Scheine dürfen (Engine 2.8, tabletop_server/money.py) */
export interface Pay { from: string; to: string; exact?: number; tap?: boolean; /** Geld leuchtet auch ohne festen Betrag (Engine 2.15, z. B. Bieten) */ glow?: boolean }
/** Feld antippen → Aktion (Engine 2.8) */
export interface Tap { field: string; type: string; [key: string]: unknown }

export interface PieceSpec {
    kind: string;
    /** Besitzer (null = niemand, z. B. Karten) */
    seat: number | null;
    color?: string;
    field: string;   // Startfeld
    /** gehört zu einem Vorrat gleicher Gegenstände (Engine 2.15): jeder lässt sich greifen, wenn einer davon darf */
    pool?: boolean;
}

export interface ThrowSpec {
    power: number;
    seed: number;
    seat: number;
}

export interface Roll {
    by: string;
    values: number[];
    throw: ThrowSpec;
}

export interface Layout {
    board?: { kind: string; size: number; spacing?: number; [key: string]: unknown };
    dice?: { count: number; sides: number };
    palette?: Record<string, string>;
    fields: Record<string, FieldSpec>;
    pieces: Record<string, PieceSpec>;
}

export interface PieceState {
    field: string;
    held_by: string | null;
    /** Art, falls sie sich im Spiel geändert hat (z. B. Bauer → Dame); sonst gilt PieceSpec.kind */
    kind?: string | null;
    /** Reihenfolge auf einer Zone (oben = größte Zahl) */
    order?: number;
    /** offen liegend */
    up?: boolean;
    /** Vorderseite (Schlüssel in layout.cards) – nur, wenn ich sie sehen darf */
    show?: string | null;
}

export type SettingValue = boolean | number | string;
export interface SettingSpec {
    default: SettingValue;
    label: string;
    /** Zusatzerklärung (optional) */
    hint?: string;
    min?: number;
    max?: number;
    choices?: SettingValue[];
    /** Anzeigetexte für choices (z. B. Spielvariante: {"6": "Großes Brett für 5–6"}) */
    labels?: Record<string, string>;
}

/** Spielstand der Regeln (spielspezifisch; diese Felder nutzt der Tisch selbst) */
export interface PlayState {
    turn: number | null;
    cup_seat?: number | null;
    phase: 'roll' | 'move' | 'over' | string;
    rolls_left?: number;
    dice?: number | null;
    seats?: number[];
    finished?: number[];
    /** Plätze, die gerade handeln dürfen (Engine 2.1; Tandem-Schach: zwei gleichzeitig) */
    to_move?: number[];
    /** erlaubte Züge des Spielers am Zug (nur in phase 'move') */
    moves?: Move[];
    /** `moves` gelten auch, wenn ich nicht in to_move stehe (Engine 2.8) */
    anytime?: boolean;
    /** Becher darf weitergegeben werden → Aktion „pass“ */
    can_pass?: boolean;
    taps?: Tap[];
    /** Geldscheine je Feld: {"cash-0": {"500": 2}} */
    money?: Record<string, Record<string, number>>;
    pays?: Pay[];
    /** Standard-Anzeige (Engine 2.3, siehe tabletop_server/rules.py): Statuszeile, Warnungen, Punkte, Markierungen */
    say?: { me?: string; all?: string };
    /** Frist der Regeln (Engine 2.15): so viele Sekunden waren beim Absenden noch übrig */
    timer?: { left: number };
    alerts?: Record<string, string>;
    scores?: number[];
    scores_label?: string;
    marks?: Mark[];
    result?: { winners: number[]; reason?: string; text?: string } | null;
    /** Schachuhr (Engine 2.6): verbleibende Sekunden je Platz, laufende Uhren */
    clock?: { left: Record<string, number>; running: number[] } | null;
    /** Zurücknehmen (Engine 2.6): Plätze mit zurücknehmbarem Zug, offene Frage */
    undoable?: number[];
    undo_ask?: { seat: number; by: string; need: string[]; yes: string[] } | null;
    /** Freies Spiel (Engine 2.5): keine Regelprüfung, alle dürfen alles */
    free?: boolean;
    /** Knöpfe je Platz (Engine 2.4): Aktionen mit `label`, z. B. „Weiter“, Farbe wünschen */
    acts?: Record<string, ({ type: string; label: string } & Record<string, unknown>)[]>;
    [key: string]: unknown;
}

/** Markiertes Feld: letzter Zug, Warnung (König im Schach), Hinweis */
export interface Mark {
    field: string;
    kind: 'last' | 'alert' | 'hint' | string;
}

export interface TableSize { w: number; d: number }
export interface SeatSpot { x: number; z: number; angle: number }

/** Spiel + aktuelle Variante (Engine 2.1: Plätze, Farben und Lage gehören zur Variante) */
export interface GameInfo {
    id: string;
    title: string;
    seats: number;
    seat_colors: string[];
    /** Lage der Plätze in Grad (0 = unten, im Uhrzeigersinn); null = gleichmäßig */
    seat_angles?: number[] | null;
    /** Tischplatte: Breite, Tiefe (Engine 2.10) */
    table: TableSize;
    /** je Platz: Punkt an der Tischkante und Blickrichtung in Grad (0 = vorn, 90 = links, 180, 270) */
    spots: SeatSpot[];
    /** Namen der Plätze („Weiß“, „Rot“) – Engine 2.3 */
    seat_names?: string[] | null;
    /** so viele müssen sitzen, damit es losgeht */
    min_players?: number;
    /** Satz für die Lobby (Host) */
    lobby?: string;
    variant?: string;
    variant_title?: string;
    variants?: { id: string; title: string; seats: number }[];
    version?: string;
    engine?: string;
    rules_api?: number | null;
}

export interface TableState {
    room: string;
    /** version = Version des Spiels, engine = Version des Spieltisch-Servers, rules_api = Fassung der Regel-Schnittstelle */
    game: GameInfo;
    host_id: string | null;
    members: Member[];
    layout: Layout;
    pieces: Record<string, PieceState>;
    last_roll: Roll | null;
    /** null = freier Tisch ohne Regeln */
    status: 'lobby' | 'playing' | 'finished' | null;
    play: PlayState | null;
    /** Hausregeln: aktuelle Werte und was der Host einstellen kann (leer = nichts einstellbar) */
    settings?: Record<string, SettingValue>;
    settings_schema?: Record<string, SettingSpec>;
}

export type TableEvent =
    | { type: 'MEMBER_JOINED'; member: Member }
    | { type: 'MEMBER_UPDATED'; member: Member }
    | { type: 'MEMBER_LEFT'; id: string }
    | { type: 'HOST_CHANGED'; host_id: string | null }
    | { type: 'PIECE_GRABBED'; piece: string; by: string }
    | { type: 'PIECE_RELEASED'; piece: string }
    | {
        type: 'PIECE_MOVED'; piece: string; from: string; to: string; by: string; path?: string[]; capture?: string | null;
        reason?: string; order?: number; up?: boolean; show?: string | null;
        /** Figur läuft den Weg Feld für Feld, auch wenn sie gerade gehalten wird (Engine 2.12) */
        walk?: boolean;
    }
    | { type: 'PIECE_FLIPPED'; piece: string; up: boolean; show?: string | null }
    | { type: 'STACK_SHUFFLED'; field: string; order: Record<string, number> }
    | { type: 'STATE_RESTORED'; by_seat: number; pieces: Record<string, PieceState> }
    | { type: 'PIECE_CHANGED'; piece: string; kind: string; by?: string; reason?: string }
    | { type: 'GAME_UPDATED'; status: TableState['status']; play: PlayState | null }
    | { type: 'DICE_ROLLED'; by: string; values: number[]; throw: ThrowSpec }
    | { type: 'SETTINGS_UPDATED'; settings: Record<string, SettingValue> }
    | { type: 'MONEY_MOVED'; from: string; to: string; amount: number; notes: Record<string, number> }
    | { type: 'NOTE'; text: string; you?: Record<string, string> }
    | {
        type: 'BOARD_CHANGED'; variant: string; game: GameInfo; layout: Layout; pieces: Record<string, PieceState>;
        members: Member[]; settings: Record<string, SettingValue>; settings_schema: Record<string, SettingSpec>;
    };

export function applyEvent(state: TableState, ev: TableEvent): TableState {
    switch (ev.type) {
        case 'MEMBER_JOINED':
            return { ...state, members: [...state.members.filter(m => m.id !== ev.member.id), ev.member] };
        case 'MEMBER_UPDATED':
            return { ...state, members: state.members.map(m => (m.id === ev.member.id ? ev.member : m)) };
        case 'MEMBER_LEFT':
            return { ...state, members: state.members.filter(m => m.id !== ev.id) };
        case 'HOST_CHANGED':
            return { ...state, host_id: ev.host_id };
        case 'PIECE_GRABBED':
            return withPiece(state, ev.piece, { held_by: ev.by });
        case 'PIECE_RELEASED':
            return withPiece(state, ev.piece, { held_by: null });
        case 'PIECE_MOVED': {
            const patch: Partial<PieceState> = { field: ev.to, held_by: null };
            if (ev.order !== undefined) patch.order = ev.order;
            if (ev.up !== undefined) patch.up = ev.up;
            if (ev.show !== undefined || state.pieces[ev.piece]?.show) patch.show = ev.show ?? null;   // nicht mehr sichtbar → vergessen
            return withPiece(state, ev.piece, patch);
        }
        case 'PIECE_FLIPPED':
            return withPiece(state, ev.piece, { up: ev.up, show: ev.show ?? null });
        case 'STATE_RESTORED':
            // Zug zurückgenommen: alle Gegenstände an ihren alten Platz (Spielstand folgt mit GAME_UPDATED)
            return { ...state, pieces: ev.pieces };
        case 'STACK_SHUFFLED': {
            const pieces = { ...state.pieces };
            for (const [id, order] of Object.entries(ev.order)) {
                if (pieces[id]) pieces[id] = { ...pieces[id], order, show: pieces[id].up ? pieces[id].show : null };
            }
            return { ...state, pieces };
        }
        case 'PIECE_CHANGED':
            return withPiece(state, ev.piece, { kind: ev.kind === state.layout.pieces[ev.piece]?.kind ? null : ev.kind });
        case 'GAME_UPDATED':
            return { ...state, status: ev.status, play: ev.play };
        case 'DICE_ROLLED':
            return { ...state, last_roll: { by: ev.by, values: ev.values, throw: ev.throw } };
        case 'SETTINGS_UPDATED':
            return { ...state, settings: ev.settings };
        case 'BOARD_CHANGED':
            // Andere Spielvariante (nur in der Lobby): neues Brett, neue Plätze
            return {
                ...state, game: ev.game, layout: ev.layout, pieces: ev.pieces, members: ev.members, play: null,
                settings: ev.settings, settings_schema: ev.settings_schema, last_roll: null
            };
        default:
            return state;   // unbekannte Ereignisse (neuere Server-Version) ignorieren
    }
}

function withPiece(state: TableState, id: string, patch: Partial<PieceState>): TableState {
    const cur = state.pieces[id];
    if (!cur) return state;
    return { ...state, pieces: { ...state.pieces, [id]: { ...cur, ...patch } } };
}
