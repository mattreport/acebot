// Moves as vectors: y forward, x right, r clockwise. Shared by the window and the driver.
(function (root) {
  const VEC = {
    stop: [0, 0, 0], forward: [1, 0, 0], back: [-1, 0, 0], left: [0, -1, 0], right: [0, 1, 0],
    forwardLeft: [1, -1, 0], forwardRight: [1, 1, 0], backLeft: [-1, -1, 0], backRight: [-1, 1, 0],
    spinLeft: [0, 0, -1], spinRight: [0, 0, 1], curveLeft: [1, 0, -.45], curveRight: [1, 0, .45],
  };
  const vec = (name) => { const [y, x, r] = VEC[name] || VEC.stop; return { y, x, r }; };

  // Nearest of the 11 moves the stock program knows.
  function nearest({ y, x, r }) {
    const slide = Math.hypot(y, x);
    if (Math.abs(r) > .05 && Math.abs(r) >= slide * .4) return r < 0 ? 'spinLeft' : 'spinRight';
    if (slide < .05) return 'stop';
    const a = Math.round(Math.atan2(x, y) / (Math.PI / 4));
    return ['back', 'backLeft', 'left', 'forwardLeft', 'forward', 'forwardRight', 'right', 'backRight', 'back'][a + 4];
  }

  // Scale so no wheel is asked for more than full power.
  function fit({ y, x, r }) {
    const s = Math.max(1, Math.abs(y) + Math.abs(x) + Math.abs(r));
    return { y: y / s, x: x / s, r: r / s };
  }

  // Front left, front right, rear left, rear right
  const wheels = ({ y, x, r }) => [y + x + r, y - x - r, y - x + r, y + x - r];

  const api = { VEC, vec, nearest, fit, wheels };
  if (typeof module !== 'undefined') module.exports = api; else root.Moves = api;
})(this);
