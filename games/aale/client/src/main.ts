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
    hint: 'Becher greifen & schütteln = würfeln · Figur antippen = losschwimmen · Ziehen: drehen · Zwei Finger: zoomen',
    rides: { escalator: 'up', eel: 'down' },
    cheer: (values, s) => values.includes(6) && !!s.settings?.six_again,
    texts: { start: 'Losschwimmen', newRound: 'Neue Runde' },
    board: (layout, ctx) => ({
        object: createBoard(layout, ctx.anisotropy, ctx.hiRes),
        surfaceY: BOARD_THICKNESS,
        obstacles: boardObstacles(layout, BOARD_THICKNESS),
    }),
});
