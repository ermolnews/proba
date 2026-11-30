import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def chunk(tag, data):
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def pixel(x, y, size):
    nx = x / (size - 1)
    ny = y / (size - 1)
    cover = (31, 63, 102, 255)
    page = (244, 239, 223, 255)
    red = (156, 48, 48, 255)
    ink = (90, 74, 58, 255)
    ribbon = (36, 85, 143, 255)
    color = cover
    if nx < 0.07:
        color = (20, 44, 74, 255)
    if 0.2 <= nx <= 0.8 and 0.16 <= ny <= 0.84:
        color = page
        if 0.3 <= nx <= 0.7 and 0.26 <= ny <= 0.3:
            color = red
        elif 0.36 <= nx <= 0.64 and 0.33 <= ny <= 0.355:
            color = red
        elif 0.28 <= nx <= 0.72 and any(abs(ny - row) < 0.012 for row in (0.46, 0.53, 0.6, 0.67)):
            color = ink
    if 0.68 <= nx <= 0.77 and ny <= 0.5:
        local_x = abs(nx - 0.725) / 0.045
        if ny <= 0.4 or local_x >= (ny - 0.4) / 0.1:
            color = ribbon
    return color


def write_png(path, size):
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            raw.extend(pixel(x, y, size))
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    path.write_bytes(png)


if __name__ == "__main__":
    for size, name in ((180, "icon-180.png"), (192, "icon-192.png"), (512, "icon-512.png")):
        write_png(ROOT / name, size)
