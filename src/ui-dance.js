// The Dance page. Shares helpers with ui.js and music with ui-music.js.
(() => {
  const { MOVES, LIGHTS, HEADS, STARTERS, surprise, Dancer } = Dance;
  const LANES = { move: { label: 'Move', all: MOVES, idle: 'rest' }, lights: { label: 'Lights', all: LIGHTS, idle: 'off' }, head: { label: 'Head', all: HEADS, idle: 'ahead' } };
  let dance = store.get('dance', null) || structuredClone(STARTERS['Side shuffle']);
  let picked = { lane: 'move', i: 0 }, dancer = null, eighth = 0;

  const saved = () => store.get('dances', STARTERS);
  const changed = () => { store.put('dance', dance); if (dancer) dancer.dance = dance; };

  function draw() {
    const cells = [document.createElement('span')];
    dance.beats.forEach((_, i) => cells.push(Object.assign(document.createElement('span'), { className: 'n', textContent: i + 1 })));
    for (const [lane, { label, all: options, idle }] of Object.entries(LANES)) {
      cells.push(Object.assign(document.createElement('span'), { textContent: label }));
      dance.beats.forEach((b, i) => {
        const c = document.createElement('button'), what = options[b[lane]].label;
        c.dataset.lane = lane; c.dataset.beat = i; c.textContent = what;
        c.className = `${lane === 'move' ? '' : 'minor'} ${b[lane] === idle ? 'idle' : ''}`;
        c.setAttribute('aria-label', `Beat ${i + 1}, ${label.toLowerCase()}: ${what}`);
        c.setAttribute('aria-pressed', picked.lane === lane && picked.i === i);
        cells.push(c);
      });
    }
    $('beats').replaceChildren(...cells);
    const lane = LANES[picked.lane];
    $('pick-title').textContent = `${lane.label} for beat ${picked.i + 1}`;
    $('pick').replaceChildren(...Object.entries(lane.all).map(([k, o]) => {
      const b = document.createElement('button'); b.textContent = o.label; b.dataset.pick = k; b.setAttribute('aria-pressed', dance.beats[picked.i][picked.lane] === k); return b;
    }));
    $('dance-size').value = dance.size;
    musicList();
  }
  function musicList() {
    const names = Tunes.names(), sel = $('dance-music');
    sel.replaceChildren(new Option('The loop open in Music', ''), ...names.map((n) => new Option(n, n)));
    sel.value = names.includes(dance.music) ? dance.music : '';
  }
  document.addEventListener('loops', musicList);

  $('beats').addEventListener('click', (e) => { const c = e.target.closest('[data-beat]'); if (c) { picked = { lane: c.dataset.lane, i: Number(c.dataset.beat) }; draw(); } });
  $('pick').addEventListener('click', (e) => {
    const k = e.target.dataset.pick; if (!k) return;
    dance.beats[picked.i][picked.lane] = k;
    picked.i = (picked.i + 1) % dance.beats.length; // straight on to the next beat
    changed(); draw();
  });
  $('dance-surprise').addEventListener('click', () => { dance.beats = surprise(); changed(); draw(); });
  $('dance-size').addEventListener('change', (e) => { dance.size = e.target.value; changed(); });
  $('dance-music').addEventListener('change', (e) => { dance.music = e.target.value; changed(); if (dancer) start(); });

  function start() {
    release(); send('halt');
    // The radar and cat both move the head, and signals blink, so borrow all three.
    send('set', { radar: false, cat: false, autoSignal: false }); send('signal', 0);
    const act = { vec: Moves.vec, drive: (v) => { routineVec = v; resolve(); }, lights: (n) => send('lights', n), head: (d) => send('look', d) };
    dancer = player = new Dancer(dance, act, {
      onBeat: (i) => all('#beats [data-beat]').forEach((c) => c.classList.toggle('now', Number(c.dataset.beat) === i)),
      onEnd: () => {
        dancer = player = null; routineVec = STILL; resolve();
        Tunes.stop();
        send('set', { radar: settings.radar, cat: settings.cat, autoSignal: settings.autoSignal });
        all('#beats .now').forEach((c) => c.classList.remove('now')); label(); notices();
      },
    });
    eighth = 0;
    Tunes.play(dance.music && Tunes.get(dance.music) || Tunes.get());
    label(); notices();
  }
  Tunes.onBeat((_, ms) => { if (dancer && eighth++ % 2 === 0) dancer.beat(ms * 2); }); // two steps to a beat
  Tunes.onEnd(() => dancer?.stop());
  const label = () => { $('dance-play').textContent = dancer ? 'Stop dancing' : 'Start dancing'; };
  $('dance-play').addEventListener('click', () => dancer ? halt() : start());

  function list() {
    $('dances').replaceChildren(...Object.keys(saved()).map((name) => {
      const li = document.createElement('li'), open = document.createElement('button'), del = document.createElement('button');
      open.textContent = name;
      open.addEventListener('click', () => { const on = !!dancer; dance = structuredClone(saved()[name]); $('dance-name').value = name; changed(); draw(); if (on) start(); });
      del.textContent = 'Delete'; del.setAttribute('aria-label', `Delete ${name}`);
      del.addEventListener('click', () => { const s = { ...saved() }; delete s[name]; store.put('dances', s); list(); });
      li.append(open, del); return li;
    }));
  }
  $('dance-form').addEventListener('submit', (e) => {
    e.preventDefault(); const name = $('dance-name').value.trim();
    if (name) { store.put('dances', { ...saved(), [name]: structuredClone(dance) }); list(); }
  });
  draw(); list();
})();
