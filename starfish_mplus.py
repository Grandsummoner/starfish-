#!/usr/bin/env python3
"""STARFISH on Maschine+ — Native dual 480x272 framebuffer synth + 8-track drum runner.

Uses NI's hardware demo (/usr/bin/ni-maschine-plus-demo) for the verified USB HID panel
protocol, LEDs, and dual 480x272 XRGB framebuffers, plus libstarfish_dsp.so (compiled from
native/starfish_dsp.c against ALSA). If an official firmware libstarfish.so is dropped into
this folder, it automatically runs in --compat mode with libstarfish.so too.

Quit safely: hold FILE for 2 seconds, or press Ctrl-C.
"""
import argparse
import ctypes
import importlib.machinery
import importlib.util
import json
import math
import os
import queue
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
WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26]

BUTTON_TO_PAGE = {
    "BUTTON_1": "FX", "BUTTON_2": "SEL", "BUTTON_3": "ENV", "BUTTON_4": "LFO",
    "BUTTON_5": "EDIT", "BUTTON_6": "GLO", "BUTTON_7": "ARP", "BUTTON_8": "SEQ",
}

# Compact crisp 5x7 uppercase bitmap font (covers A-Z, 0-9, punctuation)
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
}


def rgb(r, g, b):
    return (int(max(0, min(255, r))) << 16) | (int(max(0, min(255, g))) << 8) | int(max(0, min(255, b)))


class Canvas:
    """Fast 480x272 XRGB32 software framebuffer blitted straight to ni-maschine-plus-demo Framebuffer."""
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
        """Copies 480x272 XRGB32 straight into the hardware Framebuffer mmap."""
        fb_stride = fb.fb_stride
        row_bytes = self.w * 4
        src = memoryview(self.buf)
        dst_off = fb.fb_x * 4
        for y in range(self.h):
            s0 = y * row_bytes
            d0 = y * fb_stride + dst_off
            fb.mm[d0:d0 + row_bytes] = src[s0:s0 + row_bytes]
        fb.flush()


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
        "drumVoiceNames": ["BD", "SD", "CH", "OH", "CP", "TM", "RD", "RS"],
        "drumKits": ["DEFAULT"],
        "drumPatterns": [],
        "visualPalettes": [{"title": "AURORA", "colors": ["#22D3EE", "#A855F7", "#F472B6"]}],
        "presets": [],
    }


def hex_to_rgb(hx, fallback=(34, 211, 238)):
    try:
        hx = hx.lstrip("#")
        return (int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16))
    except Exception:
        return fallback


