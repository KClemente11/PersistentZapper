"""Generate the extension's original icon with only the Python standard library."""
from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parents[1]
BOLT = [(0.55, 0.14), (0.27, 0.54), (0.47, 0.54), (0.40, 0.87), (0.75, 0.43), (0.55, 0.43)]


def inside(x, y):
    result = False
    j = len(BOLT) - 1
    for i, (ax, ay) in enumerate(BOLT):
        bx, by = BOLT[j]
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            result = not result
        j = i
    return result


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def generate(size):
    pixels = bytearray()
    for row in range(size):
        pixels.append(0)
        for col in range(size):
            channels = [0, 0, 0, 0]
            for sy in range(4):
                for sx in range(4):
                    x, y = (col + (sx + 0.5) / 4) / size, (row + (sy + 0.5) / 4) / size
                    dx, dy = max(0.19 - x, 0, x - 0.81), max(0.19 - y, 0, y - 0.81)
                    color = (131, 239, 188, 255) if inside(x, y) else (23, 46, 34, 255)
                    if dx * dx + dy * dy > 0.17 ** 2:
                        color = (0, 0, 0, 0)
                    for i, value in enumerate(color):
                        channels[i] += value
            pixels.extend(round(value / 16) for value in channels)
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(pixels)))
    png += chunk(b"IEND", b"")
    folder = ROOT / "icons"
    folder.mkdir(exist_ok=True)
    (folder / f"icon{size}.png").write_bytes(png)


for dimension in (16, 32, 48, 128):
    generate(dimension)
