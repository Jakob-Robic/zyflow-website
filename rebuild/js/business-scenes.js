/**
 * Maps and small behaviours on the business pages (/business and the pages under it).
 * 1. The example network map on the Destinations page: several routes on one
 *    map, with the map kit, like js/business-map.js.
 * 2. The search field on the Questions page: filters the questions as you type.
 * 3. The Yearly / Monthly switch on the Pricing page: swaps the prices (monthly is double).
 * 4. The layered scene on the Destinations page: a still map (map kit, one route in the
 *    planner's line style) under the planner's parts, which drift a few pixels apart on scroll.
 * 5. The partner portal scene on the Destinations page (What you get): a still map of the
 *    example network's six routes under the portal's parts, which drift the same way.
 * 6. The two website windows on the Destinations page (On your site and your partners'):
 *    the still maps inside the rebuilt network widgets.
 * 7. The layered scene on the Cafés & shops page (Three ways riders find your place): a still
 *    map of a planned loop with the planner's pins along it, under the planner's parts.
 * 8. The listing layers on the Cafés & shops page (three short steps): the same drift, no map.
 * 9. The layered scene on the Hub (What is Zyflow?): a still map of a signed loop with demo places
 *    along it, under the web planner, the website widget and the app phone (with its own small map).
 * 10. The layered scene on the Pricing page (On every plan): a still map of one ride from a demo stay
 *    under the four widgets (Map + list, Place carousel, Route card, Full page on a phone).
 */
