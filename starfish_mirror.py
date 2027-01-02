#!/usr/bin/env python3
"""
starfish_mirror.py — Zero-dependency PC live Maschine+ deck viewer & demo recorder for Starfish

Connects directly to Starfish's built-in TCP stream server (default port 47100) and receives:
  - Screen 1 & Screen 2 (480x272 RGB565, RLE16 compressed)
  - Stereo 48 kHz 16-bit PCM audio (direct digital from DSP — no USB audio cable needed)
  - Live LED / pad / button / knob / Smart Strip control telemetry (packet type 5)

Usage (Windows / macOS / Linux):
  python starfish_mirror.py                           # connects to maschine-plus.local:47100
  python starfish_mirror.py 192.168.1.50              # connect by IP
  python starfish_mirror.py maschine-plus.local --record-secs 10 --out demo.mp4
  python starfish_mirror.py maschine-plus.local --no-deck   # dual screens only

Optional enhancements (automatically used if installed):
  pip install sounddevice numpy   -> live PC audio monitoring while viewing
  ffmpeg in PATH                  -> compact shareable MP4 video+audio export
"""

import argparse
import datetime
import glob
import json
import math
import os
import queue
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import wave

W, H = 480, 272
PX_COUNT = W * H
MAGIC = b"SFST"
TYPE_S1, TYPE_S2, TYPE_AUDIO, TYPE_HELLO, TYPE_CTRL = 1, 2, 3, 4, 5

# Full OG Maschine+ hardware deck canvas dimensions (even width/height for H.264 yuv420p)
DECK_W, DECK_H = 1216, 908

# Verified NI Maschine+ RGB palette (matches NI_LED_FALLBACK indices 0..19)
NI_PALETTE = {
    0:  (40, 46, 58),
    1:  (255, 56, 56),    # RED
    2:  (255, 136, 32),   # ORANGE
    3:  (255, 168, 52),   # WARM_ORANGE
    4:  (255, 196, 48),   # AMBER
    5:  (250, 224, 56),   # YELLOW
    6:  (148, 240, 62),   # LIME
    7:  (48, 228, 110),   # GREEN
    8:  (64, 232, 180),   # MINT
    9:  (46, 220, 255),   # CYAN
    10: (38, 196, 206),   # TEAL
    11: (66, 135, 255),   # BLUE
    12: (126, 92, 230),   # PLUM
    13: (154, 96, 255),   # VIOLET
    14: (188, 92, 255),   # PURPLE
    15: (255, 86, 206),   # MAGENTA
    16: (255, 92, 152),   # ROSE/FUCHSIA
    17: (236, 244, 255),  # WHITE
    18: (120, 220, 255),
    19: (255, 255, 255),
}

# Compact 3x5 uppercase bitmap font for crisp hardware deck legends
FONT_3X5 = {
    "A": (0b010, 0b101, 0b111, 0b101, 0b101),
    "B": (0b110, 0b101, 0b110, 0b101, 0b110),
    "C": (0b011, 0b100, 0b100, 0b100, 0b011),
    "D": (0b110, 0b101, 0b101, 0b101, 0b110),
    "E": (0b111, 0b100, 0b110, 0b100, 0b111),
    "F": (0b111, 0b100, 0b110, 0b100, 0b100),
    "G": (0b011, 0b100, 0b101, 0b101, 0b011),
    "H": (0b101, 0b101, 0b111, 0b101, 0b101),
    "I": (0b111, 0b010, 0b010, 0b010, 0b111),
    "J": (0b001, 0b001, 0b001, 0b101, 0b010),
    "K": (0b101, 0b101, 0b110, 0b101, 0b101),
    "L": (0b100, 0b100, 0b100, 0b100, 0b111),
    "M": (0b101, 0b111, 0b111, 0b101, 0b101),
    "N": (0b111, 0b101, 0b101, 0b101, 0b101),
    "O": (0b010, 0b101, 0b101, 0b101, 0b010),
    "P": (0b110, 0b101, 0b110, 0b100, 0b100),
    "Q": (0b010, 0b101, 0b101, 0b111, 0b011),
    "R": (0b110, 0b101, 0b110, 0b101, 0b101),
    "S": (0b011, 0b100, 0b010, 0b001, 0b110),
    "T": (0b111, 0b010, 0b010, 0b010, 0b010),
    "U": (0b101, 0b101, 0b101, 0b101, 0b111),
    "V": (0b101, 0b101, 0b101, 0b101, 0b010),
    "W": (0b101, 0b101, 0b111, 0b111, 0b101),
    "X": (0b101, 0b101, 0b010, 0b101, 0b101),
    "Y": (0b101, 0b101, 0b010, 0b010, 0b010),
    "Z": (0b111, 0b001, 0b010, 0b100, 0b111),
    "0": (0b111, 0b101, 0b101, 0b101, 0b111),
    "1": (0b010, 0b110, 0b010, 0b010, 0b111),
    "2": (0b111, 0b001, 0b111, 0b100, 0b111),
    "3": (0b111, 0b001, 0b111, 0b001, 0b111),
    "4": (0b101, 0b101, 0b111, 0b001, 0b001),
    "5": (0b111, 0b100, 0b111, 0b001, 0b111),
    "6": (0b111, 0b100, 0b111, 0b101, 0b111),
    "7": (0b111, 0b001, 0b001, 0b010, 0b010),
    "8": (0b111, 0b101, 0b111, 0b101, 0b111),
    "9": (0b111, 0b101, 0b111, 0b001, 0b111),
    "<": (0b001, 0b010, 0b100, 0b010, 0b001),
    ">": (0b100, 0b010, 0b001, 0b010, 0b100),
    "-": (0b000, 0b000, 0b111, 0b000, 0b000),
    "+": (0b000, 0b010, 0b111, 0b010, 0b000),
    "/": (0b001, 0b001, 0b010, 0b100, 0b100),
    ".": (0b000, 0b000, 0b000, 0b000, 0b010),
    ":": (0b000, 0b010, 0b000, 0b010, 0b000),
    " ": (0b000, 0b000, 0b000, 0b000, 0b000),
}


def fmt_size(num_bytes: int) -> str:
    if num_bytes >= 1024 * 1024:
        return f"{num_bytes / (1024 * 1024):.1f} MB"
    if num_bytes >= 1024:
        return f"{num_bytes / 1024:.0f} KB"
    return f"{num_bytes} B"


