/**
 * The example map on /business/stays ("Rides from your door"): the Map + list
 * widget's map, drawn with the design-system map kit like the tour maps
 * (js/tour-map.js), so the base map, route line and place pins match the app.
 *
 * It differs from a tour map in two ways: it frames the hotel's surroundings
 * (the hotel and the places around it) rather than the whole route, with room
 * around the pins, and its pins are the listed places, not stops along a route.
 *
 * Data: the JSON embedded beside the map (sections/business-stays/map-data.json:
 * a real featured route and real places from content/towns; the hotel point is
 * an example, not a real hotel).
 *
 * data-business-map="backdrop" ("Set up in an afternoon", lower on the page) is
 * the same kit used as a still picture: no zoom, drag or controls, so the page
 * scrolls over it; the whole ride is framed above the steps band (measured when
 * the band lies over the map, as it does on wide screens), with the stay pin at
 * the ride's start. Data: sections/business-stays/setup-map-data.json.
 * If it cannot start, its panel gets .is-map-off and folds the map area away.
 *
 * The map starts when it nears the viewport. Without WebGL, or if anything
 * fails to load, the panel keeps its sand background and the list beside it
 * still tells the story.
 */
(function () {
  const MAPLIBRE_CSS = "/assets/vendor/maplibre-gl/maplibre-gl.css";
  const MAPLIBRE_JS = "/assets/vendor/maplibre-gl/maplibre-gl.js";
  const MAP_KIT_CSS = "/assets/design-system/map/map-kit.css";
  const MAP_KIT_JS = "/assets/design-system/map/map-kit.js";
  const MAP_PINS_PATH = "/assets/design-system/map-pins/";
  /** Base map when no MapTiler key is configured or MapTiler is unreachable. */
  const OPENFREEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
  /**
   * Client-side MapTiler key (restricted to Zyflow domains in MapTiler).
   * rebuild/scripts/build.js fills this from the MAPTILER_KEY env var at build
   * time, as it does for js/tour-map.js. Never commit a real key here.
   */
  const MAPTILER_KEY = "";
  /** Start loading the map this far before it scrolls into view. */
  const LAZY_MARGIN = "400px 0px";

  function loadCss(href) {
    if (document.querySelector(`link[rel="stylesheet"][href="${href}"]`)) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
  }

  function loadScript(src, isLoaded) {
    return new Promise((resolve, reject) => {
      if (isLoaded()) {
        resolve();
        return;
      }
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  /** The app's base map (MapTiler, calm), or OpenFreeMap without a key. */
  async function resolveBaseStyle(zyMap) {
    const key = (MAPTILER_KEY || "").trim();
    if (!key) return OPENFREEMAP_STYLE_URL;
    const style = await zyMap.loadStyle(zyMap.styleUrl({ key }), { calm: true });
    return typeof style === "string" ? OPENFREEMAP_STYLE_URL : style;
  }

  async function init(el) {
    const jsonEl = (el.parentElement || document).querySelector("[data-business-map-json]");
    if (!jsonEl) return;
    const data = JSON.parse(jsonEl.textContent || "null");
    if (!data || !Array.isArray(data.coords) || !Array.isArray(data.places)) return;
    if (el.getAttribute("data-business-map") === "backdrop") {
      await initBackdrop(el, data);
      return;
    }
    loadCss(MAPLIBRE_CSS);
    loadCss(MAP_KIT_CSS);
    const [zyMap] = await Promise.all([
      import(MAP_KIT_JS),
      loadScript(MAPLIBRE_JS, () => !!window.maplibregl),
    ]);
    const maplibregl = window.maplibregl;
    const style = await resolveBaseStyle(zyMap);

    const map = new maplibregl.Map({
      container: el,
      style,
      attributionControl: { compact: true },
      interactive: true,
      cooperativeGestures: true,
      fadeDuration: 0,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    // Frame the hotel and the places around it, with room around the pins.
    const points = [data.hotel, ...data.places.map((p) => [p.lon, p.lat])];
    const bounds = points.reduce(
      (b, c) => b.extend(c),
      new maplibregl.LngLatBounds(points[0], points[0])
    );
    function fit() {
      const pad = el.clientWidth < 500 ? 44 : 88;
      map.fitBounds(bounds, {
        padding: { top: pad, bottom: pad + 16, left: pad, right: pad },
        maxZoom: 14,
        duration: 0,
      });
    }

    let painted = false;
    function paint() {
      if (painted || !map.isStyleLoaded()) return;
      painted = true;
      zyMap.addRoute(map, "route", data.coords, { variant: "hero" });
      fit();
      for (const place of data.places) {
        zyMap.addMarker(
          maplibregl,
          map,
          [place.lon, place.lat],
          zyMap.poiMarker(place.pin, { basePath: MAP_PINS_PATH })
        );
      }
      const hotel = zyMap.endpointMarker("start");
      const label = el.getAttribute("data-hotel-label");
      if (label) {
        const tag = document.createElement("span");
        tag.className = "biz-ridemap__hotel";
        tag.textContent = label;
        hotel.appendChild(tag);
      }
      zyMap.addMarker(maplibregl, map, data.hotel, hotel);
      el.classList.add("is-ready");
    }
    map.on("load", paint);
    map.on("style.load", paint);

    let lastW = 0;
    let lastH = 0;
    new ResizeObserver((entries) => {
      const cr = entries[0] && entries[0].contentRect;
      if (!cr) return;
      const w = Math.round(cr.width);
      const h = Math.round(cr.height);
      if ((w === lastW && h === lastH) || w < 2 || h < 2) return;
      lastW = w;
      lastH = h;
      map.resize();
      fit();
    }).observe(el);
  }

  /** WebGL check up front, so a backdrop without it never shows an empty box. */
  function hasWebGL() {
    try {
      const c = document.createElement("canvas");
      return !!(c.getContext("webgl2") || c.getContext("webgl"));
    } catch (err) {
      return false;
    }
  }

  /** The still backdrop map: the whole ride, the stay at its start, a place or two on the way. */
  async function initBackdrop(el, data) {
    if (!hasWebGL()) throw new Error("no WebGL");
    loadCss(MAPLIBRE_CSS);
    loadCss(MAP_KIT_CSS);
    const [zyMap] = await Promise.all([
      import(MAP_KIT_JS),
      loadScript(MAPLIBRE_JS, () => !!window.maplibregl),
    ]);
    const maplibregl = window.maplibregl;
    const style = await resolveBaseStyle(zyMap);

    const map = new maplibregl.Map({
      container: el,
      style,
      attributionControl: false,
      interactive: false,
      fadeDuration: 0,
    });
    // The steps band covers the bottom edge, so the credits sit at the top.
    map.addControl(new maplibregl.AttributionControl({ compact: false }), "top-right");
    map.on("error", (e) => {
      if (!el.classList.contains("is-ready")) console.warn("[business-map]", e && e.error);
    });

    const bounds = data.coords.reduce(
      (b, c) => b.extend(c),
      new maplibregl.LngLatBounds(data.coords[0], data.coords[0])
    );
    function fit() {
      const steps = el.parentElement && el.parentElement.querySelector(".bc-setup__steps");
      const band = steps && getComputedStyle(steps).position === "absolute" ? steps.offsetHeight : 0;
      const pad = el.clientWidth < 500 ? 28 : 48;
      map.fitBounds(bounds, {
        padding: { top: pad + 12, bottom: pad + band, left: pad, right: pad },
        duration: 0,
      });
    }

    let painted = false;
    function paint() {
      if (painted || !map.isStyleLoaded()) return;
      painted = true;
      zyMap.addRoute(map, "route", data.coords, { variant: "hero" });
      fit();
      for (const place of data.places) {
        zyMap.addMarker(
          maplibregl,
          map,
          [place.lon, place.lat],
          zyMap.poiMarker(place.pin, { basePath: MAP_PINS_PATH, animate: false })
        );
      }
      zyMap.addMarker(
        maplibregl,
        map,
        data.stay,
        zyMap.poiMarker("accommodation", { selected: true, basePath: MAP_PINS_PATH, animate: false })
      );
      el.classList.add("is-ready");
    }
    map.on("load", paint);
    map.on("style.load", paint);

    let lastW = 0;
    let lastH = 0;
    new ResizeObserver((entries) => {
      const cr = entries[0] && entries[0].contentRect;
      if (!cr) return;
      const w = Math.round(cr.width);
      const h = Math.round(cr.height);
      if ((w === lastW && h === lastH) || w < 2 || h < 2) return;
      lastW = w;
      lastH = h;
      map.resize();
      fit();
    }).observe(el);
  }

  function start(el) {
    init(el).catch((err) => {
      console.warn("[business-map]", err);
      el.classList.add("is-error");
      const panel = el.closest(".bc-setup__panel");
      if (panel) panel.classList.add("is-map-off");
    });
  }

  function boot() {
    const maps = document.querySelectorAll("[data-business-map]");
    if (!maps.length) return;
    if (!("IntersectionObserver" in window)) {
      maps.forEach(start);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          io.unobserve(entry.target);
          start(entry.target);
        }
      },
      { rootMargin: LAZY_MARGIN }
    );
    maps.forEach((el) => io.observe(el));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
