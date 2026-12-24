#!/usr/bin/env python3
"""STARFISH on Maschine+ — High-resolution dual 480x272 framebuffer synth + 8-track drum runner.

Reuses NI's /usr/bin/ni-maschine-plus-demo for verified USB HID, LEDs, and dual 480x272
XRGB32 framebuffers (with automatic /dev/fb1 fallback if Screen 2 is unavailable), paired
with libstarfish_dsp.so (C99 ALSA polyphonic synth + 8-track drum engine).

Highlights:
- Full sub-page cycling on ALL top buttons: FX (1/3) SEL (1/2) ENV (1/2) LFO (1/3)
  EDIT (1/3) GLO (1/4) ARP (1/3) SEQ (1/4) + PAD_MODE=HOME (1/3) + KEYBOARD=SAVE.
- True deep-obsidian XRGB32 palette (0xFF alpha) engineered for crisp Maschine+ LCD contrast.
- Full animated FX visualizers restored:
    FX 1/3: Shimmer orbital particles, drifting Cloud waves, Delay ping-pong ripples, Reverb halo
    FX 2/3: Animated 10-tap ping-pong delay echo comb + live tanh Saturation transfer curve
    FX 3/3: Smooth animated 16-step Trance Gate with BPM playhead + smooth curve overlay
- Smooth filled gradient Filter & Envelope curves, multi-harmonic LFO & swarm ribbons,
  engine-specific unison oscilloscope, 6 randomized mascot boot scenes + matching Screen 2
  boot stage, and high-res music-reactive harmonic kaleidoscope stage with 10 palettes.
- Safe FILE hold (1.5s with live countdown bar) + clean shutdown clearing both screens.
"""
import argparse
import ctypes
import fcntl
import importlib.machinery
import importlib.util
import json
import math
import mmap
import os
import queue
import random
import signal
import struct
import sys
import threading
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.environ.get("NI_DEMO", "/usr/bin/ni-maschine-plus-demo")
W, H = 480, 272
KNOB_COUNTS_PER_DETENT = float(os.environ.get("MP_KNOB_COUNTS", "12"))
KNOB_ACCEL_REF = float(os.environ.get("MP_KNOB_REF", "500"))
KNOB_ACCEL_MAX = float(os.environ.get("MP_KNOB_MAX", "4"))
FILE_HOLD_SECS = 1.5
BOOT_SPLASH_SECS = 3.2

# Parameter indices matching native/starfish_dsp.c
P_OSC_WAVE, P_UNISON, P_DETUNE, P_PW = 0, 1, 2, 3
P_SUB_LVL, P_NOISE_LVL = 4, 5
P_F1_CUTOFF, P_F1_RES, P_F1_TYPE = 6, 7, 8
P_F2_CUTOFF, P_F2_RES, P_F2_TYPE = 9, 10, 11
P_F_ROUTE, P_F_ENV_AMT = 12, 13
P_ATK, P_DEC, P_SUS, P_REL = 14, 15, 16, 17
P_F_ATK, P_F_DEC, P_F_SUS, P_F_REL = 18, 19, 20, 21
P_LFO_RATE, P_LFO_DEPTH = 22, 23
P_DELAY_MIX, P_DELAY_TIME, P_REVERB, P_DRIVE = 24, 25, 26, 27
P_SYNTH_LVL, P_DRUM_LVL, P_DRUM_KIT, P_BPM = 28, 29, 30, 31

PAGES = ["FX", "SEL", "ENV", "LFO", "EDIT", "GLO", "ARP", "SEQ"]
PAGE_COLORS = {
    "HOME": (34, 211, 238),
    "FX":   (192, 132, 252),
    "SEL":  (56, 189, 248),
    "ENV":  (52, 211, 153),
    "LFO":  (251, 191, 36),
    "EDIT": (244, 114, 182),
    "GLO":  (125, 211, 252),
    "ARP":  (96, 165, 250),
    "SEQ":  (245, 158, 11),
    "SAVE": (251, 191, 36),
}
DEFAULT_PAGE_SUBS = {
    "HOME": ["PATCH PERF", "PATCH STAGE", "GLOBAL MIX"],
    "FX":   ["FX RACK", "DLY & SAT", "TRANCE GATE"],
    "SEL":  ["FILTER ARCH", "FILTER MOD"],
    "ENV":  ["AMP ENV", "FILTER ENV"],
    "LFO":  ["LFO 1 MATRIX", "LFO 2 MATRIX", "SWARM & DET"],
    "EDIT": ["OSC & UNI", "SUB & NOI", "SYNC & DRV"],
    "GLO":  ["SCALE & TEMPO", "UI & VOICE", "RANDOM", "MIDI & BT I/O"],
    "ARP":  ["ARP SETUP", "ARP GROOVE", "PROGRESSIONS"],
    "SEQ":  ["DRUM VOX", "EUCLID & GRV", "DRUM LOOP", "SIDECHAIN"],
    "SAVE": ["USER BANK X"],
}
DRUM_COLORS = [
    (244, 63, 94),   # BD
    (251, 146, 60),  # SD
    (250, 204, 21),  # CH
    (163, 230, 53),  # OH
    (52, 211, 153),  # CP
    (56, 189, 248),  # TM
    (129, 140, 248), # RD
    (232, 121, 249), # RS
]
FILTER_NAMES = ["LP", "BP", "HP", "NOTCH"]
ROUTE_NAMES = ["PAR", "SER", "DUAL"]
SCALE_NAMES = ["CHROM", "MAJOR", "MINOR", "DORIAN", "PENTA", "PHRYG"]
ROOT_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
VOICE_MODES = ["POLY", "MONO", "LEGATO"]
GATE_SHAPES = ["OFF", "TRNC 1", "TRNC 2", "PUMP", "STUT", "SWEEP"]
GATE_RATES = ["1/8", "1/16", "1/16T", "1/32"]
ARP_MODES = ["OFF", "UP", "DOWN", "UP/DN", "RAND", "CHORD"]
ARP_RATES = ["1/4", "1/8", "1/8T", "1/16", "1/32"]
PROG_NAMES = ["I-V-vi-IV", "vi-IV-I-V", "i-VI-III-VII", "ii-V-I-vi", "I-iii-vi-IV", "i-iv-v-i"]
THEME_NAMES = ["OCEAN", "NEON", "AMBER", "MONO"]
STYLE_NAMES = ["ALL", "PAD", "LEAD", "BASS", "PLUCK", "ARP"]
MASCOT_TITLES = [
    "BEACH CHILLIN", "MOON EXPLORER", "SUB CAPTAIN",
    "CAMPFIRE JAM", "ROCKET SKATER", "STARFISH CHEF",
]
WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26]

BUTTON_TO_PAGE = {
    "BUTTON_1": "FX", "BUTTON_2": "SEL", "BUTTON_3": "ENV", "BUTTON_4": "LFO",
    "BUTTON_5": "EDIT", "BUTTON_6": "GLO", "BUTTON_7": "ARP", "BUTTON_8": "SEQ",
}

FONT = {
    "A": [0x0E,0x11,0x11,0x1F,0x11,0x11,0x11], "B": [0x1E,0x11,0x11,0x1E,0x11,0x11,0x1E],
    "C": [0x0E,0x11,0x10,0x10,0x10,0x11,0x0E], "D": [0x1C,0x12,0x11,0x11,0x11,0x12,0x1C],
    "E": [0x1F,0x10,0x10,0x1E,0x10,0x10,0x1F], "F": [0x1F,0x10,0x10,0x1E,0x10,0x10,0x10],
    "G": [0x0E,0x11,0x10,0x17,0x11,0x11,0x0F], "H": [0x11,0x11,0x11,0x1F,0x11,0x11,0x11],
    "I": [0x0E,0x04,0x04,0x04,0x04,0x04,0x0E], "J": [0x07,0x02,0x02,0x02,0x12,0x12,0x0C],
    "K": [0x11,0x12,0x14,0x18,0x14,0x12,0x11], "L": [0x10,0x10,0x10,0x10,0x10,0x10,0x1F],
    "M": [0x11,0x1B,0x15,0x15,0x11,0x11,0x11], "N": [0x11,0x19,0x15,0x13,0x11,0x11,0x11],
    "O": [0x0E,0x11,0x11,0x11,0x11,0x11,0x0E], "P": [0x1E,0x11,0x11,0x1E,0x10,0x10,0x10],
    "Q": [0x0E,0x11,0x11,0x11,0x15,0x12,0x0D], "R": [0x1E,0x11,0x11,0x1E,0x14,0x12,0x11],
    "S": [0x0F,0x10,0x10,0x0E,0x01,0x01,0x1E], "T": [0x1F,0x04,0x04,0x04,0x04,0x04,0x04],
    "U": [0x11,0x11,0x11,0x11,0x11,0x11,0x0E], "V": [0x11,0x11,0x11,0x11,0x11,0x0A,0x04],
    "W": [0x11,0x11,0x11,0x15,0x15,0x1B,0x11], "X": [0x11,0x11,0x0A,0x04,0x0A,0x11,0x11],
    "Y": [0x11,0x11,0x0A,0x04,0x04,0x04,0x04], "Z": [0x1F,0x01,0x02,0x04,0x08,0x10,0x1F],
    "0": [0x0E,0x11,0x13,0x15,0x19,0x11,0x0E], "1": [0x04,0x0C,0x04,0x04,0x04,0x04,0x0E],
    "2": [0x0E,0x11,0x01,0x06,0x08,0x10,0x1F], "3": [0x1F,0x02,0x04,0x06,0x01,0x11,0x0E],
    "4": [0x02,0x06,0x0A,0x12,0x1F,0x02,0x02], "5": [0x1F,0x10,0x1E,0x01,0x01,0x11,0x0E],
    "6": [0x06,0x08,0x10,0x1E,0x11,0x11,0x0E], "7": [0x1F,0x01,0x02,0x04,0x08,0x08,0x08],
    "8": [0x0E,0x11,0x11,0x0E,0x11,0x11,0x0E], "9": [0x0E,0x11,0x11,0x0F,0x01,0x02,0x0C],
    ":": [0x00,0x04,0x04,0x00,0x04,0x04,0x00], ".": [0x00,0x00,0x00,0x00,0x00,0x0C,0x0C],
    "-": [0x00,0x00,0x00,0x1F,0x00,0x00,0x00], "+": [0x00,0x04,0x04,0x1F,0x04,0x04,0x00],
    "/": [0x01,0x01,0x02,0x04,0x08,0x10,0x10], "%": [0x18,0x19,0x02,0x04,0x08,0x13,0x03],
    " ": [0x00,0x00,0x00,0x00,0x00,0x00,0x00], "!": [0x04,0x04,0x04,0x04,0x04,0x00,0x04],
    "(": [0x02,0x04,0x08,0x08,0x08,0x04,0x02], ")": [0x08,0x04,0x02,0x02,0x02,0x04,0x08],
    "|": [0x04,0x04,0x04,0x04,0x04,0x04,0x04], ">": [0x10,0x08,0x04,0x02,0x04,0x08,0x10],
    "#": [0x0A,0x0A,0x1F,0x0A,0x1F,0x0A,0x0A], "'": [0x04,0x04,0x08,0x00,0x00,0x00,0x00],
    "&": [0x0C,0x12,0x14,0x08,0x15,0x12,0x0D], ",": [0x00,0x00,0x00,0x00,0x04,0x04,0x08],
}

# Deep obsidian color theme for crisp high-contrast Maschine+ IPS LCD output
BG_MAIN = 0xFF010308
BG_CARD = 0xFF060C16
BG_CARD_ALT = 0xFF0A1220
BG_TRACK = 0xFF111E30
BORDER_DIM = 0xFF1B3048
TEXT_PRI = 0xFFF8FAFC
TEXT_SEC = 0xFF94A3B8


def rgb(r, g, b):
    return 0xFF000000 | (int(max(0, min(255, r))) << 16) | (int(max(0, min(255, g))) << 8) | int(max(0, min(255, b)))


def c_tuple(col):
    return ((col >> 16) & 0xFF, (col >> 8) & 0xFF, col & 0xFF)


def lerp_rgb(c1, c2, t):
    t = max(0.0, min(1.0, t))
    return (
        int(c1[0] + (c2[0] - c1[0]) * t),
        int(c1[1] + (c2[1] - c1[1]) * t),
        int(c1[2] + (c2[2] - c1[2]) * t),
    )


def dim_col(col, frac):
    r, g, b = c_tuple(col)
    return rgb(r * frac, g * frac, b * frac)


def hue_rotate(c, deg):
    if not deg:
        return c
    rad = math.radians(deg)
    cos_a, sin_a = math.cos(rad), math.sin(rad)
    r, g, b = c[0] / 255.0, c[1] / 255.0, c[2] / 255.0
    nr = (0.299 + 0.701 * cos_a + 0.168 * sin_a) * r + (0.587 - 0.587 * cos_a + 0.330 * sin_a) * g + (0.114 - 0.114 * cos_a - 0.497 * sin_a) * b
    ng = (0.299 - 0.299 * cos_a - 0.328 * sin_a) * r + (0.587 + 0.413 * cos_a + 0.035 * sin_a) * g + (0.114 - 0.114 * cos_a + 0.292 * sin_a) * b
    nb = (0.299 - 0.300 * cos_a + 1.250 * sin_a) * r + (0.587 - 0.588 * cos_a - 1.050 * sin_a) * g + (0.114 + 0.886 * cos_a - 0.203 * sin_a) * b
    return (int(max(0, min(255, nr * 255))), int(max(0, min(255, ng * 255))), int(max(0, min(255, nb * 255))))


def hex_to_rgb(hx, fallback=(34, 211, 238)):
    try:
        hx = hx.lstrip("#")
        return (int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16))
    except Exception:
        return fallback


