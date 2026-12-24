#!/usr/bin/env python3
"""STARFISH on Maschine+ — Native C99 60-FPS dual 480x272 synth + 8-track drum runner.

Reuses NI's /usr/bin/ni-maschine-plus-demo for verified USB HID, LEDs, and dual 480x272
XRGB32 framebuffers (with automatic /dev/fb1 fallback), paired with libstarfish_dsp.so
(C99 ALSA polyphonic synth + 8-track drums + native anti-aliased graphics engine).

Features:
- Silky smooth native C99 anti-aliased rendering (~2 ms dual-screen -> locked 30–60 FPS).
- Exact Starfish fwsc K1-K4 order on EVERY page & sub-page + K5-K8 visual stage
  (or next SEQ sub-page in Drum Grid mode).
- All 10 genuinely distinct animated Visual Kits + AUTO cycle mode.
- Full sub-page cycling on ALL top buttons: FX (1/3) SEL (1/2) ENV (1/2) LFO (1/3)
  EDIT (1/3) GLO (1/4) ARP (1/3) SEQ (1/4) + PAD_MODE=HOME (1/3) + KEYBOARD=SAVE.
- BUTTON_8 and STEP both open SEQ Drum Grid mode.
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
TARGET_FPS = 45.0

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

# Page IDs matching native/starfish_gfx.c
PG_HOME, PG_FX, PG_SEL, PG_ENV, PG_LFO, PG_EDIT, PG_GLO, PG_ARP, PG_SEQ, PG_SAVE = range(10)
PAGE_IDS = {
    "HOME": PG_HOME, "FX": PG_FX, "SEL": PG_SEL, "ENV": PG_ENV, "LFO": PG_LFO,
    "EDIT": PG_EDIT, "GLO": PG_GLO, "ARP": PG_ARP, "SEQ": PG_SEQ, "SAVE": PG_SAVE,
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
FILTER_NAMES = ["LOWPASS", "BANDPASS", "HIGHPASS", "NOTCH"]
ROUTE_NAMES = ["SERIAL", "PARALLEL", "SPLIT"]
SUB_WAVES = ["SQUARE", "SINE", "TRI"]
SPACE_ERAS = ["PLATE", "HALL", "COSMOS", "ARENA", "FREEZE"]
SAT_NAMES = ["SOFT", "TUBE", "HARD", "OFF"]
GATE_SHAPES = ["OFF", "1/16 PMP", "TRANCE 1", "TRANCE 2", "SIDECHN", "STUTTER", "EURO", "TRIPLET", "OFFBEAT", "GALLOP", "SYNCOP", "HLD CHOP"]
GATE_RATES = ["1/8", "1/16", "1/16T", "1/32"]
LFO_WAVES = ["SINE", "TRI", "SAW", "S&H"]
LFO_TARGETS = ["FLT1 CUT", "FLT2 CUT", "PITCH", "AMP", "PAN", "PW", "DETUNE", "RESO", "FX MIX", "DRIVE", "FM", "RING", "SUB", "NOISE", "SHIM", "SPREAD"]
ARP_MODES = ["UP", "DOWN", "UP/DN", "RAND", "ORDER", "CHORD"]
ARP_RATES = ["1/1", "1/2", "1/4", "1/8", "1/8T", "1/16", "1/16T", "1/32"]
PROG_STYLES = ["OFF", "EDM 1", "TRANCE", "MELODIC", "DEEP", "SUNSET", "DRIVE", "CHILL"]
PROG_VOICINGS = ["CLOSE", "OPEN", "DROP2", "WIDE"]
PROG_MODES = ["KEY TRIG", "AUTO", "LATCH"]
DRUM_LOOPS = ["1 BAR", "2 BAR", "3 BAR", "4 BAR"]
BAR_VIEWS = ["FOLLOW", "FIXED"]
AUTO_FILLS = ["OFF", "4 BAR", "8 BAR", "16 BAR"]
DUCK_SRCS = ["BD", "SD", "CH", "ALL"]
DRUM_BUSES = ["CLEAN", "WARM CON", "PUNCH", "CRUSH"]
SCALE_NAMES = ["CHROM", "MAJOR", "MINOR", "DORIAN", "PENTA", "PHRYG"]
ROOT_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
CHORD_NAMES = ["SINGLE", "OCTAVE", "FIFTH", "MAJ", "MIN", "7TH"]
VOICE_MODES = ["POLY", "MONO", "LEGATO"]
AT_DESTS = ["CUTOFF", "VIBRATO", "AMP", "DRIVE"]
THEME_NAMES = ["OCEAN", "ABYSSAL", "AMBER", "MONO"]
STYLE_NAMES = ["ALL", "PAD", "LEAD", "BASS", "PLUCK", "ARP"]
BT_MODES = ["PC + KYBD", "PC ONLY", "KYBD ONLY", "OFF"]
OUT_MODES = ["AUTO 0DB", "+3DB", "+6DB", "PAD -6DB"]
SAVE_ACTIONS = ["SAVE", "INIT", "REVERT"]
MASCOT_TITLES = [
    "BEACH CHILLIN", "MOON EXPLORER", "SUB CAPTAIN",
    "CAMPFIRE JAM", "ROCKET SKATER", "STARFISH CHEF",
]
WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26]

BUTTON_TO_PAGE = {
    "BUTTON_1": "FX", "BUTTON_2": "SEL", "BUTTON_3": "ENV", "BUTTON_4": "LFO",
    "BUTTON_5": "EDIT", "BUTTON_6": "GLO", "BUTTON_7": "ARP", "BUTTON_8": "SEQ",
    "STEP": "SEQ",  # Also allow hardware STEP button to open Drum Grid mode
}


class StarfishGfxState(ctypes.Structure):
    """Exact field-for-field mirror of StarfishGfxState in native/starfish_gfx.c."""
    _fields_ = [
        ("t", ctypes.c_float),
        ("peak", ctypes.c_float),
        ("boot_pct", ctypes.c_float),
        ("boot_act", ctypes.c_int32),
        ("page", ctypes.c_int32),
        ("sub_idx", ctypes.c_int32),
        ("sub_count", ctypes.c_int32),
        ("playing", ctypes.c_int32),
        ("cur_step", ctypes.c_int32),
        ("sel_drum", ctypes.c_int32),
        ("drum_kit", ctypes.c_int32),
        ("bpm", ctypes.c_int32),
        ("browser_open", ctypes.c_int32),
        ("preset_idx", ctypes.c_int32),
        ("preset_count", ctypes.c_int32),
        ("pat_count", ctypes.c_int32),
        ("vis_kit", ctypes.c_int32),
        ("vis_intens", ctypes.c_int32),
        ("vis_hue", ctypes.c_int32),
        ("vis_chaos", ctypes.c_int32),
        ("file_active", ctypes.c_int32),
        ("file_pct", ctypes.c_float),
        ("file_rem", ctypes.c_float),
        ("hud_active", ctypes.c_int32),
        ("osc_wave", ctypes.c_int32),
        ("unison", ctypes.c_int32),
        ("detune", ctypes.c_float),
        ("pw", ctypes.c_float),
        ("f1_cut", ctypes.c_float),
        ("f1_res", ctypes.c_float),
        ("f1_type", ctypes.c_int32),
        ("f2_cut", ctypes.c_float),
        ("f2_res", ctypes.c_float),
        ("f2_type", ctypes.c_int32),
        ("f_route", ctypes.c_int32),
        ("atk", ctypes.c_float),
        ("dec", ctypes.c_float),
        ("sus", ctypes.c_float),
        ("rel", ctypes.c_float),
        ("fatk", ctypes.c_float),
        ("fdec", ctypes.c_float),
        ("fsus", ctypes.c_float),
        ("frel", ctypes.c_float),
        ("lfo_rate", ctypes.c_float),
        ("lfo_depth", ctypes.c_float),
        ("lfo2_rate", ctypes.c_float),
        ("lfo2_depth", ctypes.c_float),
        ("lfo_wave", ctypes.c_int32),
        ("lfo2_wave", ctypes.c_int32),
        ("swarm", ctypes.c_float),
        ("swarm_rate", ctypes.c_float),
        ("glide", ctypes.c_float),
        ("shimmer", ctypes.c_float),
        ("cloud", ctypes.c_float),
        ("dly_mix", ctypes.c_float),
        ("dly_time", ctypes.c_float),
        ("feedback", ctypes.c_float),
        ("reverb", ctypes.c_float),
        ("drive", ctypes.c_float),
        ("space_era", ctypes.c_int32),
        ("sat_mode", ctypes.c_int32),
        ("gate_shape", ctypes.c_int32),
        ("gate_rate", ctypes.c_int32),
        ("gate_depth", ctypes.c_float),
        ("gate_smooth", ctypes.c_float),
        ("synth_lvl", ctypes.c_float),
        ("prog_lvl", ctypes.c_float),
        ("arp_lvl", ctypes.c_float),
        ("drum_lvl", ctypes.c_float),
        ("k_pct", ctypes.c_float * 8),
        ("scope", ctypes.c_float * 128),
        ("drum_grid", ctypes.c_uint8 * 128),
        ("preset_name", ctypes.c_char * 32),
        ("sub_title", ctypes.c_char * 24),
        ("boot_title", ctypes.c_char * 24),
        ("boot_jingle", ctypes.c_char * 24),
        ("hud_text", ctypes.c_char * 32),
        ("k_lbl", (ctypes.c_char * 16) * 8),
        ("k_val", (ctypes.c_char * 16) * 8),
        ("browser_names", (ctypes.c_char * 36) * 8),
        ("browser_sel", ctypes.c_int32),
        ("browser_start", ctypes.c_int32),
        ("drum_names", (ctypes.c_char * 4) * 8),
        ("eng_name", ctypes.c_char * 12),
        ("gate_name", ctypes.c_char * 12),
        ("gate_rate_name", ctypes.c_char * 8),
        ("vis_title", ctypes.c_char * 16),
        ("vis_col", ctypes.c_uint32 * 4),
        # v4 live page-animation fields (EDIT, ARP, GLO, HOME, SAVE, SEL)
        ("osc_bal", ctypes.c_float),
        ("osc2_semi", ctypes.c_float),
        ("spread", ctypes.c_float),
        ("sub_lvl", ctypes.c_float),
        ("noise_lvl", ctypes.c_float),
        ("ring_mod", ctypes.c_float),
        ("fm_amt", ctypes.c_float),
        ("uni_pan", ctypes.c_float),
        ("sub_wave", ctypes.c_int32),
        ("osc_sync", ctypes.c_int32),
        ("arp_on", ctypes.c_int32),
        ("arp_latch", ctypes.c_int32),
        ("arp_mode", ctypes.c_int32),
        ("arp_rate", ctypes.c_int32),
        ("arp_oct", ctypes.c_int32),
        ("arp_density", ctypes.c_float),
        ("arp_gate", ctypes.c_float),
        ("arp_accent", ctypes.c_float),
        ("prog_style", ctypes.c_int32),
        ("prog_bars", ctypes.c_int32),
        ("root", ctypes.c_int32),
        ("scale", ctypes.c_int32),
        ("voice_mode", ctypes.c_int32),
        ("poly", ctypes.c_int32),
        ("rand_chaos", ctypes.c_float),
        ("save_slot", ctypes.c_int32),
        ("save_action", ctypes.c_int32),
        ("midi_synth_ch", ctypes.c_int32),
        ("midi_drum_ch", ctypes.c_int32),
        ("bt_mode", ctypes.c_int32),
        ("out_mode", ctypes.c_int32),
        ("gain_db", ctypes.c_float),
        ("tilt", ctypes.c_float),
        ("width", ctypes.c_float),
        ("punch", ctypes.c_float),
        ("f_balance", ctypes.c_float),
        ("f_keyfollow", ctypes.c_float),
        ("f_env_amt", ctypes.c_float),
        ("f2_env", ctypes.c_float),
        ("vel_sens", ctypes.c_float),
    ]


def _cstr(text, max_len):
    return str(text).encode("ascii", "ignore")[:max_len - 1]


def hue_rotate(c, deg):
    if not deg:
        return c
    rad = math.radians(deg)
    ca, sa = math.cos(rad), math.sin(rad)
    r, g, b = c[0] / 255.0, c[1] / 255.0, c[2] / 255.0
    nr = (0.299 + 0.701 * ca + 0.168 * sa) * r + (0.587 - 0.587 * ca + 0.330 * sa) * g + (0.114 - 0.114 * ca - 0.497 * sa) * b
    ng = (0.299 - 0.299 * ca - 0.328 * sa) * r + (0.587 + 0.413 * ca + 0.035 * sa) * g + (0.114 - 0.114 * ca + 0.292 * sa) * b
    nb = (0.299 - 0.300 * ca + 1.250 * sa) * r + (0.587 - 0.588 * ca - 1.050 * sa) * g + (0.114 + 0.886 * ca - 0.203 * sa) * b
    return (int(max(0, min(255, nr * 255))), int(max(0, min(255, ng * 255))), int(max(0, min(255, nb * 255))))


def hex_to_rgb(hx, fallback=(34, 211, 238)):
    try:
        hx = hx.lstrip("#")
        return (int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16))
    except Exception:
        return fallback


def pack_u32(c):
    return ((int(c[0]) & 0xFF) << 16) | ((int(c[1]) & 0xFF) << 8) | (int(c[2]) & 0xFF)


def unblank_fb(path="/dev/fb1"):
    """Ensure Linux fbdev device is unblanked via sysfs and FBIOBLANK ioctl."""
    name = os.path.basename(path)
    sysfs_blank = f"/sys/class/graphics/{name}/blank"
    try:
        if os.path.exists(sysfs_blank):
            with open(sysfs_blank, "w") as f:
                f.write("0\n")
    except OSError:
        pass
    try:
        fd = os.open(path, os.O_RDWR)
        try:
            fcntl.ioctl(fd, 0x4611, 0)  # FBIOBLANK = FB_BLANK_UNBLANK
        finally:
            os.close(fd)
    except OSError:
        pass


class RawLinuxFB:
    """Direct /dev/fb1 writer using synchronous write() (exact path proven on hardware)."""
    def __init__(self, path="/dev/fb1", name="fb1_direct"):
        self.path = path
        self.name = name
        unblank_fb(path)
        self.fd = os.open(path, os.O_RDWR)
        finfo = bytearray(80)
        vinfo = bytearray(160)
        fcntl.ioctl(self.fd, 0x4602, finfo, True)
        fcntl.ioctl(self.fd, 0x4600, vinfo, True)
        self.width = struct.unpack_from("<I", vinfo, 0)[0] or W
        self.height = struct.unpack_from("<I", vinfo, 4)[0] or H
        self.fb_stride = struct.unpack_from("<I", finfo, 48)[0] or (self.width * 4)
        self.fb_x = 0
        self.fb_y = 0
        self.buf_len = max(self.fb_stride * self.height, W * H * 4)
        self._cbuf = ctypes.create_string_buffer(self.buf_len)
        self.mv = memoryview(self._cbuf)
        self.mm = None
        try:
            fcntl.ioctl(self.fd, 0x4611, 0)
        except OSError:
            pass

    def flush(self):
        try:
            os.lseek(self.fd, 0, os.SEEK_SET)
            view = self.mv
            written = 0
            total = self.buf_len
            while written < total:
                n = os.write(self.fd, view[written:])
                if n <= 0:
                    break
                written += n
        except OSError:
            pass

    def close(self):
        try:
            self.mv.release()
        except Exception:
            pass
        try:
            if self.mm is not None:
                self.mm.close()
        finally:
            os.close(self.fd)


def fb_len(fb):
    return len(fb._cbuf) if isinstance(fb, RawLinuxFB) else len(fb.mm)


def fb_ptr(fb):
    if isinstance(fb, RawLinuxFB):
        return ctypes.cast(ctypes.addressof(fb._cbuf), ctypes.c_void_p)
    return ctypes.cast(ctypes.addressof(ctypes.c_char.from_buffer(fb.mm)), ctypes.c_void_p)


def clear_hw_fb(fb, lib):
    try:
        if hasattr(fb, "rect") and hasattr(fb, "width") and hasattr(fb, "height"):
            fb.rect(0, 0, fb.width, fb.height, 0)
            fb.flush()
            return
    except Exception:
        pass
    try:
        lib.mp_gfx_clear(fb_ptr(fb), int(getattr(fb, "fb_stride", W * 4)),
                         int(getattr(fb, "fb_x", 0)), int(getattr(fb, "fb_y", 0)), fb_len(fb))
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
        "visualPalettes": [{"title": "SAND DUNES", "name": "DUNES", "colors": ["#F59E0B", "#D97706", "#7C2D12", "#FDE68A"]}],
        "presets": [],
    }


def _bit_set(d, bit):
    if bit is None or bit < 0:
        return False
    idx = bit // 8
    return idx < len(d) and bool(d[idx] & (1 << (bit % 8)))


def _fmt_env_ms(val, max_ms):
    ms = int(round((val / 100.0) ** 2 * max_ms))
    return f"{ms / 1000:.2f}S" if ms >= 1000 else f"{ms}MS"


class StarfishApp:
    def __init__(self, nimh, lib, data, log):
        self.n = nimh
        self.lib = lib
        self.data = data
        self.log = log
        self.engines = data.get("engines", ["HYPERSAW", "SAW", "PWM", "TRIANGLE", "SYNC", "WAVETABL"])
        self.osc_order = data.get("oscOrder", [0, 1, 2, 5, 4, 3])
        self.banks = data.get("banks", [{"id": "A"}])
        self.presets = data.get("presets", [])
        self.page_names = data.get("pageNames", DEFAULT_PAGE_SUBS)
        self.drum_names = data.get("drumVoiceNames", ["BD", "SD", "CH", "OH", "CP", "TM", "RD", "RS"])
        self.drum_kits = data.get("drumKits", ["DEFAULT"])
        self.drum_patterns = data.get("drumPatterns", [])
        self.vis_palettes = data.get("visualPalettes", [{"name": "DUNES", "title": "SAND DUNES", "colors": ["#F59E0B", "#D97706", "#7C2D12", "#FDE68A"]}])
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
        self.vis_kit = 0   # 0..29 = 30 kits, 30 = AUTO
        self.vis_intens = 68
        self.vis_hue = 0
        self.vis_chaos = 24

        rng = random.Random()
        self.boot_act = rng.randrange(len(self.mascot_titles))
        self.boot_jingle = rng.randrange(len(self.jingle_names))
        self.boot_start = time.monotonic()
        self.boot_until = self.boot_start + BOOT_SPLASH_SECS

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
        self.button_map = {}
        for k, v in BUTTON_TO_PAGE.items():
            if k in nimh.BUTTON_NUMBER:
                self.button_map[nimh.BUTTON_NUMBER[k]] = v
        self.file_bits = [b for b in (getattr(nimh, "FILE", None), nimh.BUTTON_NUMBER.get("FILE")) if b is not None]

        self.params = {
            P_OSC_WAVE: 0.0, P_UNISON: 3.0, P_DETUNE: 28.0, P_PW: 50.0,
            P_SUB_LVL: 30.0, P_NOISE_LVL: 0.0, P_F1_CUTOFF: 3400.0, P_F1_RES: 28.0,
            P_F1_TYPE: 0.0, P_F2_CUTOFF: 7800.0, P_F2_RES: 14.0, P_F2_TYPE: 0.0,
            P_F_ROUTE: 0.0, P_F_ENV_AMT: 50.0, P_ATK: 4.0, P_DEC: 48.0,
            P_SUS: 72.0, P_REL: 38.0, P_F_ATK: 2.0, P_F_DEC: 36.0,
            P_F_SUS: 30.0, P_F_REL: 28.0, P_LFO_RATE: 2.2, P_LFO_DEPTH: 12.0,
            P_DELAY_MIX: 28.0, P_DELAY_TIME: 38.0, P_REVERB: 38.0, P_DRIVE: 16.0,
            P_SYNTH_LVL: 85.0, P_DRUM_LVL: 85.0, P_DRUM_KIT: 0.0, P_BPM: 120.0,
        }
        self.ui = {
            "gain_db": 0.0, "tilt": 0, "width": 100.0, "punch": 20.0,
            "prog_lvl": 72.0, "arp_lvl": 80.0,
            "shimmer": 34.0, "cloud": 40.0, "feedback": 36.0,
            "space_era": 0, "sat_mode": 3,
            "gate_shape": 1, "gate_depth": 80.0, "gate_smooth": 25.0, "gate_rate": 1,
            "f_balance": 50.0, "f_keyfollow": 50.0, "f2_env": 0.0, "vel_sens": 50.0,
            "osc_bal": 50.0, "osc2_semi": 0, "spread": 28.0,
            "sub_wave": 0, "ring_mod": 0.0, "osc_sync": 0, "fm_amt": 0.0, "uni_pan": 65.0,
            "lfo_target": 0, "lfo_wave": 0,
            "lfo2_rate": 1.8, "lfo2_depth": 0.0, "lfo2_target": 4, "lfo2_wave": 0,
            "swarm_depth": 20.0, "swarm_rate": 16.0, "glide": 8.0,
            "arp_on": 0, "arp_latch": 0, "arp_mode": 2, "arp_rate": 5,
            "arp_oct": 2, "arp_density": 100.0, "arp_gate": 72.0, "arp_accent": 35.0,
            "prog_style": 0, "prog_bars": 8, "prog_voicing": 0, "prog_mode": 0,
            "drum_tune": 0, "drum_decay": 100.0, "drum_tone": 60.0, "drum_level": 90.0,
            "euc_hits": 4, "euc_rot": 0, "swing": 50.0,
            "view_bar": 0, "drm_loop": 3, "bar_view": 0, "auto_fill": 0,
            "duck_amt": 87.0, "duck_src": 0, "duck_rel": 320.0, "drm_bus": 1,
            "root": 0, "scale": 0, "chord": 1,
            "theme": 1, "voice_mode": 0, "poly": 8, "at_dest": 0,
            "rand_style": 0, "rand_count": 0, "rand_chaos": 60.0, "save_slot": 0,
            "midi_synth_ch": 1, "midi_drum_ch": 10, "bt_mode": 0, "out_mode": 0,
            "save_action": 0, "bank_idx": 0,
        }
        self.gfx_state = StarfishGfxState()
        if self.presets:
            self.apply_preset(0, silent=True)

    def subs_for(self, page):
        return self.page_names.get(page, DEFAULT_PAGE_SUBS.get(page, [page]))

    def cur_sub(self, page=None):
        pg = page or self.page
        subs = self.subs_for(pg)
        return self.sub_idx.get(pg, 0) % max(1, len(subs))

    def set_param(self, idx, val):
        self.params[idx] = float(val)
        # Keep DSP LFO rate in 0..100 range even though UI displays 0.1..20Hz
        dsp_val = float(val)
        if idx == P_LFO_RATE:
            dsp_val = max(0.0, min(100.0, (float(val) / 20.0) * 100.0))
        self.lib.mp_set_param(int(idx), ctypes.c_float(dsp_val))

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
        ui_map = (
            ("shimmer", "shimmer"), ("cloud", "cloud"), ("feedback", "feedback"),
            ("spaceEra", "space_era"), ("satMode", "sat_mode"),
            ("gateShape", "gate_shape"), ("gateRate", "gate_rate"),
            ("gateDepth", "gate_depth"), ("gateSmooth", "gate_smooth"),
            ("fBalance", "f_balance"), ("fKeyfollow", "f_keyfollow"),
            ("f2EnvAmt", "f2_env"), ("velSens", "vel_sens"),
            ("oscBal", "osc_bal"), ("osc2Semi", "osc2_semi"), ("spread", "spread"),
            ("subWave", "sub_wave"), ("ringMod", "ring_mod"),
            ("oscSync", "osc_sync"), ("fmAmt", "fm_amt"), ("uniPan", "uni_pan"),
            ("lfoTarget", "lfo_target"), ("lfoWave", "lfo_wave"),
            ("lfo2Rate", "lfo2_rate"), ("lfo2Depth", "lfo2_depth"),
            ("lfo2Target", "lfo2_target"), ("lfo2Wave", "lfo2_wave"),
            ("swarmDepth", "swarm_depth"), ("swarmRate", "swarm_rate"),
            ("glide", "glide"), ("patchGainDb", "gain_db"),
            ("tiltEq", "tilt"), ("msWidth", "width"), ("punch", "punch"),
        )
        for pk, uk in ui_map:
            if pk in p and p[pk] is not None:
                self.ui[uk] = p[pk]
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
        self.ui["rand_count"] += 1
        self.show_hud(f"RANDOMIZED #{self.ui['rand_count']}")

    def show_hud(self, text, dur=1.4):
        self.hud_text = str(text)[:28]
        self.hud_until = time.monotonic() + dur

    def subpage_knobs(self, page, sub):
        """EXACT K1-K4 order of appearance matching src/types/starfish.ts (getStarfishSubPageKnobs)."""
        if page == "FX":
            if sub == 1:
                return [("DELAY MIX", "p", P_DELAY_MIX, 0, 100, "%"),
                        ("DELAY FB", "ui", "feedback", 0, 95, "%"),
                        ("SPACE", "ui", "space_era", 0, 4, "SE"),
                        ("SATURATION", "ui", "sat_mode", 0, 3, "SA")]
            if sub == 2:
                return [("SHAPE", "ui", "gate_shape", 0, 11, "GS"),
                        ("DEPTH", "ui", "gate_depth", 0, 100, "%"),
                        ("SMOOTH", "ui", "gate_smooth", 0, 90, "%"),
                        ("RATE", "ui", "gate_rate", 0, 3, "GR")]
            return [("SHIMMER", "ui", "shimmer", 0, 100, "%"),
                    ("CLOUD", "ui", "cloud", 0, 100, "%"),
                    ("DELAY", "p", P_DELAY_TIME, 5, 100, "DT"),
                    ("REVERB", "p", P_REVERB, 0, 100, "%")]
        if page == "SEL":
            if sub == 1:
                return [("FLT ENV", "p", P_F_ENV_AMT, -100, 100, "%"),
                        ("KEYFOLLOW", "ui", "f_keyfollow", 0, 100, "%"),
                        ("F2 ENV", "ui", "f2_env", -100, 100, "%"),
                        ("VEL SENS", "ui", "vel_sens", 0, 100, "%")]
            return [("FILTER 1", "p", P_F1_TYPE, 0, 3, "FT"),
                    ("ROUTING", "p", P_F_ROUTE, 0, 2, "RT"),
                    ("FILTER 2", "p", P_F2_TYPE, 0, 3, "FT"),
                    ("BALANCE", "ui", "f_balance", 0, 100, "%")]
        if page == "EDIT":
            if sub == 1:
                return [("SUB LEVEL", "p", P_SUB_LVL, 0, 100, "%"),
                        ("SUB WAVE", "ui", "sub_wave", 0, 2, "SW"),
                        ("NOISE", "p", P_NOISE_LVL, 0, 100, "%"),
                        ("RING MOD", "ui", "ring_mod", 0, 100, "%")]
            if sub == 2:
                return [("SYNC", "ui", "osc_sync", 0, 1, "OF"),
                        ("FM AMT", "ui", "fm_amt", 0, 100, "%"),
                        ("UNI PAN", "ui", "uni_pan", 0, 100, "%"),
                        ("DRIVE", "p", P_DRIVE, 0, 100, "%")]
            ow = int(self.params[P_OSC_WAVE]) % 6
            lbl3 = "WT POS" if ow == 5 else ("PULSE W" if ow == 2 else "SPREAD")
            key3 = ("p", P_PW) if ow in (2, 5) else ("ui", "spread")
            return [("OSC BAL", "ui", "osc_bal", 0, 100, "%"),
                    ("OSC2 PITCH", "ui", "osc2_semi", -24, 24, "SM"),
                    (lbl3, key3[0], key3[1], 0, 100, "%"),
                    ("UNISON", "p", P_UNISON, 1, 5, "V")]
        if page == "ENV":
            if sub == 1:
                return [("FLT ATK", "p", P_F_ATK, 0, 100, "MF"),
                        ("FLT DEC", "p", P_F_DEC, 0, 100, "MF"),
                        ("FLT SUS", "p", P_F_SUS, 0, 100, "%"),
                        ("FLT REL", "p", P_F_REL, 0, 100, "MF")]
            return [("ATTACK", "p", P_ATK, 0, 100, "MA"),
                    ("DECAY", "p", P_DEC, 0, 100, "MA"),
                    ("SUSTAIN", "p", P_SUS, 0, 100, "%"),
                    ("RELEASE", "p", P_REL, 0, 100, "MA")]
        if page == "LFO":
            if sub == 1:
                return [("RATE", "ui", "lfo2_rate", 0.1, 20.0, "HF"),
                        ("DEPTH", "ui", "lfo2_depth", 0, 100, "%"),
                        ("DEST", "ui", "lfo2_target", 0, 15, "LT"),
                        ("SHAPE", "ui", "lfo2_wave", 0, 3, "LW")]
            if sub == 2:
                return [("SWARM", "ui", "swarm_depth", 0, 100, "%"),
                        ("SWM RATE", "ui", "swarm_rate", 1, 80, "SR"),
                        ("GLIDE", "ui", "glide", 0, 85, "B"),
                        ("DETUNE", "p", P_DETUNE, 0, 100, "CT")]
            return [("RATE", "p", P_LFO_RATE, 0.1, 20.0, "HF"),
                    ("DEPTH", "p", P_LFO_DEPTH, 0, 100, "%"),
                    ("DEST", "ui", "lfo_target", 0, 15, "LT"),
                    ("SHAPE", "ui", "lfo_wave", 0, 3, "LW")]
        if page == "ARP":
            if sub == 1:
                return [("OCTAVES", "ui", "arp_oct", 1, 4, "OC"),
                        ("DENSITY", "ui", "arp_density", 10, 100, "%"),
                        ("GATE", "ui", "arp_gate", 20, 95, "%"),
                        ("ACCENT", "ui", "arp_accent", 0, 100, "%")]
            if sub == 2:
                return [("STYLE", "ui", "prog_style", 0, len(PROG_STYLES) - 1, "PS"),
                        ("BARS", "ui", "prog_bars", 4, 16, "BR"),
                        ("VOICING", "ui", "prog_voicing", 0, 3, "PV"),
                        ("MODE", "ui", "prog_mode", 0, 2, "PM")]
            return [("ARP", "ui", "arp_on", 0, 1, "OF"),
                    ("LATCH", "ui", "arp_latch", 0, 1, "OF"),
                    ("PATTERN", "ui", "arp_mode", 0, len(ARP_MODES) - 1, "AM"),
                    ("RATE", "ui", "arp_rate", 0, len(ARP_RATES) - 1, "AR")]
        if page == "SEQ":
            if sub == 1:
                return [("EUC HITS", "ui", "euc_hits", 0, 16, "B"),
                        ("ROTATE", "ui", "euc_rot", 0, 15, "RO"),
                        ("SWING", "ui", "swing", 50, 75, "%"),
                        ("PATTERN", "ui", "drum_pat", 0, max(0, len(self.drum_patterns) - 1), "PT")]
            if sub == 2:
                return [("VIEW BAR", "ui", "view_bar", 0, 3, "VB"),
                        ("DRM LOOP", "ui", "drm_loop", 0, 3, "DL"),
                        ("BAR VIEW", "ui", "bar_view", 0, 1, "BV"),
                        ("AUTO FILL", "ui", "auto_fill", 0, 3, "AF")]
            if sub == 3:
                return [("DUCK AMT", "ui", "duck_amt", 0, 100, "%"),
                        ("DUCK SRC", "ui", "duck_src", 0, 3, "DS"),
                        ("DUCK REL", "ui", "duck_rel", 60, 480, "MS"),
                        ("DRM BUS", "ui", "drm_bus", 0, 3, "DBU")]
            return [("TUNE", "ui", "drum_tune", -12, 12, "SM"),
                    ("DECAY", "ui", "drum_decay", 25, 200, "%"),
                    ("TONE", "ui", "drum_tone", 0, 100, "%"),
                    ("LEVEL", "ui", "drum_level", 0, 100, "%")]
        if page == "GLO":
            if sub == 1:
                return [("THEME", "ui", "theme", 0, 3, "TH"),
                        ("VOICE", "ui", "voice_mode", 0, 2, "VM"),
                        ("POLY", "ui", "poly", 1, 8, "V"),
                        ("AT DEST", "ui", "at_dest", 0, 3, "AT")]
            if sub == 2:
                return [("STYLE", "ui", "rand_style", 0, len(STYLE_NAMES) - 1, "ST"),
                        ("RANDOMIZE", "ui", "rand_trig", 0, 15, "RN"),
                        ("CHAOS", "ui", "rand_chaos", 20, 100, "%"),
                        ("BANK X", "ui", "save_slot", 0, 7, "SL")]
            if sub == 3:
                return [("SYNTH CH", "ui", "midi_synth_ch", 0, 16, "CH"),
                        ("DRUM CH", "ui", "midi_drum_ch", 0, 16, "CD"),
                        ("BT MIDI", "ui", "bt_mode", 0, 3, "BT"),
                        ("OUT LVL", "ui", "out_mode", 0, 3, "OM")]
            return [("ROOT", "ui", "root", 0, 11, "RK"),
                    ("SCALE", "ui", "scale", 0, len(SCALE_NAMES) - 1, "SC"),
                    ("CHORD", "ui", "chord", 0, len(CHORD_NAMES) - 1, "CR"),
                    ("TEMPO", "p", P_BPM, 60, 200, "BPM")]
        if page == "SAVE":
            return [("SLOT", "ui", "save_slot", 0, 7, "SL"),
                    ("ACTION", "ui", "save_action", 0, 2, "AC"),
                    ("BANK", "ui", "bank_idx", 0, max(0, len(self.banks) - 1), "BK"),
                    ("PATCH GN", "ui", "gain_db", -12, 12, "DB")]
        # HOME
        if sub == 1:
            return [("PATCH GN", "ui", "gain_db", -12, 12, "DB"),
                    ("TILT EQ", "ui", "tilt", -7, 7, "TQ"),
                    ("M/S WIDTH", "ui", "width", 0, 200, "%"),
                    ("PUNCH", "ui", "punch", 0, 100, "%")]
        if sub == 2:
            return [("SYNTH LVL", "p", P_SYNTH_LVL, 0, 100, "%"),
                    ("PROG LVL", "ui", "prog_lvl", 0, 100, "%"),
                    ("ARP LVL", "ui", "arp_lvl", 0, 100, "%"),
                    ("DRM LVL", "p", P_DRUM_LVL, 0, 100, "%")]
        return [("CUTOFF 1", "p", P_F1_CUTOFF, 40, 12500, "HZ"),
                ("RESO 1", "p", P_F1_RES, 0, 100, "%"),
                ("CUTOFF 2", "p", P_F2_CUTOFF, 40, 12500, "HZ"),
                ("RESO 2", "p", P_F2_RES, 0, 100, "%")]

    def active_k58(self):
        if self.page == "SEQ" and not self.browser_open:
            nxt = (self.cur_sub("SEQ") + 1) % len(self.subs_for("SEQ"))
            return self.subpage_knobs("SEQ", nxt)
        return [
            ("ART KIT", "vis", "kit", 0, len(self.vis_palettes), "VK"),
            ("INTENS",  "vis", "intens", 0, 100, "%"),
            ("HUE",     "vis", "hue", 0, 360, "DEG"),
            ("CHAOS",   "vis", "chaos", 0, 100, "%"),
        ]

    def get_val(self, kind, key):
        if kind == "vis":
            return {"kit": self.vis_kit, "intens": self.vis_intens, "hue": self.vis_hue, "chaos": self.vis_chaos}[key]
        if key == "drum_pat":
            return self.drum_pat
        if key == "rand_trig":
            return self.ui["rand_count"] % 16
        return self.params[key] if kind == "p" else self.ui[key]

    def fmt_val(self, val, unit):
        iv = int(round(val))
        if unit == "HZ": return f"{val / 1000:.1f}K" if val >= 1000 else f"{iv}HZ"
        if unit == "HF": return f"{val:.1f}HZ"
        if unit == "DT": return f"{val / 100:.2f}S"
        if unit == "MA": return _fmt_env_ms(val, 3000)
        if unit == "MF": return _fmt_env_ms(val, 2500)
        if unit == "MS": return f"{iv}MS"
        if unit == "SR": return f"{val * 0.05:.1f}HZ"
        if unit == "CT": return f"+{int(round(val * 0.78))}C"
        if unit == "SM": return f"{iv:+d}ST"
        if unit == "DB": return f"{val:+.1f}DB"
        if unit == "TQ": return "FLAT" if iv == 0 else f"{iv:+d}"
        if unit == "RO": return f"+{iv}"
        if unit == "BPM": return f"{iv} BPM"
        if unit == "DEG": return f"{iv}^"
        if unit == "VK":
            if iv >= len(self.vis_palettes):
                return "AUTO"
            return self.vis_palettes[iv].get("name", self.vis_palettes[iv].get("id", "KIT"))[:7]
        if unit == "FT": return FILTER_NAMES[iv & 3][:7]
        if unit == "RT": return ROUTE_NAMES[iv % 3]
        if unit == "SE": return SPACE_ERAS[iv % len(SPACE_ERAS)]
        if unit == "SA": return SAT_NAMES[iv % len(SAT_NAMES)]
        if unit == "SW": return SUB_WAVES[iv % len(SUB_WAVES)]
        if unit == "GS": return GATE_SHAPES[iv % len(GATE_SHAPES)]
        if unit == "GR": return GATE_RATES[iv & 3]
        if unit == "LT": return LFO_TARGETS[iv % len(LFO_TARGETS)]
        if unit == "LW": return LFO_WAVES[iv & 3]
        if unit == "AM": return ARP_MODES[iv % len(ARP_MODES)]
        if unit == "AR": return ARP_RATES[iv % len(ARP_RATES)]
        if unit == "PS": return PROG_STYLES[iv % len(PROG_STYLES)]
        if unit == "PV": return PROG_VOICINGS[iv & 3]
        if unit == "PM": return PROG_MODES[iv % 3]
        if unit == "BR": return f"{iv} BAR"
        if unit == "VB": return f"BAR {iv + 1}"
        if unit == "DL": return DRUM_LOOPS[iv & 3]
        if unit == "BV": return BAR_VIEWS[iv & 1]
        if unit == "AF": return AUTO_FILLS[iv & 3]
        if unit == "DS": return DUCK_SRCS[iv & 3]
        if unit == "DBU": return DRUM_BUSES[iv & 3]
        if unit == "PT": return f"P{iv + 1}"
        if unit == "SL": return f"X{iv + 1}"
        if unit == "AC": return SAVE_ACTIONS[iv % 3]
        if unit == "BK": return self.banks[iv % len(self.banks)].get("id", "A")
        if unit == "RK": return ROOT_NAMES[iv % 12]
        if unit == "SC": return SCALE_NAMES[iv % len(SCALE_NAMES)]
        if unit == "CR": return CHORD_NAMES[iv % len(CHORD_NAMES)]
        if unit == "TH": return THEME_NAMES[iv & 3]
        if unit == "VM": return VOICE_MODES[iv % 3]
        if unit == "AT": return AT_DESTS[iv & 3]
        if unit == "ST": return STYLE_NAMES[iv % len(STYLE_NAMES)]
        if unit == "RN": return f"GEN #{self.ui['rand_count']}" if self.ui["rand_count"] else "TURN!"
        if unit == "CH": return "OMNI" if iv == 0 else str(iv)
        if unit == "CD": return "OFF" if iv == 0 else str(iv)
        if unit == "BT": return BT_MODES[iv & 3]
        if unit == "OM": return OUT_MODES[iv & 3]
        if unit == "OF": return "ON" if iv else "OFF"
        if unit == "OC": return f"{iv} OCT"
        if unit == "V": return f"{iv}V"
        if unit == "B": return str(iv)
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

        specs = self.subpage_knobs(self.page, self.cur_sub()) if knob < 4 else self.active_k58()
        label, kind, key, lo, hi, unit = specs[knob % 4]
        if kind == "vis":
            if key == "kit":
                self.vis_kit = (self.vis_kit + (1 if steps > 0 else -1)) % (len(self.vis_palettes) + 1)
                self.show_hud(f"VISUAL: {self.fmt_val(self.vis_kit, 'VK')}", 1.0)
            elif key == "intens":
                self.vis_intens = max(0, min(100, self.vis_intens + steps * 2))
            elif key == "hue":
                self.vis_hue = (self.vis_hue + steps * 6) % 360
            else:
                self.vis_chaos = max(0, min(100, self.vis_chaos + steps * 2))
            return
        if key == "rand_trig":
            self.randomize_patch()
            return
        if key == "drum_pat":
            self.load_drum_pattern(self.drum_pat + (1 if steps > 0 else -1))
            return
        cur = self.get_val(kind, key)
        if unit == "HZ":
            nv = cur * (1.035 ** steps)
        elif unit in ("HF", "DB"):
            nv = cur + steps * 0.25
        elif unit in ("FT", "RT", "SE", "SA", "SW", "GS", "GR", "LT", "LW", "AM", "AR", "PS", "PV", "PM",
                      "BR", "VB", "DL", "BV", "AF", "DS", "DBU", "SL", "AC", "BK", "RK", "SC", "CR",
                      "TH", "VM", "AT", "ST", "CH", "CD", "BT", "OM", "OF", "OC", "V", "SM", "TQ", "RO", "BPM"):
            nv = round(cur + (1 if steps > 0 else -1))
        else:
            nv = cur + steps * 1.5
        nv = max(lo, min(hi, nv))
        if kind == "p":
            self.set_param(key, nv)
            if key == P_BPM:
                self.bpm = int(nv)
        else:
            self.ui[key] = nv
            if key in ("euc_hits", "euc_rot"):
                hits, rot = int(self.ui["euc_hits"]), int(self.ui["euc_rot"])
                for s in range(16):
                    on = 1 if (((s + rot) % 16) * hits) % 16 < hits else 0
                    self.lib.mp_set_drum_step(self.sel_drum, s, on)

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

            pressed = set()
            for btn, pg in self.button_map.items():
                if _bit_set(d, btn):
                    pressed.add(pg)
            for name in ("PAD_MODE", "KEYBOARD", "PLAY", "RECORD", "REC", "LEFT", "RIGHT"):
                b = n.BUTTON_NUMBER.get(name)
                if b is not None and _bit_set(d, b):
                    pressed.add(name)

            if not initial:
                for ev in pressed - self.btn_down:
                    self.boot_until = 0.0
                    if ev in PAGE_IDS and ev not in ("HOME", "SAVE"):
                        if self.page == ev and not self.browser_open:
                            subs = self.subs_for(ev)
                            self.sub_idx[ev] = (self.cur_sub(ev) + 1) % max(1, len(subs))
                            self.show_hud(f"{ev} {self.sub_idx[ev] + 1}/{len(subs)} {subs[self.sub_idx[ev]]}", 1.1)
                        else:
                            self.page = ev
                            self.browser_open = False
                            subs = self.subs_for(ev)
                            self.show_hud(f"{ev} {self.cur_sub(ev) + 1}/{len(subs)} {subs[self.cur_sub(ev)]}", 0.9)
                    elif ev == "PAD_MODE":
                        if self.page == "HOME" and not self.browser_open:
                            subs = self.subs_for("HOME")
                            self.sub_idx["HOME"] = (self.cur_sub("HOME") + 1) % max(1, len(subs))
                        else:
                            self.page = "HOME"
                            self.browser_open = False
                        subs = self.subs_for("HOME")
                        self.show_hud(f"HOME {self.cur_sub('HOME') + 1}/{len(subs)} {subs[self.cur_sub('HOME')]}", 1.0)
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
            self.btn_down = pressed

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
                        pi = self.osc_order.index(cur) if cur in self.osc_order else 0
                        nxt = self.osc_order[(pi + (1 if ev == "up" else -1)) % len(self.osc_order)]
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
        cw = getattr(n, "LED_WHITE", 0)
        cc = getattr(n, "LED_CYAN", cw)
        cb = getattr(n, "LED_BLUE", cc)
        cp = getattr(n, "LED_GREEN", cw)
        cs = getattr(n, "LED_ORANGE", cc)
        for btn, pg in self.button_map.items():
            led = n.LEDS.get(n.BUTTONS[btn])
            if led is not None:
                leds[led] = n.led_byte(cw, n.BRIGHT if self.page == pg else n.DIM)
        play_led = n.LEDS.get("PLAY")
        if play_led is not None:
            leds[play_led] = n.led_byte(cp, n.BRIGHT if self.playing else n.DIM)
        cur_step = self.lib.mp_get_cur_step()
        for pad in range(n.NUM_PADS):
            pnum = n.PAD_NUMBER[pad] - 1
            if self.page == "SEQ":
                on = bool(self.lib.mp_get_drum_step(self.sel_drum, pnum))
                if self.playing and pnum == cur_step:
                    leds[n.LED_PAD + pad] = n.led_byte(cw, n.BRIGHT)
                elif on:
                    leds[n.LED_PAD + pad] = n.led_byte(cs, n.BRIGHT)
                else:
                    leds[n.LED_PAD + pad] = n.led_byte(cb, n.DIM)
            else:
                leds[n.LED_PAD + pad] = n.led_byte(cc, n.BRIGHT if self.pad_down[pad] else n.DIM)

    def fill_gfx_state(self, now, scope_buf):
        st = self.gfx_state
        st.t = float(now)
        st.peak = float(self.lib.mp_get_peak())
        st.boot_pct = max(0.0, min(1.0, (now - self.boot_start) / BOOT_SPLASH_SECS)) if now < self.boot_until else -1.0
        st.boot_act = self.boot_act % 6
        st.page = PAGE_IDS.get(self.page, PG_HOME)
        subs = self.subs_for(self.page)
        st.sub_idx = self.cur_sub()
        st.sub_count = len(subs)
        st.playing = 1 if self.playing else 0
        st.cur_step = int(self.lib.mp_get_cur_step())
        st.sel_drum = int(self.sel_drum)
        st.drum_kit = int(self.drum_kit)
        st.bpm = int(self.bpm)
        st.browser_open = 1 if self.browser_open else 0
        st.preset_idx = int(self.preset_idx)
        st.preset_count = len(self.presets)
        st.pat_count = len(self.drum_patterns)
        st.vis_kit = int(self.vis_kit)
        st.vis_intens = int(self.vis_intens)
        st.vis_hue = int(self.vis_hue)
        st.vis_chaos = int(self.vis_chaos)

        if self.file_since is not None:
            held = now - self.file_since
            st.file_active = 1
            st.file_pct = max(0.0, min(1.0, held / FILE_HOLD_SECS))
            st.file_rem = max(0.0, FILE_HOLD_SECS - held)
        else:
            st.file_active = 0
        st.hud_active = 1 if (self.hud_text and now < self.hud_until) else 0
        st.hud_text = _cstr(self.hud_text, 32)

        st.osc_wave = int(self.params[P_OSC_WAVE]) % 6
        st.unison = int(self.params[P_UNISON])
        st.detune = float(self.params[P_DETUNE])
        st.pw = float(self.params[P_PW])
        st.f1_cut = float(self.params[P_F1_CUTOFF])
        st.f1_res = float(self.params[P_F1_RES])
        st.f1_type = int(self.params[P_F1_TYPE]) & 3
        st.f2_cut = float(self.params[P_F2_CUTOFF])
        st.f2_res = float(self.params[P_F2_RES])
        st.f2_type = int(self.params[P_F2_TYPE]) & 3
        st.f_route = int(self.params[P_F_ROUTE]) % 3
        st.atk, st.dec, st.sus, st.rel = float(self.params[P_ATK]), float(self.params[P_DEC]), float(self.params[P_SUS]), float(self.params[P_REL])
        st.fatk, st.fdec, st.fsus, st.frel = float(self.params[P_F_ATK]), float(self.params[P_F_DEC]), float(self.params[P_F_SUS]), float(self.params[P_F_REL])
        st.lfo_rate, st.lfo_depth = float(self.params[P_LFO_RATE]), float(self.params[P_LFO_DEPTH])
        st.lfo2_rate, st.lfo2_depth = float(self.ui["lfo2_rate"]), float(self.ui["lfo2_depth"])
        st.lfo_wave = int(self.ui["lfo_wave"]) & 3
        st.lfo2_wave = int(self.ui["lfo2_wave"]) & 3
        st.swarm = float(self.ui["swarm_depth"])
        st.swarm_rate = float(self.ui["swarm_rate"])
        st.glide = float(self.ui["glide"])
        st.shimmer, st.cloud = float(self.ui["shimmer"]), float(self.ui["cloud"])
        st.dly_mix, st.dly_time = float(self.params[P_DELAY_MIX]), float(self.params[P_DELAY_TIME])
        st.feedback, st.reverb, st.drive = float(self.ui["feedback"]), float(self.params[P_REVERB]), float(self.params[P_DRIVE])
        st.space_era = int(self.ui["space_era"]) % 5
        st.sat_mode = int(self.ui["sat_mode"]) & 3
        st.gate_shape = int(self.ui["gate_shape"]) % 12
        st.gate_rate = int(self.ui["gate_rate"]) & 3
        st.gate_depth, st.gate_smooth = float(self.ui["gate_depth"]), float(self.ui["gate_smooth"])
        st.synth_lvl, st.prog_lvl = float(self.params[P_SYNTH_LVL]), float(self.ui["prog_lvl"])
        st.arp_lvl, st.drum_lvl = float(self.ui["arp_lvl"]), float(self.params[P_DRUM_LVL])

        # Pack K1-K4 and K5-K8 in exact Starfish order
        k14 = self.subpage_knobs(self.page, st.sub_idx)
        k58 = self.active_k58()
        for i, (lbl, kind, key, lo, hi, unit) in enumerate(k14 + k58):
            val = self.get_val(kind, key)
            st.k_lbl[i].value = _cstr(lbl, 16)
            st.k_val[i].value = _cstr(self.fmt_val(val, unit), 16)
            st.k_pct[i] = max(0.0, min(1.0, (val - lo) / max(0.001, hi - lo)))

        ctypes.memmove(st.scope, scope_buf, ctypes.sizeof(st.scope))
        if self.page == "SEQ":
            for v in range(8):
                for s in range(16):
                    st.drum_grid[v * 16 + s] = 1 if self.lib.mp_get_drum_step(v, s) else 0

        pname = self.presets[self.preset_idx].get("name", "INIT PATCH") if self.presets else "STARFISH"
        st.preset_name = _cstr(pname[:22], 32)
        st.sub_title = _cstr(subs[st.sub_idx], 24)
        st.boot_title = _cstr(self.mascot_titles[self.boot_act % len(self.mascot_titles)], 24)
        st.boot_jingle = _cstr(self.jingle_names[self.boot_jingle % len(self.jingle_names)], 24)
        st.eng_name = _cstr(self.engines[st.osc_wave], 12)
        st.gate_name = _cstr(GATE_SHAPES[st.gate_shape], 12)
        st.gate_rate_name = _cstr(GATE_RATES[st.gate_rate], 8)
        for v in range(8):
            st.drum_names[v].value = _cstr(self.drum_names[v % len(self.drum_names)][:2], 4)

        if self.browser_open and self.presets:
            start = max(0, min(len(self.presets) - 8, self.preset_idx - 3))
            st.browser_start = start
            st.browser_sel = self.preset_idx - start
            for r in range(min(8, len(self.presets))):
                idx = start + r
                st.browser_names[r].value = _cstr(f"{idx + 1:03d} {self.presets[idx].get('name', 'PATCH')[:28]}", 36)

        pal_idx = (int(now / 12.0) % len(self.vis_palettes)) if self.vis_kit >= len(self.vis_palettes) else (self.vis_kit % len(self.vis_palettes))
        pal = self.vis_palettes[pal_idx]
        st.vis_title = _cstr(pal.get("title", "STAGE")[:15], 16)
        cols = pal.get("colors", ["#F59E0B", "#D97706", "#7C2D12", "#FDE68A"])
        for i in range(4):
            st.vis_col[i] = pack_u32(hue_rotate(hex_to_rgb(cols[i % len(cols)]), self.vis_hue))
        st.osc_bal = float(self.ui["osc_bal"])
        st.osc2_semi = float(self.ui["osc2_semi"])
        st.spread = float(self.ui["spread"])
        st.sub_lvl = float(self.params[P_SUB_LVL])
        st.noise_lvl = float(self.params[P_NOISE_LVL])
        st.ring_mod = float(self.ui["ring_mod"])
        st.fm_amt = float(self.ui["fm_amt"])
        st.uni_pan = float(self.ui["uni_pan"])
        st.sub_wave = int(self.ui["sub_wave"]) % 3
        st.osc_sync = 1 if self.ui["osc_sync"] else 0
        st.arp_on = 1 if self.ui["arp_on"] else 0
        st.arp_latch = 1 if self.ui["arp_latch"] else 0
        st.arp_mode = int(self.ui["arp_mode"]) % 6
        st.arp_rate = int(self.ui["arp_rate"]) & 7
        st.arp_oct = int(self.ui["arp_oct"])
        st.arp_density = float(self.ui["arp_density"])
        st.arp_gate = float(self.ui["arp_gate"])
        st.arp_accent = float(self.ui["arp_accent"])
        st.prog_style = int(self.ui["prog_style"]) % max(1, len(PROG_STYLES))
        st.prog_bars = int(self.ui["prog_bars"])
        st.root = int(self.ui["root"]) % 12
        st.scale = int(self.ui["scale"]) % 6
        st.voice_mode = int(self.ui["voice_mode"]) % 3
        st.poly = int(self.ui["poly"])
        st.rand_chaos = float(self.ui["rand_chaos"])
        st.save_slot = int(self.ui["save_slot"]) & 7
        st.save_action = int(self.ui["save_action"]) % 3
        st.midi_synth_ch = int(self.ui["midi_synth_ch"])
        st.midi_drum_ch = int(self.ui["midi_drum_ch"])
        st.bt_mode = int(self.ui["bt_mode"]) & 3
        st.out_mode = int(self.ui["out_mode"]) & 3
        st.gain_db = float(self.ui["gain_db"])
        st.tilt = float(self.ui["tilt"])
        st.width = float(self.ui["width"])
        st.punch = float(self.ui["punch"])
        st.f_balance = float(self.ui["f_balance"])
        st.f_keyfollow = float(self.ui["f_keyfollow"])
        st.f_env_amt = float(self.params[P_F_ENV_AMT])
        st.f2_env = float(self.ui["f2_env"])
        st.vel_sens = float(self.ui["vel_sens"])
        return st


def main():
    parser = argparse.ArgumentParser(description="STARFISH native 60-FPS runner on Maschine+")
    parser.add_argument("--gain", type=float, default=1.6, help="Master output gain (default 1.6)")
    parser.add_argument("--stats", type=float, default=10.0, help="Stats log interval in seconds")
    parser.add_argument("--log", default=None, help="Optional log file path")
    args = parser.parse_args()

    logfile = open(args.log, "w", buffering=1) if args.log else None

    def say(msg):
        if logfile:
            try:
                logfile.write(msg + "\n")
            except OSError:
                pass
        try:
            print(msg, flush=True)
        except (BrokenPipeError, OSError):
            pass

    so_path = os.path.join(HERE, "libstarfish_dsp.so")
    if not os.path.isfile(so_path):
        say(f"ERROR: {so_path} not found. Run bash run.sh or download from GitHub Actions.")
        sys.exit(1)

    nimh = load_demo()
    lib = ctypes.CDLL(so_path)
    if not hasattr(lib, "mp_gfx_render_left") or not hasattr(lib, "mp_gfx_version") or lib.mp_gfx_version() < 4:
        say("ERROR: libstarfish_dsp.so is outdated (requires gfx v4). Re-upload & rebuild via GitHub Actions.")
        sys.exit(1)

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
    lib.mp_gfx_clear.argtypes = (ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_int, ctypes.c_int)
    lib.mp_gfx_render_left.argtypes = (ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.POINTER(StarfishGfxState))
    lib.mp_gfx_render_right.argtypes = (ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.POINTER(StarfishGfxState))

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
        unblank_fb("/dev/fb0")
        fb_l = nimh.Framebuffer("left")
        say(f"fb_l: name={getattr(fb_l,'name','?')} w={getattr(fb_l,'width','?')} h={getattr(fb_l,'height','?')} stride={getattr(fb_l,'fb_stride','?')} x={getattr(fb_l,'fb_x','?')} mm={fb_len(fb_l)}")
        if os.path.exists("/dev/fb1"):
            try:
                fb_r = RawLinuxFB("/dev/fb1", "fb1_direct")
                say(f"fb_r: name={fb_r.name} path=/dev/fb1 w={fb_r.width} h={fb_r.height} stride={fb_r.fb_stride} buf={fb_len(fb_r)}")
            except Exception as e:
                say(f"Direct /dev/fb1 open failed ({e}); trying NI Framebuffer('right')...")
        if fb_r is None:
            try:
                fb_r = nimh.Framebuffer("right")
                say(f"fb_r: name={getattr(fb_r,'name','?')} w={getattr(fb_r,'width','?')} h={getattr(fb_r,'height','?')} stride={getattr(fb_r,'fb_stride','?')} x={getattr(fb_r,'fb_x','?')} mm={fb_len(fb_r)}")
            except Exception as e2:
                say(f"NI right display failed: {e2}")

        say(f"button_map={ {nimh.BUTTONS.get(b,'?'): pg for b, pg in app.button_map.items()} } FILE_bits={app.file_bits}")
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
        lp = fb_ptr(fb_l)
        ls, lx, ly, lm = int(getattr(fb_l, "fb_stride", W * 4)), int(getattr(fb_l, "fb_x", 0)), int(getattr(fb_l, "fb_y", 0)), fb_len(fb_l)
        rp = fb_ptr(fb_r) if fb_r else None
        rs = int(getattr(fb_r, "fb_stride", W * 4)) if fb_r else 0
        rx = int(getattr(fb_r, "fb_x", 0)) if fb_r else 0
        ry = int(getattr(fb_r, "fb_y", 0)) if fb_r else 0
        rm = fb_len(fb_r) if fb_r else 0

        app.boot_start = time.monotonic()
        app.boot_until = app.boot_start + BOOT_SPLASH_SECS
        next_stats = app.boot_start + (args.stats or 1e9)
        frame_dt = 1.0 / TARGET_FPS
        say(f"STARFISH native 45-FPS running. Hold FILE 1.5s or Ctrl-C to quit.")

        while not stop.is_set():
            deadline = time.monotonic() + frame_dt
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
            st = app.fill_gfx_state(now, scope_buf)
            lib.mp_gfx_render_left(lp, ls, lx, ly, lm, ctypes.byref(st))
            fb_l.flush()
            if fb_r:
                lib.mp_gfx_render_right(rp, rs, rx, ry, rm, ctypes.byref(st))
                fb_r.flush()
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
            clear_hw_fb(fb_l, lib)
        if fb_r:
            clear_hw_fb(fb_r, lib)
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