class StarfishApp:
    def __init__(self, nimh, lib, data, log):
        self.n = nimh
        self.lib = lib
        self.data = data
        self.log = log
        self.engines = data.get("engines", ["HYPERSAW", "SAW", "PWM", "TRIANGLE", "SYNC", "WAVETABL"])
        self.osc_order = data.get("oscOrder", [0, 1, 2, 5, 4, 3])
        self.presets = data.get("presets", [])
        self.drum_names = data.get("drumVoiceNames", ["BD", "SD", "CH", "OH", "CP", "TM", "RD", "RS"])
        self.drum_kits = data.get("drumKits", ["DEFAULT"])
        self.vis_palettes = data.get("visualPalettes", [{"title": "AURORA", "colors": ["#22D3EE", "#A855F7", "#F472B6"]}])

        self.page = "HOME"
        self.preset_idx = 0
        self.browser_open = False
        self.octave = 4
        self.playing = False
        self.sel_drum = 0
        self.drum_kit = 0
        self.bpm = 120
        self.vis_kit = 0
        self.vis_intens = 70
        self.vis_hue = 0
        self.vis_chaos = 25

        self.boot_until = time.monotonic() + 2.8
        self.hud_text = ""
        self.hud_until = 0.0
        self.file_since = None
        self.pad_down = [False] * 16
        self.enc_pos = None
        self.nav_down = set()
        self.knobs = [None] * 8
        self.knob_rest = [0.0] * 8
        self.knob_time = [0.0] * 8
        self.knob_speed = [0.0] * 8
        self.btn_down = set()
        self.button_map = {nimh.BUTTON_NUMBER[k]: v for k, v in BUTTON_TO_PAGE.items() if k in nimh.BUTTON_NUMBER}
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
        self.cv_a = Canvas()
        self.cv_b = Canvas()
        if self.presets:
            self.apply_preset(0, silent=True)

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
        if not silent:
            self.show_hud(p.get("name", f"PRESET {idx + 1}"))

    def show_hud(self, text, dur=1.4):
        self.hud_text = str(text)[:22]
        self.hud_until = time.monotonic() + dur

    def active_k14(self):
        if self.page == "FX":
            return [
                ("DELAY", P_DELAY_MIX, 0, 100, "%"),
                ("D.TIME", P_DELAY_TIME, 5, 95, "%"),
                ("REVERB", P_REVERB, 0, 100, "%"),
                ("DRIVE", P_DRIVE, 0, 100, "%"),
            ]
        if self.page == "SEL":
            return [
                ("F1 TYPE", P_F1_TYPE, 0, 3, "FT"),
                ("F2 TYPE", P_F2_TYPE, 0, 3, "FT"),
                ("ROUTE", P_F_ROUTE, 0, 2, "RT"),
                ("F.ENV", P_F_ENV_AMT, -100, 100, "%"),
            ]
        if self.page == "ENV":
            return [
                ("ATTACK", P_ATK, 0, 100, "%"),
                ("DECAY", P_DEC, 0, 100, "%"),
                ("SUSTAIN", P_SUS, 0, 100, "%"),
                ("RELEASE", P_REL, 0, 100, "%"),
            ]
        if self.page == "LFO":
            return [
                ("RATE", P_LFO_RATE, 0, 100, "%"),
                ("DEPTH", P_LFO_DEPTH, 0, 100, "%"),
                ("F.ATK", P_F_ATK, 0, 100, "%"),
                ("F.DEC", P_F_DEC, 0, 100, "%"),
            ]
        if self.page == "EDIT":
            return [
                ("ENGINE", P_OSC_WAVE, 0, 5, "EN"),
                ("UNISON", P_UNISON, 1, 5, "V"),
                ("DETUNE", P_DETUNE, 0, 100, "%"),
                ("SUB", P_SUB_LVL, 0, 100, "%"),
            ]
        if self.page == "SEQ":
            return [
                ("BPM", P_BPM, 60, 200, "B"),
                ("KIT", P_DRUM_KIT, 0, max(0, len(self.drum_kits) - 1), "K"),
                ("DRUMS", P_DRUM_LVL, 0, 100, "%"),
                ("SYNTH", P_SYNTH_LVL, 0, 100, "%"),
            ]
        return [
            ("CUT 1", P_F1_CUTOFF, 40, 12500, "HZ"),
            ("RESO 1", P_F1_RES, 0, 100, "%"),
            ("CUT 2", P_F2_CUTOFF, 40, 12500, "HZ"),
            ("RESO 2", P_F2_RES, 0, 100, "%"),
        ]

    def fmt_val(self, val, unit):
        if unit == "HZ":
            return f"{val / 1000:.1f}K" if val >= 1000 else f"{int(val)}HZ"
        if unit == "FT":
            return FILTER_NAMES[int(val) & 3]
        if unit == "RT":
            return ROUTE_NAMES[int(val) % 3]
        if unit == "EN":
            return self.engines[int(val) % len(self.engines)][:7]
        if unit == "V":
            return f"{int(val)}V"
        if unit == "K":
            return f"K{int(val) + 1}"
        if unit == "B":
            return f"{int(val)}"
        return f"{int(round(val))}{unit}"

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
            label, pid, lo, hi, unit = self.active_k14()[knob]
            if unit == "HZ":
                cur = self.params[pid] * (1.035 ** steps)
            elif unit in ("FT", "RT", "EN", "V", "K"):
                cur = round(self.params[pid] + (1 if steps > 0 else -1))
            else:
                cur = self.params[pid] + steps * (1.0 if (hi - lo) <= 200 else 2.0)
            cur = max(lo, min(hi, cur))
            self.set_param(pid, cur)
            if pid == P_BPM:
                self.bpm = int(cur)
        else:
            vk = knob - 4
            if vk == 0:
                self.vis_kit = (self.vis_kit + (1 if steps > 0 else -1)) % len(self.vis_palettes)
            elif vk == 1:
                self.vis_intens = max(0, min(100, self.vis_intens + steps * 2))
            elif vk == 2:
                self.vis_hue = (self.vis_hue + steps * 6) % 360
            else:
                self.vis_chaos = max(0, min(100, self.vis_chaos + steps * 2))

    def on_report(self, data, initial=False):
        n = self.n
        if data[0] == n.REPORT_CONTROLS:
            d = data[1:]
            # Dismiss boot splash on interaction
            if not initial and time.monotonic() < self.boot_until:
                pass
            pressed_btns = set()
            for btn, pg in self.button_map.items():
                if d[btn // 8] & (1 << (btn % 8)):
                    pressed_btns.add(pg)
            for name in ("PAD_MODE", "KEYBOARD", "PLAY", "RECORD", "REC", "LEFT", "RIGHT"):
                b = n.BUTTON_NUMBER.get(name)
                if b is not None and (d[b // 8] & (1 << (b % 8))):
                    pressed_btns.add(name)
            if not initial:
                for ev in pressed_btns - self.btn_down:
                    self.boot_until = 0.0
                    if ev in PAGE_COLORS:
                        self.page = ev
                        self.browser_open = False
                    elif ev == "PAD_MODE":
                        self.page = "HOME"
                        self.browser_open = False
                    elif ev == "PLAY":
                        self.playing = not self.playing
                        self.lib.mp_set_playing(1 if self.playing else 0)
                    elif ev == "LEFT":
                        if self.browser_open:
                            self.browser_open = False
                        else:
                            self.octave = max(1, self.octave - 1)
                    elif ev == "RIGHT":
                        self.octave = min(7, self.octave + 1)
            self.btn_down = pressed_btns

            file_down = bool(d[n.FILE // 8] & (1 << (n.FILE % 8)))
            if file_down and self.file_since is None:
                self.file_since = time.monotonic()
            elif not file_down:
                self.file_since = None

            pos = d[n.ENCODER_OFFSET] & 0x0F
            if self.enc_pos is not None and not initial:
                delta = n.wrapped_delta(pos, self.enc_pos, n.ENCODER_STEPS, 7)
                if delta:
                    self.boot_until = 0.0
                    if self.page == "SEQ" and not self.browser_open:
                        self.sel_drum = (self.sel_drum + (1 if delta > 0 else -1)) % 8
                    elif self.browser_open:
                        self.apply_preset(self.preset_idx + (1 if delta > 0 else -1))
            self.enc_pos = pos

            nav = set()
            for name, btn in (("push", n.ENCODER_PUSH), ("up", n.ENCODER_UP), ("down", n.ENCODER_DOWN),
                              ("left", n.ENCODER_LEFT), ("right", n.ENCODER_RIGHT)):
                if d[btn // 8] & (1 << (btn % 8)):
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
                val = n.u16(d, n.KNOBS_OFFSET + k * 2)
                if self.knobs[k] is not None and not initial:
                    self.on_knob(k, n.wrapped_delta(val, self.knobs[k], n.KNOB_STEPS, 500))
                self.knobs[k] = val

        elif data[0] == n.REPORT_PADS and not initial:
            for pad, kind, value in n.pad_events(data[1:]):
                pnum = n.PAD_NUMBER[pad] - 1  # 0..15 bottom-left -> top-right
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

    def render_left(self, t, scope):
        c = self.cv_a
        c.clear(0x040B14)
        ac_rgb = PAGE_COLORS.get(self.page, (34, 211, 238))
        accent = rgb(*ac_rgb)

        if t < self.boot_until:
            # Crisp 1:1 boot splash
            cx, cy = W // 2, 118
            for r, col in ((64, 0x0C2A44), (50, 0x164E63), (38, 0x22D3EE)):
                c.border(cx - r, cy - r, r * 2, r * 2, col, 2)
            # Geometric star
            pts = []
            for i in range(10):
                ang = -math.pi / 2 + i * math.pi / 5 + t * 0.45
                rad = 34 if i % 2 == 0 else 15
                pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
            for i in range(10):
                c.line(pts[i][0], pts[i][1], pts[(i + 1) % 10][0], pts[(i + 1) % 10][1], 0xFBBF24, 3)
            c.text(cx - 48, 22, "STARFISH", 0xF8FAFC, 2)
            c.text(cx - 88, 200, "MASCHINE+ NATIVE", 0x38BDF8, 2)
            pct = max(0.0, min(1.0, 1.0 - (self.boot_until - t) / 2.8))
            c.rect(70, 236, 340, 10, 0x1E293B)
            c.rect(70, 236, int(340 * pct), 10, 0x22D3EE)
            return

        # Top 4 button tabs (FX SEL ENV LFO)
        bw = (W - 22) // 4
        for i, pg in enumerate(PAGES[:4]):
            bx = 8 + i * (bw + 2)
            act = (self.page == pg)
            pc = rgb(*PAGE_COLORS[pg])
            c.rect(bx, 6, bw, 18, pc if act else 0x071524)
            c.border(bx, 6, bw, 18, 0xFFFFFF if act else 0x164E63, 1)
            c.text(bx + (bw - len(pg) * 6) // 2, 11, pg, 0x041016 if act else pc, 1)

        # Header line
        p_name = self.presets[self.preset_idx].get("name", "INIT PATCH") if self.presets else "STARFISH"
        eng = self.engines[int(self.params[P_OSC_WAVE]) % len(self.engines)]
        c.text(8, 30, f"{self.page}", accent, 2)
        c.text(90, 34, p_name[:22], 0xE2E8F0, 1)
        c.text(392, 34, f"{int(self.params[P_BPM])} BPM", 0x7DD3FC if not self.playing else 0x4ADE80, 1)
        c.rect(8, 50, W - 16, 1, 0x164E63)

        # Main plot area (y=56..196)
        c.rect(8, 56, W - 16, 140, 0x061320)
        c.border(8, 56, W - 16, 140, 0x12304A, 1)
        if self.page == "SEQ":
            cur = self.lib.mp_get_cur_step()
            pw = (W - 36) // 4
            ph = 29
            rows = [[12, 13, 14, 15], [8, 9, 10, 11], [4, 5, 6, 7], [0, 1, 2, 3]]
            dc = rgb(*DRUM_COLORS[self.sel_drum % 8])
            c.text(14, 62, f"{self.drum_names[self.sel_drum]} STEP GRID", dc, 1)
            for ry, row in enumerate(rows):
                for rx, sidx in enumerate(row):
                    sx = 14 + rx * (pw + 4)
                    sy = 74 + ry * (ph + 3)
                    on = bool(self.lib.mp_get_drum_step(self.sel_drum, sidx))
                    head = self.playing and sidx == cur
                    c.rect(sx, sy, pw, ph, dc if on else (0x102032 if sidx % 4 == 0 else 0x08121D))
                    c.border(sx, sy, pw, ph, 0xFFFFFF if head else (0xE2E8F0 if on else 0x1E3A54), 1)
                    c.text(sx + 6, sy + 10, str(sidx + 1), 0x040B10 if on else 0xCBD5E1, 1)
        else:
            # Dual filter curve + live oscilloscope
            f1c = self.params[P_F1_CUTOFF]
            f1r = self.params[P_F1_RES]
            f2c = self.params[P_F2_CUTOFF]
            f2r = self.params[P_F2_RES]
            prev = None
            for i in range(112):
                px = 12 + i * 4
                hz = 40.0 * ((12500.0 / 40.0) ** (i / 111.0))
                r1 = hz / max(40.0, f1c)
                mag1 = 1.0 / math.sqrt(1.0 + r1 ** 4)
                peak1 = (f1r / 100.0) * 0.45 * math.exp(-((math.log(max(0.05, r1))) ** 2) * 8.0)
                y1 = int(178 - min(1.3, mag1 + peak1) * 76)
                if prev:
                    c.line(prev[0], prev[1], px, y1, 0x22D3EE, 2)
                prev = (px, y1)
            prev = None
            for i in range(112):
                px = 12 + i * 4
                hz = 40.0 * ((12500.0 / 40.0) ** (i / 111.0))
                r2 = hz / max(40.0, f2c)
                mag2 = 1.0 / math.sqrt(1.0 + r2 ** 4)
                peak2 = (f2r / 100.0) * 0.4 * math.exp(-((math.log(max(0.05, r2))) ** 2) * 8.0)
                y2 = int(178 - min(1.3, mag2 + peak2) * 70)
                if prev and i % 2 == 0:
                    c.line(prev[0], prev[1], px, y2, 0x38BDF8, 1)
                prev = (px, y2)
            # Live scope trace
            for i in range(127):
                x0 = 12 + int(i * (W - 24) / 127)
                x1 = 12 + int((i + 1) * (W - 24) / 127)
                y0 = int(126 - max(-1.0, min(1.0, scope[i])) * 42)
                y1 = int(126 - max(-1.0, min(1.0, scope[i + 1])) * 42)
                c.line(x0, y0, x1, y1, 0xECFEFF, 1)
            c.text(14, 62, f"F1 {self.fmt_val(f1c, 'HZ')} Q{int(f1r)}", 0x67E8F9, 1)
            c.text(320, 62, f"{eng[:8]} O{self.octave}", 0xFDE68A, 1)

        if self.hud_text and t < self.hud_until:
            wbox = len(self.hud_text) * 6 + 20
            bx = (W - wbox) // 2
            c.rect(bx, 168, wbox, 20, 0x040B14)
            c.border(bx, 168, wbox, 20, 0xF472B6, 1)
            c.text(bx + 10, 174, self.hud_text, 0xFCE7F3, 1)

        # Bottom 2x2 column-first K1-K4 strip
        kspecs = self.active_k14()
        kw = (W - 20) // 2
        for i, (lbl, pid, lo, hi, unit) in enumerate(kspecs):
            col = i // 2
            row = i % 2
            kx = 8 + col * (kw + 4)
            ky = 204 + row * 32
            val = self.params[pid]
            pct = max(0.0, min(1.0, (val - lo) / max(0.001, hi - lo)))
            c.rect(kx, ky, kw, 28, 0x061320)
            c.border(kx, ky, kw, 28, accent, 1)
            c.text(kx + 6, ky + 5, f"K{i + 1} {lbl}", accent, 1)
            vt = self.fmt_val(val, unit)
            c.text(kx + kw - len(vt) * 6 - 6, ky + 5, vt, 0xF8FAFC, 1)
            c.rect(kx + 6, ky + 19, kw - 12, 4, 0x0F2740)
            c.rect(kx + 6, ky + 19, int((kw - 12) * pct), 4, accent)

    def render_right(self, t, scope):
        c = self.cv_b
        c.clear(0x030811)
        pal = self.vis_palettes[self.vis_kit % len(self.vis_palettes)]
        cols = [hex_to_rgb(x) for x in pal.get("colors", ["#22D3EE", "#A855F7", "#F472B6"])]
        c0 = rgb(*cols[0])
        c1 = rgb(*cols[1 % len(cols)])
        c2 = rgb(*cols[2 % len(cols)])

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
            c.text(8, 30, f"PRESET BROWSER ({self.preset_idx + 1}/{len(self.presets)})", 0x22D3EE, 1)
            c.rect(8, 44, W - 16, 1, 0x164E63)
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
            c.text(8, 30, f"8-TRACK DRUM GRID  {self.bpm} BPM", 0xF59E0B, 1)
            c.rect(8, 44, W - 16, 1, 0x164E63)
            cur = self.lib.mp_get_cur_step()
            sw = (W - 44) // 16
            for v in range(8):
                ry = 50 + v * 26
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

        # Visual stage (music-reactive animated horizon + ribbons + K5-K8 strip)
        peak = float(self.lib.mp_get_peak())
        c.text(8, 31, f"{self.vis_kit + 1}/{len(self.vis_palettes)} {pal.get('title', 'STAGE')[:18]}", c0, 1)
        c.text(350, 31, f"I{self.vis_intens} H{self.vis_hue} C{self.vis_chaos}", 0x94A3B8, 1)
        c.rect(8, 46, W - 16, 152, 0x040914)
        c.border(8, 46, W - 16, 152, 0x0F2942, 1)
        energy = 0.25 + (self.vis_intens / 100.0) * 0.9 + peak * 1.4
        # Horizon sun/orb
        orb_r = int(20 + peak * 22 + math.sin(t * 2.0) * 4)
        ox, oy = W // 2, 92
        c.border(ox - orb_r, oy - orb_r, orb_r * 2, orb_r * 2, c2, 2)
        # 3 layered music-reactive wave ribbons
        for layer, (col, base_y, spd, amp) in enumerate(((c0, 128, 1.3, 18), (c1, 148, -1.7, 22), (c2, 168, 2.2, 16))):
            prev = None
            for i in range(60):
                px = 12 + i * (W - 24) // 59
                s_val = scope[(i * 2) & 127] * 26.0
                py = int(max(50, min(194, base_y + math.sin(i * 0.22 + t * spd) * amp * energy * 0.55 + s_val)))
                if prev:
                    c.line(prev[0], prev[1], px, py, col, 2)
                prev = (px, py)

        # K5-K8 visual stage strip
        vk_specs = [
            ("ART KIT", pal.get("title", "KIT")[:7], self.vis_kit / max(1, len(self.vis_palettes) - 1)),
            ("INTENS", f"{self.vis_intens}%", self.vis_intens / 100.0),
            ("HUE", f"{self.vis_hue}", self.vis_hue / 360.0),
            ("CHAOS", f"{self.vis_chaos}%", self.vis_chaos / 100.0),
        ]
        kw = (W - 20) // 2
        for i, (lbl, vt, pct) in enumerate(vk_specs):
            col = i // 2
            row = i % 2
            kx = 8 + col * (kw + 4)
            ky = 204 + row * 32
            c.rect(kx, ky, kw, 28, 0x061320)
            c.border(kx, ky, kw, 28, c0, 1)
            c.text(kx + 6, ky + 5, f"K{i + 5} {lbl}", c0, 1)
            c.text(kx + kw - len(vt) * 6 - 6, ky + 5, vt, 0xF8FAFC, 1)
            c.rect(kx + 6, ky + 19, kw - 12, 4, 0x0F2740)
            c.rect(kx + 6, ky + 19, int((kw - 12) * max(0.0, min(1.0, pct))), 4, c0)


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
        say(f"ERROR: {so_path} not found. Run bash run.sh (it builds it) or download from GitHub Actions.")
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
        fb_r = None
        try:
            fb_r = nimh.Framebuffer("right")
        except Exception as e:
            say(f"Right display unavailable: {e}")

        hid.write_report(nimh.REPORT_COMMAND, nimh.STANDALONE_MODE)
        app.on_report(hid.get_input_report(nimh.REPORT_CONTROLS, nimh.CONTROLS_LENGTH), initial=True)

        def reader():
            while not stop.is_set():
                try:
                    rep = hid.read_report(nimh.READ_TIMEOUT_MS)
                except OSError as e:
                    say(f"HID read failed: {e}")
                    reports.put(e)
                    return
                if rep:
                    if rep[0] == nimh.REPORT_PADS:
                        app.on_report(rep)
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
        next_stats = time.monotonic() + (args.stats or 1e9)
        say("STARFISH running on Maschine+. Hold FILE 2s or Ctrl-C to quit.")

        while not stop.is_set():
            deadline = time.monotonic() + 1.0 / 30.0
            while True:
                try:
                    rep = reports.get(timeout=max(0.0, deadline - time.monotonic()))
                except queue.Empty:
                    break
                if isinstance(rep, OSError):
                    raise rep
                app.on_report(rep)
            if app.file_since is not None and time.monotonic() - app.file_since > 2.0:
                say("STOPPED: FILE held 2s")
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
        stop.set()
        lib.mp_audio_stop()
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
