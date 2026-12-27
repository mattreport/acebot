// The Guard page. The watching happens on the car; this starts it and keeps the list.
(() => {
  const opt = { cm: 100, silent: false, ...store.get('guard', {}) };
  let stage = null, alarms = [], left = 0, timer;
  const on = () => state.mode === 'guard';
  const able = () => state.enhanced && (state.practice || parseFloat(state.version) >= 2.3);

  function show() {
    $('guard-cm').value = opt.cm; $('guard-cm-out').textContent = `${opt.cm} cm`; $('guard-silent').checked = opt.silent;
    $('guard-go').textContent = on() ? 'Stop guarding' : 'Start guarding'; $('guard-go').disabled = !able();
    const last = alarms[0];
    $('guard-state').textContent = !able() ? 'Guard needs version 2.3 of the acebot car program. Steps are in firmware/README.md.'
      : !on() ? 'Off' : stage === 'alarm' ? `Alarm! ${last.what}` : stage === 'watching' ? 'Watching' : stage === 'learning' ? 'Learning the room. Stand clear.' : `Step back. Starting in ${left}.`;
    document.body.classList.toggle('alarm', on() && stage === 'alarm');
    $('alarms').replaceChildren(...alarms.map((a) => {
      const li = document.createElement('li'); li.append(Object.assign(document.createElement('span'), { textContent: a.time }), a.what); return li;
    }));
    $('alarms-none').hidden = !!alarms.length; $('guard-clear').hidden = !alarms.length;
  }
  $('guard-go').addEventListener('click', () => {
    if (on()) return halt();
    release(); stage = 'waiting'; left = 5; clearInterval(timer);
    timer = setInterval(() => { left = Math.max(1, left - 1); if (stage !== 'waiting' || !on()) clearInterval(timer); show(); }, 1000);
    send('guard', { cm: opt.cm, silent: opt.silent, delay: 5 });
  });
  const change = (patch) => { Object.assign(opt, patch); store.put('guard', opt); show(); };
  // The car takes these when guarding starts, so start again if they change midway.
  const restart = () => { if (on()) { halt(); setTimeout(() => $('guard-go').click(), 150); } };
  $('guard-cm').addEventListener('input', (e) => change({ cm: Number(e.target.value) })); $('guard-cm').addEventListener('change', restart);
  $('guard-silent').addEventListener('change', (e) => { change({ silent: e.target.checked }); restart(); });
  $('guard-clear').addEventListener('click', () => { alarms = []; show(); });

  window.car.on('guard', (g) => {
    stage = g.stage;
    if (stage === 'alarm') {
      const side = g.deg > 110 ? 'on its left' : g.deg < 70 ? 'on its right' : 'straight ahead';
      const what = `Something ${Math.round(g.mm / 10)} cm away, ${side}`;
      alarms = [{ time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }), what }, ...alarms].slice(0, 50);
      if (!document.hasFocus()) new Notification('The car raised the alarm', { body: what });
    }
    show();
  });
  let was = '';
  window.car.on('state', (s) => { const k = `${s.mode} ${s.status} ${s.version}`; if (k !== was) { was = k; if (s.mode !== 'guard') stage = null; show(); } });
  show();
})();
