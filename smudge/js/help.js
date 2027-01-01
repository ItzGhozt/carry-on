import { h, sheet, DEVICE } from '../../kit/ui.js';
import { VERSION } from './version.js';
const T = (t, ...p) => h('section', h('h3', t), p.map(x => h('p', x)));
export function help() {
  sheet({ title: 'How to use Smudge', cls: 'help', body: h('div',
    T('Drawing', 'Pick a brush on the left. Tap it again to see every brush. The two sliders under the tools set size and strength.', 'Pause at the end of a stroke to turn it into a clean line, curve, circle or box. Keep holding to stretch it.'),
    T('Fingers', 'Two fingers, and only two, move, zoom and turn the canvas. Pinch in quickly to fit it to the screen. Tap the lock at the top to keep it still.', 'Tap with two fingers to undo, three to redo, four to hide the tools.', 'Touch and hold with a finger to pick a colour from the canvas.'),
    T('Apple Pencil Pro', 'Pressure and lean change every brush. Hold the tip just above the glass to see the brush size before you touch.', 'Rolling the Pencil turns flat brushes, but Safari keeps this switched off for now. Try Settings, Apps, Safari, Advanced, Feature Flags, and look for barrel roll or twist. Apple does not give squeeze and double tap to web apps, so those cannot work here.'),
    T('Animation', 'Tap the film strip at the top. Each frame is a new drawing, and onion skins show the frames around it.', 'Bring to life takes one drawing and makes it move: wobble, sway, wave, bounce and more. Pick a layer, choose a movement, then tap Make animation.', 'To keep a background still, open its layer options and choose Same on every frame.'),
    T('Layers', 'Tap a layer to use it, tap again for opacity and blending. Drag the handle to reorder. The dots hold everything else, like clipping, locking and merging.'),
    T('Brushes from elsewhere', 'Open the brush list and tap Import. Procreate brushes and brush sets, Photoshop .abr files and ordinary pictures all work. The shape, texture and main settings come across, but they will not feel exactly the same as in the app they were made for.'),
    T('Keeping your art safe', `Every stroke is saved on this ${DEVICE} within a moment. Deleting the app from your Home Screen deletes the artwork with it, so make a backup now and then: open the gallery menu and choose Back up everything, then save the file to iCloud Drive.`),
    h('p.k-note', 'With a keyboard: B brush, S smudge, E eraser, G fill, L select, V move, F mirror view, [ and ] size, Command Z undo.'), h('p.k-note', 'Smudge version ' + VERSION)), actions: [{ label: 'Close', main: true }] });
}
