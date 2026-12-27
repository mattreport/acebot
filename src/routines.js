// Routines: a list of steps you can record by driving, or build by hand.
//   { do: 'forward', secs: 1.2 }   { do: 'drive', vec: {y,x,r}, secs }   { do: 'horn' }
(function (root) {
  const TIMED = {
    forward: 'Forward', back: 'Back', left: 'Slide left', right: 'Slide right',
    forwardLeft: 'Forward left', forwardRight: 'Forward right', backLeft: 'Back left', backRight: 'Back right',
    spinLeft: 'Spin left', spinRight: 'Spin right', curveLeft: 'Curve left', curveRight: 'Curve right', wait: 'Wait',
  };
  const INSTANT = { lightsOn: 'Lights on', lightsOff: 'Lights off', horn: 'Horn', tune1: 'Little Star', tune2: 'Jingle Bells', tune3: 'Happy New Year', tune4: 'Old MacDonald' };

  // Name a recorded vector if it matches a known move
  function nameOf(vec, M) {
    for (const k of Object.keys(TIMED)) {
      const v = k !== 'wait' && M.VEC[k];
      if (v && Math.hypot(v[0] - vec.y, v[1] - vec.x, v[2] - vec.r) < .02) return k;
    }
    return null;
  }

  class Recorder {
    constructor(M, now) { this.M = M; this.steps = []; this.vec = null; this.at = now; }
    move(vec, now) { this.flush(now); this.vec = vec; }
    event(name, now) { this.flush(now); this.steps.push({ do: name }); }
    flush(now) {
      const secs = Math.round((now - this.at) / 10) / 100;
      this.at = now;
      const moving = this.vec && this.M.nearest(this.vec) !== 'stop';
      if (secs < .05 || (!moving && !this.steps.length)) return; // skip blips and the lead-in
      if (!moving) return this.steps.push({ do: 'wait', secs });
      const name = nameOf(this.vec, this.M);
      this.steps.push(name ? { do: name, secs } : { do: 'drive', vec: this.vec, secs });
    }
    finish(now) {
      this.flush(now);
      while (this.steps.at(-1)?.do === 'wait') this.steps.pop();
      return this.steps;
    }
  }

  // act.drive(vec) sets the move, act.event(name) does an instant step.
  class Player {
    constructor(steps, act, { loop = false, onStep = () => {}, onEnd = () => {} } = {}) { Object.assign(this, { steps, act, loop, onStep, onEnd, i: -1, live: true }); }
    start() { this.next(); return this; }
    next() {
      if (!this.live) return;
      if (++this.i >= this.steps.length) {
        const rests = this.steps.some((s) => s.do in TIMED || s.do === 'drive');
        if (!this.loop || !rests) return this.stop();
        this.i = 0;
      }
      const s = this.steps[this.i];
      this.onStep(this.i);
      if (s.do in INSTANT) { this.act.event(s.do); return this.next(); }
      this.act.drive(s.do === 'wait' ? { y: 0, x: 0, r: 0 } : s.vec || this.act.vec(s.do));
      this.timer = setTimeout(() => this.next(), Math.max(.05, s.secs) * 1000);
    }
    stop() {
      if (!this.live) return;
      this.live = false; clearTimeout(this.timer);
      this.act.drive({ y: 0, x: 0, r: 0 }); this.onEnd();
    }
  }

  const api = { TIMED, INSTANT, Recorder, Player };
  if (typeof module !== 'undefined') module.exports = api; else root.Routines = api;
})(this);