class RawLinuxFB:
    """Direct /dev/fbX fallback in case NI's Framebuffer('right') cannot be opened."""
    def __init__(self, path="/dev/fb1", name="raw_right"):
        self.path = path
        self.name = name
        self.fd = os.open(path, os.O_RDWR)
        # FBIOGET_FSCREENINFO = 0x4602, FBIOGET_VSCREENINFO = 0x4600
        finfo = bytearray(80)
        vinfo = bytearray(160)
        fcntl.ioctl(self.fd, 0x4602, finfo, True)
        fcntl.ioctl(self.fd, 0x4600, vinfo, True)
        self.width = struct.unpack_from("<I", vinfo, 0)[0] or W
        self.height = struct.unpack_from("<I", vinfo, 4)[0] or H
        self.fb_stride = struct.unpack_from("<I", finfo, 48)[0] or (self.width * 4)
        self.fb_x = 0
        self.fb_y = 0
        map_len = max(self.fb_stride * self.height, W * H * 4)
        self.mm = mmap.mmap(self.fd, map_len, mmap.MAP_SHARED, mmap.PROT_WRITE | mmap.PROT_READ)

    def flush(self):
        try:
            # Trigger pan/sync gently if supported
            vinfo = bytearray(160)
            fcntl.ioctl(self.fd, 0x4600, vinfo, True)
            fcntl.ioctl(self.fd, 0x4606, vinfo, False)
        except OSError:
            pass

    def close(self):
        try:
            self.mm.close()
        finally:
            os.close(self.fd)


