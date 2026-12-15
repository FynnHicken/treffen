/** Monopoly am Spieltisch: Brett, Urkunden und Figuren aus den vorhandenen Bildern/Modellen, der Rest ist die Engine. */
import { startTable } from '@treffen/tabletop';
import { createBoard } from './board';
import { createPiece, MATERIAL } from './pieces';

startTable({
    id: 'monopoly2', title: 'Monopoly',
    tableSize: 16,
    board: createBoard,
    piece: createPiece,
    noteUrl: v => `${MATERIAL}/bills/geldschein_${v}.png`,
    hint: 'Alles zum Anfassen: ziehen oder antippen · Karte antippen: groß ansehen · Handeln: Karte oder Schein zum Mitspieler ziehen',
    texts: { rejected: 'Das geht gerade nicht.' },
});
