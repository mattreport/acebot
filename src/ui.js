const $ = (id) => document.getElementById(id);
const send = window.car.send;
let state = { status: 'offline', dir: 'stop' };

// Which way each wheel turns for each move: [front left, front right, rear left, rear right]
const WHEELS = {
  stop:[0,0,0,0], forward:[1,1,1,1], back:[-1,-1,-1,-1], left:[-1,1,1,-1], right:[1,-1,-1,1],
  forwardLeft:[0,1,1,0], forwardRight:[1,0,0,1], backLeft:[-1,0,0,-1], backRight:[0,-1,-1,0],
  spinLeft:[-1,1,-1,1], spinRight:[1,-1,1,-1],
};
// Travel of the car: x right, y forward, r clockwise
const TRAVEL = {
  stop:[0,0,0], forward:[0,1,0], back:[0,-1,0], left:[-1,0,0], right:[1,0,0],
  forwardLeft:[-.7,.7,0], forwardRight:[.7,.7,0], backLeft:[-.7,-.7,0], backRight:[.7,-.7,0],
  spinLeft:[0,0,-1], spinRight:[0,0,1],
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
  const d = devicePixelRatio, w = canvas.clientWidth, h = canvas.clientHeight, R = Math.hypot(w, h) / 2 + 60;
  const cy = $('car').getBoundingClientRect(), my = cy.top + cy.height / 2;
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
  g.translate(w / 2, my); g.rotate(-angle);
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
  // Auto modes run on the car and report nothing back, so only show moves we sent.
  const k = $('speed').value / 255, [x, y, r] = TRAVEL[state.dir], moving = state.dir !== 'stop' && !calm.matches;
  if (moving) {
    const c = Math.cos(angle), s = Math.sin(angle), v = 260 * k * dt;
    ox += (x * c + y * s) * v; oy += (y * c - x * s) * v; angle += r * 2.4 * k * dt;
    WHEELS[state.dir].forEach((t, i) => { roll[i] = (roll[i] - t * 120 * k * dt) % 14; treads[i].setAttribute('transform', `translate(0 ${roll[i]})`); });
  }
  if (moving || dirty) { drawMat(); dirty = false; }
  pollGamepad();
  requestAnimationFrame(frame);
}