(function () {
  const MAPLIBRE_CSS = "/assets/vendor/maplibre-gl/maplibre-gl.css";
  const MAPLIBRE_JS = "/assets/vendor/maplibre-gl/maplibre-gl.js";
  const MAP_KIT_CSS = "/assets/design-system/map/map-kit.css";
  const MAP_KIT_JS = "/assets/design-system/map/map-kit.js";
  const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
  const MAP_PINS_PATH = "/assets/design-system/map-pins/";

  // The map credit as the small "i" button (same as tour-map.js on phones): MapLibre opens the
  // panel the first time a control turns compact; marking it compact up front skips that.
  function collapseCredit(el) {
    const attrib = el.querySelector(".maplibregl-ctrl-attrib");
    if (!attrib) return;
    attrib.classList.add("maplibregl-compact");
    attrib.classList.remove("maplibregl-compact-show");
    attrib.removeAttribute("open");
  }

  function loadCss(href) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
  }

  /** MapLibre and the map kit, loaded once for the page (used by the newer scenes). */
  async function loadMapKit() {
    loadCss(MAPLIBRE_CSS);
    loadCss(MAP_KIT_CSS);
    const [zyMap] = await Promise.all([
      import(MAP_KIT_JS),
      window.maplibregl
        ? Promise.resolve()
        : new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src = MAPLIBRE_JS;
            s.onload = resolve;
            s.onerror = reject;
            document.head.appendChild(s);
          }),
    ]);
    return { zyMap, maplibregl: window.maplibregl };
  }

  /** Re-frame a still map when its box changes size. */
  function refitOnResize(el, map, fit) {
    let lastW = 0;
    let lastH = 0;
    new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      map.resize();
      fit();
    }).observe(el);
  }

  async function initNetwork(el) {
    const jsonEl = (el.parentElement || document).querySelector("[data-business-network-json]");
    if (!jsonEl) return;
    const data = JSON.parse(jsonEl.textContent || "null");
    if (!data || !Array.isArray(data.routes)) return;
    loadCss(MAPLIBRE_CSS);
    loadCss(MAP_KIT_CSS);
    const [zyMap] = await Promise.all([
      import(MAP_KIT_JS),
      new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = MAPLIBRE_JS;
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
      }),
    ]);
    const maplibregl = window.maplibregl;
    const map = new maplibregl.Map({
      container: el,
      style: STYLE_URL,
      attributionControl: { compact: true },
      cooperativeGestures: true,
      fadeDuration: 0,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    const all = data.routes.flatMap((r) => r.coords);
    const bounds = all.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(all[0], all[0]));
    const fit = () => {
      const pad = el.clientWidth < 500 ? 36 : 72;
      map.fitBounds(bounds, { padding: pad, duration: 0 });
    };
    map.on("load", () => {
      // Every route in a network keeps its own palette colour (the portal's RIDE_COLORS).
      data.routes.forEach((r, i) => {
        const id = `route-${i}`;
        zyMap.addRoute(map, id, r.coords, { variant: "hero" });
        if (r.color && map.getLayer(id)) map.setPaintProperty(id, "line-color", r.color);
      });
      fit();
      zyMap.addMarker(maplibregl, map, data.routes[0].coords[0], zyMap.endpointMarker("start"));
    });
    new ResizeObserver(() => {
      map.resize();
      fit();
    }).observe(el);
  }

  /** The scene's map: one route, a still picture (no zoom or drag), framed between the layers. */
  async function initSceneMap(scene) {
    const el = scene.querySelector("[data-scene-map]");
    const jsonEl = scene.querySelector("[data-scene-json]");
    if (!el || !jsonEl) return;
    const data = JSON.parse(jsonEl.textContent || "null");
    if (!data || !Array.isArray(data.coords)) return;
    loadCss(MAPLIBRE_CSS);
    loadCss(MAP_KIT_CSS);
    const [zyMap] = await Promise.all([
      import(MAP_KIT_JS),
      window.maplibregl
        ? Promise.resolve()
        : new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src = MAPLIBRE_JS;
            s.onload = resolve;
            s.onerror = reject;
            document.head.appendChild(s);
          }),
    ]);
    const maplibregl = window.maplibregl;
    const map = new maplibregl.Map({
      container: el,
      style: STYLE_URL,
      attributionControl: false,
      interactive: false,
      fadeDuration: 0,
    });
    // Map credit inside the map, bottom right, nudged clear of the phone by CSS (.bc-scene__map);
    // when the layers stack (900 px and under) it is the small "i" button in the free top-left corner.
    const sceneNarrow = window.matchMedia && window.matchMedia("(max-width: 900px)").matches;
    map.addControl(new maplibregl.AttributionControl({ compact: sceneNarrow }), sceneNarrow ? "top-left" : "bottom-right");
    if (sceneNarrow) collapseCredit(el);
    const bounds = data.coords.reduce(
      (b, c) => b.extend(c),
      new maplibregl.LngLatBounds(data.coords[0], data.coords[0])
    );
    const fit = () => {
      // Room for the layers that lie over the map: the route panel left and the phone right
      // on wide screens; the buttons on top and the panel and phone below on narrow ones.
      const box = el.getBoundingClientRect();
      const stacked = getComputedStyle(scene).display === "grid";
      const cover = (sel, side) => {
        const layer = scene.querySelector(sel);
        if (!layer) return 0;
        const r = layer.getBoundingClientRect();
        return Math.max(0, side === "left" ? r.right - box.left : box.right - r.left);
      };
      // The buttons lie inside the map, a clear step under its top edge: the route starts under them.
      const tools = scene.querySelector(".bc-scene__tools");
      const under = tools ? Math.max(0, Math.round(tools.getBoundingClientRect().bottom - box.top)) : 0;
      const padding = stacked
        ? { top: under + 26, bottom: 96, left: 28, right: 28 }
        : { top: under + 36, bottom: 84, left: cover(".bc-scene__panel", "left") + 36, right: cover(".bc-scene__phone", "right") + 36 };
      map.fitBounds(bounds, { padding, duration: 0 });
    };
    map.on("load", () => {
      zyMap.addRoute(map, "route", data.coords, { variant: "hero" });
      fit();
      zyMap.addMarker(maplibregl, map, data.coords[0], zyMap.endpointMarker("start"));
    });
    let lastW = 0;
    let lastH = 0;
    new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      map.resize();
      fit();
    }).observe(el);
  }

  /**
   * The Cafés & shops scene: a planned loop with demo places along it as the planner's pins
   * (one selected), a still picture framed in the part of the map the layers leave free.
   */
  async function initPlacesMap(scene) {
    const el = scene.querySelector("[data-places-map]");
    const routeEl = scene.querySelector("[data-places-route]");
    const pinsEl = scene.querySelector("[data-places-pins]");
    if (!el || !routeEl) return;
    const route = JSON.parse(routeEl.textContent || "null");
    const places = pinsEl ? JSON.parse(pinsEl.textContent || "null") : null;
    if (!route || !Array.isArray(route.coords)) return;
    const { zyMap, maplibregl } = await loadMapKit();
    const map = new maplibregl.Map({
      container: el,
      style: STYLE_URL,
      attributionControl: false,
      interactive: false,
      fadeDuration: 0,
    });
    // Map credit inside the map: bottom right on wide screens (CSS nudges it left of the list that
    // hangs over that corner); when the layers stack it is the small "i" button, top right, the
    // corner the search bar leaves free.
    // Under 1241 px the gap there is too narrow for the line, so it is the "i" button from there down.
    const narrow = window.matchMedia && window.matchMedia("(max-width: 900px)").matches;
    const small = window.matchMedia && window.matchMedia("(max-width: 1240px)").matches;
    map.addControl(new maplibregl.AttributionControl({ compact: small }), narrow ? "top-right" : "bottom-right");
    if (small) collapseCredit(el);
    const bounds = route.coords.reduce(
      (b, c) => b.extend(c),
      new maplibregl.LngLatBounds(route.coords[0], route.coords[0])
    );
    const fit = () => {
      const box = el.getBoundingClientRect();
      const rect = (sel) => {
        const layer = scene.querySelector(sel);
        return layer ? layer.getBoundingClientRect() : null;
      };
      const over = (v) => Math.max(0, Math.round(v));
      const stacked = getComputedStyle(scene).display === "grid";
      const search = rect(".bpl-search");
      const place = rect(".bpl-place");
      const phone = rect(".bpl-phone");
      const filter = rect(".bpl-filter");
      const padding = stacked
        ? // The search bar lies over the top edge, the place panel and the phone over the bottom edge.
          { top: over(search ? search.bottom - box.top : 0) + 28, bottom: over(place ? box.bottom - place.top : 0) + 28, left: 28, right: 28 }
        : // The search bar top left, the place panel right, the phone left, the layers panel below: the loop goes in the middle.
          {
            top: over(search ? search.bottom - box.top : 0) + 30,
            bottom: over(filter ? box.bottom - filter.top : 0) + 30,
            left: over(phone ? phone.right - box.left : 0) + 36,
            right: over(place ? box.right - place.left : 0) + 44,
          };
      // While the layers are still settling they can cover the whole map; MapLibre cannot fit a
      // route into no room at all, so wait for the next resize (refitOnResize) in that case.
      if (box.width - padding.left - padding.right < 40 || box.height - padding.top - padding.bottom < 40) return;
      map.fitBounds(bounds, { padding, duration: 0 });
    };
    map.on("load", () => {
      // The base map's own place labels stay out: only the demo pins name places here.
      for (const layer of map.getStyle().layers) {
        if (/^poi/.test(layer.id)) map.setLayoutProperty(layer.id, "visibility", "none");
      }
      zyMap.addRoute(map, "route", route.coords, { variant: "hero" });
      fit();
      zyMap.addMarker(maplibregl, map, route.coords[0], zyMap.endpointMarker("start"));
      const pins = places && Array.isArray(places.pins) ? places.pins : [];
      // The selected pin last, so it lies on top.
      for (const pin of [...pins].sort((a, b) => Number(!!a.selected) - Number(!!b.selected))) {
        zyMap.addMarker(
          maplibregl,
          map,
          pin.at,
          zyMap.poiMarker(pin.type, { selected: !!pin.selected, animate: false, basePath: MAP_PINS_PATH })
        );
      }
    });
    refitOnResize(el, map, fit);
  }

  /**
   * The Hub scene: a signed loop with demo places along it as the map kit's pins (the search's
   * first hit selected), a still picture framed in the largest part of the map that the layers
   * (planner window, its list of hits, website window, phone) leave free. The phone's screen has
   * the same loop on its own small map, above the app's Filters sheet.
   */
  async function initHubMap(scene) {
    const el = scene.querySelector("[data-hub-map]");
    const jsonEl = scene.querySelector("[data-hub-json]");
    if (!el || !jsonEl) return;
    const data = JSON.parse(jsonEl.textContent || "null");
    if (!data || !Array.isArray(data.coords)) return;
    const { zyMap, maplibregl } = await loadMapKit();
    const bounds = data.coords.reduce(
      (b, c) => b.extend(c),
      new maplibregl.LngLatBounds(data.coords[0], data.coords[0])
    );
    const still = (container) =>
      new maplibregl.Map({ container, style: STYLE_URL, attributionControl: false, interactive: false, fadeDuration: 0 });
    // The base map's own place icons stay out: only the demo pins mark places here.
    const calm = (m) => {
      for (const layer of m.getStyle().layers) {
        if (/^poi/.test(layer.id)) m.setLayoutProperty(layer.id, "visibility", "none");
      }
    };
    const map = still(el);
    // Map credit inside the map, top right: the corner no layer covers. When the layers stack the
    // planner window lies over the top edge, so it is the small "i" button in what is left of it.
    const narrow = window.matchMedia && window.matchMedia("(max-width: 900px)").matches;
    map.addControl(new maplibregl.AttributionControl({ compact: narrow }), "top-right");
    if (narrow) collapseCredit(el);
    const fit = () => {
      const box = el.getBoundingClientRect();
      const gap = 12;
      const blocks = [".bh-planner__win", ".bh-hits", ".bh-site__win", ".bh-phone .phone"]
        .map((sel) => scene.querySelector(sel))
        .filter(Boolean)
        .map((n) => n.getBoundingClientRect())
        .map((r) => ({
          l: Math.max(box.left, r.left - gap),
          r: Math.min(box.right, r.right + gap),
          t: Math.max(box.top, r.top - gap),
          b: Math.min(box.bottom, r.bottom + gap),
        }))
        .filter((o) => o.l < o.r && o.t < o.b);
      // The loop's shape on screen (width / height), to pick the free rectangle it fits largest in.
      const sw = map.project(bounds.getSouthWest());
      const ne = map.project(bounds.getNorthEast());
      const shape = Math.abs(ne.x - sw.x) / Math.max(1, Math.abs(ne.y - sw.y));
      const cuts = (a, b, pick) => [...new Set([a, b, ...blocks.flatMap(pick)])].sort((x, y) => x - y);
      const xs = cuts(box.left, box.right, (o) => [o.l, o.r]);
      const ys = cuts(box.top, box.bottom, (o) => [o.t, o.b]);
      let best = null;
      for (let i = 0; i < xs.length; i++)
        for (let j = i + 1; j < xs.length; j++)
          for (let k = 0; k < ys.length; k++)
            for (let l = k + 1; l < ys.length; l++) {
              const free = blocks.every((o) => o.r <= xs[i] || o.l >= xs[j] || o.b <= ys[k] || o.t >= ys[l]);
              if (!free) continue;
              const size = Math.min((xs[j] - xs[i]) / shape, ys[l] - ys[k]);
              if (!best || size > best.size) best = { size, l: xs[i], r: xs[j], t: ys[k], b: ys[l] };
            }
      if (!best) best = { l: box.left, r: box.right, t: box.top, b: box.bottom };
      const room = 26; // the pins stand a little outside the line
      map.fitBounds(bounds, {
        padding: {
          left: Math.round(best.l - box.left) + room,
          right: Math.round(box.right - best.r) + room,
          top: Math.round(best.t - box.top) + room + 10,
          bottom: Math.round(box.bottom - best.b) + room,
        },
        duration: 0,
      });
    };
    map.on("load", () => {
      calm(map);
      zyMap.addRoute(map, "route", data.coords, { variant: "hero" });
      fit();
      zyMap.addMarker(maplibregl, map, data.coords[0], zyMap.endpointMarker("start"));
      const pins = Array.isArray(data.pins) ? data.pins : [];
      // The selected pin last, so it lies on top.
      for (const pin of [...pins].sort((a, b) => Number(!!a.selected) - Number(!!b.selected))) {
        zyMap.addMarker(
          maplibregl,
          map,
          pin.at,
          zyMap.poiMarker(pin.type, { selected: !!pin.selected, animate: false, basePath: MAP_PINS_PATH })
        );
      }
    });
    refitOnResize(el, map, fit);

    // The phone: the same loop on the app's map, in the strip the Filters sheet leaves open. The map
    // is drawn at the app's own size (440 pt wide) and scaled to the phone's screen by CSS (--k).
    const phoneEl = scene.querySelector("[data-hub-phone-map]");
    if (!phoneEl) return;
    const screen = phoneEl.parentElement;
    const scale = () => phoneEl.style.setProperty("--k", (screen.clientWidth / 440).toFixed(4));
    scale();
    new ResizeObserver(scale).observe(screen);
    const phoneMap = still(phoneEl);
    phoneMap.on("load", () => {
      calm(phoneMap);
      zyMap.addRoute(phoneMap, "route", data.coords, { variant: "hero" });
      // Clear of the search field above, the sheet below and the round buttons on the right.
      phoneMap.fitBounds(bounds, { padding: { top: 132, bottom: 46, left: 32, right: 84 }, duration: 0 });
      zyMap.addMarker(maplibregl, phoneMap, data.coords[0], zyMap.endpointMarker("start"));
    });
  }

  /**
   * The Pricing scene (On every plan): Kriva jelka from a demo stay, framed in the largest part of
   * the map that the four widget layers leave free. Same still map and pins as the Hub scene.
   */

  // Ride thumbnails on the Pricing widgets: a small, still live map of each ride's own GPX (Jakob, 1 Dec: real maps,
  // not drawn outlines). Credit for the base map sits on the scene's big map beside them.
  async function initRideThumbs(scene) {
    const els = [...scene.querySelectorAll("[data-thumb-gpx]")];
    if (!els.length) return;
    const { maplibregl } = await loadMapKit();
    const accent = getComputedStyle(els[0]).getPropertyValue("--w-accent").trim() || "#355f2a";
    for (const el of els) {
      let coords = [];
      try {
        const xml = await (await fetch(el.dataset.thumbGpx)).text();
        coords = [...new DOMParser().parseFromString(xml, "application/xml").querySelectorAll("trkpt, rtept")]
          .map((p) => [parseFloat(p.getAttribute("lon")), parseFloat(p.getAttribute("lat"))])
          .filter((c) => Number.isFinite(c[0]) && Number.isFinite(c[1]));
      } catch (e) { continue; }
      if (coords.length < 2) continue;
      const bounds = coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
      const map = new maplibregl.Map({ container: el, style: STYLE_URL, attributionControl: false, interactive: false, fadeDuration: 0 });
      map.on("load", () => {
        map.addSource("ride", { type: "geojson", data: { type: "Feature", geometry: { type: "LineString", coordinates: coords } } });
        map.addLayer({ id: "ride-casing", type: "line", source: "ride", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 5 } });
        map.addLayer({ id: "ride", type: "line", source: "ride", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": accent, "line-width": 2.5 } });
        map.fitBounds(bounds, { padding: 10, duration: 0 });
      });
    }
  }

  async function initPricingMap(scene) {
    const el = scene.querySelector("[data-pricing-map]");
    const jsonEl = scene.querySelector("[data-pricing-json]");
    if (!el || !jsonEl) return;
    const data = JSON.parse(jsonEl.textContent || "null");
    if (!data || !Array.isArray(data.coords)) return;
    const { zyMap, maplibregl } = await loadMapKit();
    const bounds = data.coords.reduce(
      (b, c) => b.extend(c),
      new maplibregl.LngLatBounds(data.coords[0], data.coords[0])
    );
    const map = new maplibregl.Map({ container: el, style: STYLE_URL, attributionControl: false, interactive: false, fadeDuration: 0 });
    // Map credit: bottom left on wide screens (no layer lies there), the small "i" once the layers stack.
    const narrow = window.matchMedia && window.matchMedia("(max-width: 1100px)").matches;
    map.addControl(new maplibregl.AttributionControl({ compact: narrow }), narrow ? "top-right" : "bottom-left");
    if (narrow) collapseCredit(el);
    const fit = () => {
      const box = el.getBoundingClientRect();
      const gap = 12;
      const blocks = [".bpw-list__card", ".bpw-route__card", ".bpw-tiles", ".bpw-page .phone"]
        .map((sel) => scene.querySelector(sel))
        .filter(Boolean)
        .map((n) => n.getBoundingClientRect())
        .map((r) => ({
          l: Math.max(box.left, r.left - gap),
          r: Math.min(box.right, r.right + gap),
          t: Math.max(box.top, r.top - gap),
          b: Math.min(box.bottom, r.bottom + gap),
        }))
        .filter((o) => o.l < o.r && o.t < o.b);
      // The loop's shape (width / height) from its Mercator box, the same at every zoom.
      const sw = maplibregl.MercatorCoordinate.fromLngLat(bounds.getSouthWest());
      const ne = maplibregl.MercatorCoordinate.fromLngLat(bounds.getNorthEast());
      const shape = Math.abs(ne.x - sw.x) / Math.max(1e-9, Math.abs(ne.y - sw.y));
      const cuts = (a, b, pick) => [...new Set([a, b, ...blocks.flatMap(pick)])].sort((x, y) => x - y);
      const xs = cuts(box.left, box.right, (o) => [o.l, o.r]);
      const ys = cuts(box.top, box.bottom, (o) => [o.t, o.b]);
      let best = null;
      for (let i = 0; i < xs.length; i++)
        for (let j = i + 1; j < xs.length; j++)
          for (let k = 0; k < ys.length; k++)
            for (let l = k + 1; l < ys.length; l++) {
              const free = blocks.every((o) => o.r <= xs[i] || o.l >= xs[j] || o.b <= ys[k] || o.t >= ys[l]);
              if (!free) continue;
              const size = Math.min((xs[j] - xs[i]) / shape, ys[l] - ys[k]);
              if (!best || size > best.size) best = { size, l: xs[i], r: xs[j], t: ys[k], b: ys[l] };
            }
      if (!best) best = { l: box.left, r: box.right, t: box.top, b: box.bottom };
      const room = 28; // the pins stand a little outside the line
      map.fitBounds(bounds, {
        padding: {
          left: Math.round(best.l - box.left) + room,
          right: Math.round(box.right - best.r) + room,
          top: Math.round(best.t - box.top) + room + 10,
          bottom: Math.round(box.bottom - best.b) + room,
        },
        duration: 0,
      });
    };
    map.on("load", () => {
      // The base map's own place icons stay out: only the demo pins mark places here.
      for (const layer of map.getStyle().layers) {
        if (/^poi/.test(layer.id)) map.setLayoutProperty(layer.id, "visibility", "none");
      }
      zyMap.addRoute(map, "route", data.coords, { variant: "hero" });
      fit();
      for (const pin of Array.isArray(data.pins) ? data.pins : []) {
        zyMap.addMarker(maplibregl, map, pin.at, zyMap.poiMarker(pin.type, { animate: false, basePath: MAP_PINS_PATH }));
      }
      if (data.home) {
        zyMap.addMarker(maplibregl, map, data.home, zyMap.poiMarker("accommodation", { selected: true, animate: false, basePath: MAP_PINS_PATH }));
      }
    });
    refitOnResize(el, map, fit);
  }

  /** The layers drift a few pixels against each other as the scene crosses the screen. */
  function initSceneDrift(scene) {
    const layers = Array.from(scene.querySelectorAll("[data-depth]"));
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const wide = window.matchMedia("(min-width: 901px)");
    let queued = false;
    const draw = () => {
      queued = false;
      const on = wide.matches && !still.matches;
      const r = scene.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      // -1 when the scene is a screen below the middle, 0 when centred, 1 when a screen above.
      const t = Math.max(-1, Math.min(1, (vh / 2 - (r.top + r.height / 2)) / vh));
      for (const layer of layers) {
        const depth = Number(layer.dataset.depth) || 0;
        layer.style.transform = on ? `translate3d(0, ${(t * depth * 18).toFixed(1)}px, 0)` : "";
      }
    };
    const ask = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(draw);
    };
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    draw();
  }

  function initScene(scene) {
    initSceneDrift(scene);
    const kind = scene.dataset.scene;
    if (kind === "pricing") initRideThumbs(scene);
    const draw = kind === "places" ? initPlacesMap : kind === "hub" ? initHubMap : kind === "pricing" ? initPricingMap : initSceneMap;
    const start = () => draw(scene).catch((err) => console.warn("[business-scenes]", err));
    if (!("IntersectionObserver" in window)) return start();
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        start();
      },
      { rootMargin: "400px 0px" }
    );
    io.observe(scene);
  }

  /**
   * The partner portal scene (What you get): the example network's routes (the JSON already on
   * the page for the network map) as a still picture, framed in the part of the map that the
   * portal's layers leave free.
   */
  async function initPortalMap(scene) {
    const el = scene.querySelector("[data-portal-map]");
    const jsonEl = document.querySelector("[data-business-network-json]");
    if (!el || !jsonEl) return;
    const data = JSON.parse(jsonEl.textContent || "null");
    if (!data || !Array.isArray(data.routes) || !data.routes.length) return;
    loadCss(MAPLIBRE_CSS);
    loadCss(MAP_KIT_CSS);
    const [zyMap] = await Promise.all([
      import(MAP_KIT_JS),
      window.maplibregl
        ? Promise.resolve()
        : new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src = MAPLIBRE_JS;
            s.onload = resolve;
            s.onerror = reject;
            document.head.appendChild(s);
          }),
    ]);
    const maplibregl = window.maplibregl;
    const map = new maplibregl.Map({
      container: el,
      style: STYLE_URL,
      attributionControl: false,
      interactive: false,
      fadeDuration: 0,
    });
    // Map credit inside the map, top right: the only corner no layer covers; on phones
    // (layers stacked) the small "i" button, bottom right.
    const portalNarrow = window.matchMedia && window.matchMedia("(max-width: 700px)").matches;
    map.addControl(new maplibregl.AttributionControl({ compact: portalNarrow }), portalNarrow ? "bottom-right" : "top-right");
    if (portalNarrow) collapseCredit(el);
    const all = data.routes.flatMap((r) => r.coords);
    const bounds = all.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(all[0], all[0]));
    const fit = () => {
      const box = el.getBoundingClientRect();
      const rect = (sel) => {
        const layer = scene.querySelector(sel);
        return layer ? layer.getBoundingClientRect() : null;
      };
      const bar = rect(".bc-portal__bar");
      const net = rect(".bc-portal__net");
      const list = rect(".bc-portal__routes");
      const over = (v) => Math.max(0, Math.round(v));
      const stacked = getComputedStyle(scene).display === "flex";
      const padding = stacked
        ? // The bar lies over the top edge, the network card over the bottom edge.
          { top: over(bar ? bar.bottom - box.top : 0) + 20, bottom: over(net ? box.bottom - net.top : 0) + 20, left: 24, right: 24 }
        : // The bar top left, the card left, the list across the bottom: the routes go top right.
          {
            top: over(bar ? bar.bottom - box.top : 0) + 20,
            bottom: over(list ? box.bottom - list.top : 0) + 24,
            left: over(net ? net.right - box.left : 0) + 28,
            right: 32,
          };
      map.fitBounds(bounds, { padding, duration: 0 });
    };
    map.on("load", () => {
      // Every route keeps its own palette colour, as on the portal's map.
      data.routes.forEach((r, i) => {
        const id = `portal-route-${i}`;
        zyMap.addRoute(map, id, r.coords, { variant: "card" });
        if (r.color && map.getLayer(id)) map.setPaintProperty(id, "line-color", r.color);
      });
      fit();
    });
    let lastW = 0;
    let lastH = 0;
    new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      map.resize();
      fit();
    }).observe(el);
  }

  function initPortal(scene) {
    initSceneDrift(scene);
    const start = () => initPortalMap(scene).catch((err) => console.warn("[business-scenes]", err));
    if (!("IntersectionObserver" in window)) return start();
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        start();
      },
      { rootMargin: "400px 0px" }
    );
    io.observe(scene);
  }

  /**
   * The two website windows on the Destinations page (On your site and your partners'): the
   * whole-network widget's map (every route in its own colour) and the one-route widget's map
   * (one route, its start), both still pictures from the network JSON already on the page.
   */
  async function initSitesMaps(root) {
    const jsonEl = document.querySelector("[data-business-network-json]");
    const els = Array.from(root.querySelectorAll("[data-sites-map]"));
    if (!jsonEl || !els.length) return;
    const data = JSON.parse(jsonEl.textContent || "null");
    if (!data || !Array.isArray(data.routes) || !data.routes.length) return;
    loadCss(MAPLIBRE_CSS);
    loadCss(MAP_KIT_CSS);
    const [zyMap] = await Promise.all([
      import(MAP_KIT_JS),
      window.maplibregl
        ? Promise.resolve()
        : new Promise((resolve, reject) => {
            const s = document.createElement("script");
            s.src = MAPLIBRE_JS;
            s.onload = resolve;
            s.onerror = reject;
            document.head.appendChild(s);
          }),
    ]);
    const maplibregl = window.maplibregl;
    for (const el of els) {
      const one = el.dataset.sitesMap === "route";
      const routes = one ? data.routes.filter((r) => r.slug === el.dataset.sitesRoute) : data.routes;
      if (!routes.length) continue;
      const map = new maplibregl.Map({
        container: el,
        style: STYLE_URL,
        attributionControl: false,
        interactive: false,
        fadeDuration: 0,
      });
      // Map credit inside each widget map, bottom right, as the real widget does.
      map.addControl(new maplibregl.AttributionControl({ compact: false }), "bottom-right");
      const all = routes.flatMap((r) => r.coords);
      const bounds = all.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(all[0], all[0]));
      const fit = () => {
        const box = el.getBoundingClientRect();
        const pad = Math.round(Math.min(box.width, box.height) * 0.08);
        const ctl = el.parentElement.querySelector(".zn-ctl");
        const c = ctl ? ctl.getBoundingClientRect() : null;
        // Keep the lines clear of the zoom buttons in the top right corner: pull the right edge in until they are.
        const under = () =>
          c &&
          all.some((p) => {
            const at = map.project(p);
            return box.left + at.x > c.left - 12 && box.top + at.y < c.bottom + 12;
          });
        for (let right = pad; right < box.width / 2; right += 12) {
          map.fitBounds(bounds, { padding: { top: pad, bottom: pad, left: pad, right }, duration: 0 });
          if (!under()) break;
        }
      };
      map.on("load", () => {
        routes.forEach((r, i) => {
          const id = `sites-route-${i}`;
          zyMap.addRoute(map, id, r.coords, { variant: one ? "hero" : "card" });
          if (r.color && map.getLayer(id)) map.setPaintProperty(id, "line-color", r.color);
        });
        fit();
        if (one) zyMap.addMarker(maplibregl, map, routes[0].coords[0], zyMap.endpointMarker("start"));
      });
      let lastW = 0;
      let lastH = 0;
      new ResizeObserver(() => {
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (w === lastW && h === lastH) return;
        lastW = w;
        lastH = h;
        map.resize();
        fit();
      }).observe(el);
    }
  }

  function initSites(root) {
    const start = () => initSitesMaps(root).catch((err) => console.warn("[business-scenes]", err));
    if (!("IntersectionObserver" in window)) return start();
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        start();
      },
      { rootMargin: "400px 0px" }
    );
    io.observe(root);
  }

  function initSearch(input) {
    const groups = Array.from(document.querySelectorAll("[data-faq-group]"));
    const none = document.querySelector("[data-faq-none]");
    input.addEventListener("input", () => {
      const q = input.value.trim().toLowerCase();
      let shown = 0;
      for (const group of groups) {
        let inGroup = 0;
        for (const item of group.querySelectorAll(".faq__item")) {
          const hit = !q || item.textContent.toLowerCase().includes(q);
          item.hidden = !hit;
          if (hit) inGroup += 1;
        }
        group.hidden = inGroup === 0;
        shown += inGroup;
      }
      if (none) none.hidden = shown > 0;
    });
  }

  function initBilling(group) {
    const buttons = Array.from(group.querySelectorAll("[data-bill]"));
    const set = (period) => {
      for (const b of buttons) {
        const on = b.dataset.bill === period;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-pressed", String(on));
      }
      document.querySelectorAll("[data-price], [data-unit]").forEach((el) => {
        const value = el.dataset[period];
        if (value) el.textContent = value;
      });
      document.documentElement.dataset.billing = period;
    };
    buttons.forEach((b) => b.addEventListener("click", () => set(b.dataset.bill)));
    // The page can be opened on the monthly view: /business/pricing?billing=monthly
    if (new URLSearchParams(location.search).get("billing") === "monthly") set("monthly");
  }

  function boot() {
    const billing = document.querySelector("[data-bill-switch]");
    if (billing) initBilling(billing);
    document.querySelectorAll("[data-business-network-map]").forEach((el) => {
      initNetwork(el).catch((err) => console.warn("[business-scenes]", err));
    });
    document.querySelectorAll("[data-scene]").forEach(initScene);
    document.querySelectorAll("[data-drift]").forEach(initSceneDrift);
    document.querySelectorAll("[data-sites]").forEach(initSites);
    document.querySelectorAll("[data-portal]").forEach(initPortal);
    const search = document.querySelector("[data-faq-search]");
    if (search) initSearch(search);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