def _led_rgb(packed_btn: int, off_rgb=(30, 35, 44)):
    """Decode packed (col<<2)|br into (fill_rgb, border_rgb, bright_level)."""
    br = packed_btn & 3
    col = packed_btn >> 2
    if br == 0 or col == 0:
        return off_rgb, (52, 60, 74), 0
    r, g, b = NI_PALETTE.get(col, (200, 220, 240))
    if br == 1:  # DIM
        return (r * 38 // 100, g * 38 // 100, b * 38 // 100), (r * 62 // 100, g * 62 // 100, b * 62 // 100), 1
    return (r, g, b), (min(255, r + 48), min(255, g + 48), min(255, b + 48)), 2


def _pad_rgb(packed_pad: int):
    """Decode packed (col<<3)|(br<<1)|held into (fill_rgb, border_rgb, br, held)."""
    held = packed_pad & 1
    br = (packed_pad >> 1) & 3
    col = packed_pad >> 3
    if br == 0 or col == 0:
        if held:
            return (150, 218, 255), (255, 255, 255), 2, 1
        return (44, 49, 58), (64, 72, 86), 0, 0
    r, g, b = NI_PALETTE.get(col, (46, 220, 255))
    if held:
        return (min(255, r + 42), min(255, g + 42), min(255, b + 42)), (255, 255, 255), 2, 1
    if br == 1:  # DIM
        return (r * 32 // 100, g * 32 // 100, b * 32 // 100), (r * 58 // 100, g * 58 // 100, b * 58 // 100), 1, 0
    return (r, g, b), (min(255, r + 60), min(255, g + 60), min(255, b + 60)), 2, 0


def _mix_rgb(a, b, t: float):
    it = 1.0 - t
    return (
        max(0, min(255, int(a[0] * it + b[0] * t))),
        max(0, min(255, int(a[1] * it + b[1] * t))),
        max(0, min(255, int(a[2] * it + b[2] * t))),
    )


class DeckRenderer:
    """High-craft pure-Python RGB24 software renderer faithful to the OG Maschine+ hardware deck."""

    def __init__(self):
        self.w = DECK_W
        self.h = DECK_H
        self._base = bytearray(DECK_W * DECK_H * 3)
        self._knob_sprite = self._build_knob_sprite(26)
        self._big_4d_sprite = self._build_4d_sprite(52)
        self._pad_sprite_cache = {}
        self._grp_sprite_cache = {}
        self._build_static_chassis()
        self._work = bytearray(self._base)
        self._cache_s1 = None
        self._cache_r1 = b""
        self._cache_s2 = None
        self._cache_r2 = b""
        self._render_lock = threading.Lock()

    # ---------- low-level drawing primitives ----------

    def _fill_rect(self, buf, x, y, w, h, rgb):
        bw, bh = self.w, self.h
        x0, y0 = max(0, x), max(0, y)
        x1, y1 = min(bw, x + w), min(bh, y + h)
        if x1 <= x0 or y1 <= y0:
            return
        span = bytes(rgb) * (x1 - x0)
        row_stride = bw * 3
        sx, ex = x0 * 3, x1 * 3
        for ry in range(y0, y1):
            off = ry * row_stride
            buf[off + sx:off + ex] = span

    def _fill_rrect(self, buf, x, y, w, h, r, rgb):
        r = max(0, min(r, w // 2, h // 2))
        if r == 0:
            self._fill_rect(buf, x, y, w, h, rgb)
            return
        self._fill_rect(buf, x + r, y, w - 2 * r, h, rgb)
        self._fill_rect(buf, x, y + r, r, h - 2 * r, rgb)
        self._fill_rect(buf, x + w - r, y + r, r, h - 2 * r, rgb)
        r2 = r * r
        for dy in range(r):
            span = int(math.isqrt(max(0, r2 - (r - 1 - dy) * (r - 1 - dy))))
            self._fill_rect(buf, x + r - span, y + dy, span, 1, rgb)
            self._fill_rect(buf, x + w - r, y + dy, span, 1, rgb)
            self._fill_rect(buf, x + r - span, y + h - 1 - dy, span, 1, rgb)
            self._fill_rect(buf, x + w - r, y + h - 1 - dy, span, 1, rgb)

    def _stroke_rect(self, buf, x, y, w, h, rgb, t=1):
        self._fill_rect(buf, x, y, w, t, rgb)
        self._fill_rect(buf, x, y + h - t, w, t, rgb)
        self._fill_rect(buf, x, y, t, h, rgb)
        self._fill_rect(buf, x + w - t, y, t, h, rgb)

    def _fill_bevel_rect(self, buf, x, y, w, h, fill, border, inner_hi=None, shadow=None, radius=3):
        if shadow is not None:
            self._fill_rrect(buf, x + 1, y + 2, w, h, radius, shadow)
        self._fill_rrect(buf, x, y, w, h, radius, border)
        if w > 2 and h > 2:
            self._fill_rrect(buf, x + 1, y + 1, w - 2, h - 2, max(0, radius - 1), fill)
        if inner_hi and w > 8 and h > 6:
            self._fill_rect(buf, x + 3, y + 2, w - 6, 1, inner_hi)

    def _fill_vgrad_rect(self, buf, x, y, w, h, top_rgb, bot_rgb, radius=3):
        if h <= 1:
            self._fill_rrect(buf, x, y, w, h, radius, top_rgb)
            return
        self._fill_rrect(buf, x, y, w, h, radius, top_rgb)
        r = max(0, min(radius, w // 2, h // 2))
        for dy in range(h):
            t = dy / (h - 1)
            col = _mix_rgb(top_rgb, bot_rgb, t)
            inset = 0
            if r > 0 and dy < r:
                inset = r - int(math.isqrt(max(0, r * r - (r - 1 - dy) * (r - 1 - dy))))
            elif r > 0 and dy >= h - r:
                ddy = h - 1 - dy
                inset = r - int(math.isqrt(max(0, r * r - (r - 1 - ddy) * (r - 1 - ddy))))
            self._fill_rect(buf, x + inset, y + dy, w - inset * 2, 1, col)

    def _draw_glow_rect(self, buf, x, y, w, h, rgb, spread=2):
        halo = _mix_rgb((18, 18, 20), rgb, 0.30)
        self._stroke_rect(buf, x - spread, y - spread, w + spread * 2, h + spread * 2, halo, t=1)
        if spread >= 2:
            halo2 = _mix_rgb((18, 18, 20), rgb, 0.56)
            self._stroke_rect(buf, x - 1, y - 1, w + 2, h + 2, halo2, t=1)

    def _draw_text(self, buf, cx, cy, text, rgb, scale=1, align="center"):
        s = text.upper()
        if not s:
            return
        cw = 4 * scale
        tw = len(s) * cw - scale
        ch = 5 * scale
        if align == "center":
            x0 = cx - tw // 2
        elif align == "right":
            x0 = cx - tw
        else:
            x0 = cx
        y0 = cy - ch // 2
        bw, bh = self.w, self.h
        stride = bw * 3
        col_b = bytes(rgb) * scale
        for idx, ch_c in enumerate(s):
            glyph = FONT_3X5.get(ch_c)
            if not glyph:
                continue
            gx = x0 + idx * cw
            for gy, row in enumerate(glyph):
                if not row:
                    continue
                for bit in range(3):
                    if row & (1 << (2 - bit)):
                        px = gx + bit * scale
                        if px < 0 or px + scale > bw:
                            continue
                        for sy in range(scale):
                            py = y0 + gy * scale + sy
                            if 0 <= py < bh:
                                off = py * stride + px * 3
                                buf[off:off + scale * 3] = col_b

    def _fill_circle(self, buf, cx, cy, r, rgb):
        bw, bh = self.w, self.h
        stride = bw * 3
        r2 = r * r
        col = bytes(rgb)
        for dy in range(-r, r + 1):
            py = cy + dy
            if py < 0 or py >= bh:
                continue
            dx = int(math.isqrt(max(0, r2 - dy * dy)))
            x0 = max(0, cx - dx)
            x1 = min(bw, cx + dx + 1)
            if x1 > x0:
                off = py * stride
                buf[off + x0 * 3:off + x1 * 3] = col * (x1 - x0)

    def _draw_arc(self, buf, cx, cy, r, start_deg, end_deg, rgb, thickness=2):
        bw, bh = self.w, self.h
        stride = bw * 3
        col = bytes(rgb)
        steps = max(8, int(abs(end_deg - start_deg) * 1.15))
        for i in range(steps + 1):
            ang = math.radians(start_deg + (end_deg - start_deg) * (i / steps))
            ca, sa = math.cos(ang), math.sin(ang)
            for dr in range(thickness):
                rr = r - dr
                px = int(round(cx + ca * rr))
                py = int(round(cy + sa * rr))
                if 0 <= px < bw and 0 <= py < bh:
                    off = py * stride + px * 3
                    buf[off:off + 3] = col

    def _draw_line(self, buf, x0, y0, x1, y1, rgb, thick=1):
        steps = max(1, int(max(abs(x1 - x0), abs(y1 - y0))))
        for i in range(steps + 1):
            t = i / steps
            px = int(round(x0 + (x1 - x0) * t))
            py = int(round(y0 + (y1 - y0) * t))
            self._fill_rect(buf, px, py, thick, thick, rgb)

    # ---------- pre-rendered metallic & silicone sprites ----------

    def _build_knob_sprite(self, r: int):
        """Authentic OG M+ brushed radial-concentric silver/gunmetal rotary encoder sprite."""
        size = r * 2 + 1
        data = bytearray(size * size * 3)
        mask = []
        bg = (46, 46, 49)
        for py in range(size):
            dy = py - r
            row_runs = []
            run_s = None
            for px in range(size):
                dx = px - r
                dist = math.hypot(dx, dy)
                if dist <= r + 0.35:
                    if run_s is None:
                        run_s = px
                    ang = math.atan2(dy, dx)
                    if dist >= r - 2.2:
                        # Recessed dark collar ring
                        col = (18, 18, 20)
                    elif dist >= r - 4.4:
                        # Machined silver-chamfer outer rim
                        rim = 0.5 + 0.5 * math.cos(ang + 0.9)
                        v = int(68 + 64 * rim)
                        col = (v, v, v + 2)
                    elif dist >= r - 7.8:
                        # Dark anodized knurled skirt
                        knurl = 0.5 + 0.5 * math.sin(ang * 24.0)
                        top = 0.5 - 0.5 * (dy / r)
                        v = int(28 + 20 * top + 8 * knurl)
                        col = (v, v, v + 2)
                    else:
                        # Brushed radial-concentric metallic top cap (iconic butterfly sheen!)
                        sheen = abs(math.cos(ang - 0.55)) ** 1.7
                        groove = 0.5 + 0.5 * math.sin(dist * 2.2)
                        v = int(58 + 116 * sheen + 10 * groove - 14 * (dist / max(1, r - 8)))
                        v = max(24, min(226, v))
                        col = (v, v, min(255, v + 3))
                    off = (py * size + px) * 3
                    data[off:off + 3] = bytes(col)
                else:
                    if run_s is not None:
                        row_runs.append((run_s, px))
                        run_s = None
                    off = (py * size + px) * 3
                    data[off:off + 3] = bytes(bg)
            if run_s is not None:
                row_runs.append((run_s, size))
            mask.append(row_runs)
        return size, r, bytes(data), mask

    def _build_4d_sprite(self, r: int):
        """Large authentic OG M+ recessed 4D push encoder."""
        size = r * 2 + 1
        data = bytearray(size * size * 3)
        mask = []
        for py in range(size):
            dy = py - r
            runs = []
            rs = None
            for px in range(size):
                dx = px - r
                dist = math.hypot(dx, dy)
                if dist <= r + 0.35:
                    if rs is None:
                        rs = px
                    ang = math.atan2(dy, dx)
                    if dist >= r - 5.0:
                        # Deep matte circular bezel well
                        v = 14 if dy > 0 else 22
                        col = (v, v, v + 2)
                    elif dist >= r - 7.5:
                        # Crisp beveled rim lip
                        lit = 0.5 - 0.5 * math.sin(ang)
                        v = int(46 + 44 * lit)
                        col = (v, v, v + 2)
                    elif dist >= r - 15.0:
                        # Outer chamfer ring
                        lit = 0.5 - 0.5 * (dy / r)
                        v = int(28 + 20 * lit)
                        col = (v, v, v + 2)
                    else:
                        # Subtle satin concave cap
                        radial = 1.0 - (dist / (r - 15.0))
                        lit = 0.5 - 0.5 * (dy / r)
                        v = int(20 + 18 * lit + 10 * radial)
                        col = (v, v, v + 2)
                    off = (py * size + px) * 3
                    data[off:off + 3] = bytes(col)
                else:
                    if rs is not None:
                        runs.append((rs, px))
                        rs = None
            if rs is not None:
                runs.append((rs, size))
            mask.append(runs)
        return size, r, bytes(data), mask

    def _blit_circle_sprite(self, buf, cx, cy, sprite):
        size, r, data, mask = sprite
        stride = self.w * 3
        s_stride = size * 3
        x0 = cx - r
        y0 = cy - r
        for sy, runs in enumerate(mask):
            dy = y0 + sy
            if dy < 0 or dy >= self.h:
                continue
            d_row = dy * stride
            s_row = sy * s_stride
            for rx0, rx1 in runs:
                dx0 = x0 + rx0
                dx1 = x0 + rx1
                if dx1 <= 0 or dx0 >= self.w:
                    continue
                if dx0 < 0:
                    rx0 -= dx0
                    dx0 = 0
                if dx1 > self.w:
                    rx1 -= (dx1 - self.w)
                    dx1 = self.w
                buf[d_row + dx0 * 3:d_row + dx1 * 3] = data[s_row + rx0 * 3:s_row + rx1 * 3]

    def _get_glow_pad_rows(self, cache: dict, w: int, h: int, fill, border, br: int, held: int):
        """Cached rows for a silicone RGB pad with soft radial center-glow (matching OG M+)."""
        key = (w, h, fill, border, br, held)
        rows = cache.get(key)
        if rows is not None:
            return rows
        rows = []
        cx = (w - 1) * 0.5
        cy = (h - 1) * 0.5
        inv_rx = 1.0 / max(1.0, w * 0.52)
        inv_ry = 1.0 / max(1.0, h * 0.52)
        r = 3
        if br >= 2:
            center_col = _mix_rgb(fill, (255, 255, 255), 0.72 if held else 0.54)
            edge_col = _mix_rgb(fill, (12, 12, 16), 0.08 if held else 0.22)
        elif br == 1:
            center_col = _mix_rgb(fill, (255, 255, 255), 0.28)
            edge_col = _mix_rgb(fill, (14, 14, 16), 0.34)
        else:
            center_col = _mix_rgb(fill, (255, 255, 255), 0.06)
            edge_col = _mix_rgb(fill, (10, 10, 12), 0.20)
        for y in range(h):
            row_bytes = bytearray(w * 3)
            dy = (y - cy) * inv_ry
            dy2 = dy * dy
            inset = 0
            if y < r:
                inset = r - int(math.isqrt(max(0, r * r - (r - 1 - y) * (r - 1 - y))))
            elif y >= h - r:
                yy = h - 1 - y
                inset = r - int(math.isqrt(max(0, r * r - (r - 1 - yy) * (r - 1 - yy))))
            for x in range(inset, w - inset):
                if y == 0 or y == h - 1 or x == inset or x == w - inset - 1:
                    col = border
                elif y == 1 and br == 0:
                    col = _mix_rgb(fill, (255, 255, 255), 0.14)
                else:
                    dx = (x - cx) * inv_rx
                    d = min(1.0, math.sqrt(dx * dx + dy2))
                    glow = (1.0 - d) ** 1.35
                    col = _mix_rgb(edge_col, center_col, glow)
                off = x * 3
                row_bytes[off:off + 3] = bytes(col)
            rows.append((inset, w - inset, bytes(row_bytes[inset * 3:(w - inset) * 3])))
        cache[key] = rows
        return rows

    def _blit_pad_sprite(self, buf, x, y, rows):
        stride = self.w * 3
        for dy, (ix0, ix1, rbytes) in enumerate(rows):
            py = y + dy
            if 0 <= py < self.h:
                off = py * stride + (x + ix0) * 3
                buf[off:off + len(rbytes)] = rbytes

    # ---------- static faceplate chassis ----------

    def _build_static_chassis(self):
        b = self._base
        # Matte charcoal-slate anodized aluminum body matching OG Maschine+
        self._fill_rect(b, 0, 0, DECK_W, DECK_H, (26, 26, 28))
        self._fill_rrect(b, 2, 2, DECK_W - 4, DECK_H - 4, 8, (48, 48, 51))
        for ry in range(6, DECK_H - 6, 3):
            sh = 50 if (ry % 6 == 0) else 46
            self._fill_rect(b, 6, ry, DECK_W - 12, 1, (sh, sh, sh + 3))
        # Subtle machined outer bevel edges
        self._fill_rect(b, 10, 2, DECK_W - 20, 2, (76, 76, 80))
        self._fill_rect(b, 10, DECK_H - 4, DECK_W - 20, 2, (24, 24, 26))
        self._fill_rect(b, 2, 10, 2, DECK_H - 20, (66, 66, 70))
        self._fill_rect(b, DECK_W - 4, 10, 2, DECK_H - 20, (24, 24, 26))

        # Top-Left 2x6 utility recessed well (x=14..190, y=12..333)
        self._fill_rrect(b, 14, 12, 176, 321, 5, (18, 18, 20))
        self._stroke_rect(b, 14, 12, 176, 321, (34, 34, 37), t=1)

        # Glossy deep-black dual OLED display bezel bay (x=206..1198, y=44..329)
        self._fill_rrect(b, 206, 44, 992, 285, 5, (10, 10, 12))
        self._stroke_rect(b, 206, 44, 992, 285, (30, 30, 33), t=1)
        self._fill_rect(b, 212, 45, 980, 1, (48, 50, 56))
        # Subtle inner screen frames & center mullion
        self._stroke_rect(b, 215, 49, 482, 274, (24, 26, 30), t=1)
        self._stroke_rect(b, 707, 49, 482, 274, (24, 26, 30), t=1)
        self._fill_rect(b, 696, 49, 12, 274, (10, 10, 12))

        # Subtle top-right chassis recess behind the 8 silver display buttons
        self._fill_rrect(b, 214, 12, 976, 29, 3, (18, 18, 20))

        # 8 Encoder recessed positions (pre-rendered concentric metallic knob bases)
        for i in range(8):
            kx = (277 + i * 119) if i < 4 else (769 + (i - 4) * 119)
            ky = 368
            self._blit_circle_sprite(b, kx, ky, self._knob_sprite)

        # Subtle horizontal seam line dividing top display zone from lower deck
        self._fill_rect(b, 14, 405, DECK_W - 28, 1, (36, 36, 39))
        self._fill_rect(b, 14, 406, DECK_W - 28, 1, (62, 62, 66))

        # Lower-Left: large recessed 4D Push Encoder
        self._blit_circle_sprite(b, 100, 475, self._big_4d_sprite)

        # Lower-Left: 2x3 utility well beside 4D encoder (VOLUME/SWING/TEMPO + NOTE REPEAT/LOCK)
        self._fill_rrect(b, 196, 414, 260, 124, 4, (18, 18, 20))
        self._stroke_rect(b, 196, 414, 260, 124, (34, 34, 37), t=1)

        # Lower-Left: Smart Strip well (PITCH/MOD/PERFORM/NOTES + 25 LEDs + touch strip)
        self._fill_rrect(b, 14, 548, 442, 98, 4, (18, 18, 20))
        self._stroke_rect(b, 14, 548, 442, 98, (34, 34, 37), t=1)
        # Touch strip glossy dark channel below the 25 LED dots
        self._fill_bevel_rect(b, 22, 608, 426, 30, (13, 13, 15), (42, 42, 46), (26, 26, 30), radius=3)

        # Lower-Left: Groups A..H recessed well (2x4)
        self._fill_rrect(b, 14, 658, 442, 110, 4, (18, 18, 20))
        self._stroke_rect(b, 14, 658, 442, 110, (34, 34, 37), t=1)

        # Lower-Left: Transport recessed well (2x4)
        self._fill_rrect(b, 14, 780, 442, 110, 4, (18, 18, 20))
        self._stroke_rect(b, 14, 780, 442, 110, (34, 34, 37), t=1)

        # Lower-Right: Vertical column recessed well (FIXED VEL + SCENE..MUTE)
        self._fill_rrect(b, 474, 414, 130, 476, 4, (18, 18, 20))
        self._stroke_rect(b, 474, 414, 130, 476, (34, 34, 37), t=1)

        # Lower-Right: 4 horizontal Mode buttons recessed well (PAD MODE..STEP)
        self._fill_rrect(b, 610, 414, 592, 40, 4, (18, 18, 20))
        self._stroke_rect(b, 610, 414, 592, 40, (34, 34, 37), t=1)

        # Lower-Right: 4x4 RGB Performance Pads recessed well
        self._fill_rrect(b, 610, 456, 592, 434, 4, (18, 18, 20))
        self._stroke_rect(b, 610, 456, 592, 434, (34, 34, 37), t=1)

    # ---------- dynamic button helper ----------

    def _draw_og_button(self, buf, x, y, w, h, label, packed_val, sub="", force_lbl_rgb=None, radius=3, lit_invert=False, align="left"):
        br = packed_val & 3
        col = packed_val >> 2
        if br >= 2 and col != 0:
            fill, border, _ = _led_rgb(packed_val)
            self._draw_glow_rect(buf, x, y, w, h, fill, spread=1)
            if lit_invert:
                self._fill_bevel_rect(buf, x, y, w, h, (238, 240, 244), (255, 255, 255), (255, 255, 255), radius=radius)
                lcol = (18, 20, 24)
            else:
                self._fill_vgrad_rect(buf, x, y, w, h, _mix_rgb(fill, (255, 255, 255), 0.16), _mix_rgb(fill, (0, 0, 0), 0.18), radius=radius)
                self._stroke_rect(buf, x + 1, y + 1, w - 2, h - 2, border, t=1)
                lum = fill[0] * 0.299 + fill[1] * 0.587 + fill[2] * 0.114
                lcol = (14, 16, 20) if lum > 158 else (248, 250, 255)
        elif br == 1 and col != 0:
            fill, border, _ = _led_rgb(packed_val)
            self._fill_vgrad_rect(buf, x, y, w, h, _mix_rgb(fill, (52, 52, 56), 0.35), _mix_rgb(fill, (22, 22, 24), 0.55), radius=radius)
            self._stroke_rect(buf, x, y, w, h, border, t=1)
            lcol = (232, 236, 242)
        else:
            # Classic OG M+ dark matte rubber/plastic cap with subtle top sheen
            self._fill_vgrad_rect(buf, x, y, w, h, (40, 40, 43), (26, 26, 28), radius=radius)
            self._fill_rect(buf, x + 2, y + 1, w - 4, 1, (62, 62, 66))
            self._stroke_rect(buf, x, y, w, h, (16, 16, 18), t=1)
            lcol = (212, 214, 218)

        if force_lbl_rgb is not None and br == 0:
            lcol = force_lbl_rgb
        sub_col = _mix_rgb(lcol, (120, 122, 128), 0.45) if br == 0 else _mix_rgb(lcol, (20, 20, 24), 0.25)

        if align == "center":
            cy = y + h // 2 - (4 if sub else 0)
            self._draw_text(buf, x + w // 2, cy, label, lcol, scale=1, align="center")
            if sub:
                self._draw_text(buf, x + w // 2, cy + 9, sub, sub_col, scale=1, align="center")
        else:
            tx = x + 7
            ty = y + 9 if sub else y + h // 2
            self._draw_text(buf, tx, ty, label, lcol, scale=1, align="left")
            if sub:
                self._draw_text(buf, tx, ty + 8, sub, sub_col, scale=1, align="left")

    def _draw_silver_top_btn(self, buf, x, y, w, h, label, packed_val):
        """Iconic OG Maschine+ brushed silver top display button above the dual OLED screens."""
        br = packed_val & 3
        col = packed_val >> 2
        if br >= 2 and col != 0:
            fill, border, _ = _led_rgb(packed_val)
            self._draw_glow_rect(buf, x, y, w, h, fill, spread=1)
            self._fill_vgrad_rect(buf, x, y, w, h, _mix_rgb(fill, (255, 255, 255), 0.42), fill, radius=3)
            self._stroke_rect(buf, x, y, w, h, border, t=1)
            lum = fill[0] * 0.299 + fill[1] * 0.587 + fill[2] * 0.114
            lcol = (18, 20, 24) if lum > 152 else (248, 250, 255)
        elif br == 1 and col != 0:
            fill, border, _ = _led_rgb(packed_val)
            self._fill_vgrad_rect(buf, x, y, w, h, _mix_rgb(fill, (176, 178, 184), 0.45), _mix_rgb(fill, (92, 94, 98), 0.50), radius=3)
            self._stroke_rect(buf, x, y, w, h, _mix_rgb(border, (60, 62, 66), 0.4), t=1)
            lcol = (24, 26, 30)
        else:
            # Brushed light-silver metallic hardware cap
            self._fill_vgrad_rect(buf, x, y, w, h, (194, 196, 200), (118, 120, 126), radius=3)
            self._fill_rect(buf, x + 2, y + 1, w - 4, 1, (226, 228, 232))
            self._stroke_rect(buf, x, y, w, h, (38, 40, 44), t=1)
            lcol = (34, 36, 40)
        self._draw_text(buf, x + w // 2, y + h // 2, label, lcol, scale=1, align="center")

    def render(self, s1_565: bytes, s2_565: bytes, ctrl: dict, connected: bool = False) -> bytes:
        with self._render_lock:
            return self._render_unlocked(s1_565, s2_565, ctrl, connected)

    def _render_unlocked(self, s1_565: bytes, s2_565: bytes, ctrl: dict, connected: bool = False) -> bytes:
        buf = self._work
        buf[:] = self._base

        btns = ctrl.get("b", {}) if isinstance(ctrl, dict) else {}
        pads = ctrl.get("p", [0] * 16) if isinstance(ctrl, dict) else [0] * 16
        knobs = ctrl.get("k", [50] * 8) if isinstance(ctrl, dict) else [50] * 8
        strip = ctrl.get("s", []) if isinstance(ctrl, dict) else []
        flags = int(ctrl.get("e", 0)) if isinstance(ctrl, dict) else 0
        autojam = bool(flags & 16)
        ideas = bool(flags & 32)
        sample = bool(flags & 2048)
        armed = bool(flags & 4)
        recording = bool(flags & 2)

        # 1. Top-Left 2x6 utility block (aligned beside the dual OLED screens)
        tl_grid = (
            ("CHANNEL", "MIDI", "", False),     ("PLUG-IN", "INST", "", False),
            ("IDEAS", "SONG", "GF", False),     ("MIXER", "", "MX", False),
            ("BROWSER", "+PLG", "", False),     ("SAMPLING", "", "GG", False),
            ("<", "", "LT", False),             (">", "", "RT", False),
            ("FILE", "SAVE", "FL", False),      ("SETTINGS", "", "", False),
            ("AUTO", "", "", False),            ("MACRO", "SET", "", False),
        )
        for idx, (lbl, sub, key, inv) in enumerate(tl_grid):
            col_i = idx & 1
            row_i = idx >> 1
            bx = 18 + col_i * 86
            by = 16 + row_i * 53
            self._draw_og_button(
                buf, bx, by, 82, 48, lbl, btns.get(key, 0) if key else 0,
                sub=sub, lit_invert=inv, align="center" if lbl in ("<", ">") else "left",
            )
        # Subtle link status LED inside the FILE button (matches green icon spot on OG M+)
        dot_col = (56, 232, 118) if connected else (92, 98, 108)
        self._fill_circle(buf, 88, 252, 4, dot_col)

        # 2. Top 8 iconic brushed-silver display buttons over Screens 1 & 2
        if sample:
            top_labels = ("PLUGIN", "GRANUL", "RESMP", "SAMPLE", "", "", "", "")
        elif ideas:
            top_labels = ("T1 BAS", "T2 SUB", "T3 CHD", "T4 PAD", "T5 ARP", "T6 MEL", "T7 LD", "T8 FX")
        elif autojam:
            top_labels = ("", "", "", "", "", "", "", "RND")
        else:
            top_labels = ("", "", "", "", "", "", "", "")
        for i in range(8):
            bx = (224 + i * 119) if i < 4 else (716 + (i - 4) * 119)
            self._draw_silver_top_btn(buf, bx, 16, 107, 22, top_labels[i], btns.get(f"B{i+1}", 0))

        # 3. Blit dual 480x272 RGB565 screens at crisp 1:1 native resolution
        if s1_565 is not self._cache_s1:
            self._cache_s1 = s1_565
            self._cache_r1 = rgb565_to_rgb24(s1_565)
        if s2_565 is not self._cache_s2:
            self._cache_s2 = s2_565
            self._cache_r2 = rgb565_to_rgb24(s2_565)
        r1 = self._cache_r1
        r2 = self._cache_r2
        row_b = W * 3
        stride = DECK_W * 3
        s1_off_x = 216 * 3
        s2_off_x = 708 * 3
        for y in range(H):
            so = y * row_b
            do = (50 + y) * stride
            buf[do + s1_off_x:do + s1_off_x + row_b] = r1[so:so + row_b]
            buf[do + s2_off_x:do + s2_off_x + row_b] = r2[so:so + row_b]

        # 4. 8 OG brushed metallic rotary encoders with subtle LED position arc & pointer
        for i in range(8):
            kx = (277 + i * 119) if i < 4 else (769 + (i - 4) * 119)
            ky = 368
            pct = max(0, min(100, int(knobs[i] if i < len(knobs) else 50)))
            arc_col = (46, 220, 255) if i < 4 else (255, 168, 52)
            self._draw_arc(buf, kx, ky, 29, 135, 405, (32, 32, 36), thickness=2)
            if pct > 0:
                self._draw_arc(buf, kx, ky, 29, 135, 135 + 270 * (pct / 100.0), arc_col, thickness=2)
            ang = math.radians(135 + 270 * (pct / 100.0))
            self._draw_line(
                buf,
                kx + math.cos(ang) * 7, ky + math.sin(ang) * 7,
                kx + math.cos(ang) * 19, ky + math.sin(ang) * 19,
                arc_col, thick=2,
            )

        # 5. Lower-Left: Utility block beside large 4D encoder (VOLUME/SWING/TEMPO + tall NOTE REPEAT + LOCK)
        self._draw_og_button(buf, 200, 418, 122, 36, "VOLUME", btns.get("VL", 0), sub="VEL")
        self._draw_og_button(buf, 200, 458, 122, 36, "SWING", btns.get("SW", 0), sub="POS")
        self._draw_og_button(buf, 200, 498, 122, 36, "TEMPO", btns.get("TM", 0), sub="TUNE")
        self._draw_og_button(buf, 330, 418, 122, 76, "NOTE REPEAT", btns.get("NR", 0), sub="ARP")
        self._draw_og_button(buf, 330, 498, 122, 36, "LOCK", btns.get("LK", 0), sub="EXT")

        # 6. Lower-Left: Smart Strip buttons & 25-LED touch strip
        sm_btns = (("PI", "PITCH"), ("MO", "MOD"), ("PF", "PERFORM"), ("NT", "NOTES"))
        for i, (k, lbl) in enumerate(sm_btns):
            self._draw_og_button(buf, 20 + i * 109, 554, 103, 28, lbl, btns.get(k, 0), sub="FX" if k == "PF" else "", align="left")
        # 25 crisp circular LED dots above the dark glossy Smart Strip
        for i in range(25):
            sv = strip[i] if i < len(strip) else 0
            sfill, _sb, sbr = _led_rgb(sv, off_rgb=(36, 36, 40))
            lx = int(round(30 + i * 17.0))
            ly = 595
            self._fill_circle(buf, lx, ly, 2, sfill)
            if sbr == 2:
                self._fill_circle(buf, lx, ly, 1, _mix_rgb(sfill, (255, 255, 255), 0.55))

        # 7. Lower-Left: Groups A..H (2x4 silicone radial-glow pads!)
        grp_defs = (
            ("A", "GA"), ("B", "GB"), ("C", "GC"), ("D", "GD"),
            ("E", "GE"), ("F", "GF"), ("G", "GG"), ("H", "GH"),
        )
        gw, gh, ggap = 102, 47, 6
        for idx, (glbl, gkey) in enumerate(grp_defs):
            col_i = idx & 3
            row_i = idx >> 2
            gx = 20 + col_i * (gw + ggap)
            gy = 664 + row_i * (gh + ggap)
            pv = btns.get(gkey, 0)
            fill, border, br = _led_rgb(pv, off_rgb=(36, 36, 39))
            if br >= 2:
                self._draw_glow_rect(buf, gx, gy, gw, gh, fill, spread=2)
            rows = self._get_glow_pad_rows(self._grp_sprite_cache, gw, gh, fill, border, br, 0)
            self._blit_pad_sprite(buf, gx, gy, rows)
            lcol = (24, 24, 28) if br >= 2 else (210, 212, 216) if br == 1 else (188, 192, 198)
            self._draw_text(buf, gx + 8, gy + 10, glbl, lcol, scale=1, align="left")

        # 8. Lower-Left: Transport 2x4 grid (RESTART/ERASE/TAP/FOLLOW + PLAY/REC/STOP/SHIFT)
        tr_top = (
            ("RS", "RESTART", "LOOP"),
            ("ER", "ERASE", "REPL"),
            ("TP", "TAP", "METRO"),
            ("FW", "FOLLOW", "GRID"),
        )
        for i, (k, lbl, sub) in enumerate(tr_top):
            self._draw_og_button(buf, 20 + i * 108, 786, 102, 47, lbl, btns.get(k, 0), sub=sub)
        self._draw_og_button(buf, 20 + 0 * 108, 839, 102, 47, "> PLAY", btns.get("PL", 0), force_lbl_rgb=(76, 224, 118))
        rec_lbl = "ARM" if (armed and not recording) else "O REC"
        self._draw_og_button(buf, 20 + 1 * 108, 839, 102, 47, rec_lbl, btns.get("RC", 0), sub="COUNT", force_lbl_rgb=(245, 86, 86))
        self._draw_og_button(buf, 20 + 2 * 108, 839, 102, 47, "STOP", btns.get("SP", 0))
        self._draw_og_button(buf, 20 + 3 * 108, 839, 102, 47, "SHIFT", btns.get("SH", 0), lit_invert=True)

        # 9. Lower-Right: Vertical column (FIXED VEL aligned with Mode buttons, then SCENE..MUTE)
        self._draw_og_button(buf, 480, 418, 118, 32, "FIXED VEL", btns.get("FV", 0), sub="16V")
        v_defs = (
            ("SCENE", "SECT"), ("PATTERN", "CLIP"), ("EVENTS", ""),
            ("VARIATION", ""), ("DUPLICATE", "DBL"), ("SELECT", ""),
            ("SOLO", ""), ("MUTE", "CHOKE"),
        )
        for i, (vlbl, vsub) in enumerate(v_defs):
            vy = 462 + i * 53
            self._draw_og_button(buf, 480, vy, 118, 48, vlbl, btns.get(f"V{i}", 0), sub=vsub)

        # 10. Lower-Right: 4 horizontal Mode buttons directly over the pads
        mode_btns = (("PM", "PAD MODE"), ("KB", "KEYBOARD"), ("CH", "CHORDS"), ("ST", "STEP"))
        for i, (k, lbl) in enumerate(mode_btns):
            self._draw_og_button(buf, 616 + i * 147, 418, 139, 32, lbl, btns.get(k, 0), align="left")

        # 11. Lower-Right: Iconic 4x4 large square RGB Performance Pads with soft radial center-glow
        pw, ph, pgap = 139, 100, 8
        px0, py0 = 616, 462
        for row in range(4):
            for col in range(4):
                pnum = (3 - row) * 4 + col  # 0=bottom-left Pad 1, 15=top-right Pad 16
                pv = pads[pnum] if pnum < len(pads) else 0
                fill, border, br, held = _pad_rgb(pv)
                if br == 0 and not held:
                    fill, border = (40, 40, 44), (16, 16, 18)
                px = px0 + col * (pw + pgap)
                py = py0 + row * (ph + pgap)
                if br >= 2:
                    self._draw_glow_rect(buf, px, py, pw, ph, fill, spread=2)
                rows = self._get_glow_pad_rows(self._pad_sprite_cache, pw, ph, fill, border, br, held)
                self._blit_pad_sprite(buf, px, py, rows)
                if held:
                    self._stroke_rect(buf, px + 1, py + 1, pw - 2, ph - 2, (255, 255, 255), t=1)
                num_col = (24, 24, 28) if br >= 2 else (206, 208, 214) if br == 1 else (136, 140, 146)
                self._draw_text(buf, px + 8, py + 10, str(pnum + 1), num_col, scale=1, align="left")

        return bytes(buf)


def decode_rle16(payload: bytes) -> bytes:
    """Decode packbits-style RLE16 into raw RGB565 LE bytes (W*H*2)."""
    out = bytearray(PX_COUNT * 2)
    o = 0
    i = 0
    n = len(payload)
    limit = PX_COUNT * 2
    while i < n and o < limit:
        c = payload[i]
        i += 1
        if c < 128:
            cnt = c + 1
            if i + 2 > n:
                break
            b0 = payload[i]
            b1 = payload[i + 1]
            i += 2
            end = min(limit, o + cnt * 2)
            out[o:end:2] = bytes([b0]) * ((end - o) // 2)
            out[o + 1:end:2] = bytes([b1]) * ((end - o) // 2)
            o = end
        else:
            cnt = c - 127
            blen = cnt * 2
            if i + blen > n:
                blen = n - i
            end = min(limit, o + blen)
            out[o:end] = payload[i:i + (end - o)]
            i += blen
            o = end
    return bytes(out)


def rgb565_to_rgb24(raw565: bytes) -> bytes:
    """Fast RGB565 LE -> packed RGB24 converter using a precomputed LUT."""
    if not hasattr(rgb565_to_rgb24, "_lut"):
        lut = [b""] * 65536
        for v in range(65536):
            r = ((v >> 11) & 0x1F) * 255 // 31
            g = ((v >> 5) & 0x3F) * 255 // 63
            b = (v & 0x1F) * 255 // 31
            lut[v] = bytes((r, g, b))
        rgb565_to_rgb24._lut = lut
    lut = rgb565_to_rgb24._lut
    vals = struct.unpack_from(f"<{PX_COUNT}H", raw565)
    return b"".join(map(lut.__getitem__, vals))


def rgb565_to_ppm(s1_565: bytes, s2_565: bytes, gap: int = 12) -> bytes:
    """Combine both 480x272 RGB565 frames side-by-side into a PPM P6 image (Tk PhotoImage native)."""
    tw = W * 2 + gap
    hdr = f"P6\n{tw} {H}\n255\n".encode("ascii")
    r1 = rgb565_to_rgb24(s1_565)
    r2 = rgb565_to_rgb24(s2_565)
    sep = b"\x08\x0c\x14" * gap
    row_bytes = W * 3
    rows = [hdr]
    for y in range(H):
        off = y * row_bytes
        rows.append(r1[off:off + row_bytes])
        rows.append(sep)
        rows.append(r2[off:off + row_bytes])
    return b"".join(rows)


def rgb24_to_ppm(rgb24: bytes, w: int, h: int) -> bytes:
    return f"P6\n{w} {h}\n255\n".encode("ascii") + rgb24


def find_ffmpeg() -> str:
    """Locate ffmpeg on Windows/macOS/Linux (PATH, imageio-ffmpeg, WinGet/Scoop/Choco)."""
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        cand = imageio_ffmpeg.get_ffmpeg_exe()
        if cand and os.path.isfile(cand):
            return cand
    except Exception:
        pass
    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA", "")
        prog_files = os.environ.get("ProgramFiles", r"C:\Program Files")
        user_prof = os.environ.get("USERPROFILE", "")
        prog_data = os.environ.get("ProgramData", r"C:\ProgramData")
        candidates = [
            os.path.join(local_app, "Microsoft", "WinGet", "Links", "ffmpeg.exe"),
            r"C:\ffmpeg\bin\ffmpeg.exe",
            os.path.join(prog_files, "ffmpeg", "bin", "ffmpeg.exe"),
            os.path.join(user_prof, "scoop", "shims", "ffmpeg.exe"),
            os.path.join(prog_data, "chocolatey", "bin", "ffmpeg.exe"),
        ]
        for c in candidates:
            if c and os.path.isfile(c):
                return c
        if local_app:
            wg_pat = os.path.join(local_app, "Microsoft", "WinGet", "Packages", "*FFmpeg*", "**", "ffmpeg.exe")
            for c in glob.glob(wg_pat, recursive=True):
                if os.path.isfile(c):
                    return c
    return ""


def recv_exact(sock: socket.socket, n: int) -> bytes:
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("Stream closed")
        buf.extend(chunk)
    return bytes(buf)


class StreamClient:
    def __init__(self, host: str, port: int, monitor_audio: bool = True, show_deck: bool = True):
        self.host = host
        self.port = port
        self.monitor_audio = monitor_audio
        self.show_deck = show_deck
        self.stop_evt = threading.Event()
        self.lock = threading.Lock()
        self.connected = False
        self.hello = {}
        self.s1 = bytes(PX_COUNT * 2)
        self.s2 = bytes(PX_COUNT * 2)
        self.ctrl = {}
        self.dirty = False
        self.frames_rx = 0
        self.ctrl_rx = 0
        self.audio_bytes_rx = 0
        self.status = f"Connecting to {host}:{port}..."
        self.deck = DeckRenderer()
        self.ffmpeg_path = find_ffmpeg()

        # Recording state machine: offline / standby / recording / encoding
        self.recording = False
        self.encoding = False
        self.rec_lock = threading.Lock()
        self.rec_wav = None
        self.rec_wav_path = None
        self.rec_out_path = None
        self.rec_frames_dir = None
        self.rec_fps = 25
        self.rec_start_t = 0.0
        self.rec_frame_idx = 0
        self.rec_audio_frames = 0
        self.rec_show_deck = True
        self.last_saved_path = ""
        self.last_saved_size = 0
        self._last_vid_push = 0.0
        self._enc_thread = None

        # Optional live audio monitor
        self._aud_q = queue.Queue(maxsize=48)
        self._sd_stream = None

        self.thread = threading.Thread(target=self._run, daemon=True)

    @property
    def rec_state(self) -> str:
        if self.encoding:
            return "encoding"
        if self.recording:
            return "recording"
        if not self.connected:
            return "offline"
        return "standby"

    def start(self):
        if self.monitor_audio:
            self._init_audio_monitor()
        self.thread.start()

    def stop(self):
        self.stop_evt.set()
        if self.recording:
            self.stop_recording(wait=True)
        if self._enc_thread is not None and self._enc_thread.is_alive():
            self._enc_thread.join(timeout=15.0)
        if self._sd_stream is not None:
            try:
                self._sd_stream.stop()
                self._sd_stream.close()
            except Exception:
                pass
            self._sd_stream = None

    def _init_audio_monitor(self):
        try:
            import sounddevice as sd
            import numpy as np

            def cb(outdata, frames, _t, _status):
                need = frames * 4
                buf = bytearray()
                while len(buf) < need:
                    try:
                        buf.extend(self._aud_q.get_nowait())
                    except queue.Empty:
                        break
                if len(buf) < need:
                    buf.extend(b"\x00" * (need - len(buf)))
                arr = np.frombuffer(bytes(buf[:need]), dtype=np.int16).reshape(frames, 2)
                outdata[:] = arr.astype(np.float32) / 32768.0

            self._sd_stream = sd.OutputStream(samplerate=48000, channels=2, dtype="float32", blocksize=512, callback=cb)
            self._sd_stream.start()
        except Exception:
            self._sd_stream = None

    def render_current_ppm(self, use_deck: bool = None) -> bytes:
        if use_deck is None:
            use_deck = self.show_deck
        with self.lock:
            s1, s2 = self.s1, self.s2
            ctrl = dict(self.ctrl)
            conn = self.connected
        if use_deck:
            rgb24 = self.deck.render(s1, s2, ctrl, connected=conn)
            return rgb24_to_ppm(rgb24, DECK_W, DECK_H)
        return rgb565_to_ppm(s1, s2, gap=12)

    def start_recording(self, out_path: str = None, record_deck: bool = None) -> str:
        with self.rec_lock:
            if self.recording or self.encoding:
                return self.rec_out_path or ""
            ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
            if not out_path:
                out_path = os.path.abspath(f"starfish_demo_{ts}.mp4")
            else:
                out_path = os.path.abspath(out_path)
            base, _ext = os.path.splitext(out_path)
            self.rec_out_path = out_path
            self.rec_wav_path = base + ".wav"
            wf = wave.open(self.rec_wav_path, "wb")
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(48000)
            self.rec_wav = wf
            self.rec_start_t = time.monotonic()
            self.rec_frame_idx = 0
            self.rec_audio_frames = 0
            self.rec_show_deck = self.show_deck if record_deck is None else bool(record_deck)
            self._last_vid_push = 0.0
            self.rec_frames_dir = tempfile.mkdtemp(prefix="sf_rec_")
            self.recording = True
            self.status = f"ON AIR — recording {os.path.basename(out_path)}"
        # Guarantee frame 0 exists immediately even for very short takes
        self._capture_rec_frame(force=True)
        return self.rec_out_path

    def _capture_rec_frame(self, force: bool = False):
        with self.rec_lock:
            if not self.recording or not self.rec_frames_dir:
                return
            now = time.monotonic()
            interval = 1.0 / float(self.rec_fps)
            if not force and (now - self._last_vid_push < interval):
                return
            self._last_vid_push = now
            fdir = self.rec_frames_dir
            fidx = self.rec_frame_idx
            use_deck = self.rec_show_deck
            self.rec_frame_idx += 1
        ppm = self.render_current_ppm(use_deck=use_deck)
        try:
            fp = os.path.join(fdir, f"f_{fidx:06d}.ppm")
            with open(fp, "wb") as f:
                f.write(ppm)
        except Exception as exc:
            print(f"[STARFISH MIRROR] Frame write error: {exc}")

    def _encode_worker(self, wav_path: str, out_path: str, fdir: str, fcnt: int, dur: float):
        try:
            ffmpeg = find_ffmpeg()
            self.ffmpeg_path = ffmpeg
            if ffmpeg and fdir and fcnt > 0:
                actual_fps = max(1.0, min(60.0, fcnt / max(0.2, dur)))
                print(f"[STARFISH MIRROR] Encoding {fcnt} frames ({actual_fps:.1f} fps) -> {out_path}")
                print(f"[STARFISH MIRROR] Using ffmpeg: {ffmpeg}")
                cflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
                in_pat = os.path.join(fdir, "f_%06d.ppm")
                attempts = (
                    (
                        "h264",
                        [
                            ffmpeg, "-y", "-loglevel", "error",
                            "-framerate", f"{actual_fps:.2f}",
                            "-i", in_pat,
                            "-i", wav_path,
                            "-c:v", "libx264", "-preset", "slow", "-crf", "27",
                            "-tune", "animation", "-r", "25", "-movflags", "+faststart",
                            "-pix_fmt", "yuv420p",
                            "-c:a", "aac", "-b:a", "128k",
                            "-shortest",
                            out_path,
                        ],
                    ),
                    (
                        "mpeg4",
                        [
                            ffmpeg, "-y", "-loglevel", "error",
                            "-framerate", f"{actual_fps:.2f}",
                            "-i", in_pat,
                            "-i", wav_path,
                            "-c:v", "mpeg4", "-q:v", "6", "-r", "25",
                            "-pix_fmt", "yuv420p",
                            "-c:a", "aac", "-b:a", "128k",
                            "-shortest",
                            out_path,
                        ],
                    ),
                )
                last_err = "unknown error"
                for codec_name, cmd in attempts:
                    try:
                        res = subprocess.run(cmd, check=False, capture_output=True, text=True, creationflags=cflags)
                        if res.returncode == 0 and os.path.exists(out_path) and os.path.getsize(out_path) > 0:
                            shutil.rmtree(fdir, ignore_errors=True)
                            if wav_path and os.path.exists(wav_path):
                                try:
                                    os.remove(wav_path)
                                except OSError:
                                    pass
                            sz = os.path.getsize(out_path)
                            self.last_saved_path = out_path
                            self.last_saved_size = sz
                            self.status = f"Saved {os.path.basename(out_path)} ({fmt_size(sz)}) — Standby"
                            print(f"[STARFISH MIRROR] Saved MP4 ({codec_name}): {out_path} ({fmt_size(sz)})")
                            return
                        err_lines = (res.stderr or "").strip().splitlines()
                        last_err = err_lines[-1] if err_lines else f"exit code {res.returncode}"
                        print(f"[STARFISH MIRROR] {codec_name} encode failed: {last_err}")
                    except Exception as exc:
                        last_err = str(exc)
                        print(f"[STARFISH MIRROR] {codec_name} exception: {last_err}")
                if fdir:
                    shutil.rmtree(fdir, ignore_errors=True)
                sz = os.path.getsize(wav_path) if (wav_path and os.path.exists(wav_path)) else 0
                self.last_saved_path = wav_path or ""
                self.last_saved_size = sz
                self.status = f"Saved WAV ONLY ({fmt_size(sz)}) — MP4 failed: {last_err}"
                return
            if fdir:
                shutil.rmtree(fdir, ignore_errors=True)
            sz = os.path.getsize(wav_path) if (wav_path and os.path.exists(wav_path)) else 0
            self.last_saved_path = wav_path or ""
            self.last_saved_size = sz
            if not ffmpeg:
                self.status = f"Saved WAV ONLY ({fmt_size(sz)}) — run: pip install imageio-ffmpeg"
                print("[STARFISH MIRROR] ffmpeg not found! Video frames were discarded and only WAV audio was saved.")
                print("[STARFISH MIRROR] Fix (Windows): pip install imageio-ffmpeg   (or: winget install Gyan.FFmpeg)")
            else:
                self.status = f"Saved WAV ONLY ({fmt_size(sz)}) — 0 video frames captured"
                print("[STARFISH MIRROR] WARNING: 0 video frames were captured during take.")
        finally:
            with self.rec_lock:
                self.encoding = False

    def stop_recording(self, wait: bool = False) -> str:
        with self.rec_lock:
            if not self.recording:
                return ""
            self.recording = False
            self.encoding = True
            wf = self.rec_wav
            self.rec_wav = None
            wav_path = self.rec_wav_path
            out_path = self.rec_out_path
            fdir = self.rec_frames_dir
            fcnt = self.rec_frame_idx
            dur = max(0.2, time.monotonic() - self.rec_start_t)
            self.rec_frames_dir = None
            self.status = f"Encoding compact MP4 ({fcnt} frames)..."
        if wf is not None:
            try:
                wf.close()
            except Exception:
                pass
        if wait:
            self._encode_worker(wav_path, out_path, fdir, fcnt, dur)
            return self.last_saved_path
        t = threading.Thread(target=self._encode_worker, args=(wav_path, out_path, fdir, fcnt, dur), daemon=True)
        self._enc_thread = t
        t.start()
        return out_path or ""

    def discard_take(self) -> str:
        """Abort live recording OR delete the just-saved take and return cleanly to standby."""
        with self.rec_lock:
            if self.encoding:
                return "Encoding in progress..."
            if self.recording:
                self.recording = False
                wf = self.rec_wav
                self.rec_wav = None
                wav_path = self.rec_wav_path
                fdir = self.rec_frames_dir
                self.rec_frames_dir = None
                self.rec_frame_idx = 0
                self.rec_audio_frames = 0
                self.status = "Take discarded — Standby"
                mode = "abort"
            elif self.last_saved_path:
                wav_path = self.last_saved_path
                fdir = None
                self.last_saved_path = ""
                self.last_saved_size = 0
                mode = "delete"
            else:
                return "No take to discard"

        if mode == "abort":
            if wf is not None:
                try:
                    wf.close()
                except Exception:
                    pass
            if fdir:
                shutil.rmtree(fdir, ignore_errors=True)
            if wav_path and os.path.exists(wav_path):
                try:
                    os.remove(wav_path)
                except OSError:
                    pass
            return "Take discarded — Standby"

        fname = os.path.basename(wav_path)
        if wav_path and os.path.exists(wav_path):
            try:
                os.remove(wav_path)
            except OSError as exc:
                self.status = f"Could not delete {fname}: {exc}"
                return self.status
        self.status = f"Deleted {fname} — Standby"
        return self.status

    def _run(self):
        while not self.stop_evt.is_set():
            sock = None
            try:
                self.status = f"Connecting to {self.host}:{self.port}..."
                sock = socket.create_connection((self.host, self.port), timeout=3.0)
                sock.settimeout(3.0)
                sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                self.connected = True
                self.status = f"Connected: {self.host}:{self.port} — Standby"
                while not self.stop_evt.is_set():
                    hdr = recv_exact(sock, 16)
                    if hdr[:4] != MAGIC:
                        raise ConnectionError("Invalid stream header")
                    ptype, flags, _res, _seq_ms, plen = struct.unpack("<BBHII", hdr[4:16])
                    if plen > 2 * 1024 * 1024:
                        raise ConnectionError(f"Packet too large: {plen}")
                    payload = recv_exact(sock, plen) if plen > 0 else b""
                    if ptype == TYPE_HELLO:
                        try:
                            self.hello = json.loads(payload.decode("utf-8", "ignore"))
                        except Exception:
                            self.hello = {}
                    elif ptype == TYPE_CTRL:
                        try:
                            cobj = json.loads(payload.decode("utf-8", "ignore"))
                            if isinstance(cobj, dict):
                                with self.lock:
                                    self.ctrl = cobj
                                    self.ctrl_rx += 1
                                    self.dirty = True
                        except Exception:
                            pass
                    elif ptype in (TYPE_S1, TYPE_S2):
                        raw = decode_rle16(payload) if (flags & 1) else payload
                        if len(raw) == PX_COUNT * 2:
                            with self.lock:
                                if ptype == TYPE_S1:
                                    self.s1 = raw
                                else:
                                    self.s2 = raw
                                self.dirty = True
                                self.frames_rx += 1
                            if self.recording:
                                self._capture_rec_frame()
                    elif ptype == TYPE_AUDIO:
                        self.audio_bytes_rx += len(payload)
                        if self._sd_stream is not None:
                            for off in range(0, len(payload), 2048):
                                try:
                                    self._aud_q.put_nowait(payload[off:off + 2048])
                                except queue.Full:
                                    try:
                                        self._aud_q.get_nowait()
                                    except queue.Empty:
                                        pass
                        with self.rec_lock:
                            if self.recording and self.rec_wav is not None:
                                self.rec_wav.writeframesraw(payload)
                                self.rec_audio_frames += len(payload) // 4
                        if self.recording:
                            self._capture_rec_frame()
            except Exception as exc:
                self.connected = False
                if not self.stop_evt.is_set():
                    self.status = f"Reconnecting ({exc})..."
                    time.sleep(1.0)
            finally:
                if sock is not None:
                    try:
                        sock.close()
                    except Exception:
                        pass


def run_gui(client: StreamClient):
    import tkinter as tk

    root = tk.Tk()
    root.title("Starfish Maschine+ Live Mirror & Demo Recorder")
    root.configure(bg="#060b14")
    root.resizable(False, False)

    lbl = tk.Label(root, bg="#060b14", bd=0)
    lbl.pack(padx=10, pady=(10, 6))

    bar = tk.Frame(root, bg="#060b14")
    bar.pack(fill="x", padx=12, pady=(0, 10))

    status_var = tk.StringVar(value=client.status)
    status_lbl = tk.Label(bar, textvariable=status_var, fg="#cbd5e1", bg="#060b14", font=("Consolas", 10))
    status_lbl.pack(side="left")

    rec_btn = tk.Button(
        bar, text="OFFLINE", bg="#334155", fg="#e2e8f0",
        activebackground="#16a34a", activeforeground="#ffffff",
        relief="flat", padx=16, pady=6, font=("Consolas", 10, "bold"),
        disabledforeground="#94a3b8",
    )
    rec_btn.pack(side="right", padx=(6, 0))

    discard_btn = tk.Button(
        bar, text="DISCARD TAKE", bg="#1e293b", fg="#64748b",
        activebackground="#b91c1c", activeforeground="#ffffff",
        relief="flat", padx=12, pady=6, font=("Consolas", 10, "bold"),
        state="disabled", disabledforeground="#475569",
    )
    discard_btn.pack(side="right", padx=(6, 0))

    deck_var = tk.BooleanVar(value=client.show_deck)

    def on_deck_toggle():
        client.show_deck = bool(deck_var.get())
        with client.lock:
            client.dirty = True

    deck_chk = tk.Checkbutton(
        bar, text="Show M+ Deck", variable=deck_var, command=on_deck_toggle,
        bg="#060b14", fg="#cbd5e1", selectcolor="#1e293b",
        activebackground="#060b14", activeforeground="#ffffff",
        font=("Consolas", 9, "bold"), highlightthickness=0,
    )
    deck_chk.pack(side="right", padx=(0, 12))

    def on_rec_click():
        st = client.rec_state
        if st == "standby":
            client.start_recording(record_deck=client.show_deck)
        elif st == "recording":
            client.stop_recording(wait=False)

    def on_discard_click():
        msg = client.discard_take()
        status_var.set(msg)

    rec_btn.configure(command=on_rec_click)
    discard_btn.configure(command=on_discard_click)

    photo_ref = {"img": None}

    def tick():
        with client.lock:
            is_dirty = client.dirty
            client.dirty = False
        if is_dirty or photo_ref["img"] is None:
            ppm = client.render_current_ppm(use_deck=client.show_deck)
            img = tk.PhotoImage(data=ppm, format="PPM")
            photo_ref["img"] = img
            lbl.configure(image=img)

        st = client.rec_state
        if st == "recording":
            el = time.monotonic() - client.rec_start_t
            mm, ss = divmod(int(el), 60)
            pulse = (int(time.monotonic() * 2.4) & 1) == 0
            rec_btn.configure(
                text=f"■ ON AIR {mm:02d}:{ss:02d}",
                bg="#ef4444" if pulse else "#b91c1c",
                fg="#ffffff", state="normal",
            )
            discard_btn.configure(bg="#991b1b", fg="#fee2e2", state="normal", text="DISCARD TAKE")
            deck_chk.configure(state="disabled")
            status_var.set(f"ON AIR {mm:02d}:{ss:02d} | {client.rec_frame_idx} fr | {client.rec_audio_frames // 48000}s PCM")
        elif st == "encoding":
            rec_btn.configure(text="ENCODING...", bg="#d97706", fg="#ffffff", state="disabled")
            discard_btn.configure(bg="#1e293b", fg="#475569", state="disabled", text="DISCARD TAKE")
            deck_chk.configure(state="disabled")
            status_var.set(client.status)
        elif st == "standby":
            rec_btn.configure(text="● REC DEMO", bg="#15803d", fg="#ffffff", state="normal")
            deck_chk.configure(state="normal")
            if client.last_saved_path:
                discard_btn.configure(bg="#7f1d1d", fg="#fecaca", state="normal", text="DELETE TAKE")
            else:
                discard_btn.configure(bg="#1e293b", fg="#64748b", state="disabled", text="DISCARD TAKE")
            ctrl_tag = " + LEDs" if client.ctrl_rx > 0 else ""
            ff_tag = "" if client.ffmpeg_path else " | NO FFMPEG (WAV ONLY)"
            status_var.set(f"{client.status} | {client.frames_rx} fr | {client.audio_bytes_rx // 1024} KB{ctrl_tag}{ff_tag}")
        else:
            rec_btn.configure(text="OFFLINE", bg="#334155", fg="#94a3b8", state="disabled")
            deck_chk.configure(state="normal")
            if client.last_saved_path:
                discard_btn.configure(bg="#7f1d1d", fg="#fecaca", state="normal", text="DELETE TAKE")
            else:
                discard_btn.configure(bg="#1e293b", fg="#64748b", state="disabled", text="DISCARD TAKE")
            status_var.set(client.status)

        if not client.stop_evt.is_set():
            root.after(33, tick)

    def on_close():
        client.stop()
        root.destroy()

    root.protocol("WM_DELETE_WINDOW", on_close)
    root.after(33, tick)
    root.mainloop()


def main():
    ap = argparse.ArgumentParser(description="Starfish Maschine+ Live Deck Mirror & Demo Recorder")
    ap.add_argument("host", nargs="?", default="maschine-plus.local", help="Maschine+ hostname or IP")
    ap.add_argument("--port", type=int, default=47100, help="Starfish stream TCP port (default 47100)")
    ap.add_argument("--no-audio-monitor", action="store_true", help="Disable live PC audio playback")
    ap.add_argument("--no-deck", action="store_true", help="Show dual screens only (hide Maschine+ deck)")
    ap.add_argument("--record-secs", type=float, default=0.0, help="Headless capture mode for N seconds")
    ap.add_argument("--out", default="", help="Output MP4 path when using --record-secs")
    args = ap.parse_args()

    client = StreamClient(
        args.host,
        args.port,
        monitor_audio=not args.no_audio_monitor and args.record_secs <= 0,
        show_deck=not args.no_deck,
    )
    if client.ffmpeg_path:
        print(f"[STARFISH MIRROR] MP4 encoder ready: {client.ffmpeg_path}")
    else:
        print("[STARFISH MIRROR] WARNING: ffmpeg not found — recordings will be WAV ONLY (no video)!")
        print("[STARFISH MIRROR] To enable MP4 (video + audio), run:  pip install imageio-ffmpeg")
    client.start()
    try:
        if args.record_secs > 0:
            t0 = time.monotonic()
            while not client.connected and time.monotonic() - t0 < 5.0:
                time.sleep(0.05)
            if not client.connected:
                print(f"ERROR: Could not connect to {args.host}:{args.port}")
                sys.exit(1)
            out_p = client.start_recording(args.out or None, record_deck=not args.no_deck)
            print(f"Recording {args.record_secs:.1f}s -> {out_p} ...")
            time.sleep(args.record_secs)
            saved = client.stop_recording(wait=True)
            print(f"DONE: {saved} ({fmt_size(client.last_saved_size)}) | frames={client.frames_rx} | ctrl={client.ctrl_rx} | audio_bytes={client.audio_bytes_rx}")
        else:
            run_gui(client)
    finally:
        client.stop()


if __name__ == "__main__":
    main()
