// The Music tab. Shares helpers with ui.js.
(() => {
  let loop = store.get('loop', null) || structuredClone(Music.STARTERS['Robot march']);
  let playing = null; // 'car' or 'here'
  let at = -1, paint = null;

  // ---- This computer's speaker
  let audio, gain;
  function speaker() {
    if (!audio) { audio = new AudioContext(); gain = audio.createGain(); gain.gain.value = .06; gain.connect(audio.destination); }
    audio.resume(); return audio;
  }
  function beep(n, start, secs) {
    const o = speaker().createOscillator(); o.type = 'square'; o.frequency.value = Music.hz(n);
    o.connect(gain); o.start(start); if (secs) o.stop(start + secs);
    return o;
  }
  let clock, next, step, queued = [];
  function schedule() { // look slightly ahead so a busy screen can't upset the rhythm
    while (next < audio.currentTime + .12) {
      const len = Music.stepMs(loop.bpm) / 1000, n = loop.notes[step], after = loop.notes[(step + 1) % loop.notes.length];
      if (n) queued.push(beep(n, next, loop.join && n === after ? len : len - Math.min(.025, len / 4)));
      queued = queued.slice(-4);
      const shown = step; setTimeout(() => { if (playing === 'here') mark(shown); }, Math.max(0, next - audio.currentTime) * 1000);
      next += len; step = (step + 1) % loop.notes.length;
    }
  }

  // ---- Playing
  const here = () => state.practice || !state.enhanced || $('loop-here').checked;
  const forCar = () => ({ notes: loop.notes, ms: Music.stepMs(loop.bpm), join: loop.join });
  function start() {
    stop();
    playing = here() ? 'here' : 'car';
    if (playing === 'car') send('loop', forCar());
    else { step = 0; next = speaker().currentTime + .05; clock = setInterval(schedule, 25); schedule(); }
    label();
  }
  function stop() {
    if (playing === 'car') send('loop', null);
    clearInterval(clock); queued.forEach((o) => { try { o.stop(); } catch { /* already done */ } }); queued = [];
    playing = null; mark(-1); label();
  }
  function label() { $('loop-play').textContent = playing ? 'Stop loop' : 'Play loop'; }
  function changed() {
    store.put('loop', loop);
    if (playing === 'car') send('loop', forCar());
  }
  let live = null;
  function hold(n) {
    letGo();
    if (here()) live = beep(n, speaker().currentTime); else { live = 'car'; send('note', n); }
  }
  function letGo() { if (!live) return; if (live === 'car') send('note', 0); else live.stop(); live = null; }

  // ---- The grid
  function draw() {
    const lines = Music.rows(loop.scale), n = loop.notes.length, roll = $('roll');
    roll.style.gridTemplateColumns = `38px repeat(${n}, 1fr)`;
    roll.replaceChildren(...lines.flatMap((note) => {
      const key = document.createElement('button');
      key.className = `name${note % 12 ? '' : ' c'}`; key.textContent = Music.name(note); key.setAttribute('aria-label', `Play ${Music.name(note)}`);
      const up = () => { key.classList.remove('down'); letGo(); };
      key.addEventListener('pointerdown', (e) => { key.setPointerCapture(e.pointerId); key.classList.add('down'); hold(note); });
      for (const t of ['pointerup', 'pointercancel', 'blur']) key.addEventListener(t, up);
      key.addEventListener('keydown', (e) => { if (e.code === 'Enter' && !e.repeat) { key.classList.add('down'); hold(note); } });
      key.addEventListener('keyup', (e) => { if (e.code === 'Enter') up(); });
      return [key, ...loop.notes.map((_, i) => {
        const c = document.createElement('button');
        c.dataset.step = i; c.dataset.note = note; c.tabIndex = -1; c.setAttribute('aria-label', `${Music.name(note)}, step ${i + 1}`);
        return c;
      })];
    }));
    shade();
    $('tempo').value = loop.bpm; $('tempo-out').textContent = `${loop.bpm} beats a minute`;
    $('scale').value = loop.scale; $('loop-steps').value = n; $('join').checked = loop.join;
  }
  function shade() {
    for (const c of $('roll').querySelectorAll('[data-step]')) {
      const i = Number(c.dataset.step), on = loop.notes[i] === Number(c.dataset.note);
      c.className = `${on ? 'on' : ''} ${i === at ? 'at' : ''} ${Math.floor(i / 4) % 2 ? 'beat' : ''}`; c.setAttribute('aria-pressed', on);
    }
  }
  function mark(i) { at = i; shade(); }
  function put(cell) {
    const i = Number(cell.dataset.step), n = Number(cell.dataset.note);
    if (loop.notes[i] === (paint === 'erase' ? n : 0) || (paint === 'draw' && loop.notes[i] !== n)) {
      if (paint === 'erase') loop.notes[i] = 0;
      else { loop.notes[i] = n; if (!playing) { hold(n); setTimeout(letGo, 130); } }
      changed(); shade();
    }
  }
  $('roll').addEventListener('pointerdown', (e) => {
    const c = e.target.closest('[data-step]'); if (!c) return;
    paint = loop.notes[c.dataset.step] === Number(c.dataset.note) ? 'erase' : 'draw'; put(c);
  });
  $('roll').addEventListener('pointermove', (e) => {
    if (!paint) return;
    const c = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-step]'); if (c) put(c);
  });
  for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, () => { paint = null; });

  // ---- Controls
  $('scale').innerHTML = Object.entries(Music.SCALES).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join('');
  $('loop-play').addEventListener('click', () => playing ? stop() : start());
  $('loop-clear').addEventListener('click', () => { loop.notes = loop.notes.map(() => 0); changed(); shade(); });
  $('loop-here').addEventListener('change', () => { if (playing) start(); });
  $('tempo').addEventListener('input', (e) => { loop.bpm = Number(e.target.value); $('tempo-out').textContent = `${loop.bpm} beats a minute`; changed(); });
  $('scale').addEventListener('change', (e) => { loop.scale = e.target.value; loop.notes = Music.snap(loop.notes, loop.scale); changed(); draw(); });
  $('loop-steps').addEventListener('change', (e) => { loop.notes = Music.resize(loop.notes, Number(e.target.value)); if (playing) step %= loop.notes.length; changed(); draw(); });
  $('join').addEventListener('change', (e) => { loop.join = e.target.checked; changed(); });

  const saved = () => store.get('loops', Music.STARTERS);
  function list() {
    $('loops').replaceChildren(...Object.keys(saved()).map((name) => {
      const li = document.createElement('li'), open = document.createElement('button'), del = document.createElement('button');
      open.textContent = name;
      open.addEventListener('click', () => { loop = structuredClone(saved()[name]); step = 0; $('loop-name').value = name; changed(); draw(); });
      del.textContent = 'Delete'; del.setAttribute('aria-label', `Delete ${name}`);
      del.addEventListener('click', () => { const s = { ...saved() }; delete s[name]; store.put('loops', s); list(); });
      li.append(open, del); return li;
    }));
  }
  $('loop-form').addEventListener('submit', (e) => {
    e.preventDefault(); const name = $('loop-name').value.trim();
    if (name) { store.put('loops', { ...saved(), [name]: structuredClone(loop) }); list(); }
  });

  window.car.on('step', (i) => { if (playing === 'car') mark(i); });
  let was = '';
  window.car.on('state', (s) => {
    const kind = s.status !== 'online' ? '' : s.practice ? 'practice' : !s.enhanced ? 'stock' : parseFloat(s.version) < 2.2 ? 'old' : 'car';
    if (kind === was) return;
    if (playing) stop();
    was = kind;
    $('loop-here').disabled = kind !== 'car'; if (kind !== 'car') $('loop-here').checked = true; else $('loop-here').checked = false;
    $('music-note').textContent = { practice: 'The practice car plays through this computer.', stock: "The ACEBOTT program can't play your own music, so it plays here. Load the acebot car program to hear it on the car.",
      old: 'The car needs acebot 2.2 for music, so it plays here for now. Steps are in firmware/README.md.' }[kind] || '';
  });
  draw(); list(); label();
})();
