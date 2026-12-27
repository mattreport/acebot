const $ = (id) => document.getElementById(id);
const all = (q) => [...document.querySelectorAll(q)];
const send = window.car.send;
const STILL = { y: 0, x: 0, r: 0 };
const same = (a, b) => a.y === b.y && a.x === b.x && a.r === b.r;
let state = { status: 'offline', dir: 'stop', vec: STILL };
let sensors = null;

// Small things worth remembering between launches
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  put(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* not essential */ } },
};

// ---- Car drawing
$('wheels').innerHTML = [[14,30,1],[152,30,-1],[14,150,-1],[152,150,1]].map(([x,y,lean], i) => `
  <g class="wheel" data-i="${i}">
    <clipPath id="c${i}"><rect x="${x}" y="${y}" width="34" height="62" rx="5"/></clipPath>
    <rect class="hub" x="${x < 100 ? 44 : 138}" y="${y + 20}" width="18" height="22"/>
    <rect class="tyre" x="${x}" y="${y}" width="34" height="62" rx="5"/>
    <g clip-path="url(#c${i})"><g class="tread">${[...Array(9)].map((_, k) => {
      const t = y - 28 + k * 14; return `<path class="roller" d="M${x - 2} ${t + (lean > 0 ? 0 : 20)}L${x + 36} ${t + (lean > 0 ? 20 : 0)}"/>`; }).join('')}</g></g>
    <path class="push" d="M${x < 100 ? 6 : 194} ${y + 17}l5 9h-3v20h-4v-20h-3z"/>
  </g>`).join('');
const wheels = [...document.querySelectorAll('.wheel')];
const treads = wheels.map((w) => w.querySelector('.tread'));
const roll = [0, 0, 0, 0];

// ---- Mat that moves under the car
const canvas = $('grid'), g = canvas.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let ox = 0, oy = 0, angle = 0, then = 0, dirty = true;
new ResizeObserver(() => { const d = devicePixelRatio; canvas.width = canvas.clientWidth * d; canvas.height = canvas.clientHeight * d; dirty = true; }).observe(canvas);
function drawMat() {
  const d = devicePixelRatio, w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w) return; // another page is showing
  const R = Math.hypot(w, h) + 60;
  const box = $('car').getBoundingClientRect(), my = box.top + box.height / 2 - canvas.getBoundingClientRect().top;
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
  g.translate(box.left + box.width / 2, my); g.rotate(-angle);
  const line = (step, width, alpha) => {
    g.beginPath(); g.lineWidth = width; g.globalAlpha = alpha; g.strokeStyle = '#3b7d76';
    const sx = -((ox % step) + step) % step, sy = ((oy % step) + step) % step;
    for (let p = -Math.ceil(R / step) * step; p <= R + step; p += step) {
      g.moveTo(p + sx, -R); g.lineTo(p + sx, R); g.moveTo(-R, p + sy); g.lineTo(R, p + sy);
    }
    g.stroke();
  };
  line(24, 1, .45); line(120, 2, 1); g.globalAlpha = 1;
}
function frame(now) {
  const dt = Math.min(50, now - then) / 1000; then = now;
  // Self-driving modes run on the car, so only show moves we sent.
  const k = $('speed').value / 255, { y: fwd, x, r } = Moves.fit(state.vec);
  const y = sensors?.braking ? Math.min(0, fwd) : fwd;
  const moving = !!(y || x || r) && !calm.matches;
  if (moving) {
    const c = Math.cos(angle), s = Math.sin(angle), v = 260 * k * dt;
    ox += (x * c + y * s) * v; oy += (y * c - x * s) * v; angle += r * 2.4 * k * dt;
    Moves.wheels({ y, x, r }).forEach((t, i) => { roll[i] = (roll[i] - t * 120 * k * dt) % 14; treads[i].setAttribute('transform', `translate(0 ${roll[i]})`); });
  }
  if (moving || dirty) { drawMat(); dirty = false; }
  drawRadar(now);
  pollGamepad();
  requestAnimationFrame(frame);
}

