#!/usr/bin/env python3
"""Which municipality is this point in, and how many km of this line lie in each one.

Pure Python (standard library only). Loads the lookup files build.py writes:

    /Users/jakobrobic/Zyflow/_data/eu/borders/out/lookup_{at,it,hr}.json

Geometry there is simplified to ~4 m (coverage-preserving, so neighbours still share
edges); answers within a few metres of a border can go either way.

    from lookup import Borders
    b = Borders()                          # all three countries; Borders(["AT"]) loads one
    b.municipality_at(14.3055, 46.6247)    # -> {"id": "AT-20101", "name": "Klagenfurt am Wörthersee", ...}
    b.km_by_municipality([[13.58, 46.50], [13.85, 46.61]])
    # -> [{"id": ..., "name": ..., "slug": ..., "km": 12.3}, ..., {"id": None, "km": 0.4}]  (None = outside all)

Coordinates are [lon, lat] (WGS84), like GeoJSON. Self-test: python3 lookup.py
"""
import json
import math
import os

DATA_DIR = os.environ.get("BORDERS_OUT", "/Users/jakobrobic/Zyflow/_data/eu/borders/out")
CELL = 0.1  # degrees, bbox grid for the prefilter
RADIUS_KM = 6371.0088


def hav_km(a, b):
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    dp, dl = p2 - p1, math.radians(b[0] - a[0])
    return 2 * RADIUS_KM * math.asin(math.sqrt(math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2))


