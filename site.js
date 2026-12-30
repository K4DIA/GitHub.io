// K4DIA. Two small jobs: the menu on narrow screens, and the dial.

(function () {
  "use strict";

  // -- menu ---------------------------------------------------------------
  var head = document.querySelector(".masthead");
  var toggle = document.querySelector(".menu-toggle");
  var mobile = document.getElementById("mainnav-mobile");

  if (head && toggle && mobile) {
    toggle.addEventListener("click", function () {
      var open = head.classList.toggle("menu-open");
      // pin the open menu to the bottom edge of the masthead
      mobile.style.setProperty("--mast-bottom", Math.round(head.getBoundingClientRect().bottom) + "px");
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    });
    mobile.addEventListener("click", function (e) {
      if (e.target.closest("a")) {
        head.classList.remove("menu-open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && head.classList.contains("menu-open")) {
        head.classList.remove("menu-open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.focus();
      }
    });
  }

  // -- the dial -----------------------------------------------------------
  // The knob is decoration, but decoration that lies is worse than none, so
  // it points at whichever row is live. Four rows across the sweep of the
  // scale, the way a four-position selector actually sits.
  var rows = Array.prototype.slice.call(document.querySelectorAll(".index-row"));
  var face = document.querySelector(".knob-face");

  if (rows.length && face) {
    var SWEEP = 184;                        // degrees between the end stops
    var START = -92;                        // where position zero sits

    function pointAt(i) {
      var step = rows.length > 1 ? SWEEP / (rows.length - 1) : 0;
      face.style.transform = "rotate(" + (START + i * step) + "deg)";
    }

    function makeLive(i) {
      rows.forEach(function (r, n) { r.classList.toggle("is-active", n === i); });
      pointAt(i);
    }

    rows.forEach(function (row, i) {
      row.addEventListener("mouseenter", function () { pointAt(i); });
      row.addEventListener("focus", function () { makeLive(i); });
      row.addEventListener("click", function () { makeLive(i); });
    });

    var current = 0;
    document.querySelector(".panel").addEventListener("mouseleave", function () {
      pointAt(current);
    });

    // Scrolling past a section turns the dial to it, so the panel keeps
    // saying where you are rather than where you last clicked.
    // Learn and About open their own pages, but each also has a section here
    // with the same name, so the dial and the menu follow that.
    var targets = rows.map(function (r) {
      var href = r.getAttribute("href");
      return document.getElementById(href.replace(/^#|\/$/g, ""));
    });

    // Above the first section nothing is current, so nothing is lit.
    function clearLive() {
      rows.forEach(function (r) { r.classList.remove("is-active"); });
      document.querySelectorAll(".mainnav a").forEach(function (a) { a.classList.remove("is-here"); });
      current = 0;
      pointAt(0);
    }

    if ("IntersectionObserver" in window) {
      var hero = document.querySelector(".hero");
      if (hero) new IntersectionObserver(function (e) {
        if (e[0].isIntersecting) clearLive();
      }, { rootMargin: "-45% 0px -45% 0px" }).observe(hero);
      var seen = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var i = targets.indexOf(entry.target);
          if (i >= 0) {
            current = i;
            makeLive(i);
            var id = entry.target.id;
            var top = document.querySelector(".mainnav a[href='#" + id +
                                             "'], .mainnav a[href='" + id + "/']");
            document.querySelectorAll(".mainnav a").forEach(function (a) {
              a.classList.toggle("is-here", a === top);
            });
          }
        });
      }, { rootMargin: "-45% 0px -45% 0px" });
      targets.forEach(function (t) { if (t) seen.observe(t); });
    }
  }

  // -- contact ------------------------------------------------------------
  // Built at run time so the address is not sitting in the markup for
  // harvesters. With scripting off the readable form stays put.
  (function () {
    var slot = document.getElementById("k4-mail");
    if (!slot) return;
    var user = "tony", host = "k4dia.com";
    var a = document.createElement("a");
    a.href = "mai" + "lto:" + user + "@" + host;
    a.textContent = user + "@" + host;
    slot.parentNode.replaceChild(a, slot);
  })();

  // -- visits -------------------------------------------------------------
  // GoatCounter: no cookies, no personal data, and the same figures the
  // dashboard shows. GC is the subdomain chosen at signup.
  (function () {
    var GC = "k4dia";
    var box = document.getElementById("k4-visits");
    var s = document.createElement("script");
    s.async = true;
    s.src = "//gc.zgo.at/count.js";
    s.setAttribute("data-goatcounter", "https://" + GC + ".goatcounter.com/count");
    document.head.appendChild(s);
    // GoatCounter also gives the total as a plain number. The row stays hidden
    // until that number lands, so a blocked counter leaves no bare label.
    if (!box || !window.fetch) return;
    fetch("https://" + GC + ".goatcounter.com/counter/TOTAL.json")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.count) return;
        box.querySelector("b").textContent = d.count;
        box.hidden = false;
      })
      .catch(function () {});
  })();
})();

