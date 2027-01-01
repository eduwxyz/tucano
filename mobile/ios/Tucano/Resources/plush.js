// Tucano plush avatar renderer & animations for mobile WebViews (Android & iOS).
// Ported faithfully from src/renderer/src/felt.ts, Felt.tsx, and styles.css.
(function () {
  var FELT_SCALE = 0.947;
  var MOMENT_EVERY = 6000;

  var LOOKS = {
    calm: [[7.4, 16, 0, 0, 0], [7.4, 16, 0, 0, 0]],
    curious: [[8, 17, -9, 0, 0], [6.6, 12.5, -9, 0, -2]],
    wink: [[7.6, 16, 5, 0, 0], [13.5, 4, -7, 0, 1]],
    puzzled: [[7.4, 16, -6, 0, 0], [10, 6.6, 22, 0, 1]],
    noticing: [[9, 19, 0, 0, -1], [9, 19, 0, 0, -1]],
    excited: [[11.5, 15, -5, 0, 0], [11.5, 15, 8, 0, 0]],
    wide: [[11, 14, 8, 0, 0], [14, 14, 0, 1, -1]],
    sleepy: [[13, 4.4, 6, 0, 0], [13, 4.4, -6, 0, 0]],
  };

  var MOMENTS = [
    { look: 'calm', move: 'glance-left', ms: 1500 },
    { look: 'calm', move: 'glance-right', ms: 1500 },
    { look: 'calm', move: 'blink', ms: 700 },
    { look: 'wink', move: 'tilt', ms: 1200 },
    { look: 'curious', move: 'tilt', ms: 1900 },
    { look: 'excited', move: 'hop', ms: 1100 },
    { look: 'sleepy', move: 'doze', ms: 2200 },
  ];

  var REACTIONS = [
    { look: 'excited', move: 'jump', ms: 1000 },
    { look: 'wink', move: 'jump', ms: 1000 },
    { look: 'curious', move: 'jump', ms: 1000 },
  ];

  function normalizeHex(hex) {
    if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
    if (typeof hex === 'string' && /^#[0-9a-fA-F]{3}$/.test(hex)) {
      return '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
    }
    return '#5d6470';
  }

  function channels(hex) {
    var h = normalizeHex(hex);
    return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16) / 255; });
  }

  // Exact gray-to-dyed-fur 256-step LUT from src/renderer/src/felt.ts.
  function dye(data, color) {
    var tables = channels(color).map(function (c) {
      var t = new Uint8ClampedArray(256);
      var deep = Math.pow(c, 1.5) * 0.5;
      var pale = (1 - c) * 0.4 + (c > 0.35 ? 0.06 : 0);
      for (var i = 0; i < 256; i++) {
        var g = i / 255;
        var v = g < 0.5
          ? deep + (c - deep) * Math.pow(g * 2, 0.85)
          : c + pale * Math.pow(g * 2 - 1, 1.15) * 0.75;
        t[i] = Math.max(0, Math.min(255, Math.round(255 * v)));
      }
      return t;
    });
    for (var p = 0; p < data.length; p += 4) {
      data[p] = tables[0][data[p]];
      data[p + 1] = tables[1][data[p + 1]];
      data[p + 2] = tables[2][data[p + 2]];
    }
  }

  function eyesOf(eyes, look, size) {
    var e = eyes || { x: 50, y: 47, spacing: 25, scale: 1.2 };
    var grow = size <= 20 ? 1.34 : size <= 34 ? 1.24 : size <= 44 ? 1.12 : 1;
    var apart = Math.max(e.spacing || 17, 17) * 1.12 * grow;
    var scale = ((e.scale || 1.2) / 1.12) * grow * FELT_SCALE;
    var shapes = LOOKS[look] || LOOKS.calm;
    return shapes.map(function (row, i) {
      return {
        x: 50 + (e.x - 50 + ((i ? 1 : -1) * apart) / 2 + row[3]) * FELT_SCALE + 1.2,
        y: 50 + (e.y - 50 + row[4]) * FELT_SCALE,
        w: row[0] * scale,
        h: row[1] * scale,
        tilt: row[2],
      };
    });
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = src;
    });
  }

  async function renderStill(def, color, size, bodyUrl, eyeUrl) {
    var px = size || 240;
    var bodyImg = await loadImage(bodyUrl);
    var c = document.createElement('canvas');
    c.width = px;
    c.height = px;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bodyImg, 0, 0, px, px);
    var pic = ctx.getImageData(0, 0, px, px);
    dye(pic.data, color);
    ctx.putImageData(pic, 0, 0);

    var eyes = eyesOf(def && def.eyes, 'calm', px / 2.2);
    var usePlushEye = eyeUrl && px >= 80;
    var eyeImg = usePlushEye ? await loadImage(eyeUrl).catch(function () { return null; }) : null;
    for (var i = 0; i < eyes.length; i++) {
      var e = eyes[i];
      var ex = (e.x / 100) * px;
      var ey = (e.y / 100) * px;
      var ew = (e.w / 100) * px;
      var eh = (e.h / 100) * px;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate((e.tilt * Math.PI) / 180);
      ctx.shadowColor = 'rgba(0,0,0,0.38)';
      ctx.shadowBlur = Math.max(1, px * 0.015);
      ctx.shadowOffsetX = px * 0.004;
      ctx.shadowOffsetY = px * 0.01;
      if (eyeImg) {
        ctx.drawImage(eyeImg, -ew * 0.65, -eh * 0.59, ew * 1.3, eh * 1.18);
      } else {
        var g = ctx.createRadialGradient(-ew * 0.08, -eh * 0.14, 0, 0, 0, Math.max(ew, eh) * 0.65);
        g.addColorStop(0, '#fbf5e8');
        g.addColorStop(0.62, '#efe6d5');
        g.addColorStop(1, '#ddd2bd');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(0, 0, ew / 2, eh / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    return c.toDataURL('image/png');
  }

  function injectStyles(eyeUrl) {
    if (document.getElementById('tucano-plush-css')) return;
    var style = document.createElement('style');
    style.id = 'tucano-plush-css';
    var eyeBefore = eyeUrl
      ? ".felt:not(.is-small) .felt__eyes i{border-radius:0;background:none;box-shadow:none}" +
        ".felt:not(.is-small) .felt__eyes i::before{content:'';position:absolute;inset:-9% -15%;background:url('" + eyeUrl + "') no-repeat center / 100% 100%;filter:drop-shadow(0 0.012em 0.012em rgba(0,0,0,0.38))}"
      : '';
    style.textContent =
      ":root{--dur-fast:120ms;--dur-enter:250ms;--ease-out:cubic-bezier(0.22,1,0.36,1)}" +
      "html,body{margin:0;height:100%;background:transparent;overflow:hidden;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}" +
      ".felt{position:absolute;inset:0;display:block;font-size:100vmin}" +
      ".felt__body,.felt__body>img,.felt__body>svg,.felt__eyes{position:absolute;inset:0;display:block;width:100%;height:100%}" +
      ".felt__body{transform-origin:50% 90%;transition:translate var(--dur-enter) var(--ease-out)}" +
      ".felt__eyes{translate:var(--gaze-x,0) var(--gaze-y,0);transition:translate var(--dur-fast) var(--ease-out)}" +
      ".felt__eyes i{position:absolute;translate:-50% -50%;border-radius:99em;background:radial-gradient(circle at 42% 36%,#fbf5e8,#efe6d5 62%,#ddd2bd);box-shadow:0.006em 0.014em 0.022em rgba(0,0,0,0.42);transition:left var(--dur-enter) var(--ease-out),top var(--dur-enter) var(--ease-out),width var(--dur-enter) var(--ease-out),height var(--dur-enter) var(--ease-out),rotate var(--dur-enter) var(--ease-out)}" +
      eyeBefore +
      ".felt.is-idle:not(.is-small,.is-still) .felt__body{animation:felt-breathe 3.6s ease-in-out infinite}" +
      ".felt.is-idle:not(.is-small,.is-still) .felt__eyes i{animation:felt-blink 4.6s infinite}" +
      ".felt.is-glance-left .felt__eyes{animation:felt-glance 1.5s ease-in-out;--glance:-4.5%}" +
      ".felt.is-glance-right .felt__eyes{animation:felt-glance 1.5s ease-in-out;--glance:4.5%}" +
      ".felt.is-idle.is-blink .felt__eyes i{animation:felt-blink-twice 0.7s ease-in-out}" +
      ".felt.is-idle.is-tilt .felt__body{animation:felt-tilt 1.2s ease-in-out}" +
      ".felt.is-idle.is-doze .felt__body{animation:felt-doze 2.2s ease-in-out}" +
      ".felt.is-idle.is-hop .felt__body{animation:felt-hop 1.1s ease-in-out}" +
      ".felt.is-idle.is-jump .felt__body{animation:felt-jump 0.95s ease-out;--jump:-15%}" +
      ".felt.is-idle.is-small.is-jump .felt__body{--jump:-20%}" +
      ".felt.is-working .felt__body{animation:felt-bob 0.64s ease-in-out infinite}" +
      ".felt.is-working .felt__eyes{animation:felt-read 1.3s ease-in-out infinite}" +
      ".felt.is-asking .felt__body{rotate:-5deg;animation:felt-call 3s ease-in-out infinite}" +
      ".felt.is-cheering .felt__body{animation:felt-hop 0.75s ease-in-out 2}" +
      "@keyframes felt-breathe{50%{transform:scale(0.992,1.014)}}" +
      "@keyframes felt-blink{0%,95%,100%{scale:1 1}97.5%{scale:1 0.12}}" +
      "@keyframes felt-blink-twice{0%,50%,100%{scale:1 1}25%,75%{scale:1 0.12}}" +
      "@keyframes felt-glance{0%,100%{transform:none}25%,75%{transform:translate(var(--glance),-1%)}}" +
      "@keyframes felt-tilt{0%,100%{transform:none}30%,70%{transform:rotate(7deg)}}" +
      "@keyframes felt-doze{0%,100%{transform:none}55%{transform:translateY(2%) scale(1.03,0.95)}70%{transform:translateY(-2%)}}" +
      "@keyframes felt-hop{0%,100%{transform:none}15%{transform:scale(1.05,0.93)}45%{transform:translateY(-11%) rotate(5deg)}75%{transform:scale(1.05,0.94)}}" +
      "@keyframes felt-jump{0%,100%{transform:none}12%{transform:scale(1.08,0.88)}34%{transform:translateY(var(--jump)) scale(0.96,1.05) rotate(-6deg)}56%{transform:scale(1.07,0.9)}74%{transform:translateY(calc(var(--jump)*0.3)) rotate(3deg)}88%{transform:scale(1.02,0.97)}}" +
      "@keyframes felt-bob{50%{transform:translateY(-2%) scale(1.01,0.985)}}" +
      "@keyframes felt-read{0%,100%{transform:translate(-4%,3%)}75%{transform:translate(4%,3%)}}" +
      "@keyframes felt-call{0%,30%,100%{transform:none}8%{transform:translateY(-9%)}15%{transform:scale(1.04,0.94)}22%{transform:translateY(-5%)}}" +
      "@media(prefers-reduced-motion:reduce){.felt *{animation:none!important;transition:none!important}}";
    document.head.appendChild(style);
  }

  function another(list, last) {
    var rest = list.length > 1 ? list.filter(function (m) { return m !== last; }) : list;
    return rest[Math.floor(Math.random() * rest.length)];
  }

  function mountLive(host, opts) {
    var def = opts.definition || {};
    var color = normalizeHex(opts.color);
    var bodyUrl = opts.bodyUrl;
    var eyeUrl = opts.eyeUrl || '';
    var mood = opts.mood || 'idle';
    var asks = !!opts.asks;
    var follow = !!opts.follow;
    var still = !!opts.still;
    var sizeHint = opts.size || Math.min(window.innerWidth || 80, window.innerHeight || 80);
    var reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    injectStyles(eyeUrl);

    var root = document.createElement('span');
    root.className = 'felt is-idle' + (sizeHint < 40 ? ' is-small' : '');
    var body = document.createElement('span');
    body.className = 'felt__body';
    var fallback = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    fallback.setAttribute('viewBox', '0 0 100 100');
    var fp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    fp.setAttribute('d', (def.body && def.body.path) || '');
    fp.setAttribute('fill', color);
    fp.setAttribute('transform', 'translate(50 50) scale(' + FELT_SCALE + ') translate(-50 -50)');
    fallback.appendChild(fp);
    body.appendChild(fallback);

    var eyesWrap = document.createElement('span');
    eyesWrap.className = 'felt__eyes';
    var leftEye = document.createElement('i');
    var rightEye = document.createElement('i');
    eyesWrap.appendChild(leftEye);
    eyesWrap.appendChild(rightEye);
    body.appendChild(eyesWrap);
    root.appendChild(body);
    host.innerHTML = '';
    host.appendChild(root);

    if (bodyUrl) {
      loadImage(bodyUrl).then(function (img) {
        var px = sizeHint <= 44 ? 96 : 256;
        var c = document.createElement('canvas');
        c.width = c.height = px;
        var ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, px, px);
        var pic = ctx.getImageData(0, 0, px, px);
        dye(pic.data, color);
        ctx.putImageData(pic, 0, 0);
        var dyed = document.createElement('img');
        dyed.src = c.toDataURL('image/png');
        dyed.alt = '';
        dyed.draggable = false;
        body.replaceChild(dyed, fallback);
      }).catch(function () {});
    }

    var moment = null;
    var lastMoment = null;
    var momentTimer = null;

    function apply() {
      var w = Math.min(window.innerWidth || sizeHint, window.innerHeight || sizeHint);
      var state = mood === 'thinking' ? 'working' : mood === 'happy' ? 'cheering' : asks ? 'asking' : 'idle';
      var look = state === 'cheering' ? 'excited' : state === 'asking' ? 'wide' : (moment ? moment.look : 'calm');
      root.className =
        'felt is-' + state +
        (moment && state === 'idle' ? ' is-' + moment.move : '') +
        (still && state === 'idle' ? ' is-still' : '') +
        (w < 40 ? ' is-small' : '');
      var layout = eyesOf(def.eyes, look, w || sizeHint);
      [leftEye, rightEye].forEach(function (el, i) {
        var e = layout[i];
        el.style.left = e.x + '%';
        el.style.top = e.y + '%';
        el.style.width = e.w + '%';
        el.style.height = e.h + '%';
        el.style.rotate = e.tilt + 'deg';
      });
    }

    function play(list) {
      if (reduced) return;
      clearTimeout(momentTimer);
      lastMoment = another(list, lastMoment);
      moment = lastMoment;
      apply();
      if (body.getAnimations) {
        var anims = body.getAnimations();
        for (var i = 0; i < anims.length; i++) anims[i].currentTime = 0;
      }
      momentTimer = setTimeout(function () {
        moment = null;
        apply();
      }, moment.ms);
    }

    apply();

    var idleClock = null;
    if (!still && !reduced) {
      idleClock = setInterval(function () {
        if (!document.hidden && mood === 'idle' && !asks && !moment) play(MOMENTS);
      }, MOMENT_EVERY + Math.floor(Math.random() * 1400));
    }

    function onDown() {
      if (mood === 'idle' && !asks) play(REACTIONS);
    }
    function onMove(ev) {
      if (!follow || reduced || mood === 'thinking') return;
      var box = root.getBoundingClientRect();
      var x = ev.clientX - box.left - box.width / 2;
      var y = ev.clientY - box.top - box.height / 2;
      var far = Math.hypot(x, y) || 1;
      var reach = Math.min(1, far / Math.max(box.width, 60)) * 3.5;
      root.style.setProperty('--gaze-x', ((x / far) * reach).toFixed(2) + '%');
      root.style.setProperty('--gaze-y', ((y / far) * reach).toFixed(2) + '%');
    }
    document.addEventListener('pointerdown', onDown);
    if (follow) {
      document.addEventListener('pointermove', onMove, { passive: true });
    }
    window.addEventListener('resize', apply);

    return {
      update: function (next) {
        if (next && next.mood !== undefined) mood = next.mood;
        if (next && next.asks !== undefined) asks = !!next.asks;
        if (mood !== 'idle' || asks) {
          clearTimeout(momentTimer);
          moment = null;
        }
        apply();
      },
      destroy: function () {
        clearTimeout(momentTimer);
        clearInterval(idleClock);
        document.removeEventListener('pointerdown', onDown);
        document.removeEventListener('pointermove', onMove);
        window.removeEventListener('resize', apply);
      },
    };
  }

  window.TUCANO_PLUSH = {
    FELT_SCALE: FELT_SCALE,
    dye: dye,
    eyesOf: eyesOf,
    renderStill: renderStill,
    mountLive: mountLive,
  };
})();