// ---- Driving. Keyboard, pointer and gamepad all resolve to one direction.
const keys = new Set();
let pointerDir = null, padDir = 'stop', wanted = 'stop';
function fromVector(x, y, spin) {
  if (spin) return spin < 0 ? 'spinLeft' : 'spinRight';
  const v = y > 0 ? 'forward' : y < 0 ? 'back' : '', h = x < 0 ? 'left' : x > 0 ? 'right' : '';
  if (v && h) return v + h[0].toUpperCase() + h.slice(1);
  return v || h || 'stop';
}
const held = (...c) => c.some((k) => keys.has(k)) ? 1 : 0;
function resolve() {
  const fromKeys = fromVector(held('KeyD') - held('KeyA'), held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'), held('KeyE', 'ArrowRight') - held('KeyQ', 'ArrowLeft'));
  const next = pointerDir || (fromKeys !== 'stop' ? fromKeys : padDir);
  if (next !== wanted) { wanted = next; send('drive', wanted); }
}
// Keep confirming a held direction; the app stops the car if this goes quiet.
setInterval(() => { if (wanted !== 'stop') send('drive', wanted); }, 100);
function release() { keys.clear(); pointerDir = null; padDir = 'stop'; resolve(); }
let padLock = false; // after Stop, sticks must return to centre before they drive again
function halt() { release(); padLock = true; send('halt'); }

const DRIVE_KEYS = new Set(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']);
const typing = (e) => e.target.matches('input:not([type=range]):not([type=checkbox])');
addEventListener('keydown', (e) => {
  if (e.code === 'Escape') return halt();
  if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) halt(); return; }
  if (DRIVE_KEYS.has(e.code)) { e.preventDefault(); if (!e.repeat) { keys.add(e.code); resolve(); } return; }
  if (e.code === 'Minus') return nudgeSpeed(-15);
  if (e.code === 'Equal') return nudgeSpeed(15);
  if (e.repeat) return;
  if (e.code === 'KeyL') $('lights').click();
  if (e.code === 'KeyF') $('shoot').click();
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
$('stop').addEventListener('click', halt);

let padButtons = [];
function pollGamepad() {
  const pad = navigator.getGamepads().find((p) => p && p.connected);
  if (!pad) { if (padDir !== 'stop') { padDir = 'stop'; resolve(); } return; }
  const [x = 0, y = 0, rx = 0] = pad.axes, b = pad.buttons.map((q) => q.pressed);
  let next = 'stop';
  if (Math.abs(rx) > .5) next = fromVector(0, 0, rx);
  else if (Math.hypot(x, y) > .4) {
    const a = Math.round(Math.atan2(x, -y) / (Math.PI / 4));
    next = ['back', 'backLeft', 'left', 'forwardLeft', 'forward', 'forwardRight', 'right', 'backRight', 'back'][a + 4];
  } else next = fromVector((b[15] ? 1 : 0) - (b[14] ? 1 : 0), (b[12] ? 1 : 0) - (b[13] ? 1 : 0), 0);
  if (padLock) { if (next === 'stop') padLock = false; next = 'stop'; }
  const pressed = (i) => b[i] && !padButtons[i];
  if (pressed(1)) { padButtons = b; return halt(); }
  if (pressed(3)) $('lights').click();
  if (pressed(7)) $('shoot').click();
  if (pressed(4)) nudgeSpeed(-15);
  if (pressed(5)) nudgeSpeed(15);
  padButtons = b;
  if (next !== padDir) { padDir = next; resolve(); }
}
const padNote = () => { $('pad').textContent = navigator.getGamepads().some(Boolean)
  ? 'Gamepad ready. Left stick drives, right stick spins, B stops, Y toggles lights, bumpers change speed.'
  : 'Plug in a gamepad to drive with its sticks.'; };
addEventListener('gamepadconnected', padNote); addEventListener('gamepaddisconnected', padNote);

// ---- Side panel
function setSpeed(v) { $('speed-out').textContent = v; send('speed', Number(v)); }
function nudgeSpeed(d) { $('speed').value = Number($('speed').value) + d; setSpeed($('speed').value); }
let speedTimer;
$('speed').addEventListener('input', (e) => { $('speed-out').textContent = e.target.value; clearTimeout(speedTimer); speedTimer = setTimeout(() => setSpeed(e.target.value), 60); });
let servoTimer;
$('servo').addEventListener('input', (e) => { $('servo-out').textContent = `${e.target.value}°`; clearTimeout(servoTimer); servoTimer = setTimeout(() => send('servo', Number(e.target.value)), 60); });
$('connect-form').addEventListener('submit', (e) => { e.preventDefault(); send('connect', { host: $('host').value.trim(), port: Number($('port').value), speed: Number($('speed').value) }); });
$('practice').addEventListener('click', () => send('practice', { speed: Number($('speed').value) }));
$('disconnect').addEventListener('click', () => send('disconnect'));
$('lights').addEventListener('click', () => send('lights', !state.lights));
$('shoot').addEventListener('click', () => send('shoot'));
$('nudge').addEventListener('change', (e) => send('nudge', e.target.checked));
$('modes').addEventListener('click', (e) => { const m = e.target.dataset.mode; if (m) send('mode', state.mode === m ? null : m); });
$('tunes').addEventListener('click', (e) => { if (e.target.dataset.tune) send('tune', Number(e.target.dataset.tune)); });

function showCamera(on) {
  $('camera').hidden = !on; $('feed-note').hidden = true; $('feed').hidden = !on;
  $('cam').setAttribute('aria-pressed', on); $('cam').textContent = on ? 'Hide camera' : 'Show camera';
  if (on) $('feed').src = $('cam-url').value; else $('feed').removeAttribute('src');
}
$('cam').addEventListener('click', () => showCamera($('camera').hidden));
$('feed').addEventListener('error', () => { if ($('camera').hidden) return; $('feed').hidden = true; $('feed-note').hidden = false; $('feed-note').textContent = 'No picture from this address. Check the camera module is fitted and the address is right.'; });

const ERRORS = {
  lost: 'The connection dropped. The car stops itself within about 3 seconds.',
  ECONNREFUSED: 'Found something at that address, but it is not running the app-control program. Reload "App Control" onto the car.',
  timeout: 'No answer from the car. Check this computer is on the ESP32-CAR network.',
};
const MODE_NAMES = { avoid: 'Avoiding obstacles', follow: 'Following whatever is in front', line2: 'Following a line', line3: 'Following a line' };
const DEFAULT_HINT = $('hint').innerHTML;

window.car.onState((s) => {
  const was = state.status;
  state = s;
  const on = s.status === 'online';
  $('status').textContent = on ? (s.practice ? 'Practice car' : 'Connected') : s.status === 'connecting' ? 'Connecting…' : 'Not connected';
  $('connect-form').hidden = on; $('disconnect').hidden = !on;
  $('connect').disabled = s.status === 'connecting';
  if (s.error) $('hint').textContent = ERRORS[s.error] || `Could not reach the car (${s.error}). Check this computer is on the ESP32-CAR network.`;
  else $('hint').innerHTML = DEFAULT_HINT;
  $('controls').disabled = !on;
  if (!on && was === 'online') { release(); showCamera(false); }
  $('speed-out').textContent = s.speed;
  $('lights').setAttribute('aria-pressed', !!s.lights); $('car').classList.toggle('lit', !!s.lights);
  document.querySelectorAll('[data-mode]').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.mode === s.mode); b.disabled = !!s.tune; });
  document.querySelectorAll('[data-tune]').forEach((b) => { b.setAttribute('aria-pressed', Number(b.dataset.tune) === s.tune); b.disabled = !!s.tune; });
  document.querySelectorAll('[data-dir]').forEach((b) => b.classList.toggle('on', b.dataset.dir === s.dir));
  WHEELS[s.dir].forEach((t, i) => {
    wheels[i].classList.toggle('live', t !== 0);
    const p = wheels[i].querySelector('.push'), y = i < 2 ? 61 : 181;
    p.setAttribute('transform', t < 0 ? `rotate(180 ${i % 2 ? 194 : 6} ${y})` : '');
  });
  $('notice').textContent = !on ? '' : s.tune ? 'Playing a tune. The car can\'t drive until it finishes.'
    : s.mode ? `${MODE_NAMES[s.mode]}. Press Space to stop.` : '';
});
requestAnimationFrame(frame);
