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

# Full hardware deck canvas dimensions (even width/height for H.264 yuv420p)
DECK_W, DECK_H = 1040, 668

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
    """High-craft pure-Python RGB24 software renderer for a Maschine+ inspired hardware deck."""

    def __init__(self):
        self.w = DECK_W
        self.h = DECK_H
        self._base = bytearray(DECK_W * DECK_H * 3)
        self._build_static_chassis()
        self._work = bytearray(self._base)
        self._cache_s1 = None
        self._cache_r1 = b""
        self._cache_s2 = None
        self._cache_r2 = b""
        self._render_lock = threading.Lock()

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

    def _fill_bevel_rect(self, buf, x, y, w, h, fill, border, inner_hi=None, shadow=None, radius=2):
        if shadow is not None:
            self._fill_rrect(buf, x + 1, y + 2, w, h, radius, shadow)
        self._fill_rrect(buf, x, y, w, h, radius, border)
        if w > 2 and h > 2:
            self._fill_rrect(buf, x + 1, y + 1, w - 2, h - 2, max(0, radius - 1), fill)
        if inner_hi and w > 8 and h > 6:
            self._fill_rect(buf, x + 3, y + 2, w - 6, 1, inner_hi)

    def _draw_glow_rect(self, buf, x, y, w, h, rgb, spread=2):
        halo = _mix_rgb((14, 17, 23), rgb, 0.28)
        self._stroke_rect(buf, x - spread, y - spread, w + spread * 2, h + spread * 2, halo, t=1)
        if spread >= 2:
            halo2 = _mix_rgb((14, 17, 23), rgb, 0.52)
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

    def _draw_arc(self, buf, cx, cy, r, start_deg, end_deg, rgb, thickness=3):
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

    def _build_static_chassis(self):
        b = self._base
        # Outer desk vignette backdrop + chamfered brushed dark aluminum Maschine+ body
        self._fill_rect(b, 0, 0, DECK_W, DECK_H, (8, 10, 14))
        self._fill_rrect(b, 6, 6, DECK_W - 12, DECK_H - 12, 10, (12, 14, 19))
        self._fill_rrect(b, 8, 8, DECK_W - 16, DECK_H - 16, 9, (22, 26, 33))
        # Subtle brushed-aluminum horizontal sheen lines across chassis
        for ry in range(12, DECK_H - 12, 3):
            shade = 24 if (ry % 6 == 0) else 20
            self._fill_rect(b, 12, ry, DECK_W - 24, 1, (shade, shade + 4, shade + 10))
        # Top/bottom chamfer highlights (realistic anodized aluminum rim)
        self._fill_rect(b, 18, 8, DECK_W - 36, 2, (58, 66, 82))
        self._fill_rect(b, 18, 10, DECK_W - 36, 1, (38, 44, 56))
        self._fill_rect(b, 18, DECK_H - 10, DECK_W - 36, 2, (9, 11, 16))
        self._fill_rect(b, 8, 18, 2, DECK_H - 36, (42, 49, 62))
        self._fill_rect(b, DECK_W - 10, 18, 2, DECK_H - 36, (10, 12, 18))

        # 4 tiny recessed hex screws in outer chassis corners
        for sx, sy in ((19, 19), (DECK_W - 20, 19), (19, DECK_H - 20), (DECK_W - 20, DECK_H - 20)):
            self._fill_circle(b, sx, sy, 4, (14, 17, 22))
            self._fill_circle(b, sx, sy, 2, (48, 56, 68))

        # Glossy black recessed dual OLED display bezel bay
        self._fill_rrect(b, 20, 48, 1000, 290, 6, (4, 5, 8))
        self._stroke_rect(b, 20, 48, 1000, 290, (44, 52, 66), t=1)
        # Subtle top glass edge highlight across the dual display bezel
        self._fill_rect(b, 26, 49, 988, 1, (68, 78, 96))
        # Screen 1 & Screen 2 inner frames & dark mullion divider
        self._stroke_rect(b, 31, 56, 482, 274, (28, 34, 46), t=1)
        self._stroke_rect(b, 527, 56, 482, 274, (28, 34, 46), t=1)
        self._fill_rect(b, 514, 54, 12, 278, (10, 12, 16))
        self._fill_rect(b, 519, 60, 2, 266, (28, 34, 44))
        # Tiny "M+" mark in center gap between top buttons, and "MASCHINE+" between K4 & K5 encoders
        self._draw_text(b, DECK_W // 2, 32, "M+", (112, 124, 142), scale=1)

        # Lower brushed encoder deck recess
        self._fill_rrect(b, 22, 344, 996, 56, 5, (14, 17, 23))
        self._stroke_rect(b, 22, 344, 996, 56, (34, 40, 52), t=1)
        # Subtle radial tick dot guide marks around each of the 8 encoders
        for i in range(8):
            kx = (92 + i * 120) if i < 4 else (588 + (i - 4) * 120)
            ky = 372
            for step in range(11):
                ang = math.radians(135 + 270 * (step / 10.0))
                tx = int(round(kx + math.cos(ang) * 23))
                ty = int(round(ky + math.sin(ang) * 23))
                self._fill_rect(b, tx, ty, 2, 2, (58, 68, 84))
        self._draw_text(b, DECK_W // 2, 372, "MASCHINE+", (98, 112, 134), scale=1)

        # Main lower control surface bay
        self._fill_rrect(b, 22, 406, 996, 246, 6, (15, 18, 24))
        self._stroke_rect(b, 22, 406, 996, 246, (34, 41, 54), t=1)
        # Crisp anodized section dividers
        for vx in (372, 480, 588):
            self._fill_rect(b, vx, 416, 2, 226, (26, 32, 42))
            self._fill_rect(b, vx + 2, 416, 1, 226, (10, 12, 17))

        # Section headers etched into chassis
        self._draw_text(b, 198, 414, "UTILITY / GROUPS / TRANSPORT", (78, 90, 110), scale=1)
        self._draw_text(b, 426, 414, "TRACK / DRUMS", (78, 90, 110), scale=1)
        self._draw_text(b, 534, 414, "MODE", (78, 90, 110), scale=1)
        self._draw_text(b, 800, 414, "RGB PERFORMANCE PADS", (78, 90, 110), scale=1)

        # Smart Strip recessed matte channel
        self._fill_bevel_rect(b, 32, 566, 328, 26, (5, 7, 10), (48, 56, 70), radius=4)
        self._fill_rect(b, 38, 571, 316, 16, (10, 13, 18))

        # Sculpted metallic 4D directional push encoder base
        self._fill_circle(b, 176, 464, 24, (10, 12, 17))
        self._fill_circle(b, 176, 463, 22, (62, 70, 84))
        self._fill_circle(b, 176, 463, 19, (22, 26, 33))
        self._fill_circle(b, 176, 463, 14, (40, 47, 58))
        self._fill_circle(b, 176, 463, 11, (26, 30, 38))
        self._draw_text(b, 176, 463, "4D", (166, 182, 204), scale=1)
        for dx, dy in ((0, -25), (0, 24), (-25, 0), (24, 0)):
            self._fill_rect(b, 175 + dx, 462 + dy, 3, 3, (94, 110, 134))

        # Tiny Starfish M+ emblem etching beside 4D encoder
        self._draw_text(b, 86, 456, "STARFISH", (102, 120, 148), scale=1)
        self._draw_text(b, 86, 466, "HARDWARE MIRROR", (62, 74, 92), scale=1)

    def _draw_button(self, buf, x, y, w, h, label, packed_val, scale=1, force_lbl_rgb=None, radius=2):
        fill, border, br = _led_rgb(packed_val)
        if br >= 2:
            self._draw_glow_rect(buf, x, y, w, h, fill, spread=2)
        inner_hi = _mix_rgb(fill, (255, 255, 255), 0.30) if br == 2 else (44, 52, 66) if br == 0 else None
        self._fill_bevel_rect(buf, x, y, w, h, fill, border, inner_hi, shadow=(8, 10, 14), radius=radius)
        if force_lbl_rgb is not None:
            lcol = force_lbl_rgb
        elif br == 2:
            lum = fill[0] * 0.299 + fill[1] * 0.587 + fill[2] * 0.114
            lcol = (12, 16, 22) if lum > 152 else (248, 250, 255)
        elif br == 1:
            lcol = (212, 224, 242)
        else:
            lcol = (122, 136, 158)
        self._draw_text(buf, x + w // 2, y + h // 2, label, lcol, scale=scale)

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

        # 1. Top 8 tactile display buttons aligned precisely over Screen 1 & Screen 2
        if sample:
            top_labels = ("PLUGIN", "GRANUL", "RESMP", "SAMPLE", "-", "-", "-", "-")
        elif ideas:
            top_labels = ("T1 BAS", "T2 SUB", "T3 CHD", "T4 PAD", "T5 ARP", "T6 MEL", "T7 LD", "T8 FX")
        elif autojam:
            top_labels = ("-", "-", "-", "-", "-", "-", "-", "RND")
        else:
            top_labels = ("HOME", "SEL", "ENV", "FX", "LFO", "EDIT", "GLO", "SEQ")
        for i in range(8):
            bx = (32 + i * 120) if i < 4 else (528 + (i - 4) * 120)
            self._draw_button(buf, bx + 4, 21, 112, 22, top_labels[i], btns.get(f"B{i+1}", 0), radius=3)

        # 2. Blit dual 480x272 RGB565 screens with RGB24 caching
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
        s1_off_x = 32 * 3
        s2_off_x = 528 * 3
        for y in range(H):
            so = y * row_b
            do = (57 + y) * stride
            buf[do + s1_off_x:do + s1_off_x + row_b] = r1[so:so + row_b]
            buf[do + s2_off_x:do + s2_off_x + row_b] = r2[so:so + row_b]

        # 3. 8 Machined Aluminum Rotary Encoders with LED collar arcs
        for i in range(8):
            kx = (92 + i * 120) if i < 4 else (588 + (i - 4) * 120)
            ky = 372
            pct = max(0, min(100, int(knobs[i] if i < len(knobs) else 50)))
            self._draw_arc(buf, kx, ky, 19, 135, 405, (38, 46, 58), thickness=3)
            arc_col = (46, 220, 255) if i < 4 else (255, 168, 52)
            if pct > 0:
                self._draw_arc(buf, kx, ky, 19, 135, 135 + 270 * (pct / 100.0), arc_col, thickness=3)
            self._fill_circle(buf, kx, ky + 1, 15, (8, 10, 14))
            self._fill_circle(buf, kx, ky, 14, (64, 72, 86))
            self._fill_circle(buf, kx, ky, 12, (24, 28, 36))
            self._fill_circle(buf, kx, ky, 9, (34, 40, 50))
            ang = math.radians(135 + 270 * (pct / 100.0))
            ix = kx + math.cos(ang) * 11
            iy = ky + math.sin(ang) * 11
            self._draw_line(buf, kx + math.cos(ang) * 4, ky + math.sin(ang) * 4, ix, iy, arc_col, thick=2)
            self._draw_text(buf, kx + 29, ky + 1, f"{pct}", (142, 158, 182), scale=1, align="left")

        # 4. Left Zone — Utility row
        util_btns = (
            ("SV", "SAVE"), ("FL", "FILE"), ("VL", "VOL"),
            ("TM", "BPM"), ("SW", "SWING"), ("LK", "LOCK"),
        )
        for i, (k, lbl) in enumerate(util_btns):
            self._draw_button(buf, 32 + i * 55, 422, 50, 20, lbl, btns.get(k, 0))

        # Left Zone — Octave arrows, Fix, Mix, ARP & link status LED
        self._draw_button(buf, 210, 452, 30, 22, "<", btns.get("LT", 0))
        self._draw_button(buf, 244, 452, 30, 22, ">", btns.get("RT", 0))
        self._draw_button(buf, 282, 452, 38, 22, "FIX", btns.get("FV", 0))
        self._draw_button(buf, 324, 452, 36, 22, "MIX", btns.get("MX", 0))
        self._draw_button(buf, 32, 474, 54, 18, "ARP", btns.get("NR", 0))
        dot_col = (48, 228, 110) if connected else (100, 116, 139)
        self._fill_circle(buf, 100, 483, 4, dot_col)
        self._draw_text(buf, 109, 483, "LINK" if connected else "WAIT", dot_col, scale=1, align="left")

        # Left Zone — Group A..G buttons (includes Sample / Group G!)
        grp_labels = ("A", "B", "C", "D", "E", "F", "G")
        for i, gl in enumerate(grp_labels):
            gk = f"G{gl}"
            gw = 43
            gx = 32 + i * 47
            self._draw_button(buf, gx, 498, gw, 26, gl if i < 4 else ("PAD" if i == 4 else ("IDEA" if i == 5 else "SMP")), btns.get(gk, 0))

        # Left Zone — Smart Strip mode buttons
        sm_btns = (("PI", "PITCH"), ("MO", "MOD"), ("PF", "PERFORM"), ("NT", "NOTES"))
        for i, (k, lbl) in enumerate(sm_btns):
            self._draw_button(buf, 32 + i * 82, 532, 78, 24, lbl, btns.get(k, 0))

        # Left Zone — 25-LED Smart Strip bar
        n_led = 25
        seg_w = 12
        sx0 = 38
        for i in range(n_led):
            sv = strip[i] if i < len(strip) else 0
            sfill, _sb, sbr = _led_rgb(sv, off_rgb=(16, 20, 26))
            lx = sx0 + i * 12.6
            self._fill_rect(buf, int(lx), 572, seg_w - 2, 14, sfill)
            if sbr == 2:
                self._fill_rect(buf, int(lx) + 2, 576, seg_w - 6, 6, _mix_rgb(sfill, (255, 255, 255), 0.42))

        # Left Zone — Tactile Transport row
        tr_btns = (
            ("PL", "PLAY", 68),
            ("RC", "ARM" if (armed and not recording) else "REC", 62),
            ("SP", "STOP", 62),
            ("ER", "ERASE", 62),
            ("SH", "SHIFT", 62),
        )
        tx = 32
        for k, lbl, tw in tr_btns:
            self._draw_button(buf, tx, 602, tw, 38, lbl, btns.get(k, 0), radius=3)
            tx += tw + 3

        # 5. Vertical 8-button column (SCENE..MUTE)
        v_labels = ("SCENE", "PAT", "EVENTS", "VAR", "DUP", "SELECT", "SOLO", "MUTE")
        for i in range(8):
            vy = 422 + i * 28
            self._draw_button(buf, 382, vy, 88, 24, v_labels[i], btns.get(f"V{i}", 0))

        # 6. Play-Mode Column (PAD / KEYS / CHORD / STEP)
        mode_btns = (("PM", "PAD"), ("KB", "KEYS"), ("CH", "CHORD"), ("ST", "STEP"))
        for i, (k, lbl) in enumerate(mode_btns):
            my = 426 + i * 54
            self._draw_button(buf, 490, my, 88, 44, lbl, btns.get(k, 0), scale=2, radius=3)

        # 7. Authentic 4x4 RGB Velocity Pad Grid with drop shadows, bevels, and LED glow
        pw, ph = 98, 51
        pgap = 6
        px0, py0 = 600, 422
        for row in range(4):
            for col in range(4):
                pnum = (3 - row) * 4 + col  # 0=bottom-left Pad 1, 15=top-right Pad 16
                pv = pads[pnum] if pnum < len(pads) else 0
                fill, border, br, held = _pad_rgb(pv)
                px = px0 + col * (pw + pgap)
                py = py0 + row * (ph + pgap)
                if br >= 2:
                    self._draw_glow_rect(buf, px, py, pw, ph, fill, spread=2)
                if held:
                    self._fill_rrect(buf, px, py, pw, ph, 4, (8, 10, 14))
                    self._fill_bevel_rect(buf, px + 1, py + 2, pw - 2, ph - 2, fill, border, (255, 255, 255), radius=3)
                else:
                    hi = _mix_rgb(fill, (255, 255, 255), 0.34) if br == 2 else (60, 68, 82)
                    self._fill_bevel_rect(buf, px, py, pw, ph, fill, border, hi, shadow=(8, 10, 14), radius=4)
                    if br == 2:
                        self._stroke_rect(buf, px + 2, py + 2, pw - 4, ph - 4, _mix_rgb(fill, (255, 255, 255), 0.32))
                lum = fill[0] * 0.299 + fill[1] * 0.587 + fill[2] * 0.114
                num_col = (18, 22, 28) if lum > 155 else (196, 212, 232) if br >= 1 else (92, 104, 124)
                self._draw_text(buf, px + 9, py + 10, str(pnum + 1), num_col, scale=1, align="left")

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