// ---- Radar
const scope = $('scope'), rg = scope.getContext('2d'), RANGE = 2000;
const echoes = new Map();
window.car.on('ping', (p) => { echoes.set(p.deg, { mm: p.mm, at: performance.now() }); $('head').setAttribute('transform', `rotate(${90 - p.deg} 100 54)`); });
function drawRadar(now) {
  if (!scope.offsetParent) return;
  const d = devicePixelRatio, w = scope.clientWidth, h = scope.clientHeight;
  if (scope.width !== Math.round(w * d) || scope.height !== Math.round(h * d)) { scope.width = Math.round(w * d); scope.height = Math.round(h * d); }
  const cx = w / 2, cy = h - 12, R = Math.min(w / 2 - 12, h - 22);
  const at = (deg, mm) => [cx + Math.cos(deg * Math.PI / 180) * mm / RANGE * R, cy - Math.sin(deg * Math.PI / 180) * mm / RANGE * R];
  rg.setTransform(d, 0, 0, d, 0, 0); rg.clearRect(0, 0, w, h);
  rg.strokeStyle = '#3b7d76'; rg.lineWidth = 1; rg.fillStyle = '#b9d3cf'; rg.font = '500 12px Overpass'; rg.textAlign = 'center';
  for (const m of [500, 1000, 1500, 2000]) { rg.beginPath(); rg.arc(cx, cy, m / RANGE * R, Math.PI, 0); rg.stroke(); }
  rg.fillText('1 m', cx + R / 2, cy + 11); rg.fillText('2 m', cx + R - 6, cy + 11);
  if (settings.brake) { rg.strokeStyle = '#f0857a'; rg.lineWidth = 2; rg.beginPath(); rg.arc(cx, cy, settings.brakeCm * 10 / RANGE * R, -Math.PI * .6, -Math.PI * .4); rg.stroke(); }
  for (const [deg, e] of echoes) {
    const age = (now - e.at) / 4000;
    if (age > 1) { echoes.delete(deg); continue; }
    rg.globalAlpha = (1 - age) * .5; rg.strokeStyle = '#8fc4bc'; rg.lineWidth = 1.5;
    const seen = e.mm && e.mm < RANGE, [x, y] = at(deg, seen ? e.mm : RANGE);
    rg.beginPath(); rg.moveTo(cx, cy); rg.lineTo(x, y); rg.stroke();
    if (seen) { rg.globalAlpha = 1 - age * .8; rg.fillStyle = '#f6c414'; rg.beginPath(); rg.arc(x, y, 5, 0, 7); rg.fill(); }
  }
  rg.globalAlpha = 1; rg.fillStyle = '#fff'; rg.beginPath(); rg.arc(cx, cy, 4, 0, 7); rg.fill();
  const e = echoes.get(90), cm = e && Math.round(e.mm / 10);
  $('ahead').textContent = sensors?.braking ? `Auto-brake: something ${cm || 'very close'}${cm ? ' cm' : ''} ahead` : !e ? 'Looking ahead' : !cm ? 'Clear ahead' : `${cm} cm ahead`;
  $('radar').classList.toggle('brake', !!sensors?.braking);
}

