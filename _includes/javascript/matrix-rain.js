// Digital rain for the hidden Matrix mode (_sass/site/base/_matrix.scss).
// Watches <html> for the "matrix" class, so theme.js doesn't need to know
// about it: the canvas is created when the mode turns on and removed, with
// its timer, when it turns off. Columns of mirrored half-width katakana and
// digits fall at their own speeds, each led by a bright head glyph that
// leaves a fading green trail. It runs at ~20 fps, pauses while the tab is
// hidden, and under reduced motion it paints one still frame and stops.
(function () {
  var root = document.documentElement;
  var GLYPHS = 'ｦｱｳｴｵｶｷｹｺｻｼｽｾｿﾀﾂﾃﾅﾆﾇﾈﾊﾋﾎﾏﾐﾑﾒﾓﾔﾕﾗﾘﾜ0123456789Z:.=*+-<>¦';
  var CELL = 18;          // px per glyph cell, CSS pixels
  var TICK = 50;          // ms per step (~20 fps)
  var canvas = null;
  var ctx = null;
  var timer = null;
  var cols = [];
  var w = 0;
  var h = 0;

  function reduced() {
    return window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function glyph() {
    return GLYPHS.charAt(Math.floor(Math.random() * GLYPHS.length));
  }

  function size() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.font = '500 ' + (CELL - 2) + 'px "IBM Plex Mono", "Hiragino Sans", ' +
      '"Yu Gothic", "MS Gothic", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    var n = Math.ceil(w / CELL);
    var rows = Math.ceil(h / CELL);
    cols = [];
    for (var i = 0; i < n; i++) {
      cols.push({
        // Start scattered above and across the screen so it doesn't open
        // as one flat curtain.
        y: Math.floor(Math.random() * rows * 1.5) - rows,
        speed: 0.35 + Math.random() * 0.65,
        acc: 0,
        last: ''
      });
    }
  }

  // Glyphs are drawn mirrored, as in the film's rain.
  function draw(ch, x, y, color) {
    ctx.save();
    ctx.translate(x + CELL / 2, y);
    ctx.scale(-1, 1);
    ctx.fillStyle = color;
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  }

  function step() {
    // Fade everything a little: the trail.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.075)';
    ctx.fillRect(0, 0, w, h);
    var rows = Math.ceil(h / CELL);
    for (var i = 0; i < cols.length; i++) {
      var c = cols[i];
      c.acc += c.speed;
      if (c.acc < 1) continue;
      c.acc -= 1;
      var x = i * CELL;
      // Repaint the old head in green so only the newest glyph is white.
      if (c.last && c.y >= 0) {
        ctx.fillStyle = '#000';
        ctx.fillRect(x, c.y * CELL, CELL, CELL);
        draw(c.last, x, c.y * CELL, '#00FF41');
      }
      c.y += 1;
      c.last = glyph();
      if (c.y >= 0) draw(c.last, x, c.y * CELL, '#D8FFE0');
      // Off the bottom: occasionally restart from the top.
      if (c.y > rows && Math.random() > 0.975) {
        c.y = -Math.floor(Math.random() * 20);
        c.speed = 0.35 + Math.random() * 0.65;
        c.last = '';
      }
    }
    // Now and then flip a glyph somewhere in a trail, the shimmer.
    for (var k = 0; k < 3; k++) {
      var j = Math.floor(Math.random() * cols.length);
      var col = cols[j];
      if (col.y < 2) continue;
      var r = Math.floor(Math.random() * Math.min(col.y, rows));
      ctx.fillStyle = '#000';
      ctx.fillRect(j * CELL, r * CELL, CELL, CELL);
      draw(glyph(), j * CELL, r * CELL, 'rgba(0, 255, 65, 0.55)');
    }
  }

  function run() {
    if (timer || document.hidden) return;
    timer = window.setInterval(step, TICK);
  }

  function pause() {
    window.clearInterval(timer);
    timer = null;
  }

  function still() {
    // Enough steps to fill the screen with trails, then stop.
    var n = Math.ceil(h / CELL) * 2;
    for (var i = 0; i < n; i++) step();
  }

  function start() {
    if (canvas || !document.body) return;
    canvas = document.createElement('canvas');
    canvas.className = 'matrix-rain';
    canvas.setAttribute('aria-hidden', 'true');
    ctx = canvas.getContext('2d');
    if (!ctx) { canvas = null; return; }
    document.body.insertBefore(canvas, document.body.firstChild);
    size();
    if (reduced()) still(); else run();
  }

  function stop() {
    pause();
    if (canvas) canvas.remove();
    canvas = null;
    ctx = null;
  }

  function sync() {
    if (root.classList.contains('matrix')) start(); else stop();
  }

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    if (!canvas) return;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      size();
      if (reduced()) still();
    }, 150);
  });

  document.addEventListener('visibilitychange', function () {
    if (!canvas || reduced()) return;
    if (document.hidden) pause(); else run();
  });

  new MutationObserver(sync).observe(root, {
    attributes: true,
    attributeFilter: ['class']
  });
  sync();
})();
