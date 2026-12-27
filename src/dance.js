// Dances: a list of beats, each with a move, lights and a head position.
//   { beats: [{ move: 'left', lights: 'left', head: 'ahead' }, ...], size, music }
(function (root) {
  const MOVES = {
    rest: { label: 'Rest', go: [] },
    forward: { label: 'Forward', go: ['forward'] }, back: { label: 'Back', go: ['back'] },
    left: { label: 'Slide left', go: ['left'] }, right: { label: 'Slide right', go: ['right'] },
    spinLeft: { label: 'Spin left', go: ['spinLeft'] }, spinRight: { label: 'Spin right', go: ['spinRight'] },
    wiggle: { label: 'Wiggle', go: ['spinLeft', 'spinRight'] }, shimmy: { label: 'Shimmy', go: ['left', 'right'] }, rock: { label: 'Rock', go: ['back', 'forward'] },
  };
  const LIGHTS = { off: { label: 'Off', show: [0] }, both: { label: 'Both', show: [1] }, left: { label: 'Left', show: [2] }, right: { label: 'Right', show: [3] },
    flash: { label: 'Flash', show: [1, 0] }, swap: { label: 'Swap', show: [2, 3] } };
  const HEADS = { ahead: { label: 'Ahead', deg: 90 }, left: { label: 'Left', deg: 140 }, right: { label: 'Right', deg: 40 } };
  const SIZES = { small: .35, medium: .55, big: .8 }; // share of the beat spent moving

  const read = (text) => text.trim().split(/\s+/).map((b) => { const [move, lights = 'off', head = 'ahead'] = b.split('/'); return { move, lights, head }; });
  const STARTERS = {
    'Side shuffle': { size: 'medium', music: 'Robot march', beats: read('left/left right/right left/left right/right wiggle/flash rest/both wiggle/flash rest/off') },
    'Cat burglar': { size: 'small', music: 'Sneaky cat', beats: read('rest/off/left rest/off/right left/left/left rest/off/ahead rest/off/right rest/off/left right/right/right shimmy/swap/ahead') },
    'Spin cycle': { size: 'big', music: 'Siren', beats: read('spinLeft/swap spinLeft/swap spinRight/swap spinRight/swap rock/flash rock/flash wiggle/both rest/off') },
  };

  // Pairs that undo each other, so a random dance ends near where it began
  const PAIRS = [['forward', 'back'], ['back', 'forward'], ['left', 'right'], ['right', 'left'], ['spinLeft', 'spinRight'], ['spinRight', 'spinLeft'], ['wiggle', 'rest'], ['shimmy', 'wiggle'], ['rock', 'rest']];
  function surprise(random = Math.random) {
    const pick = (a) => a[Math.floor(random() * a.length)];
    return Array.from({ length: 4 }, () => pick(PAIRS)).flat().map((move, i, all) => {
      // The car looks ahead before going forward, so a turned head there would cost the beat.
      const free = move !== 'forward' && all[(i + 1) % 8] !== 'forward' && move !== 'rock';
      return { move, lights: pick(['both', 'left', 'right', 'flash', 'swap', 'off']), head: free ? pick(['ahead', 'left', 'right']) : 'ahead' };
    });
  }

  // Call beat(ms) on every beat of the music. act: { vec(name), drive(vec), lights(n), head(deg) }
  class Dancer {
    constructor(dance, act, { onBeat = () => {}, onEnd = () => {} } = {}) { Object.assign(this, { dance, act, onBeat, onEnd, n: 0, live: true, timers: [] }); }
    later(fn, ms) { this.timers.push(setTimeout(() => this.live && fn(), ms)); }
    beat(ms) {
      if (!this.live) return;
      this.timers.forEach(clearTimeout); this.timers = [];
      const { beats, size } = this.dance, i = this.n++ % beats.length, b = beats[i], still = this.act.vec('stop');
      this.onBeat(i);
      this.act.head(HEADS[b.head].deg);
      const show = LIGHTS[b.lights].show, go = MOVES[b.move].go;
      show.forEach((v, k) => k ? this.later(() => this.act.lights(v), ms * k / show.length) : this.act.lights(v));
      if (!go.length) this.act.drive(still);
      go.forEach((m, k) => {
        const start = ms * k / go.length, run = () => this.act.drive(this.act.vec(m));
        if (k) this.later(run, start); else run();
        this.later(() => this.act.drive(still), start + ms / go.length * SIZES[size]);
      });
    }
    stop() {
      if (!this.live) return;
      this.live = false; this.timers.forEach(clearTimeout);
      this.act.drive(this.act.vec('stop')); this.act.lights(0); this.act.head(90); this.onEnd();
    }
  }
  const api = { MOVES, LIGHTS, HEADS, SIZES, STARTERS, surprise, Dancer };
  if (typeof module !== 'undefined') module.exports = api; else root.Dance = api;
})(this);