// ---- Driving. Keyboard, pointer, gamepad and routines all resolve to one vector.
const keys = new Set();
let pointerDir = null, padVec = STILL, routineVec = STILL, wanted = STILL;
let player = null, recorder = null;
const held = (...c) => c.some((k) => keys.has(k)) ? 1 : 0;
function byHand() {
  if (pointerDir) return Moves.vec(pointerDir);
  const v = { y: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'), x: held('KeyD') - held('KeyA'), r: held('KeyE', 'ArrowRight') - held('KeyQ', 'ArrowLeft') };
  if (v.r && (v.y || v.x)) v.r *= .45; // both together make a curve
  return v.y || v.x || v.r ? v : padVec;
}
function resolve() {
  const hand = byHand();
  if (player && !same(hand, STILL)) player.stop(); // taking the wheel ends a routine
  const next = player ? routineVec : hand;
  if (same(next, wanted)) return;
  wanted = next;
  recorder?.move(wanted, performance.now());
  send('drive', wanted);
}
// Keep confirming a held control; the app stops the car if this goes quiet.
setInterval(() => { if (!same(wanted, STILL)) send('drive', wanted); }, 100);
function release() { player?.stop(); keys.clear(); pointerDir = null; padVec = STILL; resolve(); }
let padLock = false; // after Stop, sticks must return to centre before they drive again
function halt() { release(); padLock = true; send('halt'); }

const DRIVE_KEYS = new Set(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
const typing = (e) => e.target.matches('input:not([type=range]):not([type=checkbox]), select');
addEventListener('keydown', (e) => {
  if (e.code === 'Escape') return halt();
  if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) halt(); return; }
  if (DRIVE_KEYS.has(e.code)) { e.preventDefault(); if (!e.repeat) { keys.add(e.code); resolve(); } return; }
  if (e.code === 'Minus') return nudgeSpeed(-15);
  if (e.code === 'Equal') return nudgeSpeed(15);
  if (e.repeat) return;
  if (e.code === 'KeyL') $('lights').click();
  if (e.code === 'KeyF' && !$('addons').hidden) $('shoot').click();
  if (e.code === 'KeyH') horn();
});
addEventListener('keyup', (e) => { if (e.code === 'Space' && !typing(e)) e.preventDefault(); keys.delete(e.code); resolve(); });
addEventListener('blur', release);