class Canvas:
    """Fast high-resolution 480x272 XRGB32 (0xFF alpha) software framebuffer."""
    def __init__(self, w=W, h=H):
        self.w = w
        self.h = h
        self.stride = w * 4
        self.buf = bytearray(w * h * 4)

    def clear(self, color=BG_MAIN):
        px = struct.pack("<I", 0xFF000000 | color)
        self.buf[:] = px * (self.w * self.h)

    def px(self, x, y, color):
        ix, iy = int(x), int(y)
        if 0 <= ix < self.w and 0 <= iy < self.h:
            off = iy * self.stride + ix * 4
            self.buf[off:off + 4] = struct.pack("<I", 0xFF000000 | color)

    def px_add(self, x, y, r, g, b, alpha=1.0):
        ix, iy = int(x), int(y)
        if 0 <= ix < self.w and 0 <= iy < self.h:
            off = iy * self.stride + ix * 4
            nb = min(255, int(self.buf[off] + b * alpha))
            ng = min(255, int(self.buf[off + 1] + g * alpha))
            nr = min(255, int(self.buf[off + 2] + r * alpha))
            self.buf[off] = nb
            self.buf[off + 1] = ng
            self.buf[off + 2] = nr
            self.buf[off + 3] = 255

    def px_blend(self, x, y, r, g, b, alpha):
        ix, iy = int(x), int(y)
        if 0 <= ix < self.w and 0 <= iy < self.h:
            a = max(0.0, min(1.0, alpha))
            inv = 1.0 - a
            off = iy * self.stride + ix * 4
            self.buf[off] = int(self.buf[off] * inv + b * a)
            self.buf[off + 1] = int(self.buf[off + 1] * inv + g * a)
            self.buf[off + 2] = int(self.buf[off + 2] * inv + r * a)
            self.buf[off + 3] = 255

    def rect(self, x, y, w, h, color):
        x0 = max(0, int(x))
        y0 = max(0, int(y))
        x1 = min(self.w, int(x + w))
        y1 = min(self.h, int(y + h))
        if x1 <= x0 or y1 <= y0:
            return
        row = struct.pack("<I", 0xFF000000 | color) * (x1 - x0)
        rw = len(row)
        off = y0 * self.stride + x0 * 4
        for _ in range(y1 - y0):
            self.buf[off:off + rw] = row
            off += self.stride

    def rect_blend(self, x, y, w, h, color, alpha=0.5):
        x0 = max(0, int(x))
        y0 = max(0, int(y))
        x1 = min(self.w, int(x + w))
        y1 = min(self.h, int(y + h))
        if x1 <= x0 or y1 <= y0:
            return
        r, g, b = c_tuple(color)
        a = max(0.0, min(1.0, alpha))
        inv = 1.0 - a
        ra, ga, ba = int(r * a), int(g * a), int(b * a)
        for yy in range(y0, y1):
            off = yy * self.stride + x0 * 4
            for _ in range(x1 - x0):
                self.buf[off] = min(255, int(self.buf[off] * inv) + ba)
                self.buf[off + 1] = min(255, int(self.buf[off + 1] * inv) + ga)
                self.buf[off + 2] = min(255, int(self.buf[off + 2] * inv) + ra)
                self.buf[off + 3] = 255
                off += 4

    def rrect(self, x, y, w, h, color, r=4):
        """Crisp rounded-corner filled rectangle."""
        x, y, w, h = int(x), int(y), int(w), int(h)
        if w <= 0 or h <= 0:
            return
        r = max(0, min(r, w // 2, h // 2))
        if r <= 0:
            self.rect(x, y, w, h, color)
            return
        self.rect(x, y + r, w, h - 2 * r, color)
        for dy in range(r):
            inset = r - int(math.sqrt(max(0, r * r - (r - dy - 0.5) ** 2)))
            self.rect(x + inset, y + dy, w - 2 * inset, 1, color)
            self.rect(x + inset, y + h - 1 - dy, w - 2 * inset, 1, color)

    def vgrad(self, x, y, w, h, c_top, c_bot, step=1):
        x0 = max(0, int(x))
        x1 = min(self.w, int(x + w))
        y0 = max(0, int(y))
        y1 = min(self.h, int(y + h))
        span = max(1, y1 - y0)
        rw = x1 - x0
        if rw <= 0 or span <= 0:
            return
        for yy in range(y0, y1, step):
            col = rgb(*lerp_rgb(c_top, c_bot, (yy - y0) / span))
            row = struct.pack("<I", col) * rw
            rlen = len(row)
            for sy in range(min(step, y1 - yy)):
                off = (yy + sy) * self.stride + x0 * 4
                self.buf[off:off + rlen] = row

    def fill_circle(self, cx, cy, r, color):
        cx, cy, r = int(cx), int(cy), int(r)
        if r <= 0:
            return
        r2 = r * r
        px4 = struct.pack("<I", 0xFF000000 | color)
        for dy in range(-r, r + 1):
            py = cy + dy
            if py < 0 or py >= self.h:
                continue
            dx = int(math.sqrt(max(0, r2 - dy * dy)))
            x0 = max(0, cx - dx)
            x1 = min(self.w, cx + dx + 1)
            if x1 > x0:
                off = py * self.stride + x0 * 4
                self.buf[off:off + (x1 - x0) * 4] = px4 * (x1 - x0)

    def circle_outline(self, cx, cy, r, color, thick=1.5):
        """Smooth ring outline without filling the interior."""
        cx, cy = float(cx), float(cy)
        r_out = r + thick * 0.5
        r_in = max(0.0, r - thick * 0.5)
        r_out2 = r_out * r_out
        r_in2 = r_in * r_in
        col_r, col_g, col_b = c_tuple(color)
        y0 = max(0, int(cy - r_out - 1))
        y1 = min(self.h - 1, int(cy + r_out + 1))
        x0 = max(0, int(cx - r_out - 1))
        x1 = min(self.w - 1, int(cx + r_out + 1))
        for py in range(y0, y1 + 1):
            dy2 = (py - cy) ** 2
            off = py * self.stride + x0 * 4
            for px in range(x0, x1 + 1):
                d2 = (px - cx) ** 2 + dy2
                if r_in2 <= d2 <= r_out2:
                    self.buf[off] = col_b
                    self.buf[off + 1] = col_g
                    self.buf[off + 2] = col_r
                    self.buf[off + 3] = 255
                off += 4

    def glow_circle(self, cx, cy, r, color, intensity=0.55):
        """Soft radial additive glow halo for high-res neon look."""
        cx, cy, r = int(cx), int(cy), max(2, int(r))
        cr, cg, cb = c_tuple(color)
        y0 = max(0, cy - r)
        y1 = min(self.h - 1, cy + r)
        x0 = max(0, cx - r)
        x1 = min(self.w - 1, cx + r)
        inv_r = 1.0 / r
        for py in range(y0, y1 + 1, 1):
            dy = py - cy
            dy2 = dy * dy
            off = py * self.stride + x0 * 4
            for px in range(x0, x1 + 1, 1):
                dx = px - cx
                d2 = dx * dx + dy2
                if d2 < r * r:
                    t = 1.0 - math.sqrt(d2) * inv_r
                    a = t * t * intensity
                    self.buf[off] = min(255, int(self.buf[off] + cb * a))
                    self.buf[off + 1] = min(255, int(self.buf[off + 1] + cg * a))
                    self.buf[off + 2] = min(255, int(self.buf[off + 2] + cr * a))
                    self.buf[off + 3] = 255
                off += 4

    def ring_arc(self, cx, cy, radius, a_start_deg, a_sweep_deg, color, thick=3.0):
        """Crisp radial arc gauge (used on FX knobs & dials)."""
        segs = max(8, int(abs(a_sweep_deg) / 6))
        prev = None
        for i in range(segs + 1):
            ang = math.radians(a_start_deg + a_sweep_deg * (i / float(segs)))
            px = cx + math.cos(ang) * radius
            py = cy + math.sin(ang) * radius
            if prev is not None:
                self.line(prev[0], prev[1], px, py, color, max(1, int(thick)))
            prev = (px, py)
        return prev

    def fill_ellipse(self, cx, cy, rx, ry, color):
        cx, cy, rx, ry = int(cx), int(cy), max(1, int(rx)), max(1, int(ry))
        px4 = struct.pack("<I", 0xFF000000 | color)
        for dy in range(-ry, ry + 1):
            py = cy + dy
            if py < 0 or py >= self.h:
                continue
            frac = 1.0 - (dy * dy) / float(ry * ry)
            if frac <= 0:
                continue
            dx = int(rx * math.sqrt(frac))
            x0 = max(0, cx - dx)
            x1 = min(self.w, cx + dx + 1)
            if x1 > x0:
                off = py * self.stride + x0 * 4
                self.buf[off:off + (x1 - x0) * 4] = px4 * (x1 - x0)

    def border(self, x, y, w, h, color, t=1):
        self.rect(x, y, w, t, color)
        self.rect(x, y + h - t, w, t, color)
        self.rect(x, y, t, h, color)
        self.rect(x + w - t, y, t, h, color)

    def line(self, x0, y0, x1, y1, color, thick=1):
        x0, y0, x1, y1 = int(x0), int(y0), int(x1), int(y1)
        dx = abs(x1 - x0)
        dy = abs(y1 - y0)
        sx = 1 if x0 < x1 else -1
        sy = 1 if y0 < y1 else -1
        err = dx - dy
        t = max(1, int(thick))
        while True:
            self.rect(x0, y0, t, t, color)
            if x0 == x1 and y0 == y1:
                break
            e2 = err * 2
            if e2 > -dy:
                err -= dy
                x0 += sx
            if e2 < dx:
                err += dx
                y0 += sy

    def aa_line(self, x0, y0, x1, y1, color, alpha=1.0):
        """Fast Xiaolin-Wu anti-aliased 1px line for crisp waveforms & petals."""
        cr, cg, cb = c_tuple(color)
        steep = abs(y1 - y0) > abs(x1 - x0)
        if steep:
            x0, y0 = y0, x0
            x1, y1 = y1, x1
        if x0 > x1:
            x0, x1 = x1, x0
            y0, y1 = y1, y0
        dx = x1 - x0
        dy = y1 - y0
        grad = 1.0 if dx == 0 else dy / dx
        y = float(y0)
        for ix in range(int(round(x0)), int(round(x1)) + 1):
            iy = int(math.floor(y))
            f = y - iy
            if steep:
                self.px_blend(iy, ix, cr, cg, cb, (1.0 - f) * alpha)
                self.px_blend(iy + 1, ix, cr, cg, cb, f * alpha)
            else:
                self.px_blend(ix, iy, cr, cg, cb, (1.0 - f) * alpha)
                self.px_blend(ix, iy + 1, cr, cg, cb, f * alpha)
            y += grad

    def text(self, x, y, s, color=TEXT_PRI, scale=1, shadow=False):
        if shadow:
            self.text(x + 1, y + 1, s, 0xFF000000, scale=scale, shadow=False)
        cx = int(x)
        cy = int(y)
        sc = max(1, int(scale))
        px = struct.pack("<I", 0xFF000000 | color) * sc
        for ch in str(s).upper():
            glyph = FONT.get(ch, FONT[" "])
            for ry, bits in enumerate(glyph):
                py = cy + ry * sc
                if py < 0 or py + sc > self.h:
                    continue
                for rx in range(5):
                    if bits & (0x10 >> rx):
                        px0 = cx + rx * sc
                        if 0 <= px0 and px0 + sc <= self.w:
                            off = py * self.stride + px0 * 4
                            for sy in range(sc):
                                self.buf[off + sy * self.stride:off + sy * self.stride + sc * 4] = px
            cx += 6 * sc

    def blit_to(self, fb):
        """Copies 480x272 XRGB32 safely into either split (/dev/fb0 + /dev/fb1) or wide (960x272) mmap."""
        fb_stride = int(getattr(fb, "fb_stride", self.w * 4))
        dst_x = max(0, int(getattr(fb, "fb_x", 0)))
        dst_y = max(0, int(getattr(fb, "fb_y", 0)))
        fb_px_w = max(1, fb_stride // 4)
        # Critical fix: if NI reports logical fb_x=480 on a dedicated 480px-wide /dev/fb1,
        # resetting dst_x=0 avoids copy_w=0 (completely blank Screen 2!).
        if dst_x + self.w > fb_px_w:
            dst_x = 0
        copy_w = min(self.w, fb_px_w - dst_x)
        row_bytes = copy_w * 4
        max_bytes = len(fb.mm)
        src = memoryview(self.buf)
        dst_off_x = dst_x * 4
        for y in range(self.h):
            d0 = (dst_y + y) * fb_stride + dst_off_x
            if d0 + row_bytes > max_bytes:
                break
            s0 = y * self.stride
            fb.mm[d0:d0 + row_bytes] = src[s0:s0 + row_bytes]
        fb.flush()


def clear_hw_fb(fb):
    """Explicitly blanks a hardware framebuffer to pure black and flushes."""
    try:
        if hasattr(fb, "rect") and hasattr(fb, "width") and hasattr(fb, "height"):
            fb.rect(0, 0, fb.width, fb.height, 0)
            fb.flush()
            return
    except Exception:
        pass
    try:
        fb_stride = int(getattr(fb, "fb_stride", W * 4))
        dst_x = max(0, int(getattr(fb, "fb_x", 0)))
        dst_y = max(0, int(getattr(fb, "fb_y", 0)))
        fb_px_w = max(1, fb_stride // 4)
        if dst_x + W > fb_px_w:
            dst_x = 0
        copy_w = min(W, fb_px_w - dst_x)
        if copy_w <= 0:
            return
        row = b"\x00" * (copy_w * 4)
        max_bytes = len(fb.mm)
        for y in range(H):
            d0 = (dst_y + y) * fb_stride + dst_x * 4
            if d0 + len(row) > max_bytes:
                break
            fb.mm[d0:d0 + len(row)] = row
        fb.flush()
    except Exception:
        pass


def load_demo():
    loader = importlib.machinery.SourceFileLoader("nimh", DEMO)
    spec = importlib.util.spec_from_loader("nimh", loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


def load_presets():
    path = os.path.join(HERE, "starfish_presets.json")
    if os.path.isfile(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return {
        "engines": ["HYPERSAW", "SAW", "PWM", "TRIANGLE", "SYNC", "WAVETABL"],
        "oscOrder": [0, 1, 2, 5, 4, 3],
        "banks": [{"id": "A", "name": "STARTER"}],
        "pageNames": DEFAULT_PAGE_SUBS,
        "drumVoiceNames": ["BD", "SD", "CH", "OH", "CP", "TM", "RD", "RS"],
        "drumKits": ["DEFAULT"],
        "drumPatterns": [],
        "mascotTitles": MASCOT_TITLES,
        "jingleNames": ["CORAL MAJ9"],
        "visualPalettes": [{"title": "SAND DUNES", "colors": ["#F59E0B", "#D97706", "#7C2D12", "#FDE68A"]}],
        "presets": [],
    }


def _bit_set(d, bit):
    if bit is None or bit < 0:
        return False
    idx = bit // 8
    if idx >= len(d):
        return False
    return bool(d[idx] & (1 << (bit % 8)))


class StarfishApp:
    def __init__(self, nimh, lib, data, log):
        self.n = nimh
        self.lib = lib
        self.data = data
        self.log = log
        self.engines = data.get("engines", ["HYPERSAW", "SAW", "PWM", "TRIANGLE", "SYNC", "WAVETABL"])
        self.osc_order = data.get("oscOrder", [0, 1, 2, 5, 4, 3])
        self.presets = data.get("presets", [])
        self.page_names = data.get("pageNames", DEFAULT_PAGE_SUBS)
        self.drum_names = data.get("drumVoiceNames", ["BD", "SD", "CH", "OH", "CP", "TM", "RD", "RS"])
        self.drum_kits = data.get("drumKits", ["DEFAULT"])
        self.drum_patterns = data.get("drumPatterns", [])
        self.vis_palettes = data.get("visualPalettes", [{"title": "SAND DUNES", "colors": ["#F59E0B", "#D97706", "#7C2D12", "#FDE68A"]}])
        self.mascot_titles = data.get("mascotTitles", MASCOT_TITLES)
        self.jingle_names = data.get("jingleNames", ["CORAL MAJ9"])

        self.page = "HOME"
        self.sub_idx = {k: 0 for k in DEFAULT_PAGE_SUBS}
        self.preset_idx = 0
        self.browser_open = False
        self.octave = 4
        self.playing = False
        self.sel_drum = 0
        self.drum_kit = 0
        self.drum_pat = 0
        self.bpm = 120
        self.vis_kit = 0
        self.vis_intens = 72
        self.vis_hue = 0
        self.vis_chaos = 28

        rng = random.Random()
        self.boot_act = rng.randrange(len(self.mascot_titles))
        self.boot_jingle = rng.randrange(len(self.jingle_names))
        self.boot_start = time.monotonic()
        self.boot_until = self.boot_start + BOOT_SPLASH_SECS

        self.stars = [(rng.randint(12, W - 12), rng.randint(24, 180), rng.randint(1, 2), rng.random() * 6.28) for _ in range(42)]
        self.particles = [(rng.random(), rng.random(), rng.uniform(0.35, 1.1), rng.uniform(0.0, 6.28)) for _ in range(36)]

        self.hud_text = ""
        self.hud_until = 0.0
        self.file_since = None
        self.btn_log_count = 0
        self.prev_ctrl_bytes = None

        self.pad_down = [False] * 16
        self.enc_pos = None
        self.nav_down = set()
        self.knobs = [None] * 8
        self.knob_rest = [0.0] * 8
        self.knob_time = [0.0] * 8
        self.knob_speed = [0.0] * 8
        self.btn_down = set()
        self.button_map = {nimh.BUTTON_NUMBER[k]: v for k, v in BUTTON_TO_PAGE.items() if k in nimh.BUTTON_NUMBER}
        self.file_bits = [b for b in (getattr(nimh, "FILE", None), nimh.BUTTON_NUMBER.get("FILE")) if b is not None]

        self.params = {
            P_OSC_WAVE: 0.0, P_UNISON: 3.0, P_DETUNE: 28.0, P_PW: 50.0,
            P_SUB_LVL: 28.0, P_NOISE_LVL: 8.0, P_F1_CUTOFF: 1800.0, P_F1_RES: 24.0,
            P_F1_TYPE: 0.0, P_F2_CUTOFF: 4200.0, P_F2_RES: 14.0, P_F2_TYPE: 0.0,
            P_F_ROUTE: 0.0, P_F_ENV_AMT: 48.0, P_ATK: 12.0, P_DEC: 35.0,
            P_SUS: 72.0, P_REL: 40.0, P_F_ATK: 10.0, P_F_DEC: 32.0,
            P_F_SUS: 42.0, P_F_REL: 38.0, P_LFO_RATE: 28.0, P_LFO_DEPTH: 18.0,
            P_DELAY_MIX: 24.0, P_DELAY_TIME: 42.0, P_REVERB: 34.0, P_DRIVE: 12.0,
            P_SYNTH_LVL: 82.0, P_DRUM_LVL: 78.0, P_DRUM_KIT: 0.0, P_BPM: 120.0,
        }
        self.ui = {
            "tilt": 0.0, "width": 100.0, "gain_db": 0.0, "punch": 25.0,
            "shimmer": 45.0, "cloud": 35.0, "feedback": 48.0,
            "gate_shape": 1, "gate_rate": 1, "gate_depth": 75, "gate_smooth": 25,
            "root": 0, "scale": 2, "swing": 50,
            "theme": 0, "voice_mode": 0, "glide": 12, "vel_sens": 65,
            "rand_style": 0, "rand_chaos": 55,
            "midi_ch": 1, "drum_ch": 10,
            "arp_mode": 0, "arp_rate": 2, "arp_oct": 2, "arp_gate": 65,
            "prog_idx": 0, "prog_on": 0,
            "lfo2_rate": 35, "lfo2_depth": 22, "swarm": 25,
            "euclid_hits": 4, "euclid_rot": 0, "duck": 20, "save_slot": 0,
        }

        self.cv_a = Canvas()
        self.cv_b = Canvas()
        if self.presets:
            self.apply_preset(0, silent=True)

    def subs_for(self, page):
        return self.page_names.get(page, DEFAULT_PAGE_SUBS.get(page, [page]))

    def cur_sub(self):
        subs = self.subs_for(self.page)
        return self.sub_idx.get(self.page, 0) % max(1, len(subs))

    def set_param(self, idx, val):
        self.params[idx] = float(val)
        self.lib.mp_set_param(int(idx), ctypes.c_float(float(val)))

    def apply_preset(self, idx, silent=False):
        if not self.presets:
            return
        idx = idx % len(self.presets)
        self.preset_idx = idx
        p = self.presets[idx]
        mapping = [
            ("oscWave", P_OSC_WAVE), ("unison", P_UNISON), ("detune", P_DETUNE),
            ("pulseWidth", P_PW), ("subLevel", P_SUB_LVL), ("noiseLevel", P_NOISE_LVL),
            ("f1Cutoff", P_F1_CUTOFF), ("f1Res", P_F1_RES), ("f1Type", P_F1_TYPE),
            ("f2Cutoff", P_F2_CUTOFF), ("f2Res", P_F2_RES), ("f2Type", P_F2_TYPE),
            ("filterRoute", P_F_ROUTE), ("filterEnvAmt", P_F_ENV_AMT),
            ("attack", P_ATK), ("decay", P_DEC), ("sustain", P_SUS), ("release", P_REL),
            ("fAttack", P_F_ATK), ("fDecay", P_F_DEC), ("fSustain", P_F_SUS), ("fRelease", P_F_REL),
            ("lfoRate", P_LFO_RATE), ("lfoDepth", P_LFO_DEPTH),
            ("delay", P_DELAY_MIX), ("delayTime", P_DELAY_TIME), ("reverb", P_REVERB),
            ("drive", P_DRIVE),
        ]
        for key, pid in mapping:
            if key in p and p[key] is not None:
                self.set_param(pid, float(p[key]))
        for uk, pk in (("shimmer", "shimmer"), ("cloud", "cloud"), ("feedback", "feedback"),
                       ("gateShape", "gate_shape"), ("gateRate", "gate_rate"),
                       ("gateDepth", "gate_depth"), ("gateSmooth", "gate_smooth")):
            if uk in p and p[uk] is not None:
                self.ui[pk] = p[uk]
        if not silent:
            self.show_hud(p.get("name", f"PRESET {idx + 1}"))

    def load_drum_pattern(self, pidx):
        if not self.drum_patterns:
            return
        self.drum_pat = pidx % len(self.drum_patterns)
        pat = self.drum_patterns[self.drum_pat]
        grid = pat.get("grid", [])
        for v in range(min(8, len(grid))):
            row = grid[v]
            for s in range(min(16, len(row))):
                self.lib.mp_set_drum_step(v, s, 1 if row[s] else 0)
        self.show_hud(f"PAT {pat.get('name', self.drum_pat + 1)}")

    def randomize_patch(self):
        rng = random.Random()
        self.set_param(P_OSC_WAVE, rng.choice(self.osc_order))
        self.set_param(P_UNISON, rng.randint(1, 5))
        self.set_param(P_DETUNE, rng.randint(8, 78))
        self.set_param(P_F1_CUTOFF, rng.randint(240, 8800))
        self.set_param(P_F1_RES, rng.randint(5, 68))
        self.set_param(P_F2_CUTOFF, rng.randint(600, 11000))
        self.set_param(P_ATK, rng.randint(2, 55))
        self.set_param(P_DEC, rng.randint(15, 75))
        self.set_param(P_SUS, rng.randint(25, 92))
        self.set_param(P_REL, rng.randint(18, 82))
        self.set_param(P_REVERB, rng.randint(12, 75))
        self.set_param(P_DELAY_MIX, rng.randint(0, 58))
        self.show_hud("PATCH RANDOMIZED!")

    def show_hud(self, text, dur=1.4):
        self.hud_text = str(text)[:28]
        self.hud_until = time.monotonic() + dur

    def active_k14(self):
        sub = self.cur_sub()
        p = self.page
        if p == "HOME":
            if sub == 1:
                return [("TILT EQ", "ui", "tilt", -7, 7, "ST"), ("WIDTH", "ui", "width", 0, 200, "%"),
                        ("GAIN", "ui", "gain_db", -12, 12, "DB"), ("PUNCH", "ui", "punch", 0, 100, "%")]
            if sub == 2:
                return [("SYNTH", "p", P_SYNTH_LVL, 0, 100, "%"), ("DRUMS", "p", P_DRUM_LVL, 0, 100, "%"),
                        ("REVERB", "p", P_REVERB, 0, 100, "%"), ("DELAY", "p", P_DELAY_MIX, 0, 100, "%")]
            return [("CUT 1", "p", P_F1_CUTOFF, 40, 12500, "HZ"), ("RESO 1", "p", P_F1_RES, 0, 100, "%"),
                    ("CUT 2", "p", P_F2_CUTOFF, 40, 12500, "HZ"), ("RESO 2", "p", P_F2_RES, 0, 100, "%")]
        if p == "FX":
            if sub == 1:
                return [("DLY MIX", "p", P_DELAY_MIX, 0, 100, "%"), ("D.TIME", "p", P_DELAY_TIME, 5, 95, "%"),
                        ("FDBACK", "ui", "feedback", 0, 95, "%"), ("DRIVE", "p", P_DRIVE, 0, 100, "%")]
            if sub == 2:
                return [("SHAPE", "ui", "gate_shape", 0, len(GATE_SHAPES) - 1, "GS"),
                        ("RATE", "ui", "gate_rate", 0, len(GATE_RATES) - 1, "GR"),
                        ("DEPTH", "ui", "gate_depth", 0, 100, "%"), ("SMOOTH", "ui", "gate_smooth", 0, 100, "%")]
            return [("SHIMMER", "ui", "shimmer", 0, 100, "%"), ("CLOUD", "ui", "cloud", 0, 100, "%"),
                    ("DELAY", "p", P_DELAY_MIX, 0, 100, "%"), ("REVERB", "p", P_REVERB, 0, 100, "%")]
        if p == "SEL":
            if sub == 1:
                return [("F.ENV", "p", P_F_ENV_AMT, -100, 100, "%"), ("F.ATK", "p", P_F_ATK, 0, 100, "%"),
                        ("F.DEC", "p", P_F_DEC, 0, 100, "%"), ("F.SUS", "p", P_F_SUS, 0, 100, "%")]
            return [("F1 TYPE", "p", P_F1_TYPE, 0, 3, "FT"), ("F2 TYPE", "p", P_F2_TYPE, 0, 3, "FT"),
                    ("ROUTE", "p", P_F_ROUTE, 0, 2, "RT"), ("CUT 1", "p", P_F1_CUTOFF, 40, 12500, "HZ")]
        if p == "ENV":
            if sub == 1:
                return [("F.ATK", "p", P_F_ATK, 0, 100, "%"), ("F.DEC", "p", P_F_DEC, 0, 100, "%"),
                        ("F.SUS", "p", P_F_SUS, 0, 100, "%"), ("F.REL", "p", P_F_REL, 0, 100, "%")]
            return [("ATTACK", "p", P_ATK, 0, 100, "%"), ("DECAY", "p", P_DEC, 0, 100, "%"),
                    ("SUSTAIN", "p", P_SUS, 0, 100, "%"), ("RELEASE", "p", P_REL, 0, 100, "%")]
        if p == "LFO":
            if sub == 1:
                return [("LFO2 RT", "ui", "lfo2_rate", 0, 100, "%"), ("LFO2 DP", "ui", "lfo2_depth", 0, 100, "%"),
                        ("CUT 2", "p", P_F2_CUTOFF, 40, 12500, "HZ"), ("RESO 2", "p", P_F2_RES, 0, 100, "%")]
            if sub == 2:
                return [("SWARM", "ui", "swarm", 0, 100, "%"), ("DETUNE", "p", P_DETUNE, 0, 100, "%"),
                        ("UNISON", "p", P_UNISON, 1, 5, "V"), ("PW", "p", P_PW, 8, 92, "%")]
            return [("RATE", "p", P_LFO_RATE, 0, 100, "%"), ("DEPTH", "p", P_LFO_DEPTH, 0, 100, "%"),
                    ("CUT 1", "p", P_F1_CUTOFF, 40, 12500, "HZ"), ("RESO 1", "p", P_F1_RES, 0, 100, "%")]
        if p == "EDIT":
            if sub == 1:
                return [("SUB LVL", "p", P_SUB_LVL, 0, 100, "%"), ("NOISE", "p", P_NOISE_LVL, 0, 100, "%"),
                        ("PW", "p", P_PW, 8, 92, "%"), ("CUT 1", "p", P_F1_CUTOFF, 40, 12500, "HZ")]
            if sub == 2:
                return [("DRIVE", "p", P_DRIVE, 0, 100, "%"), ("DETUNE", "p", P_DETUNE, 0, 100, "%"),
                        ("F.ENV", "p", P_F_ENV_AMT, -100, 100, "%"), ("REVERB", "p", P_REVERB, 0, 100, "%")]
            return [("ENGINE", "p", P_OSC_WAVE, 0, 5, "EN"), ("UNISON", "p", P_UNISON, 1, 5, "V"),
                    ("DETUNE", "p", P_DETUNE, 0, 100, "%"), ("PW", "p", P_PW, 8, 92, "%")]
        if p == "GLO":
            if sub == 1:
                return [("THEME", "ui", "theme", 0, len(THEME_NAMES) - 1, "TH"),
                        ("VOICE", "ui", "voice_mode", 0, len(VOICE_MODES) - 1, "VM"),
                        ("GLIDE", "ui", "glide", 0, 100, "%"), ("VEL", "ui", "vel_sens", 0, 100, "%")]
            if sub == 2:
                return [("STYLE", "ui", "rand_style", 0, len(STYLE_NAMES) - 1, "ST"),
                        ("ROLL!", "ui", "rand_trig", 0, 100, "RN"),
                        ("CHAOS", "ui", "rand_chaos", 0, 100, "%"), ("SLOT", "ui", "save_slot", 0, 31, "SL")]
            if sub == 3:
                return [("SYN CH", "ui", "midi_ch", 1, 16, "CH"), ("DRM CH", "ui", "drum_ch", 1, 16, "CH"),
                        ("BPM", "p", P_BPM, 60, 200, "B"), ("SYNTH", "p", P_SYNTH_LVL, 0, 100, "%")]
            return [("ROOT", "ui", "root", 0, 11, "RK"), ("SCALE", "ui", "scale", 0, len(SCALE_NAMES) - 1, "SC"),
                    ("BPM", "p", P_BPM, 60, 200, "B"), ("SWING", "ui", "swing", 50, 75, "%")]
        if p == "ARP":
            if sub == 1:
                return [("GATE", "ui", "arp_gate", 10, 100, "%"), ("SWING", "ui", "swing", 50, 75, "%"),
                        ("BPM", "p", P_BPM, 60, 200, "B"), ("DELAY", "p", P_DELAY_MIX, 0, 100, "%")]
            if sub == 2:
                return [("PROG", "ui", "prog_idx", 0, len(PROG_NAMES) - 1, "PR"),
                        ("ACTIVE", "ui", "prog_on", 0, 1, "OF"),
                        ("ROOT", "ui", "root", 0, 11, "RK"), ("SCALE", "ui", "scale", 0, len(SCALE_NAMES) - 1, "SC")]
            return [("MODE", "ui", "arp_mode", 0, len(ARP_MODES) - 1, "AM"),
                    ("RATE", "ui", "arp_rate", 0, len(ARP_RATES) - 1, "AR"),
                    ("OCTAVE", "ui", "arp_oct", 1, 4, "OC"), ("GATE", "ui", "arp_gate", 10, 100, "%")]
        if p == "SEQ":
            if sub == 1:
                return [("HITS", "ui", "euclid_hits", 1, 16, "B"), ("ROTATE", "ui", "euclid_rot", 0, 15, "B"),
                        ("SWING", "ui", "swing", 50, 75, "%"), ("PAT", "ui", "drum_pat", 0, max(0, len(self.drum_patterns) - 1), "PT")]
            if sub == 2:
                return [("PAT", "ui", "drum_pat", 0, max(0, len(self.drum_patterns) - 1), "PT"),
                        ("BPM", "p", P_BPM, 60, 200, "B"), ("KIT", "p", P_DRUM_KIT, 0, max(0, len(self.drum_kits) - 1), "K"),
                        ("DRUMS", "p", P_DRUM_LVL, 0, 100, "%")]
            if sub == 3:
                return [("DUCK", "ui", "duck", 0, 100, "%"), ("DRUMS", "p", P_DRUM_LVL, 0, 100, "%"),
                        ("SYNTH", "p", P_SYNTH_LVL, 0, 100, "%"), ("DRIVE", "p", P_DRIVE, 0, 100, "%")]
            return [("BPM", "p", P_BPM, 60, 200, "B"), ("KIT", "p", P_DRUM_KIT, 0, max(0, len(self.drum_kits) - 1), "K"),
                    ("DRUMS", "p", P_DRUM_LVL, 0, 100, "%"), ("SYNTH", "p", P_SYNTH_LVL, 0, 100, "%")]
        return [("SLOT", "ui", "save_slot", 0, 31, "SL"), ("BPM", "p", P_BPM, 60, 200, "B"),
                ("SYNTH", "p", P_SYNTH_LVL, 0, 100, "%"), ("DRUMS", "p", P_DRUM_LVL, 0, 100, "%")]

    def get_spec_val(self, kind, key):
        if key == "drum_pat":
            return self.drum_pat
        if key == "rand_trig":
            return 0
        return self.params[key] if kind == "p" else self.ui[key]

    def fmt_val(self, val, unit):
        iv = int(round(val))
        if unit == "HZ":
            return f"{val / 1000:.1f}K" if val >= 1000 else f"{iv}HZ"
        if unit == "FT":
            return FILTER_NAMES[iv & 3]
        if unit == "RT":
            return ROUTE_NAMES[iv % 3]
        if unit == "EN":
            return self.engines[iv % len(self.engines)][:7]
        if unit == "V":
            return f"{iv}V"
        if unit == "K":
            return f"K{iv + 1}"
        if unit == "PT":
            return f"P{iv + 1}"
        if unit == "SL":
            return f"X{iv + 1}"
        if unit == "CH":
            return f"CH{iv}"
        if unit == "RK":
            return ROOT_NAMES[iv % 12]
        if unit == "SC":
            return SCALE_NAMES[iv % len(SCALE_NAMES)]
        if unit == "TH":
            return THEME_NAMES[iv % len(THEME_NAMES)]
        if unit == "VM":
            return VOICE_MODES[iv % len(VOICE_MODES)]
        if unit == "GS":
            return GATE_SHAPES[iv % len(GATE_SHAPES)]
        if unit == "GR":
            return GATE_RATES[iv % len(GATE_RATES)]
        if unit == "AM":
            return ARP_MODES[iv % len(ARP_MODES)]
        if unit == "AR":
            return ARP_RATES[iv % len(ARP_RATES)]
        if unit == "PR":
            return PROG_NAMES[iv % len(PROG_NAMES)]
        if unit == "OF":
            return "ON" if iv else "OFF"
        if unit == "OC":
            return f"{iv} OCT"
        if unit == "RN":
            return "TURN!"
        if unit == "ST":
            return STYLE_NAMES[iv % len(STYLE_NAMES)] if self.page == "GLO" else f"{iv:+d}"
        if unit == "DB":
            return f"{iv:+d}DB"
        if unit == "B":
            return f"{iv}"
        return f"{iv}{unit}"

    def on_knob(self, knob, delta):
        if not delta:
            return
        now = time.monotonic()
        idle = now - self.knob_time[knob]
        self.knob_time[knob] = now
        if idle > 0.2:
            self.knob_speed[knob] = 0.0
            if abs(delta) <= 1:
                return
            idle = 0.2
        speed = abs(delta) / max(idle, 0.002)
        self.knob_speed[knob] = 0.6 * self.knob_speed[knob] + 0.4 * speed
        gain = 1.0 + min(KNOB_ACCEL_MAX - 1.0, (self.knob_speed[knob] / KNOB_ACCEL_REF) ** 1.5)
        self.knob_rest[knob] += delta * gain
        steps = int(self.knob_rest[knob] / KNOB_COUNTS_PER_DETENT)
        if not steps:
            return
        self.knob_rest[knob] -= steps * KNOB_COUNTS_PER_DETENT
        if knob < 4:
            label, kind, key, lo, hi, unit = self.active_k14()[knob]
            if key == "rand_trig":
                self.randomize_patch()
                return
            if key == "drum_pat":
                self.load_drum_pattern(self.drum_pat + (1 if steps > 0 else -1))
                return
            cur = self.get_spec_val(kind, key)
            if unit == "HZ":
                nv = cur * (1.035 ** steps)
            elif unit in ("FT", "RT", "EN", "V", "K", "SL", "CH", "RK", "SC", "TH", "VM", "GS", "GR", "AM", "AR", "PR", "OF", "OC", "ST"):
                nv = round(cur + (1 if steps > 0 else -1))
            else:
                nv = cur + steps * 1.5
            nv = max(lo, min(hi, nv))
            if kind == "p":
                self.set_param(key, nv)
                if key == P_BPM:
                    self.bpm = int(nv)
                elif key == P_DRUM_KIT:
                    self.drum_kit = int(nv)
            else:
                self.ui[key] = nv
                if key in ("euclid_hits", "euclid_rot"):
                    hits = int(self.ui["euclid_hits"])
                    rot = int(self.ui["euclid_rot"])
                    for s in range(16):
                        on = 1 if (((s + rot) % 16) * hits) % 16 < hits else 0
                        self.lib.mp_set_drum_step(self.sel_drum, s, on)
        else:
            vk = knob - 4
            if vk == 0:
                self.vis_kit = (self.vis_kit + (1 if steps > 0 else -1)) % max(1, len(self.vis_palettes))
            elif vk == 1:
                self.vis_intens = max(0, min(100, self.vis_intens + steps * 2))
            elif vk == 2:
                self.vis_hue = (self.vis_hue + steps * 6) % 360
            else:
                self.vis_chaos = max(0, min(100, self.vis_chaos + steps * 2))

    def on_report(self, data, initial=False):
        if not data:
            return
        n = self.n
        if data[0] == n.REPORT_CONTROLS:
            d = data[1:]
            if not initial and self.prev_ctrl_bytes is not None and self.btn_log_count < 24:
                diff = [i for i in range(min(8, len(d), len(self.prev_ctrl_bytes))) if d[i] != self.prev_ctrl_bytes[i]]
                if diff:
                    self.btn_log_count += 1
                    self.log("ctrl bytes changed: " + ", ".join(f"{i}:0x{d[i]:02x}" for i in diff))
            self.prev_ctrl_bytes = bytes(d)

            pressed_btns = set()
            for btn, pg in self.button_map.items():
                if _bit_set(d, btn):
                    pressed_btns.add(pg)
            for name in ("PAD_MODE", "KEYBOARD", "PLAY", "RECORD", "REC", "LEFT", "RIGHT"):
                b = n.BUTTON_NUMBER.get(name)
                if b is not None and _bit_set(d, b):
                    pressed_btns.add(name)

            if not initial:
                for ev in pressed_btns - self.btn_down:
                    self.boot_until = 0.0
                    if ev in BUTTON_TO_PAGE.values():
                        if self.page == ev and not self.browser_open:
                            subs = self.subs_for(ev)
                            self.sub_idx[ev] = (self.cur_sub() + 1) % max(1, len(subs))
                            self.show_hud(f"{ev} {self.sub_idx[ev] + 1}/{len(subs)} {subs[self.sub_idx[ev]]}", 1.1)
                        else:
                            self.page = ev
                            self.browser_open = False
                            subs = self.subs_for(ev)
                            self.show_hud(f"{ev} {self.cur_sub() + 1}/{len(subs)} {subs[self.cur_sub()]}", 0.9)
                    elif ev == "PAD_MODE":
                        if self.page == "HOME" and not self.browser_open:
                            subs = self.subs_for("HOME")
                            self.sub_idx["HOME"] = (self.cur_sub() + 1) % max(1, len(subs))
                        else:
                            self.page = "HOME"
                            self.browser_open = False
                        subs = self.subs_for("HOME")
                        self.show_hud(f"HOME {self.cur_sub() + 1}/{len(subs)} {subs[self.cur_sub()]}", 1.0)
                    elif ev == "KEYBOARD":
                        self.page = "SAVE"
                        self.browser_open = False
                        self.show_hud("SAVE USER BANK X", 1.1)
                    elif ev == "PLAY":
                        self.playing = not self.playing
                        self.lib.mp_set_playing(1 if self.playing else 0)
                        self.show_hud("PLAYING" if self.playing else "STOPPED", 0.8)
                    elif ev in ("RECORD", "REC"):
                        if self.page == "SEQ" and not self.playing:
                            self.playing = True
                            self.lib.mp_set_playing(1)
                            self.show_hud("SEQ REC > PLAYING", 1.0)
                        else:
                            self.show_hud("LIVE SEQ READY" if self.page == "SEQ" else "PRESS SEQ FOR REC", 1.0)
                    elif ev == "LEFT":
                        if self.browser_open:
                            self.browser_open = False
                        else:
                            self.octave = max(1, self.octave - 1)
                            self.show_hud(f"OCTAVE {self.octave}", 0.8)
                    elif ev == "RIGHT":
                        self.octave = min(7, self.octave + 1)
                        self.show_hud(f"OCTAVE {self.octave}", 0.8)
            self.btn_down = pressed_btns

            file_down = any(_bit_set(d, b) for b in self.file_bits)
            if file_down and self.file_since is None:
                self.file_since = time.monotonic()
                self.log("FILE button pressed")
            elif not file_down and self.file_since is not None:
                self.file_since = None

            pos = d[n.ENCODER_OFFSET] & 0x0F if n.ENCODER_OFFSET < len(d) else 0
            if self.enc_pos is not None and not initial:
                delta = n.wrapped_delta(pos, self.enc_pos, n.ENCODER_STEPS, 7)
                if delta:
                    self.boot_until = 0.0
                    if self.page == "SEQ" and not self.browser_open:
                        self.sel_drum = (self.sel_drum + (1 if delta > 0 else -1)) % 8
                        self.show_hud(f"VOICE: {self.drum_names[self.sel_drum]}", 0.8)
                    elif self.browser_open:
                        self.apply_preset(self.preset_idx + (1 if delta > 0 else -1))
            self.enc_pos = pos

            nav = set()
            for name, btn in (("push", n.ENCODER_PUSH), ("up", n.ENCODER_UP), ("down", n.ENCODER_DOWN),
                              ("left", n.ENCODER_LEFT), ("right", n.ENCODER_RIGHT)):
                if _bit_set(d, btn):
                    nav.add(name)
            if not initial:
                for ev in nav - self.nav_down:
                    self.boot_until = 0.0
                    if ev == "push":
                        self.browser_open = not self.browser_open
                    elif ev in ("up", "down"):
                        cur = int(self.params[P_OSC_WAVE]) % 6
                        pos_i = self.osc_order.index(cur) if cur in self.osc_order else 0
                        nxt = self.osc_order[(pos_i + (1 if ev == "up" else -1)) % len(self.osc_order)]
                        self.set_param(P_OSC_WAVE, nxt)
                        self.show_hud(f"ALGO > {self.engines[nxt]}")
                    elif ev in ("left", "right"):
                        self.apply_preset(self.preset_idx + (1 if ev == "right" else -1))
            self.nav_down = nav

            for k in range(8):
                off = n.KNOBS_OFFSET + k * 2
                if off + 1 < len(d):
                    val = n.u16(d, off)
                    if self.knobs[k] is not None and not initial:
                        self.on_knob(k, n.wrapped_delta(val, self.knobs[k], n.KNOB_STEPS, 500))
                    self.knobs[k] = val

        elif data[0] == n.REPORT_PADS and not initial:
            for pad, kind, value in n.pad_events(data[1:]):
                if pad < 0 or pad >= len(self.pad_down) or pad >= len(n.PAD_NUMBER):
                    continue
                pnum = n.PAD_NUMBER[pad] - 1
                if pnum < 0 or pnum >= 16:
                    continue
                if kind in (n.PAD_SWITCH_ON, n.PAD_HIT_ON):
                    self.boot_until = 0.0
                    if not self.pad_down[pad]:
                        self.pad_down[pad] = True
                        if self.page == "SEQ":
                            on = 0 if self.lib.mp_get_drum_step(self.sel_drum, pnum) else 1
                            self.lib.mp_set_drum_step(self.sel_drum, pnum, on)
                            if on:
                                self.lib.mp_trigger_drum(self.sel_drum, 110)
                        else:
                            midi = (self.octave + 1) * 12 + WHITE_OFFSETS[pnum]
                            vel = max(1, min(127, value * 127 // n.ANALOG_MAX))
                            self.lib.mp_note(midi, vel)
                elif kind in (n.PAD_SWITCH_OFF, n.PAD_HIT_OFF):
                    if self.pad_down[pad]:
                        self.pad_down[pad] = False
                        if self.page != "SEQ":
                            midi = (self.octave + 1) * 12 + WHITE_OFFSETS[pnum]
                            self.lib.mp_note(midi, 0)

    def update_leds(self, leds):
        n = self.n
        c_white = getattr(n, "LED_WHITE", 0)
        c_cyan = getattr(n, "LED_CYAN", c_white)
        c_blue = getattr(n, "LED_BLUE", c_cyan)
        c_play = getattr(n, "LED_GREEN", c_white)
        c_step = getattr(n, "LED_ORANGE", c_cyan)
        for btn, pg in self.button_map.items():
            name = n.BUTTONS[btn]
            led = n.LEDS.get(name)
            if led is None:
                continue
            leds[led] = n.led_byte(c_white, n.BRIGHT if self.page == pg else n.DIM)
        play_led = n.LEDS.get("PLAY")
        if play_led is not None:
            leds[play_led] = n.led_byte(c_play, n.BRIGHT if self.playing else n.DIM)
        cur_step = self.lib.mp_get_cur_step()
        for pad in range(n.NUM_PADS):
            pnum = n.PAD_NUMBER[pad] - 1
            if self.page == "SEQ":
                on = bool(self.lib.mp_get_drum_step(self.sel_drum, pnum))
                if self.playing and pnum == cur_step:
                    leds[n.LED_PAD + pad] = n.led_byte(c_white, n.BRIGHT)
                elif on:
                    leds[n.LED_PAD + pad] = n.led_byte(c_step, n.BRIGHT)
                else:
                    leds[n.LED_PAD + pad] = n.led_byte(c_blue, n.DIM)
            else:
                leds[n.LED_PAD + pad] = n.led_byte(c_cyan, n.BRIGHT if self.pad_down[pad] else n.DIM)

    def _draw_boot_splash(self, c, t, title, jingle_name, pct):
        act = self.boot_act % 6
        pal_sets = [
            ((54, 18, 8), (190, 74, 16), (8, 58, 78)),    # BEACH CHILLIN
            ((4, 6, 22), (18, 16, 48), (10, 16, 28)),     # MOON EXPLORER
            ((2, 12, 28), (6, 36, 64), (2, 10, 22)),      # SUB CAPTAIN
            ((12, 8, 22), (42, 18, 28), (16, 10, 14)),    # CAMPFIRE JAM
            ((16, 6, 38), (96, 20, 82), (8, 10, 32)),     # ROCKET SKATER
            ((18, 10, 8), (62, 32, 16), (14, 8, 6)),      # STARFISH CHEF
        ]
        sky_t, sky_m, gnd = pal_sets[act]
        scene_h = 204
        c.vgrad(0, 0, W, 134, sky_t, sky_m, step=2)
        c.vgrad(0, 134, W, scene_h - 134, sky_m, gnd, step=2)

        for sx, sy, sr, ph in self.stars:
            tw = 0.5 + 0.5 * math.sin(t * 2.8 + ph)
            if tw > 0.3:
                col = rgb(180 + 75 * tw, 220 + 35 * tw, 255) if act != 0 else rgb(255, 224, 140)
                if act == 2:
                    by = (sy - int(t * 22 + ph * 10)) % (scene_h - 16) + 8
                    c.circle_outline(sx, by, sr + 1, 0xFF7DD3FC, 1.0)
                else:
                    c.rect(sx, sy, sr, sr, col)

        cx, cy = W // 2, 112
        if act == 2:
            c.fill_ellipse(cx, cy + 4, 118, 56, 0xFFCA8A04)
            c.fill_ellipse(cx, cy - 2, 110, 44, 0xFFFACC15)
            c.rrect(cx - 26, cy - 64, 52, 22, 0xFFA16207, 4)
            c.fill_circle(cx, cy + 2, 42, 0xFFFEF08A)
            c.fill_circle(cx, cy + 2, 34, 0xFF06101E)
            for rx in (-92, -68, 68, 92):
                c.fill_circle(cx + rx, cy + 4, 3, 0xFF713F12)
        elif act == 0:
            c.glow_circle(cx, 128, 72, 0xFFF59E0B, 0.55)
            c.fill_circle(cx, 128, 46, 0xFFFDE047)
            for i in range(7):
                ry = 140 + i * 9
                rw = 148 - i * 15 + int(math.sin(t * 3.2 + i) * 16)
                c.rect(cx - rw // 2, ry, rw, 2, 0xFFFDE68A)
        elif act == 1:
            c.glow_circle(386, 56, 36, 0xFF38BDF8, 0.5)
            c.fill_circle(386, 56, 22, 0xFF2563EB)
            c.fill_circle(382, 52, 11, 0xFF34D399)
            c.fill_ellipse(cx, 206, 240, 62, 0xFF475569)
            c.fill_ellipse(cx, 212, 232, 52, 0xFF64748B)
        elif act == 4:
            c.glow_circle(cx, 108, 68, 0xFFF43F5E, 0.5)
            c.fill_circle(cx, 108, 44, 0xFFF43F5E)
            c.fill_circle(cx, 102, 35, 0xFFFBBF24)
            for yy in range(138, scene_h, 11):
                c.rect(0, yy, W, 1, 0xFFE879F9)
            for lx in range(-5, 6):
                c.aa_line(cx + lx * 16, 134, cx + lx * 82, scene_h, 0xFF22D3EE, 0.85)
        else:
            c.glow_circle(cx, cy + 6, 76, 0xFFF59E0B, 0.5)
            c.fill_circle(cx, cy + 6, 38, 0xFFFDE68A)

        bob = int(math.sin(t * 3.8) * 4)
        my = cy + 2 + bob
        for i in range(5):
            ang = -math.pi / 2 + i * (2.0 * math.pi / 5.0) + math.sin(t * 2.0) * 0.06
            ax = cx + int(math.cos(ang) * 20)
            ay = my + int(math.sin(ang) * 20)
            c.fill_circle(ax, ay, 11, 0xFFD97706)
            c.fill_circle(ax, ay, 9, 0xFFFBBF24)
        c.fill_circle(cx, my, 17, 0xFFFCD34D)
        c.rect(cx - 8, my - 4, 4, 3, 0xFF0F172A)
        c.rect(cx + 4, my - 4, 4, 3, 0xFF0F172A)
        c.rect(cx - 12, my + 1, 4, 2, 0xFFEA580C)
        c.rect(cx + 8, my + 1, 4, 2, 0xFFEA580C)
        c.rect(cx - 4, my + 4, 8, 2, 0xFF0F172A)
        c.rect(cx - 2, my + 6, 4, 1, 0xFF0F172A)

        c.rrect(cx - 68, 8, 136, 22, 0xFF040812, 4)
        c.border(cx - 68, 8, 136, 22, 0xFF22D3EE, 1)
        c.text(cx - 48, 12, "STARFISH", TEXT_PRI, 2)

        c.rect(0, scene_h, W, H - scene_h, BG_MAIN)
        c.rect(0, scene_h, W, 2, 0xFF22D3EE)
        foot = f"STARFISH | {title}"
        c.text(max(8, (W - len(foot) * 6) // 2), scene_h + 12, foot, 0xFF38BDF8, 1)
        pname = self.presets[self.preset_idx].get("name", "INIT") if self.presets else "INIT"
        sub_foot = f"{jingle_name} | {pname}"
        c.text(max(8, (W - len(sub_foot) * 6) // 2), scene_h + 26, sub_foot[:46], TEXT_SEC, 1)
        c.rrect(56, scene_h + 44, W - 112, 10, 0xFF0F1E30, 4)
        pw = int((W - 112) * pct)
        if pw > 4:
            c.rrect(56, scene_h + 44, pw, 10, 0xFF06B6D4, 4)
            c.rect(58, scene_h + 45, max(2, pw - 4), 3, 0xFFA5F3FC)
            c.glow_circle(56 + pw, scene_h + 49, 10, 0xFF22D3EE, 0.7)

    def _draw_kstrip(self, c, specs, accent, start_num):
        kw = (W - 20) // 2
        for i, (lbl, vt, pct) in enumerate(specs):
            col = i // 2
            row = i % 2
            kx = 8 + col * (kw + 4)
            ky = 204 + row * 32
            c.rrect(kx, ky, kw, 28, BG_CARD, 3)
            c.border(kx, ky, kw, 28, dim_col(accent, 0.75), 1)
            c.text(kx + 7, ky + 6, f"K{start_num + i} {lbl}", accent, 1)
            c.text(kx + kw - len(vt) * 6 - 7, ky + 6, vt, TEXT_PRI, 1)
            tw = kw - 14
            c.rect(kx + 7, ky + 19, tw, 4, BG_TRACK)
            fw = int(tw * max(0.0, min(1.0, pct)))
            if fw > 0:
                c.rect(kx + 7, ky + 19, fw, 4, accent)
                c.rect(kx + 7 + max(0, fw - 2), ky + 18, 2, 6, TEXT_PRI)

    def _draw_fx_rack(self, c, x0, y0, pw, ph, t, peak):
        """High-resolution animated 4-card FX visualizer (restores rich motion!)."""
        cards = [
            ("SHIMMER", int(self.ui["shimmer"]), 0xFFC084FC, "shimmer"),
            ("CLOUD",   int(self.ui["cloud"]),   0xFF38BDF8, "cloud"),
            ("DELAY",   int(self.params[P_DELAY_MIX]), 0xFF22D3EE, "delay"),
            ("REVERB",  int(self.params[P_REVERB]),    0xFF34D399, "reverb"),
        ]
        cw = (pw - 30) // 4
        for i, (lbl, val, col, kind) in enumerate(cards):
            cx = x0 + 6 + i * (cw + 6)
            cy = y0 + 10
            ch = ph - 18
            c.rrect(cx, cy, cw, ch, BG_CARD_ALT, 4)
            c.border(cx, cy, cw, ch, dim_col(col, 0.8), 1)

            mx = cx + cw // 2
            my = cy + 44
            vnorm = max(0.0, min(1.0, val / 100.0))

            # Subtle dark dial ring track + active 270-degree arc
            c.ring_arc(mx, my, 27, 135, 270, 0xFF152438, 2)
            tip = c.ring_arc(mx, my, 27, 135, max(4, 270 * vnorm), col, 3)
            if tip:
                c.fill_circle(tip[0], tip[1], 2, TEXT_PRI)

            # Live unique animation inside each dial!
            if kind == "shimmer":
                c.glow_circle(mx, my, 20 + int(peak * 10), col, 0.35 + vnorm * 0.35)
                n_orb = 4 + int(vnorm * 6)
                for oi in range(n_orb):
                    ang = t * (1.8 + oi * 0.25) + oi * (6.283 / n_orb)
                    rad = 9 + math.sin(t * 3.0 + oi) * 4 + vnorm * 8
                    ox = mx + math.cos(ang) * rad
                    oy = my + math.sin(ang) * rad
                    c.fill_circle(ox, oy, 2 if oi % 2 == 0 else 1, TEXT_PRI if oi % 3 == 0 else col)
            elif kind == "cloud":
                c.glow_circle(mx, my, 20, col, 0.28 + vnorm * 0.3)
                for li in range(3):
                    prev = None
                    amp = 3 + vnorm * 5 + peak * 4
                    for s in range(-18, 19, 3):
                        wx = mx + s
                        wy = my - 6 + li * 6 + math.sin(s * 0.22 + t * (2.2 + li * 0.6)) * amp * (1.0 - abs(s) / 22.0)
                        if prev:
                            c.aa_line(prev[0], prev[1], wx, wy, col if li == 1 else TEXT_PRI, 0.9 if li == 1 else 0.55)
                        prev = (wx, wy)
            elif kind == "delay":
                for ri in range(3):
                    phase = (t * (0.9 + vnorm * 0.8) + ri / 3.0) % 1.0
                    rad = 4 + phase * 19
                    c.circle_outline(mx, my, rad, dim_col(col, 1.0 - phase * 0.75), 1.3)
                px_dot = mx + int(math.sin(t * (2.8 + vnorm * 2.0)) * 14)
                c.fill_circle(px_dot, my, 3, TEXT_PRI)
                c.fill_circle(mx - (px_dot - mx), my, 2, col)
            else:  # reverb
                c.glow_circle(mx, my, 18 + int(vnorm * 10 + peak * 8), col, 0.35 + vnorm * 0.35)
                for ri in range(4):
                    ph_r = (t * 0.55 + ri * 0.25) % 1.0
                    rad = 4 + ph_r * 21
                    c.circle_outline(mx, my, rad, dim_col(col, (1.0 - ph_r) * (0.5 + vnorm * 0.5)), 1.0)
                c.fill_circle(mx, my, 3 + int(peak * 4), TEXT_PRI)

            c.text(cx + (cw - len(lbl) * 6) // 2, cy + 80, lbl, TEXT_PRI, 1)
            vt = f"{val}%"
            c.text(cx + (cw - len(vt) * 6) // 2, cy + 94, vt, col, 1)
            bw_bar = cw - 16
            c.rect(cx + 8, cy + ch - 12, bw_bar, 4, BG_TRACK)
            c.rect(cx + 8, cy + ch - 12, int(bw_bar * vnorm), 4, col)

    def _draw_delay_sat(self, c, x0, y0, pw, ph, t):
        """FX 2/3: Animated 10-tap ping-pong delay comb + live tanh saturation curve."""
        dly_mix = self.params[P_DELAY_MIX] / 100.0
        dly_time = self.params[P_DELAY_TIME] / 100.0
        fb = max(0.08, min(0.92, self.ui["feedback"] / 100.0))
        drv = self.params[P_DRIVE] / 100.0

        split = int(pw * 0.67)
        c.text(x0 + 8, y0 + 6, f"ECHO TAPS  FB {int(fb * 100)}%", 0xFF22D3EE, 1)
        c.text(x0 + split + 8, y0 + 6, f"SAT {int(drv * 100)}%", 0xFFFB923C, 1)
        c.rect(x0 + split, y0 + 20, 1, ph - 28, BORDER_DIM)

        # Animated multi-tap echo decay comb
        base_y = y0 + ph - 14
        c.rect(x0 + 8, base_y, split - 16, 1, BORDER_DIM)
        spacing = 16 + dly_time * 26
        pulse_pos = (t * (1.6 - dly_time * 0.8)) % 1.0
        prev_top = None
        for tap in range(10):
            tx = x0 + 18 + int(tap * spacing)
            if tx > x0 + split - 14:
                break
            decay = 1.0 if tap == 0 else (fb ** tap) * (0.4 + dly_mix * 0.6)
            hit = 1.2 if abs(pulse_pos - tap / 9.0) < 0.085 else 1.0
            bh = min(ph - 42, max(4, int(decay * (ph - 46) * hit)))
            col = TEXT_PRI if tap == 0 else (0xFFFB923C if drv > 0.25 else 0xFFFBBF24)
            c.rrect(tx - 4, base_y - bh, 8, bh, col if hit > 1.0 else dim_col(col, max(0.32, decay)), 2)
            if hit > 1.0:
                c.glow_circle(tx, base_y - bh, 9, col, 0.5)
            top = (tx, base_y - bh)
            if prev_top:
                c.aa_line(prev_top[0], prev_top[1], top[0], top[1], 0xFF22D3EE, 0.45)
            prev_top = top

        # Right pane: tanh saturation curve + live traveling point
        sx0 = x0 + split + 10
        sw = pw - split - 20
        sy0 = y0 + 28
        sh = ph - 44
        c.rect(sx0, sy0 + sh // 2, sw, 1, BORDER_DIM)
        c.rect(sx0 + sw // 2, sy0, 1, sh, BORDER_DIM)
        gain = 1.0 + drv * 4.5
        prev = None
        for i in range(48):
            nx = (i / 47.0) * 2.0 - 1.0
            ny = math.tanh(nx * gain)
            px = sx0 + int((i / 47.0) * sw)
            py = sy0 + sh // 2 - int(ny * (sh * 0.44))
            if prev:
                c.aa_line(prev[0], prev[1], px, py, 0xFFFB923C, 1.0)
            prev = (px, py)
        sig_x = math.sin(t * 3.8)
        sig_y = math.tanh(sig_x * gain)
        dx = sx0 + int((sig_x * 0.5 + 0.5) * sw)
        dy = sy0 + sh // 2 - int(sig_y * (sh * 0.44))
        c.glow_circle(dx, dy, 7, 0xFFFB923C, 0.7)
        c.fill_circle(dx, dy, 3, TEXT_PRI)

    def _draw_trance_gate(self, c, x0, y0, pw, ph, t):
        """FX 3/3: Smooth animated 16-step Trance Gate with BPM playhead."""
        gs = int(self.ui["gate_shape"])
        gd = int(self.ui["gate_depth"])
        sm = self.ui["gate_smooth"] / 100.0
        c.text(x0 + 8, y0 + 6, f"TRANCE GATE: {GATE_SHAPES[gs]}", 0xFFE879F9, 1)
        c.text(x0 + pw - 96, y0 + 6, f"{GATE_RATES[int(self.ui['gate_rate'])]}  {gd}%", 0xFFF5D0FE, 1)
        gw = (pw - 24) // 16
        play_f = (t * (self.bpm / 60.0) * 2.0) % 16.0
        play_s = int(play_f)
        pts = []
        for s in range(16):
            if gs == 0:
                amp = 1.0
            elif gs == 1:
                amp = 0.15 if (s % 2 == 1) else 1.0
            elif gs == 2:
                amp = 1.0 if (s % 4 in (0, 2, 3)) else 0.12
            elif gs == 3:
                amp = 0.18 + 0.82 * ((s % 4) / 3.0)
            elif gs == 4:
                amp = 1.0 if s % 3 != 1 else 0.18
            else:
                amp = 0.2 + 0.8 * (0.5 + 0.5 * math.sin(s * 0.55))
            eff = 1.0 - (1.0 - amp) * (gd / 100.0)
            bh = max(8, int((ph - 44) * eff))
            bx = x0 + 12 + s * gw
            by = y0 + ph - 14 - bh
            is_hd = (s == play_s)
            col = 0xFFF5D0FE if is_hd else (0xFFD946EF if eff > 0.55 else 0xFF581C87)
            c.rrect(bx, by, gw - 3, bh, col, 2)
            pts.append((bx + (gw - 3) // 2, by))
        # Smooth contour overlay
        for i in range(len(pts) - 1):
            c.aa_line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 0xFFFDF4FF, 0.4 + sm * 0.6)
        # Moving playhead line
        phx = x0 + 12 + int(play_f * gw)
        c.rect(phx, y0 + 22, 2, ph - 34, 0xFF22D3EE)

    def _draw_dual_filter(self, c, x0, y0, pw, ph, scope, show_mod=False):
        f1c, f1r, f1t = self.params[P_F1_CUTOFF], self.params[P_F1_RES], int(self.params[P_F1_TYPE]) & 3
        f2c, f2r, f2t = self.params[P_F2_CUTOFF], self.params[P_F2_RES], int(self.params[P_F2_TYPE]) & 3
        for fx in range(x0 + 54, x0 + pw - 20, 66):
            c.rect(fx, y0 + 20, 1, ph - 30, 0xFF0E1D2F)
        c.rect(x0 + 6, y0 + ph // 2 + 8, pw - 12, 1, 0xFF0E1D2F)

        def resp(hz, fc, res, ftype):
            r = hz / max(40.0, fc)
            if ftype == 1:
                mag = 1.0 / math.sqrt(1.0 + (r - 1.0 / max(0.04, r)) ** 2 * 2.4)
            elif ftype == 2:
                mag = (r * r) / math.sqrt(1.0 + r ** 4)
            elif ftype == 3:
                mag = min(1.0, abs(r - 1.0 / max(0.04, r)) * 0.9)
            else:
                mag = 1.0 / math.sqrt(1.0 + r ** 4)
            pk = (res / 100.0) * 0.44 * math.exp(-((math.log(max(0.05, r))) ** 2) * 7.5)
            return min(1.22, mag + pk)

        bot = y0 + ph - 12
        npts = 112
        # F1 translucent gradient fill + bright AA stroke
        prev = None
        f1_peak = (0, bot)
        for i in range(npts):
            px = x0 + 6 + int(i * (pw - 12) / (npts - 1))
            hz = 40.0 * ((12500.0 / 40.0) ** (i / float(npts - 1)))
            py = int(bot - resp(hz, f1c, f1r, f1t) * (ph - 44))
            if py < f1_peak[1]:
                f1_peak = (px, py)
            fill_h = max(0, bot - py)
            if fill_h > 0:
                c.rect(px, py, 2 if i < npts - 1 else 1, fill_h, 0xFF062535)
                if fill_h > 10:
                    c.rect(px, py, 2 if i < npts - 1 else 1, 10, 0xFF0C4A6E)
            if prev:
                c.aa_line(prev[0], prev[1], px, py, 0xFF22D3EE, 1.0)
                c.aa_line(prev[0], prev[1] + 1, px, py + 1, 0xFF06B6D4, 0.7)
            prev = (px, py)
        # F2 dashed sky/amber stroke
        prev = None
        for i in range(npts):
            px = x0 + 6 + int(i * (pw - 12) / (npts - 1))
            hz = 40.0 * ((12500.0 / 40.0) ** (i / float(npts - 1)))
            py = int(bot - resp(hz, f2c, f2r, f2t) * (ph - 44))
            if prev and (i % 3 != 2):
                c.aa_line(prev[0], prev[1], px, py, 0xFFFBBF24 if show_mod else 0xFF7DD3FC, 0.9)
            prev = (px, py)
        # Live scope overlay
        if scope is not None:
            for i in range(127):
                sx0 = x0 + 6 + int(i * (pw - 12) / 127)
                sx1 = x0 + 6 + int((i + 1) * (pw - 12) / 127)
                sy0 = int(y0 + ph * 0.56 - max(-1.0, min(1.0, scope[i])) * 36)
                sy1 = int(y0 + ph * 0.56 - max(-1.0, min(1.0, scope[i + 1])) * 36)
                c.aa_line(sx0, sy0, sx1, sy1, 0xFFECFEFF, 0.8)
        c.glow_circle(f1_peak[0], f1_peak[1], 8, 0xFF22D3EE, 0.6)
        c.fill_circle(f1_peak[0], f1_peak[1], 2, TEXT_PRI)
        c.text(x0 + 8, y0 + 6, f"F1 {FILTER_NAMES[f1t]} {self.fmt_val(f1c, 'HZ')}", 0xFF22D3EE, 1)
        rt = ROUTE_NAMES[int(self.params[P_F_ROUTE]) % 3]
        c.text(x0 + pw - 118, y0 + 6, f"F2 {FILTER_NAMES[f2t]} {rt}", 0xFFFDE68A if show_mod else 0xFF7DD3FC, 1)

    def _draw_env_curve(self, c, x0, y0, pw, ph, t):
        bot = y0 + ph - 12
        top = y0 + 24
        for gx in range(x0 + 60, x0 + pw - 16, 72):
            c.rect(gx, top, 1, bot - top, 0xFF0E1D2F)
        c.rect(x0 + 8, bot, pw - 16, 1, BORDER_DIM)

        def eval_pts(a, d, s, r):
            ax = x0 + 10 + int((a / 100.0) * (pw - 24) * 0.24)
            dx = ax + 8 + int((d / 100.0) * (pw - 24) * 0.26)
            sy = bot - int((s / 100.0) * (bot - top))
            sx = max(dx + 22, x0 + int(pw * 0.72))
            rx = min(x0 + pw - 10, sx + 10 + int((r / 100.0) * (pw - 24) * 0.24))
            return [(x0 + 10, bot), (ax, top), (dx, sy), (sx, sy), (rx, bot)]

        def draw_one(pts, col, fill_c):
            # Subtle vertical fill under ADSR segments
            for i in range(len(pts) - 1):
                p0, p1 = pts[i], pts[i + 1]
                span = max(1, p1[0] - p0[0])
                for xx in range(p0[0], p1[0], 2):
                    yy = int(p0[1] + (p1[1] - p0[1]) * ((xx - p0[0]) / float(span)))
                    if bot > yy:
                        c.rect(xx, yy, 2, bot - yy, fill_c)
            for i in range(len(pts) - 1):
                c.aa_line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], col, 1.0)
                c.aa_line(pts[i][0], pts[i][1] + 1, pts[i + 1][0], pts[i + 1][1] + 1, col, 0.8)
            for px, py in pts[1:4]:
                c.glow_circle(px, py, 6, col, 0.5)
                c.fill_circle(px, py, 3, TEXT_PRI)

        fpts = eval_pts(self.params[P_F_ATK], self.params[P_F_DEC], self.params[P_F_SUS], self.params[P_F_REL])
        apts = eval_pts(self.params[P_ATK], self.params[P_DEC], self.params[P_SUS], self.params[P_REL])
        draw_one(fpts, 0xFFFBBF24, 0xFF281A04)
        draw_one(apts, 0xFF22D3EE, 0xFF04222D)

        # Animated traveling playhead dot along AMP curve
        u = (t * 0.45) % 1.0
        seg_idx = min(3, int(u * 4))
        seg_f = u * 4 - seg_idx
        p0, p1 = apts[seg_idx], apts[seg_idx + 1]
        dx = p0[0] + (p1[0] - p0[0]) * seg_f
        dy = p0[1] + (p1[1] - p0[1]) * seg_f
        c.glow_circle(dx, dy, 8, 0xFF22D3EE, 0.75)
        c.fill_circle(dx, dy, 3, TEXT_PRI)

        c.text(x0 + 8, y0 + 6, "AMP ENV", 0xFF22D3EE, 1)
        c.text(x0 + pw - 74, y0 + 6, "FILTER ENV", 0xFFFBBF24, 1)

    def render_left(self, t, scope):
        c = self.cv_a
        c.clear(BG_MAIN)

        if t < self.boot_until:
            title = self.mascot_titles[self.boot_act % len(self.mascot_titles)]
            jname = self.jingle_names[self.boot_jingle % len(self.jingle_names)]
            pct = max(0.0, min(1.0, (t - self.boot_start) / BOOT_SPLASH_SECS))
            self._draw_boot_splash(c, t, title, jname, pct)
            return

        ac_rgb = PAGE_COLORS.get(self.page, (34, 211, 238))
        accent = rgb(*ac_rgb)
        peak = float(self.lib.mp_get_peak())

        # Top 4 button tabs (FX SEL ENV LFO)
        bw = (W - 22) // 4
        for i, pg in enumerate(PAGES[:4]):
            bx = 8 + i * (bw + 2)
            act = (self.page == pg)
            pc = rgb(*PAGE_COLORS[pg])
            c.rrect(bx, 6, bw, 18, pc if act else BG_CARD, 3)
            c.border(bx, 6, bw, 18, TEXT_PRI if act else BORDER_DIM, 1)
            c.text(bx + (bw - len(pg) * 6) // 2, 11, pg, 0xFF040812 if act else pc, 1)

        subs = self.subs_for(self.page)
        sub = self.cur_sub()
        hdr = f"{self.page} {sub + 1}/{len(subs)}" if len(subs) > 1 else self.page
        p_name = self.presets[self.preset_idx].get("name", "INIT PATCH") if self.presets else "STARFISH"
        c.text(8, 31, hdr, accent, 1)
        c.text(92, 31, p_name[:22], TEXT_PRI, 1)
        c.text(392, 31, f"{int(self.params[P_BPM])} BPM", 0xFF4ADE80 if self.playing else 0xFF38BDF8, 1)
        c.rect(8, 46, W - 16, 1, BORDER_DIM)

        x0, y0, pw, ph = 8, 52, W - 16, 144
        c.rrect(x0, y0, pw, ph, BG_CARD, 4)
        c.border(x0, y0, pw, ph, BORDER_DIM, 1)

        sub_title = subs[sub] if sub < len(subs) else self.page

        if self.page == "SEQ":
            cur = self.lib.mp_get_cur_step()
            pw4 = (W - 36) // 4
            ph4 = 29
            rows = [[12, 13, 14, 15], [8, 9, 10, 11], [4, 5, 6, 7], [0, 1, 2, 3]]
            dc = rgb(*DRUM_COLORS[self.sel_drum % 8])
            c.text(14, 58, f"{self.drum_names[self.sel_drum % len(self.drum_names)]} - {sub_title}", dc, 1)
            for ry, row in enumerate(rows):
                for rx, sidx in enumerate(row):
                    sx = 14 + rx * (pw4 + 4)
                    sy = 70 + ry * (ph4 + 3)
                    on = bool(self.lib.mp_get_drum_step(self.sel_drum, sidx))
                    head = self.playing and sidx == cur
                    c.rrect(sx, sy, pw4, ph4, dc if on else (0xFF0E1B2D if sidx % 4 == 0 else 0xFF070D17), 3)
                    c.border(sx, sy, pw4, ph4, TEXT_PRI if head else (TEXT_PRI if on else BORDER_DIM), 1)
                    c.text(sx + 6, sy + 10, str(sidx + 1), 0xFF040812 if on else TEXT_SEC, 1)
        elif self.page == "FX" and sub == 0:
            self._draw_fx_rack(c, x0, y0, pw, ph, t, peak)
        elif self.page == "FX" and sub == 1:
            self._draw_delay_sat(c, x0, y0, pw, ph, t)
        elif self.page == "FX" and sub == 2:
            self._draw_trance_gate(c, x0, y0, pw, ph, t)
        elif self.page == "ENV":
            self._draw_env_curve(c, x0, y0, pw, ph, t)
        elif self.page == "LFO":
            rate = self.params[P_LFO_RATE] if sub == 0 else (self.ui["lfo2_rate"] if sub == 1 else self.params[P_DETUNE])
            dep = self.params[P_LFO_DEPTH] if sub == 0 else (self.ui["lfo2_depth"] if sub == 1 else self.ui["swarm"])
            lbl_pair = f"RT {int(rate)} DP {int(dep)}%" if sub < 2 else f"DET {int(rate)} SW {int(dep)}%"
            c.text(x0 + 8, y0 + 6, f"{sub_title}  {lbl_pair}", 0xFFFBBF24, 1)
            mid_y = int(y0 + ph * 0.56)
            c.rect(x0 + 8, mid_y, pw - 16, 1, BORDER_DIM)
            voices = 3 if sub == 2 else (2 if sub == 1 else 1)
            for vi in range(voices):
                prev = None
                col = 0xFFFBBF24 if vi == 0 else (0xFF22D3EE if vi == 1 else 0xFFF472B6)
                phase_off = vi * 0.85
                for i in range(112):
                    lx = x0 + 8 + int(i * (pw - 16) / 111)
                    ang = i * 0.19 + t * (1.4 + rate / 22.0 + vi * 0.3) + phase_off
                    amp = (20 + dep * 0.34) * (1.0 - vi * 0.18)
                    ly = int(mid_y - math.sin(ang) * amp)
                    if vi == 0 and i % 2 == 0:
                        if ly < mid_y:
                            c.rect(lx, ly, 2, mid_y - ly, 0xFF221804)
                        else:
                            c.rect(lx, mid_y, 2, ly - mid_y, 0xFF221804)
                    if prev:
                        c.aa_line(prev[0], prev[1], lx, ly, col, 1.0 if vi == 0 else 0.7)
                    prev = (lx, ly)
            dot_i = int((t * (16 + rate * 0.45)) % 111)
            dx = x0 + 8 + int(dot_i * (pw - 16) / 111)
            dy = int(mid_y - math.sin(dot_i * 0.19 + t * (1.4 + rate / 22.0)) * (20 + dep * 0.34))
            c.glow_circle(dx, dy, 9, 0xFFFBBF24, 0.75)
            c.fill_circle(dx, dy, 3, TEXT_PRI)
        elif self.page == "EDIT":
            eng = int(self.params[P_OSC_WAVE]) % 6
            uni = int(self.params[P_UNISON])
            c.text(x0 + 8, y0 + 6, f"{self.engines[eng]}  {uni}V  {sub_title}", 0xFFF472B6, 1)
            mid_y = int(y0 + ph * 0.56)
            c.rect(x0 + 8, mid_y, pw - 16, 1, BORDER_DIM)
            # Ghost unison voices + crisp center wave
            for u in range(min(3, uni)):
                prev = None
                det_off = u * (self.params[P_DETUNE] / 100.0) * 0.14
                col = 0xFFF472B6 if u == 0 else 0xFF701A75
                for i in range(112):
                    wx = x0 + 8 + int(i * (pw - 16) / 111)
                    ph_i = (i / 26.0 + t * (0.4 + det_off)) % 1.0
                    val = (ph_i * 2 - 1) if eng in (0, 1) else (0.8 if ph_i < self.params[P_PW] / 100.0 else -0.8) if eng == 2 else (1 - 4 * abs(ph_i - 0.5)) if eng == 3 else math.sin(ph_i * 6.283)
                    wy = int(mid_y - val * (36 - u * 4))
                    if prev:
                        c.aa_line(prev[0], prev[1], wx, wy, col, 1.0 if u == 0 else 0.55)
                    prev = (wx, wy)
        elif self.page == "HOME" and sub == 2:
            bars = [("SYNTH", self.params[P_SYNTH_LVL], 0xFF22D3EE), ("DRUMS", self.params[P_DRUM_LVL], 0xFFF59E0B),
                    ("DELAY", self.params[P_DELAY_MIX], 0xFF38BDF8), ("REVERB", self.params[P_REVERB], 0xFFC084FC)]
            bw_m = (pw - 40) // 4
            for i, (lbl, val, col) in enumerate(bars):
                mx = x0 + 14 + i * (bw_m + 6)
                bh = max(4, int((ph - 44) * val / 100.0))
                c.rrect(mx, y0 + 16, bw_m - 12, ph - 40, BG_TRACK, 3)
                c.rrect(mx, y0 + ph - 24 - bh, bw_m - 12, bh, col, 3)
                c.text(mx, y0 + ph - 16, lbl, TEXT_SEC, 1)
        elif self.page in ("GLO", "ARP", "SAVE") or (self.page == "HOME" and sub == 1):
            c.text(x0 + 10, y0 + 10, sub_title, accent, 2)
            rows = self.active_k14()
            for idx, (lbl, kind, key, lo, hi, unit) in enumerate(rows):
                ry = y0 + 44 + idx * 24
                vt = self.fmt_val(self.get_spec_val(kind, key), unit)
                c.rrect(x0 + 10, ry, pw - 20, 20, BG_CARD_ALT, 3)
                c.text(x0 + 18, ry + 6, f"K{idx + 1}  {lbl}", TEXT_SEC, 1)
                c.text(x0 + pw - 22 - len(vt) * 6, ry + 6, vt, TEXT_PRI, 1)
        else:
            self._draw_dual_filter(c, x0, y0, pw, ph, scope, show_mod=(self.page == "SEL" and sub == 1))

        if self.file_since is not None:
            held = time.monotonic() - self.file_since
            rem = max(0.0, FILE_HOLD_SECS - held)
            pct = max(0.0, min(1.0, held / FILE_HOLD_SECS))
            c.rrect(24, 96, W - 48, 48, 0xFF1A0F04, 5)
            c.border(24, 96, W - 48, 48, 0xFFF59E0B, 2)
            msg = f"HOLD FILE: EXIT IN {rem:.1f}S"
            c.text((W - len(msg) * 6) // 2, 108, msg, 0xFFFDE68A, 1)
            c.rect(40, 126, W - 80, 8, 0xFF451A03)
            c.rect(40, 126, int((W - 80) * pct), 8, 0xFFF59E0B)
        elif self.hud_text and t < self.hud_until:
            wbox = len(self.hud_text) * 6 + 20
            bx = max(12, (W - wbox) // 2)
            c.rrect(bx, 170, wbox, 20, BG_MAIN, 3)
            c.border(bx, 170, wbox, 20, accent, 1)
            c.text(bx + 10, 176, self.hud_text, TEXT_PRI, 1)

        kdisp = []
        for lbl, kind, key, lo, hi, unit in self.active_k14():
            val = self.get_spec_val(kind, key)
            pct = (val - lo) / max(0.001, hi - lo)
            kdisp.append((lbl, self.fmt_val(val, unit), pct))
        self._draw_kstrip(c, kdisp, accent, 1)

    def render_right(self, t, scope):
        c = self.cv_b
        c.clear(BG_MAIN)
        pal = self.vis_palettes[self.vis_kit % len(self.vis_palettes)]
        base_cols = [hex_to_rgb(x) for x in pal.get("colors", ["#F59E0B", "#D97706", "#7C2D12", "#FDE68A"])]
        cols = [hue_rotate(bc, self.vis_hue) for bc in base_cols]
        c0_t, c1_t, c2_t = cols[0], cols[1 % len(cols)], cols[2 % len(cols)]
        c3_t = cols[3 % len(cols)]
        c0, c1, c2, c3 = rgb(*c0_t), rgb(*c1_t), rgb(*c2_t), rgb(*c3_t)

        if t < self.boot_until:
            c.vgrad(0, 0, W, H, (2, 6, 18), (6, 22, 42), step=2)
            cx, cy = W // 2, 118
            pulse = int(math.sin(t * 3.4) * 6)
            c.glow_circle(cx, cy, 80 + pulse, 0xFF22D3EE, 0.45)
            c.circle_outline(cx, cy, 62 + pulse, 0xFF0E7490, 2.0)
            c.circle_outline(cx, cy, 44 + pulse // 2, 0xFF22D3EE, 2.0)
            c.circle_outline(cx, cy, 26, 0xFFA5F3FC, 1.5)
            title = "SYNTH STAGE"
            c.text((W - len(title) * 12) // 2, 26, title, TEXT_PRI, 2)
            sub_a = f"{len(self.presets)} ROM PRESETS | {len(self.drum_patterns)} PATTERNS"
            c.text((W - len(sub_a) * 6) // 2, 206, sub_a, 0xFF38BDF8, 1)
            sub_b = "HOLD FILE 1.5S TO EXIT"
            c.text((W - len(sub_b) * 6) // 2, 224, sub_b, 0xFFFDE68A, 1)
            return

        bw = (W - 22) // 4
        for i, pg in enumerate(PAGES[4:8]):
            bx = 8 + i * (bw + 2)
            act = (self.page == pg)
            pc = rgb(*PAGE_COLORS[pg])
            c.rrect(bx, 6, bw, 18, pc if act else BG_CARD, 3)
            c.border(bx, 6, bw, 18, TEXT_PRI if act else BORDER_DIM, 1)
            c.text(bx + (bw - len(pg) * 6) // 2, 11, pg, 0xFF040812 if act else pc, 1)

        if self.browser_open and self.presets:
            c.text(8, 31, f"PRESET BROWSER ({self.preset_idx + 1}/{len(self.presets)})", 0xFF22D3EE, 1)
            c.rect(8, 45, W - 16, 1, BORDER_DIM)
            start = max(0, min(len(self.presets) - 8, self.preset_idx - 3))
            for row in range(min(8, len(self.presets))):
                idx = start + row
                p = self.presets[idx]
                ry = 52 + row * 26
                sel = (idx == self.preset_idx)
                c.rrect(8, ry, W - 16, 23, 0xFF0E7490 if sel else BG_CARD, 3)
                c.border(8, ry, W - 16, 23, TEXT_PRI if sel else BORDER_DIM, 1)
                c.text(14, ry + 8, f"{idx + 1:03d} {p.get('name', 'PATCH')[:28]}", TEXT_PRI if sel else TEXT_SEC, 1)
            return

        if self.page == "SEQ":
            c.text(8, 31, f"8-TRACK DRUM GRID  {self.bpm} BPM  K{self.drum_kit + 1}", 0xFFF59E0B, 1)
            c.rect(8, 45, W - 16, 1, BORDER_DIM)
            cur = self.lib.mp_get_cur_step()
            sw = (W - 44) // 16
            for v in range(8):
                ry = 51 + v * 26
                vc = rgb(*DRUM_COLORS[v % 8])
                sel = (v == self.sel_drum)
                c.rrect(8, ry, 24, 22, vc if sel else BG_CARD_ALT, 2)
                c.text(14, ry + 7, self.drum_names[v % len(self.drum_names)][:2], 0xFF040812 if sel else vc, 1)
                for s in range(16):
                    sx = 36 + s * sw
                    on = bool(self.lib.mp_get_drum_step(v, s))
                    head = self.playing and s == cur
                    c.rrect(sx, ry, sw - 2, 22, vc if on else (0xFF102032 if s % 4 == 0 else BG_CARD), 2)
                    if head:
                        c.border(sx, ry, sw - 2, 22, TEXT_PRI, 1)
            return

        # High-Resolution Kaleidoscope / Landscape Music-Reactive Stage!
        peak = float(self.lib.mp_get_peak())
        c.text(8, 31, f"{self.vis_kit + 1}/{len(self.vis_palettes)} {pal.get('title', 'STAGE')[:18]}", c0, 1)
        c.text(350, 31, f"I{self.vis_intens} H{self.vis_hue} C{self.vis_chaos}", TEXT_SEC, 1)

        sx, sy, sw, sh = 8, 46, W - 16, 152
        energy = 0.4 + (self.vis_intens / 100.0) * 0.95 + peak * 1.8
        dark_sky = (int(c2_t[0] * 0.16), int(c2_t[1] * 0.16), int(c2_t[2] * 0.24))
        mid_sky = (int(c1_t[0] * 0.42), int(c1_t[1] * 0.42), int(c1_t[2] * 0.48))
        c.vgrad(sx, sy, sw, sh, dark_sky, mid_sky, step=2)

        # Glowing central sun + rotating harmonic kaleidoscope petals
        ox = W // 2 + int(math.sin(t * 0.42) * 32)
        oy = sy + 64
        r_outer = int(26 + peak * 24 + math.sin(t * 2.0) * 4 * energy)
        c.glow_circle(ox, oy, r_outer + 34, c0, 0.45)
        folds = 6 + int(self.vis_chaos * 0.06)
        for f in range(folds):
            ang = t * (0.35 + self.vis_intens / 180.0) + f * (6.283 / folds)
            px = ox + math.cos(ang) * (r_outer + 18 + peak * 16)
            py = oy + math.sin(ang) * (r_outer + 12 + peak * 12)
            c.aa_line(ox, oy, px, py, c3 if f % 2 == 0 else c0, 0.7)
            c.fill_circle(px, py, 2, c3)
        c.fill_circle(ox, oy, r_outer, c0)
        c.fill_circle(ox, oy, max(8, r_outer - 10), c3)

        # Smooth 2px layered dune/wave ribbons (no coarse 8px stair-steps!)
        strip_w = 4
        for lidx, (lcol, base_off, spd, amp, freq) in enumerate((
            (rgb(*lerp_rgb(c1_t, (4, 6, 14), 0.35)), 96, 0.9, 15, 0.022),
            (rgb(*lerp_rgb(c2_t, c0_t, 0.30)), 118, -1.35, 17, 0.030),
            (rgb(*lerp_rgb(dark_sky, c0_t, 0.16)), 136, 1.85, 11, 0.038),
        )):
            bot_y = sy + sh - 1
            for px in range(sx, sx + sw, strip_w):
                si = ((px - sx) // strip_w) & 127
                s_mod = abs(scope[si]) * 28.0 if scope is not None else 0.0
                wy = int(sy + base_off + math.sin(px * freq + t * spd) * amp * min(1.8, energy) * 0.62 - s_mod * 0.5)
                wy = max(sy + 48, min(bot_y - 2, wy))
                c.rect(px, wy, min(strip_w, sx + sw - px), bot_y - wy, lcol)
                c.rect(px, wy, min(strip_w, sx + sw - px), 2, c0 if lidx == 2 else c3)

        # Glowing drifting starlight particles
        n_part = 10 + int(self.vis_chaos * 0.25)
        for i in range(min(n_part, len(self.particles))):
            px0, py0, spd, ph = self.particles[i]
            px = sx + int(((px0 + t * 0.055 * spd * (1.0 + self.vis_chaos / 75.0)) % 1.0) * (sw - 8))
            py = sy + 8 + int(((py0 + math.sin(t * spd + ph) * 0.09) % 0.86) * (sh - 20))
            c.rect(px, py, 2 if i % 3 else 3, 2 if i % 3 else 3, c3 if (i & 1) else c0)

        c.border(sx, sy, sw, sh, dim_col(c0, 0.85), 1)

        vk_specs = [
            ("ART KIT", pal.get("title", "KIT")[:11], self.vis_kit / max(1, len(self.vis_palettes) - 1)),
            ("INTENS", f"{self.vis_intens}%", self.vis_intens / 100.0),
            ("HUE", f"{self.vis_hue}", self.vis_hue / 360.0),
            ("CHAOS", f"{self.vis_chaos}%", self.vis_chaos / 100.0),
        ]
        self._draw_kstrip(c, vk_specs, c0, 5)


def main():
    parser = argparse.ArgumentParser(description="STARFISH native runner on Maschine+")
    parser.add_argument("--gain", type=float, default=1.6, help="Master output gain (default 1.6)")
    parser.add_argument("--stats", type=float, default=10.0, help="Stats log interval in seconds")
    parser.add_argument("--log", default=None, help="Optional log file path")
    args = parser.parse_args()

    logfile = open(args.log, "a", buffering=1) if args.log else None

    def say(msg):
        if logfile:
            logfile.write(msg + "\n")
        print(msg, flush=True)

    so_path = os.path.join(HERE, "libstarfish_dsp.so")
    if not os.path.isfile(so_path):
        say(f"ERROR: {so_path} not found. Run bash run.sh or download from GitHub Actions.")
        sys.exit(1)

    nimh = load_demo()
    lib = ctypes.CDLL(so_path)
    lib.mp_set_gain.argtypes = (ctypes.c_float,)
    lib.mp_set_param.argtypes = (ctypes.c_int, ctypes.c_float)
    lib.mp_note.argtypes = (ctypes.c_int, ctypes.c_int)
    lib.mp_set_playing.argtypes = (ctypes.c_int,)
    lib.mp_set_drum_step.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_int)
    lib.mp_get_drum_step.argtypes = (ctypes.c_int, ctypes.c_int)
    lib.mp_get_drum_step.restype = ctypes.c_int
    lib.mp_trigger_drum.argtypes = (ctypes.c_int, ctypes.c_int)
    lib.mp_get_cur_step.restype = ctypes.c_int
    lib.mp_get_peak.restype = ctypes.c_float
    lib.mp_get_scope.argtypes = (ctypes.POINTER(ctypes.c_float),)
    lib.mp_stats.argtypes = (ctypes.POINTER(ctypes.c_uint32),)

    lib.mp_set_gain(args.gain)
    lib.mp_boot()

    data = load_presets()
    app = StarfishApp(nimh, lib, data, say)
    stop = threading.Event()
    reports = queue.Queue()

    def on_sig(sig, frame):
        say(f"STOPPED by signal {sig}")
        stop.set()

    for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(s, on_sig)

    hid = fb_l = fb_r = None
    try:
        hid = nimh.HidInterface()
        fb_l = nimh.Framebuffer("left")
        say(f"fb_l: name={getattr(fb_l,'name','?')} w={getattr(fb_l,'width','?')} h={getattr(fb_l,'height','?')} stride={getattr(fb_l,'fb_stride','?')} x={getattr(fb_l,'fb_x','?')} y={getattr(fb_l,'fb_y','?')} mm={len(fb_l.mm)}")
        fb_r = None
        try:
            fb_r = nimh.Framebuffer("right")
            say(f"fb_r: name={getattr(fb_r,'name','?')} w={getattr(fb_r,'width','?')} h={getattr(fb_r,'height','?')} stride={getattr(fb_r,'fb_stride','?')} x={getattr(fb_r,'fb_x','?')} y={getattr(fb_r,'fb_y','?')} mm={len(fb_r.mm)}")
        except Exception as e:
            say(f"NI right display failed ({e}); trying raw /dev/fb1 fallback...")
            if os.path.exists("/dev/fb1"):
                try:
                    fb_r = RawLinuxFB("/dev/fb1", "raw_right")
                    say(f"fb_r fallback /dev/fb1: w={fb_r.width} h={fb_r.height} stride={fb_r.fb_stride} mm={len(fb_r.mm)}")
                except Exception as e2:
                    say(f"Raw /dev/fb1 fallback failed: {e2}")

        say(f"FILE bits={app.file_bits} mapped_pages={sorted(app.button_map.values())}")
        hid.write_report(nimh.REPORT_COMMAND, nimh.STANDALONE_MODE)
        app.on_report(hid.get_input_report(nimh.REPORT_CONTROLS, nimh.CONTROLS_LENGTH), initial=True)

        def reader():
            try:
                os.sched_setscheduler(0, os.SCHED_FIFO, os.sched_param(getattr(nimh, "READER_PRIORITY", 10)))
            except OSError:
                pass
            while not stop.is_set():
                try:
                    rep = hid.read_report(nimh.READ_TIMEOUT_MS)
                except OSError as e:
                    say(f"HID read failed: {e}")
                    reports.put(e)
                    return
                if rep:
                    if rep[0] == nimh.REPORT_PADS:
                        try:
                            app.on_report(rep)
                        except Exception:
                            say("PAD ERROR:\n" + traceback.format_exc())
                    else:
                        reports.put(rep)

        threading.Thread(target=reader, daemon=True).start()
        lib.mp_audio_start()
        time.sleep(0.2)
        err = lib.mp_audio_error()
        if err:
            say(f"AUDIO ERROR {err} (check STARFISH_ALSA_DEV, default plughw:0,0)")

        leds = bytearray(nimh.NUM_LEDS)
        sent = [None, None]
        scope_buf = (ctypes.c_float * 128)()
        stats_buf = (ctypes.c_uint32 * 5)()
        app.boot_start = time.monotonic()
        app.boot_until = app.boot_start + BOOT_SPLASH_SECS
        next_stats = app.boot_start + (args.stats or 1e9)
        say("STARFISH running on Maschine+. Hold FILE 1.5s or Ctrl-C to quit.")

        while not stop.is_set():
            deadline = time.monotonic() + 1.0 / 24.0
            while True:
                try:
                    rep = reports.get(timeout=max(0.0, deadline - time.monotonic()))
                except queue.Empty:
                    break
                if isinstance(rep, OSError):
                    raise rep
                app.on_report(rep)
            if app.file_since is not None and time.monotonic() - app.file_since >= FILE_HOLD_SECS:
                say("STOPPED: FILE held 1.5s")
                break
            now = time.monotonic()
            lib.mp_get_scope(scope_buf)
            app.render_left(now, scope_buf)
            app.cv_a.blit_to(fb_l)
            if fb_r:
                app.render_right(now, scope_buf)
                app.cv_b.blit_to(fb_r)
            leds[:] = bytes(nimh.NUM_LEDS)
            app.update_leds(leds)
            for i, (rid, part) in enumerate(((nimh.REPORT_LEDS_1, bytes(leds[:nimh.LED_REPORT_SPLIT])),
                                             (nimh.REPORT_LEDS_2, bytes(leds[nimh.LED_REPORT_SPLIT:])))):
                if part != sent[i]:
                    hid.write_report(rid, part)
                    sent[i] = part
            if args.stats and now >= next_stats:
                next_stats += args.stats
                lib.mp_stats(stats_buf)
                say(f"audio: load {stats_buf[2]}% worst {stats_buf[3]/1000:.1f}ms xruns {stats_buf[0]} peak {stats_buf[4]}%")
    except BaseException:
        say("ERROR:\n" + traceback.format_exc())
        raise
    finally:
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        stop.set()
        lib.mp_audio_stop()
        if fb_l:
            clear_hw_fb(fb_l)
        if fb_r:
            clear_hw_fb(fb_r)
        try:
            if hid:
                hid.write_report(nimh.REPORT_LEDS_1, bytes(nimh.LED_REPORT_SPLIT))
                hid.write_report(nimh.REPORT_LEDS_2, bytes(nimh.NUM_LEDS - nimh.LED_REPORT_SPLIT))
        except OSError:
            pass
        for h in (fb_r, fb_l, hid):
            if h:
                h.close()
        if logfile:
            logfile.close()


if __name__ == "__main__":
    main()
