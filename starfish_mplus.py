#!/usr/bin/env python3
"""STARFISH on Maschine+ — Native dual 480x272 framebuffer synth + 8-track drum runner.

Reuses NI's /usr/bin/ni-maschine-plus-demo for verified USB HID, LEDs, and dual 480x272
XRGB32 framebuffers, paired with libstarfish_dsp.so (C99 ALSA polyphonic synth + drums).

Features:
- Full sub-page cycling on ALL top buttons: FX (1/3) SEL (1/2) ENV (1/2) LFO (1/3)
  EDIT (1/3) GLO (1/4) ARP (1/3) SEQ (1/4) + PAD_MODE=HOME (1/3) + KEYBOARD=SAVE.
- Rich randomized 480x272 boot splash (6 mascot scenes + ocean/sky gradients + progress bar).
- Vibrant music-reactive Screen 2 visual stage (sky gradient, pulsing sun/orb, 3 filled
  layered dune/wave ribbons, BPM horizon grid, chaos particles, live hue shift, 10 palettes).
- Full-height 8-track x 16-step drum grid on Screen 2 + 4x4 pad grid on Screen 1 in SEQ mode.
- Safe FILE hold (1.5s with live countdown bar) + clears both framebuffers cleanly on exit.
"""
import argparse
import ctypes
import importlib.machinery
import importlib.util
import json
import math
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
    "FX":   (168, 85, 247),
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


def rgb(r, g, b):
    return (int(max(0, min(255, r))) << 16) | (int(max(0, min(255, g))) << 8) | int(max(0, min(255, b)))


def lerp_rgb(c1, c2, t):
    t = max(0.0, min(1.0, t))
    return (
        int(c1[0] + (c2[0] - c1[0]) * t),
        int(c1[1] + (c2[1] - c1[1]) * t),
        int(c1[2] + (c2[2] - c1[2]) * t),
    )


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


