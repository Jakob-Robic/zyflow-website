"""Heights from the public terrain tiles on AWS (Terrarium format, no key, no request limit).

https://registry.opendata.aws/terrain-tiles/ : 256 px PNG tiles where a pixel's height in
metres is R * 256 + G + B / 256 - 32768. Zoom 13 is about 13 m per pixel at Slovenia's
latitude, enough for a route's climb. Tiles are kept in a local folder, so a re-run
downloads nothing. Only the Python standard library is used (PNG decoded here).
"""
import math
import os
import struct
import urllib.request
import zlib

ZOOM = 13
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".terrain-tiles")
UA = {"User-Agent": "zyflow-content-engine/0.1 (route heights)"}
_tiles = {}


def _decode_png(data):
    """8-bit RGB or RGBA, non-interlaced PNG to rows of (r, g, b) tuples."""
    assert data[:8] == b"\x89PNG\r\n\x1a\n", "not a PNG"
    pos, idat, width, height, channels = 8, b"", 0, 0, 3
    while pos < len(data):
        length, kind = struct.unpack(">I4s", data[pos : pos + 8])
        body = data[pos + 8 : pos + 8 + length]
        if kind == b"IHDR":
            width, height, depth, colour = struct.unpack(">IIBB", body[:10])
            assert depth == 8 and colour in (2, 6), "unsupported PNG"
            channels = 3 if colour == 2 else 4
        elif kind == b"IDAT":
            idat += body
        pos += 12 + length
    raw = zlib.decompress(idat)
    stride = width * channels
    rows, prev = [], bytearray(stride)
    for y in range(height):
        f = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1 : (y + 1) * (stride + 1)])
        for i in range(stride):
            a = line[i - channels] if i >= channels else 0
            b = prev[i]
            c = prev[i - channels] if i >= channels else 0
            if f == 1:
                line[i] = (line[i] + a) & 255
            elif f == 2:
                line[i] = (line[i] + b) & 255
            elif f == 3:
                line[i] = (line[i] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append([line[x * channels] * 256 + line[x * channels + 1] + line[x * channels + 2] / 256 - 32768 for x in range(width)])
        prev = line
    return rows


def _tile(x, y):
    key = (x, y)
    if key not in _tiles:
        path = os.path.join(CACHE, str(ZOOM), str(x), f"{y}.png")
        if not os.path.exists(path):
            os.makedirs(os.path.dirname(path), exist_ok=True)
            data = urllib.request.urlopen(urllib.request.Request(URL.format(z=ZOOM, x=x, y=y), headers=UA), timeout=45).read()
            with open(path, "wb") as fh:
                fh.write(data)
        with open(path, "rb") as fh:
            _tiles[key] = _decode_png(fh.read())
    return _tiles[key]


def height(lon, lat):
    """Height in metres at a point, bilinear between the four nearest pixels."""
    n = 2**ZOOM * 256
    px = (lon + 180) / 360 * n
    py = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    x0, y0 = int(px - 0.5), int(py - 0.5)
    fx, fy = px - 0.5 - x0, py - 0.5 - y0

    def at(x, y):
        return _tile(x // 256, y // 256)[y % 256][x % 256]

    top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx
    bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx
    return top * (1 - fy) + bottom * fy


def heights(points):
    return [height(c[0], c[1]) for c in points]