class _Shape:
    """One municipality: its ring edges bucketed into horizontal bands for fast ray casting."""

    __slots__ = ("info", "bbox", "polygons", "_bands", "_y0", "_bh")

    def __init__(self, entry):
        self.info = {k: entry[k] for k in ("id", "country", "code", "name", "slug")}
        self.bbox = entry["bbox"]
        self.polygons = entry["polygons"]
        self._bands = None

    def _build(self):
        edges = []
        for poly in self.polygons:
            for ring in poly:
                for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
                    if y1 != y2:
                        edges.append((x1, y1, x2, y2))
        y0, y1 = self.bbox[1], self.bbox[3]
        n = max(1, min(512, len(edges) // 6))
        bh = (y1 - y0) / n or 1e-9
        bands = [[] for _ in range(n)]
        for e in edges:
            lo, hi = (e[1], e[3]) if e[1] < e[3] else (e[3], e[1])
            for i in range(max(0, int((lo - y0) / bh)), min(n - 1, int((hi - y0) / bh)) + 1):
                bands[i].append(e)
        self._bands, self._y0, self._bh = bands, y0, bh

    def contains(self, x, y):
        b = self.bbox
        if not (b[0] <= x <= b[2] and b[1] <= y <= b[3]):
            return False
        if self._bands is None:
            self._build()
        i = min(len(self._bands) - 1, max(0, int((y - self._y0) / self._bh)))
        inside = False
        for x1, y1, x2, y2 in self._bands[i]:  # even-odd over all rings: holes and islands work
            if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                inside = not inside
        return inside


class Borders:
    def __init__(self, countries=("AT", "IT", "HR"), data_dir=DATA_DIR):
        self.shapes = []
        for cc in countries:
            with open(os.path.join(data_dir, f"lookup_{cc.lower()}.json"), encoding="utf-8") as fh:
                self.shapes.extend(_Shape(e) for e in json.load(fh)["municipalities"])
        self.grid = {}
        for idx, s in enumerate(self.shapes):
            b = s.bbox
            for gx in range(math.floor(b[0] / CELL), math.floor(b[2] / CELL) + 1):
                for gy in range(math.floor(b[1] / CELL), math.floor(b[3] / CELL) + 1):
                    self.grid.setdefault((gx, gy), []).append(idx)
        self._last = None

    def _find(self, x, y):
        if self._last is not None and self.shapes[self._last].contains(x, y):
            return self._last
        for idx in self.grid.get((math.floor(x / CELL), math.floor(y / CELL)), ()):
            if idx != self._last and self.shapes[idx].contains(x, y):
                self._last = idx
                return idx
        return None

    def municipality_at(self, lon, lat):
        """The municipality containing the point, or None (sea, another country)."""
        idx = self._find(lon, lat)
        return dict(self.shapes[idx].info) if idx is not None else None

    def km_by_municipality(self, coords, step_m=50, precision_m=1):
        """Kilometres of a line ([[lon, lat], ...]) inside each municipality, longest first.

        The line is walked in steps of at most step_m; where the municipality changes
        between two step ends, the crossing is found by bisection to precision_m. An
        excursion into a neighbour shorter than step_m can be missed.
        Entry with id None = length outside every loaded municipality.
        """
        totals = {}

        def add(idx, km):
            totals[idx] = totals.get(idx, 0.0) + km

        for a, b in zip(coords, coords[1:]):
            seg_km = hav_km(a, b)
            if seg_km == 0:
                continue
            n = max(1, math.ceil(seg_km * 1000 / step_m))
            pts = [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]
            piece = seg_km / n
            here = self._find(*pts[0])
            for i in range(1, n + 1):
                there = self._find(*pts[i])
                if there == here:
                    add(here, piece)
                    continue
                lo, hi = 0.0, 1.0  # bisection between pts[i-1] (in `here`) and pts[i]
                (x0, y0), (x1, y1) = pts[i - 1], pts[i]
                while (hi - lo) * piece * 1000 > precision_m:
                    mid = (lo + hi) / 2
                    if self._find(x0 + (x1 - x0) * mid, y0 + (y1 - y0) * mid) == here:
                        lo = mid
                    else:
                        hi = mid
                add(here, piece * lo)
                add(there, piece * (1 - lo))
                here = there
        out = []
        for idx, km in sorted(totals.items(), key=lambda kv: -kv[1]):
            row = dict(self.shapes[idx].info) if idx is not None else {"id": None, "country": None, "code": None, "name": None, "slug": None}
            row["km"] = round(km, 3)
            out.append(row)
        return out


def _self_test():
    import time

    t = time.time()
    b = Borders()
    print(f"loaded {len(b.shapes)} municipalities in {time.time() - t:.1f} s")
    points = [
        ((14.3055, 46.6247), "AT-20101"),  # Klagenfurt
        ((16.3725, 48.2083), "AT-90001"),  # Wien, Stephansplatz
        ((13.0447, 47.7994), "AT-50101"),  # Salzburg
        ((11.3548, 46.4983), "IT-021008"),  # Bolzano - Bozen
        ((12.4964, 41.9028), "IT-058091"),  # Roma
        ((13.7768, 45.6495), "IT-032006"),  # Trieste
        ((13.8496, 44.8666), "HR-Pula"),  # Pula (HR ids are OSM based, check by name)
        ((15.9819, 45.8150), "HR-Zagreb"),
        ((13.0, 44.5), None),  # Adriatic
        ((14.5058, 46.0569), None),  # Ljubljana: Slovenia is not in these files
    ]
    t = time.time()
    bad = 0
    for (lon, lat), want in points:
        got = b.municipality_at(lon, lat)
        ok = (got is None) if want is None else (got and (got["id"] == want or (want.startswith("HR-") and got["name"] == want[3:])))
        bad += not ok
        print(f"  {'ok ' if ok else 'BAD'} {lon:.4f},{lat:.4f} -> {got and (got['id'], got['name'])} (want {want})")
    n = 20000
    for i in range(n):
        b.municipality_at(10 + 6 * (i % 200) / 200, 41 + 6 * (i // 200) / 100)
    print(f"  {n} random lookups in {time.time() - t:.2f} s")

    # Tarvisio (IT) -> Arnoldstein -> Villach (AT): km inside each must add up to the line length
    line = [[13.5786, 46.5049], [13.6500, 46.5480], [13.7100, 46.5600], [13.8500, 46.6130]]
    t = time.time()
    rows = b.km_by_municipality(line)
    total = sum(hav_km(p, q) for p, q in zip(line, line[1:]))
    got = sum(r["km"] for r in rows)
    print(f"  line {total:.3f} km, split {got:.3f} km in {time.time() - t:.2f} s:")
    for r in rows:
        print(f"     {r['km']:8.3f}  {r['id']}  {r['name']}")
    if abs(total - got) > 0.01 or {r["country"] for r in rows} != {"IT", "AT"}:
        bad += 1
        print("  BAD line split")
    print("self-test", "FAILED" if bad else "passed")
    return bad


if __name__ == "__main__":
    raise SystemExit(1 if _self_test() else 0)