class Canvas:
    """Fast 480x272 XRGB32 software framebuffer blitted straight into NI's mmap."""
    def __init__(self, w=W, h=H):
        self.w = w
        self.h = h
        self.buf = bytearray(w * h * 4)

    def clear(self, color=0x040B14):
        px = struct.pack("<I", color)
        self.buf[:] = px * (self.w * self.h)

    def rect(self, x, y, w, h, color):
        x0 = max(0, int(x))
        y0 = max(0, int(y))
        x1 = min(self.w, int(x + w))
        y1 = min(self.h, int(y + h))
        if x1 <= x0 or y1 <= y0:
            return
        row = struct.pack("<I", color) * (x1 - x0)
        stride = self.w * 4
        off = y0 * stride + x0 * 4
        rw = len(row)
        for _ in range(y1 - y0):
            self.buf[off:off + rw] = row
            off += stride

    def vgrad(self, x, y, w, h, c_top, c_bot, step=2):
        x0 = max(0, int(x))
        x1 = min(self.w, int(x + w))
        y0 = max(0, int(y))
        y1 = min(self.h, int(y + h))
        span = max(1, y1 - y0)
        rw = x1 - x0
        if rw <= 0 or span <= 0:
            return
        stride = self.w * 4
        for yy in range(y0, y1, step):
            col = rgb(*lerp_rgb(c_top, c_bot, (yy - y0) / span))
            row = struct.pack("<I", col) * rw
            rlen = len(row)
            for sy in range(min(step, y1 - yy)):
                off = (yy + sy) * stride + x0 * 4
                self.buf[off:off + rlen] = row

    def fill_circle(self, cx, cy, r, color):
        cx, cy, r = int(cx), int(cy), int(r)
        if r <= 0:
            return
        stride = self.w * 4
        r2 = r * r
        px4 = struct.pack("<I", color)
        for dy in range(-r, r + 1, 1):
            py = cy + dy
            if py < 0 or py >= self.h:
                continue
            dx = int(math.sqrt(max(0, r2 - dy * dy)))
            x0 = max(0, cx - dx)
            x1 = min(self.w, cx + dx + 1)
            if x1 > x0:
                off = py * stride + x0 * 4
                self.buf[off:off + (x1 - x0) * 4] = px4 * (x1 - x0)

    def fill_ellipse(self, cx, cy, rx, ry, color):
        cx, cy, rx, ry = int(cx), int(cy), max(1, int(rx)), max(1, int(ry))
        stride = self.w * 4
        px4 = struct.pack("<I", color)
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
                off = py * stride + x0 * 4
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
        while True:
            self.rect(x0, y0, thick, thick, color)
            if x0 == x1 and y0 == y1:
                break
            e2 = err * 2
            if e2 > -dy:
                err -= dy
                x0 += sx
            if e2 < dx:
                err += dx
                y0 += sy

    def text(self, x, y, s, color=0xF8FAFC, scale=1):
        cx = int(x)
        cy = int(y)
        sc = max(1, int(scale))
        px = struct.pack("<I", color) * sc
        stride = self.w * 4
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
                            off = py * stride + px0 * 4
                            for sy in range(sc):
                                self.buf[off + sy * stride:off + sy * stride + sc * 4] = px
            cx += 6 * sc

    def blit_to(self, fb):
        """Copies 480x272 XRGB32 safely into NI's Framebuffer mmap."""
        fb_stride = getattr(fb, "fb_stride", self.w * 4)
        dst_x = max(0, int(getattr(fb, "fb_x", 0)))
        dst_y = max(0, int(getattr(fb, "fb_y", 0)))
        max_bytes = len(fb.mm)
        copy_w = min(self.w, max(0, (fb_stride // 4) - dst_x))
        row_bytes = copy_w * 4
        src_stride = self.w * 4
        src = memoryview(self.buf)
        dst_off_x = dst_x * 4
        for y in range(self.h):
            d0 = (dst_y + y) * fb_stride + dst_off_x
            if d0 + row_bytes > max_bytes:
                break
            s0 = y * src_stride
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
        fb_stride = getattr(fb, "fb_stride", W * 4)
        dst_x = max(0, int(getattr(fb, "fb_x", 0)))
        dst_y = max(0, int(getattr(fb, "fb_y", 0)))
        copy_w = min(W, max(0, (fb_stride // 4) - dst_x))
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

        # Random boot mascot theme each launch
        rng = random.Random()
        self.boot_act = rng.randrange(len(self.mascot_titles))
        self.boot_jingle = rng.randrange(len(self.jingle_names))
        self.boot_start = time.monotonic()
        self.boot_until = self.boot_start + BOOT_SPLASH_SECS

        # Precompute starfield & particle seeds for smooth low-CPU rendering
        self.stars = [(rng.randint(14, W - 14), rng.randint(28, 178), rng.randint(1, 2), rng.random() * 6.28) for _ in range(34)]
        self.particles = [(rng.random(), rng.random(), rng.uniform(0.3, 1.0), rng.uniform(0.0, 6.28)) for _ in range(28)]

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
        # Software/UI params for extra sub-pages (HOME 2/3, FX 3/3, GLO, ARP, LFO 2/3)
        self.ui = {
            "tilt": 0.0, "width": 100.0, "gain_db": 0.0, "punch": 25.0,
            "shimmer": 45.0, "cloud": 35.0,
            "gate_shape": 0, "gate_rate": 1, "gate_depth": 75, "gate_smooth": 25,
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
        for uk, pk in (("shimmer", "shimmer"), ("cloud", "cloud"), ("gateShape", "gate_shape"),
                       ("gateRate", "gate_rate"), ("gateDepth", "gate_depth"), ("gateSmooth", "gate_smooth")):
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
        self.hud_text = str(text)[:26]
        self.hud_until = time.monotonic() + dur

    def active_k14(self):
        """Returns 4 knob specs: (label, target_kind, key_or_pid, lo, hi, unit)."""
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
                        ("REVERB", "p", P_REVERB, 0, 100, "%"), ("DRIVE", "p", P_DRIVE, 0, 100, "%")]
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
                            # Cycle sub-page menu on repeat press!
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

            # Check FILE hold safely across all candidate bit indices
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
            ((124, 45, 18), (249, 115, 22), (14, 116, 144)),   # BEACH CHILLIN
            ((6, 10, 32), (26, 22, 68), (15, 23, 42)),        # MOON EXPLORER
            ((4, 24, 48), (10, 56, 92), (4, 18, 36)),         # SUB CAPTAIN
            ((18, 12, 34), (58, 28, 42), (24, 16, 20)),       # CAMPFIRE JAM
            ((24, 8, 52), (142, 32, 118), (14, 16, 48)),      # ROCKET SKATER
            ((28, 16, 12), (92, 46, 24), (20, 12, 10)),       # STARFISH CHEF
        ]
        sky_t, sky_m, gnd = pal_sets[act]
        scene_h = 204
        c.vgrad(0, 0, W, 134, sky_t, sky_m, step=3)
        c.vgrad(0, 134, W, scene_h - 134, sky_m, gnd, step=3)

        # Twinkling stars / bubbles
        for sx, sy, sr, ph in self.stars:
            tw = 0.5 + 0.5 * math.sin(t * 2.6 + ph)
            if tw > 0.35:
                col = rgb(180 + 75 * tw, 220 + 35 * tw, 255) if act != 0 else rgb(255, 228, 160)
                if act == 2:
                    by = (sy - int(t * 18 + ph * 9)) % (scene_h - 16) + 8
                    c.border(sx - sr, by - sr, sr * 2 + 2, sr * 2 + 2, 0x7DD3FC, 1)
                else:
                    c.rect(sx, sy, sr, sr, col)

        cx, cy = W // 2, 112
        # Scene centerpiece
        if act == 2:
            # SUB CAPTAIN — round yellow submarine + circular porthole + rivets
            c.fill_ellipse(cx, cy + 4, 118, 56, 0xEAB308)
            c.fill_ellipse(cx, cy - 2, 110, 44, 0xFACC15)
            c.rect(cx - 26, cy - 64, 52, 22, 0xCA8A04)
            c.fill_circle(cx, cy + 2, 42, 0xFEF08A)
            c.fill_circle(cx, cy + 2, 34, 0x0C1A2E)
            for rx in (-92, -68, 68, 92):
                c.fill_circle(cx + rx, cy + 4, 3, 0x713F12)
        elif act == 0:
            # BEACH CHILLIN — big glowing sunset + ocean shimmer bands
            c.fill_circle(cx, 128, 52, 0xFDE047)
            c.fill_circle(cx, 128, 42, 0xFEF08A)
            for i in range(6):
                ry = 140 + i * 10
                rw = 140 - i * 14 + int(math.sin(t * 3 + i) * 16)
                c.rect(cx - rw // 2, ry, rw, 3, 0xFDE68A)
        elif act == 1:
            # MOON EXPLORER — glowing Earth + cratered moon arc
            c.fill_circle(386, 56, 22, 0x2563EB)
            c.fill_circle(382, 52, 12, 0x34D399)
            c.fill_ellipse(cx, 206, 240, 62, 0x64748B)
            c.fill_ellipse(cx, 212, 232, 52, 0x94A3B8)
        elif act == 4:
            # ROCKET SKATER — synthwave sun + glowing perspective grid
            c.fill_circle(cx, 108, 46, 0xF43F5E)
            c.fill_circle(cx, 102, 38, 0xFBBF24)
            for yy in range(138, scene_h, 12):
                c.rect(0, yy, W, 1, 0xE879F9)
            for lx in range(-4, 5):
                c.line(cx + lx * 18, 134, cx + lx * 82, scene_h, 0x22D3EE, 1)
        else:
            # Warm radial glow pool
            c.fill_circle(cx, cy + 6, 58, rgb(*lerp_rgb(sky_m, (251, 191, 36), 0.55)))
            c.fill_circle(cx, cy + 6, 40, 0xFDE68A)

        # Cute rounded Starfish mascot centered in scene
        bob = int(math.sin(t * 3.8) * 4)
        my = cy + 2 + bob
        for i in range(5):
            ang = -math.pi / 2 + i * (2.0 * math.pi / 5.0) + math.sin(t * 2.0) * 0.06
            ax = cx + int(math.cos(ang) * 20)
            ay = my + int(math.sin(ang) * 20)
            c.fill_circle(ax, ay, 11, 0xF59E0B)
            c.fill_circle(ax, ay, 9, 0xFCD34D)
        c.fill_circle(cx, my, 17, 0xFCD34D)
        # Smiling eyes, cheeks, smile
        c.rect(cx - 8, my - 4, 4, 3, 0x0F172A)
        c.rect(cx + 4, my - 4, 4, 3, 0x0F172A)
        c.rect(cx - 12, my + 1, 4, 2, 0xF97316)
        c.rect(cx + 8, my + 1, 4, 2, 0xF97316)
        c.rect(cx - 4, my + 4, 8, 2, 0x0F172A)
        c.rect(cx - 2, my + 6, 4, 1, 0x0F172A)
        # Top STARFISH badge
        c.rect(cx - 66, 8, 132, 22, 0x060B16)
        c.border(cx - 66, 8, 132, 22, 0x22D3EE, 1)
        c.text(cx - 48, 12, "STARFISH", 0xF8FAFC, 2)
        # Footer plate + progress bar
        c.rect(0, scene_h, W, H - scene_h, 0x060B16)
        c.rect(0, scene_h, W, 2, 0x22D3EE)
        foot = f"STARFISH | {title}"
        c.text(max(8, (W - len(foot) * 6) // 2), scene_h + 12, foot, 0x38BDF8, 1)
        sub_foot = f"{jingle_name} | {self.presets[self.preset_idx].get('name', 'INIT') if self.presets else 'INIT'}"
        c.text(max(8, (W - len(sub_foot) * 6) // 2), scene_h + 26, sub_foot[:46], 0xCBD5E1, 1)
        c.rect(56, scene_h + 44, W - 112, 10, 0x1E293B)
        c.rect(56, scene_h + 44, int((W - 112) * pct), 10, 0x22D3EE)
        c.rect(56, scene_h + 44, int((W - 112) * pct), 3, 0xA5F3FC)

    def _draw_kstrip(self, c, specs, accent, start_num):
        kw = (W - 20) // 2
        for i, (lbl, vt, pct) in enumerate(specs):
            col = i // 2
            row = i % 2
            kx = 8 + col * (kw + 4)
            ky = 204 + row * 32
            c.rect(kx, ky, kw, 28, 0x061320)
            c.border(kx, ky, kw, 28, accent, 1)
            c.text(kx + 6, ky + 5, f"K{start_num + i} {lbl}", accent, 1)
            c.text(kx + kw - len(vt) * 6 - 6, ky + 5, vt, 0xF8FAFC, 1)
            c.rect(kx + 6, ky + 19, kw - 12, 4, 0x0F2740)
            c.rect(kx + 6, ky + 19, int((kw - 12) * max(0.0, min(1.0, pct))), 4, accent)

    def _draw_dual_filter(self, c, x0, y0, pw, ph, scope, show_mod=False):
        f1c, f1r, f1t = self.params[P_F1_CUTOFF], self.params[P_F1_RES], int(self.params[P_F1_TYPE]) & 3
        f2c, f2r, f2t = self.params[P_F2_CUTOFF], self.params[P_F2_RES], int(self.params[P_F2_TYPE]) & 3
        # Grid hairlines
        for fx in range(x0 + 48, x0 + pw - 20, 68):
            c.rect(fx, y0 + 18, 1, ph - 26, 0x10243A)
        c.rect(x0 + 4, y0 + ph // 2 + 6, pw - 8, 1, 0x10243A)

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
            pk = (res / 100.0) * 0.42 * math.exp(-((math.log(max(0.05, r))) ** 2) * 7.5)
            return min(1.25, mag + pk)

        npts = 110
        for is_f2 in (True, False):
            fc, res, ft = (f2c, f2r, f2t) if is_f2 else (f1c, f1r, f1t)
            col = 0x38BDF8 if is_f2 else 0x22D3EE
            prev = None
            for i in range(npts):
                px = x0 + 6 + int(i * (pw - 12) / (npts - 1))
                hz = 40.0 * ((12500.0 / 40.0) ** (i / float(npts - 1)))
                py = int(y0 + ph - 12 - resp(hz, fc, res, ft) * (ph - 44))
                if not is_f2 and i % 2 == 0:
                    c.rect(px, py, 2, max(1, y0 + ph - 12 - py), 0x0A3244)
                if prev and (not is_f2 or i % 2 == 0):
                    c.line(prev[0], prev[1], px, py, col, 1 if is_f2 else 2)
                prev = (px, py)
        # Live scope overlay
        if scope is not None:
            for i in range(127):
                sx0 = x0 + 6 + int(i * (pw - 12) / 127)
                sx1 = x0 + 6 + int((i + 1) * (pw - 12) / 127)
                sy0 = int(y0 + ph * 0.56 - max(-1.0, min(1.0, scope[i])) * 36)
                sy1 = int(y0 + ph * 0.56 - max(-1.0, min(1.0, scope[i + 1])) * 36)
                c.line(sx0, sy0, sx1, sy1, 0xECFEFF, 1)
        c.text(x0 + 6, y0 + 6, f"F1 {FILTER_NAMES[f1t]} {self.fmt_val(f1c, 'HZ')}", 0x67E8F9, 1)
        rt = ROUTE_NAMES[int(self.params[P_F_ROUTE]) % 3]
        c.text(x0 + pw - 166, y0 + 6, f"F2 {FILTER_NAMES[f2t]} {rt}", 0xFDE68A if show_mod else 0x7DD3FC, 1)

    def _draw_env_curve(self, c, x0, y0, pw, ph):
        def draw_one(a, d, s, r, col, fill_col):
            ax = x0 + 10 + int((a / 100.0) * (pw - 24) * 0.24)
            dx = ax + 8 + int((d / 100.0) * (pw - 24) * 0.26)
            bot = y0 + ph - 12
            top = y0 + 24
            sy = bot - int((s / 100.0) * (bot - top))
            sx = max(dx + 24, x0 + int(pw * 0.72))
            rx = min(x0 + pw - 10, sx + 10 + int((r / 100.0) * (pw - 24) * 0.24))
            pts = [(x0 + 10, bot), (ax, top), (dx, sy), (sx, sy), (rx, bot)]
            for i in range(len(pts) - 1):
                c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], col, 2)
            for px, py in pts[1:4]:
                c.fill_circle(px, py, 3, 0xFFFFFF)

        draw_one(self.params[P_F_ATK], self.params[P_F_DEC], self.params[P_F_SUS], self.params[P_F_REL], 0xFBBF24, None)
        draw_one(self.params[P_ATK], self.params[P_DEC], self.params[P_SUS], self.params[P_REL], 0x22D3EE, None)
        c.text(x0 + 8, y0 + 6, "AMP ENV", 0x22D3EE, 1)
        c.text(x0 + pw - 74, y0 + 6, "FILTER ENV", 0xFBBF24, 1)

    def render_left(self, t, scope):
        c = self.cv_a
        c.clear(0x040B14)

        if t < self.boot_until:
            title = self.mascot_titles[self.boot_act % len(self.mascot_titles)]
            jname = self.jingle_names[self.boot_jingle % len(self.jingle_names)]
            pct = max(0.0, min(1.0, (t - self.boot_start) / BOOT_SPLASH_SECS))
            self._draw_boot_splash(c, t, title, jname, pct)
            return

        ac_rgb = PAGE_COLORS.get(self.page, (34, 211, 238))
        accent = rgb(*ac_rgb)

        # Top 4 button tabs (FX SEL ENV LFO)
        bw = (W - 22) // 4
        for i, pg in enumerate(PAGES[:4]):
            bx = 8 + i * (bw + 2)
            act = (self.page == pg)
            pc = rgb(*PAGE_COLORS[pg])
            c.rect(bx, 6, bw, 18, pc if act else 0x071524)
            c.border(bx, 6, bw, 18, 0xFFFFFF if act else 0x164E63, 1)
            c.text(bx + (bw - len(pg) * 6) // 2, 11, pg, 0x041016 if act else pc, 1)

        # Header row with sub-page badge
        subs = self.subs_for(self.page)
        sub = self.cur_sub()
        hdr = f"{self.page} {sub + 1}/{len(subs)}" if len(subs) > 1 else self.page
        p_name = self.presets[self.preset_idx].get("name", "INIT PATCH") if self.presets else "STARFISH"
        c.text(8, 31, hdr, accent, 1)
        c.text(92, 31, p_name[:22], 0xE2E8F0, 1)
        c.text(392, 31, f"{int(self.params[P_BPM])} BPM", 0x4ADE80 if self.playing else 0x7DD3FC, 1)
        c.rect(8, 46, W - 16, 1, 0x164E63)

        # Main plot area (y=52..196)
        x0, y0, pw, ph = 8, 52, W - 16, 144
        c.rect(x0, y0, pw, ph, 0x061320)
        c.border(x0, y0, pw, ph, 0x12304A, 1)

        # Sub-page title & pills at top of body for non-filter pages
        sub_title = subs[sub] if sub < len(subs) else self.page

        if self.page == "SEQ":
            cur = self.lib.mp_get_cur_step()
            pw4 = (W - 36) // 4
            ph4 = 29
            rows = [[12, 13, 14, 15], [8, 9, 10, 11], [4, 5, 6, 7], [0, 1, 2, 3]]
            dc = rgb(*DRUM_COLORS[self.sel_drum % 8])
            c.text(14, 58, f"{self.drum_names[self.sel_drum]} - {sub_title}", dc, 1)
            for ry, row in enumerate(rows):
                for rx, sidx in enumerate(row):
                    sx = 14 + rx * (pw4 + 4)
                    sy = 70 + ry * (ph4 + 3)
                    on = bool(self.lib.mp_get_drum_step(self.sel_drum, sidx))
                    head = self.playing and sidx == cur
                    c.rect(sx, sy, pw4, ph4, dc if on else (0x102032 if sidx % 4 == 0 else 0x08121D))
                    c.border(sx, sy, pw4, ph4, 0xFFFFFF if head else (0xE2E8F0 if on else 0x1E3A54), 1)
                    c.text(sx + 6, sy + 10, str(sidx + 1), 0x040B10 if on else 0xCBD5E1, 1)
        elif self.page == "FX" and sub == 0:
            # 4 glowing FX rack cards
            cards = [
                ("SHIMMER", int(self.ui["shimmer"]), 0xC084FC),
                ("CLOUD", int(self.ui["cloud"]), 0x38BDF8),
                ("DELAY", int(self.params[P_DELAY_MIX]), 0x22D3EE),
                ("REVERB", int(self.params[P_REVERB]), 0x34D399),
            ]
            cw = (pw - 30) // 4
            for i, (lbl, val, col) in enumerate(cards):
                cx = x0 + 6 + i * (cw + 6)
                c.rect(cx, y0 + 16, cw, ph - 26, 0x0A192C)
                c.border(cx, y0 + 16, cw, ph - 26, col, 1)
                c.fill_circle(cx + cw // 2, y0 + 54, 14 + val // 12, col)
                c.fill_circle(cx + cw // 2, y0 + 54, 9, 0x061320)
                c.text(cx + (cw - len(lbl) * 6) // 2, y0 + 92, lbl, 0xE2E8F0, 1)
                vt = f"{val}%"
                c.text(cx + (cw - len(vt) * 6) // 2, y0 + 106, vt, col, 1)
                c.rect(cx + 8, y0 + ph - 22, cw - 16, 4, 0x1E293B)
                c.rect(cx + 8, y0 + ph - 22, int((cw - 16) * val / 100.0), 4, col)
        elif self.page == "FX" and sub == 2:
            # Trance Gate 16-step bar graph
            gs = int(self.ui["gate_shape"])
            gd = int(self.ui["gate_depth"])
            c.text(x0 + 8, y0 + 6, f"TRANCE GATE: {GATE_SHAPES[gs]}", 0xE879F9, 1)
            gw = (pw - 24) // 16
            for s in range(16):
                amp = 1.0 if gs == 0 else (0.15 if (s % 2 == 1 and gs in (1, 2)) else (0.2 + 0.8 * ((s % 4) / 3.0) if gs == 3 else (1.0 if s % 3 != 1 else 0.2)))
                bh = max(8, int((ph - 44) * (1.0 - (1.0 - amp) * gd / 100.0)))
                c.rect(x0 + 10 + s * gw, y0 + ph - 14 - bh, gw - 3, bh, 0xE879F9 if amp > 0.5 else 0x581C87)
        elif self.page == "ENV":
            self._draw_env_curve(c, x0, y0, pw, ph)
        elif self.page == "LFO":
            rate = self.params[P_LFO_RATE] if sub == 0 else (self.ui["lfo2_rate"] if sub == 1 else self.params[P_DETUNE])
            dep = self.params[P_LFO_DEPTH] if sub == 0 else (self.ui["lfo2_depth"] if sub == 1 else self.ui["swarm"])
            lbl_pair = f"RT {int(rate)} DP {int(dep)}%" if sub < 2 else f"DET {int(rate)} SW {int(dep)}%"
            c.text(x0 + 8, y0 + 6, f"{sub_title}  {lbl_pair}", 0xFBBF24, 1)
            prev = None
            for i in range(96):
                lx = x0 + 8 + int(i * (pw - 16) / 95)
                ly = int(y0 + ph * 0.56 - math.sin(i * 0.22 + t * (1.2 + rate / 22.0)) * (22 + dep * 0.34))
                if prev:
                    c.line(prev[0], prev[1], lx, ly, 0xFBBF24, 2)
                prev = (lx, ly)
            dot_i = int((t * (12 + rate * 0.4)) % 95)
            dx = x0 + 8 + int(dot_i * (pw - 16) / 95)
            dy = int(y0 + ph * 0.56 - math.sin(dot_i * 0.22 + t * (1.2 + rate / 22.0)) * (22 + dep * 0.34))
            c.fill_circle(dx, dy, 4, 0xFFFFFF)
        elif self.page == "EDIT":
            eng = int(self.params[P_OSC_WAVE]) % 6
            uni = int(self.params[P_UNISON])
            c.text(x0 + 8, y0 + 6, f"{self.engines[eng]}  {uni}V  {sub_title}", 0xF472B6, 1)
            prev = None
            for i in range(96):
                wx = x0 + 8 + int(i * (pw - 16) / 95)
                ph_i = (i / 24.0) % 1.0
                val = (ph_i * 2 - 1) if eng in (0, 1) else (0.8 if ph_i < self.params[P_PW] / 100.0 else -0.8) if eng == 2 else (1 - 4 * abs(ph_i - 0.5)) if eng == 3 else math.sin(ph_i * 6.283)
                wy = int(y0 + ph * 0.58 - val * 36)
                if prev:
                    c.line(prev[0], prev[1], wx, wy, 0xF472B6, 2)
                prev = (wx, wy)
        elif self.page == "HOME" and sub == 2:
            # 4 vertical mix bars
            bars = [("SYNTH", self.params[P_SYNTH_LVL], 0x22D3EE), ("DRUMS", self.params[P_DRUM_LVL], 0xF59E0B),
                    ("DELAY", self.params[P_DELAY_MIX], 0x38BDF8), ("REVERB", self.params[P_REVERB], 0xA855F7)]
            bw_m = (pw - 40) // 4
            for i, (lbl, val, col) in enumerate(bars):
                mx = x0 + 14 + i * (bw_m + 6)
                bh = max(4, int((ph - 44) * val / 100.0))
                c.rect(mx, y0 + 16, bw_m - 12, ph - 40, 0x0A1828)
                c.rect(mx, y0 + ph - 24 - bh, bw_m - 12, bh, col)
                c.text(mx, y0 + ph - 16, lbl, 0xCBD5E1, 1)
        elif self.page in ("GLO", "ARP", "SAVE") or (self.page == "HOME" and sub == 1):
            c.text(x0 + 10, y0 + 10, sub_title, accent, 2)
            rows = self.active_k14()
            for idx, (lbl, kind, key, lo, hi, unit) in enumerate(rows):
                ry = y0 + 44 + idx * 24
                vt = self.fmt_val(self.get_spec_val(kind, key), unit)
                c.rect(x0 + 10, ry, pw - 20, 20, 0x091A2E)
                c.text(x0 + 18, ry + 6, f"K{idx + 1}  {lbl}", 0x94A3B8, 1)
                c.text(x0 + pw - 22 - len(vt) * 6, ry + 6, vt, 0xF8FAFC, 1)
        else:
            self._draw_dual_filter(c, x0, y0, pw, ph, scope, show_mod=(self.page == "SEL" and sub == 1))

        # Live FILE hold countdown bar (unmistakable exit feedback!)
        if self.file_since is not None:
            held = time.monotonic() - self.file_since
            rem = max(0.0, FILE_HOLD_SECS - held)
            pct = max(0.0, min(1.0, held / FILE_HOLD_SECS))
            c.rect(24, 96, W - 48, 48, 0x1C1206)
            c.border(24, 96, W - 48, 48, 0xF59E0B, 2)
            msg = f"HOLD FILE: EXIT IN {rem:.1f}S"
            c.text((W - len(msg) * 6) // 2, 108, msg, 0xFDE68A, 1)
            c.rect(40, 126, W - 80, 8, 0x451A03)
            c.rect(40, 126, int((W - 80) * pct), 8, 0xF59E0B)
        elif self.hud_text and t < self.hud_until:
            wbox = len(self.hud_text) * 6 + 20
            bx = max(12, (W - wbox) // 2)
            c.rect(bx, 170, wbox, 20, 0x040B14)
            c.border(bx, 170, wbox, 20, accent, 1)
            c.text(bx + 10, 176, self.hud_text, 0xFCE7F3, 1)

        # Bottom 2x2 column-first K1-K4 strip
        kdisp = []
        for lbl, kind, key, lo, hi, unit in self.active_k14():
            val = self.get_spec_val(kind, key)
            pct = (val - lo) / max(0.001, hi - lo)
            kdisp.append((lbl, self.fmt_val(val, unit), pct))
        self._draw_kstrip(c, kdisp, accent, 1)

    def render_right(self, t, scope):
        c = self.cv_b
        c.clear(0x030811)
        pal = self.vis_palettes[self.vis_kit % len(self.vis_palettes)]
        base_cols = [hex_to_rgb(x) for x in pal.get("colors", ["#F59E0B", "#D97706", "#7C2D12", "#FDE68A"])]
        cols = [hue_rotate(bc, self.vis_hue) for bc in base_cols]
        c0_t, c1_t, c2_t = cols[0], cols[1 % len(cols)], cols[2 % len(cols)]
        c3_t = cols[3 % len(cols)]
        c0, c1, c2, c3 = rgb(*c0_t), rgb(*c1_t), rgb(*c2_t), rgb(*c3_t)

        if t < self.boot_until:
            c.vgrad(0, 0, W, H, (4, 12, 28), (12, 34, 62), step=4)
            cx, cy = W // 2, 118
            pulse = int(math.sin(t * 3.4) * 6)
            c.fill_circle(cx, cy, 62 + pulse, rgb(12, 62, 92))
            c.fill_circle(cx, cy, 44 + pulse // 2, 0x0E7490)
            c.fill_circle(cx, cy, 28, 0x22D3EE)
            c.fill_circle(cx, cy, 18, 0x04101C)
            title = "SYNTH STAGE"
            c.text((W - len(title) * 12) // 2, 26, title, 0xE0F2FE, 2)
            sub_a = f"{len(self.presets)} ROM PRESETS | {len(self.drum_patterns)} PATTERNS"
            c.text((W - len(sub_a) * 6) // 2, 206, sub_a, 0x38BDF8, 1)
            sub_b = "HOLD FILE 1.5S TO EXIT"
            c.text((W - len(sub_b) * 6) // 2, 224, sub_b, 0xFDE68A, 1)
            return

        # Top 4 button tabs (EDIT GLO ARP SEQ)
        bw = (W - 22) // 4
        for i, pg in enumerate(PAGES[4:8]):
            bx = 8 + i * (bw + 2)
            act = (self.page == pg)
            pc = rgb(*PAGE_COLORS[pg])
            c.rect(bx, 6, bw, 18, pc if act else 0x071524)
            c.border(bx, 6, bw, 18, 0xFFFFFF if act else 0x164E63, 1)
            c.text(bx + (bw - len(pg) * 6) // 2, 11, pg, 0x041016 if act else pc, 1)

        if self.browser_open and self.presets:
            c.text(8, 31, f"PRESET BROWSER ({self.preset_idx + 1}/{len(self.presets)})", 0x22D3EE, 1)
            c.rect(8, 45, W - 16, 1, 0x164E63)
            start = max(0, min(len(self.presets) - 8, self.preset_idx - 3))
            for row in range(min(8, len(self.presets))):
                idx = start + row
                p = self.presets[idx]
                ry = 52 + row * 26
                sel = (idx == self.preset_idx)
                c.rect(8, ry, W - 16, 23, 0x0E7490 if sel else 0x07121E)
                c.border(8, ry, W - 16, 23, 0xFFFFFF if sel else 0x152B42, 1)
                c.text(14, ry + 8, f"{idx + 1:03d} {p.get('name', 'PATCH')[:28]}", 0xFFFFFF if sel else 0xCBD5E1, 1)
            return

        if self.page == "SEQ":
            c.text(8, 31, f"8-TRACK DRUM GRID  {self.bpm} BPM  K{self.drum_kit + 1}", 0xF59E0B, 1)
            c.rect(8, 45, W - 16, 1, 0x164E63)
            cur = self.lib.mp_get_cur_step()
            sw = (W - 44) // 16
            for v in range(8):
                ry = 51 + v * 26
                vc = rgb(*DRUM_COLORS[v % 8])
                sel = (v == self.sel_drum)
                c.rect(8, ry, 24, 22, vc if sel else 0x102032)
                c.text(14, ry + 7, self.drum_names[v][:2], 0x040B10 if sel else vc, 1)
                for s in range(16):
                    sx = 36 + s * sw
                    on = bool(self.lib.mp_get_drum_step(v, s))
                    head = self.playing and s == cur
                    c.rect(sx, ry, sw - 2, 22, vc if on else (0x13263B if s % 4 == 0 else 0x08121E))
                    if head:
                        c.border(sx, ry, sw - 2, 22, 0xFFFFFF, 1)
            return

        # Rich Music-Reactive Visual Stage (sky gradient, pulsing sun, filled dunes/waves, grid, particles!)
        peak = float(self.lib.mp_get_peak())
        c.text(8, 31, f"{self.vis_kit + 1}/{len(self.vis_palettes)} {pal.get('title', 'STAGE')[:18]}", c0, 1)
        c.text(350, 31, f"I{self.vis_intens} H{self.vis_hue} C{self.vis_chaos}", 0x94A3B8, 1)

        sx, sy, sw, sh = 8, 46, W - 16, 152
        energy = 0.35 + (self.vis_intens / 100.0) * 0.9 + peak * 1.6
        dark_sky = (int(c2_t[0] * 0.25), int(c2_t[1] * 0.25), int(c2_t[2] * 0.32))
        mid_sky = (int(c1_t[0] * 0.55), int(c1_t[1] * 0.55), int(c1_t[2] * 0.6))
        c.vgrad(sx, sy, sw, sh, dark_sky, mid_sky, step=4)

        # Glowing pulsing orb/sun
        ox = W // 2 + int(math.sin(t * 0.45) * 42)
        oy = sy + 52
        r_outer = int(28 + peak * 24 + math.sin(t * 1.8) * 5 * energy * 0.6)
        c.fill_circle(ox, oy, r_outer + 8, rgb(*lerp_rgb(mid_sky, c0_t, 0.45)))
        c.fill_circle(ox, oy, r_outer, c0)
        c.fill_circle(ox, oy, max(8, r_outer - 10), c3)

        # 3 filled layered rolling dune/mountain/wave silhouettes reacting to audio!
        strip_w = 8
        for lidx, (lcol, base_off, spd, amp, freq) in enumerate((
            (rgb(*lerp_rgb(c1_t, (8, 12, 24), 0.25)), 92, 0.9, 16, 0.022),
            (rgb(*lerp_rgb(c2_t, c0_t, 0.35)), 114, -1.35, 19, 0.030),
            (rgb(*lerp_rgb(dark_sky, c0_t, 0.18)), 134, 1.9, 12, 0.038),
        )):
            bot_y = sy + sh - 1
            for px in range(sx, sx + sw, strip_w):
                si = ((px - sx) // strip_w * 2) & 127
                s_mod = abs(scope[si]) * 28.0 if scope is not None else 0.0
                wy = int(sy + base_off + math.sin(px * freq + t * spd) * amp * min(1.8, energy) * 0.65 - s_mod * 0.5)
                wy = max(sy + 48, min(bot_y - 2, wy))
                c.rect(px, wy, min(strip_w, sx + sw - px), bot_y - wy, lcol)
                c.rect(px, wy, min(strip_w, sx + sw - px), 2, c0 if lidx == 2 else c3)

        # Drifting glowing particles scaled by CHAOS
        n_part = 6 + int(self.vis_chaos * 0.22)
        for i in range(min(n_part, len(self.particles))):
            px0, py0, spd, ph = self.particles[i]
            px = sx + int(((px0 + t * 0.05 * spd * (1.0 + self.vis_chaos / 80.0)) % 1.0) * (sw - 8))
            py = sy + 10 + int(((py0 + math.sin(t * spd + ph) * 0.08) % 0.85) * (sh - 24))
            sz = 2 if (i % 3) else 3
            c.rect(px, py, sz, sz, c3 if (i & 1) else c0)

        c.border(sx, sy, sw, sh, c0, 1)

        # K5-K8 visual stage strip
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
            say(f"Right display unavailable: {e}")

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
        # Explicitly blank BOTH displays cleanly before handing control back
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
