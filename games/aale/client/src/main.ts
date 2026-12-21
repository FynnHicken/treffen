/**
 * Aale und Rolltreppen – 3D-Spieltisch (eigenständig auf Port 8101 oder im Hub unter /aale/).
 * Alles Spielneutrale (Oberfläche, Statuszeile, Würfel, Figuren, Lobby) kommt aus der Spieltisch-App der Engine;
 * hier steht nur das Brett. Statuszeile und Hinweise (Rolltreppe, Aal) schreiben die Regeln.
 */
import { boardObstacles, startTable } from '@treffen/tabletop';
import { BOARD_THICKNESS, createBoard } from './board';

startTable({
    id: 'aale',
    title: 'Aale und Rolltreppen',
    tableSize: 16,      // etwas größer: so bleiben die Namensschilder der schrägen Plätze neben dem breiten Brett frei
    hint: 'Becher greifen & schütteln = würfeln · Figur antippen = losschwimmen · Ziehen: drehen · Zwei Finger: zoomen',
    texts: { start: 'Losschwimmen', newRound: 'Neue Runde' },
    board: (layout, ctx) => ({
        object: createBoard(layout, ctx.anisotropy, ctx.hiRes),
        surfaceY: BOARD_THICKNESS,
        focusRadius: 6.9,
        obstacles: boardObstacles(layout, BOARD_THICKNESS),
    }),
});
