/**
 * /r/<id>: a ride planned in an AI assistant. The page itself comes from the server
 * (api/_lib/shared-route.js); this draws the elevation chart and the map, and links the
 * two: moving along the chart moves a dot on the map, and a place's pin, map marker and
 * row light up together. Without this script the ride's figures and places still read.
 */
(function () {
  "use strict";

  var KIT = "/assets/design-system/map/map-kit.js";
  var PINS = "/assets/design-system/map-pins/";
  var STYLE = "/assets/vendor/basemap/zyflow-v1.json";
  var TILES = ["https://tiles.zyflow.eu/zyflow.pmtiles", "https://tiles2.zyflow.eu/zyflow.pmtiles"];
  // One line, only OpenStreetMap linked (design-system docs/map-kit.md).
  var CREDIT = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a> · © OpenMapTiles';
  var PLAY = "com.jakob_robic.zyflowmobileapp";

  var wide = window.matchMedia("(min-width: 1100px)");
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var esc = function (s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  };

  /* —— App —— */

  function track(name, props) {
    if (window.ZyflowPosthog && typeof window.ZyflowPosthog.capture === "function") window.ZyflowPosthog.capture(name, props || {});
  }

  function initDialog(dialog) {
    dialog.addEventListener("click", function (e) {
      if (e.target === dialog || e.target.closest("[data-app-modal-close], .sr-dialog__close")) dialog.close();
    });
  }

  /** On a computer the app is on another device: show the ride's code to scan. */
  function showCode() {
    var dialog = $(".sr-dialog--code");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.className = "sr-dialog sr-dialog--code";
      dialog.setAttribute("aria-label", "Open in the app");
      dialog.innerHTML = '<button type="button" class="sr-dialog__close" aria-label="Close">×</button><h2 class="sr-h2">Open in the app</h2>' +
        ($(".sr-qr__code") ? $(".sr-qr__code").outerHTML : "") + '<p>Scan it with your phone.</p>';
      var badges = $(".sr-badges");
      if (badges) dialog.appendChild(badges.cloneNode(true));
      document.body.appendChild(dialog);
      initDialog(dialog);
    }
    dialog.showModal();
  }

  /** On a phone: open the app, or its store page when the app doesn't take over. */
  function openApp(id) {
    var ua = navigator.userAgent || "";
    if (/Android/i.test(ua)) {
      var store = "https://play.google.com/store/apps/details?id=" + PLAY;
      if (/Chrome\/\d|SamsungBrowser\/\d/.test(ua) && !/;\s*wv\)/.test(ua)) {
        location.href = "intent://r/" + id + "#Intent;scheme=zyflow;package=" + PLAY + ";S.browser_fallback_url=" + encodeURIComponent(store) + ";end";
      } else location.href = store;
      return;
    }
    var link = $('.sr-badges a[href*="apps.apple.com"]');
    var timer = setTimeout(function () { if (!document.hidden && link) location.href = link.href; }, 1500);
    document.addEventListener("visibilitychange", function () { if (document.hidden) clearTimeout(timer); }, { once: true });
    location.href = "zyflow://r/" + id;
  }

  function initActions(id) {
    var isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    var modal = $("#app-modal");
    if (modal) initDialog(modal);
    document.addEventListener("click", function (e) {
      var el = e.target.closest("[data-open-app], [data-get-app], [data-gpx], [data-planner]");
      if (!el) return;
      if (el.hasAttribute("data-gpx")) return track("shared_route_gpx");
      if (el.hasAttribute("data-planner")) return track("shared_route_planner");
      if (el.hasAttribute("data-get-app")) {
        if (!modal || typeof modal.showModal !== "function") return;
        e.preventDefault();
        return modal.showModal();
      }
      e.preventDefault();
      track("shared_route_open_app");
      if (isPhone) openApp(id);
      else showCode();
    });
  }

  /* —— Deleting the ride —— */

  /** The key from the rider's own link, kept in this browser (see the head of shared-route.html). */
  function rideKey(id, forget) {
    var all = {};
    try { all = JSON.parse(localStorage.getItem("zyflow-ride-keys") || "{}"); } catch (e) { /* none kept */ }
    if (!forget) return window.zyRideKey || (all[id] && all[id].key) || "";
    delete all[id];
    try { localStorage.setItem("zyflow-ride-keys", JSON.stringify(all)); } catch (e) { /* none kept */ }
  }

  function showDeleted() {
    var main = $("main");
    $$(".sr-split, #sr-data, dialog.sr-dialog", document).forEach(function (el) { el.remove(); });
    main.insertAdjacentHTML("afterbegin",
      '<header class="sr-gone__top"><a href="/" aria-label="Zyflow"><img class="sr-logo" src="/assets/design-system/logos/zyflow-wordmark.svg" width="96" height="30" alt="Zyflow"></a></header>' +
      '<section class="sr-gone"><p class="sr-eyebrow">Ride deleted</p><h1 class="sr-h1" tabindex="-1">This route <span>is gone</span></h1>' +
      '<p class="sr-gone__lead">The link no longer works for anyone. You can ask for a new ride any time.</p>' +
      '<div class="sr-acts"><a class="sr-btn sr-btn--primary" href="/tours">Browse routes</a><a class="sr-btn sr-btn--ghost" href="#get-app" data-get-app>Get the app</a></div></section>');
    document.body.setAttribute("data-page", "expired");
    document.title = "Ride deleted | Zyflow";
    window.scrollTo(0, 0);
    $(".sr-gone .sr-h1").focus({ preventScroll: true });
  }

  function initDelete(id) {
    var open = $("[data-delete]"), key = rideKey(id), dialog = null;
    if (!open || !key || typeof HTMLDialogElement !== "function") return;
    open.hidden = false;
    open.addEventListener("click", function () {
      if (!dialog) {
        dialog = document.createElement("dialog");
        dialog.className = "sr-dialog sr-dialog--ask";
        dialog.setAttribute("aria-labelledby", "sr-ask");
        dialog.innerHTML = '<h2 class="sr-h2" id="sr-ask">Delete this ride?</h2><p>The link stops working for everyone.<br>This can’t be undone.</p>' +
          '<p class="sr-dialog__error" role="alert" hidden>That didn’t work. Try again in a minute.</p>' +
          '<button type="button" class="sr-btn sr-btn--danger" data-yes>Delete ride</button><button type="button" class="sr-btn sr-btn--ghost" data-app-modal-close autofocus>Keep it</button>';
        document.body.appendChild(dialog);
        initDialog(dialog);
        $("[data-yes]", dialog).addEventListener("click", function () {
          var yes = this, error = $(".sr-dialog__error", dialog);
          yes.disabled = true;
          error.hidden = true;
          fetch("/r/" + id, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: key }) })
            .then(function (res) {
              if (!res.ok) throw new Error(String(res.status));
              rideKey(id, true);
              track("shared_route_delete");
              showDeleted();
            })
            .catch(function () { yes.disabled = false; error.hidden = false; });
        });
      }
      $(".sr-dialog__error", dialog).hidden = true;
      dialog.showModal();
    });
  }

  /* —— Figures —— */

  /** Even steps that give at most `most` marks between lo and hi. */
  function steps(lo, hi, most) {
    var sizes = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
    var size = sizes.filter(function (s) { return (hi - lo) / s <= most; })[0] || 5000;
    var out = [];
    for (var v = Math.ceil(lo / size) * size; v <= hi; v += size) out.push(v);
    return out;
  }

  function Profile(ride) {
    // The height model wobbles by a few metres from sample to sample.
    var ele = ride.ele.map(function (e, i, all) { return i && i < all.length - 1 ? (all[i - 1] + 2 * e + all[i + 1]) / 4 : e; });
    var n = ele.length - 1, km = ride.km;
    // About 1 km around a point, so the colours read as stretches and not as speckle.
    var half = Math.min(0.5, km / 30);
    this.km = km;
    this.at = function (k) {
      var i = Math.max(0, Math.min(n, (k / km) * n)), a = Math.floor(i), b = Math.min(n, a + 1);
      return ele[a] + (ele[b] - ele[a]) * (i - a);
    };
    this.grade = function (k) {
      var a = Math.max(0, k - half), b = Math.min(km, k + half);
      return (this.at(b) - this.at(a)) / ((b - a) * 10);
    };
    var lo = Math.min.apply(null, ele), hi = Math.max.apply(null, ele);
    // At least 120 m tall: a flat ride should look flat.
    var span = Math.max(120, hi - lo), mid = (lo + hi) / 2;
    this.lo = Math.max(Math.min(lo, 0), (hi - lo < 120 ? mid - span / 2 : lo) - span * 0.08);
    this.hi = this.lo + span * 1.14;
    this.points = ele.map(function (e, i) { return [(i / n) * km, e]; });
  }
  function tier(g) {
    g = Math.abs(g);
    return g < 3 ? "flat" : g <= 7 ? "moderate" : "steep";
  }

  /** Every mark at its true km; places closer than `min` px share one pin at their middle. */
  function share(places, x, min) {
    var out = [];
    places.forEach(function (p) {
      var at = x(p.km), last = out[out.length - 1];
      if (last && at - last.first < min) { last.xs.push(at); last.places.push(p); }
      else out.push({ first: at, xs: [at], places: [p] });
    });
    out.forEach(function (c) { c.x = c.xs.reduce(function (a, b) { return a + b; }) / c.xs.length; });
    return out;
  }

  /* —— Page —— */

  function init(ride) {
    var profile = ride.ele.length ? new Profile(ride) : null;
    var places = ride.places.map(function (p, i) { return Object.assign({ i: i }, p, { km: Math.min(p.km, ride.km) }); });
    var map = null; // { cursor(km|null), place(i|null) } once it has loaded
    var pins = []; // [{ el, places }] in the chart's lanes
    var active = null;

    /** Lights a place up in the lanes, the lists and on the map. */
    function setPlace(i) {
      if (active === i) return;
      active = i;
      $$("[data-row]").forEach(function (el) { el.classList.toggle("is-on", i !== null && Number(el.dataset.row) === i); });
      pins.forEach(function (p) { p.el.classList.toggle("is-on", i !== null && p.places.some(function (x) { return x.i === i; })); });
      if (map) map.place(i);
    }

    function goToRow(i) {
      var row = $("#p" + i);
      if (!row) return;
      setPlace(i);
      row.scrollIntoView({ block: "center", behavior: calm.matches ? "auto" : "smooth" });
      row.focus({ preventScroll: true });
    }

    function chart(box) {
      var width = Math.floor(box.clientWidth);
      if (!width || !profile) return;
      var isWide = wide.matches;
      var x0 = isWide ? 96 : 54, x1 = width, top = isWide ? 16 : 10, base = isWide ? 236 : 190;
      var X = function (k) { return x0 + (k / ride.km) * (x1 - x0); };
      var Y = function (e) { return base - ((e - profile.lo) / (profile.hi - profile.lo)) * (base - top); };
      var f = function (v) { return v.toFixed(1); };
      var svg = "";
      steps(profile.lo + (profile.hi - profile.lo) * 0.04, profile.hi, 5).forEach(function (e) {
        svg += '<line class="sr-grid" x1="' + x0 + '" x2="' + x1 + '" y1="' + f(Y(e)) + '" y2="' + f(Y(e)) + '"/><text x="' + (x0 - 10) + '" y="' + f(Y(e) + 4) + '" text-anchor="end">' + e.toLocaleString("en") + "</text>";
      });
      steps(0, ride.km, 6).forEach(function (k) {
        if (!k) return;
        svg += '<line class="sr-grid" x1="' + f(X(k)) + '" x2="' + f(X(k)) + '" y1="' + top + '" y2="' + base + '"/>';
        if (X(k) - x0 > 48 && x1 - X(k) > 8) svg += '<text x="' + f(X(k)) + '" y="' + (base + 21) + '" text-anchor="middle">' + k + "</text>";
      });
      var pts = profile.points.map(function (p) { return f(X(p[0])) + " " + f(Y(p[1])); });
      svg += '<path class="sr-area" d="M' + f(x0) + " " + base + "L" + pts.join("L") + "L" + f(x1) + " " + base + 'Z"/>';
      for (var i = 1; i < pts.length;) {
        var kind = tier(profile.grade((profile.points[i - 1][0] + profile.points[i][0]) / 2)), from = i - 1;
        while (i < pts.length && tier(profile.grade((profile.points[i - 1][0] + profile.points[i][0]) / 2)) === kind) i++;
        svg += '<path class="sr-line sr-t--' + kind + '" d="M' + pts.slice(from, i).join("L") + '"/>';
      }
      svg += '<path class="sr-axis" fill="none" d="M' + x0 + " " + top + "V" + base + "H" + x1 + '"/><text x="' + x0 + '" y="' + (base + 21) + '">KM 0</text>';

      var lanes = isWide ? ride.lanes : [];
      var laneY = function (i) { return base + 96 + i * 40; };
      lanes.forEach(function (l, i) {
        svg += '<text class="sr-lane" x="0" y="' + (laneY(i) + 4.5) + '">' + esc(l.name) + '</text><line class="sr-laneline" x1="' + x0 + '" x2="' + x1 + '" y1="' + laneY(i) + '" y2="' + laneY(i) + '"/>';
      });
      var bottom = lanes.length ? laneY(lanes.length - 1) : base;
      var height = lanes.length ? bottom + 24 : base + 26;
      svg += '<g class="sr-cursor" hidden style="display:none"><line y1="' + top + '" y2="' + bottom + '"/><circle r="6"/></g>';
      box.innerHTML = '<svg width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + " " + height + '" aria-hidden="true">' + svg + "</svg>" +
        '<div class="sr-legend">' + [["flat", "Flat (<3%)"], ["moderate", "Moderate (3–7%)"], ["steep", "Steep (>7%)"]].map(function (l) { return '<span><i class="sr-t--' + l[0] + '"></i>' + esc(l[1]) + "</span>"; }).join("") + "</div>" +
        '<div class="sr-plot" tabindex="0" role="slider" aria-label="Elevation along the ride" aria-valuemin="0" aria-valuemax="' + Math.round(ride.km) + '" aria-valuenow="0"></div><div class="sr-tip" hidden></div>';
      var legend = $(".sr-legend", box), plot = $(".sr-plot", box), tip = $(".sr-tip", box), cursor = $(".sr-cursor", box);
      if (lanes.length) legend.style.cssText = "position:absolute;left:" + x0 + "px;right:0;top:" + (base + 36) + "px;justify-content:center";
      else legend.style.cssText = "margin-top:12px;padding-left:" + x0 + "px";
      plot.style.cssText = "left:" + x0 + "px;width:" + (x1 - x0) + "px;top:" + top + "px;height:" + (base - top) + "px";

      pins = [];
      lanes.forEach(function (l, li) {
        share(places.filter(function (p) { return p.g === l.id; }), X, 16).forEach(function (c) {
          var el = document.createElement("button");
          el.type = "button";
          el.className = "sr-pin";
          el.style.left = f(c.x) + "px";
          el.style.top = laneY(li) + "px";
          el.setAttribute("aria-label", c.places.map(function (p) { return p.name + ", km " + Math.round(p.km); }).join("; "));
          el.innerHTML = '<img src="' + PINS + "poi-" + c.places[0].type + '@2x.png" alt="">';
          var show = function () { hideCursor(); setPlace(c.places[0].i); placeTip(c, laneY(li)); };
          var hide = function () { setPlace(null); tip.hidden = true; };
          el.addEventListener("mouseenter", show);
          el.addEventListener("focus", show);
          el.addEventListener("mouseleave", hide);
          el.addEventListener("blur", hide);
          el.addEventListener("click", function () { tip.hidden = true; goToRow(c.places[0].i); });
          box.appendChild(el);
          pins.push({ el: el, places: c.places });
        });
      });

      function placeTip(c, y) {
        tip.className = "sr-tip sr-place-tip";
        tip.innerHTML = c.places.slice(0, 3).map(function (p) {
          return "<b>" + esc(p.name) + "</b><em>" + esc(p.meta.replace(" · ", " · km " + Math.round(p.km) + " · ").replace(/^(?!.* · km )/, "km " + Math.round(p.km) + " · ")) + "</em>" +
            (p.hours && p.hours.length <= 60 ? "<em>" + esc(p.hours.replace(/\s*;\s*/g, " · ").replace(/-/g, "–")) + "</em>" : "") +
            (p.site ? "<u>" + esc(p.site) + "</u>" : "");
        }).join("");
        tip.hidden = false;
        var w = tip.offsetWidth;
        tip.style.left = Math.max(0, Math.min(width - w, c.x - w / 2)) + "px";
        tip.style.top = y - tip.offsetHeight - 24 + "px";
      }

      var km = 0;
      function setCursor(k) {
        km = Math.max(0, Math.min(ride.km, k));
        var x = X(km), y = Y(profile.at(km)), g = Math.round(profile.grade(km)), kind = tier(g);
        var label = ride.km >= 20 ? String(Math.round(km)) : km.toFixed(1);
        var high = (Math.round(profile.at(km) / 5) * 5).toLocaleString("en") + " m";
        var word = kind === "flat" ? "flat" : kind + (g > 0 ? " climb" : " descent");
        cursor.style.display = "";
        cursor.firstChild.setAttribute("x1", f(x));
        cursor.firstChild.setAttribute("x2", f(x));
        cursor.lastChild.setAttribute("cx", f(x));
        cursor.lastChild.setAttribute("cy", f(y));
        var pct = (g > 0 ? "+" : g < 0 ? "−" : "") + Math.abs(g) + "%";
        if (isWide) {
          tip.className = "sr-tip";
          tip.innerHTML = '<dl class="sr-read" style="padding:0"><div><dt>Distance</dt><dd>' + label + " km</dd></div><div><dt>Elevation</dt><dd>" + high + "</dd></div><div><dt>Gradient</dt><dd>" + pct + " · " + word + "</dd></div></dl>";
        } else {
          tip.className = "sr-tip sr-place-tip";
          tip.innerHTML = "<b>" + label + " km</b><em>" + high + "</em><em>" + pct + " · " + kind + "</em>";
        }
        tip.hidden = false;
        var w = tip.offsetWidth, gap = isWide ? 30 : 12;
        tip.style.left = (x + gap + w <= width ? x + gap : x - gap - w) + "px";
        tip.style.top = (isWide ? Math.min(y + 14, base - tip.offsetHeight + 40) : top + 2) + "px";
        plot.setAttribute("aria-valuenow", String(Math.round(km)));
        plot.setAttribute("aria-valuetext", "Kilometre " + label + ", " + high + ", " + pct + " " + word);
        if (map) map.cursor(km, "KM " + label);
      }
      function hideCursor() {
        cursor.style.display = "none";
        tip.hidden = true;
        if (map) map.cursor(null);
      }
      var follow = function (e) { setCursor(((e.clientX - plot.getBoundingClientRect().left) / plot.clientWidth) * ride.km); };
      plot.addEventListener("pointerdown", follow);
      plot.addEventListener("pointermove", follow);
      plot.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse" && document.activeElement !== plot) hideCursor(); });
      plot.addEventListener("focus", function () { if (plot.matches(":focus-visible")) setCursor(km); });
      plot.addEventListener("blur", hideCursor);
      plot.addEventListener("keydown", function (e) {
        var step = ride.km / 60;
        var to = { ArrowRight: km + step, ArrowUp: km + step, ArrowLeft: km - step, ArrowDown: km - step, PageUp: km + step * 6, PageDown: km - step * 6, Home: 0, End: ride.km }[e.key];
        if (to === undefined) return e.key === "Escape" ? hideCursor() : undefined;
        e.preventDefault();
        setCursor(to);
      });
    }

    /** Phone: each kind of stop has its own line from start to finish. */
    function tracks() {
      $$("[data-track]").forEach(function (box) {
        var width = box.clientWidth;
        if (!width) return;
        var own = places.filter(function (p) { return p.g === box.dataset.track; });
        var html = share(own, function (k) { return (k / ride.km) * width; }, 14).map(function (c) {
          return '<img src="' + PINS + "poi-" + c.places[0].type + '@2x.png" alt="" style="left:' + c.x.toFixed(1) + 'px">';
        }).join("");
        if (box.dataset.track === "water") {
          var last = -100;
          own.forEach(function (p) {
            var x = Math.max(8, Math.min(width - 10, (p.km / ride.km) * width));
            if (x - last < 24) return;
            last = x;
            html += '<b style="left:' + x.toFixed(1) + 'px">' + Math.round(p.km) + "</b>";
          });
          html += '<span class="sr-eyebrow">km from start</span>';
          box.classList.add("sr-track--km");
        }
        box.innerHTML = html;
      });
    }

    function initGroups() {
      $$(".sr-group__toggle").forEach(function (b) {
        var group = b.closest(".sr-group"), open = group.classList.contains("is-open");
        b.addEventListener("click", function () {
          if (wide.matches) return;
          open = group.classList.toggle("is-open");
          b.setAttribute("aria-expanded", String(open));
        });
        var sync = function () {
          b.disabled = wide.matches;
          b.setAttribute("aria-expanded", String(wide.matches || open));
        };
        sync();
        wide.addEventListener("change", sync);
      });
      $$("[data-row]").forEach(function (row) {
        row.addEventListener("mouseenter", function () { if (wide.matches) setPlace(Number(row.dataset.row)); });
        row.addEventListener("mouseleave", function () { if (wide.matches) setPlace(null); });
      });
    }

    function initBar() {
      var bar = $("[data-pinbar]"), cover = $("[data-cover]"), zyflow = $(".sr-zyflow");
      if (!bar || !window.IntersectionObserver) return;
      var update = function () {
        var on = cover.getBoundingClientRect().bottom < 200 && zyflow.getBoundingClientRect().top > 64;
        bar.classList.toggle("is-on", on);
        bar.inert = !on;
      };
      window.addEventListener("scroll", update, { passive: true });
      window.addEventListener("resize", update);
      update();
    }

    var box = $("[data-chart]"), drawn = "";
    function draw() {
      var key = document.documentElement.clientWidth + "|" + wide.matches;
      if (key === drawn) return;
      drawn = key;
      if (box) chart(box);
      if (!wide.matches) tracks();
    }
    draw();
    window.addEventListener("resize", draw);
    initGroups();
    initBar();
    loadMap($("[data-map]"), ride, places, { setPlace: setPlace, goToRow: goToRow }).then(function (m) { map = m; }, function () { still($("[data-map]"), ride.id); });
  }

  /* —— Map —— */

  /** No WebGL, or the map could not load: the picture made for the chat card. */
  function still(box, id) {
    box.innerHTML = '<img class="sr-map__still" src="/r/' + encodeURIComponent(id) + '/map.png" alt="Map of the ride">';
  }

  function script(src) {
    return new Promise(function (ok, no) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = no;
      document.head.appendChild(s);
    });
  }
  function css(href) {
    var l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    document.head.appendChild(l);
  }

  /** The standby copy when the main map server doesn't answer within 4 s. */
  function tilesUrl() {
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 4000);
    return fetch(TILES[0], { headers: { Range: "bytes=0-126" }, signal: stop.signal, cache: "no-store" })
      .then(function (r) { return r.ok ? TILES[0] : TILES[1]; }, function () { return TILES[1]; })
      .finally(function () { clearTimeout(timer); });
  }

  /** Where the ride is at a km, along the drawn line. */
  function along(line, km) {
    var sum = [0], rad = Math.PI / 180;
    for (var i = 1; i < line.length; i++) {
      var a = line[i - 1], b = line[i];
      var dx = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * rad), dy = b[1] - a[1];
      sum.push(sum[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    var total = sum[sum.length - 1];
    return function (k) {
      var d = (k / km) * total, lo = 1, hi = line.length - 1;
      while (lo < hi) { var m = (lo + hi) >> 1; if (sum[m] < d) lo = m + 1; else hi = m; }
      var t = (d - sum[lo - 1]) / (sum[lo] - sum[lo - 1] || 1), a = line[lo - 1], b = line[lo];
      return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    };
  }

  function loadMap(box, ride, places, on) {
    if (!box) return Promise.reject(new Error("no map box"));
    css("/assets/vendor/maplibre-gl/maplibre-gl.css");
    css("/assets/design-system/map/map-kit.css");
    return Promise.all([
      script("/assets/vendor/maplibre-gl/maplibre-gl.js"),
      script("/assets/vendor/pmtiles/pmtiles.js"),
      import(KIT),
      fetch(STYLE).then(function (r) { return r.json(); }),
      tilesUrl(),
    ]).then(function (got) {
      var kit = got[2], style = got[3], gl = window.maplibregl;
      gl.addProtocol("pmtiles", new window.pmtiles.Protocol().tile);
      style.sources.openmaptiles.url = "pmtiles://" + got[4];
      var holder = document.createElement("div");
      box.appendChild(holder);
      var pad = function () { return Math.round(Math.min(box.clientWidth, box.clientHeight) * (wide.matches ? 0.13 : 0.1)); };
      var map;
      try {
        map = new gl.Map({
          container: holder,
          style: kit.sanitizeStyle(style, { calm: false }),
          bounds: kit.routeBounds(ride.line),
          fitBoundsOptions: { padding: pad() },
          attributionControl: false,
          // The page scrolls over the map; two fingers or Ctrl/⌘ move the map itself.
          cooperativeGestures: true,
        });
      } catch (e) {
        holder.remove();
        throw e;
      }
      map.addControl(new gl.AttributionControl({ compact: false, customAttribution: CREDIT }), "bottom-right");
      // Before the tiles are in: the ride is what matters.
      map.once("style.load", function () { kit.addRoute(map, "ride", ride.line, { variant: "hero" }); });

      var nodes = {};
      places.slice().sort(function (a, b) { return b.at[1] - a.at[1]; }).forEach(function (p) {
        var el = kit.poiMarker(p.type, { basePath: PINS, title: p.name });
        el.style.cursor = "pointer";
        el.removeAttribute("title"); // the chip shows the name
        el.addEventListener("mouseenter", function () { on.setPlace(p.i); });
        el.addEventListener("mouseleave", function () { on.setPlace(null); });
        el.addEventListener("click", function () { if (wide.matches) on.goToRow(p.i); else on.setPlace(p.i); });
        kit.addMarker(gl, map, p.at, el);
        nodes[p.i] = el;
      });
      kit.addMarker(gl, map, ride.line[0], kit.endpointMarker("start"));
      if (!ride.loop) kit.addMarker(gl, map, ride.line[ride.line.length - 1], kit.endpointMarker("end"));

      var marker = function (cls, opts) {
        var el = document.createElement("div");
        el.className = cls;
        el.style.zIndex = "5";
        return { el: el, m: new gl.Marker(Object.assign({ element: el }, opts)) };
      };
      var dot = marker("sr-dot"), chip = marker("sr-chip", { anchor: "left", offset: [20, 0] });
      var spot = along(ride.line, ride.km), lit = null;
      var resize = function () {
        map.resize();
        if (!map.isMoving()) map.fitBounds(kit.routeBounds(ride.line), { padding: pad(), duration: 0 });
      };
      wide.addEventListener("change", resize);
      return {
        cursor: function (km, label) {
          if (km === null) { dot.m.remove(); chip.m.remove(); return; }
          var at = spot(km);
          dot.m.setLngLat(at).addTo(map);
          chip.el.className = "sr-chip sr-chip--km maplibregl-marker";
          chip.el.textContent = label;
          chip.m.setLngLat(at).addTo(map);
        },
        place: function (i) {
          if (lit !== null && nodes[lit]) { kit.setPoiSelected(nodes[lit], false); nodes[lit].style.zIndex = ""; }
          lit = i;
          if (i === null || !nodes[i]) { chip.m.remove(); return; }
          kit.setPoiSelected(nodes[i], true);
          nodes[i].style.zIndex = "4";
          var p = places.filter(function (x) { return x.i === i; })[0];
          chip.el.className = "sr-chip maplibregl-marker";
          chip.el.textContent = p.name;
          chip.m.setLngLat(p.at).addTo(map);
        },
      };
    });
  }

  var data = $("#sr-data"), ride = data ? JSON.parse(data.textContent) : null;
  initActions(ride ? ride.id : "");
  if (ride) {
    initDelete(ride.id);
    init(ride);
  }
})();