/* ------------------------------------------------------------ top band */
/* Draws the spectrum trace across the callsign banner and runs its two moves:
   a bright sweep along the trace, then a glint across the mark. The trace is
   stored as heights above the baseline, one per unit, in quarter units. */
(function () {
  var band = document.querySelector('.topband');
  if (!band) return;
  var cv = band.querySelector('.topband-trace'), glint = band.querySelector('.topband-glint');
  if (!cv || !cv.getContext) return;
  var T = '0g0f0h0e0b0d0f0f0i0l0g0b090a0d0e0b090d0a080a0h0b0b0i0e0b0f0j0l0t141f1r272s3b3s4f4z5c5r6567696a655z5p5b4w4f3w3e2u2b1v1i160v0n0m0f0i0c0a0808070a0a0c0b0b0f0h0e0d0c0b090d0d0e0b08070a0b0e0c0c0f0h0j0q0x181j1x292n323b3n3s3u3u3r3l3f352s2d211n1c130s0l0f0c0d0j0k0j0f0a0b0b0a0c0f0c0b0a0a0b0h0b07090a0b0c0d0g0b0b0c0b0c0g0f0e090809080a08080a0e080605040a0f0e0f0l0u161k1x252a2a281y1p1e110r0l0i0c0b070505060b0d0c0a08080a0a0a0a0c09080c0g0c06070a0b0c0c0a0b090d0f0e0e0b0a0f0f0c0d0a080b0a0b0c0i0e0d0c0b090d0e0h0f0d0f0m0u191m1z282e2g2e271t1g120s0j0d0c0b090a0a090c0d0b0d0k0e0b090a0b090c0c0a0a0909090a0d0g090e0e0f0d0a08090c0c0807090a09080807080a0f0j0c0b0c09080d09080c0f0b0b0c0b09080a090e0f0d0e0i0n0v121b1j1m1o1m1e170z0s0m0i0e0d0h0g070707060909080f0b0a09080c0h0f0a0b0b0d0d0a0908080908080707080a090b0a0b0b0c0g0m0m0j0k0e0k0e0b0a090a0n0o0n0h0c0708070b0c0c070608090a0a0707080a0a0d0e0h0h0c080b0d0b090e0h0c090c0m0e0a0e0b080a0c0a09090b0d080605090c0c0b0b0d0c0b0b07070b0e0j0n0s121c1q262o393s4b4z5k5y6e6p6u6u6u6q6l6b5x5i524h3x3c2q281u1g130t0l0e0e0c0c0f0j0f0a0b0a0906080707090d09090g0e0h0j0q0x181j1x2d2o363l3w484c4e4e4b463y3m382t2f1z1m1a110t0k0e0d0h0c0b0g0j0e0b0e0d0e0c0c090909090a090b0c0a0c0d0d0e0g0k0q0x161h1w2c2o363l3w484c4c4c4b463x3k3a2t2f1z1m1a100q0k0g0c0d0j0k0d0808090806070b0c09090c0g0j0i0c0b0b0b09090b0c0e0b0a08080i0g0d08080f0b0c0d0e0j0q10191j1r1u1t1t1m1e160x0p0i0c0b0b0a0b0c0d08060a0e0m0m0i0d0c0c09090b0e0d090a0a0f0b0d0a0b0c0b0d05090a0b0d0d0d0l0d09080f0g0g0c0c0b0a0c0d0e0i0i0e0e0b090d0b0e0d070b0e0h0g0h0a0a0a0909090c0m0n0h0b0d0e0k0s101b1m1t1x1w1t1n1f150v0q0p0k0d0b0b0b0c0a0c0b0b0b0c0d0d0a0c0f0i0n0h0h0i0h09080708090c0b06080f0e0i0e0a0d0d0c0909090d0d0f0e0c0c0d0d0f0c090a0a0g0f0f0e0d0a080b0d0d0d0a0a0a080e0j0f0b0d0g0c090c0g0h0e0e0j0p0x141e1m1o1o1n1h1a110u0p0h0d0d0c0b0909080807080a090d0c0k0f0b0b0a090a0b080806080e0i0d0a0a0g0i0d070d0g0f0d0e0d0c080a090e0e0j0f0b0e0g0c0c0i0g0b070a0d0c0c0a0a0b0g0c0c0b0d0c0d0c0b0c0d0b09090a0b0a0808080908090a070c0g0l0j0c0b0b0b090c0b0d0c080a0b0e0b0a0b09080c0d0d0c0c0b0d0h0j0m0v141h1w2d2w3c3u4e4t585k5n5p5r5n5h584t4e3x3g302g1z1m1a0y0p0i0d0d0f0k0m0i0g0a0b0c0f0j0k0i0p0q0j0b070e0h0l0f0907080b0c0c080b0c0a090b0g0k0m0t121d1s292t3c3u4e4x5c5s63666767655y5o5a4v4f3w3e2t2b1w1l190y0l0f0e0e0b090d0a0c0h0f0e0h0b0c0h0a0b0g0i0c0a080a090a0d0a0f0h0m0p0t141g1s292u3e464t5f636v7i7z8k96999c9b9b99928r8e7u7b6q615d4t413c2u2e1x1g140s0l0e0f0d0b090a0b070a0c0b090a0c0i0i0d090a0a0b0e0f0c0d0c090e0d0d0e0f0a070a0a0a080406080a0a090404040408040c0c0c0808080c0g0c0c0g0g0g0c08080c0c0c08080808080g0g0g0k0k0o10141g1w282s3g3s4c505c5w686k6o6o6o6k6g685s5c4w4c3s382s2c1w1c140w0s0o0g0k0k0g080c0c0c08080c0c0c0c080404080c0c0c0c0c0c0c0g0g08080g0g0g0g0k0k0s0w141g1s242g2s303c3g3k3k3k3g3g3c342o2c1w1s1k18100s0o0k0g0g0g0c0808080808080c0c0c0c0c0g0c0804040c0c0g0c0c0g0k0k0k0s101c1o242k303k48505k686w7g808k8w989c9g9g9g9c988o847o70685k504c3k302g201o1c100w0s0o0g0c0c080808080c0c0c0c0c0c0c0g0g0c0c0g0o0s0s181k1s282o383o3w484k4s4s4s4o4g48403o3c2s281s1g18100w0o0k0c08080808080808080808080808080c0c0c0c080c08080c080c0g0c0808080c0g0c0c0g0c080808080c0c0c0c08040404080808080808080c0g0g0c0c080c0c0c0c0g0c080c0c0808080808080c0c0c0k0o0s0w10181c1k1o1s1w1w1s1o1o1k1c140w0o0k0g0c0c0c0c0g0g0g0g080404080c0g0c0c08080804040808080808080808080c0c08080c0c0c08080c0c08080808080c0g0c0c0g0c080c080c0c0c0c08080c0c0c0g0c0c0c0c0c0c0c0g0k0o0w181k1o1s20282g2k2k2k2g28201s1k180w0o0k0k0k0c0c0c080408080c0c0c080c0c080c0c080808040408080808080c0c0c0c0c0808080c0c0c0c0c0c0c0c0c0c0808080c0c0c0c080808080c0c0c08080808080c0g0c0g0k0s0s141c1g1k1o1s1s1s1s1o1k1c18100w0o0k0k0g08080c08080c0c0c0c0g0g0g0c08080c0c0c08080808080c0c0c0c0c08080808040408080804080808080808080c0c08080c0g0c0c0g0c0g0k0o0o141c1k1s202c2k2o2o2o2k2k2c241w1k1c100s0o0k0g0c08080c0c0c0g0c0c0c040408080c080408080808080808080c0g0c0c080c0c0804080c0c0c0c0c08080c0c0c0c0c0c0804080c0c0c0c0808080808080c0g0c0c0g0g0k0s1014181g1o1o1o1o1s1s1s1o1c18140s0o0k0g0c08080c0g0g0c0c080c0g0c08040404080c0c080c0c08080c0c0c0c08080c0c0c0c0808080808080c080c0g0c0c0c0c08080c0c0g0c0c08080c0c0c08080c0c0c08080c0k0w10141c1k1s2028282c2g2c28241w1o1g140w0s0k0g0g0c0c0c0c08080c0c080c0c080c0c080g0g08080808080c0c0g0g080c0c0c0c08080c0c0c08080808080804080c0c0c0c0808080c0c0c0c080808080c0k0k0k0s0s1014181g1o1o1o1o1k1g1g1818140s0o0o0k0g0c0c080c0c080g0c0c0c0c0c0808080c0c080c0c0g0c0c0g0c0c0c0c0c080804080c0c08080c0c0c080808080808080c08080c0g0g0c08080c0g0g0c0g0k0s141g1w2c2s3c3o3w4c4k4k4k4k4g4g4c3w3k382s2g1s1g14100o0o0k0c0c0c080c0g0c0c0c0c0g0g0g0g0g0g0g0k0o0s0w14181o282o303g444s5k6g707g848o949g9o9o9o9o9c908o887o6w6c5o4s483o2w2k241s1g140s0k0g0c0g0g0g0c0c080808040808080404080c0g0c0c0c08080c0g0g0g0k0o0w10141g1s242g2s2w343c3g3k3k3k3g382w2o2g241o1g18100s0k0c0c0c0c080c0c0c08080c0c08080c0c0c0808080c0c080408080808080808080c0g0k0o0s141g1s242o3c3w4c545k606c6k6o6o6s6s6k685s5c4w4c3s382o2c1w1k180s0s0o0k0g0g0g0c0808080808040804080c0c0c080c0c0c0c0c080c0c080804040408080c0c0a0c0b0a0909090b0b0b0l0i0d0e0h0h0h0d0b080c0b0a0c0c0d0f0j0p0x161h1v282l2v363c3h3j3j3i3c322t2e221q1d130u0p0i0g0e0b0b0c0a070g0h0g0a0a0b0g0c0h0b0b0b06080d0c0c09090b0c0b0b0i0i0k0q0y141e1s232f2p313a3g3h3g3d3a2z2p2b1z1p1b120t0o0i0f0c0b0b0a0c0a0709080c08070e0n0h0f0b0a0a070a0e090a090d0e0b0a0e0h0d0908090c0d0c0g0l0t111b1m202c2p323d3k3q3s3s3p3k392z2l271w1i160x0r0m0i0e0b0a09090b0h0906090d0e0f0c0e0h0f0g0g0d0d0e0e0d0f0j0o0w151g1t242g2r31393e3g3f3e39302q2c201p1b110t0n0h0e0c0e0c0a090a0a0a0a0b0e0h0d090a0b0d0d0c0a0a0f0k0f0d0a0h0h0h0a0a0d0b0a080b0g0d0a090c0908090c09090c0c0a07070a0c08060707090a0c0e0a0d0b0a0908090b0b08080a0e0c0a0a0909060f0a0a0c0e0e0d0f0f0h0b070b0h0j0k0k08090a0i0e0f0i0c0c0f0e0d0a08080d0e0n0n0f0a07090f0c0g0b090g0j0f0b0k0k0m0d0d0d0i0o0w181k1t1x20201v1n1b120s0l0f0e0k0b090a090a0b0d0i0f0f0f090807070b0e0l0h0d0b0b08080a0c0c08080909080b0c0c0d0b0e0d0f0h0c0f08090606080b0b0a0b0c0d0f0e0f0h0m0v131i1u282r3c3t4e4u5a5o5x62666766625q5a4v4a3s3d2t261q1d140v0p0l0k0e0e0b0d0e090d0e0e0d0b09080b0i0g0a0a090a0f0d0b0d0c0d0g0l0u131h1u282t3f3w4d4t585n5y62656564615m584v4b3q382p251r1f140v0q0k0e0a080706080f0c0706090g0b0d0d0a0b0h0j0g09080a0i0f0a0f0g0d0b0c0d0c0i0q101d1r242l363q494s595p646f6k6o6o6l6j675q5d4u493o332i221l19100p0m0k0f0e0k0f0a090b0909070d0d0d0e0c08060a0b07090808090h0b0a0c0e0c0d0d0g0n0w131c1q1z2a2k2u3136383939342t2j251v1j17100r0l0g0d0b0a0c0e0a0809080a0b0b0h0b0a0a0d0g0h0h0e0b0b0b0c080808080a0e0b0c0b090a0b0c0a0907080c0c0c0f0d0c0908090a0g0k0k0f0d0g0c0a0g0b0b0e0d0c0g0d0b0b0f0j0d080909080b0c0b0a0a0c0c0b0a0907090c0b0d0a0b0e0d0c0d0d0g0j0c0807090b090a0c0a090c0b09080c0e09070b0c0g0h0n0u121a1h1n1q1p1n1e150x0p0i0e0d0c0h0h0f0j0e0f0c0b0b0f0h0c0b0b0a0a0g0k0g090d0f0c080a0b0e0g0d090f0f0g0f0f0d0d0b0d0f0d080a0a0a0h0i0e0c0a0b0b0b0h0m0u111a1i1m1o1o1n1h170y0o0i0e0g0f0f0b0e0c0c0a0d0d0d0f0n0n0g0g0e0908080c0g0b0b0808090a0d080d0g0d0b08090a0b0c0c0d0g090e0j0d0c0h090505090a0b0f0j0i0e0d090b080i0i0i0h0h0j0e0b090b0e0g0k0r0z1a1l1w232626231v1h140s0k0h0f0c090908080a0a080d0j0e080b0f0f0h0e0b0b0e0h0c090f0h0a0b0f0b0b0d0d0d0e0c09070c0h0c0908080b0c0a09090a0b0a0d0g0c0d0e0i0o0z1c1p252k323r4a4w5g5y6h6u74787c7c7b776y6f605h4t4a3q322h201l1b100q0k0h0d0d0i0c06080a0b0a0806090b090b090d0k0i0j0f0a0b0c0d0d0f0n0w171m202f2y3l494s5e5z6i707d7p7u7y7y7y7u7l726l625e4s4a3o2z2f1x1k180w0q0m0h0c0b0c0c0b0b0a0d0b09080a0c0a0c0b070a080b0c0f0k0j0f0d0c090b0b0b0c0d0d0a0a0b0e0a0809090c0a0b070909090707080b090g0h0g0b0d0f0d090b0d0d0b0b0a070a090d0l0p0i0f0f0c0b';
  var N = T.length / 2, HALF = N / 2, V = new Float32Array(N);
  for (var i = 0; i < N; i++) V[i] = parseInt(T.substr(i * 2, 2), 36) / 4 - 3;
  /* Three canvases. The page's own one holds the resting trace and is drawn
     once. "lit" is the same trace at full brightness, also drawn once and kept
     off the page. "hot" lies over the first and each frame gets one narrow
     slice of "lit" copied onto it, so a frame is three small copies and no
     line drawing at all. */
  var ctx = cv.getContext('2d');
  var hot = document.createElement('canvas'), hctx = hot.getContext('2d');
  var lit = document.createElement('canvas'), lctx = lit.getContext('2d');
  var win = document.createElement('canvas'), wctx = win.getContext('2d');
  hot.className = 'topband-trace'; hot.setAttribute('aria-hidden', 'true');
  cv.parentNode.insertBefore(hot, cv.nextSibling);
  var W = 0, H = 0, dpr = 1, s = 1, pts = null, last = null, gv = '', fv = '';
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var seen = true, raf = 0, t0 = 0, idle = false, bar = band.nextElementSibling;

  function height(u) {
    var k = Math.round(u + HALF);
    if (k < 0) k = -k;
    if (k >= N) k = 2 * (N - 1) - k;
    if (k < 0) k = 0;
    return V[k];
  }
  function trace(c) {
    c.beginPath();
    for (var j = 0; j < pts.length; j += 2) { if (j) c.lineTo(pts[j], pts[j + 1]); else c.moveTo(pts[j], pts[j + 1]); }
  }
  /* A soft glow made of a few wide, faint strokes under the line. */
  function glow(c, rgb, passes) {
    for (var k = 0; k < passes.length; k++) {
      trace(c); c.strokeStyle = 'rgba(' + rgb + ',' + passes[k][1] + ')';
      c.lineWidth = Math.max(passes[k][2], passes[k][0] * s); c.stroke();
    }
  }
  function build() {
    var r = band.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    W = r.width; H = r.height; s = H / 300;
    cv.width = hot.width = lit.width = Math.round(W * dpr);
    cv.height = hot.height = lit.height = win.height = Math.round(H * dpr);
    win.width = Math.ceil(190 * s * dpr);
    var base = 231 * s, n = Math.ceil(W / s) + 2, u0 = -n / 2;
    pts = new Float32Array(n * 2);
    for (var j = 0; j < n; j++) { pts[j * 2] = W / 2 + (u0 + j) * s; pts[j * 2 + 1] = base - height(u0 + j) * s; }
    var c = ctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    c.lineJoin = c.lineCap = 'round';
    trace(c); c.lineTo(W + 2, H + 2); c.lineTo(-2, H + 2); c.closePath();
    var g = c.createLinearGradient(0, base - 80 * s, 0, H);
    g.addColorStop(0, 'rgba(52,56,43,.78)'); g.addColorStop(.55, 'rgba(45,48,37,.95)'); g.addColorStop(1, 'rgba(30,32,25,1)');
    c.fillStyle = g; c.fill();
    glow(c, '238,220,178', [[10, .022, 4], [6.5, .04, 3], [4, .09, 1.8]]);
    trace(c); c.strokeStyle = '#cdb88d'; c.lineWidth = Math.max(1, 1.9 * s); c.stroke();
    c = lctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    c.lineJoin = c.lineCap = 'round';
    glow(c, '255,238,196', [[20, .07, 7], [13, .12, 5], [8, .22, 3.4], [5, .5, 2.4]]);
    trace(c); c.strokeStyle = 'rgb(255,247,224)'; c.lineWidth = Math.max(1.4, 2.6 * s); c.stroke();
    g = wctx.createLinearGradient(0, 0, win.width, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.5, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    wctx.fillStyle = g;
    hctx.clearRect(0, 0, hot.width, hot.height); last = null;
    return true;
  }
  function paint(sweep) {
    var w = win.width, h = win.height;
    if (last !== null) { hctx.clearRect(last - 1, 0, w + 2, h); last = null; }
    if (sweep == null) return;
    var x = Math.round((-190 * s + sweep * (W + 190 * s)) * dpr);
    var a = Math.max(0, x), b = Math.min(lit.width, x + w);
    if (b <= a) return;
    wctx.globalCompositeOperation = 'source-over';
    wctx.clearRect(0, 0, w, h);
    wctx.drawImage(lit, a, 0, b - a, h, a - x, 0, b - a, h);
    wctx.globalCompositeOperation = 'destination-in';
    wctx.fillRect(0, 0, w, h);
    hctx.drawImage(win, x, 0);
    last = x;
  }
  function frame(now) {
    raf = 0;
    if (!seen || document.hidden) return;
    if (!t0) t0 = now;
    var t = (now - t0) % 7000;
    if (t < 3000) { paint(t / 3000); idle = false; }
    else if (!idle) { paint(null); idle = true; }
    if (glint) {
      var q = (t - 3300) / 3000, on = q > 0 && q < 1;
      var gp = on ? (.86 - .72 * q).toFixed(4) : '1';
      var f = on && q > .74 ? Math.sin(Math.PI * (q - .74) / .26) : 0, fl = (f * f).toFixed(3);
      if (gp !== gv) glint.style.setProperty('--glint', gv = gp);
      if (fl !== fv) glint.style.setProperty('--flash', fv = fl);
    }
    raf = requestAnimationFrame(frame);
  }
  function run() { if (!calm && !raf && pts) raf = requestAnimationFrame(frame); }
  function fit() { if (build()) { paint(null); idle = true; run(); } if (bar) dock(bar.classList.contains('band-gone')); }
  fit();
  if (window.ResizeObserver) new ResizeObserver(fit).observe(band); else window.addEventListener('resize', fit);
  function dock(gone) {
    if (!bar || !bar.classList) return;
    var logo = bar.querySelector('.brand-logo'), lines = bar.querySelector('.brand-lines');
    if (logo && lines && lines.offsetWidth) {
      bar.style.setProperty('--dock', (lines.offsetLeft - logo.offsetLeft + parseFloat(getComputedStyle(lines).paddingLeft)) + 'px');
    }
    bar.classList.toggle('band-gone', gone);
  }
  if (window.IntersectionObserver) new IntersectionObserver(function (e) { seen = e[0].isIntersecting; dock(!seen); run(); }).observe(band);
  else dock(true);
  document.addEventListener('visibilitychange', run);
})();

/* ------------------------------------------------------------ tiled buttons */
(function () {
  var HOSTS = '.btn, .dlbtn';
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var touch = window.matchMedia && window.matchMedia('(hover: none)').matches;
  function px(v) { return parseFloat(v) || 0; }
  /* The button face is a field of small triangular tiles, cut along the same
     diagonal as the corners. A soft hollow forms where the pointer is: each
     tile near it sinks by its own amount, darker the deeper it goes, and the
     tiles round it stand as its walls. The hollow comes in from the left
     edge, glides to the pointer and trails after it with some weight, the
     way a finger drags through sand, then leaves by the right edge and the
     face heals flat. Nothing loops and nothing moves once it is still. The
     lettering stays flat on top. Drawn on a canvas inside the outline. */
  function rgb(s) { var m = /(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(s || ''); return m ? [+m[1], +m[2], +m[3]] : [150, 63, 22]; }
  function field(host) {
    var st = host._fxField;
    if (st) return st;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    var cv = document.createElement('canvas'); cv.className = 'fx-tiles'; cv.setAttribute('aria-hidden', 'true');
    host.insertBefore(cv, host.firstChild);
    return host._fxField = { cv: cv, ctx: cv.getContext('2d'), raf: 0, on: false, force: 0, last: 0, ax: 0, ay: 0, bx: 0, by: 0, tx: 0, ty: 0 };
  }
  function measure(host, st) {
    var cs = getComputedStyle(host), r = host.getBoundingClientRect();
    st.rect = r; st.w = r.width; st.h = r.height; st.bl = px(cs.borderLeftWidth); st.bt = px(cs.borderTopWidth);
    st.cw = host.clientWidth; st.ch = host.clientHeight; st.cell = px(cs.getPropertyValue('--cut')) || 9;
    st.cv.style.left = '0'; st.cv.style.top = '0'; st.cv.style.width = st.cw + 'px'; st.cv.style.height = st.ch + 'px';
    st.hot = rgb(cs.getPropertyValue('--tile')); st.rest = rgb(cs.getPropertyValue('--tile-rest'));
    st.reach = Math.max(26, st.h * .78);                     /* how far from its centre the hollow is felt, in px */
  }
  function press(host, x, y) {                              /* x, y: where the pointer is, inside the button; omit for a pass on its own */
    if (calm) return;
    var st = field(host);
    if (!st.on && st.force < .02) {                          /* a fresh visit: the hollow starts at the left edge */
      measure(host, st);
      st.ax = st.bx = -st.reach * .6; st.ay = st.by = (y == null ? st.h * .5 : y);
    }
    st.on = true; st.auto = (x == null);
    if (x == null) { st.tx = st.w + st.reach; st.ty = st.h * .5; } else { st.tx = x; st.ty = y; }
    if (!st.raf) { st.last = 0; st.raf = requestAnimationFrame(function (ts) { dent(host, ts); }); }
  }
  function release(host) {
    var st = host._fxField;
    if (st && st.on) {                                       /* it goes on out by the right edge */
      st.on = false; st.tx = st.w + st.reach;
      if (!st.raf) { st.last = 0; st.raf = requestAnimationFrame(function (ts) { dent(host, ts); }); }
    }
  }
  function dent(host, now) {
    var st = host._fxField; st.raf = 0;
    var dt = st.last ? Math.min(.05, (now - st.last) / 1000) : .016; st.last = now;
    var ka = 1 - Math.exp(-dt * 4.6), kb = 1 - Math.exp(-dt * (st.auto ? 3.2 : 2.6));
    if (st.auto) st.ax += dt * (st.w + st.reach * 1.6) / 1.8;         /* a pass on its own crosses at a steady pace */
    else { st.ax += (st.tx - st.ax) * ka; st.ay += (st.ty - st.ay) * ka; }   /* first follower: eases toward the pointer */
    st.bx += (st.ax - st.bx) * kb; st.by += (st.ay - st.by) * kb;      /* second follower: trails the first, which draws the hollow out */
    if (st.auto && st.ax > st.w + st.reach * .55) st.on = false;
    st.force += ((st.on ? 1 : 0) - st.force) * (1 - Math.exp(-dt * (st.on ? 3.4 : 2.0)));
    var w = st.w, h = st.h, s = st.cell, dpr = Math.min(window.devicePixelRatio || 1, 3);
    var cw = Math.round(st.cw * dpr), ch = Math.round(st.ch * dpr);
    if (st.cv.width !== cw || st.cv.height !== ch) { st.cv.width = cw; st.cv.height = ch; }
    var c = st.ctx; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cw, ch);
    if (!st.on && st.force < .012) { st.force = 0; return; }             /* healed: canvas left clear, the plain face shows */
    c.setTransform(dpr, 0, 0, dpr, -st.bl * dpr, -st.bt * dpr);
    var col = host.matches(':hover') ? st.hot : st.rest, dim = (col[0] + col[1] + col[2]) < 210, pale = (col[0] + col[1] + col[2]) > 600;   /* dim: a near-black face, which cannot be shaded darker. pale: a paper face, shaded gently so dark lettering stays clear */
    var cols = Math.ceil(w / s), rows = Math.ceil(h / s), live = [];
    var ex = st.bx - st.ax, ey = st.by - st.ay, el = ex * ex + ey * ey, r0 = st.reach * .18, r1 = st.reach;
    for (var i = 0; i < cols; i++) for (var n = 0; n < rows; n++) for (var half = 0; half < 2; half++) {
      var x = i * s, y = n * s, gx = x + (half ? 2 : 1) * s / 3, gy = y + (half ? 2 : 1) * s / 3;
      var u = el > .01 ? Math.max(0, Math.min(1, ((gx - st.ax) * ex + (gy - st.ay) * ey) / el)) : 0;
      var dx = gx - (st.ax + ex * u), dy = gy - (st.ay + ey * u), dist = Math.sqrt(dx * dx + dy * dy);
      var f = (dist - r0) / (r1 - r0); f = f < 0 ? 0 : f > 1 ? 1 : f; f = 1 - f * f * (3 - 2 * f);   /* 1 at the centre, easing to 0 at the rim */
      var d = f * st.force;
      if (d > .006) live.push([d, x, y, half, dx / (dist || 1), dy / (dist || 1)]);
    }
    live.sort(function (m, q) { return q[0] - m[0]; });      /* deepest first, so the higher tiles overlap them */
    var k, t;
    var pit = pale ? .62 : .3;
    c.fillStyle = dim ? 'rgb(6,6,5)' : 'rgb(' + Math.round(col[0] * pit) + ',' + Math.round(col[1] * pit) + ',' + Math.round(col[2] * pit) + ')';
    for (k = 0; k < live.length; k++) {                      /* the shaded pit under the sunken tiles: their walls */
      t = live[k]; c.beginPath();
      if (t[3]) { c.moveTo(t[1] + s, t[2]); c.lineTo(t[1] + s, t[2] + s); c.lineTo(t[1], t[2] + s); }
      else { c.moveTo(t[1], t[2]); c.lineTo(t[1] + s, t[2]); c.lineTo(t[1], t[2] + s); }
      c.closePath(); c.fill();
    }
    for (k = 0; k < live.length; k++) {
      t = live[k]; var d2 = t[0], ox = d2 * s * .26, oy = d2 * s * .40, sc = 1 - .1 * d2;   /* a sunken tile sits lower and a little smaller */
      var gx2 = t[1] + (t[3] ? 2 : 1) * s / 3, gy2 = t[2] + (t[3] ? 2 : 1) * s / 3;
      c.save(); c.translate(gx2 + ox, gy2 + oy); c.scale(sc, sc); c.translate(-gx2, -gy2);
      c.beginPath();
      if (t[3]) { c.moveTo(t[1] + s, t[2]); c.lineTo(t[1] + s, t[2] + s); c.lineTo(t[1], t[2] + s); }
      else { c.moveTo(t[1], t[2]); c.lineTo(t[1] + s, t[2]); c.lineTo(t[1], t[2] + s); }
      c.closePath();
      /* light falls from the upper left: the wall of the hollow that faces it brightens, the wall with its back to it darkens */
      var slope = (t[4] * .62 + t[5] * .78) * 4 * d2 * (1 - d2), sh = 1 - (pale ? .16 : .34) * d2 + (pale ? .14 : .30) * slope + (t[3] ? -.035 : .035) * Math.min(1, d2 * 4);
      var add = dim ? 255 * (.085 * Math.min(1, d2 * 2.2) + .2 * Math.max(0, slope)) : 0;   /* on a near-black face the hollow is shown by light on its tiles instead */
      c.fillStyle = 'rgb(' + Math.max(0, Math.min(255, Math.round(col[0] * sh + add))) + ',' + Math.max(0, Math.min(255, Math.round(col[1] * sh + add * .97))) + ',' + Math.max(0, Math.min(255, Math.round(col[2] * sh + add * .88))) + ')';
      c.fill(); c.restore();
    }
    /* pointer resting and everything caught up: hold this picture and stop drawing until it moves */
    if (st.on && !st.auto && st.force > .996 && Math.abs(st.tx - st.ax) < .2 && Math.abs(st.ty - st.ay) < .2 && Math.abs(st.ax - st.bx) < .2 && Math.abs(st.ay - st.by) < .2) return;
    st.raf = requestAnimationFrame(function (ts) { dent(host, ts); });
  }
  function swell(host, e) {
    if (e && e.clientX != null) { var r = host.getBoundingClientRect(); press(host, e.clientX - r.left, e.clientY - r.top); }
    else press(host);
  }
  function ebb(host) { release(host); }

  /* ---- pointing, touching, coming into view ---- */
  /* A touch screen has no pointer, so there the hollow crosses a button once
     as it comes onto the screen, and again when it is touched. */
  function mouse(e) { return !e.pointerType || e.pointerType === 'mouse' || e.pointerType === 'pen'; }
  function host(e) { return e.target.closest && e.target.closest(HOSTS); }
  document.addEventListener('pointerover', function (e) {
    var t = mouse(e) && host(e);
    if (t && !(e.relatedTarget && t.contains(e.relatedTarget))) swell(t, e);
  });
  document.addEventListener('pointerout', function (e) {
    var t = mouse(e) && host(e);
    if (t && !(e.relatedTarget && t.contains(e.relatedTarget))) ebb(t);
  });
  document.addEventListener('pointermove', function (e) {
    var t = mouse(e) && host(e);
    if (t && t._fxField && t._fxField.on) swell(t, e);
  }, { passive: true });
  document.addEventListener('pointerdown', function (e) {
    var t = !mouse(e) && host(e);
    if (t) swell(t);
  }, { passive: true });
  if (touch && !calm && window.IntersectionObserver) {
    var seen = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        if (!en.isIntersecting) return;
        var t = en.target; seen.unobserve(t);
        setTimeout(function () { swell(t); }, 250);
      });
    }, { threshold: .5 });
    var all = document.querySelectorAll(HOSTS);
    for (var i = 0; i < all.length; i++) seen.observe(all[i]);
  }
})();