document.querySelectorAll('[data-dir]').forEach((b) => {
  b.addEventListener('pointerdown', (e) => { if (e.button) return; b.setPointerCapture(e.pointerId); pointerDir = b.dataset.dir; resolve(); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => { pointerDir = null; resolve(); });
  // Enter on a focused arrow drives while held
  b.addEventListener('keydown', (e) => { if (e.code === 'Enter' && !e.repeat) { pointerDir = b.dataset.dir; resolve(); } });
  b.addEventListener('keyup', (e) => { if (e.code === 'Enter') { pointerDir = null; resolve(); } });
  b.addEventListener('blur', () => { pointerDir = null; resolve(); });
});
$('stop').addEventListener('click', halt); $('stop-top').addEventListener('click', halt);
// Give the keys back to driving once a list has been used
all('select').forEach((s) => s.addEventListener('change', () => s.blur()));

let padButtons = [];
function pollGamepad() {
  const pad = navigator.getGamepads().find((p) => p && p.connected);
  if (!pad) { if (!same(padVec, STILL)) { padVec = STILL; resolve(); } return; }
  const [x = 0, y = 0, rx = 0] = pad.axes, b = pad.buttons.map((q) => q.pressed);
  // Push further to go faster. Steps of a tenth keep the messages down.
  const soft = (v) => Math.abs(v) < .18 ? 0 : Math.round(v * 10) / 10 || 0;
  const flat = (v) => Math.abs(v) < .3 ? 0 : v; // makes straight lines easy
  let next = { y: soft(-y), x: soft(flat(x)), r: soft(rx) };
  if (next.r && (next.y || next.x)) next.r *= .6;
  if (same(next, STILL)) next = { y: (b[12] ? 1 : 0) - (b[13] ? 1 : 0), x: (b[15] ? 1 : 0) - (b[14] ? 1 : 0), r: 0 };
  if (padLock) { if (same(next, STILL)) padLock = false; next = STILL; }
  const pressed = (i) => b[i] && !padButtons[i];
  if (pressed(1)) { padButtons = b; return halt(); }
  if (pressed(3)) $('lights').click();
  if (pressed(7) && !$('addons').hidden) $('shoot').click();
  if (pressed(0)) horn();
  if (pressed(4)) nudgeSpeed(-15);
  if (pressed(5)) nudgeSpeed(15);
  padButtons = b;
  if (!same(next, padVec)) { padVec = next; resolve(); }
}
const padNote = () => { $('pad').textContent = navigator.getGamepads().some(Boolean)
  ? 'Gamepad ready. Left stick drives, right stick spins, A is the horn, B stops, Y toggles lights, bumpers change speed.'
  : 'Plug in a gamepad to drive with its sticks.'; };
addEventListener('gamepadconnected', padNote); addEventListener('gamepaddisconnected', padNote);

// ---- Drive controls
function setSpeed(v) { $('speed-out').textContent = v; send('speed', Number(v)); }
function nudgeSpeed(d) { $('speed').value = Number($('speed').value) + d; setSpeed($('speed').value); }
let speedTimer;
$('speed').addEventListener('input', (e) => { $('speed-out').textContent = e.target.value; clearTimeout(speedTimer); speedTimer = setTimeout(() => setSpeed(e.target.value), 60); });
let servoTimer;
$('servo').addEventListener('input', (e) => { $('servo-out').textContent = `${e.target.value}°`; clearTimeout(servoTimer); servoTimer = setTimeout(() => send(state.enhanced ? 'look' : 'servo', Number(e.target.value)), 60); });
$('connect-form').addEventListener('submit', (e) => { e.preventDefault(); send('connect', { host: $('host').value.trim(), port: Number($('port').value), speed: Number($('speed').value) }); });
$('practice').addEventListener('click', () => send('practice', { speed: Number($('speed').value) }));
$('connect-home').addEventListener('click', () => send('connect', { host: store.get('homeIp'), port: 100, speed: Number($('speed').value) }));
$('disconnect').addEventListener('click', () => send('disconnect'));
$('lights').addEventListener('click', () => { recorder?.event(state.lights ? 'lightsOff' : 'lightsOn', performance.now()); send('lights', state.lights ? 0 : 1); });
function horn() { if (!state.enhanced) return; recorder?.event('horn', performance.now()); send('horn'); }
$('horn').addEventListener('click', horn);
$('signals').addEventListener('click', (e) => { const n = Number(e.target.dataset.signal); if (n) send('signal', state.signal === n ? 0 : n); });
$('shoot').addEventListener('click', () => send('shoot'));
$('nudge').addEventListener('change', (e) => send('nudge', e.target.checked));
const isMode = (m) => m === 'line' ? !!state.mode?.startsWith('line') : state.mode === m;
$('line2').checked = store.get('line2', false); $('line2').addEventListener('change', (e) => store.put('line2', e.target.checked));
$('modes').addEventListener('click', (e) => { const m = e.target.dataset.mode; if (m) { release(); send('mode', isMode(m) ? null : m === 'line' ? ($('line2').checked ? 'line2' : 'line3') : m); } });
$('tunes').addEventListener('click', (e) => { const n = e.target.dataset.tune; if (n) { recorder?.event(`tune${n}`, performance.now()); send('tune', Number(n)); } });

function showCamera(on) {
  $('camera').hidden = !on; $('feed-note').hidden = true; $('feed').hidden = !on;
  $('cam').setAttribute('aria-pressed', on); $('cam').textContent = on ? 'Hide camera' : 'Show camera';
  if (on) $('feed').src = $('cam-url').value; else $('feed').removeAttribute('src');
}
$('cam').addEventListener('click', () => showCamera($('camera').hidden));
$('feed').addEventListener('error', () => { if ($('camera').hidden) return; $('feed').hidden = true; $('feed-note').hidden = false; $('feed-note').textContent = 'No picture from this address. Check the camera module is fitted and the address is right.'; });

// ---- Pages
$('tabs').addEventListener('click', (e) => e.target.dataset.tab && openTab(e.target.dataset.tab));
function openTab(name) {
  all('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === name));
  all('.tab').forEach((t) => { t.hidden = state.status !== 'online' || t.id !== `tab-${name}`; });
  document.body.dataset.page = name;
  document.querySelector(`[data-slot=${name}]`)?.append($('radar')); // one radar, shown wherever it's useful
  dirty = true;
}
const tabNow = () => document.querySelector('[data-tab][aria-selected=true]').dataset.tab;

// ---- Settings, kept here and sent to the car whenever it connects
const settings = { brake: true, brakeCm: 25, edge: false, radar: true, cat: false, autoSignal: true, swapLights: false, ...store.get('settings', {}) };
settings.edge = false; // re-arm by hand each time, over the floor it was set up on
function change(patch) { Object.assign(settings, patch); store.put('settings', settings); showSettings(); send('set', patch); }
function showSettings() {
  all('[data-set]').forEach((i) => { i.checked = settings[i.dataset.set]; });
  $('brakeCm').value = settings.brakeCm; $('brakeCm-out').textContent = `${settings.brakeCm} cm`;
}
all('[data-set]').forEach((i) => i.addEventListener('change', () => change({ [i.dataset.set]: i.checked })));
$('brakeCm').addEventListener('input', (e) => change({ brakeCm: Number(e.target.value) }));
send('set', settings); showSettings();

$('beginner').checked = store.get('beginner', false);
function beginner() {
  const on = $('beginner').checked;
  store.put('beginner', on); document.body.classList.toggle('beginner', on);
  $('speed').max = on ? 160 : 255;
  if (Number($('speed-out').textContent) > Number($('speed').value)) setSpeed($('speed').value);
  if (on) { if (document.querySelector('[aria-selected=true]').classList.contains('adv')) openTab('drive'); $('show-addons').checked = false; $('show-addons').dispatchEvent(new Event('change')); if (!settings.brake) change({ brake: true }); }
}
$('beginner').addEventListener('change', beginner);
$('show-addons').checked = store.get('addons', false);
$('show-addons').addEventListener('change', (e) => { $('addons').hidden = !e.target.checked; store.put('addons', e.target.checked); if (!e.target.checked) showCamera(false); });
$('addons').hidden = !$('show-addons').checked;

// ---- Line sensor
all('[data-cal]').forEach((b) => b.addEventListener('click', () => { release(); if (b.dataset.cal === 'reset') change({ edge: false }); send('calibrate', b.dataset.cal); }));
window.car.on('sensors', (s) => {
  sensors = s;
  [...$('line').children].forEach((d, i) => {
    d.classList.toggle('tape', s.onTape[i]);
    d.firstChild.textContent = ['Left', 'Middle', 'Right'][i]; d.lastChild.textContent = `${s.line[i]} ${s.onTape[i] ? 'tape' : 'floor'}`;
  });
  $('line-note').textContent = s.overEdge && s.edgeOn ? 'Edge guard: no floor here. Reverse to get clear.'
    : s.tapeReady ? 'Using your saved floor and tape readings.' : 'Using the factory cutoff of 2000. Save floor and tape for better results.';
  notices();
});

// ---- Routines
const { TIMED, INSTANT, Recorder, Player } = Routines;
let routine = { steps: [], speed: null };
$('add-what').innerHTML = [['Moves', TIMED], ['Extras', INSTANT]].map(([l, o]) => `<optgroup label="${l}">${Object.entries(o).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</optgroup>`).join('');
function showSteps() {
  $('steps').replaceChildren(...routine.steps.map((s, i) => {
    const li = document.createElement('li'), label = TIMED[s.do] || INSTANT[s.do] || 'Stick move';
    li.append(label);
    if ('secs' in s) {
      const t = Object.assign(document.createElement('input'), { type: 'number', min: .1, max: 60, step: .1, value: s.secs });
      t.setAttribute('aria-label', `Seconds for ${label}`);
      t.addEventListener('change', () => { s.secs = Math.min(60, Math.max(.05, Number(t.value) || .1)); t.value = s.secs; }); li.append(t);
    }
    const button = (text, name, fn) => { const b = document.createElement('button'); b.textContent = text; b.setAttribute('aria-label', `${name} ${label}`); b.addEventListener('click', () => { player?.stop(); fn(); showSteps(); }); return b; };
    li.append(button('↑', 'Move up', () => { if (i) routine.steps.splice(i - 1, 0, ...routine.steps.splice(i, 1)); }), button('✕', 'Remove', () => routine.steps.splice(i, 1)));
    return li;
  }));
  const none = !routine.steps.length;
  $('steps-empty').hidden = !none; $('play').disabled = none || !!recorder; $('clear').hidden = none;
}
$('add').addEventListener('click', () => { const what = $('add-what').value; routine.steps.push(what in TIMED ? { do: what, secs: 1 } : { do: what }); showSteps(); });
$('clear').addEventListener('click', () => { player?.stop(); routine = { steps: [], speed: null }; showSteps(); });
$('rec').addEventListener('click', () => {
  if (recorder) { routine = { steps: recorder.finish(performance.now()), speed: Number($('speed').value) }; recorder = null; }
  else { release(); recorder = new Recorder(Moves, performance.now()); }
  $('rec').textContent = recorder ? 'Finish recording' : 'Record driving'; $('rec').setAttribute('aria-pressed', !!recorder);
  showSteps(); notices();
});
$('play').addEventListener('click', () => {
  if (player?.steps) return halt();
  release(); send('halt');
  if (routine.speed) { $('speed').value = routine.speed; setSpeed($('speed').value); }
  const act = {
    vec: Moves.vec, drive: (v) => { routineVec = v; resolve(); },
    event: (n) => n === 'horn' ? send('horn') : n.startsWith('tune') ? send('tune', Number(n[4])) : send('lights', n === 'lightsOn' ? 1 : 0),
  };
  player = new Player(routine.steps.map((s) => ({ ...s })), act, {
    loop: $('loop').checked,
    onStep: (i) => [...$('steps').children].forEach((li, k) => li.classList.toggle('now', k === i)),
    onEnd: () => { player = null; routineVec = STILL; resolve(); $('play').textContent = 'Play'; all('#steps .now').forEach((li) => li.classList.remove('now')); notices(); },
  });
  $('play').textContent = 'Stop';
  player.start(); notices();
});
function showSaved() {
  const saved = store.get('routines', {});
  $('saved').replaceChildren(...Object.keys(saved).map((name) => {
    const li = document.createElement('li'), open = document.createElement('button'), del = document.createElement('button');
    open.textContent = name; open.addEventListener('click', () => { player?.stop(); routine = structuredClone(saved[name]); $('routine-name').value = name; showSteps(); });
    del.textContent = 'Delete'; del.setAttribute('aria-label', `Delete ${name}`);
    del.addEventListener('click', () => { const s = store.get('routines', {}); delete s[name]; store.put('routines', s); showSaved(); });
    li.append(open, del); return li;
  }));
}
$('save-form').addEventListener('submit', (e) => {
  e.preventDefault(); const name = $('routine-name').value.trim();
  if (!name || !routine.steps.length) return;
  store.put('routines', { ...store.get('routines', {}), [name]: routine }); showSaved();
});
showSteps(); showSaved();

// ---- Home Wi-Fi
$('wifi-form').addEventListener('submit', (e) => { e.preventDefault(); send('joinWifi', { ssid: $('ssid').value, password: $('wifi-pass').value }); $('wifi-pass').value = ''; });
$('wifi-forget').addEventListener('click', () => { store.put('homeIp', null); send('forgetWifi'); });
function showWifi() {
  const w = state.wifi || {};
  if (w.status === 'ok' && !state.practice) store.put('homeIp', w.ip);
  $('wifi-now').textContent = { ok: `On your home network at ${w.ip}. Put this computer on the same network and connect there to keep your internet.`,
    joining: 'Joining. The car may drop off for a moment while it switches channel. Reconnect if it does.',
    failed: 'Could not join. Check the name and password, and that the network is 2.4 GHz.' }[w.status] || 'Not set up. Only the car\'s own network is on.';
  $('wifi-forget').hidden = !w.status || w.status === 'none';
  const ip = store.get('homeIp'); $('connect-home').hidden = !ip; $('connect-home').textContent = `Connect over home Wi-Fi (${ip})`;
}

const PROBLEMS = {
  'tape-same': 'Floor and tape read about the same. Use darker tape or a lighter floor, then save both again.',
  'air-same': 'Floor and air read about the same here, so edge guard can\'t work on this surface.',
  'edge-uncalibrated': 'Save floor and air readings before turning on edge guard.',
  'wifi-bad': 'That network name or password is too long.',
};
let problem = null;
function notices() {
  const on = state.status === 'online';
  $('notice').textContent = !on ? '' : problem ? PROBLEMS[problem] || problem
    : sensors?.overEdge && sensors.edgeOn ? 'Edge guard stopped the car. Reverse to get clear.'
    : sensors?.braking ? 'Auto-brake is on. Turn, slide or back up.'
    : recorder ? 'Recording. Drive the route, then finish recording.' : player ? `${player.steps ? 'Playing a routine' : 'Dancing'}. Press Space to stop.`
    : state.tune ? 'Playing a tune. The car can\'t drive until it finishes.'
    : state.mode && state.mode !== 'guard' ? `${MODE_NAMES[state.mode]}. Press Space to stop.` : '';
}

const ERRORS = {
  lost: 'The connection dropped. The car stops itself within a few seconds.',
  ECONNREFUSED: 'Found something at that address, but it is not running a car program that accepts control.',
  timeout: 'No answer from the car. Check this computer is on the ESP32-CAR network.',
};
const MODE_NAMES = { avoid: 'Avoiding obstacles', follow: 'Following whatever is in front', line2: 'Following a line', line3: 'Following a line' };
const LATEST = 2.3;
const DEFAULT_HINT = $('hint').innerHTML;

let seenProblem = 0, problemTimer;
window.car.on('state', (s) => {
  const was = state.status;
  state = s;
  const on = s.status === 'online';
  document.body.classList.toggle('enhanced', !!s.enhanced);
  $('status').textContent = on ? (s.practice ? 'Practice car' : 'Connected') : s.status === 'connecting' ? 'Connecting…' : 'Not connected';
  document.body.classList.toggle('offline', !on);
  $('connect').disabled = s.status === 'connecting'; $('connect').textContent = s.status === 'connecting' ? 'Connecting…' : 'Connect';
  if (s.error) $('hint').textContent = ERRORS[s.error] || `Could not reach the car (${s.error}). Check this computer is on the ESP32-CAR network.`;
  else $('hint').innerHTML = DEFAULT_HINT;
  if (!on && was === 'online') { release(); if (recorder) $('rec').click(); showCamera(false); sensors = null; echoes.clear(); $('head').removeAttribute('transform'); }
  if (on !== (was === 'online')) { openTab(on ? 'drive' : tabNow()); dirty = true; if (settings.edge) { settings.edge = false; showSettings(); send('set', { edge: false }); } }
  $('radar').hidden = !s.enhanced;
  $('speed').value = s.speed; $('speed-out').textContent = s.speed;
  $('program').textContent = s.practice ? 'This is the practice car.' : s.enhanced ? `Running acebot ${s.version}.${parseFloat(s.version) < LATEST ? ` Version ${LATEST} adds guard mode and separate lights. Steps are in firmware/README.md.` : ''}` : 'Running the ACEBOTT program. The acebot car program adds radar, auto-brake, a horn and more. See firmware/README.md.';
  $('servo-name').textContent = s.enhanced ? 'Turn head' : 'Tilt servo';
  $('lights').setAttribute('aria-pressed', !!s.lights); all('.lamp').forEach((l, i) => l.classList.toggle('lit', s.lights === 1 || s.lights === i + 2));
  all('[data-signal]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.signal) === s.signal));
  all('[data-mode]').forEach((b) => { b.setAttribute('aria-pressed', isMode(b.dataset.mode)); b.disabled = !!s.tune; });
  all('[data-tune]').forEach((b) => { b.setAttribute('aria-pressed', Number(b.dataset.tune) === s.tune); b.disabled = !!s.tune; });
  const slide = Moves.nearest({ ...s.vec, r: 0 }), spin = s.vec.r < 0 ? 'spinLeft' : s.vec.r > 0 ? 'spinRight' : null;
  all('[data-dir]').forEach((b) => b.classList.toggle('on', b.dataset.dir === slide || b.dataset.dir === spin));
  Moves.wheels(Moves.fit(s.vec)).forEach((t, i) => {
    wheels[i].classList.toggle('live', Math.abs(t) > .05);
    const p = wheels[i].querySelector('.push'), y = i < 2 ? 61 : 181;
    p.setAttribute('transform', t < 0 ? `rotate(180 ${i % 2 ? 194 : 6} ${y})` : '');
  });
  if (s.problem && s.problem.at !== seenProblem) {
    seenProblem = s.problem.at; problem = s.problem.code;
    if (problem === 'edge-uncalibrated') { settings.edge = false; showSettings(); }
    clearTimeout(problemTimer); problemTimer = setTimeout(() => { problem = null; notices(); }, 7000);
  }
  showWifi(); notices();
});
beginner(); showWifi();
requestAnimationFrame(frame);
