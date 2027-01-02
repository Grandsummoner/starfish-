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
import glob
import importlib.machinery
import importlib.util
import json
import math
import mmap
import os
import queue
import random
import select
import signal
import struct
import sys
import threading
import time
import wave
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.environ.get("NI_DEMO", "/usr/bin/ni-maschine-plus-demo")
W, H = 480, 272
KNOB_COUNTS_PER_DETENT = float(os.environ.get("MP_KNOB_COUNTS", "12"))
KNOB_ACCEL_REF = float(os.environ.get("MP_KNOB_REF", "500"))
KNOB_ACCEL_MAX = float(os.environ.get("MP_KNOB_MAX", "4"))
FILE_HOLD_SECS = 1.5
BOOT_SPLASH_SECS = 3.2
TARGET_FPS = 40.0

_json_save_lock = threading.Lock()
_json_save_pending = {}
_json_save_evt = threading.Event()
_json_writer_started = False


def _json_writer_loop():
    while True:
        _json_save_evt.wait(0.25)
        _json_save_evt.clear()
        with _json_save_lock:
            items = list(_json_save_pending.items())
            _json_save_pending.clear()
        for path, payload in items:
            try:
                tmp = path + ".tmp"
                with open(tmp, "w") as f:
                    f.write(payload)
                os.replace(tmp, path)
            except OSError:
                pass


def _async_json_save(path, obj):
    global _json_writer_started
    try:
        payload = json.dumps(obj)
    except Exception:
        return
    with _json_save_lock:
        _json_save_pending[path] = payload
        if not _json_writer_started:
            _json_writer_started = True
            threading.Thread(target=_json_writer_loop, daemon=True).start()
    _json_save_evt.set()


def _flush_json_saves():
    with _json_save_lock:
        items = list(_json_save_pending.items())
        _json_save_pending.clear()
    for path, payload in items:
        try:
            tmp = path + ".tmp"
            with open(tmp, "w") as f:
                f.write(payload)
            os.replace(tmp, path)
        except OSError:
            pass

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
P_VOICE_MODE, P_GLIDE, P_AT_DEST, P_POLY_MAX = 32, 33, 34, 35
P_PROG_LVL, P_ARP_LVL, P_OSC_BAL, P_OSC2_SEMI, P_SPREAD = 36, 37, 38, 39, 40
# v9: FX, Master Stage, Synth/Filter extensions, 4 LFOs, Swarm, Swing, Sidechain, Drum Bus
P_SHIMMER, P_CLOUD, P_FEEDBACK, P_SPACE_ERA, P_SAT_MODE = 41, 42, 43, 44, 45
P_GATE_SHAPE, P_GATE_DEPTH, P_GATE_SMOOTH, P_GATE_RATE = 46, 47, 48, 49
P_TILT, P_WIDTH, P_PUNCH = 50, 51, 52
P_SUB_WAVE, P_RING_MOD, P_OSC_SYNC, P_FM_AMT, P_UNI_PAN = 53, 54, 55, 56, 57
P_F_BALANCE, P_F_KEYFOLLOW, P_F2_ENV, P_VEL_SENS = 58, 59, 60, 61
P_LFO1_WAVE, P_LFO1_TARGET = 62, 63
P_LFO2_RATE, P_LFO2_DEPTH, P_LFO2_WAVE, P_LFO2_TARGET = 64, 65, 66, 67
P_LFO3_RATE, P_LFO3_DEPTH, P_LFO3_WAVE, P_LFO3_TARGET = 68, 69, 70, 71
P_LFO4_RATE, P_LFO4_DEPTH, P_LFO4_WAVE, P_LFO4_TARGET = 72, 73, 74, 75
P_SWARM_DEPTH, P_SWARM_RATE = 76, 77
P_SWING, P_DUCK_AMT, P_DUCK_SRC, P_DUCK_REL, P_DRM_BUS = 78, 79, 80, 81, 82
# v12: 4-bar drum loop, auto-fill, pan mode, limiter mode, humanize, master tune, pitch bend, mod wheel
P_DRM_LOOP, P_AUTO_FILL, P_PAN_MODE, P_LIM_MODE = 83, 84, 85, 86
P_HUMANIZE, P_MASTER_TUNE, P_PITCH_BEND, P_MOD_WHEEL = 87, 88, 89, 90
# v13: mod wheel destination + 16 live perform punch-in FX
P_MOD_DEST, P_PERF_FX = 91, 92
# v17: independent per-track FX sends + per-track ARP/PROG voice overrides
P_SYNTH_FX_SEND, P_ARP_FX_SEND, P_PROG_FX_SEND = 93, 94, 95
P_ARP_VOICE, P_ARP_CUTOFF, P_ARP_DECAY = 96, 97, 98
P_PROG_VOICE, P_PROG_CUTOFF, P_PROG_DECAY = 99, 100, 101
# v18: independent per-track Delay send, Reverb send, and Drive
P_SYNTH_DLY_SEND, P_ARP_DLY_SEND, P_PROG_DLY_SEND = 102, 103, 104
P_SYNTH_REV_SEND, P_ARP_REV_SEND, P_PROG_REV_SEND = 105, 106, 107
P_SYNTH_DRIVE, P_ARP_DRIVE, P_PROG_DRIVE = 108, 109, 110

# Page IDs matching native/starfish_gfx.c (v15)
PG_HOME, PG_FX, PG_SEL, PG_ENV, PG_LFO, PG_EDIT, PG_GLO, PG_ARP, PG_SEQ, PG_SAVE, PG_LOCK, PG_REC = range(12)
PAGE_IDS = {
    "HOME": PG_HOME, "FX": PG_FX, "SEL": PG_SEL, "ENV": PG_ENV, "LFO": PG_LFO,
    "EDIT": PG_EDIT, "GLO": PG_GLO, "ARP": PG_ARP, "SEQ": PG_SEQ, "SAVE": PG_SAVE,
    "LOCK": PG_LOCK, "REC": PG_REC,
}

DEFAULT_PAGE_SUBS = {
    "HOME": ["INSTRUMENT"],
    "FX":   ["DELAY", "REVERB", "TONE & MOD", "TRANCE GATE"],
    "SEL":  ["FILTER ARCH", "FILTER MOD", "DRIFT & GLIDE"],
    "ENV":  ["AMP ENV", "FILTER ENV"],
    "LFO":  ["LFO 1 MATRIX", "LFO 2 MATRIX", "LFO 3 MATRIX", "LFO 4 MATRIX"],
    "EDIT": ["OSC & UNI", "SUB & NOI", "SYNC & DRV"],
    "GLO":  ["KEY & TUNE", "UI & VOICE", "RANDOM", "MIDI CH", "SCREENSAVER"],
    "ARP":  ["ARP SETUP", "ARP GROOVE", "PROGRESSIONS"],
    "SEQ":  ["DRUM VOX", "EUCLID & HUM", "DRUM LOOP", "TRIG & TIMING"],
    "LOCK": ["LIVE MEMORY"],
    "REC":  ["REC SETUP"],
    "SAVE": ["BANK X SAVE"],
    "IDEAS": ["SONGWRITER"],
}
SS_TIMEOUT_LABELS = ("OFF", "30S", "1M", "2M", "5M", "10M", "15M", "NOW")
SS_TIMEOUT_SECS = (0, 30, 60, 120, 300, 600, 900, 0)
SAMPLE_PARAM_DEFS = (
    # Bank 0: K1..K8
    ("PITCH",  -24.0, 24.0, 0.0,  1.0),
    ("LEN",      0.02, 1.0, 0.90, 0.02),
    ("DRIVE",    0.0,  1.0, 0.0,  0.02),
    ("FILTER",   0.0,  1.0, 1.0,  0.02),
    ("RES",      0.0,  1.0, 0.08, 0.02),
    ("PAN",      0.0,  1.0, 0.50, 0.02),
    ("VOL",      0.0,  1.0, 0.85, 0.02),
    ("COND",     0.0,  6.0, 0.0,  1.0),
    # Bank 1: K9..K16 (SHIFT + LOCK)
    ("ATTACK",   0.0,  1.0, 0.0,  0.02),
    ("START",    0.0,  0.92,0.0,  0.02),
    ("END",      0.08, 1.0, 1.0,  0.02),
    ("CRUSH",    0.0,  1.0, 0.0,  0.02),
    ("CHORUS",   0.0,  1.0, 0.0,  0.02),
    ("REVERB",   0.0,  1.0, 0.12, 0.02),
    ("DELAY",    0.0,  1.0, 0.0,  0.02),
    ("RATCHET",  1.0,  4.0, 1.0,  1.0),
)
SAMPLE_COND_LABELS = ("100%", "75%", "50%", "25%", "1:2", "2:2", "1:4")
SAMPLE_FILL_LABELS = ("OFF", "1/4", "1/2", "ALL")
IDEAS_KB_CHARS = (
    "1","2","3","4","5","6","7","8","9","0",
    "Q","W","E","R","T","Y","U","I","O","P",
    "A","S","D","F","G","H","J","K","L","-",
    "Z","X","C","V","B","N","M","_","SP","DL",
)
IDEAS_PATH = os.path.join(HERE, "starfish_song_ideas.json")
IDEAS_PART_TYPES = ("INTRO", "VERSE", "PRE", "CHORUS", "BRIDGE", "DROP", "BREAK", "OUTRO")
IDEAS_LANE_NAMES = ("BASS", "SUB", "CHORD", "PAD", "ARP", "MEL", "LEAD", "FX")
IDEAS_BAR_OPTS = (1, 2, 4, 8, 16)
IDEAS_QUANT_NAMES = ("1/16", "1/8", "FREE")
IDEAS_MAX_PARTS = 32
IDEAS_MAX_CHAIN = 32
IDEAS_MAX_INST = 8
# v25: 16 generative styles inspired by Lucid Rhythms (@LucidRhythms)
# (name, energy=SPD, density=DEN, evolve=DLY, space=REV, harmony=TONE, movement=LOUD, glitch=DECAY, vis_spd=GLOW, prog_id, scale_id)
AUTOJAM_SCENES = [
    ("SPACE PENDULUM",  34, 30, 32, 72, 62, 72, 28, 68, 1, 5),
    ("HAMMER WAVES",    48, 44, 34, 62, 58, 76, 26, 74, 2, 1),
    ("FADING SCAPES",   46, 36, 48, 86, 66, 74, 54, 66, 3, 2),
    ("VOID HARP",       52, 48, 38, 68, 54, 72, 34, 72, 4, 2),
    ("RAIN SERENADE",   44, 40, 42, 76, 70, 78, 30, 70, 5, 1),
    ("GOLDEN CAVE",     50, 36, 44, 84, 60, 76, 40, 62, 6, 4),
    ("BLACK HOLE",      34, 24, 40, 88, 48, 78, 52, 54, 7, 2),
    ("SINE RHYTHMS",    60, 54, 24, 50, 52, 76, 22, 78, 8, 8),
    ("SACRED PRISM",    46, 42, 38, 74, 68, 72, 38, 76, 9, 6),
    ("GLASS TIDES",     42, 34, 44, 82, 74, 74, 44, 68, 10, 5),
    ("SOLAR ORBIT",     56, 46, 34, 66, 78, 70, 36, 78, 11, 1),
    ("ECHO CANYON",     54, 38, 52, 80, 56, 76, 32, 66, 12, 2),
    ("CRYSTAL BLOOM",   60, 50, 38, 70, 82, 76, 34, 82, 13, 3),
    ("SUBMERGED",       38, 30, 42, 80, 44, 78, 42, 58, 14, 2),
    ("PHASE CHIMES",    54, 48, 34, 66, 64, 76, 34, 74, 15, 7),
    ("STARLIGHT PULSE", 44, 36, 38, 76, 72, 74, 32, 74, 16, 9),
]
AUTOJAM_PHASES = ("AMBIENT", "BUILD", "PEAK", "DROP")
# v25: Unified 8-knob specs for ALL 16 PAD MODES (matches VIS_KL/VIS_KR in starfish_gfx.c)
# K1=Speed, K2=Density, K3=LOUD, K4=Delay/Echo/Trail/Ping, K5=Reverb/Hall/Mist/etc., K6=Tone, K7=DECAY, K8=Glow
PAD_VIS_KNOBS = [
    # 0: SPACE PENDULUM (matches attached space_pendulum_e45d4eed.html)
    ([("TEMPO", "aj", "energy", 0, 100, "%"), ("COUNT", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("TRAIL", "aj", "evolve", 0, 100, "%")],
     [("REVERB", "aj", "space", 0, 100, "%"), ("BASS/CH", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("GLOW", "aj", "vis", 0, 100, "%")]),
    # 1: HAMMER WAVES
    ([("SPEED", "aj", "energy", 0, 100, "%"), ("STRINGS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("ECHO", "aj", "evolve", 0, 100, "%")],
     [("REVERB", "aj", "space", 0, 100, "%"), ("HARMONY", "aj", "harmony", 0, 100, "%"),
      ("STRIKE", "aj", "glitch", 0, 100, "%"), ("BLOOM", "aj", "vis", 0, 100, "%")]),
    # 2: FADING SCAPES
    ([("DRIFT", "aj", "energy", 0, 100, "%"), ("RIDGES", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("DELAY", "aj", "evolve", 0, 100, "%")],
     [("MIST", "aj", "space", 0, 100, "%"), ("CHORD", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("DEPTH", "aj", "vis", 0, 100, "%")]),
    # 3: VOID HARP
    ([("PULSE", "aj", "energy", 0, 100, "%"), ("STRINGS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("ECHO", "aj", "evolve", 0, 100, "%")],
     [("VOID", "aj", "space", 0, 100, "%"), ("TUNING", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("AURORA", "aj", "vis", 0, 100, "%")]),
    # 4: RAIN SERENADE
    ([("RATE", "aj", "energy", 0, 100, "%"), ("DROPS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("TRAIL", "aj", "evolve", 0, 100, "%")],
     [("HALL", "aj", "space", 0, 100, "%"), ("MODE", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("NIGHT", "aj", "vis", 0, 100, "%")]),
    # 5: GOLDEN CAVE
    ([("PACE", "aj", "energy", 0, 100, "%"), ("COLUMNS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("ECHO", "aj", "evolve", 0, 100, "%")],
     [("CAVERN", "aj", "space", 0, 100, "%"), ("FIFTHS", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("AMBER", "aj", "vis", 0, 100, "%")]),
    # 6: BLACK HOLE
    ([("ORBIT", "aj", "energy", 0, 100, "%"), ("STARS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("TRAIL", "aj", "evolve", 0, 100, "%")],
     [("ABYSS", "aj", "space", 0, 100, "%"), ("DRONE", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("HORIZON", "aj", "vis", 0, 100, "%")]),
    # 7: SINE RHYTHMS
    ([("CLOCK", "aj", "energy", 0, 100, "%"), ("RATIO", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("DELAY", "aj", "evolve", 0, 100, "%")],
     [("SPACE", "aj", "space", 0, 100, "%"), ("SPREAD", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("GLOW", "aj", "vis", 0, 100, "%")]),
    # 8: SACRED PRISM
    ([("SPIN", "aj", "energy", 0, 100, "%"), ("PETALS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("TRAIL", "aj", "evolve", 0, 100, "%")],
     [("HALO", "aj", "space", 0, 100, "%"), ("TONE", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("LIGHT", "aj", "vis", 0, 100, "%")]),
    # 9: GLASS TIDES
    ([("SURGE", "aj", "energy", 0, 100, "%"), ("LAYERS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("ECHO", "aj", "evolve", 0, 100, "%")],
     [("GLASS", "aj", "space", 0, 100, "%"), ("SHIME", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("TIDE", "aj", "vis", 0, 100, "%")]),
    # 10: SOLAR ORBIT
    ([("YEAR", "aj", "energy", 0, 100, "%"), ("MOONS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("TRAIL", "aj", "evolve", 0, 100, "%")],
     [("CORONA", "aj", "space", 0, 100, "%"), ("CHORD", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("GOLD", "aj", "vis", 0, 100, "%")]),
    # 11: ECHO CANYON
    ([("PACE", "aj", "energy", 0, 100, "%"), ("WALLS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("DELAY", "aj", "evolve", 0, 100, "%")],
     [("ECHO", "aj", "space", 0, 100, "%"), ("RANGE", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("AIR", "aj", "vis", 0, 100, "%")]),
    # 12: CRYSTAL BLOOM
    ([("GROWTH", "aj", "energy", 0, 100, "%"), ("FACETS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("ECHO", "aj", "evolve", 0, 100, "%")],
     [("HALL", "aj", "space", 0, 100, "%"), ("OCTAVE", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("BLOOM", "aj", "vis", 0, 100, "%")]),
    # 13: SUBMERGED
    ([("DRIFT", "aj", "energy", 0, 100, "%"), ("BUBBLES", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("PING", "aj", "evolve", 0, 100, "%")],
     [("DEPTH", "aj", "space", 0, 100, "%"), ("SUB", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("ABYSS", "aj", "vis", 0, 100, "%")]),
    # 14: PHASE CHIMES
    ([("SHIFT", "aj", "energy", 0, 100, "%"), ("BARS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("DELAY", "aj", "evolve", 0, 100, "%")],
     [("RING", "aj", "space", 0, 100, "%"), ("INTERVL", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("GLOW", "aj", "vis", 0, 100, "%")]),
    # 15: STARLIGHT PULSE
    ([("PULSE", "aj", "energy", 0, 100, "%"), ("STARS", "aj", "density", 0, 100, "%"),
      ("LOUD", "aj", "movement", 0, 100, "%"), ("TRAIL", "aj", "evolve", 0, 100, "%")],
     [("COSMOS", "aj", "space", 0, 100, "%"), ("CHORD", "aj", "harmony", 0, 100, "%"),
      ("DECAY", "aj", "glitch", 0, 100, "%"), ("BRIGHT", "aj", "vis", 0, 100, "%")]),
]
# v21: 8 vertical radio variations in NOTES mode (1-4: bass+melody variations, 5-8: lush harmonic extensions)
NOTES_VAR_NAMES = ("ROW1 BASE", "ROW2 ALT", "OCT MEL", "5TH MEL", "SHIMMER", "MAJ7 PAD", "CASCADE", "HARMONY")
SAVE_MODES = ("NEW", "OVRWRT")
LFO_GATE_BAR_LABELS = ("1/4B", "1/2B", "1BAR", "2BAR", "4BAR", "8BAR")
REC_BAR_OPTS = [1, 2, 4, 8, 16]
REC_MODE_OPTS = ["QUANT", "FREE"]
REC_SYNC_OPTS = ["IMMED", "BEAT", "BAR"]
REC_COUNTIN_OPTS = ["OFF", "1 BAR", "2 BAR"]
# v13: GROUP A-D left-to-right order: SYNTH (Cyan), ARP (Orange), PROG (Purple), DRUMS (Green)
TRACK_NAMES = ("SYNTH", "ARP", "PROG", "DRUMS")
MOD_DESTS = ["CUTOFF", "VIBRATO", "RESO", "DRIVE", "CHORUS", "PW/WT", "PITCH", "TREMOLO"]
PERFORM_FX_NAMES = [
    "OFF",       "PUMP 1/4",  "KILL SUB",  "LPF 1/16",  "HPF 1/16",
    "RPT 1/4",   "RPT 1/8",   "RPT 1/16",  "REV 1/16",
    "DLY 1/16",  "DLY 3/16",  "ROLL 1/16", "TAPE BRK",
    "CHOP 1/16", "OFFBT 16",  "ACID 16",   "TRIP 16",
]
COND_NAMES = ["ALL", "1:2", "2:2", "1:4", "2:4", "3:4", "4:4", "FILL", "!FILL"]
DEFAULT_ENGINES = [
    "HYPERSAW", "SAW", "PWM", "TRIANGLE", "SYNC", "WAVETABL",
    "2-OP FM", "WAVEFOLD", "SUPERSQR", "FORMANT", "CHORD", "PLUCK",
]
CHORD_ENG_NAMES = ["OCTAVE", "FIFTH", "MINOR", "MAJOR", "MIN 7", "MAJ 7", "SUS2", "SUS4"]
VOWEL_NAMES = ["A", "E", "I", "O", "U"]
FILTER_NAMES = ["LOWPASS", "BANDPASS", "HIGHPASS", "NOTCH"]
ROUTE_NAMES = ["SERIAL", "PARALLEL", "SPLIT"]
SUB_WAVES = ["SQUARE", "SINE", "TRI"]
SPACE_ERAS = ["PLATE", "HALL", "COSMOS", "ARENA", "FREEZE"]
SAT_NAMES = ["SOFT", "TUBE", "HARD", "OFF"]
GATE_SHAPES = [
    "OFF", "1/16 PMP", "TRANCE 1", "TRANCE 2", "SIDECHN", "STUTTER",
    "EURO", "TRIPLET", "OFFBEAT", "GALLOP", "SYNCOP", "HLD CHOP",
    "IDM GLIT", "EUC 5/16", "EUC 7/16", "REV SWEL", "SCATTER", "DUB CHOP",
    "ACID SQ", "POLY 3:4",
]
GATE_RATES = ["1/2", "1/4", "3/16D", "1/8", "1/8T", "1/16", "1/16T", "1/32"]
LFO_WAVES = ["SINE", "TRI", "SAW", "SQR", "RMP DN", "S&H"]
LFO_TARGETS = [
    "FLT1 CUT", "FLT2 CUT", "PITCH", "AMP", "PAN", "PW", "DETUNE", "RESO",
    "FX MIX", "DRIVE", "FM", "RING", "SUB", "NOISE", "SHIM", "SPREAD",
    "OSC BAL", "OSC2 PT", "F BAL", "F2 RESO", "DLY TIME", "GATE SHP", "CHORUS", "WIDTH",
]
# Exact OG Grandsummoner/starfish enums (v12: extended slower than 1/4 and faster than 1/32)
ARP_MODES = ["UP", "DOWN", "UP/DN", "RAND", "RND WLK", "ORDER", "ROTATE(S)", "ROTATE(M)", "ROTATE(F)"]
ARP_RATES = ["1/1", "1/2", "1/2T", "1/4", "1/4T", "1/8", "1/8D", "1/8T", "1/16", "1/16D", "1/16T", "1/32", "1/32T", "1/64"]
ARP_BEAT_DIV = [4.0, 2.0, 4.0/3.0, 1.0, 2.0/3.0, 0.5, 0.75, 1.0/3.0, 0.25, 0.375, 1.0/6.0, 0.125, 1.0/12.0, 0.0625]
VEL_CURVES = ["SOFT", "LINEAR", "HARD", "FIXED"]
PAN_MODES = ["STEREO", "WIDE", "MONO"]
LIM_MODES = ["GENTLE", "TIGHT", "LOUD"]
CHORD_EXTS = ["TRIAD", "7TH", "9TH", "SUS2", "SUS4"]
# (name, tag, deg[4], ext[4], turn[4], main_art, alt_art, prefer_min)
# ext: 0="", 1="7", 2="9", 3="sus2", 4="sus4"  |  art: 0=PAD, 1=STAB, 2=OFFBEAT, 3=STRUM, 4=RIFF, 5=MINIMAL
PROG_DEFS = [
    ("OFF",         "BYPASS",          (0,0,0,0), (0,0,0,0), (0,0,0,0), 0, 0, 0),
    ("01 UPLIFT",   "vi-IV-I-V",       (5,3,0,4), (1,1,3,0), (5,3,1,4), 0, 3, 1),
    ("02 FESTIVAL", "i-VI-III-VII",    (0,5,2,6), (0,1,0,4), (0,5,3,4), 1, 2, 1),
    ("03 ANJUNA",   "i-VII-VI-VII",    (0,6,5,6), (1,3,2,0), (0,6,5,4), 0, 3, 1),
    ("04 EUPHORIA", "IV-V-vi-iii",     (3,4,5,2), (1,4,1,0), (3,4,5,0), 3, 0, 0),
    ("05 STADIUM",  "I-V-vi-IV",       (0,4,5,3), (3,0,1,1), (0,4,1,3), 1, 3, 0),
    ("06 DARK PSY", "i-bII-i-VII",     (0,1,0,6), (3,0,4,0), (0,1,5,6), 4, 2, 1),
    ("07 MELO TECH","i-iv-VI-V",       (0,3,5,4), (1,1,3,4), (0,3,1,4), 2, 4, 1),
    ("08 DEEP HSE", "i9-iv7-VII7-III", (0,3,6,2), (2,1,1,1), (0,3,1,4), 1, 2, 1),
    ("09 SYNTHWV",  "i-VI-VII-v",      (0,5,6,4), (3,1,0,1), (0,3,6,4), 0, 3, 1),
    ("10 EURO 90S", "vi-IV-I-V9",      (5,3,0,4), (0,0,2,4), (5,1,3,4), 1, 2, 0),
    ("11 CHILL",    "IV7-iii7-ii7-I9", (3,2,1,0), (1,1,1,2), (3,2,1,4), 3, 0, 0),
    ("12 PROG ROLL","i-III-VII-iv",    (0,2,6,3), (1,3,0,1), (0,2,5,4), 2, 4, 1),
    ("13 DREAM",    "I9-iii7-vi7-IV7", (0,2,5,3), (2,1,1,1), (0,2,1,4), 0, 3, 0),
    ("14 ACID HYP", "i-i-VII-VI",      (0,0,6,5), (0,4,0,1), (0,1,6,4), 4, 1, 1),
    ("15 CYBER",    "i-bII-iv-V",      (0,1,3,4), (4,1,0,4), (0,5,1,4), 1, 4, 1),
    ("16 ANTHEM",   "VI-VII-i-V",      (5,6,0,4), (1,4,2,4), (5,6,3,4), 3, 1, 1),
]
PROG_STYLES = [p[0] for p in PROG_DEFS]
PROG_VOICINGS = ["CLOSE", "OPEN 5TH", "VOICE LD", "OCT BASS"]
PROG_MODES = ["KEY TRIG", "AUTO OVR", "AUTO LEAD"]
PROG_SECTS = ["INTRO", "VERSE", "BRIDGE", "BREAK", "CHORUS", "END"]
PROG_ARTS = ["PAD", "STAB", "OFFBEAT", "STRUM", "RIFF", "MINIMAL"]
OG_SCALES = [
    (0, 2, 4, 5, 7, 9, 11),  # 1 MAJOR
    (0, 2, 3, 5, 7, 8, 10),  # 2 NAT MINOR
    (0, 2, 3, 5, 7, 8, 11),  # 3 HARM MIN
    (0, 2, 3, 5, 7, 9, 11),  # 4 MEL MIN
    (0, 2, 3, 5, 7, 9, 10),  # 5 DORIAN
    (0, 1, 3, 5, 7, 8, 10),  # 6 PHRYGIAN
    (0, 2, 4, 6, 7, 9, 11),  # 7 LYDIAN
    (0, 2, 4, 5, 7, 9, 10),  # 8 MIXOLYDIAN
    (0, 1, 3, 5, 6, 8, 10),  # 9 LOCRIAN
    (0, 2, 4, 7, 9),         # 10 MAJ PENT
    (0, 3, 5, 7, 10),        # 11 MIN PENT
]
DRUM_LOOPS = ["1 BAR", "2 BAR", "3 BAR", "4 BAR"]
BAR_VIEWS = ["FOLLOW", "FIXED"]
AUTO_FILLS = ["OFF", "4 BAR", "8 BAR", "16 BAR"]
DUCK_SRCS = ["BD", "SD", "CH", "ALL"]
DRUM_BUSES = ["CLEAN", "WARM CON", "PUNCH", "CRUSH"]
SCALE_NAMES = ["CHROMATIC", "MAJOR", "NAT MINOR", "HARM MIN", "MEL MIN", "DORIAN", "PHRYGIAN", "LYDIAN", "MIXOLYDIAN", "LOCRIAN", "MAJ PENT", "MIN PENT"]
ROOT_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
CHORD_NAMES = ["OFF", "OCTAVE", "FIFTH", "MINOR 7", "MAJOR 7"]
VOICE_MODES = ["POLY", "MONO", "LEGATO"]
AT_DESTS = ["CUTOFF", "VIBRATO", "RESO", "DRIVE", "AMP", "OFF"]
THEME_NAMES = ["MONOLITH", "ABYSSAL", "EMERALD", "SOLARIS", "CORALTID", "VAPOR", "PRISM", "RANDOM"]
STYLE_NAMES = ["ALL", "PAD", "LEAD", "BASS", "PLUCK", "ARP"]
BT_MODES = ["PC + KYBD", "KYBD HOST", "PC DEVICE", "OFF"]
OUT_MODES = ["AUTO 0DB", "LINE -6DB", "BOOST +3DB"]
LOCK_ACTIONS = ["SAVE", "RECALL", "CLEAR", "CHAIN"]
LOCK_QUANTS = ["IMMED", "BEAT", "BAR"]
BANK_X_SLOTS = 128
LOCK_SLOTS = 16
BANK_X_PATH = os.path.join(HERE, "bank_x.json")
LOCK_BANK_PATH = os.path.join(HERE, "lock_bank.json")
GLOBAL_STATE_PATH = os.path.join(HERE, "starfish_global.json")
PRESET_GAINS_PATH = os.path.join(HERE, "starfish_preset_gains.json")
DRUM_LEVELS_PATH = os.path.join(HERE, "drum_kit_levels.json")
MASCOT_TITLES = [
    "BEACH CHILLIN", "MOON EXPLORER", "SUB CAPTAIN",
    "CAMPFIRE JAM", "ROCKET SKATER", "STARFISH CHEF",
]
WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26]

# v12: NOTE REPEAT/ARP owns ARP completely; top 8 buttons shift to HOME..SEQ
BUTTON_TO_PAGE = {
    "BUTTON_1": "HOME", "BUTTON_2": "SEL", "BUTTON_3": "ENV", "BUTTON_4": "FX",
    "BUTTON_5": "LFO", "BUTTON_6": "EDIT", "BUTTON_7": "GLO", "BUTTON_8": "SEQ",
    "STEP": "SEQ",  # Hardware STEP button also opens SEQ Drum Grid mode
}
# 8 vertical column buttons (SCENE..MUTE) select drum voices 0..7
VERTICAL_TO_DRUM = {
    "SCENE": 0, "SCENES": 0,
    "PATTERN": 1, "PATTERNS": 1,
    "EVENTS": 2, "EVENT": 2,
    "VARIATION": 3, "VARIATIONS": 3, "NAVIGATE": 3,
    "DUPLICATE": 4, "DUP": 4,
    "SELECT": 5, "SEL": 5,
    "SOLO": 6,
    "MUTE": 7,
}
# GROUP A-D buttons = live 4-track Mute buttons (Synth, Arp, Prog, Drums)
GROUP_TO_MUTE = {
    "GROUP_A": 0, "GROUPA": 0, "GRP_A": 0, "GROUP_1": 0, "A": 0,
    "GROUP_B": 1, "GROUPB": 1, "GRP_B": 1, "GROUP_2": 1, "B": 1,
    "GROUP_C": 2, "GROUPC": 2, "GRP_C": 2, "GROUP_3": 2, "C": 2,
    "GROUP_D": 3, "GROUPD": 3, "GRP_D": 3, "GROUP_4": 3, "D": 3,
}
# Verified NI MK3/M+ palette indices used if nimh omits an attribute name
NI_LED_FALLBACK = {
    "LED_RED": 1, "LED_ORANGE": 2, "LED_WARM_ORANGE": 3, "LED_YELLOW": 5,
    "LED_LIME": 6, "LED_GREEN": 7, "LED_MINT": 8, "LED_CYAN": 9,
    "LED_TEAL": 10, "LED_TURQUOISE": 10, "LED_BLUE": 11, "LED_PLUM": 12,
    "LED_VIOLET": 13, "LED_PURPLE": 14, "LED_MAGENTA": 15, "LED_PINK": 15,
    "LED_FUCHSIA": 16, "LED_ROSE": 16, "LED_WHITE": 17,
}
GROUP_LED_COLORS = ("LED_CYAN", "LED_ORANGE", "LED_PURPLE", "LED_GREEN")
GROUP_E_ALIASES = ("GROUP_E", "GROUPE", "GRP_E", "GROUP_5", "E")
GROUP_F_ALIASES = ("GROUP_F", "GROUPF", "GRP_F", "GROUP_6", "F", "IDEAS", "IDEA")
GROUP_G_ALIASES = ("GROUP_G", "GROUPG", "GRP_G", "GROUP_7", "G")
SAMPLING_ALIASES = ("SAMPLING", "SAMPLE")
FIXED_VEL_ALIASES = ("FIXED_VEL", "FIXED_VELOCITY", "FIX_VEL", "FIX_VELOCITY", "FIXEDVEL", "FIXED")
MIXER_ALIASES = ("MIXER", "MIX", "CHANNEL_MIX", "MIXER_VIEW")
VOLUME_ALIASES = ("VOLUME", "VOL", "MASTER_VOL", "MST_VOL")
TEMPO_ALIASES = ("TEMPO", "TAP", "BPM")
SHIFT_ALIASES = ("SHIFT",)
ARP_BTN_ALIASES = ("NOTE_REPEAT", "NOTEREPEAT", "REPEAT", "ARP")
CHORD_ALIASES = ("CHORD", "CHORDS", "CHORD_MODE")
PERFORM_ALIASES = ("PERFORM", "PERF")
NOTES_ALIASES = ("NOTES", "NOTE")
PITCH_ALIASES = ("PITCH",)
MOD_ALIASES = ("MOD",)
SWING_ALIASES = ("SWING",)
SAVE_ALIASES = ("SETTINGS", "SETTING", "SETUP", "PREFS")
UNDO_ALIASES = ("UNDO",)
REDO_ALIASES = ("REDO",)
# Distinct NI LED colour attribute names for the 16 LOCK slots
LOCK_LED_NAMES = [
    "LED_CYAN", "LED_TEAL", "LED_GREEN", "LED_LIME",
    "LED_YELLOW", "LED_ORANGE", "LED_WARM_ORANGE", "LED_RED",
    "LED_ROSE", "LED_PINK", "LED_MAGENTA", "LED_FUCHSIA",
    "LED_PURPLE", "LED_VIOLET", "LED_BLUE", "LED_WHITE",
]


def ni_led_color(n, attr_name, fallback_idx=None):
    v = getattr(n, attr_name, None)
    if isinstance(v, int):
        return v
    if fallback_idx is not None:
        return fallback_idx
    return NI_LED_FALLBACK.get(attr_name, 17)


def resolve_prog_bar(style_idx, bar_idx, total_bars, root_pc, scale, voicing, transpose=0):
    """Exact port of OG Grandsummoner/starfish resolve_prog_bar()."""
    rom_up = ("I", "II", "III", "IV", "V", "VI", "VII")
    rom_lo = ("i", "ii", "iii", "iv", "v", "vi", "vii")
    ext_str = ("", "7", "9", "sus2", "sus4")
    st = max(0, min(16, int(style_idx)))
    name, tag, degs, exts, turns, main_art, alt_art, prefer_min = PROG_DEFS[st]
    tot = max(4, min(16, int(total_bars)))
    safe_bar = int(bar_idx) % tot
    if safe_bar <= 1: sec = 0
    elif safe_bar <= 5: sec = 1
    elif safe_bar <= 7: sec = 2
    elif safe_bar >= tot - 1: sec = 5
    elif tot >= 12 and safe_bar == tot - 4: sec = 3
    else: sec = 4
    if st == 0:
        return {"chord_name": "OFF", "roman": "--", "notes": [], "sec": sec, "art": 0, "is_min": False}
    eff_sc = (2 if prefer_min else 1) if scale == 0 else scale
    sc = OG_SCALES[max(0, min(10, eff_sc - 1))]
    sc_len = len(sc)
    slow2 = 1 if tot >= 8 else 0
    sub_bar = ((safe_bar >> 1) & 3) if slow2 else (safe_bar & 3)
    repeat_bar = (safe_bar & 1) if slow2 else 0
    cycle_idx = (safe_bar >> 3) if slow2 else (safe_bar >> 2)
    use_turn = bool(((cycle_idx & 1) and sub_bar >= 2) or sec in (2, 5))
    deg = turns[sub_bar] if use_turn else degs[sub_bar]
    ext = exts[sub_bar]
    if repeat_bar and ext == 4:
        ext = 0
    if sc_len == 5:
        deg = deg % 5
    def diat(d):
        oct_i = d // sc_len
        w = d - oct_i * sc_len
        # v24: Start clean chords at C4 (60) to eliminate sub-250 Hz low-mid mud stacking under Synth & Drums
        return 60 + (root_pc % 12) + transpose + sc[w] + oct_i * 12
    croot = diat(deg)
    if ext == 3:
        raw = [croot, diat(deg + 1), diat(deg + 4)]
    elif ext == 4:
        raw = [croot, diat(deg + 3), diat(deg + 4)]
    else:
        raw = [croot, diat(deg + 2), diat(deg + 4)]
        if ext == 1:
            raw.append(diat(deg + 6))
        elif ext == 2:
            raw.append(diat(deg + 6))
            raw.append(diat(deg + 8))
    third_s = (raw[1] - croot) % 12
    fifth_s = (raw[2] - croot) % 12
    is_min = (third_s == 3 and fifth_s == 7)
    is_dim = (third_s == 3 and fifth_s == 6)
    is_aug = (third_s == 4 and fifth_s == 8)
    rn = ROOT_NAMES[croot % 12]
    qual = "dim" if is_dim else ("aug" if is_aug else ("m" if is_min else ""))
    chord_name = f"{rn}{qual}{ext_str[ext]}"
    rom_base = rom_lo[deg % 7] if (is_min or is_dim) else rom_up[deg % 7]
    roman = f"{rom_base}{ext_str[ext]}"
    # v24: Airy open voicings, max 4 voices, never muddy below C3 (MIDI 48)!
    v = int(voicing) & 3
    if v == 1 and len(raw) >= 3:
        voiced = [raw[0], raw[2], raw[1] + 12] + raw[3:4]
    elif v == 2:
        voiced = sorted({((n - 60 + 6) % 12) + 58 for n in raw[:4]})
    elif v == 3:
        # Clean single bass root (never below C3=48) + open upper voices
        upper = ([raw[2], raw[1] + 12] if len(raw) >= 3 else raw[1:]) + raw[3:4]
        voiced = [max(48, raw[0] - 12)] + upper
    else:
        voiced = [raw[0]] + [n for n in raw[1:4]]
    voiced = [max(48, min(88, int(n))) for n in voiced]
    art = alt_art if (sec in (2, 4)) else (5 if sec == 3 else main_art)
    return {
        "chord_name": chord_name,
        "roman": roman,
        "notes": voiced[:4],
        "sec": sec,
        "art": art,
        "is_min": (art == 5),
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
        # v5 OG parity: themes, AT dest, 128-slot Bank X, LOCK memory, 4-track prog+arp
        ("theme", ctypes.c_int32),
        ("at_dest", ctypes.c_int32),
        ("prog_voicing", ctypes.c_int32),
        ("prog_mode", ctypes.c_int32),
        ("prog_bar_idx", ctypes.c_int32),
        ("prog_sec", ctypes.c_int32),
        ("prog_art", ctypes.c_int32),
        ("prog_is_min", ctypes.c_int32),
        ("prog_chord_name", ctypes.c_char * 16),
        ("prog_roman", ctypes.c_char * 12),
        ("prog_notes_str", ctypes.c_char * 28),
        ("prog_next_chords", (ctypes.c_char * 12) * 4),
        ("arp_latch_cnt", ctypes.c_int32),
        ("arp_cur_step", ctypes.c_int32),
        ("arp_rot_shift", ctypes.c_int32),
        ("bank_x_used", ctypes.c_uint8 * 128),
        ("lock_slot", ctypes.c_int32),
        ("lock_action", ctypes.c_int32),
        ("lock_quant", ctypes.c_int32),
        ("lock_used", ctypes.c_uint8 * 16),
        ("lock_mode", ctypes.c_int32),
        ("recording", ctypes.c_int32),
        ("note_pulse", ctypes.c_float),
        ("drum_pulse", ctypes.c_float),
        ("last_midi", ctypes.c_float),
        ("mem_valid", ctypes.c_int32),
        ("chord_mode", ctypes.c_int32),
        ("root_name", ctypes.c_char * 4),
        ("scale_name", ctypes.c_char * 12),
        # v7: per-voice drum levels for animated SEQ band & smooth vis_phase
        ("drum_hits", ctypes.c_float * 8),
        ("vis_phase", ctypes.c_float),
        # v8: dedicated MIXER overlay & FIXED VEL indicator
        ("mixer_open", ctypes.c_int32),
        ("fixed_vel", ctypes.c_int32),
        # v9: 4 independent LFOs + 24 target names
        ("lfo3_rate", ctypes.c_float),
        ("lfo3_depth", ctypes.c_float),
        ("lfo4_rate", ctypes.c_float),
        ("lfo4_depth", ctypes.c_float),
        ("lfo3_wave", ctypes.c_int32),
        ("lfo4_wave", ctypes.c_int32),
        ("lfo_tgt_name", ctypes.c_char * 12),
        # v10: stereo meters, 3-band audio reactivity, VOLUME/TEMPO overlays, track mutes, REC menu, bank headers
        ("peak_l", ctypes.c_float),
        ("peak_r", ctypes.c_float),
        ("lim_gr", ctypes.c_float),
        ("band_low", ctypes.c_float),
        ("band_mid", ctypes.c_float),
        ("band_high", ctypes.c_float),
        ("bpm_exact", ctypes.c_float),
        ("master_gain_db", ctypes.c_float),
        ("vol_overlay", ctypes.c_int32),
        ("tempo_overlay", ctypes.c_int32),
        ("mute_mask", ctypes.c_int32),
        ("rec_bars", ctypes.c_int32),
        ("rec_sync", ctypes.c_int32),
        ("rec_countin", ctypes.c_int32),
        ("metro_on", ctypes.c_int32),
        ("rec_count_left", ctypes.c_int32),
        ("rec_cur_bar", ctypes.c_int32),
        ("bank_hdr", ctypes.c_char * 32),
        ("browser_banks", (ctypes.c_char * 6) * 8),
        # v12: 4-bar SEQ, drum kit name, SWING overlay, CHORD mode, LOCK chain, PB/MW, ARP idle gate
        ("view_bar", ctypes.c_int32),
        ("play_bar", ctypes.c_int32),
        ("drm_loop", ctypes.c_int32),
        ("bar_view", ctypes.c_int32),
        ("auto_fill", ctypes.c_int32),
        ("fill_active", ctypes.c_int32),
        ("drum_kit_name", ctypes.c_char * 20),
        ("swing_overlay", ctypes.c_int32),
        ("swing_pct", ctypes.c_float),
        ("chord_last_name", ctypes.c_char * 16),
        ("chain_len", ctypes.c_int32),
        ("chain_pos", ctypes.c_int32),
        ("chain_holding", ctypes.c_int32),
        ("chain_active", ctypes.c_int32),
        ("chain_slots", ctypes.c_uint8 * 16),
        ("pitch_bend", ctypes.c_float),
        ("mod_wheel", ctypes.c_float),
        ("arp_has_input", ctypes.c_int32),
        # v13: KB/NOTES/PERFORM/STRIP/MOD_DEST/LFO tgt idx/REC auto-arm & quant
        ("kb_mode", ctypes.c_int32),
        ("notes_mode", ctypes.c_int32),
        ("perform_mode", ctypes.c_int32),
        ("perform_fx", ctypes.c_int32),
        ("strip_mode", ctypes.c_int32),
        ("mod_dest", ctypes.c_int32),
        ("lfo_tgt_idx", ctypes.c_int32),
        ("strip_val", ctypes.c_float),
        ("rec_auto_arm", ctypes.c_int32),
        ("rec_quant", ctypes.c_int32),
        # v17: Yantra SEQ, LFO matrix, SEL 3-page, vertical MIXER + VOICES, KB/CHORD visualiser,
        # Bank X only SAVE, AUTO-JAM dual-screen panorama, undo/redo counts, per-track FX sends
        ("active_notes", ctypes.c_uint8 * 16),
        ("active_note_count", ctypes.c_int32),
        ("lfo_tgt_all", ctypes.c_int32 * 4),
        ("mixer_sub", ctypes.c_int32),
        ("synth_fx_send", ctypes.c_float),
        ("arp_fx_send", ctypes.c_float),
        ("prog_fx_send", ctypes.c_float),
        ("arp_voice", ctypes.c_int32),
        ("prog_voice", ctypes.c_int32),
        ("arp_cutoff", ctypes.c_float),
        ("arp_decay", ctypes.c_float),
        ("prog_cutoff", ctypes.c_float),
        ("prog_decay", ctypes.c_float),
        ("save_bank_x_only", ctypes.c_int32),
        ("autojam_mode", ctypes.c_int32),
        ("autojam_scene", ctypes.c_int32),
        ("autojam_phase", ctypes.c_int32),
        ("autojam_energy", ctypes.c_float),
        ("autojam_density", ctypes.c_float),
        ("autojam_evolve", ctypes.c_float),
        ("autojam_space", ctypes.c_float),
        ("autojam_harmony", ctypes.c_float),
        ("autojam_movement", ctypes.c_float),
        ("autojam_glitch", ctypes.c_float),
        ("autojam_vis", ctypes.c_float),
        ("autojam_bar_prog", ctypes.c_float),
        ("undo_depth", ctypes.c_int32),
        ("redo_depth", ctypes.c_int32),
        ("strip_touch_active", ctypes.c_int32),
        # v18: per-track FX target, independent ARP/PROG preset names, Auto-Jam dashboard/stems
        ("fx_target", ctypes.c_int32),
        ("arp_preset_name", ctypes.c_char * 24),
        ("prog_preset_name", ctypes.c_char * 24),
        ("autojam_drums_pct", ctypes.c_int32),
        ("autojam_stems", ctypes.c_float * 4),
        ("autojam_key_info", ctypes.c_char * 32),
        # v16: Save overwrite confirmation + standalone IDEAS songwriting mode
        ("save_confirm", ctypes.c_int32),
        ("ideas_mode", ctypes.c_int32),
        ("ideas_sel_part", ctypes.c_int32),
        ("ideas_play_part", ctypes.c_int32),
        ("ideas_play_mode", ctypes.c_int32),
        ("ideas_cfg_row", ctypes.c_int32),
        ("ideas_drums_on", ctypes.c_int32),
        ("ideas_total_bars", ctypes.c_int32),
        ("ideas_chain_len", ctypes.c_int32),
        ("ideas_chain_pos", ctypes.c_int32),
        ("ideas_part_bars", ctypes.c_int32 * 32),
        ("ideas_part_used", ctypes.c_uint8 * 32),
        ("ideas_part_type", ctypes.c_uint8 * 32),
        ("ideas_chain", ctypes.c_uint8 * 32),
        ("ideas_prog", ctypes.c_float),
        ("ideas_song_prog", ctypes.c_float),
        ("ideas_cur_bar", ctypes.c_int32),
        ("ideas_cur_beat", ctypes.c_int32),
        ("ideas_evt_count", ctypes.c_int32),
        ("ideas_roll_x", ctypes.c_uint8 * 48),
        ("ideas_roll_y", ctypes.c_uint8 * 48),
        ("ideas_roll_cnt", ctypes.c_int32),
        ("ideas_quant", ctypes.c_int32),
        ("ideas_rec_knobs", ctypes.c_int32),
        ("ideas_part_events", ctypes.c_int32 * 32),
        # v17: MIDI IN/OUT activity LEDs + IDEAS arm-first REC, 32-part Bank A/B & 4-lane overdub
        ("midi_in_pulse", ctypes.c_float),
        ("midi_out_pulse", ctypes.c_float),
        ("ideas_rec_armed", ctypes.c_int32),
        ("ideas_part_bank", ctypes.c_int32),
        ("ideas_active_lane", ctypes.c_int32),
        ("ideas_lane_counts", ctypes.c_int32 * 4),
        ("ideas_roll_lane", ctypes.c_uint8 * 48),
        # v18: IDEAS erase confirm toast + per-part instrument preset name
        ("ideas_erase_confirm", ctypes.c_int32),
        ("ideas_erase_sel", ctypes.c_int32),
        ("ideas_part_preset", ctypes.c_char * 20),
        # v19: IDEAS 8-instrument overdub rack (per-part presets, mute mask, overdub/replace, mini dot masks)
        ("ideas_inst_counts", ctypes.c_int32 * 8),
        ("ideas_inst_mute", ctypes.c_uint8),
        ("ideas_overdub", ctypes.c_uint8),
        ("ideas_part_inst_mask", ctypes.c_uint8 * 32),
        ("ideas_pad0", ctypes.c_uint8 * 2),
        ("ideas_inst_names", (ctypes.c_char * 12) * 8),
        # v20: IDEAS EDIT mode (Button 8) + 8-knob OG M+ note editing
        ("ideas_edit_mode", ctypes.c_uint8),
        ("ideas_edit_note", ctypes.c_int8),
        ("ideas_edit_sel_x", ctypes.c_int16),
        ("ideas_edit_sel_y", ctypes.c_int16),
        ("ideas_edit_vel", ctypes.c_uint8),
        ("ideas_edit_len10", ctypes.c_uint8),
        ("ideas_edit_pitch", ctypes.c_uint8),
        ("ideas_edit_pad", ctypes.c_uint8 * 3),
        # v21: IDEAS 8-track multi-timbral, loop/metro/solo/xpose, take KEEP/DISCARD, LOCK confirm
        ("ideas_others_mute", ctypes.c_uint8),
        ("ideas_loop_on", ctypes.c_uint8),
        ("ideas_metro_on", ctypes.c_uint8),
        ("ideas_xpose", ctypes.c_int8),
        ("ideas_take_confirm", ctypes.c_uint8),
        ("ideas_take_sel", ctypes.c_uint8),
        ("ideas_take_notes", ctypes.c_uint8),
        ("ideas_track_pan", ctypes.c_uint8),
        ("ideas_track_vol", ctypes.c_uint8),
        ("ideas_track_res", ctypes.c_uint8),
        ("ideas_track_cut", ctypes.c_uint16),
        ("lock_save_arm", ctypes.c_int8),
        ("ideas_pad2", ctypes.c_uint8 * 3),
        # v22: Standalone SAMPLE mode (SAMPLING / GROUP G)
        ("sample_mode", ctypes.c_uint8),
        ("sample_drums_on", ctypes.c_uint8),
        ("sample_sub", ctypes.c_uint8),
        ("ideas_browser_open", ctypes.c_uint8),
        # v23: IDEAS Shift multi-select, visual note lengths, K7 SC duck, SAMPLE plugin 16-pad browser
        ("ideas_edit_sel_a", ctypes.c_uint8),
        ("ideas_edit_sel_b", ctypes.c_uint8),
        ("ideas_track_sc", ctypes.c_uint8),
        ("sample_plugin_cnt", ctypes.c_uint8),
        ("sample_plugin_sel", ctypes.c_uint8),
        ("v23_pad", ctypes.c_uint8 * 3),
        ("ideas_roll_len10", ctypes.c_uint8 * 48),
        ("ideas_roll_sel", ctypes.c_uint8 * 48),
        ("sample_plugin_names", (ctypes.c_char * 16) * 16),
        ("sample_scan_path", ctypes.c_char * 48),
        # v24: IDEAS mini-lanes, Part Summary + OG keyboard, SAMPLE Elektron seq & nested Samples/, Galaxy screensaver
        ("ideas_inst_lane_dots", (ctypes.c_uint8 * 16) * 8),
        ("ideas_part_names", (ctypes.c_char * 12) * 32),
        ("ideas_part_edit_open", ctypes.c_uint8),
        ("ideas_part_edit_field", ctypes.c_uint8),
        ("ideas_kb_open", ctypes.c_uint8),
        ("ideas_kb_idx", ctypes.c_uint8),
        ("ideas_kb_buf", ctypes.c_char * 16),
        ("screensaver_on", ctypes.c_uint8),
        ("screensaver_idx", ctypes.c_uint8),
        ("sample_step_lane", ctypes.c_uint8),
        ("sample_step_cur", ctypes.c_uint8),
        ("sample_step_bits", ctypes.c_uint16 * 16),
        ("sample_folder_depth", ctypes.c_uint8),
        ("sample_is_dir", ctypes.c_uint8 * 16),
        ("v24_pad", ctypes.c_uint8 * 3),
        ("screensaver_t", ctypes.c_float),
        ("sample_cur_dir", ctypes.c_char * 32),
        ("sample_dir_entries", (ctypes.c_char * 16) * 16),
        # v25: exact Pad Mode clock sync, screensaver palette cycling, Elektron 16-slot + 8+8 virtual knobs + p-locks
        ("autojam_sim_t", ctypes.c_float),
        ("ss_color_mode", ctypes.c_uint8),
        ("sample_knob_bank", ctypes.c_uint8),
        ("sample_lock_step", ctypes.c_int8),
        ("sample_replace_open", ctypes.c_uint8),
        ("sample_plock_mask", ctypes.c_uint8 * 16),
        ("sample_top_sel", ctypes.c_uint8),
        ("sample_ratchet", ctypes.c_uint8),
        ("sample_autofill", ctypes.c_uint8),
        ("sample_len", ctypes.c_uint8),
        ("sample_swing", ctypes.c_uint8),
        ("sample_browser_open", ctypes.c_uint8),
        ("sample_slot_loaded", ctypes.c_uint8 * 16),
        ("sample_browser_cur", ctypes.c_uint8),
        ("sample_v25_pad", ctypes.c_uint8 * 2),
        ("sample_knob_disp", ctypes.c_float * 8),
        ("sample_knob_lbl", (ctypes.c_char * 10) * 8),
        ("sample_knob_val", (ctypes.c_char * 12) * 8),
        ("sample_pending_wav", ctypes.c_char * 16),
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


def unblank_fb(path="/dev/fb1", force_ioctl=False):
    """Ensure Linux fbdev device is unblanked without stalling live mmap/fds."""
    name = os.path.basename(path)
    sysfs_blank = f"/sys/class/graphics/{name}/blank"
    try:
        if os.path.exists(sysfs_blank):
            with open(sysfs_blank, "r") as f:
                cur = f.read().strip()
            if cur == "0" and not force_ioctl:
                return
            with open(sysfs_blank, "w") as f:
                f.write("0\n")
            if not force_ioctl:
                return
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
        "drumVoiceNames": ["BD", "SD", "CH", "OH", "LT", "HT", "CP", "RS"],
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


# GM drum note -> Starfish 8-voice index (0=BD,1=SD,2=CH,3=OH,4=LT,5=HT,6=CP,7=RS)
_GM_DRUM_MAP = {
    35: 0, 36: 0,
    38: 1, 40: 1,
    42: 2, 44: 2,
    46: 3,
    41: 4, 43: 4, 45: 4,
    47: 5, 48: 5, 50: 5,
    39: 6,
    37: 7, 49: 7, 51: 7, 52: 7, 55: 7, 57: 7,
}


class AlsaMidiInput:
    """Zero-dependency hot-plug MIDI input reader for Bluetooth (BlueZ) & USB MIDI keyboards.

    Primary: ALSA Sequencer (libasound.so.2) using malloc/accessor APIs so struct sizes are
    100% ABI-safe across x86_64/aarch64 distros. Captures BlueZ BT MIDI & USB MIDI seamlessly.
    Fallback: RawMIDI (/dev/snd/midiC*D*) non-blocking byte stream parser.
    """

    SND_SEQ_OPEN_INPUT = 2
    SND_SEQ_NONBLOCK = 1
    SND_SEQ_PORT_CAP_READ = 1 << 0
    SND_SEQ_PORT_CAP_WRITE = 1 << 1
    SND_SEQ_PORT_CAP_SUBS_READ = 1 << 5
    SND_SEQ_PORT_CAP_SUBS_WRITE = 1 << 6
    SND_SEQ_PORT_TYPE_MIDI_GENERIC = 1 << 1
    SND_SEQ_PORT_TYPE_APPLICATION = 1 << 20

    EV_NOTEON = 6
    EV_NOTEOFF = 7
    EV_KEYPRESS = 8
    EV_CONTROLLER = 10
    EV_PGMCHANGE = 11
    EV_CHANPRESS = 12
    EV_PITCHBEND = 13

    def __init__(self, out_q, stop_evt, log_fn=None):
        self.q = out_q
        self.stop = stop_evt
        self.log = log_fn or (lambda msg: None)
        self.thread = None
        self.subscribed = set()
        self.backend = "none"

    def start(self):
        self.thread = threading.Thread(target=self._run, name="starfish-midi-in", daemon=True)
        self.thread.start()

    def _emit(self, kind, ch, a, b=0):
        try:
            self.q.put_nowait((kind, ch, a, b))
        except queue.Full:
            pass

    def _run(self):
        try:
            if self._run_alsa_seq():
                return
        except Exception as e:
            self.log(f"[MIDI] ALSA seq unavailable ({e}); trying RawMIDI fallback")
        self._run_rawmidi()

    def _run_alsa_seq(self):
        asound = None
        for soname in ("libasound.so.2", "libasound.so"):
            try:
                asound = ctypes.CDLL(soname)
                break
            except OSError:
                continue
        if asound is None:
            return False

        seq_p = ctypes.c_void_p()
        asound.snd_seq_open.argtypes = [ctypes.POINTER(ctypes.c_void_p), ctypes.c_char_p, ctypes.c_int, ctypes.c_int]
        asound.snd_seq_open.restype = ctypes.c_int
        if asound.snd_seq_open(ctypes.byref(seq_p), b"default", self.SND_SEQ_OPEN_INPUT, self.SND_SEQ_NONBLOCK) < 0:
            return False

        asound.snd_seq_close.argtypes = [ctypes.c_void_p]
        asound.snd_seq_set_client_name.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
        asound.snd_seq_client_id.argtypes = [ctypes.c_void_p]
        asound.snd_seq_client_id.restype = ctypes.c_int
        asound.snd_seq_create_simple_port.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_uint, ctypes.c_uint]
        asound.snd_seq_create_simple_port.restype = ctypes.c_int
        asound.snd_seq_client_info_malloc.argtypes = [ctypes.POINTER(ctypes.c_void_p)]
        asound.snd_seq_client_info_free.argtypes = [ctypes.c_void_p]
        asound.snd_seq_client_info_set_client.argtypes = [ctypes.c_void_p, ctypes.c_int]
        asound.snd_seq_client_info_get_client.argtypes = [ctypes.c_void_p]
        asound.snd_seq_client_info_get_client.restype = ctypes.c_int
        asound.snd_seq_client_info_get_name.argtypes = [ctypes.c_void_p]
        asound.snd_seq_client_info_get_name.restype = ctypes.c_char_p
        asound.snd_seq_query_next_client.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        asound.snd_seq_query_next_client.restype = ctypes.c_int
        asound.snd_seq_port_info_malloc.argtypes = [ctypes.POINTER(ctypes.c_void_p)]
        asound.snd_seq_port_info_free.argtypes = [ctypes.c_void_p]
        asound.snd_seq_port_info_set_client.argtypes = [ctypes.c_void_p, ctypes.c_int]
        asound.snd_seq_port_info_set_port.argtypes = [ctypes.c_void_p, ctypes.c_int]
        asound.snd_seq_port_info_get_client.argtypes = [ctypes.c_void_p]
        asound.snd_seq_port_info_get_client.restype = ctypes.c_int
        asound.snd_seq_port_info_get_port.argtypes = [ctypes.c_void_p]
        asound.snd_seq_port_info_get_port.restype = ctypes.c_int
        asound.snd_seq_port_info_get_capability.argtypes = [ctypes.c_void_p]
        asound.snd_seq_port_info_get_capability.restype = ctypes.c_uint
        asound.snd_seq_port_info_get_name.argtypes = [ctypes.c_void_p]
        asound.snd_seq_port_info_get_name.restype = ctypes.c_char_p
        asound.snd_seq_query_next_port.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        asound.snd_seq_query_next_port.restype = ctypes.c_int
        asound.snd_seq_port_subscribe_malloc.argtypes = [ctypes.POINTER(ctypes.c_void_p)]
        asound.snd_seq_port_subscribe_free.argtypes = [ctypes.c_void_p]
        asound.snd_seq_port_subscribe_set_sender.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
        asound.snd_seq_port_subscribe_set_dest.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
        asound.snd_seq_subscribe_port.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
        asound.snd_seq_subscribe_port.restype = ctypes.c_int
        asound.snd_seq_event_input.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
        asound.snd_seq_event_input.restype = ctypes.c_int

        asound.snd_seq_set_client_name(seq_p, b"Starfish")
        my_client = asound.snd_seq_client_id(seq_p)
        my_port = asound.snd_seq_create_simple_port(
            seq_p,
            b"Starfish IN",
            self.SND_SEQ_PORT_CAP_WRITE | self.SND_SEQ_PORT_CAP_SUBS_WRITE,
            self.SND_SEQ_PORT_TYPE_MIDI_GENERIC | self.SND_SEQ_PORT_TYPE_APPLICATION,
        )
        if my_port < 0:
            asound.snd_seq_close(seq_p)
            return False

        self.backend = "alsa_seq"
        self.log(f"[MIDI] ALSA sequencer listening on {my_client}:{my_port} (hot-plug BT + USB MIDI enabled)")
        cinfo = ctypes.c_void_p()
        pinfo = ctypes.c_void_p()
        subs = ctypes.c_void_p()
        asound.snd_seq_client_info_malloc(ctypes.byref(cinfo))
        asound.snd_seq_port_info_malloc(ctypes.byref(pinfo))
        asound.snd_seq_port_subscribe_malloc(ctypes.byref(subs))
        ev_ptr = ctypes.c_void_p()
        dest_addr = bytes([my_client & 0xFF, my_port & 0xFF])
        req_caps = self.SND_SEQ_PORT_CAP_READ | self.SND_SEQ_PORT_CAP_SUBS_READ
        next_scan = 0.0

        try:
            while not self.stop.is_set():
                now = time.monotonic()
                if now >= next_scan:
                    next_scan = now + 2.0
                    alive = set()
                    asound.snd_seq_client_info_set_client(cinfo, -1)
                    while asound.snd_seq_query_next_client(seq_p, cinfo) >= 0:
                        cid = asound.snd_seq_client_info_get_client(cinfo)
                        if cid <= 0 or cid == my_client:
                            continue
                        cname_b = asound.snd_seq_client_info_get_name(cinfo) or b""
                        cname = cname_b.decode("utf-8", "ignore")
                        asound.snd_seq_port_info_set_client(pinfo, cid)
                        asound.snd_seq_port_info_set_port(pinfo, -1)
                        while asound.snd_seq_query_next_port(seq_p, pinfo) >= 0:
                            pid = asound.snd_seq_port_info_get_port(pinfo)
                            caps = asound.snd_seq_port_info_get_capability(pinfo)
                            if (caps & req_caps) != req_caps:
                                continue
                            key = (cid, pid)
                            alive.add(key)
                            if key not in self.subscribed:
                                asound.snd_seq_port_subscribe_set_sender(subs, bytes([cid & 0xFF, pid & 0xFF]))
                                asound.snd_seq_port_subscribe_set_dest(subs, dest_addr)
                                if asound.snd_seq_subscribe_port(seq_p, subs) == 0:
                                    self.subscribed.add(key)
                                    pname_b = asound.snd_seq_port_info_get_name(pinfo) or b""
                                    self.log(f"[MIDI] subscribed {cid}:{pid} {cname} / {pname_b.decode('utf-8', 'ignore')}")
                    # Forget disconnected devices so reconnecting BT MIDI re-subscribes cleanly
                    self.subscribed.intersection_update(alive)

                got_any = False
                while not self.stop.is_set():
                    rc = asound.snd_seq_event_input(seq_p, ctypes.byref(ev_ptr))
                    if rc <= 0 or not ev_ptr.value:
                        break
                    got_any = True
                    raw = ctypes.string_at(ev_ptr.value, 28)
                    etype = raw[0]
                    ch = (raw[16] & 0x0F) + 1
                    if etype == self.EV_NOTEON:
                        note = raw[17] & 0x7F
                        vel = raw[18] & 0x7F
                        if vel > 0:
                            self._emit("note_on", ch, note, vel)
                        else:
                            self._emit("note_off", ch, note, 0)
                    elif etype == self.EV_NOTEOFF:
                        self._emit("note_off", ch, raw[17] & 0x7F, 0)
                    elif etype == self.EV_KEYPRESS:
                        self._emit("aftertouch", ch, raw[18] & 0x7F, 0)
                    elif etype == self.EV_CONTROLLER:
                        param = struct.unpack_from("<I", raw, 20)[0] & 0x7F
                        val = max(0, min(127, struct.unpack_from("<i", raw, 24)[0]))
                        self._emit("cc", ch, param, val)
                    elif etype == self.EV_PITCHBEND:
                        val = struct.unpack_from("<i", raw, 24)[0]
                        self._emit("pitchbend", ch, max(-8192, min(8191, val)), 0)
                    elif etype == self.EV_CHANPRESS:
                        val = max(0, min(127, struct.unpack_from("<i", raw, 24)[0]))
                        self._emit("aftertouch", ch, val, 0)
                    elif etype == self.EV_PGMCHANGE:
                        val = max(0, min(127, struct.unpack_from("<i", raw, 24)[0]))
                        self._emit("pgm", ch, val, 0)
                if not got_any:
                    time.sleep(0.004)
        finally:
            asound.snd_seq_port_subscribe_free(subs)
            asound.snd_seq_port_info_free(pinfo)
            asound.snd_seq_client_info_free(cinfo)
            asound.snd_seq_close(seq_p)
        return True

    def _run_rawmidi(self):
        fds = {}
        parsers = {}
        next_scan = 0.0
        self.backend = "rawmidi"
        try:
            while not self.stop.is_set():
                now = time.monotonic()
                if now >= next_scan:
                    next_scan = now + 2.0
                    for path in sorted(glob.glob("/dev/snd/midiC*D*")):
                        if path in fds.values():
                            continue
                        try:
                            fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
                            fds[fd] = path
                            parsers[fd] = [0, []]  # [running_status, data_bytes]
                            self.log(f"[MIDI] opened RawMIDI {path}")
                        except OSError:
                            pass
                if not fds:
                    time.sleep(0.25)
                    continue
                try:
                    rlist, _, _ = select.select(list(fds.keys()), [], [], 0.05)
                except OSError:
                    rlist = []
                for fd in rlist:
                    try:
                        chunk = os.read(fd, 128)
                    except BlockingIOError:
                        continue
                    except OSError:
                        path = fds.pop(fd, "?")
                        parsers.pop(fd, None)
                        try:
                            os.close(fd)
                        except OSError:
                            pass
                        self.log(f"[MIDI] closed RawMIDI {path}")
                        continue
                    if not chunk:
                        continue
                    st_box = parsers[fd]
                    for b in chunk:
                        if b >= 0xF8:
                            continue  # realtime clock/sense
                        if b >= 0x80:
                            st_box[0] = b if b < 0xF0 else 0
                            st_box[1].clear()
                            continue
                        status = st_box[0]
                        if not status:
                            continue
                        kind = status & 0xF0
                        ch = (status & 0x0F) + 1
                        need = 1 if kind in (0xC0, 0xD0) else 2
                        st_box[1].append(b)
                        if len(st_box[1]) >= need:
                            db = st_box[1]
                            if kind == 0x90:
                                if db[1] > 0:
                                    self._emit("note_on", ch, db[0], db[1])
                                else:
                                    self._emit("note_off", ch, db[0], 0)
                            elif kind == 0x80:
                                self._emit("note_off", ch, db[0], 0)
                            elif kind == 0xB0:
                                self._emit("cc", ch, db[0], db[1])
                            elif kind == 0xE0:
                                self._emit("pitchbend", ch, (db[0] | (db[1] << 7)) - 8192, 0)
                            elif kind == 0xD0:
                                self._emit("aftertouch", ch, db[0], 0)
                            elif kind == 0xC0:
                                self._emit("pgm", ch, db[0], 0)
                            st_box[1].clear()
        finally:
            for fd in list(fds.keys()):
                try:
                    os.close(fd)
                except OSError:
                    pass


class StarfishApp:
    def __init__(self, nimh, lib, data, log):
        self.n = nimh
        self.lib = lib
        self.data = data
        self.log = log
        self.engines = list(data.get("engines", DEFAULT_ENGINES))
        if len(self.engines) < len(DEFAULT_ENGINES):
            self.engines = list(DEFAULT_ENGINES)
        self.osc_order = list(data.get("oscOrder", list(range(len(self.engines)))))
        if len(self.osc_order) < len(self.engines):
            self.osc_order = list(range(len(self.engines)))
        self.banks = data.get("banks", [{"id": "A"}])
        self.presets = data.get("presets", [])
        raw_pn = dict(data.get("pageNames", {}) or {})
        self.page_names = dict(DEFAULT_PAGE_SUBS)
        for pk, pv in raw_pn.items():
            if isinstance(pv, list) and len(pv) >= len(DEFAULT_PAGE_SUBS.get(pk, [])):
                self.page_names[pk] = list(pv)
        self.page_names["GLO"] = list(DEFAULT_PAGE_SUBS["GLO"])
        self.drum_names = data.get("drumVoiceNames", ["BD", "SD", "CH", "OH", "LT", "HT", "CP", "RS"])
        self.drum_kits = data.get("drumKits", ["DEFAULT"])
        self.drum_patterns = data.get("drumPatterns", [])
        self.vis_palettes = data.get("visualPalettes", [{"name": "DUNES", "title": "SAND DUNES", "colors": ["#F59E0B", "#D97706", "#7C2D12", "#FDE68A"]}])
        self.mascot_titles = data.get("mascotTitles", MASCOT_TITLES)
        self.jingle_names = data.get("jingleNames", ["CORAL MAJ9"])

        self.page = "HOME"
        self.sub_idx = {k: 0 for k in DEFAULT_PAGE_SUBS}
        self.preset_idx = 0
        self.browser_open = False
        self.mixer_open = False
        self.fixed_vel = False
        self.save_flash_until = 0.0
        self.base_gain = 1.6
        self.octave = 0  # v9: -3 to +3 (0 = C4)
        self.playing = False
        self.sel_drum = 0
        self.drum_params = [
            {
                "tune": 0, "decay": 100.0, "tone": 60.0, "level": 90.0,
                "euc_hits": 4 if v == 0 else 0, "euc_rot": 0,
                "prob": 100.0, "retrig": 1, "nudge": 0.0, "cond": 0,
            }
            for v in range(8)
        ]
        self.drum_kit = 0
        self.drum_pat = 0
        self.bpm = 120.0
        self.mute_mask = 0
        self.vol_overlay_until = 0.0
        self.tempo_overlay_until = 0.0
        self.swing_overlay_until = 0.0
        self.shift_down = False
        # v12: global master volume + remembered sub-pages (persisted, excluding MIXER)
        self.global_state = self._load_json_dict(GLOBAL_STATE_PATH)
        self.master_gain_db = max(-24.0, min(6.0, float(self.global_state.get("master_gain_db", 0.0))))
        saved_subs = self.global_state.get("page_sub_idx")
        if isinstance(saved_subs, dict):
            for pk, pv in saved_subs.items():
                if pk in DEFAULT_PAGE_SUBS and pk != "MIXER":
                    try:
                        self.sub_idx[pk] = max(0, int(pv))
                    except Exception:
                        pass
        self.midi_in_t = 0.0
        self.midi_out_t = 0.0
        self.preset_gains = self._load_json_dict(PRESET_GAINS_PATH)
        self.drum_kit_levels = self._load_json_dict(DRUM_LEVELS_PATH)
        self._load_drum_kit_levels(self.drum_kit)
        # v12/v13: double-click STOP, KB/CHORD/NOTES/PERFORM modes, LOCK chain, Smart Strip PB/MOD
        self.last_stop_t = 0.0
        self.kb_mode = False
        self.chord_mode = False
        self.notes_mode = False
        self.perform_mode = False
        self.perform_fx = 0
        self.perform_held_pads = []
        self._aj_last_pushed = {}
        self.notes_pad_map = {}
        self.kb_pad_map = {}
        self.seq_held_pads = []
        self.seq_plocked_pads = set()
        self.drum_step_fx = [{} for _ in range(8)]
        self.chord_last_name = ""
        self.chord_pad_notes = {}
        self.chain_holding = False
        self.chain_active = False
        self.chain_slots = []
        self.chain_pos = 0
        self.chain_last_bar = -1
        self.chain_last_slot = -1
        self.chain_pressed_any = False
        self.last_chain_btn_t = 0.0
        self.arp_latch_oct_shift = 0
        self.arp_held_oct_shift = 0
        self.pitch_down = False
        self.mod_down = False
        self.strip_mode = 0   # 0=OFF, 1=PITCH, 2=MOD
        self.strip_val = 0.0
        self.strip_touch_active = False
        self.strip_last_src = "pb"
        self.strip_last_t = 0.0
        self.strip_notes_midi = None
        self.strip_scrub_idx = -1
        self.strip_diag_logged = False
        self.pitch_bend = 0.0
        self.mod_wheel = 0.0
        self.wheel_last_t = time.monotonic()
        # v16: External BT/USB MIDI state (exact pitch release across octave shifts + sustain pedal)
        self.ext_midi_map = {}      # raw_note -> played_transposed_midi
        self.ext_sustain_down = False
        self.ext_sustain_held = set()
        self.last_midi_in_hud = 0.0
        self._last_midi_ch = None
        self.rec_press_page = "HOME"
        self.rec_prev_page = "HOME"
        self.arp_last_rand_idx = -1
        self.arp_has_input = False
        # Build ordered populated banks (e.g., A..I) for fast 4D encoder LEFT/RIGHT bank jumping
        self.bank_list = []
        seen_banks = set()
        for pi, pr in enumerate(self.presets):
            bid = str(pr.get("bank", "A")).upper()
            if bid not in seen_banks:
                seen_banks.add(bid)
                bname = bid
                for bobj in self.banks:
                    if str(bobj.get("id", "")).upper() == bid:
                        bname = str(bobj.get("name", bid))
                        break
                self.bank_list.append((bid, bname, pi))
        self.vis_kit = 0   # 0..29 = 30 kits, 30 = AUTO
        self.vis_intens = 48  # K2: SPEED (0% almost static -> 100% lively)
        self.vis_hue = 0      # K3: COLOR (0..360 deg palette rotation)
        self.vis_chaos = 45   # K4: DEPTH (0% crisp minimal -> 100% rich 3D depth)
        self.vis_phase = 0.0
        self.vis_last_t = time.monotonic()

        rng = random.Random()
        self.boot_act = rng.randrange(len(self.mascot_titles))
        self.boot_jingle = rng.randrange(len(self.jingle_names))
        self.boot_start = time.monotonic()
        self.boot_until = self.boot_start + BOOT_SPLASH_SECS

        self.hud_text = ""
        self.hud_until = 0.0
        self.file_since = None
        self.file_menu_open = False
        self.file_menu_needs_release = False
        self.exit_requested = False
        self.restart_requested = False
        self.shutdown_requested = False
        self.aj_sim_t = 0.0
        self.aj_last_t = None
        self.aj_last_scene = -1
        self._aj_tick_fires = 0
        self.drum_mute_mask = 0
        self.committed_preset_idx = 0
        self.committed_snap = None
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
        btn_upper = {k.upper(): v for k, v in nimh.BUTTON_NUMBER.items()}
        self.button_map = {}
        for k, v in BUTTON_TO_PAGE.items():
            b = btn_upper.get(k.upper())
            if b is not None:
                self.button_map[b] = v
        # Physical top-row buttons BUTTON_1..BUTTON_8 (kept distinct from STEP!)
        self.top_btn_bits = {btn_upper.get(f"BUTTON_{i}"): i for i in range(1, 9) if btn_upper.get(f"BUTTON_{i}") is not None}
        self.top_btn8_bit = btn_upper.get("BUTTON_8")
        self.step_btn_bit = btn_upper.get("STEP")
        self.vert_map = {}
        for k, v in VERTICAL_TO_DRUM.items():
            b = btn_upper.get(k.upper())
            if b is not None and b not in self.button_map and b not in self.vert_map:
                self.vert_map[b] = v
        self.mute_map = {}
        for k, v in GROUP_TO_MUTE.items():
            b = btn_upper.get(k.upper())
            if b is not None and b not in self.button_map and b not in self.vert_map and b not in self.mute_map:
                self.mute_map[b] = v
        self.group_e_bits = [b for b in (btn_upper.get(k) for k in GROUP_E_ALIASES)
                             if b is not None and b not in self.button_map and b not in self.vert_map and b not in self.mute_map]
        self.group_f_bits = [b for b in (btn_upper.get(k) for k in GROUP_F_ALIASES)
                             if b is not None and b not in self.button_map and b not in self.vert_map and b not in self.mute_map and b not in self.group_e_bits]
        self.group_g_bits = [b for b in (btn_upper.get(k) for k in GROUP_G_ALIASES)
                             if b is not None and b not in self.button_map and b not in self.vert_map and b not in self.mute_map and b not in self.group_e_bits and b not in self.group_f_bits]
        self.sampling_bits = [b for b in (btn_upper.get(k) for k in SAMPLING_ALIASES)
                              if b is not None and b not in self.button_map and b not in self.vert_map and b not in self.mute_map and b not in self.group_e_bits and b not in self.group_f_bits and b not in self.group_g_bits]
        self.fixed_vel_bits = [b for b in (btn_upper.get(k) for k in FIXED_VEL_ALIASES) if b is not None]
        self.mixer_bits = [b for b in (btn_upper.get(k) for k in MIXER_ALIASES) if b is not None]
        self.vol_bits = [b for b in (btn_upper.get(k) for k in VOLUME_ALIASES) if b is not None]
        self.tempo_bits = [b for b in (btn_upper.get(k) for k in TEMPO_ALIASES) if b is not None]
        self.shift_bits = [b for b in (btn_upper.get(k) for k in SHIFT_ALIASES) if b is not None]
        self.arp_btn_bits = [b for b in (btn_upper.get(k) for k in ARP_BTN_ALIASES) if b is not None]
        self.chord_bits = [b for b in (btn_upper.get(k) for k in CHORD_ALIASES) if b is not None]
        self.perform_bits = [b for b in (btn_upper.get(k) for k in PERFORM_ALIASES) if b is not None]
        self.notes_bits = [b for b in (btn_upper.get(k) for k in NOTES_ALIASES) if b is not None]
        self.pitch_bits = [b for b in (btn_upper.get(k) for k in PITCH_ALIASES) if b is not None]
        self.mod_bits = [b for b in (btn_upper.get(k) for k in MOD_ALIASES) if b is not None]
        self.swing_bits = [b for b in (btn_upper.get(k) for k in SWING_ALIASES) if b is not None]
        self.save_bits = [b for b in (btn_upper.get(k) for k in SAVE_ALIASES) if b is not None]
        self.undo_bits = [b for b in (btn_upper.get(k) for k in UNDO_ALIASES) if b is not None]
        self.redo_bits = [b for b in (btn_upper.get(k) for k in REDO_ALIASES) if b is not None]
        self.file_bits = [b for b in (getattr(nimh, "FILE", None), btn_upper.get("FILE")) if b is not None]
        self.unknown_btn_logs = 0

        # v17/v18: UI navigation stack, long-press timers, ERASE+GROUP combo, undo/redo ring, MIXER sub, FX target, AUTO-JAM
        self.mixer_sub = 0
        self.fx_target = 0  # 0=SYNTH, 1=ARP, 2=PROG
        self.page_stack = []
        self.save_bank_x_only = False
        self.save_confirm_open = False
        self.save_prev_page = "HOME"
        self.pb_from_midi = False
        self.strip_raw_max_seen = 0
        self.strip_raw_min_seen = 65535
        self.strip_edge_logged = False
        # Standalone IDEAS songwriting mode (Group F)
        self.ideas_mode = False
        self.ideas_prev_page = "HOME"
        self.ideas_saved_mute_mask = None
        self.ideas_sel_part = 0
        self.ideas_play_part = 0
        self.ideas_play_mode = 0   # 0=PART LOOP, 1=SONG CHAIN
        self.ideas_cfg_row = 0     # 0=PART, 1=INST, 2=TYPE, 3=BARS, 4=LANE, 5=DRUMS, 6=MODE, 7=CHAIN, 8=QUANT, 9=CLEAR
        self.ideas_quant = 0       # 0=FREE, 1=1/16, 2=1/8, 3=1/8T, 4=1/4
        self.ideas_rec_armed = False
        self.ideas_erase_confirm = False
        self.ideas_erase_sel = 0   # 0=SEL TRK, 1=ALL TRKS, 2=CANCEL
        self.ideas_active_lane = 0      # 0..7: BASS, SUB, CHORD, PAD, ARP, MEL, LEAD, FX
        self.ideas_overdub = 1          # 1=OVD ON (layer over existing), 0=REPLACE (retake active inst only)
        self.ideas_edit_mode = False    # SHIFT+IDEAS toggles Edit knobs ON/OFF
        self.ideas_edit_note = -1       # -1=ALL, -2=range [sel_a..sel_b], >=0 single note index
        self.ideas_edit_anchor = 0      # Windows-style Shift+4D multi-select anchor index
        self.ideas_edit_sel_a = 0
        self.ideas_edit_sel_b = 0
        self.ideas_browser_open = False # 4D PUSH bank/preset browser overlay in IDEAS mode
        self.ideas_others_mute = 0      # K3: 0=PLAY others, 1=MUTE others (solo active track)
        self.ideas_loop_on = 1          # K5: 1=LOOP ON, 0=STOP after bar length
        self.ideas_metro_on = 0         # K6: 0=OFF, 1=ON
        self.ideas_last_beat = -1
        self.ideas_rec_accum = 0.0      # accumulated recorded steps for wrap-around loop recording
        self.ideas_take_confirm = False
        self.ideas_take_sel = 0         # 0=KEEP, 1=DISCARD
        self.ideas_take_notes = 0
        self.ideas_take_backup = None
        self.ideas_take_track = 0
        self.ideas_live_tracks = {}     # midi -> [track_idx, ...] for accurate MT note-off
        self.ideas_audition_until = {}  # track_idx -> monotonic end time for muted preset preview
        # v24: IDEAS Part Summary editor + OG M+ keyboard overlay
        self.ideas_part_edit_open = False
        self.ideas_part_edit_field = 0  # 0=TYPE, 1=NAME, 2=BARS
        self.ideas_kb_open = False
        self.ideas_kb_idx = 10
        self.ideas_kb_buf = ""
        # v24: Celestial galaxy screensaver state
        self.last_activity_t = time.monotonic()
        self.screensaver_on = False
        # Standalone SAMPLE mode (SAMPLING / GROUP G)
        self.sample_mode = False
        self.sample_prev_page = "HOME"
        self.sample_saved_mute_mask = None
        self.sample_drums_on = False
        self.sample_sub = 0             # 0=PLUGIN, 1=GRANULAR, 2=RESAMPLE, 3=SAMPLE
        self.sample_plugins = []        # list of (short_name, full_path) discovered on SD
        self.sample_plugin_sel = 0
        self.sample_scan_path = "NOT SCANNED"
        # v24/v25: Standalone nested Samples/ folder + Elektron 16-slot RAM WAV sampler & p-lock sequencer
        self.sample_root_dir = os.path.join(HERE, "Samples")
        self.sample_cur_path = self.sample_root_dir
        self.sample_dir_entries = []    # list of (short_name, full_path, is_dir) up to 16
        self.sample_step_lane = 0       # active slot 0..15
        self.sample_step_cur = 0        # live playhead 0..15
        self.sample_step_bits = [0] * 16
        self.sample_last_step_t = 0.0
        self.sample_browser_open = False
        self.sample_browser_cur = 0
        self.sample_replace_open = False
        self.sample_pending_wav = ("", "")
        self.sample_knob_bank = 0       # 0=K1..K8, 1=K9..K16 (SHIFT + LOCK)
        self.sample_lock_step = -1      # -1=none, 0..15=held step pad for p-locks
        self.sample_held_pads = []
        self.sample_pad_down_t = {}
        self.sample_pad_plocked = set()
        self.sample_top_sel = 0         # 0=TEMPO, 1=FILL, 2=RATCHET, 3=SWING, 4=LEN
        self.sample_ratchet = 1         # 1..4
        self.sample_autofill = 0        # 0..3
        self.sample_len = 16            # 1..16
        self.sample_swing = 50          # 50..75%
        self.sample_loop_cnt = 0
        self.sample_ratchet_q = []      # [(fire_t, slot, vel, p16), ...]
        self.sample_slots = [
            {
                "name": "",
                "path": "",
                "loaded": False,
                "params": [float(d[3]) for d in SAMPLE_PARAM_DEFS],
                "plocks": {},
            }
            for _ in range(16)
        ]
        self.sample_knob_disp = [self._sample_norm_param(i, SAMPLE_PARAM_DEFS[i][3]) for i in range(8)]
        self.sample_knob_target = list(self.sample_knob_disp)
        self.sample_knob_last_anim = time.monotonic()
        self.group_d_used_combo = False
        self.lock_save_arm = -1         # -1=none, 0..15 awaiting 2nd click to overwrite
        self.lock_save_arm_t = 0.0
        self.ideas_chain_pos = 0
        self.ideas_play_start_t = time.monotonic()
        self.ideas_last_step = -1.0
        self.ideas_playing_offs = []
        self.ideas_active_notes = {}
        self.ideas_rec_knobs = 0
        self.ideas_parts = self._default_ideas_parts()
        self.ideas_chain = []
        self._load_ideas()
        self.settings_hold_since = None
        self.settings_hold_fired = False
        self.arp_hold_since = None
        self.arp_hold_fired = False
        self.fx_hold_since = None
        self.fx_hold_fired = False
        self.fx_hold_last_hud = 0.0
        self.seq_hold_since = None
        self.seq_hold_fired = False
        self.seq_hold_last_hud = 0.0
        self.arp_prev_page = "HOME"
        self.erase_down = False
        self.erase_used_combo = False
        self.undo_stack = []
        self.redo_stack = []
        self.oct_flash_dir = 0
        self.oct_flash_until = 0.0
        self.autojam_mode = False
        self.autojam_scene = 0
        self.autojam_phase = 0
        self.autojam_bar_prog = 0.0
        self.autojam_bar_start = time.monotonic()
        self.autojam_next_t = 0.0
        self.autojam_prev_page = "HOME"
        self.autojam_saved_mute_mask = None
        self.autojam_stems = [0.0, 0.0, 0.0, 0.0]
        self.autojam_motif = []
        self.autojam_motif_step = 0
        self.autojam_mel_note = None
        self.autojam_mel_off_t = 0.0
        self.autojam_next_mel_t = 0.0
        self.autojam_last_chord = ""
        self.autojam_chord_ring = []      # v19: overlapping legato notes [(off_t, midi), ...]
        self.autojam_next_chord_t = 0.0
        self.autojam_strum_q = []         # v19: queued strum note-ons [(fire_t, midi, vel, dur), ...]
        self.autojam_chord_step = 0
        self.autojam_knobs = {
            "style": 0.0,     # K1 legacy / pad index (0..15)
            "energy": 44.0,   # K1 (visual): TEMPO / SPEED
            "density": 38.0,  # K2 (visual): PHASE / DENSITY
            "movement": 55.0, # K3 (visual): SWING / AMP
            "evolve": 62.0,   # K4 (visual): TRAILS / MORPH
            "space": 72.0,    # K5 (visual): GLOW / SPACE
            "harmony": 52.0,  # K6 (visual): BASS/CH / HARMONY
            "glitch": 36.0,   # K7 (visual): DECAY / SPARK
            "vis": 68.0,      # K8 (visual): SPACE / BLOOM
            "drums": 0.0,
            # Legacy mirrors kept for existing callers/HUD
            "prog_key": 0.0,
            "melody": 55.0,
            "mutate": 45.0,
            "feel": 62.0,
            "mood": 62.0,
        }
        self.pendulum_prev_signs = [1] * 21
        self.vis_trig_state = [0] * 64
        self.vis_trig_prev = [0.0] * 64
        self.vis_trig_primed = False
        self.autojam_saved_params = None
        self.autojam_saved_preset = -1
        self._lfo_gate_last_bucket = -1
        self._lfo_gate_origin = None
        self.notes_var = 0
        self.notes_sched_q = []
        self.notes_pad_extra = {}
        self.notes_last_label = ""

        self.params = {
            P_OSC_WAVE: 0.0, P_UNISON: 3.0, P_DETUNE: 28.0, P_PW: 50.0,
            P_SUB_LVL: 30.0, P_NOISE_LVL: 0.0, P_F1_CUTOFF: 3400.0, P_F1_RES: 28.0,
            P_F1_TYPE: 0.0, P_F2_CUTOFF: 7800.0, P_F2_RES: 14.0, P_F2_TYPE: 0.0,
            P_F_ROUTE: 0.0, P_F_ENV_AMT: 50.0, P_ATK: 4.0, P_DEC: 48.0,
            P_SUS: 72.0, P_REL: 38.0, P_F_ATK: 2.0, P_F_DEC: 36.0,
            P_F_SUS: 30.0, P_F_REL: 28.0, P_LFO_RATE: 2.2, P_LFO_DEPTH: 12.0,
            P_DELAY_MIX: 28.0, P_DELAY_TIME: 38.0, P_REVERB: 38.0, P_DRIVE: 16.0,
            P_SYNTH_LVL: 85.0, P_DRUM_LVL: 85.0, P_DRUM_KIT: 0.0, P_BPM: 120.0,
            P_VOICE_MODE: 0.0, P_GLIDE: 8.0, P_AT_DEST: 0.0, P_POLY_MAX: 8.0,
            P_PROG_LVL: 38.0, P_ARP_LVL: 80.0, P_OSC_BAL: 35.0, P_OSC2_SEMI: 0.0, P_SPREAD: 45.0,
            P_SYNTH_FX_SEND: 100.0, P_ARP_FX_SEND: 60.0, P_PROG_FX_SEND: 40.0,
            P_ARP_VOICE: -1.0, P_ARP_CUTOFF: 75.0, P_ARP_DECAY: 45.0,
            P_PROG_VOICE: 3.0, P_PROG_CUTOFF: 48.0, P_PROG_DECAY: 45.0,
            P_SYNTH_DLY_SEND: 80.0, P_ARP_DLY_SEND: 100.0, P_PROG_DLY_SEND: 15.0,
            P_SYNTH_REV_SEND: 75.0, P_ARP_REV_SEND: 45.0, P_PROG_REV_SEND: 45.0,
            P_SYNTH_DRIVE: 0.0, P_ARP_DRIVE: 0.0, P_PROG_DRIVE: 0.0,
        }
        self.ui = {
            "gain_db": 0.0, "tilt": 0, "width": 100.0, "punch": 20.0,
            "prog_lvl": 38.0, "arp_lvl": 80.0,
            "synth_fx_send": 100.0, "arp_fx_send": 60.0, "prog_fx_send": 40.0,
            "synth_dly_send": 80.0, "arp_dly_send": 100.0, "prog_dly_send": 15.0,
            "synth_rev_send": 75.0, "arp_rev_send": 45.0, "prog_rev_send": 45.0,
            "synth_drive": 0.0, "arp_drive": 0.0, "prog_drive": 0.0,
            "arp_preset": -1, "prog_preset": -1,
            "arp_voice": -1, "arp_cutoff": 50.0, "arp_decay": 50.0, "arp_oct_off": 0,
            "prog_voice": -1, "prog_cutoff": 50.0, "prog_decay": 50.0, "prog_oct_off": 0,
            "save_mode": 0, "save_incl_fx": 1, "save_incl_arp": 1,
            "shimmer": 34.0, "cloud": 40.0, "feedback": 36.0,
            "space_era": 0, "sat_mode": 3,
            "gate_shape": 0, "gate_depth": 80.0, "gate_smooth": 25.0, "gate_rate": 5,
            "f_balance": 50.0, "f_keyfollow": 50.0, "f2_env": 0.0, "vel_sens": 50.0,
            "osc_bal": 35.0, "osc2_semi": 0, "spread": 45.0,
            "sub_wave": 0, "ring_mod": 0.0, "osc_sync": 0, "fm_amt": 0.0, "uni_pan": 65.0,
            "lfo_target": 0, "lfo_wave": 0,
            "lfo2_rate": 1.8, "lfo2_depth": 0.0, "lfo2_target": 4, "lfo2_wave": 0,
            "lfo3_rate": 0.6, "lfo3_depth": 0.0, "lfo3_target": 6, "lfo3_wave": 1,
            "lfo4_rate": 4.2, "lfo4_depth": 0.0, "lfo4_target": 1, "lfo4_wave": 5,
            "swarm_depth": 20.0, "swarm_rate": 16.0, "glide": 8.0,
            "arp_on": 0, "arp_latch": 0, "arp_mode": 2, "arp_rate": 8,
            "arp_oct": 2, "arp_density": 100.0, "arp_gate": 72.0, "arp_accent": 35.0,
            "prog_style": 0, "prog_bars": 8, "prog_voicing": 0, "prog_mode": 1,
            "drum_tune": 0, "drum_decay": 100.0, "drum_tone": 60.0, "drum_level": 90.0,
            "euc_hits": 4, "euc_rot": 0, "swing": 50.0, "humanize": 0.0,
            "drum_prob": 100.0, "drum_retrig": 1, "drum_nudge": 0.0, "drum_cond": 0,
            "view_bar": 0, "drm_loop": 3, "bar_view": 0, "auto_fill": 0,
            "duck_amt": 45.0, "duck_src": 0, "duck_rel": 220.0, "drm_bus": 1,
            "root": 0, "scale": 2, "chord": 0, "chord_ext": 1,
            "master_tune": 0, "vel_curve": 1, "mod_dest": 0,
            "pan_mode": 0, "lim_mode": 0,
            "theme": 1, "voice_mode": 0, "poly": 8, "at_dest": 0,
            "rand_style": 0, "rand_count": 0, "rand_chaos": 60.0, "save_slot": 0,
            "midi_synth_ch": 0, "midi_arp_ch": 0, "midi_prog_ch": 0, "midi_drum_ch": 10,
            "bt_mode": 0, "out_mode": 0,
            "ss_timeout": max(0, min(len(SS_TIMEOUT_LABELS) - 1, int(self.global_state.get("ss_timeout", 2)))),
            "ss_spare": 0,
            "bank_idx": 0,
            "lock_slot": 0, "lock_action": 0, "lock_quant": 0,
            "rec_bars": 1, "rec_sync": 2, "rec_countin": 1, "metro_on": 0,
            "rec_auto_arm": 0, "rec_quant": 0,
        }
        self._sync_drum_ui_from_voice()
        # 4-track harmonized ARP + PROG runtime state
        self.held_notes = []
        self.latch_notes = []
        self.latch_clear_next = False
        self.arp_step_idx = 0
        self.arp_walk_idx = 0
        self.arp_next_t = 0.0
        self.arp_off_t = 0.0
        self.arp_playing_note = None
        self.arp_rng = random.Random(0x51A7)
        self.prog_start_t = time.monotonic()
        self.prog_cur_bar = 0
        self.prog_playing_notes = []
        self.prog_last_bar = -1
        self.prog_key_trig_bar = 0
        # Live Memorise (HOME+SAVE) + 128-slot Bank X + 16-slot LOCK Memory
        self.mem_snap = None
        self.bank_x = self._load_json_dict(BANK_X_PATH)
        self.lock_mem = self._load_json_dict(LOCK_BANK_PATH)
        self.lock_prev_page = "HOME"
        # Cross-mode live Synth REC loop (64 steps = 4 bars)
        self.recording = False
        self.rec_events = []       # list of [step_float, midi, vel, dur_steps]
        self.rec_active_notes = {} # midi -> (start_step, vel)
        self.rec_loop_start = time.monotonic()
        self.rec_last_step = -1.0
        self.rec_playing_offs = [] # list of (off_time, midi)
        self.rec_hold_since = None
        self.rec_hold_cleared = False
        self.rec_count_left = 0
        self.rec_count_next_t = 0.0
        self.rec_last_beat_idx = -1
        self.rec_cur_bar = 0
        self.react_buf = (ctypes.c_float * 4)()
        self.meters_buf = (ctypes.c_float * 6)()
        self.drum_lvl_buf = (ctypes.c_float * 8)()
        self.gfx_state = StarfishGfxState()
        if self.presets:
            self.apply_preset(0, silent=True)

    def _load_json_dict(self, path):
        try:
            if os.path.isfile(path):
                with open(path, "r") as f:
                    d = json.load(f)
                if isinstance(d, dict):
                    return d
        except Exception:
            pass
        return {}

    def _save_json_dict(self, path, obj):
        _async_json_save(path, obj)

    def capture_snapshot(self):
        drums = []
        for v in range(8):
            drums.append([1 if self.lib.mp_get_drum_step(v, s) else 0 for s in range(64)])
        return {
            "params": {str(k): float(v) for k, v in self.params.items()},
            "ui": dict(self.ui),
            "preset_idx": int(self.preset_idx),
            "octave": int(self.octave),
            "bpm": float(self.bpm),
            "vis_kit": int(self.vis_kit),
            "vis_intens": int(self.vis_intens),
            "vis_hue": int(self.vis_hue),
            "vis_chaos": int(self.vis_chaos),
            "drum_kit": int(self.drum_kit),
            "drum_pat": int(self.drum_pat),
            "drum_params": [dict(dp) for dp in self.drum_params],
            "mute_mask": int(self.mute_mask),
            "rec_events": [list(ev) for ev in self.rec_events],
            "pitch_bend": float(self.pitch_bend),
            "mod_wheel": float(self.mod_wheel),
            "strip_mode": int(self.strip_mode),
            "kb_mode": bool(self.kb_mode),
            "chord_mode": bool(self.chord_mode),
            "notes_mode": bool(self.notes_mode),
            "latch_notes": [int(m) for m in self.latch_notes],
            "drums": drums,
            "drum_step_fx": [
                {str(st): dict(fv) for st, fv in self.drum_step_fx[v].items()}
                for v in range(8)
            ],
            "name": self.presets[self.preset_idx].get("name", "PATCH")[:22] if self.presets else "STARFISH",
        }

    def _arp_latch_add_note(self, midi):
        if self.latch_clear_next:
            self.latch_notes = []
            self.latch_clear_next = False
            self.arp_latch_oct_shift = 0
        ref_m = max(0, min(127, int(midi) - int(self.arp_latch_oct_shift) * 12))
        if ref_m not in self.latch_notes:
            self.latch_notes.append(ref_m)

    def restore_snapshot(self, snap, keep_latch=True):
        if not snap:
            return
        self._release_pad_synth_notes()
        old_latch = self.ui.get("arp_latch", 0)
        old_arp_on = self.ui.get("arp_on", 0)
        old_oct_shift = int(self.arp_latch_oct_shift)
        for ks, val in snap.get("params", {}).items():
            try:
                self.set_param(int(ks), float(val))
            except Exception:
                pass
        skip_keys = ("lock_action", "lock_slot", "lock_quant", "save_slot")
        for k, v in snap.get("ui", {}).items():
            if k in self.ui and k not in skip_keys:
                self.ui[k] = v
        if keep_latch and old_arp_on and old_latch and not snap.get("latch_notes"):
            self.ui["arp_latch"] = 1
            self.ui["arp_on"] = 1
            self.arp_latch_oct_shift = old_oct_shift
        self.bpm = float(snap.get("bpm", self.bpm))
        self.set_param(P_BPM, float(self.bpm))
        raw_oct = int(snap.get("octave", self.octave))
        self.octave = max(-3, min(3, raw_oct))
        self.preset_idx = int(snap.get("preset_idx", self.preset_idx)) % max(1, len(self.presets))
        if "vis_kit" in snap:
            self.vis_kit = int(snap["vis_kit"]) % (len(self.vis_palettes) + 1)
        if "vis_intens" in snap:
            self.vis_intens = max(0, min(100, int(snap["vis_intens"])))
        if "vis_hue" in snap:
            self.vis_hue = int(snap["vis_hue"]) % 360
        if "vis_chaos" in snap:
            self.vis_chaos = max(0, min(100, int(snap["vis_chaos"])))
        if "drum_kit" in snap:
            self.drum_kit = int(snap["drum_kit"]) % max(1, len(self.drum_kits))
            self.set_param(P_DRUM_KIT, float(self.drum_kit))
        if "drum_pat" in snap and self.drum_patterns:
            self.drum_pat = int(snap["drum_pat"]) % len(self.drum_patterns)
        saved_dp = snap.get("drum_params")
        if isinstance(saved_dp, list):
            for v in range(min(8, len(saved_dp))):
                if isinstance(saved_dp[v], dict):
                    self.drum_params[v] = dict(saved_dp[v])
            self._sync_drum_ui_from_voice()
        if "mute_mask" in snap:
            self.mute_mask = int(snap["mute_mask"]) & 0x0F
            if hasattr(self.lib, "mp_set_track_mute"):
                self.lib.mp_set_track_mute(self.mute_mask)
        if isinstance(snap.get("rec_events"), list):
            self.rec_events = [list(ev) for ev in snap["rec_events"] if isinstance(ev, (list, tuple)) and len(ev) >= 4]
        if "pitch_bend" in snap:
            self.pitch_bend = max(-1.0, min(1.0, float(snap["pitch_bend"])))
        if "mod_wheel" in snap:
            self.mod_wheel = max(0.0, min(1.0, float(snap["mod_wheel"])))
        if "strip_mode" in snap:
            sm = int(snap["strip_mode"])
            self.strip_mode = sm if sm in (0, 1, 2) else 0
            if self.strip_mode == 1:
                self.strip_val = max(0.0, min(1.0, (self.pitch_bend + 1.0) * 0.5))
            elif self.strip_mode == 2:
                self.strip_val = max(0.0, min(1.0, float(self.mod_wheel)))
        if any(k in snap for k in ("kb_mode", "chord_mode", "notes_mode")):
            self.kb_mode = bool(snap.get("kb_mode", False))
            self.chord_mode = bool(snap.get("chord_mode", False)) and not self.kb_mode
            self.notes_mode = bool(snap.get("notes_mode", False)) and not self.kb_mode and not self.chord_mode
            self.perform_mode = False
            self.perform_fx = 0
            self.perform_held_pads.clear()
            if self.kb_mode or self.chord_mode or self.notes_mode:
                self.strip_mode = 0
                self.pitch_bend = 0.0
        if "latch_notes" in snap and isinstance(snap["latch_notes"], list):
            if not (keep_latch and old_arp_on and old_latch and not snap["latch_notes"]):
                self.latch_notes = [max(0, min(127, int(m))) for m in snap["latch_notes"]][:16]
        drums = snap.get("drums")
        if isinstance(drums, list):
            for v in range(min(8, len(drums))):
                row = drums[v]
                if len(row) <= 16:
                    for b in range(4):
                        for s in range(len(row)):
                            self.lib.mp_set_drum_step(v, b * 16 + s, 1 if row[s] else 0)
                else:
                    for s in range(min(64, len(row))):
                        self.lib.mp_set_drum_step(v, s, 1 if row[s] else 0)
        self._clear_drum_step_fx()
        saved_fx = snap.get("drum_step_fx")
        if isinstance(saved_fx, list):
            for v in range(min(8, len(saved_fx))):
                if isinstance(saved_fx[v], dict):
                    for sk, fv in saved_fx[v].items():
                        try:
                            si = int(sk)
                            if 0 <= si < 64 and isinstance(fv, dict):
                                self.drum_step_fx[v][si] = dict(fv)
                        except Exception:
                            pass
        self._push_all_drum_step_fx()
        self._sync_extra_dsp()

    def apply_master_gain(self):
        mdb = max(-24.0, min(6.0, float(self.master_gain_db)))
        pdb = max(-12.0, min(12.0, float(self.ui.get("gain_db", 0.0))))
        if mdb <= -23.95:
            lin = 0.0
        else:
            total_db = mdb + pdb
            lin = max(0.02, min(4.0, float(self.base_gain) * (10.0 ** (total_db / 20.0))))
        self.lib.mp_set_gain(ctypes.c_float(lin))

    def save_global_state(self):
        self.global_state["master_gain_db"] = round(float(self.master_gain_db), 2)
        _max_saved = len(SS_TIMEOUT_LABELS) - 2  # never persist transient "NOW" action
        self.global_state["ss_timeout"] = max(0, min(_max_saved, int(self.ui.get("ss_timeout", 2))))
        self.global_state["page_sub_idx"] = {k: int(v) for k, v in self.sub_idx.items() if k != "MIXER"}
        self._save_json_dict(GLOBAL_STATE_PATH, self.global_state)

    def _wake_screensaver(self, now=None):
        if now is None:
            now = time.monotonic()
        self.last_activity_t = now
        if self.screensaver_on:
            self.screensaver_on = False
            return True
        return False

    def mark_midi_out(self, now=None):
        self.midi_out_t = time.monotonic() if now is None else now

    def save_preset_gain(self):
        if self.presets:
            key = str(self.preset_idx)
            self.preset_gains[key] = round(float(self.ui.get("gain_db", 0.0)), 2)
            self._save_json_dict(PRESET_GAINS_PATH, self.preset_gains)

    def _save_drum_kit_levels(self):
        key = str(int(self.drum_kit) % max(1, len(self.drum_kits)))
        self.drum_kit_levels[key] = [round(float(self.drum_params[v]["level"]), 1) for v in range(8)]
        self._save_json_dict(DRUM_LEVELS_PATH, self.drum_kit_levels)

    def _load_drum_kit_levels(self, kit_idx):
        key = str(int(kit_idx) % max(1, len(self.drum_kits)))
        saved = self.drum_kit_levels.get(key)
        if isinstance(saved, list) and len(saved) >= 8:
            for v in range(8):
                try:
                    self.drum_params[v]["level"] = max(0.0, min(100.0, float(saved[v])))
                except Exception:
                    pass
        else:
            for v in range(8):
                self.drum_params[v]["level"] = 90.0
        if hasattr(self, "ui"):
            self._sync_drum_ui_from_voice()

    def _apply_drum_kit(self, kit_idx, show_hud=True):
        self.drum_kit = int(kit_idx) % max(1, len(self.drum_kits))
        self.set_param(P_DRUM_KIT, float(self.drum_kit))
        self._load_drum_kit_levels(self.drum_kit)
        self._push_drum_voice_params()
        if show_hud:
            self.show_hud(f"Drum Kit: {self.drum_kits[self.drum_kit][:16]}", 1.1)

    def apply_vel_curve(self, raw_val, analog_max):
        if self.fixed_vel or int(self.ui.get("vel_curve", 1)) == 3:
            return 112
        norm = max(0.0, min(1.0, float(raw_val) / max(1.0, float(analog_max))))
        vc = int(self.ui.get("vel_curve", 1))
        if vc == 0:    # SOFT
            norm = norm ** 0.65
        elif vc == 2:  # HARD
            norm = norm ** 1.65
        return max(1, min(127, int(round(norm * 127.0))))

    def build_chord_for_pad(self, pnum):
        """Auto-map 16 pads to 16 harmonized, mutually compatible chords matching root/scale."""
        sc_idx = int(self.ui.get("scale", 2)) % 12
        sc = OG_SCALES[0] if sc_idx == 0 else OG_SCALES[max(0, min(10, sc_idx - 1))]
        sc_len = len(sc)
        root = int(self.ui.get("root", 0)) % 12
        base_oct = (4 + self.octave) * 12
        voicing = int(self.ui.get("prog_voicing", 0)) & 3
        ext = int(self.ui.get("chord_ext", 1)) % 5

        def diat(d):
            o = d // sc_len
            w = d - o * sc_len
            return base_oct + root + sc[w] + o * 12

        # Pads 0..7 = diatonic chord degrees (base octave), 8..13 = color/upper voicings, 14..15 = lush sus/add9
        deg = pnum % sc_len
        oct_shift = 12 if pnum >= 8 else 0
        if pnum in (14, 15):
            deg = 0 if pnum == 14 else 3
        croot = diat(deg) + oct_shift
        if ext == 3 or pnum == 14:
            raw = [croot, diat(deg + 1) + oct_shift, diat(deg + 4) + oct_shift]
            ext_lbl = "sus2"
        elif ext == 4 or pnum == 15:
            raw = [croot, diat(deg + 3) + oct_shift, diat(deg + 4) + oct_shift]
            ext_lbl = "sus4"
        else:
            raw = [croot, diat(deg + 2) + oct_shift, diat(deg + 4) + oct_shift]
            ext_lbl = ""
            if ext >= 1:
                raw.append(diat(deg + 6) + oct_shift)
                ext_lbl = "7"
            if ext >= 2:
                raw.append(diat(deg + 8) + oct_shift)
                ext_lbl = "9"
        if voicing == 1 and len(raw) >= 3:
            notes = [raw[0], raw[2], raw[1] + 12] + raw[3:]
        elif voicing == 2:
            notes = sorted([((m - 60 + 6) % 12) + 54 for m in raw])
        elif voicing == 3:
            notes = [raw[0] - 12] + raw
        else:
            notes = list(raw)
        notes = [max(24, min(108, int(m))) for m in notes[:5]]
        t3 = (raw[1] - raw[0]) % 12
        f5 = (raw[2] - raw[0]) % 12
        qual = "d" if (t3 == 3 and f5 == 6) else ("m" if t3 == 3 else "")
        cname = f"{ROOT_NAMES[raw[0] % 12]}{qual}{ext_lbl}"
        return notes, cname[:12]

    def _release_pad_synth_notes(self):
        """Cleanly release all held chord/notes/keyboard pad voices without leaving stuck notes."""
        for nlist in list(self.chord_pad_notes.values()):
            for cm in nlist:
                if cm in self.held_notes:
                    self.held_notes.remove(cm)
                self.lib.mp_note_track(int(cm), 0, 0)
        self.chord_pad_notes.clear()
        self.chord_last_name = ""
        for pm in list(self.notes_pad_map.values()):
            if pm in self.held_notes:
                self.held_notes.remove(pm)
            self.lib.mp_note_track(int(pm), 0, 0)
        self.notes_pad_map.clear()
        for km in list(self.kb_pad_map.values()):
            if km in self.held_notes:
                self.held_notes.remove(km)
            self.lib.mp_note_track(int(km), 0, 0)
        self.kb_pad_map.clear()
        for em in list(self.ext_midi_map.values()):
            if em in self.held_notes:
                self.held_notes.remove(em)
            self.lib.mp_note_track(int(em), 0, 0)
        self.ext_midi_map.clear()
        self.ext_sustain_held.clear()
        if self.strip_notes_midi is not None:
            self.lib.mp_note_track(int(self.strip_notes_midi), 0, 0)
            self.strip_notes_midi = None
        self.strip_scrub_idx = -1
        for hm in list(self.held_notes):
            self.lib.mp_note_track(int(hm), 0, 0)
        self.held_notes.clear()
        self.lib.mp_aftertouch(0)

    def _apply_strip_norm(self, norm_s, active=True):
        """Unified Smart Strip handler: PITCH bend, MOD depth, or pad scrub in PERFORM/NOTES."""
        norm_s = max(0.0, min(1.0, float(norm_s)))
        if not active:
            self.strip_touch_active = False
            if self.perform_mode and self.strip_scrub_idx >= 0:
                fx_id = self.strip_scrub_idx + 1
                if fx_id in self.perform_held_pads:
                    self.perform_held_pads.remove(fx_id)
                self.perform_fx = self.perform_held_pads[-1] if self.perform_held_pads else 0
                self.set_param(P_PERF_FX, float(self.perform_fx))
                self.strip_scrub_idx = -1
            if self.notes_mode and self.strip_notes_midi is not None:
                sm = self.strip_notes_midi
                self.strip_notes_midi = None
                self.strip_scrub_idx = -1
                if sm in self.held_notes:
                    self.held_notes.remove(sm)
                self.lib.mp_note_track(int(sm), 0, 0)
                if not self.held_notes:
                    self.lib.mp_aftertouch(0)
            return
        self.strip_touch_active = True
        self.strip_val = norm_s
        if self.strip_mode == 1:
            # Map slight hardware edge deadzone so 0..1 reaches exact -1.0..+1.0 endpoints
            sn = (norm_s - 0.03) / 0.94
            if sn <= 0.02:
                sn = 0.0
            elif sn >= 0.98:
                sn = 1.0
            else:
                sn = max(0.0, min(1.0, sn))
            self.pb_from_midi = False
            self.pitch_bend = sn * 2.0 - 1.0
            self.strip_last_src = "pb"
            self.strip_last_t = time.monotonic()
            self.set_param(P_PITCH_BEND, float(self.pitch_bend))
        elif self.strip_mode == 2:
            sn = (norm_s - 0.03) / 0.94
            if sn <= 0.02:
                sn = 0.0
            elif sn >= 0.98:
                sn = 1.0
            else:
                sn = max(0.0, min(1.0, sn))
            self.mod_wheel = sn
            self.strip_last_src = "mw"
            self.strip_last_t = time.monotonic()
            self.set_param(P_MOD_WHEEL, float(self.mod_wheel))
        elif self.perform_mode:
            idx = max(0, min(15, int(round(norm_s * 15.0))))
            if idx != self.strip_scrub_idx:
                if self.strip_scrub_idx >= 0:
                    old_fx = self.strip_scrub_idx + 1
                    if old_fx in self.perform_held_pads:
                        self.perform_held_pads.remove(old_fx)
                self.strip_scrub_idx = idx
                fx_id = idx + 1
                if fx_id not in self.perform_held_pads:
                    self.perform_held_pads.append(fx_id)
                self.perform_fx = fx_id
                self.set_param(P_PERF_FX, float(fx_id))
                self.show_hud(f"FX: {PERFORM_FX_NAMES[fx_id]}", 0.55)
        elif self.notes_mode:
            idx = max(0, min(15, int(round(norm_s * 15.0))))
            if idx != self.strip_scrub_idx:
                if self.strip_notes_midi is not None:
                    old_m = self.strip_notes_midi
                    if old_m in self.held_notes:
                        self.held_notes.remove(old_m)
                    self.lib.mp_note_track(int(old_m), 0, 0)
                self.strip_scrub_idx = idx
                midi = self._build_notes_mode_midi(idx)
                self.strip_notes_midi = midi
                if midi not in self.held_notes:
                    self.held_notes.append(midi)
                self.lib.mp_note_track(int(midi), 104, 0)

    def _commit_rec_note_off(self, midi, now):
        if midi in self.rec_active_notes:
            tot_s = self._rec_loop_steps()
            st_s, rvel = self.rec_active_notes.pop(midi)
            dur_s = (self._rec_step_now(now) - st_s) % tot_s
            if dur_s < 0.25 or dur_s > 64.0:
                dur_s = 1.0
            if len(self.rec_events) < 256:
                q_st = (round(st_s) % tot_s) if int(self.ui.get("rec_quant", 0)) == 0 else st_s
                self.rec_events.append([round(q_st, 2), int(midi), int(rvel), round(dur_s, 2)])

    def _ext_note_off_midi(self, played_midi, now):
        if self.ideas_mode:
            self._ideas_note_off(played_midi, now)
            self._ideas_live_note_off(played_midi)
        self._commit_rec_note_off(played_midi, now)
        if played_midi in self.held_notes:
            self.held_notes.remove(played_midi)
        if not self.ui["arp_on"] and not self.ideas_mode:
            self.lib.mp_note_track(int(played_midi), 0, 0)
        if not self.held_notes:
            if self.ui["arp_latch"]:
                self.latch_clear_next = True
            self.lib.mp_aftertouch(0)

    def on_midi_event(self, ev, now=None):
        """Route external Bluetooth / USB MIDI keyboard input (4 independent channels: SYNTH, ARP, PROG, DRUM)."""
        if now is None:
            now = time.monotonic()
        kind, ch, a, b = ev
        # v25: Only wake screensaver on deliberate note_on / pgm events (ignore BT/USB MIDI CC/bend/clock chatter!)
        if (kind == "note_on" and int(b) > 0) or kind == "pgm":
            self._wake_screensaver(now)
        self.midi_in_t = now
        synth_ch = int(self.ui.get("midi_synth_ch", 0))
        arp_ch = int(self.ui.get("midi_arp_ch", 0))
        prog_ch = int(self.ui.get("midi_prog_ch", 0))
        drum_ch = int(self.ui.get("midi_drum_ch", 10))
        if kind == "note_on" and drum_ch > 0 and ch == drum_ch:
            voice = _GM_DRUM_MAP.get(int(a), int(a) % 8)
            vel = max(1, min(127, int(b)))
            self.lib.mp_trigger_drum(voice, 112 if self.fixed_vel else vel)
            return
        synth_ok = (synth_ch == 0 or ch == synth_ch)
        arp_ok = (arp_ch == 0 or ch == arp_ch)
        prog_ok = (prog_ch == 0 or ch == prog_ch)
        if kind in ("note_on", "note_off") and not (synth_ok or arp_ok or prog_ok):
            return
        if kind == "note_on":
            raw_note = int(a) & 0x7F
            vel = 112 if self.fixed_vel else max(1, min(127, int(b)))
            # Release stale entry if same raw key retriggered without note-off
            old_m = self.ext_midi_map.pop(raw_note, None)
            if old_m is not None:
                self.ext_sustain_held.discard(old_m)
                self._ext_note_off_midi(old_m, now)
            midi = max(0, min(127, raw_note + int(self.octave) * 12))
            self.ext_midi_map[raw_note] = midi
            self.ext_sustain_held.discard(midi)
            # Auto-arm recording on first MIDI keyboard note while on REC page
            if synth_ok and self.page == "REC" and int(self.ui.get("rec_auto_arm", 0)) and not self.recording:
                self.recording = True
                if not self.playing:
                    self.playing = True
                    self.rec_loop_start = now
                    self.prog_start_t = now
                    self.rec_last_beat_idx = -1
                    self.lib.mp_set_playing(1)
                self.show_hud("AUTO-ARM REC ON!", 0.9)
            if prog_ok and self.ui["prog_style"] > 0 and int(self.ui["prog_mode"]) == 0:
                self.prog_key_trig_bar = (self.prog_key_trig_bar + 1) % max(4, int(self.ui["prog_bars"]))
            if midi not in self.held_notes:
                self.held_notes.append(midi)
            if synth_ok and self.ideas_mode and self.ideas_rec_armed and not self.playing:
                self._ideas_arm_trigger(now)
            if synth_ok and self.ideas_mode and self.recording and self.playing:
                self._ideas_note_on(midi, vel, now)
            elif synth_ok and self.recording and self.playing:
                self.rec_active_notes[midi] = (self._rec_step_now(now), vel)
            if arp_ok and self.ui["arp_latch"]:
                if not self.ui["arp_on"]:
                    self.ui["arp_on"] = 1
                    self.arp_next_t = now
                    self.show_hud("ARP + LATCH ACTIVE", 0.9)
                self._arp_latch_add_note(midi)
            if synth_ok:
                if self.ideas_mode:
                    self._ideas_live_note_on(midi, vel)
                elif not self.ui["arp_on"]:
                    self.lib.mp_note_track(int(midi), vel, 0)
                self.lib.mp_aftertouch(vel)
            if self._last_midi_ch != ch:
                self._last_midi_ch = ch
                self.last_midi_in_hud = now
                self.show_hud(f"MIDI IN: CH{ch}", 0.85)
        elif kind == "note_off":
            raw_note = int(a) & 0x7F
            played = self.ext_midi_map.pop(raw_note, None)
            if played is None:
                return
            if self.ext_sustain_down:
                self.ext_sustain_held.add(played)
            else:
                self._ext_note_off_midi(played, now)
        elif kind == "cc":
            cc_num = int(a) & 0x7F
            cc_val = max(0, min(127, int(b)))
            if cc_num == 1:
                self.mod_wheel = cc_val / 127.0
                self.strip_last_src = "mw"
                self.strip_last_t = now
                if self.strip_mode == 2:
                    self.strip_val = self.mod_wheel
                self.set_param(P_MOD_WHEEL, float(self.mod_wheel))
            elif cc_num == 64:
                s_down = cc_val >= 64
                if self.ext_sustain_down and not s_down:
                    for sm in list(self.ext_sustain_held):
                        self._ext_note_off_midi(sm, now)
                    self.ext_sustain_held.clear()
                self.ext_sustain_down = s_down
            elif cc_num in (120, 123):
                for em in list(self.ext_midi_map.values()):
                    self._ext_note_off_midi(em, now)
                self.ext_midi_map.clear()
                for sm in list(self.ext_sustain_held):
                    self._ext_note_off_midi(sm, now)
                self.ext_sustain_held.clear()
        elif kind == "pitchbend":
            raw_pb = float(a)
            pb_norm = (raw_pb / 8191.0) if raw_pb >= 0.0 else (raw_pb / 8192.0)
            # Snap MSB-only controllers (0/127 => -8192/+8064) so LED strip reaches exact endpoints!
            if pb_norm >= 0.94:
                pb_norm = 1.0
            elif pb_norm <= -0.94:
                pb_norm = -1.0
            elif abs(pb_norm) < 0.015:
                pb_norm = 0.0
            self.pb_from_midi = (abs(pb_norm) > 0.001)
            self.pitch_bend = max(-1.0, min(1.0, pb_norm))
            self.strip_last_src = "pb"
            self.strip_last_t = now
            if self.strip_mode == 1:
                self.strip_val = (self.pitch_bend + 1.0) * 0.5
            self.set_param(P_PITCH_BEND, float(self.pitch_bend))
        elif kind == "aftertouch":
            self.lib.mp_aftertouch(max(0, min(127, int(a))))
        elif kind == "pgm":
            if self.presets:
                self.apply_preset(int(a) % len(self.presets))

    def _build_notes_mode_midi(self, pnum):
        """v21 NOTES mode: audible bass (>= D2 / MIDI 38) + harmonious scale-locked melody."""
        root = int(self.ui.get("root", 0)) % 12
        sc_idx = int(self.ui.get("scale", 2)) % 12
        sc = OG_SCALES[0] if sc_idx == 0 else OG_SCALES[max(0, min(10, sc_idx - 1))]
        row = pnum // 4
        col = pnum % 4
        v = int(self.notes_var) & 7
        alt = (v == 1)
        oct_shift = int(self.octave) * 12
        if col == 0:
            # First 4 rows use clean bass anchors; rows 5..8 use complementary harmonic roots
            if alt:
                bass_deg = (5, 1, 4, 0)[row]   # vi, ii, V, I
            elif v in (4, 6):
                bass_deg = (0, 2, 3, 4)[row]   # I, iii, IV, V
            elif v in (5, 7):
                bass_deg = (0, 5, 3, 4)[row]   # I, vi, IV, V
            else:
                bass_deg = (0, 3, 4, 0)[row]   # I, IV, V, I (Row 1 style)
            di = bass_deg % len(sc)
            oct_base = 48 if row in (1, 2, 3) else 36
            midi = oct_base + root + sc[di] + oct_shift
            # Hard audible floor: wrap bass UP by octaves so it never drops below D2 (MIDI 38)!
            while midi < 38:
                midi += 12
            while midi > 62:
                midi -= 12
            return max(38, min(108, midi))
        # Remaining 12 pads = singing melody across scale; keep comfortably inside C4..G6 (60..91)
        deg_off = 2 if alt else (1 if v == 3 else 0)
        mel_idx = row * 3 + (col - 1) + deg_off
        oct_i = mel_idx // len(sc)
        deg_i = mel_idx % len(sc)
        midi = 60 + root + sc[deg_i] + oct_i * 12 + oct_shift
        while midi < 50:
            midi += 12
        while midi > 91:
            midi -= 12
        return max(48, min(96, midi))

    def _notes_event_label(self, midi, is_bass):
        nm = f"{ROOT_NAMES[midi % 12]}{(midi // 12) - 1}"
        v = int(self.notes_var) & 7
        tag = ("", " ALT", " OCT", " 5TH", " SHIM", " MAJ7", " CASC", " HARM")[v]
        return f"{'BASS ' if is_bass else ''}{nm}{tag}"[:24]

    def _build_notes_events(self, pnum, base_vel):
        """v21: 8 harmonious NOTES variations. 1-4 = bass+melody variations, 5-8 = rich melodic extensions. Bass always >= D2 (38)."""
        root_m = self._build_notes_mode_midi(pnum)
        is_bass = (pnum % 4) == 0
        v = int(self.notes_var) & 7
        sc_idx = int(self.ui.get("scale", 2)) % 12
        sc = OG_SCALES[0] if sc_idx == 0 else OG_SCALES[max(0, min(10, sc_idx - 1))]
        root_pc = int(self.ui.get("root", 0)) % 12

        def sc_step(base, deg_up, floor_m=38, ceil_m=94):
            rel = (base - root_pc) % 12
            idx = min(range(len(sc)), key=lambda i: abs(sc[i] - rel))
            ni = idx + deg_up
            oct_d = ni // len(sc)
            di = ni % len(sc)
            note = base - rel + sc[di] + oct_d * 12
            while note < floor_m:
                note += 12
            while note > ceil_m:
                note -= 12
            return max(floor_m, min(ceil_m, note))

        floor_n = 38 if is_bass else 48
        ceil_n = 76 if is_bass else 94
        n3 = sc_step(root_m, 2, floor_n, ceil_n)
        n5 = sc_step(root_m, 4, floor_n, ceil_n)
        n7 = sc_step(root_m, 6, floor_n, ceil_n)
        n9 = sc_step(root_m, 8, floor_n, ceil_n)
        vel = max(24, min(127, int(base_vel)))

        # Rows 1..4: Clean bass + melody variations similar to Row 1
        if v in (0, 1):  # 1: ROW1 BASE / 2: ROW2 ALT (harmonious single notes, audible bass)
            return [(0.0, root_m, vel, 0.0)]
        if v == 2:       # 3: OCT MEL (audible bass + octave lift / singing melody octave double)
            hi = root_m + 12 if root_m + 12 <= (72 if is_bass else 94) else root_m
            if hi == root_m:
                return [(0.0, root_m, vel, 0.0)]
            return [(0.0, root_m, int(vel * 0.88), 0.0), (0.0, hi, int(vel * (0.64 if is_bass else 0.72)), 0.0)]
        if v == 3:       # 4: 5TH MEL (open consonant 5th harmony — crisp, warm, never muddy)
            return [(0.0, root_m, int(vel * 0.84), 0.0), (0.0, n5, int(vel * (0.52 if is_bass else 0.62)), 0.0)]

        # Rows 5..8: More complex, strictly harmonious & melodious (bass stays crisp >= D2)
        if v == 4:       # 5: SHIMMER (flowing ascending diatonic strum)
            if is_bass:
                hi = min(72, root_m + 12)
                return [
                    (0.00, root_m, int(vel * 0.90), 0.0),
                    (0.045, n5, int(vel * 0.64), 0.0),
                    (0.090, hi, int(vel * 0.58), 0.0),
                ]
            return [
                (0.00, root_m, int(vel * 0.88), 0.0),
                (0.036, n3, int(vel * 0.76), 0.0),
                (0.072, n5, int(vel * 0.72), 0.0),
                (0.108, min(94, root_m + 12), int(vel * 0.66), 0.0),
            ]
        if v == 5:       # 6: MAJ7 PAD (warm open diatonic 7th/9th chord bloom)
            if is_bass:
                hi = min(74, root_m + 12)
                return [
                    (0.0, root_m, int(vel * 0.88), 0.0),
                    (0.0, n5, int(vel * 0.58), 0.0),
                    (0.0, hi, int(vel * 0.54), 0.0),
                ]
            return [
                (0.0, root_m, int(vel * 0.82), 0.0),
                (0.0, n3, int(vel * 0.68), 0.0),
                (0.0, n5, int(vel * 0.70), 0.0),
                (0.0, n7, int(vel * 0.56), 0.0),
            ]
        if v == 6:       # 7: CASCADE (graceful melodic 4-note phrase / bouncy bass motif)
            if is_bass:
                hi = min(74, root_m + 12)
                return [
                    (0.00, root_m, int(vel * 0.92), 0.16),
                    (0.12, hi, int(vel * 0.72), 0.18),
                    (0.24, n5, int(vel * 0.66), 0.0),
                ]
            return [
                (0.00, root_m, int(vel * 0.80), 0.18),
                (0.085, n5, int(vel * 0.78), 0.18),
                (0.170, n3, int(vel * 0.82), 0.18),
                (0.255, n7, int(vel * 0.88), 0.0),
            ]
        # v == 7: 8: HARMONY (lush harp-like open voicing: root, 5th, 9th, 7th)
        if is_bass:
            hi = min(74, root_m + 12)
            t10 = sc_step(root_m + 12, 2, 50, 79)
            return [
                (0.00, root_m, int(vel * 0.90), 0.0),
                (0.04, hi, int(vel * 0.68), 0.0),
                (0.08, t10, int(vel * 0.56), 0.0),
            ]
        return [
            (0.00, root_m, int(vel * 0.84), 0.0),
            (0.040, n5, int(vel * 0.74), 0.0),
            (0.080, n9, int(vel * 0.64), 0.0),
            (0.120, n7, int(vel * 0.68), 0.0),
        ]

    def _rec_loop_steps(self):
        bi = max(0, min(len(REC_BAR_OPTS) - 1, int(self.ui.get("rec_bars", 1))))
        return float(REC_BAR_OPTS[bi] * 16)

    def _bank_name_for(self, bid):
        bid = str(bid).upper()
        for bobj in self.banks:
            if str(bobj.get("id", "")).upper() == bid:
                return str(bobj.get("name", bid))
        return bid

    def _sync_drum_ui_from_voice(self):
        dp = self.drum_params[self.sel_drum & 7]
        self.ui["drum_tune"] = dp["tune"]
        self.ui["drum_decay"] = dp["decay"]
        self.ui["drum_tone"] = dp["tone"]
        self.ui["drum_level"] = dp["level"]
        self.ui["euc_hits"] = int(dp.get("euc_hits", 0))
        self.ui["euc_rot"] = int(dp.get("euc_rot", 0))
        self.ui["drum_prob"] = float(dp.get("prob", 100.0))
        self.ui["drum_retrig"] = int(dp.get("retrig", 1))
        self.ui["drum_nudge"] = float(dp.get("nudge", 0.0))
        self.ui["drum_cond"] = int(dp.get("cond", 0))

    def _push_drum_voice_params(self, voice=None):
        vs = range(8) if voice is None else [voice & 7]
        for v in vs:
            dp = self.drum_params[v]
            if hasattr(self.lib, "mp_set_drum_voice_param"):
                self.lib.mp_set_drum_voice_param(v, 0, ctypes.c_float(float(dp["tune"])))
                self.lib.mp_set_drum_voice_param(v, 1, ctypes.c_float(float(dp["decay"])))
                self.lib.mp_set_drum_voice_param(v, 2, ctypes.c_float(float(dp["tone"])))
                self.lib.mp_set_drum_voice_param(v, 3, ctypes.c_float(float(dp["level"])))
            if hasattr(self.lib, "mp_set_drum_fx"):
                self.lib.mp_set_drum_fx(
                    v,
                    int(round(dp.get("prob", 100.0))),
                    int(dp.get("retrig", 1)),
                    int(round(dp.get("nudge", 0.0))),
                    int(dp.get("cond", 0)),
                )

    def _clear_drum_step_fx(self, voice=None, step=None):
        if voice is None:
            for v in range(8):
                self.drum_step_fx[v].clear()
            if hasattr(self.lib, "mp_clear_drum_step_fx"):
                self.lib.mp_clear_drum_step_fx(-1, -1)
        elif step is None:
            v = voice & 7
            self.drum_step_fx[v].clear()
            if hasattr(self.lib, "mp_clear_drum_step_fx"):
                self.lib.mp_clear_drum_step_fx(v, -1)
        else:
            v = voice & 7
            si = int(step)
            self.drum_step_fx[v].pop(si, None)
            if hasattr(self.lib, "mp_clear_drum_step_fx"):
                self.lib.mp_clear_drum_step_fx(v, si)

    def _push_all_drum_step_fx(self):
        if not hasattr(self.lib, "mp_set_drum_step_fx"):
            return
        field_map = {"prob": 0, "retrig": 1, "nudge": 2, "cond": 3}
        for v in range(8):
            for st_idx, fdict in self.drum_step_fx[v].items():
                for fk, fv in fdict.items():
                    if fk in field_map:
                        self.lib.mp_set_drum_step_fx(v, int(st_idx), field_map[fk], int(round(fv)))

    def _sync_extra_dsp(self):
        self.set_param(P_VOICE_MODE, int(self.ui["voice_mode"]) % 3)
        self.set_param(P_GLIDE, float(self.ui["glide"]))
        self.set_param(P_AT_DEST, int(self.ui["at_dest"]) % 6)
        self.set_param(P_POLY_MAX, int(self.ui["poly"]))
        self.set_param(P_PROG_LVL, float(self.ui["prog_lvl"]))
        self.set_param(P_ARP_LVL, float(self.ui["arp_lvl"]))
        self.set_param(P_OSC_BAL, float(self.ui["osc_bal"]))
        self.set_param(P_OSC2_SEMI, float(self.ui["osc2_semi"]))
        self.set_param(P_SPREAD, float(self.ui["spread"]))
        # v9 FX & Master Stage
        self.set_param(P_SHIMMER, float(self.ui["shimmer"]))
        self.set_param(P_CLOUD, float(self.ui["cloud"]))
        self.set_param(P_FEEDBACK, float(self.ui["feedback"]))
        self.set_param(P_SPACE_ERA, float(int(self.ui["space_era"]) % len(SPACE_ERAS)))
        self.set_param(P_SAT_MODE, float(int(self.ui["sat_mode"]) & 3))
        self.set_param(P_GATE_SHAPE, float(int(self.ui["gate_shape"]) % len(GATE_SHAPES)))
        self.set_param(P_GATE_DEPTH, float(self.ui["gate_depth"]))
        self.set_param(P_GATE_SMOOTH, float(self.ui["gate_smooth"]))
        self.set_param(P_GATE_RATE, float(int(self.ui["gate_rate"]) & 7))
        self.set_param(P_TILT, float(self.ui["tilt"]))
        self.set_param(P_WIDTH, float(self.ui["width"]))
        self.set_param(P_PUNCH, float(self.ui["punch"]))
        # v9 Synth & Filter extensions
        self.set_param(P_SUB_WAVE, float(int(self.ui["sub_wave"]) % 3))
        self.set_param(P_RING_MOD, float(self.ui["ring_mod"]))
        self.set_param(P_OSC_SYNC, float(1 if self.ui["osc_sync"] else 0))
        self.set_param(P_FM_AMT, float(self.ui["fm_amt"]))
        self.set_param(P_UNI_PAN, float(self.ui["uni_pan"]))
        self.set_param(P_F_BALANCE, float(self.ui["f_balance"]))
        self.set_param(P_F_KEYFOLLOW, float(self.ui["f_keyfollow"]))
        self.set_param(P_F2_ENV, float(self.ui["f2_env"]))
        self.set_param(P_VEL_SENS, float(self.ui["vel_sens"]))
        # v9 4-LFO matrix & Swarm
        self.set_param(P_LFO1_WAVE, float(int(self.ui["lfo_wave"]) % len(LFO_WAVES)))
        self.set_param(P_LFO1_TARGET, float(int(self.ui["lfo_target"]) % len(LFO_TARGETS)))
        self.set_param(P_LFO2_RATE, float(self.ui["lfo2_rate"]))
        self.set_param(P_LFO2_DEPTH, float(self.ui["lfo2_depth"]))
        self.set_param(P_LFO2_WAVE, float(int(self.ui["lfo2_wave"]) % len(LFO_WAVES)))
        self.set_param(P_LFO2_TARGET, float(int(self.ui["lfo2_target"]) % len(LFO_TARGETS)))
        self.set_param(P_LFO3_RATE, float(self.ui["lfo3_rate"]))
        self.set_param(P_LFO3_DEPTH, float(self.ui["lfo3_depth"]))
        self.set_param(P_LFO3_WAVE, float(int(self.ui["lfo3_wave"]) % len(LFO_WAVES)))
        self.set_param(P_LFO3_TARGET, float(int(self.ui["lfo3_target"]) % len(LFO_TARGETS)))
        self.set_param(P_LFO4_RATE, float(self.ui["lfo4_rate"]))
        self.set_param(P_LFO4_DEPTH, float(self.ui["lfo4_depth"]))
        self.set_param(P_LFO4_WAVE, float(int(self.ui["lfo4_wave"]) % len(LFO_WAVES)))
        self.set_param(P_LFO4_TARGET, float(int(self.ui["lfo4_target"]) % len(LFO_TARGETS)))
        self.set_param(P_SWARM_DEPTH, float(self.ui["swarm_depth"]))
        self.set_param(P_SWARM_RATE, float(self.ui["swarm_rate"]))
        # v9 Drums / Swing / Sidechain / Drum Bus
        self.set_param(P_SWING, float(self.ui["swing"]))
        self.set_param(P_HUMANIZE, float(self.ui.get("humanize", 0.0)))
        self.set_param(P_DRM_LOOP, float(int(self.ui.get("drm_loop", 3)) & 3))
        self.set_param(P_AUTO_FILL, float(int(self.ui.get("auto_fill", 0)) & 3))
        self.set_param(P_PAN_MODE, float(int(self.ui.get("pan_mode", 0)) % 3))
        self.set_param(P_LIM_MODE, float(int(self.ui.get("lim_mode", 0)) % 3))
        self.set_param(P_MASTER_TUNE, float(self.ui.get("master_tune", 0)))
        self.set_param(P_PITCH_BEND, float(self.pitch_bend))
        self.set_param(P_MOD_WHEEL, float(self.mod_wheel))
        self.set_param(P_MOD_DEST, float(int(self.ui.get("mod_dest", 0)) & 7))
        self.set_param(P_PERF_FX, float(int(self.perform_fx)))
        self.set_param(P_DUCK_AMT, float(self.ui["duck_amt"]))
        self.set_param(P_DUCK_SRC, float(int(self.ui["duck_src"]) & 3))
        self.set_param(P_DUCK_REL, float(self.ui["duck_rel"]))
        self.set_param(P_DRM_BUS, float(int(self.ui["drm_bus"]) & 3))
        # v17: Independent per-track FX sends + ARP/PROG voice overrides
        self.set_param(P_SYNTH_FX_SEND, float(self.ui.get("synth_fx_send", 100.0)))
        self.set_param(P_ARP_FX_SEND, float(self.ui.get("arp_fx_send", 60.0)))
        self.set_param(P_PROG_FX_SEND, float(self.ui.get("prog_fx_send", 40.0)))
        self.set_param(P_ARP_VOICE, float(int(self.ui.get("arp_voice", -1))))
        self.set_param(P_ARP_CUTOFF, float(self.ui.get("arp_cutoff", 50.0)))
        self.set_param(P_ARP_DECAY, float(self.ui.get("arp_decay", 50.0)))
        self.set_param(P_PROG_VOICE, float(int(self.ui.get("prog_voice", -1))))
        self.set_param(P_PROG_CUTOFF, float(self.ui.get("prog_cutoff", 50.0)))
        self.set_param(P_PROG_DECAY, float(self.ui.get("prog_decay", 50.0)))
        # Sync full independent Arp/Prog preset parameter banks when restored from Lock/Undo
        for _tname, _tnum in (("arp", 1), ("prog", 2)):
            _tpi = int(self.ui.get(f"{_tname}_preset", -1))
            if _tpi >= 0 and self.presets and hasattr(self.lib, "mp_set_track_preset_params"):
                _arr = self._ideas_preset_to_params(_tpi % len(self.presets))
                self.lib.mp_set_track_preset_params(_tnum, _arr, 111)
            elif _tpi < 0 and hasattr(self.lib, "mp_clear_track_preset"):
                self.lib.mp_clear_track_preset(_tnum)
        # v18: Independent per-track Delay send, Reverb send, and Drive
        self.set_param(P_SYNTH_DLY_SEND, float(self.ui.get("synth_dly_send", 80.0)))
        self.set_param(P_ARP_DLY_SEND, float(self.ui.get("arp_dly_send", 100.0)))
        self.set_param(P_PROG_DLY_SEND, float(self.ui.get("prog_dly_send", 25.0)))
        self.set_param(P_SYNTH_REV_SEND, float(self.ui.get("synth_rev_send", 75.0)))
        self.set_param(P_ARP_REV_SEND, float(self.ui.get("arp_rev_send", 45.0)))
        self.set_param(P_PROG_REV_SEND, float(self.ui.get("prog_rev_send", 100.0)))
        self.set_param(P_SYNTH_DRIVE, float(self.ui.get("synth_drive", 0.0)))
        self.set_param(P_ARP_DRIVE, float(self.ui.get("arp_drive", 0.0)))
        self.set_param(P_PROG_DRIVE, float(self.ui.get("prog_drive", 0.0)))
        self._push_drum_voice_params()
        self.apply_master_gain()

    def _push_undo(self):
        snap = self.capture_snapshot()
        self.undo_stack.append(snap)
        if len(self.undo_stack) > 16:
            self.undo_stack = self.undo_stack[-16:]
        self.redo_stack.clear()

    def undo_action(self):
        if not self.undo_stack:
            self.show_hud("NOTHING TO UNDO", 0.9)
            return False
        self.redo_stack.append(self.capture_snapshot())
        if len(self.redo_stack) > 16:
            self.redo_stack = self.redo_stack[-16:]
        snap = self.undo_stack.pop()
        self.restore_snapshot(snap, keep_latch=True)
        self.show_hud(f"UNDO ({len(self.undo_stack)} LEFT)", 1.0)
        return True

    def redo_action(self):
        if not self.redo_stack:
            self.show_hud("NOTHING TO REDO", 0.9)
            return False
        self.undo_stack.append(self.capture_snapshot())
        if len(self.undo_stack) > 16:
            self.undo_stack = self.undo_stack[-16:]
        snap = self.redo_stack.pop()
        self.restore_snapshot(snap, keep_latch=True)
        self.show_hud(f"REDO ({len(self.redo_stack)} LEFT)", 1.0)
        return True

    def _push_page(self, pg):
        if self.page and self.page != pg:
            if not self.page_stack or self.page_stack[-1] != self.page:
                self.page_stack.append(self.page)
                if len(self.page_stack) > 8:
                    self.page_stack = self.page_stack[-8:]

    def _pop_page(self, fallback="HOME"):
        while self.page_stack:
            p = self.page_stack.pop()
            if p and p != self.page:
                return p
        return fallback

    def _erase_group(self, t_idx):
        self._push_undo()
        t_idx = int(t_idx) & 3
        if t_idx == 0:
            self.rec_events.clear()
            self.rec_active_notes.clear()
            self.show_hud("ERASED: SYNTH LOOP", 1.1)
        elif t_idx == 1:
            self.latch_notes.clear()
            self.latch_clear_next = False
            self.arp_latch_oct_shift = 0
            self.ui["arp_on"] = 0
            self.ui["arp_latch"] = 0
            self._stop_arp_note()
            self.show_hud("ERASED: ARP & LATCH", 1.1)
        elif t_idx == 2:
            self.ui["prog_style"] = 0
            self._stop_prog_notes()
            self.prog_last_bar = -1
            self.show_hud("ERASED: PROG OFF", 1.1)
        else:
            for dv in range(8):
                for s_i in range(64):
                    self.lib.mp_set_drum_step(dv, s_i, 0)
                self._clear_drum_step_fx(dv)
            self.show_hud("ERASED: ALL DRUMS (4 BAR)", 1.2)

    def _apply_track_preset(self, track, pr_idx):
        """Independently assign any ROM preset (FULL synth parameter bank!) to ARP (1) or PROG (2)."""
        p_key = f"{track}_preset"
        v_key = f"{track}_voice"
        c_key = f"{track}_cutoff"
        d_key = f"{track}_decay"
        tnum = 1 if track == "arp" else 2
        pid_v = P_ARP_VOICE if track == "arp" else P_PROG_VOICE
        pid_c = P_ARP_CUTOFF if track == "arp" else P_PROG_CUTOFF
        pid_d = P_ARP_DECAY if track == "arp" else P_PROG_DECAY
        if pr_idx < 0 or not self.presets:
            self.ui[p_key] = -1
            self.ui[v_key] = -1
            self.ui[c_key] = 50.0
            self.ui[d_key] = 50.0
            self.set_param(pid_v, -1.0)
            self.set_param(pid_c, 50.0)
            self.set_param(pid_d, 50.0)
            if hasattr(self.lib, "mp_clear_track_preset"):
                self.lib.mp_clear_track_preset(tnum)
            self.show_hud(f"{track.upper()}: SAME AS SYNTH", 1.0)
            return
        pr_idx = int(pr_idx) % len(self.presets)
        p = self.presets[pr_idx]
        self.ui[p_key] = pr_idx
        ow = int(p.get("oscWave", 0)) % max(1, len(self.engines))
        # Load ALL 43 preset synth params into that track's independent DSP bank,
        # and keep Mixer 3/3 cutoff/decay trim centered at 50% (1.0x neutral) so the preset sounds faithful!
        arr = self._ideas_preset_to_params(pr_idx)
        if hasattr(self.lib, "mp_set_track_preset_params"):
            self.lib.mp_set_track_preset_params(tnum, arr, 111)
        self.ui[v_key] = ow
        self.ui[c_key] = 50.0
        self.ui[d_key] = 50.0
        self.set_param(pid_v, float(ow))
        self.set_param(pid_c, 50.0)
        self.set_param(pid_d, 50.0)
        self.show_hud(f"{track.upper()}: {str(p.get('name', 'PRESET'))[:16]}", 1.1)

    def _stop_autojam_mel_note(self):
        if self.autojam_mel_note is not None:
            self.lib.mp_note_track(int(self.autojam_mel_note), 0, 0)
            self.autojam_mel_note = None

    def _build_autojam_motif(self):
        rng = self.arp_rng
        root = 60 + (int(self.ui.get("root", 0)) % 12)
        sc_idx = int(self.ui.get("scale", 2)) % 12
        sc = OG_SCALES[sc_idx - 1] if sc_idx > 0 else [0, 2, 3, 5, 7, 8, 10]
        length = rng.choice((4, 6, 8))
        pool = [root + s for s in sc] + [root + 12 + s for s in sc[:5]]
        motif = []
        idx = rng.randrange(min(4, len(pool)))
        for _ in range(length):
            if rng.random() < 0.22:
                motif.append(None)  # musical rest / breathing space
            else:
                step = rng.choice((-2, -1, 1, 1, 2, 0))
                idx = max(0, min(len(pool) - 1, idx + step))
                motif.append(pool[idx])
        if all(x is None for x in motif):
            motif[0] = pool[0]
        self.autojam_motif = motif
        self.autojam_motif_step = 0

    def _apply_autojam_scene(self, s_idx, silent=False):
        s_idx = int(s_idx) % len(AUTOJAM_SCENES)
        self.autojam_scene = s_idx
        name, en, dn, ev, sp, hm, mv, gl, vs, p_id, scale_id = AUTOJAM_SCENES[s_idx]
        self.autojam_knobs["style"] = float(s_idx)
        self.autojam_knobs["energy"] = float(en)
        self.autojam_knobs["density"] = float(dn)
        self.autojam_knobs["movement"] = float(mv)
        self.autojam_knobs["evolve"] = float(ev)
        self.autojam_knobs["space"] = float(sp)
        self.autojam_knobs["harmony"] = float(hm)
        self.autojam_knobs["glitch"] = float(gl)
        self.autojam_knobs["vis"] = float(vs)
        self.autojam_knobs["drums"] = 0.0
        # Keep legacy mirrors synchronized for any callers
        self.autojam_knobs["prog_key"] = 0.0
        self.autojam_knobs["melody"] = float(max(20.0, min(95.0, en * 0.6 + hm * 0.4)))
        self.autojam_knobs["mutate"] = float(ev)
        self.autojam_knobs["feel"] = float(max(25.0, min(95.0, mv)))
        self.autojam_knobs["mood"] = float(hm)
        self.ui["scale"] = int(scale_id) % len(SCALE_NAMES)
        self.vis_intens = int(max(20, min(100, vs)))
        self.vis_chaos = int(max(12, min(85, 16 + gl * 0.65)))
        self.pendulum_prev_signs = [1] * 21
        self.vis_trig_state = [0] * 64
        self.vis_trig_prev = [0.0] * 64
        self.vis_trig_primed = False
        self.aj_sim_t = 0.0
        self.aj_last_t = None
        self.aj_last_scene = int(s_idx) & 15
        self._build_autojam_motif()
        self.autojam_next_t = 0.0
        if not silent:
            self.show_hud(f"VIS {s_idx + 1}: {name[:14]}", 1.1)

    def _cancel_browser_preview(self):
        """v20: Leaving preset browser without clicking 4D encoder reverts to committed sound."""
        if self.browser_open:
            self.browser_open = False
            if self.committed_snap is not None:
                snap = self.committed_snap
                self.committed_snap = None
                self.preset_idx = int(self.committed_preset_idx)
                try:
                    self.restore_snapshot(snap, keep_latch=True)
                except Exception as e:
                    self.log(f"browser revert err: {e}")
                self.show_hud("PREVIEW CANCELLED", 0.9)

    def _curate_autojam_presets(self, rng):
        """v19: Pick complementary SYNTH/ARP/PROG voices so Auto-Jam sounds rich & distinct."""
        if not self.presets:
            return
        arp_pool = [i for i, p in enumerate(self.presets) if p.get("category") in ("PLUCK", "KEYS", "SYNC")]
        pad_pool = [i for i, p in enumerate(self.presets) if p.get("category") in ("PAD", "ATMOS", "CHORD")]
        if arp_pool:
            self._apply_track_preset("arp", rng.choice(arp_pool))
        if pad_pool:
            self._apply_track_preset("prog", rng.choice(pad_pool))

    def _stop_autojam_voices(self):
        self._stop_autojam_mel_note()
        for _, m in self.autojam_chord_ring:
            self.lib.mp_note_track(int(m), 0, 2)
        self.autojam_chord_ring.clear()
        self.autojam_strum_q.clear()

    def enter_autojam(self):
        self._push_undo()
        self.autojam_prev_page = self.page
        # Save synth shaping params so Pad Mode can sculpt cleanly without altering saved patch
        self.autojam_saved_preset = int(self.preset_idx)
        self.autojam_saved_params = {
            pid: float(self.params.get(pid, 0.0))
            for pid in (
                P_F1_CUTOFF, P_F1_RES, P_F1_TYPE, P_ATK, P_DEC, P_SUS, P_REL,
                P_REVERB, P_DELAY_MIX, P_DELAY_TIME, P_SHIMMER, P_CLOUD, P_FEEDBACK, P_SPREAD,
                P_GATE_SHAPE, P_SYNTH_LVL,
            )
        }
        # Always fully stop ALL playheads on entering Pad Mode to prevent abrupt unmute bursts
        if self.ideas_mode:
            self.exit_ideas(msg=None)
        if self.sample_mode:
            self.exit_sample(msg=None)
        self.stop_transport(skip_mode_exit=True)
        if hasattr(self.lib, "mp_panic"):
            self.lib.mp_panic()
        self.autojam_saved_mute_mask = int(self.mute_mask)
        self.mute_mask = 0x0F
        if hasattr(self.lib, "mp_set_track_mute"):
            self.lib.mp_set_track_mute(0x06 | (self.mute_mask & 8))
        self.autojam_mode = True
        self.mixer_open = False
        self.browser_open = False
        self.kb_mode = False
        self.chord_mode = False
        self.notes_mode = False
        self.perform_mode = False
        self.perform_fx = 0
        self.perform_held_pads.clear()
        self.set_param(P_PERF_FX, 0.0)
        self.set_param(P_GATE_SHAPE, 0.0)
        self.chain_holding = False
        self.held_notes.clear()
        self.latch_notes.clear()
        self.rec_playing_offs.clear()
        self.notes_sched_q.clear()
        self._release_pad_synth_notes()
        self._stop_autojam_voices()
        self._stop_prog_notes()
        self._stop_arp_note()
        self.ui["prog_style"] = 0
        self.ui["arp_on"] = 0
        self.ui["arp_latch"] = 0
        self.ui["gate_shape"] = 0
        self._aj_last_pushed = {}
        self._apply_autojam_scene(self.autojam_scene, silent=True)
        now = time.monotonic()
        self.autojam_bar_start = now
        self.autojam_next_t = 0.0
        self.autojam_next_mel_t = now + 0.14
        self.autojam_next_chord_t = now
        self.autojam_chord_step = 0
        self.show_hud("PAD MODE ON (PRESS PLAY)", 1.3)

    def exit_autojam(self, to_page=None, msg="PAD MODE OFF"):
        # Always fully stop ALL playheads & kill voices before unmuting normal tracks!
        self.stop_transport(skip_mode_exit=True)
        self._stop_autojam_voices()
        if hasattr(self.lib, "mp_panic"):
            self.lib.mp_panic()
        if self.autojam_saved_params is not None and int(self.preset_idx) == int(self.autojam_saved_preset):
            for pid, pval in self.autojam_saved_params.items():
                self.set_param(pid, pval)
            self.ui["shimmer"] = float(self.autojam_saved_params.get(P_SHIMMER, self.ui.get("shimmer", 35.0)))
            self.ui["cloud"] = float(self.autojam_saved_params.get(P_CLOUD, self.ui.get("cloud", 28.0)))
            self.ui["feedback"] = float(self.autojam_saved_params.get(P_FEEDBACK, self.ui.get("feedback", 45.0)))
            self.ui["spread"] = float(self.autojam_saved_params.get(P_SPREAD, self.ui.get("spread", 45.0)))
            self.ui["gate_shape"] = int(self.autojam_saved_params.get(P_GATE_SHAPE, 0.0))
        self.autojam_saved_params = None
        self._aj_last_pushed = {}
        if self.autojam_saved_mute_mask is not None:
            self.mute_mask = int(self.autojam_saved_mute_mask)
            self.autojam_saved_mute_mask = None
            if hasattr(self.lib, "mp_set_track_mute"):
                self.lib.mp_set_track_mute(self.mute_mask)
        self.autojam_mode = False
        self.autojam_stems = [0.0, 0.0, 0.0, 0.0]
        self.page = to_page if to_page else (self.autojam_prev_page if self.autojam_prev_page else "HOME")
        if msg:
            self.show_hud(msg, 1.0)

    def freeze_autojam(self):
        self._push_undo()
        self.exit_autojam(to_page="SEQ", msg="EXIT > SEQ")

    def randomize_autojam_knobs(self):
        """Randomize Pad Mode preset + knob settings EXCEPT speed ('energy')."""
        keep_speed = float(self.autojam_knobs.get("energy", 44.0))
        pname = None
        if self.presets:
            rng = random.Random()
            p_idx = rng.randrange(len(self.presets))
            self.apply_preset(p_idx, silent=True)
            pname = str(self.presets[self.preset_idx].get("name", "SYNTH"))[:12]
        dn = round(random.uniform(18.0, 92.0), 1)
        mv = round(random.uniform(22.0, 96.0), 1)
        ev = round(random.uniform(20.0, 95.0), 1)
        sp = round(random.uniform(25.0, 98.0), 1)
        hm = round(random.uniform(15.0, 96.0), 1)
        gl = round(random.uniform(8.0, 88.0), 1)
        vs = round(random.uniform(28.0, 98.0), 1)
        self.autojam_knobs["energy"] = keep_speed  # explicitly preserve speed
        self.autojam_knobs["density"] = dn
        self.autojam_knobs["movement"] = mv
        self.autojam_knobs["evolve"] = ev
        self.autojam_knobs["space"] = sp
        self.autojam_knobs["harmony"] = hm
        self.autojam_knobs["glitch"] = gl
        self.autojam_knobs["vis"] = vs
        self.autojam_knobs["melody"] = max(0.0, min(100.0, keep_speed * 0.65 + hm * 0.35))
        self.autojam_knobs["mutate"] = ev
        self.autojam_knobs["mood"] = hm
        self.autojam_knobs["feel"] = max(15.0, min(100.0, mv * 0.6 + (100.0 - gl) * 0.4))
        self._aj_last_pushed = {}
        self.show_hud(f"PAD RND: {pname}" if pname else "PAD RANDOM (SPEED KEPT)", 1.0)

    # ==================== STANDALONE SAMPLE MODE (SAMPLING / GROUP G) ====================
    def enter_sample(self):
        if self.autojam_mode:
            self.exit_autojam(msg=None)
        if self.ideas_mode:
            self.exit_ideas(msg=None)
        self.stop_transport(skip_mode_exit=True)
        if hasattr(self.lib, "mp_panic"):
            self.lib.mp_panic()
        self.sample_prev_page = self.page if self.page != "SAMPLE" else "HOME"
        self.sample_saved_mute_mask = int(self.mute_mask)
        # Mute A/B/C in standalone Sample Mode; optional Group D drums start OFF until toggled
        self.sample_drums_on = False
        self.mute_mask = 0x0F
        if hasattr(self.lib, "mp_set_track_mute"):
            self.lib.mp_set_track_mute(0x0F)
        self.sample_mode = True
        self.sample_sub = 0
        self.mixer_open = False
        self.browser_open = False
        self.kb_mode = False
        self.chord_mode = False
        self.notes_mode = False
        self.perform_mode = False
        self._scan_ni_sd_plugins(quiet=True)
        self._scan_samples_dir(quiet=True)
        self.show_hud("SAMPLE MODE (TOP 1-4: TAB)", 1.2)

    def _scan_ni_sd_plugins(self, quiet=False):
        """Scan mounted Maschine+ SD card paths for real native NI plugin files/folders."""
        roots = (
            "/sdcard/Native Instruments",
            "/mnt/sdcard/Native Instruments",
            "/media/sdcard/Native Instruments",
            "/data/ni",
            "/root/Native Instruments",
            os.path.expanduser("~/Native Instruments"),
        )
        exts = (".nksf", ".vst3", ".so", ".ens", ".fx", ".mxgrp", ".mxsnd")
        found = []
        seen = set()
        used_root = None
        for root in roots:
            if not os.path.isdir(root):
                continue
            if used_root is None:
                used_root = root
            try:
                for dirpath, dirnames, filenames in os.walk(root):
                    depth = os.path.relpath(dirpath, root).count(os.sep)
                    if depth >= 3:
                        dirnames[:] = []
                    for fn in sorted(filenames):
                        low = fn.lower()
                        if low.endswith(exts):
                            stem = os.path.splitext(fn)[0]
                            key = stem.lower()
                            if key not in seen:
                                seen.add(key)
                                found.append((stem[:15], os.path.join(dirpath, fn)))
                                if len(found) >= 16:
                                    break
                    if len(found) >= 16:
                        break
                    # Also capture top-level plugin folders when no matching files found yet
                    if depth == 0:
                        for dn in sorted(dirnames):
                            if not dn.startswith(".") and dn.lower() not in seen:
                                seen.add(dn.lower())
                                found.append((dn[:15], os.path.join(dirpath, dn)))
                                if len(found) >= 16:
                                    break
                if found:
                    used_root = root
                    break
            except Exception:
                continue
        self.sample_plugins = found[:16]
        if self.sample_plugin_sel >= len(self.sample_plugins):
            self.sample_plugin_sel = 0
        if self.sample_plugins:
            self.sample_scan_path = f"{len(self.sample_plugins)} FOUND IN {os.path.basename(used_root or 'SD')}"
        elif used_root:
            self.sample_scan_path = f"EMPTY: {used_root[:38]}"
        else:
            self.sample_scan_path = "NO SD NI DIR MOUNTED"
        if not quiet:
            self.show_hud(f"SD SCAN: {len(self.sample_plugins)} FOUND", 1.0)

    def _scan_samples_dir(self, target_dir=None, quiet=False):
        """Scan fixed ./Samples/ folder (nested subfolders supported, up to 16 active pad entries)."""
        root = os.path.abspath(self.sample_root_dir)
        cur = os.path.abspath(target_dir if target_dir else self.sample_cur_path)
        if not cur.startswith(root):
            cur = root
        self.sample_cur_path = cur
        entries = []
        if cur != root:
            entries.append(("..", os.path.dirname(cur), True))
        if os.path.isdir(cur):
            try:
                names = sorted(os.listdir(cur), key=lambda s: s.lower())
                dirs = [nm for nm in names if not nm.startswith(".") and os.path.isdir(os.path.join(cur, nm))]
                wavs = [nm for nm in names if not nm.startswith(".") and nm.lower().endswith(".wav") and os.path.isfile(os.path.join(cur, nm))]
                for dn in dirs:
                    if len(entries) >= 16:
                        break
                    entries.append((dn[:15], os.path.join(cur, dn), True))
                for wn in wavs:
                    if len(entries) >= 16:
                        break
                    stem = os.path.splitext(wn)[0]
                    entries.append((stem[:15], os.path.join(cur, wn), False))
            except Exception:
                pass
        self.sample_dir_entries = entries[:16]
        if self.sample_browser_cur >= max(1, len(self.sample_dir_entries)):
            self.sample_browser_cur = 0
        if not quiet:
            rel = os.path.relpath(cur, root)
            lbl = "Samples/" if rel == "." else f"Samples/{rel}"
            self.show_hud(f"{lbl[:16]} ({len(self.sample_dir_entries)})", 0.9)

    def _sample_norm_param(self, pid, val):
        _, lo, hi, _, _ = SAMPLE_PARAM_DEFS[pid & 15]
        if hi <= lo:
            return 0.0
        return max(0.0, min(1.0, (float(val) - lo) / (hi - lo)))

    def _sample_fmt_param(self, pid, val):
        pid = pid & 15
        v = float(val)
        if pid == 0:
            return f"{v:+.0f}ST"
        if pid == 3:
            hz = int(90.0 * (200.0 ** max(0.0, min(1.0, v))))
            return f"{hz/1000.0:.1f}k" if hz >= 1000 else f"{hz}Hz"
        if pid == 5:
            if abs(v - 0.5) < 0.03:
                return "C"
            return f"L{int((0.5 - v) * 200)}" if v < 0.5 else f"R{int((v - 0.5) * 200)}"
        if pid == 7:
            return SAMPLE_COND_LABELS[max(0, min(6, int(round(v))))]
        if pid == 8:
            ms = int(2.0 + v * v * 480.0)
            return f"{ms}ms"
        if pid == 15:
            return f"x{max(1, min(4, int(round(v))))}"
        return f"{int(round(max(0.0, min(1.0, v)) * 100.0))}%"

    def _sample_sync_knob_targets(self, slot_idx=None, step_idx=None, snap=False):
        ln = (self.sample_step_lane if slot_idx is None else int(slot_idx)) & 15
        slot = self.sample_slots[ln]
        pl = slot["plocks"].get(step_idx) if (step_idx is not None and 0 <= step_idx < 16) else None
        base_i = 8 if (self.sample_knob_bank & 1) else 0
        for i in range(8):
            pid = base_i + i
            v = pl[pid] if (pl and pid in pl) else slot["params"][pid]
            nrm = self._sample_norm_param(pid, v)
            self.sample_knob_target[i] = nrm
            if snap:
                self.sample_knob_disp[i] = nrm

    def _decode_wav_to_float(self, path):
        with wave.open(path, "rb") as wf:
            ch = wf.getnchannels()
            sw = wf.getsampwidth()
            sr = wf.getframerate()
            n_frames = wf.getnframes()
            if ch not in (1, 2) or sw not in (1, 2, 3, 4) or n_frames < 2:
                return None
            max_frames = 48000 * 8
            read_frames = min(n_frames, max_frames)
            raw = wf.readframes(read_frames)
        actual_frames = len(raw) // (ch * sw)
        if actual_frames < 2:
            return None
        total = actual_frames * ch
        buf = (ctypes.c_float * total)()
        if sw == 1:
            for i in range(total):
                buf[i] = (raw[i] - 128) / 128.0
        elif sw == 2:
            vals = struct.unpack(f"<{total}h", raw[:total * 2])
            inv = 1.0 / 32768.0
            for i in range(total):
                buf[i] = vals[i] * inv
        elif sw == 3:
            inv = 1.0 / 8388608.0
            for i in range(total):
                o = i * 3
                b0, b1, b2 = raw[o], raw[o + 1], raw[o + 2]
                v = b0 | (b1 << 8) | (b2 << 16)
                if v & 0x800000:
                    v -= 0x1000000
                buf[i] = v * inv
        else:
            vals = struct.unpack(f"<{total}i", raw[:total * 4])
            inv = 1.0 / 2147483648.0
            for i in range(total):
                buf[i] = vals[i] * inv
        return buf, actual_frames, ch, int(sr)

    def _sample_load_wav_to_slot(self, slot_idx, name, path, sync=False):
        ln = int(slot_idx) & 15
        slot = self.sample_slots[ln]
        slot["name"] = str(name)[:15]
        slot["path"] = str(path)
        def _worker():
            try:
                dec = self._decode_wav_to_float(path)
                if not dec:
                    self.show_hud("WAV LOAD FAILED", 1.0)
                    return
                buf, frames, ch, sr = dec
                if hasattr(self.lib, "mp_smp_load_wav"):
                    rc = self.lib.mp_smp_load_wav(ln, buf, int(frames), int(ch), ctypes.c_uint32(sr))
                    if rc > 0:
                        slot["loaded"] = True
                        self.show_hud(f"S{ln + 1:02d}: {slot['name'][:11]}", 0.9)
                    else:
                        self.show_hud("WAV DSP ERR", 0.9)
                else:
                    slot["loaded"] = True
            except Exception as exc:
                self.log(f"[SMP] wav load err: {exc}")
                self.show_hud("WAV READ ERR", 0.9)
        if sync:
            _worker()
        else:
            self.show_hud(f"LOADING S{ln + 1:02d}...", 0.6)
            threading.Thread(target=_worker, daemon=True).start()

    def _sample_effective_params(self, slot_idx, step_idx):
        slot = self.sample_slots[slot_idx & 15]
        pl = slot["plocks"].get(step_idx)
        arr = (ctypes.c_float * 16)()
        for i in range(16):
            arr[i] = float(pl[i]) if (pl and i in pl) else float(slot["params"][i])
        return arr

    def _sample_cond_pass(self, cond_val):
        c = max(0, min(6, int(round(cond_val))))
        if c == 0:
            return True
        if c == 1:
            return random.random() < 0.75
        if c == 2:
            return random.random() < 0.50
        if c == 3:
            return random.random() < 0.25
        if c == 4:
            return (self.sample_loop_cnt % 2) == 0
        if c == 5:
            return (self.sample_loop_cnt % 2) == 1
        return (self.sample_loop_cnt % 4) == 0

    def _tick_sample_seq(self, now):
        # Smoothly animate the 8 virtual rotary knobs toward target values
        dt_a = max(0.0, min(0.08, now - self.sample_knob_last_anim))
        self.sample_knob_last_anim = now
        k_smooth = 1.0 - math.exp(-18.0 * dt_a)
        for i in range(8):
            self.sample_knob_disp[i] += (self.sample_knob_target[i] - self.sample_knob_disp[i]) * k_smooth

        if not (self.sample_mode and (self.sample_sub & 3) == 3 and self.playing):
            return
        # Fire scheduled ratchet repeats
        if self.sample_ratchet_q:
            keep_rq = []
            for fire_t, s_ln, s_vel, s_p16 in self.sample_ratchet_q:
                if now >= fire_t:
                    if hasattr(self.lib, "mp_smp_trigger"):
                        self.lib.mp_smp_trigger(s_ln, ctypes.c_float(s_vel), s_p16)
                else:
                    keep_rq.append((fire_t, s_ln, s_vel, s_p16))
            self.sample_ratchet_q = keep_rq

        plen = max(1, min(16, int(self.sample_len)))
        base_dur = 15.0 / max(40.0, float(self.bpm))
        swing_frac = (max(50, min(75, int(self.sample_swing))) - 50.0) / 50.0
        cur_s = int(self.sample_step_cur) % plen
        step_dur = base_dur * (1.0 + swing_frac if (cur_s & 1) == 0 else 1.0 - swing_frac)
        if self.sample_last_step_t <= 0.0:
            self.sample_last_step_t = now - step_dur
        if (now - self.sample_last_step_t) >= step_dur:
            self.sample_last_step_t += step_dur
            if (now - self.sample_last_step_t) > step_dur * 2.0:
                self.sample_last_step_t = now
            nxt_s = (cur_s + 1) % plen
            if nxt_s == 0:
                self.sample_loop_cnt += 1
            self.sample_step_cur = nxt_s
            fill_m = int(self.sample_autofill) & 3
            fill_hit = (
                (fill_m == 1 and (nxt_s & 3) == 3) or
                (fill_m == 2 and (nxt_s & 1) == 1) or
                (fill_m == 3)
            )
            active_ln = int(self.sample_step_lane) & 15
            for ln in range(16):
                slot = self.sample_slots[ln]
                if not slot["loaded"]:
                    continue
                on = bool((int(self.sample_step_bits[ln]) >> nxt_s) & 1)
                if not on and not (fill_hit and ln == active_ln):
                    continue
                p16 = self._sample_effective_params(ln, nxt_s)
                if not self._sample_cond_pass(p16[7]):
                    continue
                vel = 0.72 if (fill_hit and not on) else 0.94
                if hasattr(self.lib, "mp_smp_trigger"):
                    self.lib.mp_smp_trigger(ln, ctypes.c_float(vel), p16)
                rat = max(int(self.sample_ratchet), int(round(p16[15])))
                if rat > 1:
                    sub_d = base_dur / float(rat)
                    for ri in range(1, min(4, rat)):
                        self.sample_ratchet_q.append((now + sub_d * ri, ln, vel * (0.90 ** ri), p16))
                if ln == active_ln and self.sample_lock_step < 0:
                    self._sample_sync_knob_targets(ln, nxt_s, snap=False)

    def _sample_tweak_top_bar(self, step):
        s_dir = 1 if step > 0 else -1
        sel = int(self.sample_top_sel) % 5
        if sel == 0:
            self.bpm = round(max(60.0, min(200.0, float(self.bpm) + s_dir * 1.0)), 1)
            self.set_param(P_BPM, self.bpm)
            self.show_hud(f"TEMPO: {self.bpm:.0f} BPM", 0.75)
        elif sel == 1:
            self.sample_autofill = (int(self.sample_autofill) + s_dir) & 3
            self.show_hud(f"AUTO-FILL: {SAMPLE_FILL_LABELS[self.sample_autofill]}", 0.75)
        elif sel == 2:
            self.sample_ratchet = max(1, min(4, int(self.sample_ratchet) + s_dir))
            self.show_hud(f"RATCHET: x{self.sample_ratchet}", 0.75)
        elif sel == 3:
            self.sample_swing = max(50, min(75, int(self.sample_swing) + s_dir))
            self.show_hud(f"SWING: {self.sample_swing}%", 0.75)
        else:
            self.sample_len = max(1, min(16, int(self.sample_len) + s_dir))
            self.show_hud(f"LENGTH: {self.sample_len}", 0.75)

    def _sample_on_knob(self, knob, delta):
        ki = int(knob) & 7
        base_i = 8 if (self.sample_knob_bank & 1) else 0
        pid = base_i + ki
        label, lo, hi, _, step_sz = SAMPLE_PARAM_DEFS[pid]
        now = time.monotonic()
        idle = now - self.knob_time[ki]
        self.knob_time[ki] = now
        is_disc = pid in (0, 7, 15)
        if is_disc:
            if idle > 0.45:
                self.knob_rest[ki] = 0.0
            self.knob_rest[ki] += float(delta)
            det = 10.0 if pid == 0 else 14.0
            if abs(self.knob_rest[ki]) < det:
                return
            steps = 1 if self.knob_rest[ki] > 0 else -1
            self.knob_rest[ki] = 0.0
        else:
            if idle > 0.25:
                self.knob_rest[ki] = 0.0
            self.knob_rest[ki] += float(delta)
            steps = int(self.knob_rest[ki] / 4.0)
            if not steps:
                return
            self.knob_rest[ki] -= steps * 4.0

        ln = int(self.sample_step_lane) & 15
        slot = self.sample_slots[ln]
        lstep = int(self.sample_lock_step)
        if lstep >= 0:
            # Holding a step pad: write per-step p-lock without toggling off on release!
            self.sample_step_bits[ln] |= (1 << lstep)
            pl = slot["plocks"].setdefault(lstep, {})
            cur = float(pl.get(pid, slot["params"][pid]))
            nv = max(lo, min(hi, round(cur + steps * step_sz) if is_disc else (cur + steps * step_sz)))
            pl[pid] = nv
            self.sample_pad_plocked.add(lstep)
            nrm = self._sample_norm_param(pid, nv)
            self.sample_knob_target[ki] = nrm
            self.sample_knob_disp[ki] = nrm
            self.show_hud(f"P-LOCK S{lstep + 1:02d} {label}: {self._sample_fmt_param(pid, nv)}", 0.9)
        else:
            cur = float(slot["params"][pid])
            nv = max(lo, min(hi, round(cur + steps * step_sz) if is_disc else (cur + steps * step_sz)))
            slot["params"][pid] = nv
            nrm = self._sample_norm_param(pid, nv)
            self.sample_knob_target[ki] = nrm
            self.sample_knob_disp[ki] = nrm
            self.show_hud(f"S{ln + 1:02d} {label}: {self._sample_fmt_param(pid, nv)}", 0.75)

    def _toggle_drums_sync(self):
        """GROUP D + PLAY: Toggle drums in sync without stopping the main playhead."""
        if self.sample_mode:
            self.sample_drums_on = not self.sample_drums_on
            self.mute_mask = (self.mute_mask & ~8) | (0 if self.sample_drums_on else 8)
            if hasattr(self.lib, "mp_set_track_mute"):
                self.lib.mp_set_track_mute(0x07 | (self.mute_mask & 8))
            self.show_hud("DRUMS: ON (SYNC)" if self.sample_drums_on else "DRUMS: OFF (SYNC)", 0.95)
        elif self.ideas_mode:
            p_cur = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS])
            new_on = 0 if (p_cur.get("drums", 0) and not (self.mute_mask & 8)) else 1
            p_cur["drums"] = new_on
            self.mute_mask = (self.mute_mask & ~8) | (0 if new_on else 8)
            self._ideas_sync_mutes()
            self._save_ideas()
            self.show_hud("DRUMS: ON (SYNC)" if new_on else "DRUMS: OFF (SYNC)", 0.95)
        elif self.autojam_mode:
            self.mute_mask ^= 8
            if hasattr(self.lib, "mp_set_track_mute"):
                self.lib.mp_set_track_mute(0x06 | (self.mute_mask & 8))
            self.show_hud("DRUMS: OFF (SYNC)" if (self.mute_mask & 8) else "DRUMS: ON (SYNC)", 0.95)
        else:
            self.mute_mask ^= 8
            if hasattr(self.lib, "mp_set_track_mute"):
                self.lib.mp_set_track_mute(self.mute_mask)
            self.show_hud("DRUMS: OFF (SYNC)" if (self.mute_mask & 8) else "DRUMS: ON (SYNC)", 0.95)

    def exit_sample(self, to_page=None, msg="SAMPLE MODE OFF"):
        self.stop_transport(skip_mode_exit=True)
        if hasattr(self.lib, "mp_smp_stop_all"):
            self.lib.mp_smp_stop_all()
        if hasattr(self.lib, "mp_panic"):
            self.lib.mp_panic()
        self.sample_mode = False
        self.sample_drums_on = False
        self.sample_browser_open = False
        self.sample_replace_open = False
        self.sample_lock_step = -1
        self.sample_held_pads.clear()
        self.sample_ratchet_q.clear()
        if self.sample_saved_mute_mask is not None:
            self.mute_mask = int(self.sample_saved_mute_mask)
            self.sample_saved_mute_mask = None
            if hasattr(self.lib, "mp_set_track_mute"):
                self.lib.mp_set_track_mute(self.mute_mask)
        self.page = to_page if to_page is not None else (self.sample_prev_page or "HOME")
        if msg:
            self.show_hud(msg, 1.0)

    # ==================== STANDALONE IDEAS SONGWRITING MODE (GROUP F) ====================
    def _default_ideas_parts(self):
        preset_types = (0, 1, 1, 3, 2, 3, 4, 5, 6, 1, 3, 4, 5, 6, 7, 7)
        parts = []
        for i in range(IDEAS_MAX_PARTS):
            t_i = preset_types[i % len(preset_types)]
            parts.append({
                "type": int(t_i),
                "bars": 4,
                "drums": 0,  # v21: default OFF so switching to any part never blasts drums
                "events": [],
                "preset_idx": -1,
                "inst_presets": [-1] * IDEAS_MAX_INST,
                "inst_mute": 0x00,  # v25: all 8 instruments start ON (SHIFT+Top 1-8 or MUTE toggles ON/OFF)
                "inst_xpose": [0] * IDEAS_MAX_INST,
                "inst_cut": [None] * IDEAS_MAX_INST,
                "inst_res": [None] * IDEAS_MAX_INST,
                "inst_vol": [85] * IDEAS_MAX_INST,
                "inst_pan": [50] * IDEAS_MAX_INST,
                "inst_sc": [0] * IDEAS_MAX_INST,
                "name": "",
            })
        return parts

    def _ideas_ensure_part_fields(self, part):
        ip = part.get("inst_presets")
        if not isinstance(ip, list) or len(ip) != IDEAS_MAX_INST:
            base_p = int(part.get("preset_idx", -1))
            ip = [base_p] + [-1] * (IDEAS_MAX_INST - 1)
            part["inst_presets"] = ip
        if "inst_mute" not in part:
            part["inst_mute"] = 0x00
        if "drums" not in part:
            part["drums"] = 0
        if "name" not in part or not isinstance(part.get("name"), str):
            part["name"] = ""
        xp = part.get("inst_xpose")
        if not isinstance(xp, list) or len(xp) != IDEAS_MAX_INST:
            part["inst_xpose"] = [0] * IDEAS_MAX_INST
        for k, dflt in (("inst_cut", None), ("inst_res", None), ("inst_vol", 85), ("inst_pan", 50), ("inst_sc", 0)):
            arr = part.get(k)
            if not isinstance(arr, list) or len(arr) != IDEAS_MAX_INST:
                part[k] = [dflt] * IDEAS_MAX_INST
        return part

    def _load_ideas(self):
        try:
            if os.path.isfile(IDEAS_PATH):
                with open(IDEAS_PATH, "r") as f:
                    raw = json.load(f)
                if isinstance(raw, dict):
                    parts = raw.get("parts")
                    if isinstance(parts, list) and len(parts) >= 1:
                        clean = self._default_ideas_parts()
                        for i in range(min(IDEAS_MAX_PARTS, len(parts))):
                            p = parts[i]
                            if not isinstance(p, dict):
                                continue
                            b = int(p.get("bars", 4))
                            if b not in IDEAS_BAR_OPTS:
                                b = 4
                            evts = p.get("events", [])
                            if not isinstance(evts, list):
                                evts = []
                            norm_evts = []
                            for ev in evts[:512]:
                                if isinstance(ev, (list, tuple)) and len(ev) >= 4:
                                    ln = int(ev[4]) & 7 if len(ev) >= 5 else 0
                                    norm_evts.append([ev[0], int(ev[1]), int(ev[2]), ev[3], ln])
                            base_p = int(p.get("preset_idx", -1))
                            ip = p.get("inst_presets")
                            if not isinstance(ip, list) or len(ip) != IDEAS_MAX_INST:
                                ip = [base_p] + [-1] * (IDEAS_MAX_INST - 1)
                            else:
                                ip = [int(x) for x in ip]
                            xp = p.get("inst_xpose")
                            if not isinstance(xp, list) or len(xp) != IDEAS_MAX_INST:
                                xp = [0] * IDEAS_MAX_INST
                            else:
                                xp = [max(-12, min(12, int(x))) for x in xp]
                            ic = p.get("inst_cut")
                            ic = [None if x is None else max(40.0, min(12500.0, float(x))) for x in ic] if (isinstance(ic, list) and len(ic) == IDEAS_MAX_INST) else [None] * IDEAS_MAX_INST
                            ir = p.get("inst_res")
                            ir = [None if x is None else max(0.0, min(100.0, float(x))) for x in ir] if (isinstance(ir, list) and len(ir) == IDEAS_MAX_INST) else [None] * IDEAS_MAX_INST
                            iv = p.get("inst_vol")
                            iv = [max(0, min(100, int(x))) for x in iv] if (isinstance(iv, list) and len(iv) == IDEAS_MAX_INST) else [85] * IDEAS_MAX_INST
                            ipn = p.get("inst_pan")
                            ipn = [max(0, min(100, int(x))) for x in ipn] if (isinstance(ipn, list) and len(ipn) == IDEAS_MAX_INST) else [50] * IDEAS_MAX_INST
                            isc = p.get("inst_sc")
                            isc = [max(0, min(100, int(x))) for x in isc] if (isinstance(isc, list) and len(isc) == IDEAS_MAX_INST) else [0] * IDEAS_MAX_INST
                            clean[i] = {
                                "type": int(p.get("type", clean[i]["type"])) & 7,
                                "bars": b,
                                "drums": 1 if int(p.get("drums", 0)) else 0,
                                "events": norm_evts,
                                "preset_idx": base_p,
                                "inst_presets": ip,
                                "inst_mute": int(p.get("inst_mute", 0x00)) & 0xFF,
                                "inst_xpose": xp,
                                "inst_cut": ic,
                                "inst_res": ir,
                                "inst_vol": iv,
                                "inst_pan": ipn,
                                "inst_sc": isc,
                                "name": str(p.get("name", ""))[:11],
                            }
                        self.ideas_parts = clean
                    ch = raw.get("chain")
                    if isinstance(ch, list):
                        self.ideas_chain = [max(0, min(IDEAS_MAX_PARTS - 1, int(x))) for x in ch[:IDEAS_MAX_CHAIN]]
                    self.ideas_quant = max(0, min(4, int(raw.get("quant", 0))))
                    self.ideas_overdub = 1 if int(raw.get("overdub", 1)) else 0
                    self.ideas_loop_on = 1 if int(raw.get("loop_on", 1)) else 0
                    self.ideas_metro_on = 1 if int(raw.get("metro_on", 0)) else 0
        except Exception:
            pass

    def _save_ideas(self):
        _async_json_save(IDEAS_PATH, {
            "parts": self.ideas_parts,
            "chain": self.ideas_chain[:IDEAS_MAX_CHAIN],
            "quant": int(self.ideas_quant),
            "overdub": int(self.ideas_overdub),
            "loop_on": int(self.ideas_loop_on),
            "metro_on": int(self.ideas_metro_on),
        })

    def _ideas_part_steps(self, part_idx=None):
        pi = self.ideas_sel_part if part_idx is None else int(part_idx)
        return max(16, int(self.ideas_parts[pi % IDEAS_MAX_PARTS]["bars"]) * 16)

    def _ideas_step_now(self, now, part_idx=None):
        bpm = max(40.0, float(self.bpm))
        step_dur = 15.0 / bpm
        tot = self._ideas_part_steps(part_idx)
        return ((max(0.0, now - self.ideas_play_start_t)) / step_dur) % tot

    def _ideas_resolve_preset_idx(self, part, track_idx):
        ii = int(track_idx) & 7
        pidx = int(part["inst_presets"][ii])
        if (pidx < 0 or pidx >= len(self.presets)) and self.presets:
            stride = max(1, len(self.presets) // IDEAS_MAX_INST) if len(self.presets) >= IDEAS_MAX_INST else 1
            pidx = (ii * stride) % len(self.presets)
        return pidx

    def _ideas_preset_to_params(self, pidx):
        arr = (ctypes.c_float * 111)()
        for i in range(min(111, len(self.params))):
            arr[i] = float(self.params[i])
        # Sensible clean defaults matching apply_preset resets
        arr[P_DRIVE] = 0.0
        arr[P_PITCH_BEND] = 0.0
        arr[P_GATE_SHAPE] = 0.0
        arr[P_SYNTH_LVL] = 85.0
        arr[P_SYNTH_FX_SEND] = 100.0
        arr[P_SYNTH_DLY_SEND] = 70.0
        arr[P_SYNTH_REV_SEND] = 65.0
        arr[P_SHIMMER] = 25.0
        arr[P_CLOUD] = 28.0
        arr[P_FEEDBACK] = 34.0
        arr[P_SPACE_ERA] = 1.0
        arr[P_SAT_MODE] = 0.0
        if not self.presets or pidx < 0 or pidx >= len(self.presets):
            return arr
        p = self.presets[pidx % len(self.presets)]
        mapping = (
            ("oscWave", P_OSC_WAVE), ("unison", P_UNISON), ("detune", P_DETUNE),
            ("pulseWidth", P_PW), ("subLevel", P_SUB_LVL), ("noiseLevel", P_NOISE_LVL),
            ("f1Cutoff", P_F1_CUTOFF), ("f1Res", P_F1_RES), ("f1Type", P_F1_TYPE),
            ("f2Cutoff", P_F2_CUTOFF), ("f2Res", P_F2_RES), ("f2Type", P_F2_TYPE),
            ("filterRoute", P_F_ROUTE), ("filterEnvAmt", P_F_ENV_AMT),
            ("attack", P_ATK), ("decay", P_DEC), ("sustain", P_SUS), ("release", P_REL),
            ("fAttack", P_F_ATK), ("fDecay", P_F_DEC), ("fSustain", P_F_SUS), ("fRelease", P_F_REL),
            ("lfoRate", P_LFO_RATE), ("lfoDepth", P_LFO_DEPTH),
            ("delay", P_DELAY_MIX), ("delayTime", P_DELAY_TIME), ("reverb", P_REVERB),
            ("drive", P_DRIVE), ("fBalance", P_F_BALANCE), ("fKeyfollow", P_F_KEYFOLLOW),
            ("f2EnvAmt", P_F2_ENV), ("velSens", P_VEL_SENS),
            ("oscBal", P_OSC_BAL), ("osc2Semi", P_OSC2_SEMI), ("spread", P_SPREAD),
            ("subWave", P_SUB_WAVE), ("ringMod", P_RING_MOD), ("oscSync", P_OSC_SYNC),
            ("fmAmt", P_FM_AMT), ("uniPan", P_UNI_PAN), ("satMode", P_SAT_MODE),
            ("synthDlySend", P_SYNTH_DLY_SEND), ("synthRevSend", P_SYNTH_REV_SEND),
        )
        for key, pid in mapping:
            if key in p and p[key] is not None:
                v = float(p[key])
                if pid == P_LFO_RATE:
                    v = max(0.0, min(100.0, (v / 20.0) * 100.0))
                arr[pid] = v
        return arr

    def _ideas_push_track_preset(self, part_idx, track_idx, preset_idx=None):
        pi = int(part_idx) % IDEAS_MAX_PARTS
        ti = int(track_idx) & 7
        part = self._ideas_ensure_part_fields(self.ideas_parts[pi])
        pidx = self._ideas_resolve_preset_idx(part, ti) if preset_idx is None else int(preset_idx)
        if self.presets and 0 <= pidx < len(self.presets):
            arr = self._ideas_preset_to_params(pidx)
            # Apply per-part per-track Edit overrides if user customized them
            if part["inst_cut"][ti] is not None:
                arr[P_F1_CUTOFF] = float(part["inst_cut"][ti])
            if part["inst_res"][ti] is not None:
                arr[P_F1_RES] = float(part["inst_res"][ti])
            if hasattr(self.lib, "mp_mt_load_track_params"):
                self.lib.mp_mt_load_track_params(ti, arr, 111)
        if hasattr(self.lib, "mp_mt_set_track_mix"):
            vol = max(0.0, min(1.0, float(part["inst_vol"][ti]) / 100.0))
            pan = max(-1.0, min(1.0, (float(part["inst_pan"][ti]) - 50.0) / 50.0))
            self.lib.mp_mt_set_track_mix(ti, ctypes.c_float(vol), ctypes.c_float(pan))
        if hasattr(self.lib, "mp_mt_set_track_sc"):
            sc = max(0.0, min(1.0, float(part["inst_sc"][ti]) / 100.0))
            self.lib.mp_mt_set_track_sc(ti, ctypes.c_float(sc))

    def _ideas_load_part_tracks(self, part_idx):
        for ti in range(IDEAS_MAX_INST):
            self._ideas_push_track_preset(part_idx, ti)

    def _ideas_track_cut_res(self, part, ti):
        ti = int(ti) & 7
        cut = part["inst_cut"][ti]
        res = part["inst_res"][ti]
        if cut is None or res is None:
            pidx = self._ideas_resolve_preset_idx(part, ti)
            p = self.presets[pidx % len(self.presets)] if self.presets else {}
            if cut is None:
                cut = float(p.get("f1Cutoff", 1800.0))
            if res is None:
                res = float(p.get("f1Res", 24.0))
        return max(40.0, min(12500.0, float(cut))), max(0.0, min(100.0, float(res)))

    def _ideas_live_note_on(self, midi, vel, track=None):
        ti = (int(self.ideas_active_lane) if track is None else int(track)) & 7
        m = max(12, min(114, int(midi)))
        v = max(1, min(127, int(vel)))
        # v25: live pad/MIDI playing on the active track always auditions cleanly even if muted
        self.ideas_audition_until[ti] = time.monotonic() + 2.5
        self._ideas_sync_mt_mutes()
        if hasattr(self.lib, "mp_mt_note"):
            self.lib.mp_mt_note(ti, m, v)
        else:
            self.lib.mp_note_track(m, v, 0)
        self.ideas_live_tracks.setdefault(m, []).append(ti)

    def _ideas_live_note_off(self, midi):
        m = max(12, min(114, int(midi)))
        tlist = self.ideas_live_tracks.get(m)
        if tlist:
            ti = tlist.pop()
            if not tlist:
                self.ideas_live_tracks.pop(m, None)
        else:
            ti = int(self.ideas_active_lane) & 7
        if hasattr(self.lib, "mp_mt_note"):
            self.lib.mp_mt_note(ti, m, 0)
        else:
            self.lib.mp_note_track(m, 0, 0)

    def _ideas_stop_playing_notes(self):
        for item in self.ideas_playing_offs:
            if len(item) >= 3:
                _, ti, m = item[0], int(item[1]) & 7, int(item[2])
                if hasattr(self.lib, "mp_mt_note"):
                    self.lib.mp_mt_note(ti, m, 0)
                else:
                    self.lib.mp_note_track(m, 0, 0)
            else:
                self.lib.mp_note_track(int(item[1]), 0, 0)
        self.ideas_playing_offs.clear()
        self.ideas_active_notes.clear()
        self.ideas_live_tracks.clear()
        if hasattr(self.lib, "mp_mt_panic"):
            self.lib.mp_mt_panic()

    def _ideas_event_lane(self, ev):
        return (int(ev[4]) & 7) if (isinstance(ev, (list, tuple)) and len(ev) >= 5) else 0

    def _ideas_quantize_step(self, st_s, tot, q_mode):
        if q_mode == 1:
            return round(st_s) % tot
        if q_mode == 2:
            return (round(st_s / 2.0) * 2.0) % tot
        if q_mode == 3:
            g = 4.0 / 3.0
            return (round(st_s / g) * g) % tot
        if q_mode == 4:
            return (round(st_s / 4.0) * 4.0) % tot
        return st_s % tot

    def _ideas_begin_take_snapshot(self, part, track_idx):
        ti = int(track_idx) & 7
        self.ideas_take_track = ti
        self.ideas_take_backup = [list(ev) for ev in part["events"] if self._ideas_event_lane(ev) == ti]
        self.ideas_take_notes = 0
        self.ideas_take_confirm = False
        self.ideas_take_sel = 0

    def _ideas_keep_take(self):
        self.ideas_take_backup = None
        self.ideas_take_confirm = False
        self.ideas_take_notes = 0
        self._save_ideas()
        self.show_hud("TAKE KEPT", 0.9)

    def _ideas_discard_take(self):
        sp = self.ideas_play_part % IDEAS_MAX_PARTS
        ti = int(self.ideas_take_track) & 7
        part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
        if self.ideas_take_backup is not None:
            others = [ev for ev in part["events"] if self._ideas_event_lane(ev) != ti]
            part["events"] = others + [list(ev) for ev in self.ideas_take_backup]
        self.ideas_take_backup = None
        self.ideas_take_confirm = False
        self.ideas_take_notes = 0
        self.ideas_edit_note = -1
        self._save_ideas()
        self.show_hud("TAKE DISCARDED", 0.95)

    def _ideas_finish_take(self, now, auto_end=False):
        self._ideas_flush_active_notes(now)
        self.recording = False
        self.ideas_rec_armed = False
        if auto_end and not self.ideas_loop_on:
            self.playing = False
            self.ideas_last_step = -1.0
            self.ideas_last_beat = -1
            self._ideas_stop_playing_notes()
            self.lib.mp_set_playing(0)
        if self.ideas_take_notes > 0 and self.ideas_take_backup is not None:
            self.ideas_take_confirm = True
            self.ideas_take_sel = 0
            self.show_hud(f"KEEP {self.ideas_take_notes}N? (PUSH/ERASE)", 1.3)
        else:
            self.ideas_take_backup = None
            self.ideas_take_confirm = False
            self.ideas_take_notes = 0
            self.show_hud("REC STOPPED (0N)", 0.85)

    def ideas_clear_lane(self, part_idx=None, lane=None):
        pi = self.ideas_sel_part if part_idx is None else int(part_idx)
        ln = (self.ideas_active_lane if lane is None else int(lane)) & 7
        part = self._ideas_ensure_part_fields(self.ideas_parts[pi % IDEAS_MAX_PARTS])
        part["events"] = [ev for ev in part["events"] if self._ideas_event_lane(ev) != ln]
        # Turn erased instrument track OFF until recorded again
        part["inst_mute"] = int(part.get("inst_mute", 0)) | (1 << ln)
        self.ideas_active_notes.clear()
        self.ideas_edit_note = -1
        self._ideas_sync_mt_mutes()
        self._save_ideas()
        self.show_hud(f"P{pi % IDEAS_MAX_PARTS + 1:02d} {ln + 1}:{IDEAS_LANE_NAMES[ln]} OFF", 1.0)

    def _ideas_delete_part(self, part_idx=None):
        pi = (self.ideas_sel_part if part_idx is None else int(part_idx)) % IDEAS_MAX_PARTS
        part = self._ideas_ensure_part_fields(self.ideas_parts[pi])
        part["events"] = []
        part["inst_mute"] = 0xFF
        self._ideas_stop_playing_notes()
        self._ideas_sync_mt_mutes()
        self.ideas_erase_confirm = False
        self.ideas_take_confirm = False
        self.ideas_take_backup = None
        self.ideas_edit_note = -1
        self._save_ideas()
        self.show_hud(f"P{pi + 1:02d} ERASED (ALL OFF)", 1.05)

    def _ideas_apply_part_preset(self, part_idx, force=False, inst_idx=None):
        if not self.presets:
            return
        pi = int(part_idx) % IDEAS_MAX_PARTS
        ii = (int(self.ideas_active_lane) if inst_idx is None else int(inst_idx)) & 7
        if inst_idx is None:
            self._ideas_load_part_tracks(pi)
        elif force or self.ideas_mode:
            self._ideas_push_track_preset(pi, ii)

    def _ideas_jump_bank(self, direction):
        if not self.presets:
            return
        sp = self.ideas_sel_part % IDEAS_MAX_PARTS
        ti = int(self.ideas_active_lane) & 7
        part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
        cur_pi = self._ideas_resolve_preset_idx(part, ti)
        cur_bank = str(self.presets[cur_pi].get("bank", ""))
        n = len(self.presets)
        step = 1 if direction >= 0 else -1
        target = cur_pi
        for off in range(1, n + 1):
            cand = (cur_pi + step * off) % n
            if str(self.presets[cand].get("bank", "")) != cur_bank:
                target = cand
                break
        if step < 0:
            # Land on the first preset of that previous bank for tidy browsing
            tbank = str(self.presets[target].get("bank", ""))
            for off in range(1, n):
                prev = (target - 1) % n
                if str(self.presets[prev].get("bank", "")) != tbank:
                    break
                target = prev
        part["inst_presets"][ti] = target
        part["preset_idx"] = target
        part["inst_cut"][ti] = None
        part["inst_res"][ti] = None
        self._ideas_push_track_preset(sp, ti, target)
        self._ideas_audition_track(ti, part)
        self._save_ideas()
        bk = str(self.presets[target].get("bank", "?"))
        pname = str(self.presets[target].get("name", "SYNTH"))[:13]
        self.show_hud(f"T{ti + 1} BNK {bk}: {pname}", 0.95)

    def _ideas_audition_track(self, track_idx, part=None, midi=60, vel=98, dur=0.34):
        """Play an audible preview note when browsing bank/preset even if track is OFF/muted."""
        ti = int(track_idx) & 7
        now = time.monotonic()
        self.ideas_audition_until[ti] = now + dur + 0.08
        self._ideas_sync_mt_mutes()
        if part is None:
            part = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS])
        xp = int(part["inst_xpose"][ti]) if "inst_xpose" in part else 0
        aud_m = max(24, min(108, int(midi) + xp))
        if hasattr(self.lib, "mp_mt_note"):
            self.lib.mp_mt_note(ti, aud_m, max(40, min(127, int(vel))))
        else:
            self.lib.mp_note_track(aud_m, max(40, min(127, int(vel))), 0)
        self.ideas_playing_offs.append((now + dur, ti, aud_m))

    def _ideas_arm_trigger(self, now):
        """Auto-start IDEAS recording on the very first incoming note when REC is armed."""
        if not (self.ideas_mode and self.ideas_rec_armed and not self.playing):
            return
        self.ideas_rec_armed = False
        self.recording = True
        self.playing = True
        self.ideas_rec_knobs = 0
        self.ideas_rec_accum = 0.0
        self.ideas_play_part = self.ideas_sel_part % IDEAS_MAX_PARTS
        self.ideas_play_mode = 0
        self.ideas_play_start_t = now
        self.ideas_last_step = -1.0
        self.ideas_last_beat = -1
        part = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_play_part])
        ii = int(self.ideas_active_lane) & 7
        self._ideas_begin_take_snapshot(part, ii)
        if not self.ideas_overdub:
            part["events"] = [ev for ev in part["events"] if self._ideas_event_lane(ev) != ii]
        part["inst_presets"][ii] = self._ideas_resolve_preset_idx(part, ii)
        part["preset_idx"] = part["inst_presets"][ii]
        part["inst_mute"] = int(part.get("inst_mute", 0)) & ~(1 << ii)
        self._ideas_sync_mutes()
        self.lib.mp_set_playing(1)
        ov_tag = "OVD" if self.ideas_overdub else "RPL"
        self.show_hud(f"{ov_tag} P{self.ideas_play_part + 1:02d} {ii + 1}:{IDEAS_LANE_NAMES[ii]}", 1.0)

    def _ideas_note_on(self, midi, vel, now):
        if not (self.ideas_mode and self.recording and self.playing):
            return
        st_s = self._ideas_step_now(now, self.ideas_sel_part)
        self.ideas_active_notes[int(midi)] = (st_s, int(vel), int(self.ideas_active_lane) & 7)

    def _ideas_note_off(self, midi, now):
        m = int(midi)
        if m not in self.ideas_active_notes:
            return
        item = self.ideas_active_notes.pop(m)
        st_s, vel = item[0], item[1]
        ln = int(item[2]) & 7 if len(item) >= 3 else (int(self.ideas_active_lane) & 7)
        part = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS])
        tot = self._ideas_part_steps(self.ideas_sel_part)
        cur_s = self._ideas_step_now(now, self.ideas_sel_part)
        dur = (cur_s - st_s) % tot
        if dur < 0.25 or dur > tot:
            dur = 1.0
        q_st = self._ideas_quantize_step(st_s, tot, int(self.ideas_quant))
        # Compensate stored base pitch if track has transpose active so recorded pitch matches played pitch
        rec_m = max(24, min(108, m - int(part["inst_xpose"][ln])))
        # Conventional loop-record overwrite: replace existing note on the SAME track if same pitch & step slot
        part["events"] = [
            ev for ev in part["events"]
            if not (self._ideas_event_lane(ev) == ln and int(ev[1]) == rec_m and min(abs(float(ev[0]) - q_st), tot - abs(float(ev[0]) - q_st)) < 0.45)
        ]
        if len(part["events"]) < 512:
            part["events"].append([round(float(q_st), 2), rec_m, vel, round(float(dur), 2), ln])
            part["inst_presets"][ln] = self._ideas_resolve_preset_idx(part, ln)
            part["preset_idx"] = part["inst_presets"][ln]
            self.ideas_take_notes += 1
            self._save_ideas()

    def _ideas_flush_active_notes(self, now):
        for m in list(self.ideas_active_notes.keys()):
            self._ideas_note_off(m, now)

    def _ideas_sync_mt_mutes(self):
        part = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_play_part % IDEAS_MAX_PARTS])
        mask = int(part.get("inst_mute", 0x00)) & 0xFF
        if self.ideas_others_mute:
            mask |= (~(1 << (int(self.ideas_active_lane) & 7))) & 0xFF
        now = time.monotonic()
        # Temporarily unmute any track currently auditioning a preset preview
        for ati in list(self.ideas_audition_until.keys()):
            if now < self.ideas_audition_until[ati]:
                mask &= ~(1 << (int(ati) & 7))
            else:
                self.ideas_audition_until.pop(ati, None)
        if hasattr(self.lib, "mp_mt_set_mute"):
            self.lib.mp_mt_set_mute(mask)

    def _ideas_sync_mutes(self):
        # Track A (Synth/MT) always ON, B (ARP) & C (PROG) forced MUTED, D (Drums) defaults OFF unless enabled
        part = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_play_part % IDEAS_MAX_PARTS])
        drm_muted = 0 if (part.get("drums", 0) and not (self.mute_mask & 8)) else 8
        if hasattr(self.lib, "mp_set_track_mute"):
            self.lib.mp_set_track_mute(0x06 | drm_muted)
        self._ideas_sync_mt_mutes()

    def enter_ideas(self):
        if self.autojam_mode:
            self.exit_autojam(msg=None)
        if self.sample_mode:
            self.exit_sample(msg=None)
        self.stop_transport(skip_mode_exit=True)
        self.ideas_prev_page = self.page if self.page != "IDEAS" else "HOME"
        self.ideas_saved_mute_mask = int(self.mute_mask)
        if hasattr(self.lib, "mp_panic"):
            self.lib.mp_panic()
        self.ideas_mode = True
        self.mixer_open = False
        self.browser_open = False
        self.save_bank_x_only = False
        self.save_confirm_open = False
        self.kb_mode = False
        self.chord_mode = False
        self.notes_mode = False
        self.perform_mode = False
        self.perform_fx = 0
        self.perform_held_pads.clear()
        self.set_param(P_PERF_FX, 0.0)
        self.chain_holding = False
        self.lock_save_arm = -1
        self.ui["prog_style"] = 0
        self.ui["arp_on"] = 0
        self.ui["arp_latch"] = 0
        self._stop_prog_notes()
        self._stop_arp_note()
        self._release_pad_synth_notes()
        self._ideas_stop_playing_notes()
        self.ideas_play_part = self.ideas_sel_part
        self.ideas_play_start_t = time.monotonic()
        self.ideas_last_step = -1.0
        self.ideas_last_beat = -1
        self.ideas_rec_accum = 0.0
        self.ideas_rec_knobs = 0
        self.ideas_rec_armed = False
        self.ideas_erase_confirm = False
        self.ideas_take_confirm = False
        self.ideas_take_backup = None
        self.ideas_edit_mode = False
        self.ideas_edit_note = -1
        self.ideas_edit_anchor = 0
        self.ideas_edit_sel_a = 0
        self.ideas_edit_sel_b = 0
        self.ideas_browser_open = False
        if hasattr(self.lib, "mp_mt_set_mode"):
            self.lib.mp_mt_set_mode(1)
        self._ideas_load_part_tracks(self.ideas_sel_part)
        self._ideas_sync_mutes()
        self.show_hud("IDEAS 8-TRK (SHIFT+F: EDIT)", 1.3)

    def exit_ideas(self, to_page=None, msg="IDEAS OFF"):
        now = time.monotonic()
        self._ideas_flush_active_notes(now)
        self._ideas_stop_playing_notes()
        self.stop_transport(skip_mode_exit=True)
        if hasattr(self.lib, "mp_mt_set_mode"):
            self.lib.mp_mt_set_mode(0)
        self.recording = False
        self.ideas_rec_armed = False
        self.ideas_rec_accum = 0.0
        self.ideas_erase_confirm = False
        self.ideas_take_confirm = False
        self.ideas_take_backup = None
        self.ideas_edit_mode = False
        self.ideas_edit_note = -1
        self.ideas_browser_open = False
        self.ideas_mode = False
        if self.ideas_saved_mute_mask is not None:
            self.mute_mask = int(self.ideas_saved_mute_mask)
            self.ideas_saved_mute_mask = None
            if hasattr(self.lib, "mp_set_track_mute"):
                self.lib.mp_set_track_mute(self.mute_mask)
        if to_page is not None:
            self.page = to_page
        else:
            self.page = self.ideas_prev_page or "HOME"
        if msg:
            self.show_hud(msg, 1.0)

    def _ideas_total_chain_bars(self):
        if not self.ideas_chain:
            return int(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS]["bars"])
        return sum(int(self.ideas_parts[p % IDEAS_MAX_PARTS]["bars"]) for p in self.ideas_chain)

    def _ideas_slot_event_indices(self, part, lane):
        ln = int(lane) & 7
        return [i for i, ev in enumerate(part["events"]) if isinstance(ev, (list, tuple)) and len(ev) >= 4 and self._ideas_event_lane(ev) == ln]

    def _ideas_edit_targets(self, part, lane):
        idxs = self._ideas_slot_event_indices(part, lane)
        if not idxs:
            self.ideas_edit_note = -1
            return []
        if self.ideas_edit_note == -2:
            a = max(0, min(len(idxs) - 1, int(self.ideas_edit_sel_a)))
            b = max(0, min(len(idxs) - 1, int(self.ideas_edit_sel_b)))
            if a > b:
                a, b = b, a
            self.ideas_edit_sel_a, self.ideas_edit_sel_b = a, b
            return idxs[a:b + 1]
        if self.ideas_edit_note >= 0:
            sel = int(self.ideas_edit_note)
            if sel >= len(idxs):
                sel = len(idxs) - 1
                self.ideas_edit_note = sel
            return [idxs[sel]]
        return idxs

    def _ideas_select_track(self, track_idx):
        nl = int(track_idx) & 7
        changed = (nl != (int(self.ideas_active_lane) & 7))
        # Auto-keep pending take when switching tracks so layered notes never get dropped!
        if changed and self.ideas_take_confirm:
            self._ideas_keep_take()
        # Switching instrument after recording stops current rec & arms cleanly for the next instrument!
        rearmed = False
        if changed and self.recording:
            now = time.monotonic()
            self._ideas_flush_active_notes(now)
            self.recording = False
            self.playing = False
            self.ideas_rec_accum = 0.0
            self.ideas_last_step = -1.0
            self.ideas_last_beat = -1
            self._ideas_stop_playing_notes()
            self.lib.mp_set_playing(0)
            self.ideas_rec_armed = True
            self.ideas_take_backup = None
            self.ideas_take_notes = 0
            self._save_ideas()
            rearmed = True
        self.ideas_active_lane = nl
        self.ideas_cfg_row = nl
        self.ideas_edit_note = -1
        self._ideas_sync_mt_mutes()
        sp = self.ideas_sel_part % IDEAS_MAX_PARTS
        part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
        pidx = self._ideas_resolve_preset_idx(part, nl)
        pname = str(self.presets[pidx].get("name", "SYNTH"))[:12] if (self.presets and 0 <= pidx < len(self.presets)) else "SYNTH"
        if rearmed:
            self.show_hud(f"ARM T{nl + 1}:{IDEAS_LANE_NAMES[nl]} ({pname})", 1.1)
        else:
            self.show_hud(f"TRK {nl + 1}:{IDEAS_LANE_NAMES[nl]} ({pname})", 0.85)

    def _ideas_on_knob(self, knob, delta):
        """v21 8-knob control for IDEAS Screens 1 & 2 (Song Mode vs Shift+Ideas Edit Mode)."""
        if self.ideas_erase_confirm or self.ideas_take_confirm:
            return
        now = time.monotonic()
        idle = now - self.knob_time[knob]
        self.knob_time[knob] = now
        if idle > 0.45:
            self.knob_rest[knob] = 0.0
            self.knob_speed[knob] = 0.0
        detent = 6.0 if (self.ideas_edit_mode and knob in (4, 5, 6, 7)) else 10.0
        self.knob_rest[knob] += float(delta)
        if abs(self.knob_rest[knob]) < detent:
            return
        step = 1 if self.knob_rest[knob] > 0 else -1
        self.knob_rest[knob] = 0.0

        sp = self.ideas_sel_part % IDEAS_MAX_PARTS
        part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
        lane = int(self.ideas_active_lane) & 7
        tot = self._ideas_part_steps(sp)

        if not self.ideas_edit_mode:
            # SONG MODE (Default):
            # K1=TRACK, K2=REC LEN, K3=OTHERS(PLAY/MUTE), K4=QUANT | K5=LOOP, K6=METRO, K7=NOTE LEN, K8=XPOSE
            if knob == 0:
                self._ideas_select_track((lane + step) & 7)
            elif knob == 1:
                cur_b = int(part["bars"])
                bi = IDEAS_BAR_OPTS.index(cur_b) if cur_b in IDEAS_BAR_OPTS else 2
                part["bars"] = IDEAS_BAR_OPTS[max(0, min(len(IDEAS_BAR_OPTS) - 1, bi + step))]
                self._save_ideas()
                self.show_hud(f"P{sp + 1:02d} REC LEN: {part['bars']} BARS", 0.85)
            elif knob == 2:
                nv = 1 if step > 0 else 0
                if nv != int(self.ideas_others_mute):
                    self.ideas_others_mute = nv
                    self._ideas_sync_mt_mutes()
                self.show_hud("OTHERS: MUTED (SOLO)" if self.ideas_others_mute else "OTHERS: PLAY ALL", 0.9)
            elif knob == 3:
                q_names = ("FREE", "1/16", "1/8", "1/8T", "1/4")
                nq = max(0, min(4, int(self.ideas_quant) + step))
                self.ideas_quant = nq
                self._save_ideas()
                self.show_hud(f"QUANT: {q_names[nq]}", 0.85)
            elif knob == 4:
                nv = 1 if step > 0 else 0
                if nv != int(self.ideas_loop_on):
                    self.ideas_loop_on = nv
                    self._save_ideas()
                self.show_hud("LOOP: ON (AUTO-PLAY)" if self.ideas_loop_on else "LOOP: OFF (STOP END)", 0.9)
            elif knob == 5:
                nv = 1 if step > 0 else 0
                if nv != int(self.ideas_metro_on):
                    self.ideas_metro_on = nv
                    self._save_ideas()
                self.show_hud("METRO: ON" if self.ideas_metro_on else "METRO: OFF", 0.85)
            elif knob == 6:
                nvol = max(0, min(100, int(part["inst_vol"][lane]) + 4 * step))
                part["inst_vol"][lane] = nvol
                if hasattr(self.lib, "mp_mt_set_track_mix"):
                    pan = (float(part["inst_pan"][lane]) - 50.0) / 50.0
                    self.lib.mp_mt_set_track_mix(lane, ctypes.c_float(nvol / 100.0), ctypes.c_float(pan))
                self._save_ideas()
                self.show_hud(f"T{lane + 1} VOL: {nvol}%", 0.85)
            elif knob == 7:
                cur_xp = int(part["inst_xpose"][lane])
                nxp = max(-12, min(12, cur_xp + step))
                part["inst_xpose"][lane] = nxp
                self._save_ideas()
                self.show_hud(f"T{lane + 1} XPOSE: {nxp:+d} ST", 0.85)
            return

        # EDIT MODE (SHIFT+IDEAS ON) — deconflicted with 4D Encoder (TURN:SEL, L/R:MOVE, U/D:XPOSE, PUSH:ALL/1):
        # K1=TRACK, K2=SELECT(ALL/#N), K3=LEN, K4=VEL | K5=CUTOFF, K6=RES, K7=VOL, K8=PAN
        if knob == 0:
            self._ideas_select_track((lane + step) & 7)
            return
        if knob == 1:
            idxs = self._ideas_slot_event_indices(part, lane)
            if not idxs:
                self.ideas_edit_note = -1
                self.show_hud(f"T{lane + 1}:{IDEAS_LANE_NAMES[lane]} EMPTY", 0.8)
            else:
                cur_n = int(self.ideas_edit_note)
                nxt_n = max(-1, min(len(idxs) - 1, cur_n + step))
                self.ideas_edit_note = nxt_n
                if nxt_n < 0:
                    self.show_hud(f"EDIT: ALL ({len(idxs)}N)", 0.8)
                else:
                    ev = part["events"][idxs[nxt_n]]
                    self.show_hud(f"NOTE #{nxt_n + 1}/{len(idxs)} @{ev[0]:.1f}", 0.85)
            return
        if knob in (2, 3):
            targets = self._ideas_edit_targets(part, lane)
            if not targets:
                self.show_hud(f"T{lane + 1}:{IDEAS_LANE_NAMES[lane]} NO NOTES", 0.8)
                return
            if knob == 2:
                dl = 0.25 * step
                last_d = 1.0
                for idx in targets:
                    ev = part["events"][idx]
                    nd = max(0.15, min(float(tot), float(ev[3]) + dl))
                    ev[3] = round(nd, 2)
                    last_d = nd
                self._save_ideas()
                self.show_hud(f"LEN: {last_d:.2f} ST", 0.8)
            else:
                dv = 4 * step
                last_v = 100
                for idx in targets:
                    ev = part["events"][idx]
                    nv = max(1, min(127, int(ev[2]) + dv))
                    ev[2] = nv
                    last_v = nv
                self._save_ideas()
                self.show_hud(f"VEL: {last_v}", 0.8)
            return
        cut, res = self._ideas_track_cut_res(part, lane)
        if knob == 4:
            # Log-scaled cutoff Hz 40..12500
            ncut = max(40.0, min(12500.0, cut * (1.14 if step > 0 else (1.0 / 1.14))))
            part["inst_cut"][lane] = round(ncut, 1)
            if hasattr(self.lib, "mp_mt_set_track_param"):
                self.lib.mp_mt_set_track_param(lane, P_F1_CUTOFF, ctypes.c_float(ncut))
            self._save_ideas()
            lbl = f"{ncut/1000.0:.2f}kHz" if ncut >= 1000.0 else f"{int(ncut)}Hz"
            self.show_hud(f"T{lane + 1} CUTOFF: {lbl}", 0.8)
        elif knob == 5:
            nres = max(0.0, min(100.0, res + 4.0 * step))
            part["inst_res"][lane] = round(nres, 1)
            if hasattr(self.lib, "mp_mt_set_track_param"):
                self.lib.mp_mt_set_track_param(lane, P_F1_RES, ctypes.c_float(nres))
            self._save_ideas()
            self.show_hud(f"T{lane + 1} RES: {int(nres)}%", 0.8)
        elif knob == 6:
            nsc = max(0, min(100, int(part["inst_sc"][lane]) + 5 * step))
            part["inst_sc"][lane] = nsc
            if hasattr(self.lib, "mp_mt_set_track_sc"):
                self.lib.mp_mt_set_track_sc(lane, ctypes.c_float(nsc / 100.0))
            self._save_ideas()
            self.show_hud(f"T{lane + 1} SC DUCK: {nsc}%", 0.8)
        elif knob == 7:
            npan = max(0, min(100, int(part["inst_pan"][lane]) + 5 * step))
            part["inst_pan"][lane] = npan
            if hasattr(self.lib, "mp_mt_set_track_mix"):
                vol = float(part["inst_vol"][lane]) / 100.0
                self.lib.mp_mt_set_track_mix(lane, ctypes.c_float(vol), ctypes.c_float((npan - 50.0) / 50.0))
            self._save_ideas()
            plbl = "C" if abs(npan - 50) <= 2 else (f"L{50 - npan}" if npan < 50 else f"R{npan - 50}")
            self.show_hud(f"T{lane + 1} PAN: {plbl}", 0.8)

    def tick_ideas(self, now):
        if not self.ideas_mode:
            return
        # Retire finished multi-timbral playback notes
        if self.ideas_playing_offs:
            still = []
            for item in self.ideas_playing_offs:
                off_t = item[0]
                if now >= off_t:
                    if len(item) >= 3 and hasattr(self.lib, "mp_mt_note"):
                        self.lib.mp_mt_note(int(item[1]) & 7, int(item[2]), 0)
                    else:
                        self.lib.mp_note_track(int(item[-1]), 0, 0)
                else:
                    still.append(item)
            self.ideas_playing_offs = still
        if self.ideas_audition_until:
            expired = [ati for ati, et in self.ideas_audition_until.items() if now >= et]
            if expired:
                for ati in expired:
                    self.ideas_audition_until.pop(ati, None)
                self._ideas_sync_mt_mutes()
        if not self.playing:
            return
        bpm = max(40.0, float(self.bpm))
        step_dur = 15.0 / bpm
        cur_p_idx = self.ideas_play_part if (self.ideas_play_mode == 1 and self.ideas_chain) else self.ideas_sel_part
        self.ideas_play_part = cur_p_idx % IDEAS_MAX_PARTS
        tot_s = self._ideas_part_steps(self.ideas_play_part)
        elapsed_s = max(0.0, (now - self.ideas_play_start_t) / step_dur)
        prev_s = self.ideas_last_step
        if self.recording and prev_s >= 0.0:
            ds = (elapsed_s - prev_s) if elapsed_s >= prev_s else ((tot_s - prev_s) + elapsed_s)
            if ds > 0.0:
                self.ideas_rec_accum += ds
        if elapsed_s >= tot_s:
            # Conventional looping record: wrap seamlessly from bar N back into bar 1!
            # Only auto-finish when a FULL loop pass (tot_s steps) has been captured!
            if self.recording:
                if self.ideas_rec_accum >= tot_s:
                    self.ideas_rec_accum = 0.0
                    self._ideas_finish_take(now, auto_end=True)
                    if not self.playing:
                        return
                self.ideas_play_start_t = now - (elapsed_s % tot_s) * step_dur
                elapsed_s = elapsed_s % tot_s
                self.ideas_last_step = -1.0
                self.ideas_last_beat = -1
            elif self.ideas_play_mode == 1 and self.ideas_chain:
                self.ideas_chain_pos = (self.ideas_chain_pos + 1) % len(self.ideas_chain)
                self.ideas_play_part = self.ideas_chain[self.ideas_chain_pos] % IDEAS_MAX_PARTS
                self.ideas_sel_part = self.ideas_play_part
                self.ideas_play_start_t = now
                self.ideas_last_step = -1.0
                self.ideas_last_beat = -1
                self._ideas_load_part_tracks(self.ideas_play_part)
                self._ideas_sync_mutes()
                tot_s = self._ideas_part_steps(self.ideas_play_part)
                elapsed_s = 0.0
            elif not self.ideas_loop_on:
                # ONCE mode: stop cleanly at end of part so LOOP/ONCE pill matches playback
                self.playing = False
                self.ideas_last_step = -1.0
                self.ideas_last_beat = -1
                self._ideas_stop_playing_notes()
                self.lib.mp_set_playing(0)
                return
            else:
                self.ideas_play_start_t = now - (elapsed_s % tot_s) * step_dur
                elapsed_s = elapsed_s % tot_s
                self.ideas_last_step = -1.0
                self.ideas_last_beat = -1
        cur_step = elapsed_s
        prev_s = self.ideas_last_step
        self.ideas_last_step = cur_step
        # K6 IDEAS Metronome click on exact beat boundaries (zero conflict with global REC count-in)
        beat = int(cur_step // 4.0)
        if self.ideas_metro_on and beat != self.ideas_last_beat:
            self.ideas_last_beat = beat
            if hasattr(self.lib, "mp_trigger_metronome"):
                self.lib.mp_trigger_metronome(1 if (beat % 4 == 0) else 0)
        elif not self.ideas_metro_on:
            self.ideas_last_beat = beat
        # Trigger recorded notes on their own independent DSP track voices!
        part = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_play_part % IDEAS_MAX_PARTS])
        imask = int(part.get("inst_mute", 0)) & 0xFF
        if self.ideas_others_mute:
            imask |= (~(1 << (int(self.ideas_active_lane) & 7))) & 0xFF
        xp = part["inst_xpose"]
        for ev in part["events"]:
            if not isinstance(ev, (list, tuple)) or len(ev) < 4:
                continue
            ii = self._ideas_event_lane(ev)
            if imask & (1 << ii):
                continue
            es, em, evl, edur = float(ev[0]), int(ev[1]), int(ev[2]), float(ev[3])
            hit = (prev_s < 0.0 and es <= cur_step) or (prev_s >= 0.0 and prev_s < es <= cur_step)
            if hit:
                pm = max(24, min(108, em + int(xp[ii])))
                if hasattr(self.lib, "mp_mt_note"):
                    self.lib.mp_mt_note(ii, pm, max(1, min(127, evl)))
                    self.ideas_playing_offs.append((now + max(0.08, edur * step_dur), ii, pm))
                else:
                    self.lib.mp_note_track(pm, max(1, min(127, evl)), 0)
                    self.ideas_playing_offs.append((now + max(0.08, edur * step_dur), ii, pm))

    def _aj_fire(self, now, midi, vel, dur, stem=0, also=()):
        """Play a single Pad Mode note (plus optional chord tones) strictly on Synth Track 0."""
        # Cap simultaneous trigger bursts per tick to prevent voice stealing / audio stutters
        if getattr(self, "_aj_tick_fires", 0) >= 3:
            return
        self._aj_tick_fires = getattr(self, "_aj_tick_fires", 0) + 1
        # Wide-range musical octave excursion so ambient phrases breathe across high bells & deep bass
        cnt = getattr(self, "_aj_note_seq", 0) + 1
        self._aj_note_seq = cnt
        oct_jump = 0
        if cnt % 11 == 0:
            oct_jump = -12   # occasional deep bass anchor
        elif cnt % 7 == 0:
            oct_jump = 24    # shimmering crystalline top sparkle
        elif cnt % 4 == 0:
            oct_jump = 12    # airy upper octave answer
        elif cnt % 9 == 0:
            oct_jump = -12
        m0 = max(28, min(98, int(midi) + oct_jump))
        # Gently trim velocity on extreme high sparkles so highs stay silky, boost low anchors slightly
        v_adj = -8 if oct_jump >= 24 else (6 if oct_jump <= -12 else 0)
        v0 = max(24, min(122, int(vel) + v_adj))
        d0 = max(0.08, min(3.8, float(dur)))
        self.lib.mp_note_track(m0, v0, 0)
        self.autojam_chord_ring.append((now + d0, m0))
        for off in also:
            mc = max(24, min(108, int(m0 + off)))
            vc = max(20, min(112, int(v0 * 0.78)))
            self.lib.mp_note_track(mc, vc, 0)
            self.autojam_chord_ring.append((now + d0 * 1.08, mc))
        self.autojam_stems[stem & 3] = min(1.0, v0 / 115.0)
        self.autojam_last_chord = f"{ROOT_NAMES[m0 % 12]}{m0 // 12 - 1}"

    def tick_autojam(self, now):
        """v23: All 16 Lucid Rhythms visuals produce sound directly from exact phase-synced geometric trigger points."""
        if not self.autojam_mode:
            return
        if self.autojam_mel_note is not None and now >= self.autojam_mel_off_t:
            self._stop_autojam_mel_note()

        # Release expired overlapping synth ring notes (Track 0 only!)
        if self.autojam_chord_ring:
            keep = []
            for off_t, cm in self.autojam_chord_ring:
                if now >= off_t:
                    self.lib.mp_note_track(int(cm), 0, 0)
                else:
                    keep.append((off_t, cm))
            self.autojam_chord_ring = keep

        for si in range(4):
            self.autojam_stems[si] *= 0.90

        sc_id = int(self.autojam_scene) & 15
        ak = self.autojam_knobs
        en = max(0.0, min(1.0, ak["energy"] / 100.0))
        dn = max(0.0, min(1.0, ak["density"] / 100.0))
        mv = max(0.0, min(1.0, ak.get("movement", 55.0) / 100.0))
        ev = max(0.0, min(1.0, ak.get("evolve", 50.0) / 100.0))
        sp = max(0.0, min(1.0, ak["space"] / 100.0))
        hm = max(0.0, min(1.0, ak["harmony"] / 100.0))
        gl = max(0.0, min(1.0, ak["glitch"] / 100.0))
        vs = max(0.0, min(1.0, ak.get("vis", 68.0) / 100.0))

        # v24: Sculpt Synth voice distinctly per visual (caching pushes for smooth real-time perf!)
        if now >= self.autojam_next_t:
            self.autojam_next_t = now + 0.16
            # (base_cut, res, f1_type, atk, dec, sus, rel, dly_t, rev_scale, dly_scale, shim_scale, makeup)
            # f1_type: 0=LP, 1=BP, 2=HP, 3=NOTCH — musical cutoffs + makeup balance loudness across all 16 visuals!
            archetypes = (
                (3800, 14, 0,  2,  38, 12, 34, 34, 0.48, 0.36, 0.24, 0.62),  # 0 Space Pendulum: pure clean crystalline chimes
                (920,  14, 1,  1,  36, 36, 26, 26, 0.42, 0.34, 0.18, 1.50),  # 1 Hammer Waves: warm woody bandpass marimba
                (1500, 18, 0, 52,  72, 76, 82, 62, 0.84, 0.56, 0.62, 0.72),  # 2 Fading Scapes: vast slow ambient pad
                (5200, 16, 0,  1,  30, 12, 26, 33, 0.54, 0.44, 0.38, 0.62),  # 3 Void Harp: crisp plucked strings
                (360,  14, 2,  1,  34, 32, 30, 44, 0.62, 0.46, 0.52, 1.50),  # 4 Rain Serenade: luminous airy water droplets
                (1180, 26, 1,  8,  54, 42, 58, 58, 0.80, 0.54, 0.44, 1.25),  # 5 Golden Cave: hollow resonant BP cavern
                (720,  32, 0, 38,  82, 80, 88, 72, 0.86, 0.56, 0.48, 0.52),  # 6 Black Hole: dark sub-bass gravity drone
                (3600, 26, 3,  1,  20, 14, 18, 22, 0.34, 0.32, 0.18, 0.78),  # 7 Sine Rhythms: dry surgical notch clicks
                (2900, 22, 0, 30,  60, 62, 66, 48, 0.70, 0.46, 0.48, 0.54),  # 8 Mandala Drift: velvet blooming lotus
                (2200, 24, 3, 34,  66, 68, 74, 54, 0.74, 0.50, 0.56, 0.58),  # 9 Glass Tides: sweeping notch ocean wash
                (4800, 18, 0,  8,  52, 48, 56, 42, 0.60, 0.42, 0.44, 0.54),  # 10 Solar Orbit: bright triumphant chords
                (860,  20, 1,  2,  38, 38, 36, 66, 0.72, 0.78, 0.32, 1.50),  # 11 Echo Canyon: dub-delay BP stabs
                (560,  18, 2,  2,  40, 30, 46, 36, 0.66, 0.48, 0.76, 1.38),  # 12 Crystal Bloom: sparkling HP prism highs
                (860,  34, 0, 16,  46, 30, 52, 50, 0.74, 0.54, 0.28, 0.50),  # 13 Submerged: deep underwater dub-sonar
                (420,  18, 2,  1,  40, 24, 48, 30, 0.58, 0.38, 0.48, 1.05),  # 14 Phase Chimes: pure metallic HP chimes
                (1180, 14, 1,  2,  38, 36, 42, 40, 0.64, 0.46, 0.64, 1.50),  # 15 Starlight Pulse: twinkling BP cosmos
            )
            bc, br, bft, ba, bd, bs, brel, bdt, rs, ds, ss, mk = archetypes[sc_id]
            lp_cache = self._aj_last_pushed
            def push_aj(pid, val):
                v_f = float(val)
                prev = lp_cache.get(pid)
                thresh = 2.5 if pid == P_DELAY_TIME else 0.65
                if prev is None or abs(v_f - prev) > thresh or (pid == P_F1_TYPE and prev != v_f):
                    lp_cache[pid] = v_f
                    self.set_param(pid, v_f)
            # Decouple cutoff from K3 loudness so turning volume up/down keeps the archetype timbre intact
            lvl = max(0.0, min(100.0, (12.0 + mv * 76.0) * mk))
            cut = max(240.0, min(11500.0, bc * (0.72 + vs * 0.55)))
            res = max(4.0, min(76.0, br + ev * 18.0))
            atk = max(0.5, min(92.0, ba * (0.45 + (1.0 - gl) * 0.95)))
            dec = max(8.0, min(95.0, bd * (0.45 + gl * 1.25)))
            sus = max(0.0, min(92.0, bs * (0.5 + ev * 0.55)))
            rel = max(8.0, min(95.0, brel * (0.45 + max(sp, gl) * 1.05)))
            rev = max(0.0, min(92.0, sp * 88.0 * (0.60 + rs * 0.55)))
            dly = max(0.0, min(72.0, ev * 72.0 * (0.65 + ds * 0.55)))
            dly_t = max(12.0, min(92.0, bdt * (0.7 + (1.0 - en) * 0.5)))
            shim = max(0.0, min(90.0, vs * 82.0 * ss))
            cld = max(0.0, min(78.0, sp * 62.0 * rs))
            fb = max(12.0, min(80.0, 14.0 + ev * 60.0))
            spr = max(14.0, min(96.0, 26.0 + hm * 58.0))
            push_aj(P_SYNTH_LVL, lvl)
            push_aj(P_F1_TYPE, float(bft))
            push_aj(P_F1_CUTOFF, cut)
            push_aj(P_F1_RES, res)
            push_aj(P_ATK, atk)
            push_aj(P_DEC, dec)
            push_aj(P_SUS, sus)
            push_aj(P_REL, rel)
            push_aj(P_REVERB, rev)
            push_aj(P_DELAY_MIX, dly)
            push_aj(P_DELAY_TIME, dly_t)
            push_aj(P_SHIMMER, shim)
            push_aj(P_CLOUD, cld)
            push_aj(P_FEEDBACK, fb)
            push_aj(P_SPREAD, spr)
            self.ui["shimmer"] = shim
            self.ui["cloud"] = cld
            self.ui["feedback"] = fb
            self.ui["spread"] = spr

        if not self.playing:
            self.vis_trig_primed = False
            return

        root = int(self.ui.get("root", 0)) % 12
        oct_shift = int(self.octave) * 12
        sc_idx = int(self.ui.get("scale", 2)) % 12
        sc = OG_SCALES[0] if sc_idx == 0 else OG_SCALES[max(0, min(10, sc_idx - 1))]
        n_sc = len(sc)

        def note_at(base_oct, deg, oct_span=0):
            d = int(deg)
            return max(24, min(108, base_oct + root + sc[d % n_sc] + (d // n_sc + oct_span) * 12 + oct_shift))

        def harm_intervals(h_val, kind=0):
            if kind == 1 or h_val > 0.72:
                return (7, 12) if kind == 0 else (4 if sc_idx in (1, 3, 5) else 3, 7)
            if h_val > 0.42:
                return (7,)
            return ()

        # v24: Exact C timebase with ultra-slow curved tempo + K2 COUNT controls pendulum count!
        if sc_id == 0:
            tempo = 0.04 + (en ** 1.8) * 1.40
            prev_p_t = getattr(self, "aj_last_t", None)
            if prev_p_t is None or getattr(self, "aj_last_scene", -1) != 0:
                self.aj_last_t = now
                self.aj_last_scene = 0
                dt_p = 0.0
            else:
                dt_p = max(0.0, min(0.05, now - prev_p_t))
                self.aj_last_t = now
            self.aj_sim_t = getattr(self, "aj_sim_t", 0.0) + dt_p * tempo
            self._aj_tick_fires = 0
            n_outer = min(7, max(2, 2 + int(dn * 5.0 + 0.5)))
            n_inner = min(14, max(2, 2 + int(dn * 12.0 + 0.5)))
            phase_d = 0.014 + dn * 0.018
            sim_t = self.aj_sim_t
            decay_s = 0.4 + gl * 2.2
            mix_bc = hm
            for i in range(n_outer):
                omega = 0.62 + i * (0.045 + phase_d * 10.0)
                s = 1 if math.sin(omega * sim_t) >= 0.0 else -1
                if not self.vis_trig_primed:
                    self.pendulum_prev_signs[i] = s
                elif s != self.pendulum_prev_signs[i]:
                    self.pendulum_prev_signs[i] = s
                    if (1.0 - mix_bc) > 0.08:
                        midi = note_at(36, i)
                        vel = int(max(62, min(114, 78 + 30 * (1.0 - mix_bc * 0.5) - (i % 3) * 4)))
                        # Pure single bass pendulum note (no extra octave doubling!)
                        self._aj_fire(now, midi, vel, 0.45 + decay_s * 0.55, 0)
            for i in range(n_inner):
                idx = 7 + i
                omega = 1.08 + i * (0.06 + phase_d * 13.0)
                s = 1 if math.sin(omega * sim_t) >= 0.0 else -1
                if not self.vis_trig_primed:
                    self.pendulum_prev_signs[idx] = s
                elif s != self.pendulum_prev_signs[idx]:
                    self.pendulum_prev_signs[idx] = s
                    if mix_bc > 0.06:
                        midi = note_at(60, i, 0 if i < 10 else 1)
                        vel = int(max(56, min(104, 62 + 34 * mix_bc - (i % 4) * 3)))
                        self._aj_fire(now, midi, vel, 0.22 + decay_s * 0.40, 1)
            self.vis_trig_primed = True
            return

        # Visuals 1..15: smooth phase accumulator so turning SPEED knob NEVER jumps/bursts notes!
        k_spd = 0.06 + (en ** 1.8) * 1.55
        prev_aj_t = getattr(self, "aj_last_t", None)
        if prev_aj_t is None or getattr(self, "aj_last_scene", -1) != sc_id:
            self.aj_last_t = now
            self.aj_last_scene = sc_id
            dt_aj = 0.0
        else:
            dt_aj = max(0.0, min(0.05, now - prev_aj_t))
            self.aj_last_t = now
        self.aj_sim_t = getattr(self, "aj_sim_t", 0.0) + dt_aj * k_spd
        self._aj_tick_fires = 0
        st_t = self.aj_sim_t
        primed = self.vis_trig_primed
        ts = self.vis_trig_state
        tp = self.vis_trig_prev
        tau = math.tau

        def cross_sign(slot, val):
            s = 1 if val >= 0.0 else -1
            changed = primed and (s != ts[slot])
            ts[slot] = s
            return changed

        def wrap_phase(slot, p):
            wrapped = primed and (p < tp[slot])
            tp[slot] = p
            return wrapped

        if sc_id == 1:  # HAMMER WAVES: mallet bounces hitting marimba bars (abs(sin)==0 zero-crossings)
            nb = 10 + int(dn * 6.0)
            for i in range(nb):
                val = math.sin(st_t * (0.9 + i * (0.07 + ev * 0.09)))
                if cross_sign(i, val):
                    midi = note_at(48, i)
                    vel = int(82 + ev * 18 - (i % 3) * 6)
                    self._aj_fire(now, midi, vel, 0.14 + gl * 0.55, 0 if i < 4 else 1, harm_intervals(hm, 0) if i % 4 == 0 else ())

        elif sc_id == 2:  # FADING SCAPES: parallax mountain ridges cresting center line
            nl = 4 + int(dn * 3.0)
            for l in range(nl):
                fl = l / float(nl)
                val = math.sin(4.5 + st_t * (0.2 + fl * 0.22) + l * 1.9)
                if cross_sign(l, val):
                    midi = note_at(36 if l < 2 else 48, l * 2)
                    vel = int(76 + hm * 16 + (l % 2) * 6)
                    self._aj_fire(now, midi, vel, 1.4 + gl * 1.8, 2, harm_intervals(hm, 1))

        elif sc_id == 3:  # VOID HARP: vertical laser strings plucked across center bridge
            ns = 8 + int(dn * 8.0)
            for i in range(ns):
                val = math.sin(st_t * (0.45 + i * 0.12))
                if cross_sign(i, val):
                    midi = note_at(48, i)
                    vel = int(80 + (12 if i % 4 == 0 else 0) + hm * 10)
                    self._aj_fire(now, midi, vel, 0.35 + gl * 1.25, 1, (12,) if (hm > 0.65 and i % 3 == 0) else ())

        elif sc_id == 4:  # RAIN SERENADE: raindrops hitting water surface (p crosses 0.72)
            nd = min(18, 8 + int(dn * 10.0))
            for i in range(nd):
                p = math.fmod(st_t * (0.55 + (i % 5) * 0.14) + i * 0.19, 1.0)
                hit = 1 if p >= 0.72 else 0
                if primed and hit == 1 and ts[i] == 0:
                    if i % 6 == 0 and hm < 0.85:
                        self._aj_fire(now, note_at(48, i // 3), int(78 + ev * 14), 0.7 + gl * 1.1, 0)
                    else:
                        self._aj_fire(now, note_at(60 if i & 1 else 72, i), int(70 + (i % 4) * 7 + hm * 10), 0.18 + gl * 0.45, 2)
                ts[i] = hit

        elif sc_id == 5:  # GOLDEN CAVE: glowing lanterns crossing midpoint line
            np_c = 7 + int(dn * 5.0)
            for i in range(np_c):
                val = math.sin(st_t * (0.7 + i * 0.16) + i)
                if cross_sign(i, val):
                    midi = note_at(48 if i < 3 else 60, i)
                    vel = int(80 + (i % 3) * 6 + hm * 10)
                    self._aj_fire(now, midi, vel, 0.8 + gl * 1.4, 1, (7,) if hm > 0.3 else ())

        elif sc_id == 6:  # BLACK HOLE: orbiting particles crossing horizontal event horizon (sin(a))
            np_bh = min(16, 18 + int(dn * 12.0))
            for i in range(np_bh):
                a = st_t * (0.6 + (i % 5) * 0.18) + i * 0.72
                if cross_sign(i, math.sin(a)):
                    if i < 4:
                        self._aj_fire(now, note_at(36, i), int(84 + (1.0 - hm) * 24), 1.2 + gl * 2.0, 0, (-12,) if i == 0 else ())
                    elif hm > 0.25 and (i % 2 == 0):
                        self._aj_fire(now, note_at(60, i), int(68 + ev * 18 + (i % 3) * 5), 0.55 + gl * 1.1, 3)

        elif sc_id == 7:  # SINE RHYTHMS: Lissajous X/Y axis zero-crossings
            fx = 2.0 + math.floor(dn * 4.0)
            fy = 3.0 + math.floor(ev * 4.0)
            cu = st_t * 1.3
            sx = math.sin(cu * fx + st_t * 0.8)
            sy = math.sin(cu * fy + hm * 1.57)
            if cross_sign(0, sx):
                step = ts[2] % n_sc
                ts[2] = (ts[2] + 1) % 32
                self._aj_fire(now, note_at(36 if (ts[2] % 4 == 0) else 48, step), int(92 + (10 if ts[2] % 4 == 0 else 0)), 0.12 + gl * 0.35, 0)
            if cross_sign(1, sy):
                step = ts[3] % n_sc
                ts[3] = (ts[3] + 1) % 32
                self._aj_fire(now, note_at(60, step + int(fx)), int(76 + hm * 14), 0.10 + gl * 0.28, 1, (7,) if hm > 0.65 else ())

        elif sc_id == 8:  # MANDALA DRIFT: lotus petal rings aligning with zenith gate (CW & CCW safe!)
            petals = 6 + int(dn * 6.0)
            z_step = tau / float(petals)
            for ring in range(3):
                rot = st_t * (0.28 + ring * 0.14) * (-1.0 if (ring & 1) else 1.0)
                bkt = int(math.floor(rot / z_step))
                if primed and bkt != ts[ring]:
                    midi = note_at(48 if ring == 0 else (60 if ring == 1 else 72), ts[ring + 4])
                    ts[ring + 4] = (ts[ring + 4] + 1 + ring) % n_sc
                    self._aj_fire(now, midi, int(76 + (2 - ring) * 8 + hm * 8), 0.9 + gl * 1.4, ring, harm_intervals(hm, 1) if ring == 0 else ())
                ts[ring] = bkt

        elif sc_id == 9:  # GLASS TIDES: ocean sine wave crests crossing screen center
            nw = 5 + int(dn * 4.0)
            for r in range(nw):
                cs = math.sin(3.1415 * (1.2 + r * 0.24) + st_t * (0.5 + r * 0.16))
                if cross_sign(r, cs):
                    midi = note_at(48 if r < 2 else 60, r)
                    self._aj_fire(now, midi, int(76 + (r % 3) * 6 + hm * 8), 1.0 + gl * 1.5, 2, (7,) if hm > 0.45 else ())

        elif sc_id == 10:  # SOLAR ORBIT: rich planets (perihelion+aphelion) + orbiting moons
            n_planets = 5 + int(dn * 3.0)  # 5..8 planets
            for o in range(1, n_planets + 1):
                spd = 1.45 / (0.65 + 0.35 * float(o))
                a = st_t * spd + o * 1.45
                ap = (a % tau) / tau
                # Trigger both perihelion (0.0) and aphelion (0.5) for steady celestial flow
                ap2 = ((a + math.pi) % tau) / tau
                if wrap_phase(o * 2, ap):
                    base = 36 if o >= 6 else (48 if o >= 3 else 60)
                    self._aj_fire(now, note_at(base, o), int(78 + (10 if o <= 2 else 4) + hm * 8), 0.75 + gl * 1.4, 0 if o >= 5 else 1, harm_intervals(hm, 1 if o <= 3 else 0))
                elif wrap_phase(o * 2 + 1, ap2):
                    base = 48 if o >= 5 else 60
                    self._aj_fire(now, note_at(base, o + 2), int(68 + hm * 8), 0.50 + gl * 1.0, 2)
                # Each planet from o>=2 hosts 1-2 sparkling moons with faster harmonic chime triggers
                if o >= 2:
                    n_m = 2 if (o >= 4 and dn > 0.35) else 1
                    for m_i in range(n_m):
                        ma = st_t * (2.2 + 0.45 * o + m_i * 1.15) + o * 2.3 + m_i * 3.1
                        map_p = (ma % tau) / tau
                        if wrap_phase(20 + o * 2 + m_i, map_p):
                            self._aj_fire(now, note_at(72 if (m_i == 0 and o <= 4) else 60, o + m_i * 3), int(62 + (o % 3) * 6 + hm * 8), 0.36 + gl * 0.85, 2)

        elif sc_id == 11:  # ECHO CANYON: tunnel gates hitting camera + sonar pulse reset
            for d in range(7):
                z = math.fmod(st_t * 0.55 + d / 7.0, 1.0)
                if wrap_phase(d, z):
                    midi = note_at(48 if (d & 1) == 0 else 60, d)
                    self._aj_fire(now, midi, int(82 + ev * 14 - (d % 3) * 4), 0.20 + gl * 0.55, 0 if d < 2 else 1, (7,) if (hm > 0.5 and d % 3 == 0) else ())
            p_r = math.fmod(st_t * 0.9, 1.0)
            if wrap_phase(10, p_r):
                self._aj_fire(now, note_at(36, ts[12]), int(92 + ev * 12), 0.35 + gl * 0.5, 2)
                ts[12] = (ts[12] + 2) % n_sc

        elif sc_id == 12:  # CRYSTAL BLOOM: counter-rotating diagonal prism trigger lines slicing crystal clusters
            nc = 6 + int(dn * 5.0)
            diag_a = st_t * 0.58
            diag_b = -st_t * 0.42 + 1.5708
            for c_i in range(nc):
                ang = c_i * tau / float(nc) + st_t * 0.16
                hit_a = 1 if math.sin(ang - diag_a) >= 0.0 else -1
                hit_b = 1 if math.sin(ang - diag_b) >= 0.0 else -1
                if primed and ((ts[c_i] != hit_a) or (ts[20 + c_i] != hit_b)):
                    base = 72 if (c_i % 3 == 0) else (60 if (c_i & 1) else 48)
                    self._aj_fire(now, note_at(base, c_i), int(78 + (c_i % 3) * 6 + hm * 10), 0.45 + gl * 1.15, 2, harm_intervals(hm, 1) if c_i % 3 == 0 else ())
                ts[c_i] = hit_a
                ts[20 + c_i] = hit_b

        elif sc_id == 13:  # SUBMERGED: sonar pulse sweep + bubbles popping at surface
            son_p = math.fmod(st_t * 0.55, 1.0)
            if wrap_phase(0, son_p):
                self._aj_fire(now, note_at(36, ts[20]), int(88 + (1.0 - hm) * 20), 0.9 + gl * 1.5, 0)
                ts[20] = (ts[20] + 1) % n_sc
            nb = min(18, 10 + int(dn * 14.0))
            for i in range(nb):
                p = math.fmod(st_t * (0.28 + (i % 5) * 0.08) + i * 0.17, 1.0)
                pop = 1 if p >= 0.90 else 0
                if primed and pop == 1 and ts[i + 1] == 0:
                    self._aj_fire(now, note_at(60 if i & 1 else 48, i), int(70 + (i % 4) * 6 + ev * 10), 0.22 + gl * 0.55, 1)
                ts[i + 1] = pop

        elif sc_id == 14:  # PHASE CHIMES: hanging chime tubes crossing vertical center
            nt = 9 + int(dn * 6.0)
            for i in range(nt):
                sv = math.sin(st_t * (0.95 + i * 0.13))
                if cross_sign(i, sv):
                    midi = note_at(60 if i > 3 else 48, i)
                    vel = int(76 + (i % 4) * 5 + hm * 10)
                    self._aj_fire(now, midi, vel, 0.42 + gl * 1.35, 1, (7,) if (hm > 0.7 and i % 4 == 0) else ())

        else:  # 15: STARLIGHT PULSE: twin moving diagonal constellation scanlines intersecting orbiting stars
            ns = 10 + int(dn * 6.0)
            scan1 = st_t * 0.62 + 0.7854
            scan2 = -st_t * 0.39 + 2.3562
            for i in range(ns):
                a = i * tau / float(ns) + st_t * 0.12
                s1 = 1 if math.sin(a - scan1) >= 0.0 else -1
                s2 = 1 if math.sin(a - scan2) >= 0.0 else -1
                if primed and ((ts[i] == -1 and s1 == 1) or (ts[20 + i] == -1 and s2 == 1)):
                    base = 72 if (i % 4 == 0) else (60 if i % 2 else 48)
                    self._aj_fire(now, note_at(base, i), int(76 + (i % 4) * 6 + hm * 10), 0.22 + gl * 0.75, 2, (7, 12) if (hm > 0.65 and i % 5 == 0) else ())
                ts[i] = s1
                ts[20 + i] = s2

        self.vis_trig_primed = True

    def _lfo_gate_bar_interval(self, rate):
        """v23: Map LFO rate (0.1..20 Hz) short -> long for FX Gate bar-sync (1/4B..8BAR)."""
        r = float(rate)
        if r < 0.8:
            return 0.25, 0
        if r < 2.0:
            return 0.5, 1
        if r < 4.5:
            return 1.0, 2
        if r < 8.5:
            return 2.0, 3
        if r < 13.5:
            return 4.0, 4
        return 8.0, 5

    def _tick_lfo_gate_sync(self, now):
        """v23: When any LFO (1-4) targets 21 ('GATE SHP') with depth > 0, cycle FX Gate shape every X bars."""
        lfo_cfgs = (
            (int(self.ui.get("lfo_target", 0)), float(self.params.get(P_LFO_DEPTH, 0.0)), float(self.params.get(P_LFO_RATE, 2.2))),
            (int(self.ui.get("lfo2_target", 4)), float(self.ui.get("lfo2_depth", 0.0)), float(self.ui.get("lfo2_rate", 1.8))),
            (int(self.ui.get("lfo3_target", 6)), float(self.ui.get("lfo3_depth", 0.0)), float(self.ui.get("lfo3_rate", 0.6))),
            (int(self.ui.get("lfo4_target", 1)), float(self.ui.get("lfo4_depth", 0.0)), float(self.ui.get("lfo4_rate", 4.2))),
        )
        chosen = None
        for tgt, dep, rate in lfo_cfgs:
            if (tgt % len(LFO_TARGETS)) == 21 and dep > 1.0:
                chosen = (rate, dep)
                break
        if chosen is None:
            self._lfo_gate_last_bucket = -1
            self._lfo_gate_origin = None
            return
        # Run during transport PLAY OR while live playing/performing so Gate FX always responds!
        live_active = bool(self.playing or self.autojam_mode or self.held_notes or self.latch_notes or self.ext_midi_map or self.prog_playing_notes)
        if not live_active and self.page != "LFO":
            self._lfo_gate_last_bucket = -1
            self._lfo_gate_origin = None
            return
        if self._lfo_gate_origin is None:
            self._lfo_gate_origin = now
            self._lfo_gate_last_bucket = -1
        bars_per, _ = self._lfo_gate_bar_interval(chosen[0])
        bpm = max(40.0, float(self.bpm))
        bar_dur = (60.0 / bpm) * 4.0
        elapsed_bars = max(0.0, (now - self._lfo_gate_origin) / max(0.2, bar_dur))
        bucket = int(elapsed_bars / bars_per)
        if bucket != self._lfo_gate_last_bucket:
            self._lfo_gate_last_bucket = bucket
            # Ensure Gate depth is audible & visible if preset had it at 0%
            if float(self.ui.get("gate_depth", 0.0)) < 5.0:
                gd = max(65.0, min(100.0, chosen[1]))
                self.ui["gate_depth"] = gd
                self.set_param(P_GATE_DEPTH, gd)
            n_shapes = max(1, len(GATE_SHAPES) - 1)
            cur = int(self.ui.get("gate_shape", 0))
            nxt = (cur % n_shapes) + 1
            self.ui["gate_shape"] = nxt
            self.set_param(P_GATE_SHAPE, float(nxt))

    def jump_bank(self, step):
        if not self.bank_list:
            return
        cur_bid = str(self.presets[self.preset_idx].get("bank", "A")).upper() if self.presets else "A"
        cur_bi = 0
        for i, (bid, _, _) in enumerate(self.bank_list):
            if bid == cur_bid:
                cur_bi = i
                break
        nxt_bi = (cur_bi + (1 if step > 0 else -1)) % len(self.bank_list)
        bid, bname, first_idx = self.bank_list[nxt_bi]
        self.ui["bank_idx"] = nxt_bi
        self.apply_preset(first_idx, silent=True)
        self.show_hud(f"BANK {bid}: {bname[:16]}", 1.2)

    def save_bank_x_slot(self, slot, force_all=False):
        slot = max(0, min(BANK_X_SLOTS - 1, int(slot)))
        # When opened via long-press SETTINGS (save_bank_x_only), ALWAYS save full state to chosen slot!
        if not force_all and int(self.ui.get("save_mode", 0)) == 0 and str(slot) in self.bank_x:
            for cand in range(BANK_X_SLOTS):
                idx = (slot + cand) % BANK_X_SLOTS
                if str(idx) not in self.bank_x:
                    slot = idx
                    break
        snap = self.capture_snapshot()
        if not force_all and not int(self.ui.get("save_incl_fx", 1)) and isinstance(snap, dict):
            ui_d = snap.get("ui")
            if isinstance(ui_d, dict):
                for fk in ("shimmer", "cloud", "feedback", "space_era", "sat_mode",
                           "gate_shape", "gate_depth", "gate_smooth", "gate_rate",
                           "synth_dly_send", "synth_rev_send", "arp_dly_send", "arp_rev_send",
                           "prog_dly_send", "prog_rev_send", "synth_drive", "arp_drive", "prog_drive"):
                    ui_d.pop(fk, None)
        if not force_all and not int(self.ui.get("save_incl_arp", 1)) and isinstance(snap, dict):
            ui_d = snap.get("ui")
            if isinstance(ui_d, dict):
                for ak in ("arp_on", "arp_latch", "arp_mode", "arp_rate", "arp_oct",
                           "arp_density", "arp_gate", "arp_accent", "arp_preset",
                           "prog_style", "prog_bars", "prog_voicing", "prog_mode", "prog_preset"):
                    ui_d.pop(ak, None)
        self.bank_x[str(slot)] = snap
        self.ui["save_slot"] = slot
        self._save_json_dict(BANK_X_PATH, self.bank_x)
        self.save_flash_until = time.monotonic() + 0.6
        self.show_hud(f"SAVED BANK X{slot:03d}", 1.3)

    def memorise_or_recall(self):
        self.save_flash_until = time.monotonic() + 0.6
        if self.mem_snap is None:
            self.mem_snap = self.capture_snapshot()
            self.show_hud("MEMORISED | SHIFT+SETTINGS", 1.3)
        else:
            self.restore_snapshot(self.mem_snap, keep_latch=True)
            self.mem_snap = None
            self.show_hud("RECALLED LIVE SNAP", 1.3)

    def lock_store(self, slot):
        slot = max(0, min(LOCK_SLOTS - 1, int(slot)))
        self.lock_mem[str(slot)] = self.capture_snapshot()
        self._save_json_dict(LOCK_BANK_PATH, self.lock_mem)
        self.ui["lock_slot"] = slot
        self.show_hud(f"L{slot + 1:02d} SAVED", 1.4)

    def lock_recall(self, slot):
        slot = max(0, min(LOCK_SLOTS - 1, int(slot)))
        snap = self.lock_mem.get(str(slot))
        if snap:
            self.restore_snapshot(snap, keep_latch=True)
            self.ui["lock_slot"] = slot
            self.show_hud(f"L{slot + 1:02d} RECALLED", 1.4)
        else:
            self.show_hud(f"L{slot + 1:02d} EMPTY", 1.1)

    def lock_clear(self, slot):
        slot = max(0, min(LOCK_SLOTS - 1, int(slot)))
        existed = str(slot) in self.lock_mem
        self.lock_mem.pop(str(slot), None)
        self._save_json_dict(LOCK_BANK_PATH, self.lock_mem)
        self.ui["lock_slot"] = slot
        self.show_hud(f"L{slot + 1:02d} {'CLEARED' if existed else 'EMPTY'}", 1.3)

    def cancel_chain(self, msg="CHAIN CANCELLED"):
        had = self.chain_active or self.chain_holding
        self.chain_holding = False
        self.chain_active = False
        self.chain_last_bar = -1
        self.chain_last_slot = -1
        self.chain_pressed_any = False
        if had:
            self.show_hud(msg, 1.1)

    def _lock_save_click(self, slot):
        """Double-click safety for LOCK SAVE: 1st click arms slot, 2nd click within 2.2s overwrites."""
        slot = max(0, min(LOCK_SLOTS - 1, int(slot)))
        now = time.monotonic()
        if self.lock_save_arm == slot and (now - self.lock_save_arm_t) <= 2.2:
            self.lock_save_arm = -1
            self._push_undo()
            self.lock_store(slot)
        else:
            self.lock_save_arm = slot
            self.lock_save_arm_t = now
            verb = "OVERWRITE" if str(slot) in self.lock_mem else "SAVE"
            self.show_hud(f"CLICK L{slot + 1:02d} AGAIN TO {verb}", 2.0)

    def lock_exit(self):
        self.chain_holding = False
        self.chain_active = False
        self.chain_last_bar = -1
        self.chain_last_slot = -1
        self.lock_save_arm = -1
        dest = self.lock_prev_page if self.lock_prev_page and self.lock_prev_page != "LOCK" else "HOME"
        self.page = dest
        self.show_hud(f"LOCK OFF > {dest}", 1.0)

    def stop_transport(self, kill_all=False, skip_mode_exit=False):
        was_recording = self.recording
        self.playing = False
        self.recording = False
        self.rec_count_left = 0
        self.rec_last_beat_idx = -1
        self.rec_cur_bar = 0
        self.rec_active_notes.clear()
        self.lib.mp_set_playing(0)
        self._stop_arp_note()
        self._stop_prog_notes()
        for _, m in self.rec_playing_offs:
            self.lib.mp_note_track(int(m), 0, 0)
        self.rec_playing_offs.clear()
        self.chord_pad_notes.clear()
        self.notes_pad_map.clear()
        self.kb_pad_map.clear()
        self.ext_midi_map.clear()
        self.ext_sustain_held.clear()
        self.ext_sustain_down = False
        self.strip_notes_midi = None
        self.strip_scrub_idx = -1
        self.seq_held_pads.clear()
        self.seq_plocked_pads.clear()
        if self.chain_active or self.chain_holding:
            self.cancel_chain("STOP + CHAIN OFF")
        if self.ideas_mode:
            if was_recording:
                self._ideas_finish_take(time.monotonic(), auto_end=False)
            self._ideas_stop_playing_notes()
            self.ideas_rec_armed = False
            self.ideas_rec_accum = 0.0
            self.ideas_play_start_t = time.monotonic()
            self.ideas_last_step = -1.0
            self.ideas_last_beat = -1
        if self.autojam_mode and not skip_mode_exit:
            self.exit_autojam(msg="PAD VISUALS STOPPED")
        elif kill_all:
            # v21: Double-STOP resets ARP + LATCH + PROG OFF and restores current preset defaults!
            self.ui["arp_on"] = 0
            self.ui["arp_latch"] = 0
            self.ui["prog_style"] = 0
            self.ui["prog_mode"] = 0
            self._stop_prog_notes()
            self.latch_notes.clear()
            self.latch_clear_next = False
            self.arp_latch_oct_shift = 0
            self.arp_held_oct_shift = 0
            self.held_notes.clear()
            self.arp_has_input = False
            self.pitch_bend = 0.0
            self.mod_wheel = 0.0
            self.perform_fx = 0
            self.perform_held_pads.clear()
            self.notes_sched_q.clear()
            self.notes_pad_extra.clear()
            self.set_param(P_PITCH_BEND, 0.0)
            self.set_param(P_MOD_WHEEL, 0.0)
            self.set_param(P_PERF_FX, 0.0)
            if self.presets:
                self.apply_preset(self.preset_idx, silent=True)
            if hasattr(self.lib, "mp_panic"):
                self.lib.mp_panic()
            elif hasattr(self.lib, "mp_all_notes_off"):
                self.lib.mp_all_notes_off()
            self.show_hud("RESET: ARP/PROG/PRST", 1.3)
        else:
            if hasattr(self.lib, "mp_all_notes_off"):
                self.lib.mp_all_notes_off()
            self.held_notes.clear()
            self.show_hud("STOPPED", 0.9)
        self.prog_cur_bar = 0
        self.prog_last_bar = -1
        self.prog_key_trig_bar = 0
        self.arp_step_idx = 0
        self.rec_last_step = -1.0

    def _rec_step_now(self, now):
        bpm = max(40.0, float(self.bpm))
        step_dur = (60.0 / bpm) / 4.0
        total_steps = self._rec_loop_steps()
        return ((now - self.rec_loop_start) / max(0.02, step_dur)) % total_steps

    def _stop_arp_note(self):
        if self.arp_playing_note is not None:
            self.lib.mp_note_track(int(self.arp_playing_note), 0, 1)
            self.arp_playing_note = None

    def _stop_prog_notes(self):
        for m in self.prog_playing_notes:
            self.lib.mp_note_track(int(m), 0, 2)
        self.prog_playing_notes = []

    def _current_prog_bar(self, now):
        tot = max(4, min(16, int(self.ui["prog_bars"])))
        pmode = int(self.ui["prog_mode"]) % 3
        if pmode == 0:
            return self.prog_key_trig_bar % tot
        bpm = max(40.0, float(self.bpm))
        bar_dur = (60.0 / bpm) * 4.0
        return int((now - self.prog_start_t) / max(0.2, bar_dur)) % tot

    def _quantize_to_scale(self, midi):
        sc_idx = int(self.ui["scale"]) % 12
        if sc_idx == 0:
            return midi
        sc = OG_SCALES[sc_idx - 1]
        root = int(self.ui["root"]) % 12
        rel = (midi - root) % 12
        best = min(sc, key=lambda n: abs(n - rel))
        return midi - rel + best

    def tick_tracks(self, now):
        """Real 4-track harmonized PROG + ARP sequencer + LOCK chain + Smart Strip PB/MW + long-press & AUTO-JAM."""
        # v17: Long-press SETTINGS (>=0.7s) opens Bank X SAVE menu; short press does nothing
        if self.settings_hold_since is not None and not self.settings_hold_fired:
            if (now - self.settings_hold_since) >= 0.7:
                self.settings_hold_fired = True
                self.save_prev_page = self.page if self.page != "SAVE" else (self.save_prev_page or "HOME")
                self.save_bank_x_only = True
                self.save_confirm_open = False
                self.mixer_open = False
                self.browser_open = False
                if self.autojam_mode:
                    self.exit_autojam(to_page="SAVE", msg="")
                self.page = "SAVE"
                self.save_flash_until = now + 0.5
                self.show_hud("SAVE BANK X (4D: SLOT)", 1.3)
        # v18: Long-press ARP (>=0.6s) stops BOTH ARP + LATCH when active, or latches BOTH ON when off
        if self.arp_hold_since is not None and not self.arp_hold_fired:
            if (now - self.arp_hold_since) >= 0.6:
                self.arp_hold_fired = True
                if self.ui.get("arp_on") or self.ui.get("arp_latch"):
                    self.ui["arp_on"] = 0
                    self.ui["arp_latch"] = 0
                    self.latch_notes.clear()
                    self.latch_clear_next = False
                    self._stop_arp_note()
                    if self.page == "ARP":
                        ret_p = self.arp_prev_page if self.arp_prev_page and self.arp_prev_page != "ARP" else self._pop_page("HOME")
                        self.page = ret_p
                    self.show_hud("ARP + LATCH OFF", 1.1)
                else:
                    if self.autojam_mode:
                        self.exit_autojam(to_page="ARP", msg="ARP + LATCH ON")
                    else:
                        self._push_page("ARP")
                        self.arp_prev_page = self.page if self.page != "ARP" else (self.arp_prev_page or "HOME")
                        self.mixer_open = False
                        self.browser_open = False
                        self.page = "ARP"
                    self.ui["arp_on"] = 1
                    self.ui["arp_latch"] = 1
                    self.arp_next_t = now
                    self.show_hud("ARP + LATCH ON", 1.2)
        # v28: Hold FX for 3.5s -> reset all FX to original preset defaults (clearing any added FX)
        if self.fx_hold_since is not None and not self.fx_hold_fired:
            held = now - self.fx_hold_since
            if held >= 3.5:
                self.fx_hold_fired = True
                self._reset_fx_to_preset()
            elif held >= 0.5 and (now - self.fx_hold_last_hud) >= 0.15:
                self.fx_hold_last_hud = now
                self.show_hud(f"HOLD FX: RESET IN {max(0.0, 3.5 - held):.1f}S", 0.3)
        # v28: Hold SEQ for 3.5s -> clear ALL drum notes across all 8 voices x 64 steps + p-locks
        if self.seq_hold_since is not None and not self.seq_hold_fired:
            held = now - self.seq_hold_since
            if held >= 3.5:
                self.seq_hold_fired = True
                self._push_undo()
                for v_i in range(8):
                    for s_i in range(64):
                        self.lib.mp_set_drum_step(v_i, s_i, 0)
                self._clear_drum_step_fx()
                self.show_hud("ALL DRUMS CLEARED", 1.5)
            elif held >= 0.5 and (now - self.seq_hold_last_hud) >= 0.15:
                self.seq_hold_last_hud = now
                self.show_hud(f"HOLD SEQ: CLEAR IN {max(0.0, 3.5 - held):.1f}S", 0.3)
        self.tick_autojam(now)

        dt_w = max(0.0, min(0.1, now - self.wheel_last_t))
        self.wheel_last_t = now
        # Smart Strip owns pitch bend when selected; spring-return ONLY for touch strip (never fight external MIDI wheel!)
        if not self.pb_from_midi and not self.strip_touch_active and self.strip_mode == 1 and not self.pitch_down:
            new_pb = self.pitch_bend * max(0.0, 1.0 - min(1.0, dt_w * 14.0))
            if abs(new_pb) < 0.01:
                new_pb = 0.0
            if abs(new_pb - self.pitch_bend) > 0.002:
                self.pitch_bend = new_pb
                self.set_param(P_PITCH_BEND, float(self.pitch_bend))
        elif self.pitch_down and not self.strip_touch_active and self.strip_mode == 0:
            pb_target = -1.0 if self.shift_down else 1.0
            new_pb = self.pitch_bend + (pb_target - self.pitch_bend) * min(1.0, dt_w * 14.0)
            if abs(new_pb - self.pitch_bend) > 0.002:
                self.pitch_bend = new_pb
                self.set_param(P_PITCH_BEND, float(self.pitch_bend))

        bpm = max(40.0, float(self.bpm))
        pstyle = int(self.ui["prog_style"]) % len(PROG_DEFS)
        pbars = max(4, min(16, int(self.ui["prog_bars"])))
        pvoice = int(self.ui["prog_voicing"]) & 3
        pmode = int(self.ui["prog_mode"]) % 3
        root = int(self.ui["root"]) % 12
        scale = int(self.ui["scale"]) % 12

        # v12: Track FOLLOW view_bar when playing & BAR VIEW == FOLLOW
        if self.playing and int(self.ui.get("bar_view", 0)) == 0:
            self.ui["view_bar"] = (int(self.lib.mp_get_cur_step()) // 16) & 3

        # v24: Pad Mode is 100% standalone — bypass LFO Gate Sync, Notes, PROG, REC loop, and ARP completely!
        if self.sample_mode:
            self._tick_sample_seq(now)
            return
        if self.autojam_mode:
            return
        if self.ideas_mode:
            self.tick_ideas(now)
            return

        # v21: Tick LFO bar-sync FX Gate preset switching & NOTES strum/riff queue
        self._tick_lfo_gate_sync(now)
        if self.notes_sched_q:
            keep_nq = []
            for fire_t, is_on, nm, nv in self.notes_sched_q:
                if now >= fire_t:
                    self.lib.mp_note_track(int(nm), int(nv) if is_on else 0, 0)
                else:
                    keep_nq.append((fire_t, is_on, nm, nv))
            self.notes_sched_q = keep_nq

        # Track 3: Progression engine (immediately stops & resets playhead to 0 when pstyle == 0!)
        if pstyle == 0:
            if self.prog_playing_notes:
                self._stop_prog_notes()
            self.prog_cur_bar = 0
            self.prog_key_trig_bar = 0
            self.prog_last_bar = -1
            self.prog_start_t = now
            cur_bar = 0
            prog_info = resolve_prog_bar(0, 0, pbars, root, scale, pvoice)
        else:
            cur_bar = self._current_prog_bar(now)
            self.prog_cur_bar = cur_bar
            prog_info = resolve_prog_bar(pstyle, cur_bar, pbars, root, scale, pvoice)
        if prog_info.get("name"):
            self.autojam_last_chord = str(prog_info["name"])
        if pstyle == 0:
            pass
        elif self.playing or pmode == 0 or self.held_notes or self.latch_notes:
            if cur_bar != self.prog_last_bar and prog_info["notes"]:
                self._stop_prog_notes()
                p_oct = (int(self.ui.get("prog_oct_off", 0)) + int(self.octave)) * 12
                p_notes = [max(48, min(96, int(m) + p_oct)) for m in prog_info["notes"]]
                for m in p_notes:
                    self.lib.mp_note_track(m, 40, 2)
                self.prog_playing_notes = p_notes
                self.prog_last_bar = cur_bar
        elif self.prog_playing_notes:
            self._stop_prog_notes()
            self.prog_last_bar = -1

        # v12: LOCK Chain bar advancement
        if self.chain_active and self.chain_slots and self.playing:
            bar_dur = (60.0 / bpm) * 4.0
            c_bar = int(max(0.0, (now - self.rec_loop_start) / max(0.2, bar_dur)))
            if c_bar != self.chain_last_bar:
                self.chain_last_bar = c_bar
                self.chain_pos = c_bar % len(self.chain_slots)
                sl = self.chain_slots[self.chain_pos]
                # Skip redundant reload when the same slot repeats consecutively so live knob tweaks hold smoothly
                if sl != self.chain_last_slot:
                    self.chain_last_slot = sl
                    snap = self.lock_mem.get(str(sl))
                    if snap:
                        self.restore_snapshot(snap, keep_latch=True)
                        self.ui["lock_slot"] = sl

        # Release finished recorded loop notes
        if self.rec_playing_offs:
            keep = []
            for off_t, rm in self.rec_playing_offs:
                if now >= off_t:
                    self.lib.mp_note_track(int(rm), 0, 0)
                else:
                    keep.append((off_t, rm))
            self.rec_playing_offs = keep

        # OG Count-in & Metronome scheduler
        beat_dur = 60.0 / bpm
        if self.rec_count_left > 0:
            if now >= self.rec_count_next_t:
                ci_bar = int(self.ui.get("rec_countin", 1))
                total_ci = 4 if ci_bar == 1 else 8
                beat_num = total_ci - self.rec_count_left
                if hasattr(self.lib, "mp_trigger_metronome"):
                    self.lib.mp_trigger_metronome(1 if (beat_num % 4 == 0) else 0)
                self.rec_count_left -= 1
                self.rec_count_next_t = now + beat_dur
                if self.rec_count_left == 0:
                    self.playing = True
                    self.rec_loop_start = now + beat_dur
                    self.prog_start_t = self.rec_loop_start
                    self.rec_last_beat_idx = -1
                    self.lib.mp_set_playing(1)
                    self.show_hud("REC LIVE!", 0.9)
        elif self.playing:
            b_idx = int(max(0.0, (now - self.rec_loop_start) / max(0.1, beat_dur)))
            total_bars = REC_BAR_OPTS[max(0, min(len(REC_BAR_OPTS) - 1, int(self.ui.get("rec_bars", 1))))]
            self.rec_cur_bar = (b_idx // 4) % total_bars
            if b_idx != self.rec_last_beat_idx:
                self.rec_last_beat_idx = b_idx
                if self.ui.get("metro_on") and hasattr(self.lib, "mp_trigger_metronome"):
                    self.lib.mp_trigger_metronome(1 if (b_idx % 4 == 0) else 0)

        # Cross-mode recorded Synth loop playback (with global swing!)
        swing_frac = max(0.0, min(0.5, (float(self.ui.get("swing", 50.0)) - 50.0) / 50.0))
        if self.playing and self.rec_events:
            step_dur = (60.0 / bpm) / 4.0
            cur_s = self._rec_step_now(now)
            prev_s = self.rec_last_step
            if prev_s >= 0.0:
                total_st = self._rec_loop_steps()
                wrapped = cur_s < prev_s
                for stp, midi, vel, durs in self.rec_events:
                    eff_stp = (stp + (swing_frac * 0.66 if (int(stp) & 1) else 0.0)) % total_st
                    hit = (eff_stp > prev_s and eff_stp <= cur_s) if not wrapped else (eff_stp > prev_s or eff_stp <= cur_s)
                    if hit:
                        self.lib.mp_note_track(int(midi), int(vel), 0)
                        self.rec_playing_offs.append((now + max(0.06, durs * step_dur), int(midi)))
            self.rec_last_step = cur_s
        elif not self.playing:
            self.rec_last_step = -1.0

        # Track 2: Arpeggiator (strictly idle with zero animation unless input notes exist!)
        if self.arp_playing_note is not None and now >= self.arp_off_t:
            self._stop_arp_note()

        if not self.held_notes:
            self.arp_held_oct_shift = 0
        src_is_prog = False
        src_notes = self.latch_notes if self.ui["arp_latch"] else self.held_notes
        if not src_notes and pstyle > 0 and prog_info["notes"] and pmode in (1, 2) and self.playing:
            p_oct_a = int(self.octave) * 12
            src_notes = [max(24, min(108, int(m) + p_oct_a)) for m in prog_info["notes"]]
            src_is_prog = True
        self.arp_has_input = bool(src_notes)

        if not self.ui["arp_on"] or not src_notes:
            return

        rate_idx = int(self.ui["arp_rate"]) % len(ARP_RATES)
        base_dur = (60.0 / bpm) * ARP_BEAT_DIV[rate_idx]
        # Apply global swing to alternating ARP steps
        sw_mult = (1.0 + swing_frac * 0.66) if (self.arp_step_idx & 1) == 0 else (1.0 - swing_frac * 0.66)
        step_dur = max(0.025, base_dur * sw_mult)
        if now < self.arp_next_t:
            return
        self.arp_next_t = max(now + 0.005, (self.arp_next_t if self.arp_next_t > 0 else now) + step_dur)

        # Build octaved note pool
        octs = max(1, min(4, int(self.ui["arp_oct"])))
        base_pool = sorted(set(src_notes)) if int(self.ui["arp_mode"]) != 5 else list(src_notes)
        pool = [m + 12 * o for o in range(octs) for m in base_pool]
        if not pool:
            return
        # Density check
        dens = float(self.ui["arp_density"])
        if dens < 99.0 and self.arp_rng.uniform(0, 100) > dens:
            self.arp_step_idx += 1
            return

        am = int(self.ui["arp_mode"]) % len(ARP_MODES)
        n = len(pool)
        if am == 0:      # UP
            idx = self.arp_step_idx % n
        elif am == 1:    # DOWN
            idx = (n - 1) - (self.arp_step_idx % n)
        elif am == 2:    # UP/DN
            if n <= 1: idx = 0
            else:
                cyc = 2 * n - 2
                p = self.arp_step_idx % cyc
                idx = p if p < n else cyc - p
        elif am == 3:    # RAND (non-repeating when n > 1!)
            if n <= 1:
                idx = 0
            else:
                cands = [k for k in range(n) if k != self.arp_last_rand_idx]
                idx = self.arp_rng.choice(cands)
                self.arp_last_rand_idx = idx
        elif am == 4:    # RND WLK (true stochastic walk with jumps & no linear repetition)
            if n <= 1:
                idx = 0
            elif n == 2:
                idx = 1 - (self.arp_walk_idx & 1)
                self.arp_walk_idx = idx
            else:
                step_d = self.arp_rng.choice((-2, -1, 1, 2))
                nxt = (self.arp_walk_idx + step_d) % n
                if nxt == self.arp_walk_idx:
                    nxt = (nxt + 1) % n
                self.arp_walk_idx = nxt
                idx = nxt
        elif am == 5:    # ORDER
            idx = self.arp_step_idx % n
        else:            # ROTATE(S)=6, ROTATE(M)=7, ROTATE(F)=8
            rp = 2.4 if am == 6 else (0.75 if am == 7 else 0.22)
            rot = int(now / rp) % n
            idx = (self.arp_step_idx + rot) % n

        live_oct_off = 0 if src_is_prog else (int(self.arp_latch_oct_shift) if self.ui["arp_latch"] else int(self.arp_held_oct_shift))
        note = max(24, min(108, pool[idx] + (int(self.ui.get("arp_oct_off", 0)) + live_oct_off) * 12))
        # Optional harmony snap to scale when in AUTO LEAD mode
        if pstyle > 0 and pmode == 2:
            note = self._quantize_to_scale(note)
        acc = float(self.ui["arp_accent"]) / 100.0
        vel = int(84 + (38 * acc if (self.arp_step_idx & 3) == 0 else 0))
        self._stop_arp_note()
        self.lib.mp_note_track(int(note), max(1, min(127, vel)), 1)
        self.arp_playing_note = note
        gate_frac = max(0.2, min(0.95, float(self.ui["arp_gate"]) / 100.0))
        self.arp_off_t = now + base_dur * gate_frac
        self.arp_step_idx += 1

    def subs_for(self, page):
        if page == "HOME":
            return ["INSTRUMENT"]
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
        # v22: Preserve running/latched ARP seamlessly when switching presets or banks via 4D encoder
        keep_live_arp = (not self.autojam_mode) and bool(self.ui.get("arp_on")) and (bool(self.ui.get("arp_latch")) or bool(self.held_notes))
        was_arp_latch = 1 if self.ui.get("arp_latch") else 0
        was_latch_notes = list(self.latch_notes) if keep_live_arp else []
        was_latch_clear = bool(self.latch_clear_next) if keep_live_arp else False
        was_arp_oct_shift = int(self.arp_latch_oct_shift) if keep_live_arp else 0
        was_arp_next_t = float(self.arp_next_t)
        if not keep_live_arp:
            self._stop_arp_note()
        self.ui["lfo3_depth"] = 0.0
        self.ui["lfo3_rate"] = 1.0
        self.ui["lfo4_depth"] = 0.0
        self.ui["lfo4_rate"] = 1.0
        self.ui["gate_shape"] = 0
        self.ui["gate_depth"] = 80.0
        self.ui["gate_smooth"] = 25.0
        self.ui["gate_rate"] = 5
        self.ui["shimmer"] = 25.0
        self.ui["cloud"] = 28.0
        self.ui["feedback"] = 34.0
        self.ui["space_era"] = 1
        self.ui["sat_mode"] = 0
        self.ui["synth_fx_send"] = 100.0
        self.ui["arp_fx_send"] = 70.0
        self.ui["prog_fx_send"] = 40.0
        self.ui["synth_dly_send"] = 70.0
        self.ui["arp_dly_send"] = 80.0
        self.ui["prog_dly_send"] = 15.0
        self.ui["synth_rev_send"] = 65.0
        self.ui["arp_rev_send"] = 45.0
        self.ui["prog_rev_send"] = 45.0
        self.ui["synth_drive"] = 0.0
        self.ui["arp_drive"] = 0.0
        self.ui["prog_drive"] = 0.0
        self.ui["arp_on"] = 0
        self.ui["arp_latch"] = 0
        self.ui["gain_db"] = 0.0
        self.ui["tilt"] = 0.0
        self.ui["width"] = 100.0
        self.ui["punch"] = 20.0
        self.ui["glide"] = 0.0
        self.ui["swarm_depth"] = 0.0
        if not keep_live_arp:
            self.latch_notes.clear()
            self.latch_clear_next = False
            self.arp_latch_oct_shift = 0
        self.set_param(P_DRIVE, 0.0)
        self.set_param(P_PITCH_BEND, 0.0)
        self.pitch_bend = 0.0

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
            ("synthDlySend", "synth_dly_send"), ("synthRevSend", "synth_rev_send"),
            ("arpOn", "arp_on"), ("arpRate", "arp_rate"), ("arpMode", "arp_mode"),
        )
        for pk, uk in ui_map:
            if pk in p and p[pk] is not None:
                self.ui[uk] = p[pk]
        # Restore autosaved per-preset synth gain only if user tuned it independently
        saved_pg = self.preset_gains.get(str(idx))
        if saved_pg is not None:
            self.ui["gain_db"] = max(-12.0, min(12.0, float(saved_pg)))
        self._sync_extra_dsp()
        if self.autojam_mode:
            # v24: Keep freshly chosen preset strictly standalone inside Pad Mode
            self.ui["arp_on"] = 0
            self.ui["arp_latch"] = 0
            self.ui["gate_shape"] = 0
            self.arp_latch_oct_shift = 0
            self.set_param(P_GATE_SHAPE, 0.0)
            self._aj_last_pushed = {}
        elif keep_live_arp:
            self.ui["arp_on"] = 1
            self.ui["arp_latch"] = was_arp_latch
            self.latch_notes = was_latch_notes
            self.latch_clear_next = was_latch_clear
            self.arp_latch_oct_shift = was_arp_oct_shift
            self.arp_next_t = was_arp_next_t
        if not silent:
            tag = " [ARP]" if self.ui.get("arp_on") else ""
            self.show_hud(f"{p.get('name', f'PRESET {idx + 1}')}{tag}")

    def _reset_fx_to_preset(self):
        """v25: Hold FX 5s shortcut — reset all FX/LFO/Gate/Sends/Perform FX back to loaded preset defaults."""
        self._push_undo()
        p = self.presets[self.preset_idx] if self.presets else {}
        self.ui["lfo3_depth"] = 0.0
        self.ui["lfo3_rate"] = 1.0
        self.ui["lfo4_depth"] = 0.0
        self.ui["lfo4_rate"] = 1.0
        self.ui["lfo_target"] = int(p.get("lfoTarget", 0))
        self.ui["lfo_wave"] = int(p.get("lfoWave", 0))
        self.ui["lfo2_rate"] = float(p.get("lfo2Rate", 1.8))
        self.ui["lfo2_depth"] = float(p.get("lfo2Depth", 0.0))
        self.ui["lfo2_target"] = int(p.get("lfo2Target", 4))
        self.ui["lfo2_wave"] = int(p.get("lfo2Wave", 0))
        self.ui["gate_shape"] = int(p.get("gateShape", 0))
        self.ui["gate_depth"] = float(p.get("gateDepth", 80.0))
        self.ui["gate_smooth"] = float(p.get("gateSmooth", 25.0))
        self.ui["gate_rate"] = int(p.get("gateRate", 5))
        self.ui["shimmer"] = float(p.get("shimmer", 25.0))
        self.ui["cloud"] = float(p.get("cloud", 28.0))
        self.ui["feedback"] = float(p.get("feedback", 34.0))
        self.ui["space_era"] = int(p.get("spaceEra", 1))
        self.ui["sat_mode"] = int(p.get("satMode", 0))
        self.ui["synth_fx_send"] = 100.0
        self.ui["arp_fx_send"] = 70.0
        self.ui["prog_fx_send"] = 40.0
        self.ui["synth_dly_send"] = float(p.get("synthDlySend", 70.0))
        self.ui["arp_dly_send"] = 80.0
        self.ui["prog_dly_send"] = 15.0
        self.ui["synth_rev_send"] = float(p.get("synthRevSend", 65.0))
        self.ui["arp_rev_send"] = 45.0
        self.ui["prog_rev_send"] = 45.0
        self.ui["synth_drive"] = 0.0
        self.ui["arp_drive"] = 0.0
        self.ui["prog_drive"] = 0.0
        self.ui["tilt"] = float(p.get("tiltEq", 0.0))
        self.ui["width"] = float(p.get("msWidth", 100.0))
        self.ui["punch"] = float(p.get("punch", 20.0))
        self.perform_fx = 0
        self.perform_held_pads.clear()
        self.set_param(P_PERF_FX, 0.0)
        self.set_param(P_DELAY_MIX, float(p.get("delay", 0.0)))
        self.set_param(P_DELAY_TIME, float(p.get("delayTime", 38.0)))
        self.set_param(P_REVERB, float(p.get("reverb", 0.0)))
        self.set_param(P_DRIVE, float(p.get("drive", 0.0)))
        self.set_param(P_LFO_RATE, float(p.get("lfoRate", 2.2)))
        self.set_param(P_LFO_DEPTH, float(p.get("lfoDepth", 0.0)))
        self.set_param(P_GATE_SHAPE, float(self.ui["gate_shape"]))
        self.set_param(P_GATE_DEPTH, float(self.ui["gate_depth"]))
        self.set_param(P_GATE_SMOOTH, float(self.ui["gate_smooth"]))
        self.set_param(P_GATE_RATE, float(self.ui["gate_rate"]))
        self._lfo_gate_last_bucket = -1
        self._lfo_gate_origin = None
        self._sync_extra_dsp()
        self.show_hud("FX RESET TO PRESET", 1.5)

    def load_drum_pattern(self, pidx):
        if not self.drum_patterns:
            return
        self.drum_pat = pidx % len(self.drum_patterns)
        pat = self.drum_patterns[self.drum_pat]
        grid = pat.get("grid", [])
        for v in range(min(8, len(grid))):
            row = grid[v]
            # Tile 16-step pattern across all 64 steps (4 bars) so every bar grooves!
            for b in range(4):
                for s in range(min(16, len(row))):
                    self.lib.mp_set_drum_step(v, b * 16 + s, 1 if row[s] else 0)
        self.show_hud(f"PAT {self.drum_pat + 1}: {pat.get('name', self.drum_pat + 1)}")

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
            pfx = ("synth", "arp", "prog")[self.fx_target % 3]
            if sub == 1:
                # FX 2/4: REVERB
                return [("REV SND", "ui", f"{pfx}_rev_send", 0, 100, "%"),
                        ("REVERB", "p", P_REVERB, 0, 100, "%"),
                        ("SHIMMER", "ui", "shimmer", 0, 100, "%"),
                        ("SPACE", "ui", "space_era", 0, 4, "SE")]
            if sub == 2:
                # FX 3/4: TONE & MOD
                return [("CHORUS", "ui", "cloud", 0, 100, "%"),
                        ("TRK DRV", "ui", f"{pfx}_drive", 0, 100, "%"),
                        ("SAT MODE", "ui", "sat_mode", 0, 3, "SA"),
                        ("DRIVE", "p", P_DRIVE, 0, 100, "%")]
            if sub == 3:
                # FX 4/4: TRANCE GATE (always last page!)
                return [("SHAPE", "ui", "gate_shape", 0, len(GATE_SHAPES) - 1, "GS"),
                        ("DEPTH", "ui", "gate_depth", 0, 100, "%"),
                        ("SMOOTH", "ui", "gate_smooth", 0, 90, "%"),
                        ("RATE", "ui", "gate_rate", 0, len(GATE_RATES) - 1, "GR")]
            # FX 1/4: DELAY
            return [("DLY SND", "ui", f"{pfx}_dly_send", 0, 100, "%"),
                    ("DLY TIME", "p", P_DELAY_TIME, 5, 100, "DT"),
                    ("DLY MIX", "p", P_DELAY_MIX, 0, 100, "%"),
                    ("DLY FB", "ui", "feedback", 0, 95, "%")]
        if page == "SEL":
            if sub == 1:
                return [("FLT ENV", "p", P_F_ENV_AMT, -100, 100, "%"),
                        ("KEYFOLLOW", "ui", "f_keyfollow", 0, 100, "%"),
                        ("F2 ENV", "ui", "f2_env", -100, 100, "%"),
                        ("VEL SENS", "ui", "vel_sens", 0, 100, "%")]
            if sub == 2:
                return [("SWARM", "ui", "swarm_depth", 0, 100, "%"),
                        ("SWM RATE", "ui", "swarm_rate", 1, 80, "SR"),
                        ("GLIDE", "ui", "glide", 0, 85, "B"),
                        ("DETUNE", "p", P_DETUNE, 0, 100, "CT")]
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
            ow = int(self.params[P_OSC_WAVE]) % len(self.engines)
            if ow == 2:
                k3 = ("PULSE W", "p", P_PW, 5, 95, "%")
            elif ow == 5:
                k3 = ("WT POS", "p", P_PW, 0, 100, "%")
            elif ow == 6:
                k3 = ("FM INDEX", "p", P_PW, 0, 100, "%")
            elif ow == 7:
                k3 = ("FOLD AMT", "p", P_PW, 0, 100, "%")
            elif ow == 9:
                k3 = ("VOWEL", "p", P_PW, 0, 100, "VW")
            elif ow == 10:
                k3 = ("CHORD TP", "p", P_PW, 0, 100, "CTY")
            elif ow == 11:
                k3 = ("DAMPING", "p", P_PW, 0, 100, "%")
            else:
                k3 = ("SPREAD", "ui", "spread", 0, 100, "%")
            return [("OSC BAL", "ui", "osc_bal", 0, 100, "%"),
                    ("OSC2 PITCH", "ui", "osc2_semi", -24, 24, "SM"),
                    k3,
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
            max_lt = len(LFO_TARGETS) - 1
            max_lw = len(LFO_WAVES) - 1
            if sub == 1:
                ru = "LGB" if (int(self.ui.get("lfo2_target", 4)) % len(LFO_TARGETS)) == 21 else "HF"
                return [("BAR SYNC" if ru == "LGB" else "RATE", "ui", "lfo2_rate", 0.1, 20.0, ru),
                        ("DEPTH", "ui", "lfo2_depth", 0, 100, "%"),
                        ("DEST", "ui", "lfo2_target", 0, max_lt, "LT"),
                        ("SHAPE", "ui", "lfo2_wave", 0, max_lw, "LW")]
            if sub == 2:
                ru = "LGB" if (int(self.ui.get("lfo3_target", 6)) % len(LFO_TARGETS)) == 21 else "HF"
                return [("BAR SYNC" if ru == "LGB" else "RATE", "ui", "lfo3_rate", 0.1, 20.0, ru),
                        ("DEPTH", "ui", "lfo3_depth", 0, 100, "%"),
                        ("DEST", "ui", "lfo3_target", 0, max_lt, "LT"),
                        ("SHAPE", "ui", "lfo3_wave", 0, max_lw, "LW")]
            if sub == 3:
                ru = "LGB" if (int(self.ui.get("lfo4_target", 1)) % len(LFO_TARGETS)) == 21 else "HF"
                return [("BAR SYNC" if ru == "LGB" else "RATE", "ui", "lfo4_rate", 0.1, 20.0, ru),
                        ("DEPTH", "ui", "lfo4_depth", 0, 100, "%"),
                        ("DEST", "ui", "lfo4_target", 0, max_lt, "LT"),
                        ("SHAPE", "ui", "lfo4_wave", 0, max_lw, "LW")]
            ru = "LGB" if (int(self.ui.get("lfo_target", 0)) % len(LFO_TARGETS)) == 21 else "HF"
            return [("BAR SYNC" if ru == "LGB" else "RATE", "p", P_LFO_RATE, 0.1, 20.0, ru),
                    ("DEPTH", "p", P_LFO_DEPTH, 0, 100, "%"),
                    ("DEST", "ui", "lfo_target", 0, max_lt, "LT"),
                    ("SHAPE", "ui", "lfo_wave", 0, max_lw, "LW")]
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
                        ("HUMANIZE", "ui", "humanize", 0, 100, "%"),
                        ("PATTERN", "ui", "drum_pat", 0, max(0, len(self.drum_patterns) - 1), "PT")]
            if sub == 2:
                return [("VIEW BAR", "ui", "view_bar", 0, 3, "VB"),
                        ("DRM LOOP", "ui", "drm_loop", 0, 3, "DL"),
                        ("BAR VIEW", "ui", "bar_view", 0, 1, "BV"),
                        ("AUTO FILL", "ui", "auto_fill", 0, 3, "AF")]
            if sub == 3:
                return [("PROB", "ui", "drum_prob", 0, 100, "%"),
                        ("RETRIG", "ui", "drum_retrig", 1, 4, "RTG"),
                        ("NUDGE", "ui", "drum_nudge", -50, 50, "%"),
                        ("COND", "ui", "drum_cond", 0, len(COND_NAMES) - 1, "CND")]
            return [("TUNE", "ui", "drum_tune", -12, 12, "SM"),
                    ("DECAY", "ui", "drum_decay", 25, 200, "%"),
                    ("TONE", "ui", "drum_tone", 0, 100, "%"),
                    ("LEVEL", "ui", "drum_level", 0, 100, "%")]
        if page == "GLO":
            if sub == 1:
                return [("THEME", "ui", "theme", 0, 7, "TH"),
                        ("VOICE", "ui", "voice_mode", 0, 2, "VM"),
                        ("POLY", "ui", "poly", 1, 8, "V"),
                        ("AT DEST", "ui", "at_dest", 0, 5, "AT")]
            if sub == 2:
                return [("STYLE", "ui", "rand_style", 0, len(STYLE_NAMES) - 1, "ST"),
                        ("RANDOMIZE", "ui", "rand_trig", 0, 15, "RN"),
                        ("CHAOS", "ui", "rand_chaos", 20, 100, "%"),
                        ("BANK X", "ui", "save_slot", 0, BANK_X_SLOTS - 1, "SL")]
            if sub == 3:
                # v24: All 4 independent MIDI channels on GLO 4/5
                return [("SYNTH CH", "ui", "midi_synth_ch", 0, 16, "CH"),
                        ("ARP CH", "ui", "midi_arp_ch", 0, 16, "CH"),
                        ("PROG CH", "ui", "midi_prog_ch", 0, 16, "CH"),
                        ("DRUM CH", "ui", "midi_drum_ch", 0, 16, "CD")]
            if sub == 4:
                # v24: Screensaver idle time + OUT TRIM, BT MODE, SPARE slot on GLO 5/5
                return [("IDLE TIME", "ui", "ss_timeout", 0, len(SS_TIMEOUT_LABELS) - 1, "SS"),
                        ("OUT TRIM", "ui", "out_mode", 0, len(OUT_MODES) - 1, "OM"),
                        ("BT MODE", "ui", "bt_mode", 0, 3, "BT"),
                        ("SPARE", "ui", "ss_spare", 0, 0, "SP")]
            return [("ROOT", "ui", "root", 0, 11, "RK"),
                    ("SCALE", "ui", "scale", 0, len(SCALE_NAMES) - 1, "SC"),
                    ("MST TUNE", "ui", "master_tune", -12, 12, "SM"),
                    ("VEL CURVE", "ui", "vel_curve", 0, 3, "VC")]
        if page == "LOCK":
            return [("LOCK MODE", "ui", "lock_action", 0, 3, "LA"),
                    ("MEM SLOT", "ui", "lock_slot", 0, LOCK_SLOTS - 1, "LS"),
                    ("QUANTIZE", "ui", "lock_quant", 0, 2, "LQ"),
                    ("GLIDE", "ui", "glide", 0, 85, "B")]
        if page == "CHORD":
            return [("ROOT", "ui", "root", 0, 11, "RK"),
                    ("SCALE", "ui", "scale", 0, len(SCALE_NAMES) - 1, "SC"),
                    ("VOICING", "ui", "prog_voicing", 0, 3, "PV"),
                    ("CHORD EXT", "ui", "chord_ext", 0, 4, "CX")]
        if page == "REC":
            return [("BARS", "ui", "rec_bars", 0, len(REC_BAR_OPTS) - 1, "RB"),
                    ("AUTO ARM", "ui", "rec_auto_arm", 0, 1, "OF"),
                    ("REC MODE", "ui", "rec_quant", 0, 1, "RM"),
                    ("METRO", "ui", "metro_on", 0, 1, "OF")]
        # v22: 3-page MIXER (0=LEVELS, 1=MASTER BUS, 2=DRUM DUCK)
        if page == "MIXER":
            return [("SYNTH LVL", "p", P_SYNTH_LVL, 0, 100, "%"),
                    ("ARP LVL", "ui", "arp_lvl", 0, 100, "%"),
                    ("PROG LVL", "ui", "prog_lvl", 0, 100, "%"),
                    ("DRM LVL", "p", P_DRUM_LVL, 0, 100, "%")]
        if page == "MIXER_BUS_L":
            return [("TILT EQ", "ui", "tilt", -7, 7, "TQ"),
                    ("M/S WIDTH", "ui", "width", 0, 200, "%"),
                    ("PUNCH", "ui", "punch", 0, 100, "%"),
                    ("PATCH GN", "ui", "gain_db", -12, 12, "DB")]
        if page == "MIXER_BUS_R":
            max_pr = max(0, len(self.presets) - 1)
            return [("PAN MODE", "ui", "pan_mode", 0, 2, "PMD"),
                    ("LIM MODE", "ui", "lim_mode", 0, 2, "LMD"),
                    ("ARP PRST", "ui", "arp_preset", -1, max_pr, "PRST"),
                    ("PROG PRST", "ui", "prog_preset", -1, max_pr, "PRST")]
        if page == "MIXER_DUCK_L":
            return [("DUCK AMT", "ui", "duck_amt", 0, 100, "%"),
                    ("DUCK SRC", "ui", "duck_src", 0, 3, "DS"),
                    ("DUCK REL", "ui", "duck_rel", 60, 480, "MS"),
                    ("DRM BUS", "ui", "drm_bus", 0, 3, "DBU")]
        if page == "MIXER_DUCK_R":
            return [("ARP CUT", "ui", "arp_cutoff", 0, 100, "%"),
                    ("ARP DEC", "ui", "arp_decay", 10, 150, "%"),
                    ("PROG CUT", "ui", "prog_cutoff", 0, 100, "%"),
                    ("PROG DEC", "ui", "prog_decay", 10, 150, "%")]
        if page == "MIXER_SEND":
            return [("DUCK AMT", "ui", "duck_amt", 0, 100, "%"),
                    ("DUCK SRC", "ui", "duck_src", 0, 3, "DS"),
                    ("DUCK REL", "ui", "duck_rel", 60, 480, "MS"),
                    ("DRM BUS", "ui", "drm_bus", 0, 3, "DBU")]
        if page == "MIXER_VOICES_L":
            max_pr = max(0, len(self.presets) - 1)
            return [("ARP PRST", "ui", "arp_preset", -1, max_pr, "PRST"),
                    ("ARP CUT", "ui", "arp_cutoff", 0, 100, "%"),
                    ("ARP DEC", "ui", "arp_decay", 10, 150, "%"),
                    ("ARP SND", "ui", "arp_fx_send", 0, 100, "%")]
        if page == "MIXER_VOICES_R":
            max_pr = max(0, len(self.presets) - 1)
            return [("PROG PRST", "ui", "prog_preset", -1, max_pr, "PRST"),
                    ("PROG CUT", "ui", "prog_cutoff", 0, 100, "%"),
                    ("PROG DEC", "ui", "prog_decay", 10, 150, "%"),
                    ("PROG SND", "ui", "prog_fx_send", 0, 100, "%")]
        if page == "AUTOJAM_L":
            return list(PAD_VIS_KNOBS[self.autojam_scene & 15][0])
        if page == "AUTOJAM_R":
            return list(PAD_VIS_KNOBS[self.autojam_scene & 15][1])
        if page == "SAVE":
            # v21: 4 save-relevant settings for Bank X Save menu
            return [("BANK X", "ui", "save_slot", 0, BANK_X_SLOTS - 1, "SL"),
                    ("SAVE MODE", "ui", "save_mode", 0, 1, "SVM"),
                    ("INCL FX", "ui", "save_incl_fx", 0, 1, "OF"),
                    ("INCL ARP", "ui", "save_incl_arp", 0, 1, "OF")]
        if page == "MIXER_DUCK":
            return [("DUCK AMT", "ui", "duck_amt", 0, 100, "%"),
                    ("DUCK SRC", "ui", "duck_src", 0, 3, "DS"),
                    ("DUCK REL", "ui", "duck_rel", 60, 480, "MS"),
                    ("DRM BUS", "ui", "drm_bus", 0, 3, "DBU")]
        # HOME (single-page INSTRUMENT)
        if sub == 1:
            return [("PATCH GN", "ui", "gain_db", -12, 12, "DB"),
                    ("TILT EQ", "ui", "tilt", -7, 7, "TQ"),
                    ("M/S WIDTH", "ui", "width", 0, 200, "%"),
                    ("PUNCH", "ui", "punch", 0, 100, "%")]
        return [("CUTOFF 1", "p", P_F1_CUTOFF, 40, 12500, "HZ"),
                ("RESO 1", "p", P_F1_RES, 0, 100, "%"),
                ("CUTOFF 2", "p", P_F2_CUTOFF, 40, 12500, "HZ"),
                ("RESO 2", "p", P_F2_RES, 0, 100, "%")]

    def active_k58(self):
        if self.autojam_mode:
            return self.subpage_knobs("AUTOJAM_R", 0)
        if self.mixer_open and self.mixer_sub == 1:
            return self.subpage_knobs("MIXER_BUS_R", 0)
        if self.mixer_open and self.mixer_sub == 2:
            return self.subpage_knobs("MIXER_DUCK_R", 0)
        if self.chord_mode:
            return self.subpage_knobs("CHORD", 0)
        if self.page == "SEQ" and not self.browser_open:
            # v21: Keep View Bar group fixed on Screen 2 (K5-K8)!
            return self.subpage_knobs("SEQ", 2)
        if self.strip_mode == 2 and self.mod_down:
            return [
                ("MOD DEST", "ui", "mod_dest", 0, len(MOD_DESTS) - 1, "MD"),
                ("SPEED",  "vis", "intens", 0, 100, "%"),
                ("COLOR",  "vis", "hue", 0, 360, "DEG"),
                ("DEPTH",  "vis", "chaos", 0, 100, "%"),
            ]
        return [
            ("VISUAL", "vis", "kit", 0, len(self.vis_palettes), "VK"),
            ("SPEED",  "vis", "intens", 0, 100, "%"),
            ("COLOR",  "vis", "hue", 0, 360, "DEG"),
            ("DEPTH",  "vis", "chaos", 0, 100, "%"),
        ]

    def get_val(self, kind, key):
        if kind == "vis":
            return {"kit": self.vis_kit, "intens": self.vis_intens, "hue": self.vis_hue, "chaos": self.vis_chaos}[key]
        if kind == "aj":
            return self.autojam_knobs[key]
        if key == "drum_pat":
            return self.drum_pat
        if key == "rand_trig":
            return self.ui["rand_count"] % 16
        if self.page == "SEQ" and self.seq_held_pads and key in ("drum_prob", "drum_retrig", "drum_nudge", "drum_cond"):
            vb = int(self.ui.get("view_bar", 0)) & 3
            st_idx = vb * 16 + self.seq_held_pads[-1]
            short = key[5:]
            st_map = self.drum_step_fx[self.sel_drum & 7].get(st_idx)
            if st_map and short in st_map:
                return st_map[short]
        return self.params[key] if kind == "p" else self.ui[key]

    def fmt_val(self, val, unit):
        iv = int(round(val))
        if unit == "HZ": return f"{val / 1000:.1f}K" if val >= 1000 else f"{iv}HZ"
        if unit == "HF": return f"{val:.1f}HZ"
        if unit == "LGB":
            _, bi = self._lfo_gate_bar_interval(val)
            return LFO_GATE_BAR_LABELS[bi]
        if unit == "SVM": return SAVE_MODES[iv & 1]
        if unit == "SM": return f"{iv:+d}ST"
        if unit == "DT": return f"{val / 100:.2f}S"
        if unit == "MA": return _fmt_env_ms(val, 3000)
        if unit == "MF": return _fmt_env_ms(val, 2500)
        if unit == "MS": return f"{iv}MS"
        if unit == "SR": return f"{val * 0.05:.1f}HZ"
        if unit == "CT": return f"+{int(round(val * 0.78))}C"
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
        if unit == "GR": return GATE_RATES[iv % len(GATE_RATES)]
        if unit == "VW": return VOWEL_NAMES[min(4, max(0, int(val / 25.0)))]
        if unit == "CTY": return CHORD_ENG_NAMES[min(7, max(0, int(val * 0.0799)))]
        if unit == "LT": return LFO_TARGETS[iv % len(LFO_TARGETS)]
        if unit == "LW": return LFO_WAVES[iv % len(LFO_WAVES)]
        if unit == "AM": return ARP_MODES[iv % len(ARP_MODES)]
        if unit == "AR": return ARP_RATES[iv % len(ARP_RATES)]
        if unit == "AJS": return AUTOJAM_SCENES[iv % len(AUTOJAM_SCENES)][0][:12]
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
        if unit == "PT":
            if self.drum_patterns:
                return str(self.drum_patterns[iv % len(self.drum_patterns)].get("name", f"P{iv + 1}")).upper()[:9]
            return f"P{iv + 1}"
        if unit == "SL":
            slot_d = self.bank_x.get(str(iv))
            if isinstance(slot_d, dict) and slot_d.get("name"):
                return str(slot_d["name"]).upper()[:8]
            mark = "*" if str(iv) in self.bank_x else ""
            return f"X{iv:03d}{mark}"
        if unit == "LS":
            lk_d = self.lock_mem.get(str(iv))
            if isinstance(lk_d, dict) and lk_d.get("preset_name"):
                return f"{iv + 1}:{str(lk_d['preset_name']).upper()[:6]}"
            mark = "*" if str(iv) in self.lock_mem else ""
            return f"L{iv + 1}{mark}"
        if unit == "LA": return f"{(iv % 4) + 1}.{LOCK_ACTIONS[iv % 4]}"
        if unit == "LQ": return LOCK_QUANTS[iv % 3]
        if unit == "RB": return f"{REC_BAR_OPTS[max(0, min(len(REC_BAR_OPTS) - 1, iv))]} BAR"
        if unit == "RM": return REC_MODE_OPTS[iv & 1]
        if unit == "RTG": return f"{max(1, min(4, iv))}X"
        if unit == "CND": return COND_NAMES[iv % len(COND_NAMES)]
        if unit == "MD": return MOD_DESTS[iv & 7]
        if unit == "RSY": return REC_SYNC_OPTS[iv % 3]
        if unit == "RCI": return REC_COUNTIN_OPTS[iv % 3]
        if unit == "BK":
            bk = self.banks[iv % len(self.banks)]
            bid = bk.get("id", "A")
            bnm = str(bk.get("name", "")).split("&")[0].strip().split(" ")[0]
            return f"{bid}:{bnm[:6].upper()}" if bnm else bid
        if unit == "RK": return ROOT_NAMES[iv % 12]
        if unit == "SC": return SCALE_NAMES[iv % len(SCALE_NAMES)]
        if unit == "CR": return CHORD_NAMES[iv % len(CHORD_NAMES)]
        if unit == "CX": return CHORD_EXTS[iv % len(CHORD_EXTS)]
        if unit == "VC": return VEL_CURVES[iv % len(VEL_CURVES)]
        if unit == "PMD": return PAN_MODES[iv % len(PAN_MODES)]
        if unit == "LMD": return LIM_MODES[iv % len(LIM_MODES)]
        if unit == "TH": return THEME_NAMES[iv % 8]
        if unit == "VM": return VOICE_MODES[iv % 3]
        if unit == "AT": return AT_DESTS[iv % 6]
        if unit == "ST": return STYLE_NAMES[iv % len(STYLE_NAMES)]
        if unit == "RN": return f"GEN #{self.ui['rand_count']}" if self.ui["rand_count"] else "TURN!"
        if unit == "CH": return "OMNI" if iv == 0 else str(iv)
        if unit == "CD": return "OFF" if iv == 0 else str(iv)
        if unit == "SS": return SS_TIMEOUT_LABELS[iv % len(SS_TIMEOUT_LABELS)]
        if unit == "SP": return "READY"
        if unit == "BT": return BT_MODES[iv & 3]
        if unit == "OM": return OUT_MODES[iv % len(OUT_MODES)]
        if unit == "OF": return "ON" if iv else "OFF"
        if unit == "OC": return f"{iv} OCT"
        if unit == "V": return f"{iv}V"
        if unit == "AV": return "SAME" if iv < 0 else self.engines[iv % len(self.engines)][:8]
        if unit == "PRST":
            if iv < 0 or not self.presets:
                return "SAME"
            return str(self.presets[iv % len(self.presets)].get("name", "PRST"))[:10]
        if unit == "B": return str(iv)
        return f"{iv}{unit}"

    def on_knob(self, knob, delta):
        if not delta:
            return
        if self.screensaver_on and abs(delta) < 2:
            # Ignore +-1 capacitive/encoder jitter while screensaver is active
            return
        self._wake_screensaver()
        if self.sample_mode and (self.sample_sub & 3) == 3:
            self._sample_on_knob(knob, delta)
            return
        if self.ideas_mode:
            if self.recording and self.playing:
                self.ideas_rec_knobs = min(99, self.ideas_rec_knobs + 1)
            self._ideas_on_knob(knob, delta)
            return
        if self.autojam_mode:
            k14_page = "AUTOJAM_L"
        elif self.mixer_open:
            k14_page = ("MIXER", "MIXER_BUS_L", "MIXER_DUCK_L")[self.mixer_sub % 3]
        else:
            k14_page = self.page
        specs = self.subpage_knobs(k14_page, 0 if (self.mixer_open or self.autojam_mode) else self.cur_sub()) if knob < 4 else self.active_k58()
        label, kind, key, lo, hi, unit = specs[knob % 4]
        now = time.monotonic()
        idle = now - self.knob_time[knob]
        self.knob_time[knob] = now

        discrete_units = (
            "FT", "RT", "SE", "SA", "SW", "GS", "GR", "LT", "LW", "AM", "AR", "AJS", "PS", "PV", "PM",
            "BR", "VB", "DL", "BV", "AF", "DS", "DBU", "BK", "RK", "SC", "CR", "CX", "VC", "PMD", "LMD",
            "TH", "VM", "AT", "ST", "CH", "CD", "BT", "OM", "OF", "OC", "V", "AV", "PRST", "LS", "LA", "LQ",
            "RB", "RM", "RTG", "CND", "MD", "RSY", "RCI", "VK", "PT", "RN",
        )
        is_discrete = (unit in discrete_units) or (key in ("drum_pat", "rand_trig", "euc_hits"))
        if is_discrete:
            # Equal-width detent steps: NO acceleration, NO swallowed slow ticks, NO overshoot!
            if idle > 0.45:
                self.knob_rest[knob] = 0.0
                self.knob_speed[knob] = 0.0
            span = max(2, int(round(hi - lo)) + 1)
            if span <= 2:
                detent = 18.0
            elif span <= 5:
                detent = 16.0
            elif span <= 10:
                detent = 12.0
            elif span <= 20:
                detent = 10.0
            else:
                detent = 8.0
            self.knob_rest[knob] += float(delta)
            if abs(self.knob_rest[knob]) < detent:
                return
            step_dir = 1 if self.knob_rest[knob] > 0 else -1
            self.knob_rest[knob] = 0.0
            steps = step_dir
        else:
            if idle > 0.25:
                self.knob_speed[knob] = 0.0
                self.knob_rest[knob] = 0.0
                idle = 0.25
            speed = abs(delta) / max(idle, 0.002)
            self.knob_speed[knob] = 0.6 * self.knob_speed[knob] + 0.4 * speed
            gain = 1.0 + min(KNOB_ACCEL_MAX - 1.0, (self.knob_speed[knob] / KNOB_ACCEL_REF) ** 1.4)
            self.knob_rest[knob] += delta * gain
            steps = int(self.knob_rest[knob] / KNOB_COUNTS_PER_DETENT)
            if not steps:
                return
            self.knob_rest[knob] -= steps * KNOB_COUNTS_PER_DETENT

        if kind == "vis":
            if key == "kit":
                self.vis_kit = (self.vis_kit + (1 if steps > 0 else -1)) % (len(self.vis_palettes) + 1)
                self.show_hud(f"VISUAL: {self.fmt_val(self.vis_kit, 'VK')}", 1.1)
            elif key == "intens":
                self.vis_intens = max(0, min(100, self.vis_intens + steps * 2))
            elif key == "hue":
                self.vis_hue = (self.vis_hue + steps * 6) % 360
            else:
                self.vis_chaos = max(0, min(100, self.vis_chaos + steps * 2))
            return
        if kind == "aj":
            if key == "style":
                nv = int(max(0, min(len(AUTOJAM_SCENES) - 1, round(self.autojam_knobs.get("style", 0.0) + (1 if steps > 0 else -1)))))
                self._apply_autojam_scene(nv)
                return
            if key == "prog_key":
                nv = max(lo, min(hi, round(self.autojam_knobs[key] + (1 if steps > 0 else -1))))
                self.autojam_knobs[key] = nv
                if int(nv) == 0:
                    self._stop_autojam_voices()
                    self.autojam_last_chord = "OFF"
                    self.show_hud("PROG: OFF", 0.9)
                else:
                    self.show_hud(f"PROG: {PROG_STYLES[int(nv) % len(PROG_STYLES)]}", 0.9)
            else:
                nv = max(lo, min(hi, self.autojam_knobs[key] + steps * 2.0))
                self.autojam_knobs[key] = nv
                # Keep legacy mirrors synchronized cleanly
                if key == "energy":
                    self.autojam_knobs["melody"] = max(0.0, min(100.0, nv * 0.65 + self.autojam_knobs.get("harmony", 60.0) * 0.35))
                elif key == "evolve":
                    self.autojam_knobs["mutate"] = nv
                elif key == "harmony":
                    self.autojam_knobs["mood"] = nv
                    self.autojam_knobs["feel"] = max(15.0, min(100.0, nv * 0.6 + (100.0 - self.autojam_knobs.get("glitch", 12.0)) * 0.4))
                elif key == "glitch":
                    self.autojam_knobs["feel"] = max(15.0, min(100.0, self.autojam_knobs.get("harmony", 60.0) * 0.6 + (100.0 - nv) * 0.4))
            return
        if key == "rand_trig":
            self._push_undo()
            self.randomize_patch()
            return
        if key == "drum_pat":
            self._push_undo()
            self.load_drum_pattern(self.drum_pat + (1 if steps > 0 else -1))
            return
        cur = self.get_val(kind, key)
        if unit == "LGB":
            stops = (0.4, 1.4, 3.2, 6.5, 11.0, 17.0)
            _, bi = self._lfo_gate_bar_interval(cur)
            nbi = max(0, min(len(stops) - 1, bi + (1 if steps > 0 else -1)))
            nv = stops[nbi]
            self._lfo_gate_origin = time.monotonic()
            self._lfo_gate_last_bucket = -1
        elif unit == "HZ":
            nv = cur * (1.035 ** steps)
        elif unit in ("HF", "DB"):
            nv = cur + steps * 0.25
        elif is_discrete or unit in ("SL", "AC", "RO", "BPM", "SM", "SVM", "TQ"):
            nv = round(cur + (1 if steps > 0 else -1))
        else:
            nv = cur + steps * 1.5
        nv = max(lo, min(hi, nv))
        if self.page == "SEQ" and self.seq_held_pads and key in ("drum_prob", "drum_retrig", "drum_nudge", "drum_cond"):
            # v14: Elektron per-step p-lock while pad(s) are held!
            dv = self.sel_drum & 7
            vb = int(self.ui.get("view_bar", 0)) & 3
            short = key[5:]
            field_id = {"prob": 0, "retrig": 1, "nudge": 2, "cond": 3}[short]
            vname = self.drum_names[dv % len(self.drum_names)]
            for hp in list(self.seq_held_pads):
                st_idx = vb * 16 + hp
                self.lib.mp_set_drum_step(dv, st_idx, 1)
                self.drum_step_fx[dv].setdefault(st_idx, {})[short] = int(round(nv))
                if hasattr(self.lib, "mp_set_drum_step_fx"):
                    self.lib.mp_set_drum_step_fx(dv, st_idx, field_id, int(round(nv)))
                self.seq_plocked_pads.add(hp)
            st_disp = vb * 16 + self.seq_held_pads[-1] + 1
            self.show_hud(f"P-LOCK {vname} S{st_disp:02d}: {label} {self.fmt_val(nv, unit)}", 1.1)
            return
        if kind == "p":
            self.set_param(key, nv)
            if key == P_BPM:
                self.bpm = float(nv)
        else:
            self.ui[key] = nv
            ui_to_dsp = {
                "voice_mode": (P_VOICE_MODE, int(nv) % 3),
                "glide": (P_GLIDE, float(nv)),
                "at_dest": (P_AT_DEST, int(nv) % 6),
                "poly": (P_POLY_MAX, int(nv)),
                "prog_lvl": (P_PROG_LVL, float(nv)),
                "arp_lvl": (P_ARP_LVL, float(nv)),
                "osc_bal": (P_OSC_BAL, float(nv)),
                "osc2_semi": (P_OSC2_SEMI, float(nv)),
                "spread": (P_SPREAD, float(nv)),
                "shimmer": (P_SHIMMER, float(nv)),
                "cloud": (P_CLOUD, float(nv)),
                "feedback": (P_FEEDBACK, float(nv)),
                "space_era": (P_SPACE_ERA, int(nv) % len(SPACE_ERAS)),
                "sat_mode": (P_SAT_MODE, int(nv) & 3),
                "gate_shape": (P_GATE_SHAPE, int(nv) % len(GATE_SHAPES)),
                "gate_depth": (P_GATE_DEPTH, float(nv)),
                "gate_smooth": (P_GATE_SMOOTH, float(nv)),
                "gate_rate": (P_GATE_RATE, int(nv) & 7),
                "tilt": (P_TILT, float(nv)),
                "width": (P_WIDTH, float(nv)),
                "punch": (P_PUNCH, float(nv)),
                "sub_wave": (P_SUB_WAVE, int(nv) % 3),
                "ring_mod": (P_RING_MOD, float(nv)),
                "osc_sync": (P_OSC_SYNC, 1 if nv else 0),
                "fm_amt": (P_FM_AMT, float(nv)),
                "uni_pan": (P_UNI_PAN, float(nv)),
                "f_balance": (P_F_BALANCE, float(nv)),
                "f_keyfollow": (P_F_KEYFOLLOW, float(nv)),
                "f2_env": (P_F2_ENV, float(nv)),
                "vel_sens": (P_VEL_SENS, float(nv)),
                "lfo_wave": (P_LFO1_WAVE, int(nv) % len(LFO_WAVES)),
                "lfo_target": (P_LFO1_TARGET, int(nv) % len(LFO_TARGETS)),
                "lfo2_rate": (P_LFO2_RATE, float(nv)),
                "lfo2_depth": (P_LFO2_DEPTH, float(nv)),
                "lfo2_wave": (P_LFO2_WAVE, int(nv) % len(LFO_WAVES)),
                "lfo2_target": (P_LFO2_TARGET, int(nv) % len(LFO_TARGETS)),
                "lfo3_rate": (P_LFO3_RATE, float(nv)),
                "lfo3_depth": (P_LFO3_DEPTH, float(nv)),
                "lfo3_wave": (P_LFO3_WAVE, int(nv) % len(LFO_WAVES)),
                "lfo3_target": (P_LFO3_TARGET, int(nv) % len(LFO_TARGETS)),
                "lfo4_rate": (P_LFO4_RATE, float(nv)),
                "lfo4_depth": (P_LFO4_DEPTH, float(nv)),
                "lfo4_wave": (P_LFO4_WAVE, int(nv) % len(LFO_WAVES)),
                "lfo4_target": (P_LFO4_TARGET, int(nv) % len(LFO_TARGETS)),
                "swarm_depth": (P_SWARM_DEPTH, float(nv)),
                "swarm_rate": (P_SWARM_RATE, float(nv)),
                "swing": (P_SWING, float(nv)),
                "humanize": (P_HUMANIZE, float(nv)),
                "drm_loop": (P_DRM_LOOP, int(nv) & 3),
                "auto_fill": (P_AUTO_FILL, int(nv) & 3),
                "pan_mode": (P_PAN_MODE, int(nv) % 3),
                "lim_mode": (P_LIM_MODE, int(nv) % 3),
                "master_tune": (P_MASTER_TUNE, float(nv)),
                "duck_amt": (P_DUCK_AMT, float(nv)),
                "duck_src": (P_DUCK_SRC, int(nv) & 3),
                "duck_rel": (P_DUCK_REL, float(nv)),
                "drm_bus": (P_DRM_BUS, int(nv) & 3),
                "mod_dest": (P_MOD_DEST, int(nv) & 7),
                "synth_fx_send": (P_SYNTH_FX_SEND, float(nv)),
                "arp_fx_send": (P_ARP_FX_SEND, float(nv)),
                "prog_fx_send": (P_PROG_FX_SEND, float(nv)),
                "arp_voice": (P_ARP_VOICE, float(int(nv))),
                "arp_cutoff": (P_ARP_CUTOFF, float(nv)),
                "arp_decay": (P_ARP_DECAY, float(nv)),
                "prog_voice": (P_PROG_VOICE, float(int(nv))),
                "prog_cutoff": (P_PROG_CUTOFF, float(nv)),
                "prog_decay": (P_PROG_DECAY, float(nv)),
                "synth_dly_send": (P_SYNTH_DLY_SEND, float(nv)),
                "arp_dly_send": (P_ARP_DLY_SEND, float(nv)),
                "prog_dly_send": (P_PROG_DLY_SEND, float(nv)),
                "synth_rev_send": (P_SYNTH_REV_SEND, float(nv)),
                "arp_rev_send": (P_ARP_REV_SEND, float(nv)),
                "prog_rev_send": (P_PROG_REV_SEND, float(nv)),
                "synth_drive": (P_SYNTH_DRIVE, float(nv)),
                "arp_drive": (P_ARP_DRIVE, float(nv)),
                "prog_drive": (P_PROG_DRIVE, float(nv)),
            }
            if key in ("arp_preset", "prog_preset"):
                self._apply_track_preset("arp" if key == "arp_preset" else "prog", int(nv))
            elif key in ui_to_dsp:
                pid, pval = ui_to_dsp[key]
                self.set_param(pid, pval)
                if key == "mod_dest":
                    self.show_hud(f"MOD DEST: {MOD_DESTS[int(nv) & 7]}", 1.0)
            elif key in ("drum_tune", "drum_decay", "drum_tone", "drum_level"):
                kind_map = {"drum_tune": 0, "drum_decay": 1, "drum_tone": 2, "drum_level": 3}
                short = key[5:]
                self.drum_params[self.sel_drum & 7][short] = float(nv)
                if hasattr(self.lib, "mp_set_drum_voice_param"):
                    self.lib.mp_set_drum_voice_param(self.sel_drum & 7, kind_map[key], ctypes.c_float(float(nv)))
                if key == "drum_level":
                    self._save_drum_kit_levels()
                if self.page == "SEQ" and self.seq_held_pads:
                    for hp in list(self.seq_held_pads):
                        self.seq_plocked_pads.add(hp)
            elif key in ("drum_prob", "drum_retrig", "drum_nudge", "drum_cond"):
                short = key[5:]
                self.drum_params[self.sel_drum & 7][short] = nv
                self._push_drum_voice_params(self.sel_drum & 7)
            elif key == "gain_db":
                self.apply_master_gain()
                self.save_preset_gain()
            elif key == "arp_on" and not nv:
                self._stop_arp_note()
            elif key == "arp_latch" and not nv:
                self.latch_notes.clear()
                self.latch_clear_next = False
                self._stop_arp_note()
            elif key == "prog_style" and not nv:
                self._stop_prog_notes()
                self.prog_cur_bar = 0
                self.prog_key_trig_bar = 0
                self.prog_start_t = time.monotonic()
                self.prog_last_bar = -1
            elif key == "theme":
                self.show_hud(f"THEME: {THEME_NAMES[int(nv) % 8]}", 0.9)
            elif key == "ss_timeout":
                idx_ss = max(0, min(len(SS_TIMEOUT_LABELS) - 1, int(nv)))
                if idx_ss == len(SS_TIMEOUT_LABELS) - 1:
                    # "NOW": launch screensaver immediately & reset saved idle timer back to 1M (index 2)
                    self.screensaver_on = True
                    self.ui["ss_timeout"] = 2
                    self.last_activity_t = time.monotonic()
                    self.save_global_state()
                    self.show_hud("SCREENSAVER NOW (NEXT: 1M)", 1.0)
                else:
                    self.save_global_state()
                    self.last_activity_t = time.monotonic()
                    if idx_ss == 0:
                        self.screensaver_on = False
                    self.show_hud(f"SCREENSAVER: {SS_TIMEOUT_LABELS[idx_ss]}", 0.9)
            elif key in ("euc_hits", "euc_rot"):
                dp = self.drum_params[self.sel_drum & 7]
                hits = int(self.ui["euc_hits"])
                rot = int(self.ui["euc_rot"])
                dp["euc_hits"] = hits
                dp["euc_rot"] = rot
                # FOLLOW writes across all active loop bars; FIXED/PIN writes only current view_bar
                if int(self.ui.get("bar_view", 0)) == 0:
                    bars = range((int(self.ui.get("drm_loop", 3)) & 3) + 1)
                else:
                    bars = [int(self.ui.get("view_bar", 0)) & 3]
                for b_i in bars:
                    for s in range(16):
                        on = 1 if (hits > 0 and (((s + rot) % 16) * hits) % 16 < hits) else 0
                        self.lib.mp_set_drum_step(self.sel_drum & 7, b_i * 16 + s, on)
                if self.page == "SEQ" and self.seq_held_pads:
                    for hp in list(self.seq_held_pads):
                        self.seq_plocked_pads.add(hp)
                vname = self.drum_names[self.sel_drum % len(self.drum_names)]
                self.show_hud(f"EUCLID {vname}: {hits} HITS (R{rot})", 1.0)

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
                    # In Pad Mode, top 8 physical buttons (BUTTON_1..8) are intercepted cleanly;
                    # BUTTON_8 triggers Pad Mode randomizer (preserving speed), STEP still opens SEQ!
                    if self.autojam_mode and btn in self.top_btn_bits:
                        if btn == self.top_btn8_bit:
                            pressed.add("AJ_RAND")
                        continue
                    # In SAMPLE Mode, top 8 physical buttons are locked exclusively inside Sample mode;
                    # top 4 buttons switch sub-modes (1=PLUGIN, 2=GRANULAR, 3=RESAMPLE, 4=SAMPLE).
                    if self.sample_mode and btn in self.top_btn_bits:
                        b1 = self.top_btn_bits[btn]
                        if 1 <= b1 <= 4:
                            pressed.add(f"SAMPLE_SUB_{b1 - 1}")
                        continue
                    # In IDEAS Mode, top 8 physical buttons select instrument tracks 1..8 (in both Edit OFF & ON)
                    if self.ideas_mode and btn in self.top_btn_bits:
                        pressed.add(f"IDEAS_TRK_{self.top_btn_bits[btn] - 1}")
                        continue
                    pressed.add(pg)
            for btn, d_idx in self.vert_map.items():
                if _bit_set(d, btn):
                    pressed.add(f"VDRM_{d_idx}")
            for btn, t_idx in self.mute_map.items():
                if _bit_set(d, btn):
                    pressed.add(f"MUTE_{t_idx}")
            if any(_bit_set(d, b) for b in self.group_e_bits):
                pressed.add("GROUP_E")
            if any(_bit_set(d, b) for b in self.group_f_bits):
                pressed.add("GROUP_F")
            if any(_bit_set(d, b) for b in self.group_g_bits) or any(_bit_set(d, b) for b in self.sampling_bits):
                pressed.add("GROUP_G")
            if any(_bit_set(d, b) for b in self.fixed_vel_bits):
                pressed.add("FIXED_VEL")
            if any(_bit_set(d, b) for b in self.mixer_bits):
                pressed.add("MIXER")
            if any(_bit_set(d, b) for b in self.vol_bits):
                pressed.add("VOLUME")
            if any(_bit_set(d, b) for b in self.tempo_bits):
                pressed.add("TEMPO")
            if any(_bit_set(d, b) for b in self.arp_btn_bits):
                pressed.add("ARP_BTN")
            if any(_bit_set(d, b) for b in self.chord_bits):
                pressed.add("CHORD_BTN")
            if any(_bit_set(d, b) for b in self.perform_bits):
                pressed.add("PERFORM_BTN")
            if any(_bit_set(d, b) for b in self.notes_bits):
                pressed.add("NOTES_BTN")
            if any(_bit_set(d, b) for b in self.swing_bits):
                pressed.add("SWING_BTN")
            if any(_bit_set(d, b) for b in self.save_bits):
                pressed.add("SAVE_BTN")
            if any(_bit_set(d, b) for b in self.undo_bits):
                pressed.add("UNDO_BTN")
            if any(_bit_set(d, b) for b in self.redo_bits):
                pressed.add("REDO_BTN")
            if any(_bit_set(d, b) for b in self.pitch_bits):
                pressed.add("PITCH_BTN")
            if any(_bit_set(d, b) for b in self.mod_bits):
                pressed.add("MOD_BTN")
            self.pitch_down = "PITCH_BTN" in pressed
            self.mod_down = "MOD_BTN" in pressed
            self.shift_down = any(_bit_set(d, b) for b in self.shift_bits)
            # Smart Strip HID reading (checks all known NI nimh constant names + works in PITCH/MOD/PERFORM/NOTES)
            st_off = None
            for _sname in ("TOUCHSTRIP_OFFSET", "STRIP_OFFSET", "SLIDER_OFFSET", "TOUCH_STRIP_OFFSET", "SLIDER_POS"):
                _cand = getattr(n, _sname, None)
                if isinstance(_cand, int):
                    st_off = _cand
                    break
            if isinstance(st_off, int) and st_off + 1 < len(d):
                raw_st = n.u16(d, st_off) if hasattr(n, "u16") else d[st_off]
                st_max = float(getattr(n, "TOUCHSTRIP_MAX", getattr(n, "STRIP_MAX", getattr(n, "SLIDER_MAX", 1023))))
                if raw_st > 0:
                    if raw_st > self.strip_raw_max_seen:
                        self.strip_raw_max_seen = raw_st
                    if raw_st < self.strip_raw_min_seen:
                        self.strip_raw_min_seen = raw_st
                    if not self.strip_edge_logged and (raw_st < 60 or raw_st > int(st_max * 0.45)):
                        self.strip_edge_logged = True
                        self.log(f"[STRIP] off={st_off} raw={raw_st} max={st_max} seen=({self.strip_raw_min_seen}..{self.strip_raw_max_seen})")
                if raw_st > 0 and (self.strip_mode in (1, 2) or self.perform_mode or self.notes_mode):
                    # Auto-scale if NI hardware reports smaller full-scale than 1023 (e.g. 511 / 255)
                    eff_max = st_max
                    if self.strip_raw_max_seen > 0 and self.strip_raw_max_seen < 600 and st_max >= 1000:
                        eff_max = 511.0 if self.strip_raw_max_seen > 260 else 255.0
                    self._apply_strip_norm(float(raw_st) / max(1.0, eff_max), active=True)
                else:
                    self._apply_strip_norm(0.0, active=False)
            elif (not initial and not self.strip_diag_logged and self.strip_mode in (1, 2)
                  and self.prev_ctrl_bytes is not None and len(d) == len(self.prev_ctrl_bytes)):
                # One-shot diagnostic if nimh uses an undocumented strip offset: logs changed byte indices
                diffs = [i for i in range(len(d)) if d[i] != self.prev_ctrl_bytes[i]]
                if diffs and all(i >= 12 for i in diffs):
                    self.strip_diag_logged = True
                    self.log(f"[STRIP] offset unknown in nimh; ctrl diffs={[(i, d[i]) for i in diffs[:8]]}")
            for name in ("PAD_MODE", "KEYBOARD", "PLAY", "STOP", "RESTART", "RECORD", "REC", "ERASE", "LOCK", "LEFT", "RIGHT",
                         "BUTTON_1", "BUTTON_2", "BUTTON_3", "BUTTON_4"):
                b = n.BUTTON_NUMBER.get(name)
                if b is not None and _bit_set(d, b):
                    # Deduplicate REC / RECORD so a single hardware press never double-toggles
                    pressed.add("REC" if name in ("REC", "RECORD") else name)

            if not initial:
                # Helpful diagnostic log for any unrecognized hardware button
                new_evs = pressed - self.btn_down
                if self.unknown_btn_logs < 40 and self.prev_ctrl_bytes is not None:
                    for bname, bbit in n.BUTTON_NUMBER.items():
                        if _bit_set(d, bbit) and bbit not in self.button_map and bbit not in self.vert_map and bbit not in self.mute_map \
                                and bbit not in self.fixed_vel_bits and bbit not in self.mixer_bits \
                                and bbit not in self.vol_bits and bbit not in self.tempo_bits \
                                and bbit not in self.shift_bits and bbit not in self.arp_btn_bits \
                                and bbit not in self.chord_bits and bbit not in self.perform_bits \
                                and bbit not in self.notes_bits and bbit not in self.pitch_bits \
                                and bbit not in self.mod_bits and bbit not in self.swing_bits \
                                and bbit not in self.save_bits and bbit not in self.undo_bits \
                                and bbit not in self.redo_bits and bbit not in self.group_e_bits and bbit not in self.group_f_bits \
                                and bbit not in self.group_g_bits and bbit not in self.sampling_bits:
                            if bname not in ("PAD_MODE", "KEYBOARD", "PLAY", "STOP", "RESTART", "RECORD", "REC", "ERASE", "LOCK", "LEFT", "RIGHT", "FILE"):
                                if bname not in self.btn_down:
                                    self.unknown_btn_logs += 1
                                    self.log(f"btn pressed: {bname} (bit {bbit})")
                if new_evs:
                    self._wake_screensaver()
                for ev in new_evs:
                    self.boot_until = 0.0
                    now_ev = time.monotonic()
                    # v20/v27: Real FILE SYSTEM MENU intercepts top 4 buttons (1=CANCEL, 2=RESTART, 3=EXIT, 4=SHUTDOWN) + FILE/STOP to cancel
                    if self.file_menu_open:
                        self.log(f"SYSTEM MENU btn: {ev}")
                        if ev in ("BUTTON_1", "STOP", "LOCK"):
                            self.file_menu_open = False
                            self.file_menu_needs_release = False
                            self.show_hud("CANCELLED", 0.8)
                        elif ev == "BUTTON_2":
                            self.file_menu_open = False
                            self.restart_requested = True
                            self.show_hud("RESTARTING...", 1.0)
                        elif ev == "BUTTON_3":
                            self.file_menu_open = False
                            self.exit_requested = True
                            self.show_hud("EXITING APP...", 1.0)
                        elif ev == "BUTTON_4":
                            self.file_menu_open = False
                            self.shutdown_requested = True
                            self.show_hud("SHUTTING DOWN...", 1.5)
                        elif ev == "FILE" and not getattr(self, "file_menu_needs_release", False):
                            self.file_menu_open = False
                            self.show_hud("CANCELLED", 0.8)
                        continue
                    # v20: Any action/mode/page button cancels an uncommitted preset browser preview!
                    if self.browser_open and ev not in ("VOLUME", "TEMPO", "SWING_BTN", "UNDO_BTN", "REDO_BTN", "PLAY", "STOP", "LEFT", "RIGHT"):
                        self._cancel_browser_preview()
                    # On SAVE overwrite confirm prompt: 1=OVERWRITE, 2/STOP/SAVE=CANCEL
                    if self.page == "SAVE" and self.save_bank_x_only and self.save_confirm_open:
                        if ev == "BUTTON_1":
                            self.save_confirm_open = False
                            self.save_bank_x_slot(int(self.ui["save_slot"]), force_all=True)
                            self.save_bank_x_only = False
                            self.page = self.save_prev_page if self.save_prev_page and self.save_prev_page != "SAVE" else "HOME"
                            continue
                        elif ev in ("BUTTON_2", "BUTTON_3", "BUTTON_4", "STOP", "LOCK", "SAVE_BTN"):
                            self.save_confirm_open = False
                            self.show_hud("SAVE CANCELLED", 0.9)
                            continue
                    # On LOCK page, top 4 buttons = 1:SAVE (Orange) | 2:RECALL (Green) | 3:CLEAR (Red) | 4:CHAIN (Cyan)
                    if self.page == "LOCK" and not self.mixer_open and ev in ("BUTTON_1", "BUTTON_2", "BUTTON_3", "BUTTON_4"):
                        self.lock_save_arm = -1
                        if ev == "BUTTON_1":
                            self.cancel_chain("LOCK: 1. SAVE")
                            self.ui["lock_action"] = 0
                            self.show_hud("LOCK: SAVE (2x CLICK)", 1.1)
                        elif ev == "BUTTON_2":
                            self.cancel_chain("LOCK: 2. RECALL")
                            self.ui["lock_action"] = 1
                            self.show_hud("LOCK: 2. RECALL", 1.1)
                        elif ev == "BUTTON_3":
                            self.cancel_chain("LOCK: 3. CLEAR")
                            self.ui["lock_action"] = 2
                            self.show_hud("LOCK: 3. CLEAR", 1.1)
                        else:
                            # v13: Double-tap CHAIN cancels running chain; single-tap activates click-to-chain!
                            if (now_ev - self.last_chain_btn_t) <= 0.45:
                                self.cancel_chain("CHAIN CANCELLED")
                                self.chain_slots.clear()
                                self.last_chain_btn_t = 0.0
                            else:
                                self.last_chain_btn_t = now_ev
                                self.ui["lock_action"] = 3
                                self.chain_holding = True
                                self.chain_pressed_any = False
                                if not self.chain_active:
                                    self.chain_slots = []
                                    self.chain_pos = 0
                                    self.chain_last_bar = -1
                                    self.chain_last_slot = -1
                                self.show_hud("CHAIN: TAP FILLED PADS", 1.3)
                        continue
                    # Ignore page-jump duplicates generated by BUTTON_1..4 while in LOCK mode
                    if self.page == "LOCK" and not self.mixer_open and ev in ("HOME", "SEL", "ENV", "FX"):
                        continue
                    if ev == "VOLUME":
                        if now_ev < self.vol_overlay_until:
                            self.vol_overlay_until = 0.0
                        else:
                            self.vol_overlay_until = now_ev + 3.5
                            self.tempo_overlay_until = 0.0
                            self.swing_overlay_until = 0.0
                    elif ev == "TEMPO":
                        if now_ev < self.tempo_overlay_until:
                            self.tempo_overlay_until = 0.0
                        else:
                            self.tempo_overlay_until = now_ev + 3.5
                            self.vol_overlay_until = 0.0
                            self.swing_overlay_until = 0.0
                    elif ev == "SWING_BTN":
                        if now_ev < self.swing_overlay_until:
                            self.swing_overlay_until = 0.0
                        else:
                            self.swing_overlay_until = now_ev + 3.5
                            self.vol_overlay_until = 0.0
                            self.tempo_overlay_until = 0.0
                    elif ev == "UNDO_BTN":
                        if self.shift_down:
                            self.undo_action()
                    elif ev == "REDO_BTN":
                        if self.shift_down:
                            self.redo_action()
                    elif ev == "SAVE_BTN":
                        # v17: Long-press SETTINGS (>=0.7s) opens Bank X SAVE menu; short press does nothing
                        self.settings_hold_since = now_ev
                        self.settings_hold_fired = False
                    elif ev == "CHORD_BTN":
                        if self.ideas_mode:
                            self.exit_ideas(to_page="HOME", msg="CHORD MODE")
                        self.chord_mode = not self.chord_mode
                        if self.chord_mode:
                            if self.autojam_mode:
                                self.exit_autojam(to_page="HOME", msg="")
                            self.kb_mode = False
                            self.notes_mode = False
                            self.perform_mode = False
                            self.perform_fx = 0
                            self.perform_held_pads.clear()
                            self.set_param(P_PERF_FX, 0.0)
                            if self.page in ("SEQ", "LOCK"):
                                self.chain_holding = False
                                self.page = "HOME"
                                self.browser_open = False
                        self._release_pad_synth_notes()
                        self.show_hud("CHORD ON (K5-8: CHORD)" if self.chord_mode else "CHORD MODE OFF", 1.1)
                    elif ev == "PERFORM_BTN":
                        if self.ideas_mode:
                            self.exit_ideas(to_page="HOME", msg="PERFORM FX")
                        self.perform_mode = not self.perform_mode
                        if self.perform_mode:
                            if self.autojam_mode:
                                self.exit_autojam(to_page="HOME", msg="")
                            self.kb_mode = False
                            self.chord_mode = False
                            self.notes_mode = False
                            self.chain_holding = False
                            self.mixer_open = False
                            self.browser_open = False
                            self.page = "HOME"
                        self.perform_fx = 0
                        self.perform_held_pads.clear()
                        self.set_param(P_PERF_FX, 0.0)
                        self._release_pad_synth_notes()
                        self.show_hud("PERFORM FX ON (HOLD PADS)" if self.perform_mode else "PERFORM FX OFF", 1.1)
                    elif ev == "NOTES_BTN":
                        if self.ideas_mode:
                            self.exit_ideas(to_page="HOME", msg="NOTES MODE")
                        self.notes_mode = not self.notes_mode
                        if self.notes_mode:
                            if self.autojam_mode:
                                self.exit_autojam(to_page="HOME", msg="")
                            self.kb_mode = False
                            self.chord_mode = False
                            self.perform_mode = False
                            self.perform_fx = 0
                            self.perform_held_pads.clear()
                            self.set_param(P_PERF_FX, 0.0)
                            self.chain_holding = False
                            self.mixer_open = False
                            self.browser_open = False
                            self.page = "HOME"
                            self.notes_var = 0
                            self.notes_sched_q.clear()
                            self.notes_pad_extra.clear()
                        self._release_pad_synth_notes()
                        self.show_hud("NOTES: SCENE=ROW1 (8 VAR)" if self.notes_mode else "NOTES MODE OFF", 1.1)
                    elif ev == "PITCH_BTN":
                        # v19: Coexists seamlessly with KB / CHORD / NOTES / PERFORM (real hardware wheels!)
                        self.strip_mode = 0 if self.strip_mode == 1 else 1
                        if self.strip_mode == 1:
                            self.strip_last_src = "pb"
                        else:
                            self.pitch_bend = 0.0
                            self.set_param(P_PITCH_BEND, 0.0)
                        self.strip_val = max(0.0, min(1.0, (self.pitch_bend + 1.0) * 0.5))
                        self.show_hud("STRIP: PITCH BEND" if self.strip_mode == 1 else "PB CENTER", 0.9)
                    elif ev == "MOD_BTN":
                        # v19: Coexists seamlessly with KB / CHORD / NOTES / PERFORM (real hardware wheels!)
                        if self.shift_down:
                            nxt_md = (int(self.ui.get("mod_dest", 0)) + 1) & 7
                            self.ui["mod_dest"] = nxt_md
                            self.set_param(P_MOD_DEST, float(nxt_md))
                            self.strip_mode = 2
                            self.strip_last_src = "mw"
                            self.show_hud(f"MOD DEST: {MOD_DESTS[nxt_md]}", 1.0)
                        else:
                            self.strip_mode = 0 if self.strip_mode == 2 else 2
                            if self.strip_mode == 2:
                                self.strip_last_src = "mw"
                            self.strip_val = max(0.0, min(1.0, float(self.mod_wheel)))
                            md = MOD_DESTS[int(self.ui.get("mod_dest", 0)) & 7]
                            self.show_hud(f"STRIP: MOD > {md}" if self.strip_mode == 2 else "MOD LATCHED", 0.9)
                    elif ev == "ARP_BTN":
                        # v17: Long-press ARP (>=0.6s) latches ARP ON or exits ARP to prev_page; handled on release/tick
                        self.arp_hold_since = now_ev
                        self.arp_hold_fired = False
                    elif ev == "MIXER":
                        # v24: MIXER button itself owns all 3 pages: OFF -> 1/3 -> 2/3 -> 3/3 -> OFF (SHIFT+MIXER closes)
                        if self.ideas_mode:
                            self.exit_ideas(to_page=self.page, msg="")
                        if self.shift_down and self.mixer_open:
                            self.mixer_open = False
                            self.show_hud("MIXER OFF", 0.9)
                        elif not self.mixer_open:
                            if self.autojam_mode:
                                self.exit_autojam(to_page=self.page, msg="")
                            self.mixer_open = True
                            self.mixer_sub = 0
                            self.browser_open = False
                            self.show_hud("MIXER 1/3: LEVELS", 1.0)
                        elif self.mixer_sub < 2:
                            self.mixer_sub += 1
                            self.show_hud(("MIXER 1/3: LEVELS", "MIXER 2/3: MASTER BUS", "MIXER 3/3: DRUM DUCK")[self.mixer_sub], 1.0)
                        else:
                            self.mixer_open = False
                            self.mixer_sub = 0
                            self.show_hud("MIXER OFF", 0.9)
                    elif ev == "FIXED_VEL":
                        self.fixed_vel = not self.fixed_vel
                        self.show_hud("FIXED VEL ON" if self.fixed_vel else "FIXED VEL OFF", 1.0)
                    elif ev == "LOCK":
                        if self.sample_mode and (self.sample_sub & 3) == 3 and self.shift_down:
                            self.sample_knob_bank ^= 1
                            self._sample_sync_knob_targets(snap=False)
                            self.show_hud("SAMPLE KNOBS 9-16" if self.sample_knob_bank else "SAMPLE KNOBS 1-8", 0.95)
                            continue
                        self.mixer_open = False
                        if self.ideas_mode:
                            self.exit_ideas(to_page="HOME", msg="")
                        if self.autojam_mode:
                            self.freeze_autojam()
                        elif self.page != "LOCK":
                            self.lock_prev_page = self.page
                            self._push_page("LOCK")
                            self.page = "LOCK"
                            self.browser_open = False
                            act = int(self.ui["lock_action"]) & 3
                            self.show_hud(f"LOCK ON: {act + 1}.{LOCK_ACTIONS[act]}", 1.2)
                        else:
                            self.lock_exit()
                    elif ev.startswith("VDRM_"):
                        d_idx = int(ev.split("_")[1]) & 7
                        if self.notes_mode:
                            # v21: In NOTES mode, 8 vertical buttons are radio variation selectors (0=SCENE..7=MUTE)
                            self.notes_var = d_idx
                            self.show_hud(f"NOTES {d_idx + 1}: {NOTES_VAR_NAMES[d_idx]}", 0.95)
                        elif self.page == "SEQ":
                            if self.shift_down:
                                self.drum_mute_mask ^= (1 << d_idx)
                                if hasattr(self.lib, "mp_set_drum_mute"):
                                    self.lib.mp_set_drum_mute(self.drum_mute_mask)
                                dm = bool(self.drum_mute_mask & (1 << d_idx))
                                self.show_hud(f"DRM {self.drum_names[d_idx]}: {'MUTED' if dm else 'ON'}", 0.95)
                            else:
                                self.sel_drum = d_idx
                                self._sync_drum_ui_from_voice()
                                self.lib.mp_trigger_drum(d_idx, 112 if self.fixed_vel else 96)
                                self.show_hud(f"DRUM {d_idx + 1}: {self.drum_names[d_idx]}", 0.9)
                        # v21: Disabled everywhere else (except SEQ & NOTES)!
                    elif ev == "GROUP_E":
                        # v22: GROUP E toggles standalone Pad Mode (mutes A/B/C, D drums optional!)
                        if self.ideas_mode:
                            self.exit_ideas(msg="PAD MODE")
                        if self.autojam_mode:
                            self.exit_autojam()
                        else:
                            self.enter_autojam()
                    elif ev == "AJ_RAND":
                        if self.autojam_mode:
                            self.randomize_autojam_knobs()
                    elif ev.startswith("SAMPLE_SUB_"):
                        if self.sample_mode:
                            ns = int(ev.split("_")[2]) & 3
                            self.sample_sub = ns
                            if ns == 0:
                                self._scan_ni_sd_plugins(quiet=True)
                            elif ns == 3:
                                self._scan_samples_dir(quiet=True)
                            lbls = ("PLUGIN (SD)", "GRANULAR", "RESAMPLE", "SAMPLE SEQ")
                            self.show_hud(f"SAMPLE: {lbls[ns]}", 0.9)
                    elif ev.startswith("IDEAS_TRK_"):
                        if self.ideas_mode:
                            ti = int(ev.split("_")[2]) & 7
                            if self.shift_down:
                                part_m = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS])
                                part_m["inst_mute"] = (int(part_m.get("inst_mute", 0)) ^ (1 << ti)) & 0xFF
                                self._ideas_sync_mt_mutes()
                                self._save_ideas()
                                is_off = bool(part_m["inst_mute"] & (1 << ti))
                                self.show_hud(f"T{ti + 1} {IDEAS_LANE_NAMES[ti]}: {'OFF' if is_off else 'ON'}", 0.9)
                            else:
                                self._ideas_select_track(ti)
                    elif ev == "GROUP_F":
                        # Standalone IDEAS songwriting mode; Edit Mode locks out exiting to other modes!
                        if self.ideas_mode and self.shift_down:
                            self.ideas_edit_mode = not self.ideas_edit_mode
                            self.ideas_edit_note = -1
                            self.ideas_browser_open = False
                            self.show_hud(
                                "EDIT ON (SHFT+4D:MULTI)" if self.ideas_edit_mode
                                else "IDEAS REC (4D:PARTS/BROWSE)",
                                1.1,
                            )
                        elif self.ideas_mode and self.ideas_edit_mode:
                            # Pressing IDEAS in Edit Mode returns to IDEAS Record/Compose (never exits!)
                            self.ideas_edit_mode = False
                            self.ideas_edit_note = -1
                            self.show_hud("IDEAS REC (IDEAS AGAIN: EXIT)", 1.0)
                        elif self.ideas_mode:
                            self.exit_ideas()
                        else:
                            self.enter_ideas()
                    elif ev == "GROUP_G":
                        # Standalone SAMPLE mode (SAMPLING button or GROUP G); blocked while inside IDEAS EDIT!
                        if self.ideas_mode and self.ideas_edit_mode:
                            self.show_hud("PRESS IDEAS TO EXIT EDIT", 0.9)
                        elif self.sample_mode:
                            self.exit_sample()
                        else:
                            self.enter_sample()
                    elif ev.startswith("MUTE_"):
                        t_idx = int(ev.split("_")[1]) & 3
                        if self.sample_mode:
                            if t_idx == 3:
                                self.sample_drums_on = not self.sample_drums_on
                                self.mute_mask = (self.mute_mask & ~8) | (0 if self.sample_drums_on else 8)
                                if hasattr(self.lib, "mp_set_track_mute"):
                                    self.lib.mp_set_track_mute(0x07 | (self.mute_mask & 8))
                                self.show_hud("SAMPLE DRUMS ON" if self.sample_drums_on else "SAMPLE DRUMS OFF", 0.9)
                            else:
                                self.show_hud(f"{TRACK_NAMES[t_idx]} MUTED (G:EXIT)", 0.85)
                        elif self.autojam_mode:
                            # v22: In Pad Mode, A/B/C stay forced muted (RED); only D (Drums) toggles freely!
                            if t_idx == 3:
                                self.mute_mask ^= (1 << 3)
                                if hasattr(self.lib, "mp_set_track_mute"):
                                    self.lib.mp_set_track_mute(0x06 | (self.mute_mask & 8))
                                is_muted = bool(self.mute_mask & 8)
                                self.show_hud(f"PAD DRUMS {'MUTED' if is_muted else 'ON'}", 0.9)
                            else:
                                self.show_hud(f"{TRACK_NAMES[t_idx]} MUTED (E:EXIT)", 0.85)
                        elif self.ideas_mode:
                            if t_idx == 3:
                                p_cur = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS])
                                p_cur["drums"] = 0 if p_cur.get("drums", 0) else 1
                                self.mute_mask = (self.mute_mask & ~8) | (0 if p_cur["drums"] else 8)
                                self._ideas_sync_mutes()
                                self._save_ideas()
                                self.show_hud(f"PART DRUMS {'ON' if p_cur['drums'] else 'OFF'}", 0.9)
                            elif t_idx == 0:
                                p_cur = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS])
                                ti = int(self.ideas_active_lane) & 7
                                p_cur["inst_mute"] = (int(p_cur.get("inst_mute", 0)) ^ (1 << ti)) & 0xFF
                                self._ideas_sync_mt_mutes()
                                self._save_ideas()
                                is_off = bool(p_cur["inst_mute"] & (1 << ti))
                                self.show_hud(f"T{ti + 1} {IDEAS_LANE_NAMES[ti]}: {'OFF' if is_off else 'ON'}", 0.9)
                            else:
                                self.show_hud(f"{TRACK_NAMES[t_idx]} INACTIVE (F:EXIT)", 0.85)
                        elif self.erase_down:
                            self.erase_used_combo = True
                            self._erase_group(t_idx)
                        elif self.shift_down and t_idx in (0, 1, 2):
                            self.fx_target = t_idx
                            self.mixer_open = False
                            self.page = "FX"
                            self.browser_open = False
                            self.show_hud(f"FX TARGET: {TRACK_NAMES[t_idx]}", 1.0)
                        else:
                            self.mute_mask ^= (1 << t_idx)
                            if hasattr(self.lib, "mp_set_track_mute"):
                                self.lib.mp_set_track_mute(self.mute_mask)
                            is_muted = bool(self.mute_mask & (1 << t_idx))
                            self.show_hud(f"{TRACK_NAMES[t_idx]} {'MUTED' if is_muted else 'ON'}", 0.95)
                    elif ev in PAGE_IDS and ev not in ("SAVE", "LOCK", "REC"):
                        if self.ideas_mode and self.ideas_edit_mode:
                            self.show_hud("PRESS IDEAS TO EXIT EDIT", 0.9)
                            continue
                        # v25: Arm 5s super shortcuts while preserving immediate short-press page open/cycle
                        if ev == "FX":
                            self.fx_hold_since = now_ev
                            self.fx_hold_fired = False
                            self.fx_hold_last_hud = 0.0
                        elif ev == "SEQ":
                            self.seq_hold_since = now_ev
                            self.seq_hold_fired = False
                            self.seq_hold_last_hud = 0.0
                        # v18: Main mode buttons cleanly override ALL overlapping overlays so player is never trapped!
                        was_mix = self.mixer_open
                        was_aj = self.autojam_mode
                        was_ideas = self.ideas_mode
                        self.mixer_open = False
                        self.save_bank_x_only = False
                        if self.ideas_mode:
                            self.exit_ideas(to_page=ev, msg="")
                        if self.autojam_mode:
                            self.exit_autojam(to_page=ev, msg=ev)
                        if self.page == "LOCK":
                            self.chain_holding = False
                        if self.kb_mode or self.chord_mode or self.notes_mode or self.perform_mode:
                            self.kb_mode = False
                            self.chord_mode = False
                            self.notes_mode = False
                            self.perform_mode = False
                            self.perform_fx = 0
                            self.perform_held_pads.clear()
                            self.set_param(P_PERF_FX, 0.0)
                            self._release_pad_synth_notes()
                        if not was_mix and not was_aj and not was_ideas and self.page == ev and not self.browser_open:
                            subs = self.subs_for(ev)
                            if ev == "SEQ":
                                # v21: Screen 2 stays fixed on View Bar (sub 2); Screen 1 cycles (0, 1, 3)
                                seq_cycle = (0, 1, 3)
                                cur_s = self.cur_sub("SEQ")
                                ci = seq_cycle.index(cur_s) if cur_s in seq_cycle else 0
                                self.sub_idx[ev] = seq_cycle[(ci + 1) % len(seq_cycle)]
                            else:
                                self.sub_idx[ev] = (self.cur_sub(ev) + 1) % max(1, len(subs))
                            self.save_global_state()
                            disp_ev = "INSTRUMENT" if ev == "HOME" else ev
                            if len(subs) > 1:
                                self.show_hud(f"{disp_ev} {self.sub_idx[ev] + 1}/{len(subs)} {subs[self.sub_idx[ev]]}", 1.1)
                            else:
                                self.show_hud(f"{disp_ev}", 0.9)
                        else:
                            self._push_page(ev)
                            self.page = ev
                            self.browser_open = False
                            subs = self.subs_for(ev)
                            disp_ev = "INSTRUMENT" if ev == "HOME" else ev
                            if len(subs) > 1:
                                self.show_hud(f"{disp_ev} {self.cur_sub(ev) + 1}/{len(subs)} {subs[self.cur_sub(ev)]}", 0.9)
                            else:
                                self.show_hud(f"{disp_ev}", 0.9)
                    elif ev == "PAD_MODE":
                        if self.ideas_mode and self.ideas_edit_mode:
                            self.show_hud("PRESS IDEAS TO EXIT EDIT", 0.9)
                            continue
                        # v17: PAD_MODE exits IDEAS / KB / CHORD / SEQ and toggles AUTO-JAM / EVOLVE
                        if self.ideas_mode:
                            self.exit_ideas(to_page="HOME", msg="PAD MODE")
                            self.enter_autojam()
                        elif self.autojam_mode:
                            self.exit_autojam()
                        else:
                            self.kb_mode = False
                            self.chord_mode = False
                            self.notes_mode = False
                            self.perform_mode = False
                            self.enter_autojam()
                    elif ev == "KEYBOARD":
                        if self.ideas_mode and self.ideas_edit_mode:
                            self.show_hud("PRESS IDEAS TO EXIT EDIT", 0.9)
                            continue
                        # v19: KEYBOARD coexists with PITCH/MOD wheels (real hardware feel!)
                        if self.ideas_mode:
                            self.exit_ideas(to_page="HOME", msg="KEYBOARD MODE")
                        self.kb_mode = not self.kb_mode
                        if self.kb_mode:
                            if self.autojam_mode:
                                self.exit_autojam(to_page="HOME", msg="")
                            self.chord_mode = False
                            self.notes_mode = False
                            self.perform_mode = False
                            self.perform_fx = 0
                            self.perform_held_pads.clear()
                            self.set_param(P_PERF_FX, 0.0)
                            if self.page in ("SEQ", "LOCK"):
                                self.chain_holding = False
                                self.page = "HOME"
                                self.browser_open = False
                        self._release_pad_synth_notes()
                        self.show_hud("KEYBOARD MODE ON" if self.kb_mode else "KEYBOARD MODE OFF", 1.0)
                    elif ev == "PLAY":
                        if ("MUTE_3" in self.btn_down) or ("MUTE_3" in pressed):
                            # GROUP D + PLAY: Toggle drums in sync without stopping the main playhead!
                            self.group_d_used_combo = True
                            self._toggle_drums_sync()
                            continue
                        if self.playing:
                            self.playing = False
                            if self.ideas_mode and self.recording:
                                self._ideas_flush_active_notes(now_ev)
                                self.recording = False
                            self.lib.mp_set_playing(0)
                            self.show_hud("PAD MODE PAUSE" if self.autojam_mode else "PAUSED", 0.8)
                        else:
                            self.playing = True
                            self.rec_loop_start = now_ev
                            self.ideas_play_start_t = now_ev
                            self.ideas_last_step = -1.0
                            self._lfo_gate_origin = now_ev
                            self._lfo_gate_last_bucket = -1
                            self.prog_start_t = now_ev
                            self.prog_last_bar = -1
                            self.rec_last_beat_idx = -1
                            self.chain_last_bar = -1
                            self.chain_last_slot = -1
                            if self.ideas_mode and self.ideas_rec_armed:
                                self.ideas_rec_armed = False
                                self.recording = True
                                self.ideas_rec_knobs = 0
                                self.ideas_play_part = self.ideas_sel_part
                                self.ideas_play_mode = 0
                                self._ideas_sync_mutes()
                            if self.sample_mode and (self.sample_sub & 3) == 3:
                                self.sample_step_cur = -1
                                self.sample_last_step_t = 0.0
                                self.sample_loop_cnt = 0
                                self.sample_ratchet_q.clear()
                            self.lib.mp_set_playing(1)
                            if self.autojam_mode:
                                self.show_hud("PAD MODE PLAY", 0.8)
                            elif self.sample_mode and (self.sample_sub & 3) == 3:
                                self.show_hud("SAMPLE SEQ PLAY", 0.8)
                            elif self.ideas_mode and self.recording:
                                ii = int(self.ideas_active_lane) & 7
                                ov_tag = "OVD" if self.ideas_overdub else "RPL"
                                self.show_hud(f"{ov_tag} P{self.ideas_sel_part + 1:02d} {ii + 1}:{IDEAS_LANE_NAMES[ii]}", 1.1)
                            else:
                                self.show_hud("PLAYING" if not self.recording else "REC + PLAYING", 0.8)
                    elif ev == "STOP":
                        if self.sample_mode and self.sample_replace_open:
                            self.sample_replace_open = False
                            self.sample_pending_wav = ("", "")
                            self.show_hud("REPLACE CANCELLED", 0.8)
                        elif self.sample_mode and self.sample_browser_open:
                            self.sample_browser_open = False
                            self.show_hud("BROWSER CLOSED", 0.75)
                        elif self.ideas_mode and self.ideas_kb_open:
                            self.ideas_kb_open = False
                            self.show_hud("NAME CANCELLED", 0.75)
                        elif self.ideas_mode and self.ideas_part_edit_open:
                            self.ideas_part_edit_open = False
                            self.show_hud("SUMMARY CLOSED", 0.75)
                        elif self.ideas_mode and self.ideas_browser_open:
                            self.ideas_browser_open = False
                            self.show_hud("BROWSER CLOSED", 0.75)
                        elif self.ideas_mode and self.ideas_take_confirm:
                            self._ideas_discard_take()
                        elif self.ideas_mode and self.ideas_erase_confirm:
                            self.ideas_erase_confirm = False
                            self.show_hud("ERASE CANCELLED", 0.85)
                        elif self.page == "SAVE" and self.save_bank_x_only:
                            self.save_confirm_open = False
                            self.save_bank_x_only = False
                            self.page = self.save_prev_page if self.save_prev_page and self.save_prev_page != "SAVE" else "HOME"
                            self.show_hud("SAVE CANCELLED", 0.8)
                        else:
                            # Double-click STOP (<=0.45s) cuts EVERYTHING including ARP & mp_panic()!
                            is_double = (now_ev - self.last_stop_t) <= 0.45
                            self.last_stop_t = 0.0 if is_double else now_ev
                            self.stop_transport(kill_all=is_double)
                    elif ev == "RESTART":
                        self.rec_loop_start = now_ev
                        self.ideas_play_start_t = now_ev
                        self.ideas_last_step = -1.0
                        self.ideas_chain_pos = 0
                        self.prog_start_t = now_ev
                        self.prog_cur_bar = 0
                        self.prog_last_bar = -1
                        self.rec_last_beat_idx = -1
                        self.rec_cur_bar = 0
                        self.chain_last_bar = -1
                        self.chain_last_slot = -1
                        self.chain_pos = 0
                        self.arp_step_idx = 0
                        self.rec_last_step = -1.0
                        if not self.playing:
                            self.playing = True
                        self.lib.mp_set_playing(1)
                        self.show_hud("RESTART BAR 1", 0.8)
                    elif ev == "REC":
                        # v13: Tap REC opens REC menu; in IDEAS mode arms recording directly into active Song Part!
                        self.rec_hold_since = now_ev
                        self.rec_hold_cleared = False
                        self.rec_press_page = "IDEAS" if self.ideas_mode else self.page
                        self.mixer_open = False
                        self.browser_open = False
                        if self.ideas_mode:
                            if self.ideas_take_confirm:
                                if int(self.ideas_take_sel) == 0:
                                    self._ideas_keep_take()
                                else:
                                    self._ideas_discard_take()
                                continue
                            ii = int(self.ideas_active_lane) & 7
                            part_r = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS])
                            if self.recording:
                                self._ideas_finish_take(now_ev, auto_end=False)
                            elif not self.playing:
                                self.ideas_rec_armed = not self.ideas_rec_armed
                                ov_tag = "OVD" if self.ideas_overdub else "RPL"
                                if self.ideas_rec_armed:
                                    self.show_hud(f"ARM {ov_tag} P{self.ideas_sel_part + 1:02d} {ii + 1}:{IDEAS_LANE_NAMES[ii]}", 1.15)
                                else:
                                    self.show_hud("REC DISARMED", 0.85)
                            else:
                                self.ideas_rec_armed = False
                                self.recording = True
                                self.ideas_rec_knobs = 0
                                self.ideas_rec_accum = 0.0
                                self.ideas_play_part = self.ideas_sel_part
                                self.ideas_play_mode = 0
                                self._ideas_begin_take_snapshot(part_r, ii)
                                if not self.ideas_overdub:
                                    part_r["events"] = [ev for ev in part_r["events"] if self._ideas_event_lane(ev) != ii]
                                part_r["inst_mute"] = int(part_r.get("inst_mute", 0)) & ~(1 << ii)
                                self._ideas_sync_mutes()
                                ov_tag = "OVD" if self.ideas_overdub else "RPL"
                                self.show_hud(f"{ov_tag} P{self.ideas_sel_part + 1:02d} {ii + 1}:{IDEAS_LANE_NAMES[ii]}", 1.1)
                            continue
                        if self.page == "SEQ":
                            # Stay on SEQ during hold; short release opens REC menu
                            pass
                        elif self.page != "REC":
                            self.rec_prev_page = self.page
                            self.page = "REC"
                            if int(self.ui.get("rec_auto_arm", 0)):
                                self.recording = False
                                self.show_hud("REC: AUTO-ARM READY", 1.0)
                            else:
                                self.recording = True
                                ci = int(self.ui.get("rec_countin", 1))
                                if not self.playing and ci > 0:
                                    self.rec_count_left = 4 if ci == 1 else 8
                                    self.rec_count_next_t = now_ev
                                    self.show_hud(f"REC COUNT-IN {ci} BAR", 1.1)
                                else:
                                    if not self.playing:
                                        self.playing = True
                                        self.rec_loop_start = now_ev
                                        self.prog_start_t = now_ev
                                        self.prog_last_bar = -1
                                        self.rec_last_beat_idx = -1
                                        self.lib.mp_set_playing(1)
                                    self.show_hud("REC ON (SYNTH ONLY)", 1.0)
                        else:
                            # Commit held synth notes and exit REC menu with REC LED OFF
                            self.recording = False
                            self.rec_count_left = 0
                            now_s = self._rec_step_now(now_ev)
                            tot_s = self._rec_loop_steps()
                            for m_k, (st_s, rvel) in list(self.rec_active_notes.items()):
                                dur_s = (now_s - st_s) % tot_s
                                if dur_s < 0.25 or dur_s > 64.0:
                                    dur_s = 1.0
                                if len(self.rec_events) < 256:
                                    q_st = (round(st_s) % tot_s) if int(self.ui.get("rec_quant", 0)) == 0 else st_s
                                    self.rec_events.append([round(q_st, 2), m_k, rvel, round(dur_s, 2)])
                            self.rec_active_notes.clear()
                            ret_pg = self.rec_prev_page if self.rec_prev_page and self.rec_prev_page != "REC" else "HOME"
                            self.page = ret_pg
                            self.show_hud(f"REC OFF > {ret_pg}", 1.0)
                    elif ev == "ERASE":
                        if self.ideas_mode:
                            if self.ideas_take_confirm:
                                self._ideas_discard_take()
                            elif self.shift_down:
                                self.ideas_clear_lane(self.ideas_sel_part, self.ideas_active_lane)
                            elif self.ideas_erase_confirm:
                                sel_e = int(self.ideas_erase_sel)
                                if sel_e == 0:
                                    self.ideas_clear_lane(self.ideas_sel_part, self.ideas_active_lane)
                                    self.ideas_erase_confirm = False
                                elif sel_e == 1:
                                    self._ideas_delete_part(self.ideas_sel_part)
                                else:
                                    self.ideas_erase_confirm = False
                                    self.show_hud("ERASE CANCELLED", 0.85)
                            else:
                                self.ideas_erase_confirm = True
                                self.ideas_erase_sel = 0
                                self.show_hud("ERASE: SEL/ALL/CANCEL", 1.1)
                        else:
                            self.erase_down = True
                            self.erase_used_combo = False
                    elif ev == "LEFT":
                        # Shift octave DOWN cleanly even while preset browser or ARP is active
                        new_oct = max(-3, self.octave - 1)
                        d_oct = new_oct - self.octave
                        self.octave = new_oct
                        if d_oct != 0:
                            if self.ui.get("arp_latch") and self.latch_notes:
                                self.arp_latch_oct_shift = max(-4, min(4, int(self.arp_latch_oct_shift) + d_oct))
                            elif self.held_notes:
                                self.arp_held_oct_shift = max(-4, min(4, int(self.arp_held_oct_shift) + d_oct))
                        self.oct_flash_dir = -1
                        self.oct_flash_until = now_ev + 0.35
                        self.show_hud(f"OCT {self.octave:+d}", 0.8)
                    elif ev == "RIGHT":
                        new_oct = min(3, self.octave + 1)
                        d_oct = new_oct - self.octave
                        self.octave = new_oct
                        if d_oct != 0:
                            if self.ui.get("arp_latch") and self.latch_notes:
                                self.arp_latch_oct_shift = max(-4, min(4, int(self.arp_latch_oct_shift) + d_oct))
                            elif self.held_notes:
                                self.arp_held_oct_shift = max(-4, min(4, int(self.arp_held_oct_shift) + d_oct))
                        self.oct_flash_dir = 1
                        self.oct_flash_until = now_ev + 0.35
                        self.show_hud(f"OCT {self.octave:+d}", 0.8)
            # v17: Short-release SETTINGS does nothing (long-press handled in tick_tracks)
            if "SAVE_BTN" in self.btn_down and "SAVE_BTN" not in pressed:
                self.settings_hold_since = None
                self.settings_hold_fired = False
            # v18: Short-release ARP cleanly overrides overlays & opens/cycles ARP page
            if "ARP_BTN" in self.btn_down and "ARP_BTN" not in pressed:
                if self.arp_hold_since is not None and not self.arp_hold_fired:
                    was_mix = self.mixer_open
                    was_aj = self.autojam_mode
                    was_ideas = self.ideas_mode
                    self.mixer_open = False
                    if self.ideas_mode:
                        self.exit_ideas(to_page="ARP", msg="")
                    if self.autojam_mode:
                        self.exit_autojam(to_page="ARP", msg="ARP")
                    if self.kb_mode or self.chord_mode or self.notes_mode or self.perform_mode:
                        self.kb_mode = False
                        self.chord_mode = False
                        self.notes_mode = False
                        self.perform_mode = False
                        self.perform_fx = 0
                        self.perform_held_pads.clear()
                        self.set_param(P_PERF_FX, 0.0)
                        self._release_pad_synth_notes()
                    if not was_mix and not was_aj and not was_ideas and self.page == "ARP" and not self.browser_open:
                        subs = self.subs_for("ARP")
                        self.sub_idx["ARP"] = (self.cur_sub("ARP") + 1) % max(1, len(subs))
                        self.save_global_state()
                        self.show_hud(f"ARP {self.sub_idx['ARP'] + 1}/{len(subs)} {subs[self.sub_idx['ARP']]}", 1.0)
                    else:
                        self.arp_prev_page = self.page if self.page != "ARP" else (self.arp_prev_page or "HOME")
                        self._push_page("ARP")
                        self.page = "ARP"
                        self.browser_open = False
                        subs = self.subs_for("ARP")
                        self.show_hud(f"ARP {self.cur_sub('ARP') + 1}/{len(subs)} {subs[self.cur_sub('ARP')]}", 0.9)
                self.arp_hold_since = None
                self.arp_hold_fired = False
            # v25: Release FX / SEQ 5s super-shortcut timers
            if "FX" in self.btn_down and "FX" not in pressed:
                self.fx_hold_since = None
                self.fx_hold_fired = False
            if "SEQ" in self.btn_down and "SEQ" not in pressed:
                self.seq_hold_since = None
                self.seq_hold_fired = False
            # v17: ERASE release without GROUP A-D combo runs normal clear (undoable!)
            if "ERASE" in self.btn_down and "ERASE" not in pressed:
                if not self.ideas_mode and not self.erase_used_combo:
                    self._push_undo()
                    if self.page == "SEQ":
                        for s_i in range(64):
                            self.lib.mp_set_drum_step(self.sel_drum, s_i, 0)
                        self._clear_drum_step_fx(self.sel_drum)
                        self.show_hud(f"CLEARED {self.drum_names[self.sel_drum]} (4 BAR)", 1.0)
                    else:
                        self.rec_events.clear()
                        self.rec_active_notes.clear()
                        self.show_hud("SYNTH LOOP CLEARED", 1.0)
                self.erase_down = False
                self.erase_used_combo = False
            # v13: On CHAIN button release, keep chain running if slots selected (click-to-chain works too!)
            if "BUTTON_4" in self.btn_down and "BUTTON_4" not in pressed and self.chain_holding:
                self.chain_holding = False
                if self.chain_slots:
                    self.chain_active = True
                    self.chain_pos = 0
                    self.chain_last_bar = -1
                    self.chain_last_slot = -1
                    self.show_hud(f"CHAIN RUN ({len(self.chain_slots)} SLOTS)", 1.2)
            # v13: Short-release REC when started from SEQ opens REC menu; long-hold cleared drums in place
            if ("REC" in self.btn_down) and ("REC" not in pressed):
                if self.rec_hold_since is not None and not self.rec_hold_cleared and self.rec_press_page == "SEQ":
                    self.rec_prev_page = "SEQ"
                    self.page = "REC"
                    self.show_hud("REC MENU", 0.9)
            self.btn_down = pressed
            if "REC" not in pressed and "RECORD" not in pressed:
                self.rec_hold_since = None
                self.rec_hold_cleared = False

            file_down = any(_bit_set(d, b) for b in self.file_bits)
            if self.file_menu_open:
                if not file_down:
                    self.file_menu_needs_release = False
                elif not getattr(self, "file_menu_needs_release", False) and not getattr(self, "_file_was_down", False):
                    self.file_menu_open = False
                    self.show_hud("CANCELLED", 0.8)
                self.file_since = None
            else:
                if file_down and self.file_since is None:
                    self.file_since = time.monotonic()
                    self.log("FILE button pressed")
                elif not file_down and self.file_since is not None:
                    self.file_since = None
            self._file_was_down = file_down

            pos = d[n.ENCODER_OFFSET] & 0x0F if n.ENCODER_OFFSET < len(d) else 0
            if self.enc_pos is not None and not initial:
                delta = n.wrapped_delta(pos, self.enc_pos, n.ENCODER_STEPS, 7)
                if delta:
                    now_enc = time.monotonic()
                    self._wake_screensaver(now_enc)
                    self.boot_until = 0.0
                    step = 1 if delta > 0 else -1
                    if now_enc < self.vol_overlay_until:
                        # VOLUME button locks 4D encoder solely to GLOBAL master volume (persisted!)
                        self.master_gain_db = round(max(-24.0, min(6.0, float(self.master_gain_db) + step * 0.5)), 2)
                        self.apply_master_gain()
                        self.save_global_state()
                        self.vol_overlay_until = now_enc + 3.5
                    elif now_enc < self.tempo_overlay_until:
                        # TEMPO button locks 4D encoder to tempo (+-1.0, SHIFT = +-0.1 decimal!)
                        inc = 0.1 if self.shift_down else 1.0
                        self.bpm = round(max(60.0, min(200.0, float(self.bpm) + step * inc)), 1)
                        self.set_param(P_BPM, self.bpm)
                        self.tempo_overlay_until = now_enc + 3.5
                    elif now_enc < self.swing_overlay_until:
                        # SWING button locks 4D encoder to global swing (drums + ARP + rec loop)
                        self.ui["swing"] = max(50.0, min(75.0, float(self.ui.get("swing", 50.0)) + step * 1.0))
                        self.set_param(P_SWING, float(self.ui["swing"]))
                        self.swing_overlay_until = now_enc + 3.5
                    elif self.shift_down and (self.strip_mode in (1, 2) or self.perform_mode or self.notes_mode):
                        # Smart Strip mirror via SHIFT + 4D encoder (controls PITCH, MOD, PERFORM/NOTES scrub)
                        if self.strip_mode == 1:
                            norm_s = max(0.0, min(1.0, ((self.pitch_bend + step * 0.1) + 1.0) * 0.5))
                            self._apply_strip_norm(norm_s, active=True)
                        elif self.strip_mode == 2:
                            norm_s = max(0.0, min(1.0, self.mod_wheel + step * 0.08))
                            self._apply_strip_norm(norm_s, active=True)
                        else:
                            cur_n = self.strip_val if self.strip_scrub_idx >= 0 else 0.0
                            norm_s = max(0.0, min(1.0, cur_n + step * (1.0 / 15.0)))
                            self._apply_strip_norm(norm_s, active=True)
                    elif self.browser_open and self.page != "SEQ":
                        self.apply_preset(self.preset_idx + step)
                    elif self.autojam_mode and self.presets:
                        # v23: In Pad Mode, 4D encoder freely picks the Synth voice preset (PLAY starts/stops!)
                        self.apply_preset(self.preset_idx + step, silent=True)
                        pname = self.presets[self.preset_idx].get("name", "SYNTH")
                        self.show_hud(f"VOICE: {str(pname)[:16]}", 1.0)
                    elif self.page == "SAVE" and self.save_bank_x_only:
                        if not self.save_confirm_open:
                            ns = (int(self.ui["save_slot"]) + step) % BANK_X_SLOTS
                            self.ui["save_slot"] = ns
                            self.show_hud(f"BANK X{ns:03d} {'[USED]' if str(ns) in self.bank_x else '[EMPTY]'}", 0.85)
                    elif self.ideas_mode:
                        if self.ideas_take_confirm:
                            self.ideas_take_sel = 1 if step > 0 else 0
                        elif self.ideas_erase_confirm:
                            self.ideas_erase_sel = max(0, min(2, int(self.ideas_erase_sel) + (1 if step > 0 else -1)))
                        elif self.ideas_edit_mode:
                            # 4D TURN: single note selection; SHIFT+TURN: Windows-style range multi-select!
                            sp = self.ideas_sel_part % IDEAS_MAX_PARTS
                            ti = int(self.ideas_active_lane) & 7
                            part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
                            idxs = self._ideas_slot_event_indices(part, ti)
                            if not idxs:
                                self.ideas_edit_note = -1
                                self.show_hud(f"T{ti + 1}:{IDEAS_LANE_NAMES[ti]} EMPTY", 0.8)
                            elif self.shift_down:
                                # Extend contiguous selection range [anchor .. cursor]
                                if self.ideas_edit_note >= 0:
                                    cur_c = int(self.ideas_edit_note)
                                    self.ideas_edit_anchor = cur_c
                                elif self.ideas_edit_note == -2:
                                    cur_c = int(self.ideas_edit_sel_b) if int(self.ideas_edit_sel_a) == int(self.ideas_edit_anchor) else int(self.ideas_edit_sel_a)
                                else:
                                    self.ideas_edit_anchor = 0
                                    cur_c = 0
                                nxt_c = max(0, min(len(idxs) - 1, cur_c + (1 if step > 0 else -1)))
                                self.ideas_edit_sel_a = min(self.ideas_edit_anchor, nxt_c)
                                self.ideas_edit_sel_b = max(self.ideas_edit_anchor, nxt_c)
                                self.ideas_edit_note = -2
                                self.show_hud(f"SEL #{self.ideas_edit_sel_a + 1}-#{self.ideas_edit_sel_b + 1}/{len(idxs)}", 0.85)
                            else:
                                cur_n = int(self.ideas_edit_note)
                                if cur_n == -2:
                                    cur_n = int(self.ideas_edit_sel_b) if step > 0 else int(self.ideas_edit_sel_a)
                                nxt_n = max(-1, min(len(idxs) - 1, cur_n + (1 if step > 0 else -1)))
                                self.ideas_edit_note = nxt_n
                                if nxt_n >= 0:
                                    self.ideas_edit_anchor = nxt_n
                                    self.ideas_edit_sel_a = nxt_n
                                    self.ideas_edit_sel_b = nxt_n
                                    ev_n = part["events"][idxs[nxt_n]]
                                    self.show_hud(f"NOTE #{nxt_n + 1}/{len(idxs)} @{float(ev_n[0]):.1f}", 0.85)
                                else:
                                    self.show_hud(f"SEL: ALL ({len(idxs)}N)", 0.8)
                        elif self.ideas_kb_open:
                            self.ideas_kb_idx = (int(self.ideas_kb_idx) + step) % 42
                        elif self.ideas_part_edit_open:
                            sp = self.ideas_sel_part % IDEAS_MAX_PARTS
                            part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
                            f = int(self.ideas_part_edit_field) % 3
                            if f == 0:
                                part["type"] = (int(part["type"]) + step) & 7
                                self._save_ideas()
                                self.show_hud(f"TYPE: {IDEAS_PART_TYPES[part['type']]}", 0.8)
                            elif f == 2:
                                cur_b = int(part["bars"])
                                bi = IDEAS_BAR_OPTS.index(cur_b) if cur_b in IDEAS_BAR_OPTS else 2
                                nb = IDEAS_BAR_OPTS[(bi + step) % len(IDEAS_BAR_OPTS)]
                                part["bars"] = nb
                                self._save_ideas()
                                self.show_hud(f"LENGTH: {nb} BARS", 0.8)
                        elif self.ideas_browser_open and self.presets:
                            # 4D encoder TURN browses ROM presets + audible preview even if muted!
                            sp = self.ideas_sel_part % IDEAS_MAX_PARTS
                            ti = int(self.ideas_active_lane) & 7
                            part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
                            cur_pi = self._ideas_resolve_preset_idx(part, ti)
                            nxt_pi = (cur_pi + step) % len(self.presets)
                            part["inst_presets"][ti] = nxt_pi
                            part["preset_idx"] = nxt_pi
                            part["inst_cut"][ti] = None
                            part["inst_res"][ti] = None
                            self._ideas_push_track_preset(sp, ti, nxt_pi)
                            self._ideas_audition_track(ti, part)
                            self._save_ideas()
                            bk = str(self.presets[nxt_pi].get("bank", ""))
                            pname = str(self.presets[nxt_pi].get("name", "SYNTH"))[:14]
                            self.show_hud(f"T{ti + 1} [{bk}] {pname}", 0.9)
                        elif self.presets:
                            # Quick scroll preset directly in Song Mode + audible preview
                            sp = self.ideas_sel_part % IDEAS_MAX_PARTS
                            ti = int(self.ideas_active_lane) & 7
                            part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
                            cur_pi = self._ideas_resolve_preset_idx(part, ti)
                            nxt_pi = (cur_pi + step) % len(self.presets)
                            part["inst_presets"][ti] = nxt_pi
                            part["preset_idx"] = nxt_pi
                            part["inst_cut"][ti] = None
                            part["inst_res"][ti] = None
                            self._ideas_push_track_preset(sp, ti, nxt_pi)
                            self._ideas_audition_track(ti, part)
                            self._save_ideas()
                            bk = str(self.presets[nxt_pi].get("bank", ""))
                            pname = str(self.presets[nxt_pi].get("name", "SYNTH"))[:14]
                            self.show_hud(f"T{ti + 1} [{bk}] {pname}", 0.9)
                    elif self.sample_mode and (self.sample_sub & 3) == 3:
                        if self.shift_down:
                            self._sample_tweak_top_bar(step)
                        elif self.sample_browser_open:
                            n_ent = max(1, len(self.sample_dir_entries))
                            self.sample_browser_cur = (int(self.sample_browser_cur) + step) % n_ent
                            if self.sample_dir_entries:
                                self.show_hud(self.sample_dir_entries[self.sample_browser_cur][0], 0.65)
                        else:
                            self.sample_step_lane = (int(self.sample_step_lane) + step) & 15
                            self._sample_sync_knob_targets(snap=True)
                            nm = self.sample_slots[self.sample_step_lane]["name"] or "EMPTY"
                            self.show_hud(f"S{self.sample_step_lane + 1:02d}: {nm[:12]}", 0.7)
                    elif self.page == "SEQ":
                        # v23: In SEQ mode, 4D encoder picks Drum Kits (never Synth presets)
                        self._apply_drum_kit(self.drum_kit + step, show_hud=True)
                    else:
                        # v13: Clearer toast label "Synth Algo: X"
                        cur = int(self.params[P_OSC_WAVE]) % len(self.engines)
                        pi = self.osc_order.index(cur) if cur in self.osc_order else 0
                        nxt = self.osc_order[(pi + step) % len(self.osc_order)]
                        self.set_param(P_OSC_WAVE, nxt)
                        self.show_hud(f"Synth Algo: {self.engines[nxt]}", 1.1)
            self.enc_pos = pos

            nav = set()
            for name, btn in (("push", n.ENCODER_PUSH), ("up", n.ENCODER_UP), ("down", n.ENCODER_DOWN),
                              ("left", n.ENCODER_LEFT), ("right", n.ENCODER_RIGHT)):
                if _bit_set(d, btn):
                    nav.add(name)
            if not initial:
                now_nav = time.monotonic()
                for ev in nav - self.nav_down:
                    self._wake_screensaver(now_nav)
                    self.boot_until = 0.0
                    if now_nav < self.vol_overlay_until or now_nav < self.tempo_overlay_until or now_nav < self.swing_overlay_until:
                        if ev == "push":
                            self.vol_overlay_until = 0.0
                            self.tempo_overlay_until = 0.0
                            self.swing_overlay_until = 0.0
                        continue
                    if ev == "push":
                        if self.sample_mode:
                            if (self.sample_sub & 3) == 0:
                                self._scan_ni_sd_plugins(quiet=False)
                            elif (self.sample_sub & 3) == 3:
                                if self.sample_replace_open:
                                    pnm, pfp = self.sample_pending_wav
                                    self.sample_replace_open = False
                                    self.sample_browser_open = False
                                    self.sample_pending_wav = ("", "")
                                    if pfp:
                                        self._sample_load_wav_to_slot(self.sample_step_lane, pnm, pfp)
                                elif not self.sample_browser_open:
                                    self.sample_browser_open = True
                                    self._scan_samples_dir(quiet=True)
                                    self.show_hud("SAMPLES/ BROWSER", 0.8)
                                else:
                                    if self.sample_dir_entries and 0 <= self.sample_browser_cur < len(self.sample_dir_entries):
                                        nm, fullp, is_d = self.sample_dir_entries[self.sample_browser_cur]
                                        if is_d:
                                            self._scan_samples_dir(fullp, quiet=False)
                                        else:
                                            slot = self.sample_slots[self.sample_step_lane & 15]
                                            if slot["loaded"]:
                                                self.sample_pending_wav = (nm, fullp)
                                                self.sample_replace_open = True
                                                self.show_hud(f"REPLACE S{self.sample_step_lane + 1:02d}?", 1.1)
                                            else:
                                                self.sample_browser_open = False
                                                self._sample_load_wav_to_slot(self.sample_step_lane, nm, fullp)
                                    else:
                                        self._scan_samples_dir(quiet=False)
                            continue
                        if self.page == "SAVE" and self.save_bank_x_only:
                            slot = int(self.ui["save_slot"]) % BANK_X_SLOTS
                            if self.save_confirm_open:
                                self.save_confirm_open = False
                                self.save_bank_x_slot(slot, force_all=True)
                                self.save_bank_x_only = False
                                self.page = self.save_prev_page if self.save_prev_page and self.save_prev_page != "SAVE" else "HOME"
                            elif str(slot) in self.bank_x:
                                self.save_confirm_open = True
                                self.show_hud(f"OVERWRITE X{slot:03d}?", 1.1)
                            else:
                                self.save_bank_x_slot(slot, force_all=True)
                                self.save_bank_x_only = False
                                self.page = self.save_prev_page if self.save_prev_page and self.save_prev_page != "SAVE" else "HOME"
                        elif self.ideas_mode:
                            if self.ideas_kb_open:
                                # Handle OG M+ keyboard key activation safely across all keys 0..41
                                ki = max(0, min(41, int(self.ideas_kb_idx)))
                                buf_s = str(self.ideas_kb_buf or "")[:11]
                                sp = self.ideas_sel_part % IDEAS_MAX_PARTS
                                part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
                                if ki == 40:
                                    self.ideas_kb_open = False
                                    self.show_hud("NAME CANCELLED", 0.75)
                                elif ki == 41:
                                    part["name"] = buf_s.strip()[:11]
                                    self.ideas_kb_open = False
                                    self._save_ideas()
                                    self.show_hud(f"SAVED: {part['name'] or 'DEFAULT'}", 0.9)
                                elif ki == 39:
                                    self.ideas_kb_buf = buf_s[:-1]
                                elif ki == 38:
                                    if len(buf_s) < 11:
                                        self.ideas_kb_buf = buf_s + " "
                                elif 0 <= ki < min(38, len(IDEAS_KB_CHARS)):
                                    if len(buf_s) < 11:
                                        self.ideas_kb_buf = buf_s + str(IDEAS_KB_CHARS[ki])
                                continue
                            if self.shift_down:
                                # SHIFT + 4D PUSH toggles Part Summary Editor cleanly!
                                self.ideas_part_edit_open = not self.ideas_part_edit_open
                                self.ideas_kb_open = False
                                self.ideas_browser_open = False
                                self.ideas_part_edit_field = 0
                                self.show_hud("PART SUMMARY" if self.ideas_part_edit_open else "SUMMARY CLOSED", 0.85)
                                continue
                            if self.ideas_part_edit_open:
                                f = int(self.ideas_part_edit_field) % 3
                                sp = self.ideas_sel_part % IDEAS_MAX_PARTS
                                part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
                                if f == 1:
                                    self.ideas_kb_buf = str(part.get("name", ""))[:11]
                                    self.ideas_kb_idx = 10
                                    self.ideas_kb_open = True
                                    self.show_hud("KEYBOARD (ENTER/CANCEL)", 0.9)
                                elif f == 0:
                                    part["type"] = (int(part["type"]) + 1) & 7
                                    self._save_ideas()
                                    self.show_hud(f"TYPE: {IDEAS_PART_TYPES[part['type']]}", 0.8)
                                else:
                                    cur_b = int(part["bars"])
                                    bi = IDEAS_BAR_OPTS.index(cur_b) if cur_b in IDEAS_BAR_OPTS else 2
                                    nb = IDEAS_BAR_OPTS[(bi + 1) % len(IDEAS_BAR_OPTS)]
                                    part["bars"] = nb
                                    self._save_ideas()
                                    self.show_hud(f"LENGTH: {nb} BARS", 0.8)
                                continue
                            if self.ideas_take_confirm:
                                if int(self.ideas_take_sel) == 0:
                                    self._ideas_keep_take()
                                else:
                                    self._ideas_discard_take()
                                continue
                            if self.ideas_erase_confirm:
                                sel_e = int(self.ideas_erase_sel)
                                if sel_e == 0:
                                    self.ideas_clear_lane(self.ideas_sel_part, self.ideas_active_lane)
                                    self.ideas_erase_confirm = False
                                elif sel_e == 1:
                                    self._ideas_delete_part(self.ideas_sel_part)
                                else:
                                    self.ideas_erase_confirm = False
                                    self.show_hud("ERASE CANCELLED", 0.85)
                                continue
                            ti = int(self.ideas_active_lane) & 7
                            part = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS])
                            if self.ideas_edit_mode:
                                # 4D PUSH toggles ALL <-> #1 single note selection and auditions it
                                idxs = self._ideas_slot_event_indices(part, ti)
                                if not idxs:
                                    self.ideas_edit_note = -1
                                    self.show_hud(f"T{ti + 1} NO NOTES", 0.75)
                                elif self.ideas_edit_note == -1:
                                    self.ideas_edit_note = 0
                                    self.ideas_edit_anchor = 0
                                    self.ideas_edit_sel_a = 0
                                    self.ideas_edit_sel_b = 0
                                    ev_n = part["events"][idxs[0]]
                                    aud_m = max(24, min(108, int(ev_n[1]) + int(part["inst_xpose"][ti])))
                                    if hasattr(self.lib, "mp_mt_note"):
                                        self.lib.mp_mt_note(ti, aud_m, max(40, min(127, int(ev_n[2]))))
                                    self.ideas_playing_offs.append((now_nav + 0.24, ti, aud_m))
                                    self.show_hud(f"EDIT #1/{len(idxs)}", 0.8)
                                else:
                                    self.ideas_edit_note = -1
                                    self.show_hud(f"EDIT: ALL ({len(idxs)}N)", 0.8)
                                continue
                            # Song/Record Mode: 4D PUSH opens/closes Bank & Preset Browser for active track
                            self.ideas_browser_open = not self.ideas_browser_open
                            if self.ideas_browser_open:
                                self.show_hud(f"BROWSE T{ti + 1}:{IDEAS_LANE_NAMES[ti]}", 0.9)
                            else:
                                pidx = self._ideas_resolve_preset_idx(part, ti)
                                pnm = str(self.presets[pidx].get("name", "SYNTH"))[:14] if (self.presets and 0 <= pidx < len(self.presets)) else "SYNTH"
                                self.show_hud(f"LOADED T{ti + 1}: {pnm}", 0.95)
                        elif self.page == "LOCK" and not self.browser_open and not self.mixer_open:
                            act = int(self.ui["lock_action"]) & 3
                            sl = int(self.ui["lock_slot"]) % LOCK_SLOTS
                            if act == 0:
                                self._lock_save_click(sl)
                            elif act == 1:
                                self._push_undo()
                                self.lock_recall(sl)
                            elif act == 2:
                                self._push_undo()
                                self.lock_clear(sl)
                            else:
                                self.cancel_chain("CHAIN CANCELLED")
                        elif self.page == "SEQ" and not self.autojam_mode:
                            # v23: In SEQ mode, 4D push cycles Drum Kits instead of opening Synth preset browser!
                            self.browser_open = False
                            self._apply_drum_kit(self.drum_kit + (-1 if self.shift_down else 1), show_hud=True)
                        else:
                            if not self.browser_open:
                                # v20/v23: Open Synth preset browser (also freed up in Pad Mode!)
                                self.committed_preset_idx = int(self.preset_idx)
                                try:
                                    self.committed_snap = self.capture_snapshot()
                                except Exception as e:
                                    self.committed_snap = None
                                    self.log(f"browser snap err: {e}")
                                self.browser_open = True
                                self.show_hud("PREVIEW (PUSH: LOAD)", 1.0)
                            else:
                                # Clicking 4D encoder commits the previewed preset!
                                self.committed_preset_idx = int(self.preset_idx)
                                self.committed_snap = None
                                self.browser_open = False
                                pname = self.presets[self.preset_idx].get("name", "PRESET") if self.presets else "PRESET"
                                self.show_hud(f"LOADED: {pname[:18]}", 1.1)
                    elif ev in ("up", "down"):
                        if self.sample_mode and (self.sample_sub & 3) == 3:
                            if self.sample_browser_open:
                                n_ent = max(1, len(self.sample_dir_entries))
                                self.sample_browser_cur = (int(self.sample_browser_cur) + (-1 if ev == "up" else 1)) % n_ent
                                if self.sample_dir_entries:
                                    self.show_hud(self.sample_dir_entries[self.sample_browser_cur][0], 0.65)
                            else:
                                # Bottom-to-top 4x4 slot grid matching physical pads: UP=+4, DOWN=-4
                                dlt = 4 if ev == "up" else -4
                                self.sample_step_lane = (int(self.sample_step_lane) + dlt) & 15
                                self._sample_sync_knob_targets(snap=True)
                                nm = self.sample_slots[self.sample_step_lane]["name"] or "EMPTY"
                                self.show_hud(f"S{self.sample_step_lane + 1:02d}: {nm[:12]}", 0.7)
                        elif self.page == "SAVE" and self.save_bank_x_only:
                            if self.save_confirm_open:
                                self.save_confirm_open = False
                                self.show_hud("SAVE CANCELLED", 0.8)
                            else:
                                delta_s = -16 if ev == "up" else 16
                                ns = (int(self.ui["save_slot"]) + delta_s) % BANK_X_SLOTS
                                self.ui["save_slot"] = ns
                                self.show_hud(f"BANK X{ns:03d} {'[USED]' if str(ns) in self.bank_x else '[EMPTY]'}", 0.8)
                        elif self.ideas_mode:
                            if self.ideas_kb_open:
                                ki = int(self.ideas_kb_idx)
                                if ev == "up":
                                    if ki >= 40:
                                        self.ideas_kb_idx = 32 if ki == 40 else 37
                                    elif ki >= 10:
                                        self.ideas_kb_idx = ki - 10
                                    else:
                                        self.ideas_kb_idx = 40 if ki < 5 else 41
                                else:
                                    if ki >= 40:
                                        self.ideas_kb_idx = 2 if ki == 40 else 7
                                    elif ki >= 30:
                                        self.ideas_kb_idx = 40 if (ki - 30) < 5 else 41
                                    else:
                                        self.ideas_kb_idx = ki + 10
                            elif self.ideas_part_edit_open:
                                self.ideas_part_edit_field = (int(self.ideas_part_edit_field) + (-1 if ev == "up" else 1)) % 3
                            elif self.ideas_take_confirm:
                                self._ideas_discard_take()
                            elif self.ideas_erase_confirm:
                                self.ideas_erase_confirm = False
                                self.show_hud("ERASE CANCELLED", 0.85)
                            elif self.ideas_edit_mode:
                                # 4D UP/DOWN exclusively transposes selected note(s) (±1 ST, ±12 ST with SHIFT)!
                                sp = self.ideas_sel_part % IDEAS_MAX_PARTS
                                ti = int(self.ideas_active_lane) & 7
                                part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
                                targets = self._ideas_edit_targets(part, ti)
                                if not targets:
                                    self.show_hud(f"T{ti + 1} NO NOTES", 0.8)
                                else:
                                    dp = (12 if self.shift_down else 1) * (1 if ev == "up" else -1)
                                    last_m = 60
                                    for idx in targets:
                                        ev_n = part["events"][idx]
                                        nm = max(24, min(108, int(ev_n[1]) + dp))
                                        ev_n[1] = nm
                                        last_m = nm
                                    self._save_ideas()
                                    if hasattr(self.lib, "mp_mt_note"):
                                        aud_m = max(24, min(108, last_m + int(part["inst_xpose"][ti])))
                                        self.lib.mp_mt_note(ti, aud_m, 96)
                                        self.ideas_playing_offs.append((now_nav + 0.18, ti, aud_m))
                                    scope = "ALL" if self.ideas_edit_note == -1 else (f"#{self.ideas_edit_sel_a + 1}-{self.ideas_edit_sel_b + 1}" if self.ideas_edit_note == -2 else f"#{self.ideas_edit_note + 1}")
                                    self.show_hud(f"XPOSE {scope} {dp:+d} ST", 0.8)
                            elif self.ideas_browser_open:
                                # Inside preset browser overlay: 4D UP/DOWN jumps preset BANK
                                self._ideas_jump_bank(-1 if ev == "up" else 1)
                            else:
                                # v24 FIX: bottom-to-top matrix (P1..P4 bottom, P13..P16 top) => UP=+4, DOWN=-4!
                                dlt = 4 if ev == "up" else -4
                                self.ideas_sel_part = (self.ideas_sel_part + dlt) % IDEAS_MAX_PARTS
                                self.ideas_play_part = self.ideas_sel_part
                                self.ideas_edit_note = -1
                                self._ideas_load_part_tracks(self.ideas_sel_part)
                                self._ideas_sync_mutes()
                                self.show_hud(f"PART P{self.ideas_sel_part + 1:02d}/32", 0.85)
                        elif self.page == "SEQ":
                            # v12: 4D UP/DOWN cycles Drum Pattern (0..39)
                            self.load_drum_pattern(self.drum_pat + (1 if ev == "up" else -1))
                        else:
                            self._apply_drum_kit(self.drum_kit + (1 if ev == "up" else -1), show_hud=True)
                    elif ev in ("left", "right"):
                        if self.sample_mode and (self.sample_sub & 3) == 3:
                            dlt = 1 if ev == "right" else -1
                            if self.shift_down:
                                self.sample_top_sel = (int(self.sample_top_sel) + dlt) % 5
                                self.show_hud(("TEMPO", "AUTO-FILL", "RATCHET", "SWING", "LEN")[self.sample_top_sel], 0.7)
                            elif not self.sample_browser_open:
                                self.sample_step_lane = (int(self.sample_step_lane) + dlt) & 15
                                self._sample_sync_knob_targets(snap=True)
                                nm = self.sample_slots[self.sample_step_lane]["name"] or "EMPTY"
                                self.show_hud(f"S{self.sample_step_lane + 1:02d}: {nm[:12]}", 0.7)
                            continue
                        if self.page == "SAVE" and self.save_bank_x_only:
                            if self.save_confirm_open:
                                self.save_confirm_open = False
                                self.show_hud("SAVE CANCELLED", 0.8)
                            else:
                                delta_s = -4 if ev == "left" else 4
                                ns = (int(self.ui["save_slot"]) + delta_s) % BANK_X_SLOTS
                                self.ui["save_slot"] = ns
                                self.show_hud(f"BANK X{ns:03d} {'[USED]' if str(ns) in self.bank_x else '[EMPTY]'}", 0.8)
                        elif self.ideas_mode:
                            if self.ideas_kb_open:
                                ki = int(self.ideas_kb_idx)
                                d = 1 if ev == "right" else -1
                                if ki >= 40:
                                    self.ideas_kb_idx = 41 if ki == 40 else 40
                                else:
                                    r = ki // 10
                                    c = (ki % 10 + d) % 10
                                    self.ideas_kb_idx = r * 10 + c
                            elif self.ideas_part_edit_open:
                                sp = self.ideas_sel_part % IDEAS_MAX_PARTS
                                part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
                                f = int(self.ideas_part_edit_field) % 3
                                d = 1 if ev == "right" else -1
                                if f == 0:
                                    part["type"] = (int(part["type"]) + d) & 7
                                    self._save_ideas()
                                    self.show_hud(f"TYPE: {IDEAS_PART_TYPES[part['type']]}", 0.8)
                                elif f == 2:
                                    cur_b = int(part["bars"])
                                    bi = IDEAS_BAR_OPTS.index(cur_b) if cur_b in IDEAS_BAR_OPTS else 2
                                    nb = IDEAS_BAR_OPTS[(bi + d) % len(IDEAS_BAR_OPTS)]
                                    part["bars"] = nb
                                    self._save_ideas()
                                    self.show_hud(f"LENGTH: {nb} BARS", 0.8)
                            elif self.ideas_take_confirm:
                                self.ideas_take_sel = 1 if ev == "right" else 0
                            elif self.ideas_erase_confirm:
                                self.ideas_erase_sel = max(0, min(2, int(self.ideas_erase_sel) + (1 if ev == "right" else -1)))
                            elif self.ideas_edit_mode:
                                # 4D LEFT/RIGHT exclusively nudges selected note(s) in time (±0.25 with SHIFT, ±0.5 default)!
                                sp = self.ideas_sel_part % IDEAS_MAX_PARTS
                                ti = int(self.ideas_active_lane) & 7
                                part = self._ideas_ensure_part_fields(self.ideas_parts[sp])
                                tot = self._ideas_part_steps(sp)
                                targets = self._ideas_edit_targets(part, ti)
                                if not targets:
                                    self.show_hud(f"T{ti + 1} NO NOTES", 0.8)
                                else:
                                    nudge = (0.25 if self.shift_down else 0.5) * (1 if ev == "right" else -1)
                                    for idx in targets:
                                        ev_n = part["events"][idx]
                                        ev_n[0] = round((float(ev_n[0]) + nudge) % tot, 2)
                                    self._save_ideas()
                                    scope = "ALL" if self.ideas_edit_note == -1 else (f"#{self.ideas_edit_sel_a + 1}-{self.ideas_edit_sel_b + 1}" if self.ideas_edit_note == -2 else f"#{self.ideas_edit_note + 1}")
                                    self.show_hud(f"MOVE {scope} {nudge:+.2f} ST", 0.8)
                            elif self.ideas_browser_open:
                                self._ideas_jump_bank(-1 if ev == "left" else 1)
                            else:
                                dlt = 1 if ev == "right" else -1
                                self.ideas_sel_part = (self.ideas_sel_part + dlt) % IDEAS_MAX_PARTS
                                self.ideas_play_part = self.ideas_sel_part
                                self.ideas_edit_note = -1
                                self._ideas_load_part_tracks(self.ideas_sel_part)
                                self._ideas_sync_mutes()
                                self.show_hud(f"PART P{self.ideas_sel_part + 1:02d}/32", 0.85)
                        elif self.page == "SEQ" and not self.browser_open and not self.autojam_mode:
                            # v12: 4D LEFT/RIGHT jumps VIEW BAR (1..4)
                            vb = (int(self.ui.get("view_bar", 0)) + (1 if ev == "right" else -1)) & 3
                            self.ui["view_bar"] = vb
                            self.ui["bar_view"] = 1  # pin automatically when manually stepping bars
                            self.show_hud(f"VIEW BAR {vb + 1}/4 (PIN)", 0.9)
                        elif self.page == "FX" and not self.browser_open and not self.mixer_open and not self.autojam_mode:
                            self.fx_target = (self.fx_target + (1 if ev == "right" else -1)) % 3
                            self.show_hud(f"FX TARGET: {TRACK_NAMES[self.fx_target]}", 1.0)
                        else:
                            self.jump_bank(1 if ev == "right" else -1)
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
                    self._wake_screensaver()
                    self.boot_until = 0.0
                    if not self.pad_down[pad]:
                        self.pad_down[pad] = True
                        if self.shift_down and self.ideas_mode:
                            # SHIFT + PAD 1..16 jumps directly to Song Part within active Bank (A:1-16 / B:17-32)
                            bank = 1 if self.ideas_sel_part >= 16 else 0
                            target_p = (bank * 16 + pnum) % IDEAS_MAX_PARTS
                            self.ideas_sel_part = target_p
                            self.ideas_play_part = target_p
                            self._ideas_apply_part_preset(target_p)
                            self._ideas_sync_mutes()
                            pt = IDEAS_PART_TYPES[int(self.ideas_parts[target_p]["type"]) & 7]
                            self.show_hud(f"PART {target_p + 1:02d}: {pt}", 0.85)
                        elif self.shift_down and not self.autojam_mode and self.page not in ("SEQ", "LOCK") and pnum in (0, 1):
                            if pnum == 0:
                                self.undo_action()
                            else:
                                self.redo_action()
                        elif self.sample_mode:
                            if (self.sample_sub & 3) == 0:
                                self.sample_plugin_sel = pnum
                                if pnum < len(self.sample_plugins):
                                    self.show_hud(f"PAD {pnum + 1}: {self.sample_plugins[pnum][0]}", 1.0)
                                else:
                                    self.show_hud(f"PAD {pnum + 1}: EMPTY", 0.75)
                            elif (self.sample_sub & 3) == 3:
                                # Elektron-style step pad: short tap toggles step; hold + turn knob writes p-lock!
                                now_sp = time.monotonic()
                                if pnum not in self.sample_held_pads:
                                    self.sample_held_pads.append(pnum)
                                self.sample_pad_down_t[pnum] = now_sp
                                self.sample_pad_plocked.discard(pnum)
                                self.sample_lock_step = pnum
                                self._sample_sync_knob_targets(self.sample_step_lane, pnum, snap=False)
                        elif self.autojam_mode:
                            # v21: Tapping pad 0..15 selects that Lucid Rhythms visual on Track 0 (Synth voice)
                            self._apply_autojam_scene(pnum)
                        elif self.page == "SEQ":
                            # v14: Track held pads so holding pad + turning PROB/RETRIG/NUDGE/COND p-locks that step without toggling on release!
                            if pnum not in self.seq_held_pads:
                                self.seq_held_pads.append(pnum)
                            self.seq_plocked_pads.discard(pnum)
                        elif self.page == "LOCK":
                            if self.chain_holding or (int(self.ui["lock_action"]) & 3) == 3:
                                if str(pnum) in self.lock_mem and len(self.chain_slots) < 16:
                                    self.chain_slots.append(pnum)
                                    self.chain_pressed_any = True
                                    self.chain_active = True
                                    if len(self.chain_slots) == 1:
                                        self.chain_pos = 0
                                        self.chain_last_bar = -1
                                        self.chain_last_slot = -1
                                    self.show_hud(f"CHAIN +{pnum + 1} ({len(self.chain_slots)})", 0.9)
                                else:
                                    self.show_hud(f"L{pnum + 1:02d} EMPTY", 0.8)
                            else:
                                # v13: 0=SAVE, 1=RECALL, 2=CLEAR
                                act = int(self.ui["lock_action"]) & 3
                                if act == 0:
                                    self._lock_save_click(pnum)
                                elif act == 1:
                                    self._push_undo()
                                    self.lock_recall(pnum)
                                elif act == 2:
                                    self._push_undo()
                                    self.lock_clear(pnum)
                        elif self.perform_mode:
                            # v13: Momentary punch-in FX while pad is held
                            fx_id = pnum + 1
                            if fx_id not in self.perform_held_pads:
                                self.perform_held_pads.append(fx_id)
                            self.perform_fx = fx_id
                            self.set_param(P_PERF_FX, float(fx_id))
                            self.show_hud(f"FX: {PERFORM_FX_NAMES[fx_id]}", 0.65)
                        elif self.chord_mode:
                            # Auto-arm recording on first synth note while on REC page
                            if self.page == "REC" and int(self.ui.get("rec_auto_arm", 0)) and not self.recording:
                                self.recording = True
                                if not self.playing:
                                    self.playing = True
                                    self.rec_loop_start = time.monotonic()
                                    self.prog_start_t = self.rec_loop_start
                                    self.rec_last_beat_idx = -1
                                    self.lib.mp_set_playing(1)
                                self.show_hud("AUTO-ARM REC ON!", 0.9)
                            notes, cname = self.build_chord_for_pad(pnum)
                            self.chord_last_name = cname
                            self.chord_pad_notes[pnum] = notes
                            vel = self.apply_vel_curve(value, n.ANALOG_MAX)
                            if self.ui["arp_latch"]:
                                if not self.ui["arp_on"]:
                                    self.ui["arp_on"] = 1
                                    self.arp_next_t = time.monotonic()
                                if self.latch_clear_next:
                                    self.latch_notes = []
                                    self.latch_clear_next = False
                                    self.arp_latch_oct_shift = 0
                            now_ch = time.monotonic()
                            if self.ideas_mode and self.ideas_rec_armed and not self.playing:
                                self._ideas_arm_trigger(now_ch)
                            for cm in notes:
                                if cm not in self.held_notes:
                                    self.held_notes.append(cm)
                                if self.ui["arp_latch"]:
                                    self._arp_latch_add_note(cm)
                                if self.ideas_mode and self.recording and self.playing:
                                    self._ideas_note_on(cm, vel, now_ch)
                                elif self.recording and self.playing:
                                    self.rec_active_notes[cm] = (self._rec_step_now(now_ch), vel)
                                if self.ideas_mode:
                                    self._ideas_live_note_on(cm, vel)
                                elif not self.ui["arp_on"]:
                                    self.lib.mp_note_track(int(cm), vel, 0)
                            self.lib.mp_aftertouch(vel)
                            self.show_hud(f"CHORD: {cname}", 0.75)
                        else:
                            # Auto-arm recording on first synth note while on REC page
                            if self.page == "REC" and int(self.ui.get("rec_auto_arm", 0)) and not self.recording:
                                self.recording = True
                                if not self.playing:
                                    self.playing = True
                                    self.rec_loop_start = time.monotonic()
                                    self.prog_start_t = self.rec_loop_start
                                    self.rec_last_beat_idx = -1
                                    self.lib.mp_set_playing(1)
                                self.show_hud("AUTO-ARM REC ON!", 0.9)
                            vel = self.apply_vel_curve(value, n.ANALOG_MAX)
                            if self.notes_mode:
                                now_n = time.monotonic()
                                evs = self._build_notes_events(pnum, vel)
                                midi = evs[0][1]
                                self.notes_pad_map[pnum] = midi
                                self.notes_pad_extra[pnum] = [m for _, m, _, _ in evs]
                                self.notes_last_label = self._notes_event_label(midi, (pnum % 4) == 0)
                                if self.ui["prog_style"] > 0 and int(self.ui["prog_mode"]) == 0:
                                    self.prog_key_trig_bar = (self.prog_key_trig_bar + 1) % max(4, int(self.ui["prog_bars"]))
                                if self.ideas_mode and self.ideas_rec_armed and not self.playing:
                                    self._ideas_arm_trigger(now_n)
                                for off_s, nm, nv, dur_s in evs:
                                    if nm not in self.held_notes:
                                        self.held_notes.append(nm)
                                    if self.ideas_mode and self.recording and self.playing and off_s == 0.0:
                                        self._ideas_note_on(nm, nv, now_n)
                                    elif self.recording and self.playing and off_s == 0.0:
                                        self.rec_active_notes[nm] = (self._rec_step_now(now_n), nv)
                                    if self.ui["arp_latch"]:
                                        if not self.ui["arp_on"]:
                                            self.ui["arp_on"] = 1
                                            self.arp_next_t = now_n
                                        self._arp_latch_add_note(nm)
                                    if self.ideas_mode:
                                        if off_s <= 0.001:
                                            self._ideas_live_note_on(nm, nv)
                                    elif not self.ui["arp_on"]:
                                        if off_s <= 0.001:
                                            self.lib.mp_note_track(int(nm), int(nv), 0)
                                        else:
                                            self.notes_sched_q.append((now_n + off_s, True, int(nm), int(nv)))
                                        if dur_s > 0.0:
                                            self.notes_sched_q.append((now_n + off_s + dur_s, False, int(nm), 0))
                                self.lib.mp_aftertouch(vel)
                            else:
                                raw_midi = (4 + self.octave + 1) * 12 + WHITE_OFFSETS[pnum]
                                midi = self._quantize_to_scale(raw_midi)
                                self.kb_pad_map[pnum] = midi
                                if self.ui["prog_style"] > 0 and int(self.ui["prog_mode"]) == 0:
                                    self.prog_key_trig_bar = (self.prog_key_trig_bar + 1) % max(4, int(self.ui["prog_bars"]))
                                if midi not in self.held_notes:
                                    self.held_notes.append(midi)
                                now_p = time.monotonic()
                                if self.ideas_mode and self.ideas_rec_armed and not self.playing:
                                    self._ideas_arm_trigger(now_p)
                                if self.ideas_mode and self.recording and self.playing:
                                    self._ideas_note_on(midi, vel, now_p)
                                elif self.recording and self.playing:
                                    self.rec_active_notes[midi] = (self._rec_step_now(now_p), vel)
                                if self.ui["arp_latch"]:
                                    if not self.ui["arp_on"]:
                                        self.ui["arp_on"] = 1
                                        self.arp_next_t = time.monotonic()
                                        self.show_hud("ARP + LATCH ACTIVE", 0.9)
                                    self._arp_latch_add_note(midi)
                                if self.ideas_mode:
                                    self._ideas_live_note_on(midi, vel)
                                elif not self.ui["arp_on"]:
                                    self.lib.mp_note_track(midi, vel, 0)
                                self.lib.mp_aftertouch(vel)
                elif kind in (n.PAD_SWITCH_OFF, n.PAD_HIT_OFF):
                    if self.pad_down[pad]:
                        self.pad_down[pad] = False
                        if self.perform_mode:
                            fx_id = pnum + 1
                            if fx_id in self.perform_held_pads:
                                self.perform_held_pads.remove(fx_id)
                            self.perform_fx = self.perform_held_pads[-1] if self.perform_held_pads else 0
                            self.set_param(P_PERF_FX, float(self.perform_fx))
                        elif pnum in self.sample_held_pads:
                            self.sample_held_pads.remove(pnum)
                            down_t = self.sample_pad_down_t.pop(pnum, time.monotonic())
                            held_dur = time.monotonic() - down_t
                            was_pl = pnum in self.sample_pad_plocked
                            self.sample_pad_plocked.discard(pnum)
                            self.sample_lock_step = self.sample_held_pads[-1] if self.sample_held_pads else -1
                            if self.sample_mode and (self.sample_sub & 3) == 3 and not was_pl and held_dur < 0.25:
                                ln = int(self.sample_step_lane) & 15
                                self.sample_step_bits[ln] ^= (1 << pnum)
                                on_now = bool((self.sample_step_bits[ln] >> pnum) & 1)
                                if not on_now:
                                    self.sample_slots[ln]["plocks"].pop(pnum, None)
                                self.show_hud(f"S{ln + 1:02d} STEP {pnum + 1:02d}: {'ON' if on_now else 'OFF'}", 0.65)
                            elif self.sample_lock_step < 0:
                                self._sample_sync_knob_targets(self.sample_step_lane, None, snap=False)
                        elif pnum in self.seq_held_pads:
                            self.seq_held_pads.remove(pnum)
                            was_plocked = pnum in self.seq_plocked_pads
                            self.seq_plocked_pads.discard(pnum)
                            if self.page == "SEQ" and not was_plocked:
                                # Normal tap toggles step silently; turning a p-lock knob kept it ON
                                self._push_undo()
                                vb = int(self.ui.get("view_bar", 0)) & 3
                                st_idx = vb * 16 + pnum
                                on = 0 if self.lib.mp_get_drum_step(self.sel_drum, st_idx) else 1
                                self.lib.mp_set_drum_step(self.sel_drum, st_idx, on)
                                if not on:
                                    self._clear_drum_step_fx(self.sel_drum, st_idx)
                        elif pnum in self.chord_pad_notes or pnum in self.notes_pad_map or pnum in self.kb_pad_map:
                            # v14: Always release exact triggered MIDI even if octave/scale/page changed while held!
                            tot_s = self._rec_loop_steps()
                            if pnum in self.chord_pad_notes:
                                cnotes = self.chord_pad_notes.pop(pnum)
                                for cm in cnotes:
                                    if cm in self.rec_active_notes:
                                        st_s, rvel = self.rec_active_notes.pop(cm)
                                        dur_s = (self._rec_step_now(time.monotonic()) - st_s) % tot_s
                                        if dur_s < 0.25 or dur_s > 64.0:
                                            dur_s = 1.0
                                        if len(self.rec_events) < 256:
                                            q_st = (round(st_s) % tot_s) if int(self.ui.get("rec_quant", 0)) == 0 else st_s
                                            self.rec_events.append([round(q_st, 2), cm, rvel, round(dur_s, 2)])
                                    if cm in self.held_notes:
                                        self.held_notes.remove(cm)
                                    if self.ideas_mode:
                                        self._ideas_note_off(cm, time.monotonic())
                                        self._ideas_live_note_off(cm)
                                    elif not self.ui["arp_on"]:
                                        self.lib.mp_note_track(int(cm), 0, 0)
                                if not self.held_notes:
                                    if self.ui["arp_latch"]:
                                        self.latch_clear_next = True
                                    self.lib.mp_aftertouch(0)
                            else:
                                if pnum in self.notes_pad_map:
                                    midi = self.notes_pad_map.pop(pnum)
                                    rel_list = self.notes_pad_extra.pop(pnum, [midi])
                                else:
                                    midi = self.kb_pad_map.pop(pnum)
                                    rel_list = [midi]
                                for rm in rel_list:
                                    if self.ideas_mode:
                                        self._ideas_note_off(rm, time.monotonic())
                                    if rm in self.rec_active_notes:
                                        st_s, rvel = self.rec_active_notes.pop(rm)
                                        dur_s = (self._rec_step_now(time.monotonic()) - st_s) % tot_s
                                        if dur_s < 0.25 or dur_s > 64.0:
                                            dur_s = 1.0
                                        if len(self.rec_events) < 256:
                                            q_st = (round(st_s) % tot_s) if int(self.ui.get("rec_quant", 0)) == 0 else st_s
                                            self.rec_events.append([round(q_st, 2), rm, rvel, round(dur_s, 2)])
                                    if rm in self.held_notes:
                                        self.held_notes.remove(rm)
                                    if self.ideas_mode:
                                        self._ideas_live_note_off(rm)
                                    elif not self.ui["arp_on"]:
                                        self.lib.mp_note_track(int(rm), 0, 0)
                                if not self.held_notes:
                                    if self.ui["arp_latch"]:
                                        self.latch_clear_next = True
                                    self.lib.mp_aftertouch(0)
                elif getattr(n, "PAD_PRESSURE", -1) == kind or (self.pad_down[pad] and value > 0 and kind not in (n.PAD_SWITCH_OFF, n.PAD_HIT_OFF)):
                    if self.page not in ("SEQ", "LOCK") and not self.perform_mode:
                        press = max(0, min(127, value * 127 // n.ANALOG_MAX))
                        self.lib.mp_aftertouch(press)

    def _active_play_mode(self):
        if self.autojam_mode:
            return "PAD"
        if self.kb_mode:
            return "KB"
        if self.chord_mode:
            return "CHORD"
        if self.page == "SEQ":
            return "STEP"
        return "PAD"

    def update_leds(self, leds):
        n = self.n
        cw = ni_led_color(n, "LED_WHITE", 17)
        cc = ni_led_color(n, "LED_CYAN", 9)
        cb = ni_led_color(n, "LED_BLUE", 11)
        cp = ni_led_color(n, "LED_GREEN", 7)
        cs = ni_led_color(n, "LED_ORANGE", 2)
        cr = ni_led_color(n, "LED_RED", 1)
        cv = ni_led_color(n, "LED_PURPLE", 14)
        ca = ni_led_color(n, "LED_YELLOW", 5)
        now_led = time.monotonic()
        if self.file_menu_open:
            btn_cols = (
                ("BUTTON_1", cc, True),
                ("BUTTON_2", cp, True),
                ("BUTTON_3", ca, True),
                ("BUTTON_4", cr, True),
            )
            for bn, col, lit in btn_cols:
                bnum = n.BUTTON_NUMBER.get(bn)
                if bnum is not None and bnum in n.BUTTONS:
                    led = n.LEDS.get(n.BUTTONS[bnum])
                    if led is not None:
                        leds[led] = n.led_byte(col, n.BRIGHT if lit else n.DIM)
        elif self.page == "LOCK":
            act = int(self.ui["lock_action"]) & 3
            btn_cols = (
                ("BUTTON_1", cs, act == 0),
                ("BUTTON_2", cp, act == 1),
                ("BUTTON_3", cr, act == 2),
                ("BUTTON_4", cc, act == 3 or self.chain_holding or self.chain_active),
            )
            for bn, col, lit in btn_cols:
                bnum = n.BUTTON_NUMBER.get(bn)
                if bnum is not None and bnum in n.BUTTONS:
                    led = n.LEDS.get(n.BUTTONS[bnum])
                    if led is not None:
                        leds[led] = n.led_byte(col, n.BRIGHT if lit else n.DIM)
        else:
            pm = self._active_play_mode()
            for btn, pg in self.button_map.items():
                bname = n.BUTTONS.get(btn)
                led = n.LEDS.get(bname) if bname else None
                if led is not None:
                    if self.sample_mode and btn in self.top_btn_bits:
                        b1 = self.top_btn_bits[btn]
                        s_cols = (cs, cv, cc, cp)
                        if 1 <= b1 <= 4:
                            leds[led] = n.led_byte(s_cols[b1 - 1], n.BRIGHT if (b1 - 1) == (self.sample_sub & 3) else n.DIM)
                        else:
                            leds[led] = 0
                    elif self.autojam_mode and btn in self.top_btn_bits:
                        # Pad Mode: top buttons 1..7 OFF; button 8 BRIGHT MAGENTA (Randomizer)
                        leds[led] = n.led_byte(cv, n.BRIGHT) if btn == self.top_btn8_bit else 0
                    elif self.ideas_mode and btn in self.top_btn_bits:
                        # IDEAS Mode: top 8 physical button LEDs track active/populated/muted/rec state in tandem
                        ti = self.top_btn_bits[btn] - 1
                        p_led = self._ideas_ensure_part_fields(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS])
                        has_n = any(self._ideas_event_lane(e) == ti for e in p_led["events"])
                        is_m = bool(int(p_led.get("inst_mute", 0)) & (1 << ti)) or (self.ideas_others_mute and ti != int(self.ideas_active_lane))
                        t_cols = (cc, cb, cp, cv, cs, ca, cr, cw)
                        tc = t_cols[ti & 7]
                        if ti == (int(self.ideas_active_lane) & 7):
                            if self.recording or self.ideas_rec_armed:
                                leds[led] = n.led_byte(cr, n.BRIGHT if (int(now_led * 6.0) & 1) == 0 else n.DIM)
                            else:
                                leds[led] = n.led_byte(tc, n.BRIGHT)
                        elif has_n and is_m:
                            leds[led] = n.led_byte(cr, n.DIM)
                        elif has_n:
                            leds[led] = n.led_byte(tc, n.DIM)
                        else:
                            leds[led] = 0
                    elif bname and bname.upper() == "STEP":
                        leds[led] = n.led_byte(cs, n.BRIGHT) if pm == "STEP" else n.led_byte(cw, n.DIM)
                    else:
                        leds[led] = n.led_byte(cw, n.BRIGHT if self.page == pg else n.DIM)
        for btn, d_idx in self.vert_map.items():
            bname = n.BUTTONS.get(btn)
            led = n.LEDS.get(bname) if bname else None
            if led is not None:
                if self.notes_mode:
                    # v21: Exactly 1 vertical button lit in NOTES mode (0=SCENE..7=MUTE radio variation)
                    if d_idx == (self.notes_var & 7):
                        vcol = cc if d_idx < 4 else cs
                        leds[led] = n.led_byte(vcol, n.BRIGHT)
                    else:
                        leds[led] = 0
                elif self.page == "SEQ":
                    dm = bool(self.drum_mute_mask & (1 << d_idx))
                    col = cr if dm else (cs if d_idx == self.sel_drum else cb)
                    leds[led] = n.led_byte(col, n.BRIGHT if (d_idx == self.sel_drum or dm) else n.DIM)
                else:
                    # v21: Completely OFF outside SEQ & NOTES modes!
                    leds[led] = 0
        # v19: GROUP A-D green/red mutes, AND on FX page glow/pulse active FX target (A=CYAN, B=ORANGE, C=GREEN)!
        fx_tgt_cols = (cc, cs, cp)
        fx_pulse = n.BRIGHT if (int(now_led * 4.5) & 1) == 0 else n.DIM
        for btn, t_idx in self.mute_map.items():
            bname = n.BUTTONS.get(btn)
            led = n.LEDS.get(bname) if bname else None
            if led is not None:
                if self.sample_mode:
                    if t_idx < 3:
                        leds[led] = n.led_byte(cr, n.BRIGHT)
                    else:
                        leds[led] = n.led_byte(cp if self.sample_drums_on else cr, n.BRIGHT)
                elif self.autojam_mode:
                    # v22: Pad Mode forces A/B/C RED (muted); D Drums toggles GREEN/RED!
                    if t_idx < 3:
                        leds[led] = n.led_byte(cr, n.BRIGHT)
                    else:
                        leds[led] = n.led_byte(cr if (self.mute_mask & 8) else cp, n.BRIGHT)
                elif self.ideas_mode:
                    # IDEAS mode: A Synth = GREEN, B/C = RED (inactive), D Drums = toggle GREEN/RED!
                    if t_idx == 0:
                        leds[led] = n.led_byte(cp, n.BRIGHT)
                    elif t_idx < 3:
                        leds[led] = n.led_byte(cr, n.BRIGHT)
                    else:
                        p_drm = bool(self.ideas_parts[self.ideas_sel_part % IDEAS_MAX_PARTS].get("drums", 0)) and not (self.mute_mask & 8)
                        leds[led] = n.led_byte(cp if p_drm else cr, n.BRIGHT)
                else:
                    muted = bool(self.mute_mask & (1 << t_idx))
                    if muted:
                        leds[led] = n.led_byte(cr, n.BRIGHT)
                    elif self.page == "FX" and t_idx < 3 and t_idx == (self.fx_target % 3):
                        leds[led] = n.led_byte(fx_tgt_cols[t_idx], fx_pulse)
                    else:
                        leds[led] = n.led_byte(cp, n.BRIGHT if self.page != "FX" else n.DIM)
        for b in self.group_e_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS.get(bname) if bname else None
            if led is not None:
                # v22: GROUP E default RED (DIM when off); GREEN (BRIGHT) when Pad Mode ON!
                leds[led] = n.led_byte(cp, n.BRIGHT) if self.autojam_mode else n.led_byte(cr, n.DIM)
        for b in self.group_f_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS.get(bname) if bname else None
            if led is not None:
                # GROUP F / IDEAS: BRIGHT RED while recording, BRIGHT GREEN when active, DIM AMBER when off!
                if self.ideas_mode:
                    leds[led] = n.led_byte(cr if self.recording else cp, n.BRIGHT)
                else:
                    leds[led] = n.led_byte(cs, n.DIM)
        for b in self.group_g_bits + self.sampling_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS.get(bname) if bname else None
            if led is not None:
                leds[led] = n.led_byte(cp, n.BRIGHT) if self.sample_mode else n.led_byte(cs, n.DIM)
        for b in self.vol_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                leds[led] = n.led_byte(cc, n.BRIGHT) if now_led < self.vol_overlay_until else 0
        for b in self.tempo_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                leds[led] = n.led_byte(cs, n.BRIGHT) if now_led < self.tempo_overlay_until else 0
        for b in self.swing_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                leds[led] = n.led_byte(cc, n.BRIGHT) if now_led < self.swing_overlay_until else 0
        for b in self.save_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                leds[led] = n.led_byte(cp, n.BRIGHT) if now_led < self.save_flash_until else n.led_byte(cw, n.DIM)
        # Play-mode LEDs strictly mutually exclusive: PAD_MODE, KEYBOARD, CHORD, STEP -> 1 BRIGHT, 3 DIM!
        pm_active = self._active_play_mode()
        for b in self.chord_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                leds[led] = n.led_byte(cv, n.BRIGHT) if pm_active == "CHORD" else n.led_byte(cw, n.DIM)
        for b in self.perform_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                leds[led] = n.led_byte(cs, n.BRIGHT) if self.perform_mode else 0
        for b in self.notes_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                leds[led] = n.led_byte(cp, n.BRIGHT) if self.notes_mode else 0
        # v19: PITCH & MOD always stay permanently lit like real hardware wheels!
        for b in self.pitch_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                pb_active = (self.strip_mode == 1) or abs(self.pitch_bend) > 0.02
                leds[led] = n.led_byte(cc, n.BRIGHT if pb_active else n.DIM)
        for b in self.mod_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                mw_active = (self.strip_mode == 2) or self.mod_wheel > 0.02
                leds[led] = n.led_byte(cv, n.BRIGHT if mw_active else n.DIM)
        for b in self.arp_btn_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                if self.ui.get("arp_on") and self.ui.get("arp_latch"):
                    leds[led] = n.led_byte(cs, n.BRIGHT)
                else:
                    leds[led] = n.led_byte(cw, n.BRIGHT if self.page == "ARP" else n.DIM)
        # v17: < and > octave arrows always lit (dim at oct 0, color-shifted away from 0, bright on flash)
        for aname, adir in (("LEFT", -1), ("RIGHT", 1)):
            aled = n.LEDS[aname] if aname in n.LEDS else None
            if aled is not None:
                flash = (now_led < self.oct_flash_until and self.oct_flash_dir == adir)
                away = (self.octave < 0 if adir < 0 else self.octave > 0)
                acol = cw if flash else (cc if adir > 0 else cs) if away else cw
                leds[aled] = n.led_byte(acol, n.BRIGHT if (flash or away) else n.DIM)
        play_led = n.LEDS["PLAY"] if "PLAY" in n.LEDS else None
        if play_led is not None:
            leds[play_led] = n.led_byte(cp, n.BRIGHT if self.playing else n.DIM)
        # Safe `in` lookup (avoids falsy LED index 0!) + completely OFF (0) when not recording / off REC page
        rec_led = n.LEDS["REC"] if "REC" in n.LEDS else (n.LEDS["RECORD"] if "RECORD" in n.LEDS else None)
        if rec_led is not None:
            if self.recording or self.page == "REC":
                leds[rec_led] = n.led_byte(cr, n.BRIGHT)
            elif self.ideas_mode and self.ideas_rec_armed:
                leds[rec_led] = n.led_byte(cr, n.BRIGHT if (int(now_led * 5.0) & 1) == 0 else n.DIM)
            else:
                leds[rec_led] = 0
        stop_led = n.LEDS["STOP"] if "STOP" in n.LEDS else None
        if stop_led is not None:
            leds[stop_led] = n.led_byte(cw, n.DIM if self.playing else n.BRIGHT)
        # v21: ERASE button is always available, so keep its LED steadily lit (bright when held!)
        erase_led = n.LEDS["ERASE"] if "ERASE" in n.LEDS else None
        if erase_led is not None:
            if self.ideas_mode and self.ideas_erase_confirm:
                leds[erase_led] = n.led_byte(cr, n.BRIGHT if (int(now_led * 6.0) & 1) == 0 else n.DIM)
            else:
                leds[erase_led] = n.led_byte(cr if self.erase_down else cw, n.BRIGHT if self.erase_down else n.DIM)
        lock_led = n.LEDS["LOCK"] if "LOCK" in n.LEDS else None
        if lock_led is not None:
            if self.sample_mode and (self.sample_sub & 3) == 3 and self.sample_knob_bank:
                leds[lock_led] = n.led_byte(ca, n.BRIGHT)
            elif self.page == "LOCK" and not self.mixer_open:
                l_act = int(self.ui["lock_action"]) & 3
                l_col = cs if l_act == 0 else (cp if l_act == 1 else (cr if l_act == 2 else cc))
                leds[lock_led] = n.led_byte(l_col, n.BRIGHT)
            else:
                leds[lock_led] = 0
        for b in self.fixed_vel_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                leds[led] = n.led_byte(cs, n.BRIGHT) if self.fixed_vel else 0
        # 4 play-mode LEDs strictly mutually exclusive: exactly 1 BRIGHT, 3 DIM!
        pm_led = n.LEDS["PAD_MODE"] if "PAD_MODE" in n.LEDS else None
        if pm_led is not None:
            if self.autojam_mode:
                leds[pm_led] = n.led_byte(cc if (self.autojam_phase & 1) == 0 else ca, n.BRIGHT)
            elif pm_active == "PAD":
                leds[pm_led] = n.led_byte(cw, n.BRIGHT)
            else:
                leds[pm_led] = n.led_byte(cw, n.DIM)
        kb_led = n.LEDS["KEYBOARD"] if "KEYBOARD" in n.LEDS else None
        if kb_led is not None:
            leds[kb_led] = n.led_byte(cc, n.BRIGHT) if pm_active == "KB" else n.led_byte(cw, n.DIM)
        for b in self.mixer_bits:
            bname = n.BUTTONS.get(b)
            led = n.LEDS[bname] if (bname and bname in n.LEDS) else None
            if led is not None:
                leds[led] = n.led_byte(cc, n.BRIGHT) if self.mixer_open else 0
        cur_step = self.lib.mp_get_cur_step()
        play_bar = (cur_step // 16) & 3
        view_bar = int(self.ui.get("view_bar", 0)) & 3
        aj_nonpurple = (cc, cb, cp, ca, cs, cr)
        # Lock-free active sounding MIDI note set so pads reflect playback notes live!
        active_midis = set()
        if hasattr(self.lib, "mp_get_active_notes"):
            abuf = getattr(self, "_active_notes_buf", None)
            if abuf is None:
                abuf = (ctypes.c_uint32 * 4)()
                self._active_notes_buf = abuf
            try:
                self.lib.mp_get_active_notes(abuf)
                for w in range(4):
                    bits = int(abuf[w])
                    if bits:
                        base_m = w << 5
                        while bits:
                            lsb = bits & -bits
                            active_midis.add(base_m + (lsb.bit_length() - 1))
                            bits ^= lsb
            except Exception:
                pass
        pad_midis = [self._quantize_to_scale((4 + self.octave + 1) * 12 + WHITE_OFFSETS[i]) for i in range(16)]
        visible_set = set(pad_midis)
        unmatched_pcs = {m % 12 for m in active_midis if m not in visible_set}
        for pad in range(n.NUM_PADS):
            pnum = n.PAD_NUMBER[pad] - 1
            if self.sample_mode and (self.sample_sub & 3) == 3:
                ln = int(self.sample_step_lane) & 15
                on = bool((int(self.sample_step_bits[ln]) >> pnum) & 1)
                has_pl = bool(self.sample_slots[ln]["plocks"].get(pnum))
                is_cur = self.playing and (pnum == (int(self.sample_step_cur) & 15))
                if is_cur:
                    leds[n.LED_PAD + pad] = n.led_byte(cw, n.BRIGHT)
                elif self.sample_lock_step == pnum or (on and has_pl):
                    leds[n.LED_PAD + pad] = n.led_byte(ca, n.BRIGHT)
                elif on:
                    leds[n.LED_PAD + pad] = n.led_byte(cp, n.BRIGHT)
                else:
                    # v25: NO yellow quarter-note marker pads — empty pads uniformly dim blue
                    leds[n.LED_PAD + pad] = n.led_byte(cb, n.DIM)
            elif self.autojam_mode:
                act = (pnum == self.autojam_scene)
                sc_col = cw if act else aj_nonpurple[pnum % len(aj_nonpurple)]
                leds[n.LED_PAD + pad] = n.led_byte(sc_col, n.BRIGHT if act else n.DIM)
            elif self.page == "SEQ":
                st_idx = view_bar * 16 + pnum
                on = bool(self.lib.mp_get_drum_step(self.sel_drum, st_idx))
                has_plock = bool(self.drum_step_fx[self.sel_drum & 7].get(st_idx))
                if self.playing and play_bar == view_bar and pnum == (cur_step & 15):
                    leds[n.LED_PAD + pad] = n.led_byte(cw, n.BRIGHT)
                elif on and has_plock:
                    leds[n.LED_PAD + pad] = n.led_byte(ca, n.BRIGHT)
                elif on:
                    leds[n.LED_PAD + pad] = n.led_byte(cs, n.BRIGHT)
                else:
                    leds[n.LED_PAD + pad] = n.led_byte(cb, n.DIM)
            elif self.page == "LOCK":
                used = str(pnum) in self.lock_mem
                act = int(self.ui["lock_action"]) & 3
                slot_col = ni_led_color(n, LOCK_LED_NAMES[pnum & 15])
                if not used:
                    leds[n.LED_PAD + pad] = 0
                elif self.chain_active and self.chain_slots and self.chain_slots[self.chain_pos % len(self.chain_slots)] == pnum:
                    leds[n.LED_PAD + pad] = n.led_byte(cw, n.BRIGHT)
                else:
                    leds[n.LED_PAD + pad] = n.led_byte(cr if act == 2 else slot_col, n.BRIGHT)
            elif self.ideas_mode:
                if self.shift_down:
                    bank_base = 16 if self.ideas_sel_part >= 16 else 0
                    pi_pad = bank_base + pnum
                    used = len(self.ideas_parts[pi_pad]["events"]) > 0
                    is_sel = (pi_pad == self.ideas_sel_part)
                    leds[n.LED_PAD + pad] = n.led_byte(cw if is_sel else (cp if used else cb), n.BRIGHT if (is_sel or used) else n.DIM)
                else:
                    pm = pad_midis[pnum & 15]
                    if self.pad_down[pad]:
                        leds[n.LED_PAD + pad] = n.led_byte(cr if self.recording else cc, n.BRIGHT)
                    elif pm in active_midis:
                        leds[n.LED_PAD + pad] = n.led_byte(cp, n.BRIGHT)
                    elif (pm % 12) in unmatched_pcs:
                        leds[n.LED_PAD + pad] = n.led_byte(cp, n.DIM)
                    else:
                        leds[n.LED_PAD + pad] = n.led_byte(cc, n.DIM)
            elif self.perform_mode:
                act = (self.perform_fx == pnum + 1) or (self.strip_scrub_idx == pnum)
                leds[n.LED_PAD + pad] = n.led_byte(cw if act else cs, n.BRIGHT if act else n.DIM)
            elif self.notes_mode:
                is_bass = (pnum % 4) == 0
                bc = ca if is_bass else cc
                act = self.pad_down[pad] or (self.strip_scrub_idx == pnum)
                np_m = self.notes_pad_map.get(pnum)
                if act:
                    leds[n.LED_PAD + pad] = n.led_byte(cw, n.BRIGHT)
                elif np_m is not None and np_m in active_midis:
                    leds[n.LED_PAD + pad] = n.led_byte(cp, n.BRIGHT)
                else:
                    leds[n.LED_PAD + pad] = n.led_byte(bc, n.DIM)
            elif self.chord_mode:
                c_notes = self.chord_pad_notes.get(pnum)
                c_sounding = bool(c_notes and any(cm in active_midis for cm in c_notes))
                if self.pad_down[pad]:
                    leds[n.LED_PAD + pad] = n.led_byte(cw, n.BRIGHT)
                elif c_sounding or (pad_midis[pnum & 15] in active_midis):
                    leds[n.LED_PAD + pad] = n.led_byte(cp, n.BRIGHT)
                else:
                    leds[n.LED_PAD + pad] = n.led_byte(cv, n.DIM)
            else:
                pm = pad_midis[pnum & 15]
                if self.pad_down[pad]:
                    leds[n.LED_PAD + pad] = n.led_byte(cr if self.recording else cc, n.BRIGHT)
                elif pm in active_midis:
                    leds[n.LED_PAD + pad] = n.led_byte(cp, n.BRIGHT)
                elif (pm % 12) in unmatched_pcs:
                    leds[n.LED_PAD + pad] = n.led_byte(cp, n.DIM)
                else:
                    leds[n.LED_PAD + pad] = n.led_byte(cc, n.DIM)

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
        raw_cur_step = int(self.lib.mp_get_cur_step())
        st.play_bar = (raw_cur_step // 16) & 3
        st.cur_step = raw_cur_step & 15
        st.view_bar = int(self.ui.get("view_bar", 0)) & 3
        st.drm_loop = (int(self.ui.get("drm_loop", 3)) & 3) + 1
        st.bar_view = int(self.ui.get("bar_view", 0)) & 1
        st.auto_fill = int(self.ui.get("auto_fill", 0)) & 3
        st.fill_active = int(self.lib.mp_get_fill_active()) if hasattr(self.lib, "mp_get_fill_active") else 0
        st.sel_drum = int(self.sel_drum)
        st.drum_kit = int(self.drum_kit)
        kname = self.drum_kits[self.drum_kit % len(self.drum_kits)] if self.drum_kits else "DRUMS"
        st.drum_kit_name = _cstr(kname[:19], 20)
        st.bpm = int(self.bpm)
        st.browser_open = 1 if self.browser_open else 0
        st.preset_idx = int(self.preset_idx)
        st.preset_count = len(self.presets)
        st.pat_count = len(self.drum_patterns)
        st.vis_kit = int(self.vis_kit)
        st.vis_intens = int(self.vis_intens)
        st.vis_hue = int(self.vis_hue)
        st.vis_chaos = int(self.vis_chaos)

        if self.file_menu_open:
            st.file_active = 2
            st.file_pct = 1.0
            st.file_rem = 0.0
        elif self.file_since is not None:
            held = now - self.file_since
            st.file_active = 1
            st.file_pct = max(0.0, min(1.0, held / FILE_HOLD_SECS))
            st.file_rem = max(0.0, FILE_HOLD_SECS - held)
        else:
            st.file_active = 0
        st.hud_active = 1 if (self.hud_text and now < self.hud_until) else 0
        st.hud_text = _cstr(self.hud_text, 32)

        st.osc_wave = int(self.params[P_OSC_WAVE]) % len(self.engines)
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
        st.lfo_wave = int(self.ui["lfo_wave"]) % len(LFO_WAVES)
        st.lfo2_wave = int(self.ui["lfo2_wave"]) % len(LFO_WAVES)
        st.swarm = float(self.ui["swarm_depth"])
        st.swarm_rate = float(self.ui["swarm_rate"])
        st.glide = float(self.ui["glide"])
        st.shimmer, st.cloud = float(self.ui["shimmer"]), float(self.ui["cloud"])
        st.dly_mix, st.dly_time = float(self.params[P_DELAY_MIX]), float(self.params[P_DELAY_TIME])
        st.feedback, st.reverb, st.drive = float(self.ui["feedback"]), float(self.params[P_REVERB]), float(self.params[P_DRIVE])
        st.space_era = int(self.ui["space_era"]) % 5
        st.sat_mode = int(self.ui["sat_mode"]) & 3
        st.gate_shape = int(self.ui["gate_shape"]) % len(GATE_SHAPES)
        st.gate_rate = int(self.ui["gate_rate"]) & 7
        st.gate_depth, st.gate_smooth = float(self.ui["gate_depth"]), float(self.ui["gate_smooth"])
        st.synth_lvl, st.prog_lvl = float(self.params[P_SYNTH_LVL]), float(self.ui["prog_lvl"])
        st.arp_lvl, st.drum_lvl = float(self.ui["arp_lvl"]), float(self.params[P_DRUM_LVL])

        # Pack K1-K4 and K5-K8 (v17: AUTO-JAM 8 knobs, MIXER LEVELS/SENDS & VOICES sub-page, CHORD K5-K8)
        if self.autojam_mode:
            k14 = self.subpage_knobs("AUTOJAM_L", 0)
        elif self.mixer_open:
            k14 = self.subpage_knobs(("MIXER", "MIXER_BUS_L", "MIXER_DUCK_L")[self.mixer_sub % 3], 0)
        else:
            k14 = self.subpage_knobs(self.page, st.sub_idx)
        k58 = self.active_k58()
        for i, (lbl, kind, key, lo, hi, unit) in enumerate(k14 + k58):
            val = self.get_val(kind, key)
            st.k_lbl[i].value = _cstr(lbl, 16)
            st.k_val[i].value = _cstr(self.fmt_val(val, unit), 16)
            st.k_pct[i] = max(0.0, min(1.0, (val - lo) / max(0.001, hi - lo)))

        ctypes.memmove(st.scope, scope_buf, ctypes.sizeof(st.scope))
        if self.page == "SEQ":
            vb = st.view_bar & 3
            for v in range(8):
                for s in range(16):
                    st.drum_grid[v * 16 + s] = 1 if self.lib.mp_get_drum_step(v, vb * 16 + s) else 0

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
            cur_bid = str(self.presets[self.preset_idx].get("bank", "A")).upper()
            st.bank_hdr = _cstr(f"BANK {cur_bid}: {self._bank_name_for(cur_bid)}", 32)
            for r in range(min(8, len(self.presets))):
                idx = start + r
                pr = self.presets[idx]
                bid = str(pr.get("bank", "A")).upper()
                st.browser_banks[r].value = _cstr(bid[:2], 6)
                st.browser_names[r].value = _cstr(f"{idx + 1:03d} {pr.get('name', 'PATCH')[:26]}", 36)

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
        st.arp_mode = int(self.ui["arp_mode"]) % len(ARP_MODES)
        st.arp_rate = int(self.ui["arp_rate"]) % len(ARP_RATES)
        st.arp_oct = int(self.ui["arp_oct"])
        st.arp_density = float(self.ui["arp_density"])
        st.arp_gate = float(self.ui["arp_gate"])
        st.arp_accent = float(self.ui["arp_accent"])
        st.prog_style = int(self.ui["prog_style"]) % max(1, len(PROG_STYLES))
        st.prog_bars = int(self.ui["prog_bars"])
        st.root = int(self.ui["root"]) % 12
        st.scale = int(self.ui["scale"]) % len(SCALE_NAMES)
        st.voice_mode = int(self.ui["voice_mode"]) % 3
        st.poly = int(self.ui["poly"])
        st.rand_chaos = float(self.ui["rand_chaos"])
        st.save_slot = int(self.ui["save_slot"]) % BANK_X_SLOTS
        st.save_action = 0
        st.midi_synth_ch = int(self.ui["midi_synth_ch"])
        st.midi_drum_ch = int(self.ui["midi_drum_ch"])
        st.bt_mode = int(self.ui["bt_mode"]) & 3
        st.out_mode = int(self.ui["out_mode"]) % len(OUT_MODES)
        st.gain_db = float(self.ui["gain_db"])
        st.tilt = float(self.ui["tilt"])
        st.width = float(self.ui["width"])
        st.punch = float(self.ui["punch"])
        st.f_balance = float(self.ui["f_balance"])
        st.f_keyfollow = float(self.ui["f_keyfollow"])
        st.f_env_amt = float(self.params[P_F_ENV_AMT])
        st.f2_env = float(self.ui["f2_env"])
        st.vel_sens = float(self.ui["vel_sens"])
        # v5 OG parity fields
        st.theme = int(self.ui["theme"]) % 8
        st.at_dest = int(self.ui["at_dest"]) % 6
        st.prog_voicing = int(self.ui["prog_voicing"]) & 3
        st.prog_mode = int(self.ui["prog_mode"]) % 3
        if st.prog_style == 0:
            pbar = 0
            st.prog_bar_idx = 0
            st.prog_sec = 0
            st.prog_art = 0
            st.prog_is_min = 0
            st.prog_chord_name = _cstr("--", 16)
            st.prog_roman = _cstr("", 12)
            st.prog_notes_str = _cstr("", 28)
            for ni in range(4):
                st.prog_next_chords[ni].value = _cstr("--", 12)
        else:
            pbar = self.prog_cur_bar % max(4, min(16, st.prog_bars))
            st.prog_bar_idx = pbar
            pinfo = resolve_prog_bar(st.prog_style, pbar, st.prog_bars, st.root, st.scale, st.prog_voicing)
            st.prog_sec = int(pinfo["sec"])
            st.prog_art = int(pinfo["art"])
            st.prog_is_min = 1 if pinfo["is_min"] else 0
            st.prog_chord_name = _cstr(pinfo["chord_name"], 16)
            st.prog_roman = _cstr(pinfo["roman"], 12)
            notes_txt = " ".join(f"{ROOT_NAMES[m % 12]}{(m // 12) - 1}" for m in pinfo["notes"][:4])
            st.prog_notes_str = _cstr(notes_txt if notes_txt else PROG_DEFS[st.prog_style][1], 28)
            for ni in range(4):
                nb = resolve_prog_bar(st.prog_style, (pbar + ni) % max(4, min(16, st.prog_bars)), st.prog_bars, st.root, st.scale, st.prog_voicing)
                st.prog_next_chords[ni].value = _cstr(nb["chord_name"], 12)
        st.arp_latch_cnt = len(self.latch_notes)
        st.arp_cur_step = self.arp_step_idx & 7
        am = st.arp_mode
        if am >= 6:
            rp = 2.4 if am == 6 else (0.75 if am == 7 else 0.22)
            st.arp_rot_shift = int(now / rp) & 7
        else:
            st.arp_rot_shift = 0
        for s_i in range(BANK_X_SLOTS):
            st.bank_x_used[s_i] = 1 if str(s_i) in self.bank_x else 0
        st.lock_slot = int(self.ui["lock_slot"]) % LOCK_SLOTS
        st.lock_action = int(self.ui["lock_action"]) & 3
        st.lock_quant = int(self.ui["lock_quant"]) % 3
        st.lock_mode = int(self.ui["lock_action"]) & 3
        st.recording = 1 if self.recording else 0
        if hasattr(self.lib, "mp_get_reactive"):
            self.lib.mp_get_reactive(self.react_buf)
            st.peak = float(self.react_buf[0])
            st.note_pulse = float(self.react_buf[1])
            st.drum_pulse = float(self.react_buf[2])
            st.last_midi = float(self.react_buf[3])
        else:
            st.note_pulse = 0.0
            st.drum_pulse = 0.0
            st.last_midi = 60.0
        for l_i in range(LOCK_SLOTS):
            st.lock_used[l_i] = 1 if str(l_i) in self.lock_mem else 0
        st.mem_valid = 1 if self.mem_snap is not None else 0
        st.chord_mode = 1 if self.chord_mode else 0
        st.chord_last_name = _cstr(self.chord_last_name[:15], 16)
        st.root_name = _cstr(ROOT_NAMES[st.root], 4)
        st.scale_name = _cstr(SCALE_NAMES[st.scale][:10], 12)
        # v7: smooth accumulated visual phase (0% SPEED = nearly frozen/static!)
        dt_v = max(0.0, min(0.12, now - self.vis_last_t))
        self.vis_last_t = now
        spd = self.vis_intens / 100.0
        rate = 0.02 + (spd ** 1.65) * 1.65
        self.vis_phase += dt_v * rate
        st.vis_phase = float(self.vis_phase)
        if hasattr(self.lib, "mp_get_drum_levels"):
            self.lib.mp_get_drum_levels(self.drum_lvl_buf)
            for dv in range(8):
                st.drum_hits[dv] = float(self.drum_lvl_buf[dv])
        else:
            for dv in range(8):
                st.drum_hits[dv] = 0.0
        st.mixer_open = 1 if self.mixer_open else 0
        st.fixed_vel = 1 if self.fixed_vel else 0
        # v9: LFO 3 & 4 + active LFO target label
        st.lfo3_rate = float(self.ui["lfo3_rate"])
        st.lfo3_depth = float(self.ui["lfo3_depth"])
        st.lfo4_rate = float(self.ui["lfo4_rate"])
        st.lfo4_depth = float(self.ui["lfo4_depth"])
        st.lfo3_wave = int(self.ui["lfo3_wave"]) % len(LFO_WAVES)
        st.lfo4_wave = int(self.ui["lfo4_wave"]) % len(LFO_WAVES)
        lfo_sub = self.cur_sub("LFO")
        tgt_keys = ("lfo_target", "lfo2_target", "lfo3_target", "lfo4_target")
        if lfo_sub < 4:
            tidx = int(self.ui[tgt_keys[lfo_sub]]) % len(LFO_TARGETS)
            st.lfo_tgt_name = _cstr(LFO_TARGETS[tidx], 12)
        else:
            st.lfo_tgt_name = _cstr("SWARM", 12)
        # v10/v12: stereo meters, 3-band reactivity, overlays, mutes, REC menu, chain, PB/MW, ARP idle gate
        if hasattr(self.lib, "mp_get_meters"):
            self.lib.mp_get_meters(self.meters_buf)
            st.peak_l = float(self.meters_buf[0])
            st.peak_r = float(self.meters_buf[1])
            st.lim_gr = float(self.meters_buf[2])
            st.band_low = float(self.meters_buf[3])
            st.band_mid = float(self.meters_buf[4])
            st.band_high = float(self.meters_buf[5])
        else:
            st.peak_l = st.peak
            st.peak_r = st.peak
            st.lim_gr = 0.0
            st.band_low = st.peak
            st.band_mid = st.peak
            st.band_high = st.peak
        st.bpm_exact = float(self.bpm)
        st.master_gain_db = float(self.master_gain_db)
        st.vol_overlay = 1 if now < self.vol_overlay_until else 0
        st.tempo_overlay = 1 if now < self.tempo_overlay_until else 0
        st.swing_overlay = 1 if now < self.swing_overlay_until else 0
        st.swing_pct = float(self.ui.get("swing", 50.0))
        st.mute_mask = int(self.mute_mask)
        st.rec_bars = int(self.ui.get("rec_bars", 1))
        st.rec_sync = int(self.ui.get("rec_sync", 2))
        st.rec_countin = int(self.ui.get("rec_countin", 1))
        st.metro_on = 1 if self.ui.get("metro_on", 0) else 0
        st.rec_count_left = int(self.rec_count_left)
        st.rec_cur_bar = int(self.rec_cur_bar)
        st.chain_len = min(16, len(self.chain_slots))
        st.chain_pos = int(self.chain_pos) % max(1, len(self.chain_slots)) if self.chain_slots else 0
        st.chain_holding = 1 if self.chain_holding else 0
        st.chain_active = 1 if self.chain_active else 0
        for ci in range(16):
            st.chain_slots[ci] = int(self.chain_slots[ci]) & 15 if ci < len(self.chain_slots) else 0
        st.pitch_bend = float(self.pitch_bend)
        st.mod_wheel = float(self.mod_wheel)
        st.arp_has_input = 1 if self.arp_has_input else 0
        # v13 fields
        st.kb_mode = 1 if self.kb_mode else 0
        st.notes_mode = 1 if self.notes_mode else 0
        st.perform_mode = 1 if self.perform_mode else 0
        st.perform_fx = int(self.perform_fx)
        st.strip_mode = int(self.strip_mode)
        st.mod_dest = int(self.ui.get("mod_dest", 0)) & 7
        st.lfo_tgt_idx = int(self.ui[tgt_keys[lfo_sub]]) % len(LFO_TARGETS) if lfo_sub < 4 else 0
        st.strip_val = float(self.strip_val)
        st.rec_auto_arm = 1 if self.ui.get("rec_auto_arm", 0) else 0
        st.rec_quant = 1 if self.ui.get("rec_quant", 0) else 0
        # v19: In KB mode, isolate keyboard display to ONLY played KB/MIDI notes (never leak PROG chord notes!)
        an_set = set()
        for m_val in self.held_notes:
            an_set.add(int(m_val) & 127)
        for m_val in self.ext_midi_map.values():
            an_set.add(int(m_val) & 127)
        if self.kb_mode:
            if self.ui.get("arp_on") and self.arp_playing_note is not None:
                an_set.add(int(self.arp_playing_note) & 127)
        else:
            for m_val in self.latch_notes:
                an_set.add(int(m_val) & 127)
            for m_val in self.prog_playing_notes:
                an_set.add(int(m_val) & 127)
            if self.arp_playing_note is not None:
                an_set.add(int(self.arp_playing_note) & 127)
        an_sorted = sorted(an_set)[:16]
        st.active_note_count = len(an_sorted)
        for ai in range(16):
            st.active_notes[ai] = an_sorted[ai] if ai < len(an_sorted) else 0
        for li in range(4):
            st.lfo_tgt_all[li] = int(self.ui.get(tgt_keys[li], 0)) % len(LFO_TARGETS)
        st.mixer_sub = int(self.mixer_sub) & 3
        st.synth_fx_send = float(self.ui.get("synth_fx_send", 100.0))
        st.arp_fx_send = float(self.ui.get("arp_fx_send", 60.0))
        st.prog_fx_send = float(self.ui.get("prog_fx_send", 40.0))
        st.arp_voice = int(self.ui.get("arp_voice", -1))
        st.prog_voice = int(self.ui.get("prog_voice", -1))
        st.arp_cutoff = float(self.ui.get("arp_cutoff", 75.0))
        st.arp_decay = float(self.ui.get("arp_decay", 45.0))
        st.prog_cutoff = float(self.ui.get("prog_cutoff", 55.0))
        st.prog_decay = float(self.ui.get("prog_decay", 85.0))
        st.save_bank_x_only = 1 if self.save_bank_x_only else 0
        st.autojam_mode = 1 if self.autojam_mode else 0
        st.autojam_scene = int(self.autojam_scene) & 15
        st.autojam_phase = int(self.autojam_phase) & 3
        st.autojam_bar_prog = float(max(0.0, min(1.0, self.autojam_bar_prog)))
        st.autojam_energy = float(max(0.0, min(1.0, self.autojam_knobs.get("energy", 44.0) / 100.0)))
        st.autojam_density = float(self.autojam_knobs.get("density", 38.0))
        st.autojam_movement = float(self.autojam_knobs.get("movement", 55.0))
        st.autojam_evolve = float(self.autojam_knobs.get("evolve", 62.0))
        st.autojam_space = float(self.autojam_knobs.get("space", 72.0))
        st.autojam_harmony = float(self.autojam_knobs.get("harmony", 52.0))
        st.autojam_glitch = float(self.autojam_knobs.get("glitch", 36.0))
        st.autojam_vis = float(self.autojam_knobs.get("vis", 68.0))
        st.undo_depth = len(self.undo_stack)
        st.redo_depth = len(self.redo_stack)
        st.strip_touch_active = 1 if self.strip_touch_active else 0
        # v18 fields
        st.fx_target = int(self.fx_target) % 3
        ap_idx = int(self.ui.get("arp_preset", -1))
        pp_idx = int(self.ui.get("prog_preset", -1))
        ap_nm = str(self.presets[ap_idx % len(self.presets)].get("name", "")) if (ap_idx >= 0 and self.presets) else ""
        pp_nm = str(self.presets[pp_idx % len(self.presets)].get("name", "")) if (pp_idx >= 0 and self.presets) else ""
        st.arp_preset_name = _cstr(ap_nm, 24)
        st.prog_preset_name = _cstr(pp_nm, 24)
        if self.notes_mode and not self.autojam_mode:
            # v22: Reuse autojam scratch fields in zero-ABI-break fashion for live NOTES 4x4 GFX!
            pmask = 0
            for pad_i, is_dn in enumerate(self.pad_down):
                if is_dn and pad_i < len(self.n.PAD_NUMBER):
                    pn = self.n.PAD_NUMBER[pad_i] - 1
                    if 0 <= pn < 16:
                        pmask |= (1 << pn)
            for pn in self.notes_pad_map:
                if 0 <= pn < 16:
                    pmask |= (1 << pn)
            if 0 <= self.strip_scrub_idx < 16:
                pmask |= (1 << self.strip_scrub_idx)
            st.autojam_scene = int(self.notes_var) & 7
            st.autojam_drums_pct = int(pmask)
            st.autojam_key_info = _cstr(self.notes_last_label, 32)
        else:
            st.autojam_drums_pct = int(round(self.autojam_knobs["drums"]))
            r_nm = ROOT_NAMES[int(self.ui.get("root", 0)) % 12]
            sc_nm = SCALE_NAMES[int(self.ui.get("scale", 2)) % len(SCALE_NAMES)][:6]
            ps_nm = PROG_STYLES[int(self.ui.get("prog_style", 0)) % len(PROG_STYLES)][:10]
            ch_nm = self.autojam_last_chord[:8] if self.autojam_last_chord else ""
            info_s = f"{r_nm} {sc_nm} | {ps_nm}" + (f" | {ch_nm}" if ch_nm else "")
            st.autojam_key_info = _cstr(info_s, 32)
        for si in range(4):
            st.autojam_stems[si] = float(max(0.0, min(1.0, self.autojam_stems[si])))
        # v16/v17: Save overwrite prompt + standalone IDEAS songwriting mode (32 parts, 4 lanes, arm-REC) + MIDI LEDs
        st.save_confirm = 1 if self.save_confirm_open else 0
        st.ideas_mode = 1 if self.ideas_mode else 0
        sp_idx = int(self.ideas_sel_part) % IDEAS_MAX_PARTS
        pp_idx = int(self.ideas_play_part) % IDEAS_MAX_PARTS
        st.ideas_sel_part = sp_idx
        st.ideas_play_part = pp_idx
        st.ideas_play_mode = 1 if self.ideas_play_mode else 0
        st.ideas_cfg_row = int(self.ideas_cfg_row) % 14
        cur_ip = self._ideas_ensure_part_fields(self.ideas_parts[sp_idx])
        st.ideas_drums_on = 1 if cur_ip.get("drums", 0) else 0
        tot_cb = self._ideas_total_chain_bars()
        st.ideas_total_bars = int(tot_cb)
        st.ideas_chain_len = min(IDEAS_MAX_CHAIN, len(self.ideas_chain))
        st.ideas_chain_pos = min(max(0, len(self.ideas_chain) - 1), int(self.ideas_chain_pos)) if self.ideas_chain else 0
        for pi in range(IDEAS_MAX_PARTS):
            pp = self.ideas_parts[pi]
            st.ideas_part_bars[pi] = int(pp["bars"])
            st.ideas_part_used[pi] = 1 if pp["events"] else 0
            st.ideas_part_type[pi] = int(pp["type"]) & 7
            st.ideas_part_events[pi] = len(pp["events"])
            pmask = 0
            for _ev in pp["events"]:
                pmask |= (1 << self._ideas_event_lane(_ev))
            st.ideas_part_inst_mask[pi] = pmask & 0xFF
        for ci in range(32):
            st.ideas_chain[ci] = int(self.ideas_chain[ci]) % IDEAS_MAX_PARTS if ci < len(self.ideas_chain) else 0
        play_ip = self.ideas_parts[pp_idx]
        p_bars = max(1, int(play_ip["bars"]))
        p_steps = p_bars * 16
        if self.playing and self.ideas_mode:
            cur_s = max(0.0, min(float(p_steps), float(self.ideas_last_step if self.ideas_last_step >= 0.0 else 0.0)))
            st.ideas_prog = cur_s / float(p_steps)
            st.ideas_cur_bar = min(p_bars, int(cur_s // 16) + 1)
            st.ideas_cur_beat = (int(cur_s // 4) & 3) + 1
            if self.ideas_play_mode == 1 and self.ideas_chain and tot_cb > 0:
                bars_before = sum(int(self.ideas_parts[self.ideas_chain[k] % IDEAS_MAX_PARTS]["bars"]) for k in range(st.ideas_chain_pos))
                st.ideas_song_prog = max(0.0, min(1.0, (bars_before + cur_s / 16.0) / float(tot_cb)))
            else:
                st.ideas_song_prog = st.ideas_prog
        else:
            st.ideas_prog = 0.0
            st.ideas_song_prog = 0.0
            st.ideas_cur_bar = 1
            st.ideas_cur_beat = 1
        evts = cur_ip["events"]
        st.ideas_evt_count = len(evts)
        icounts = [0] * 8
        for ev in evts:
            icounts[self._ideas_event_lane(ev)] += 1
        for li in range(4):
            st.ideas_lane_counts[li] = icounts[li]
        for ii in range(8):
            st.ideas_inst_counts[ii] = icounts[ii]
            p_ii = int(cur_ip["inst_presets"][ii])
            if (p_ii < 0 or p_ii >= len(self.presets)) and self.presets:
                stride = max(1, len(self.presets) // IDEAS_MAX_INST) if len(self.presets) >= IDEAS_MAX_INST else 1
                p_ii = (ii * stride) % len(self.presets)
            nm_ii = str(self.presets[p_ii].get("name", "SYNTH"))[:11] if (0 <= p_ii < len(self.presets)) else "SYNTH"
            st.ideas_inst_names[ii].value = _cstr(nm_ii, 12)
        st.ideas_inst_mute = int(cur_ip.get("inst_mute", 0)) & 0xFF
        st.ideas_overdub = 1 if self.ideas_overdub else 0
        sel_steps = max(16, int(cur_ip["bars"]) * 16)
        rcnt = min(48, len(evts))
        st.ideas_roll_cnt = rcnt
        for ri in range(rcnt):
            ev = evts[len(evts) - rcnt + ri]
            st.ideas_roll_x[ri] = max(0, min(100, int(round((float(ev[0]) / float(sel_steps)) * 100.0))))
            st.ideas_roll_y[ri] = max(0, min(100, int(round(((float(ev[1]) - 36.0) / 48.0) * 100.0))))
            st.ideas_roll_lane[ri] = self._ideas_event_lane(ev)
        st.ideas_quant = max(0, min(4, int(self.ideas_quant)))
        st.ideas_rec_knobs = int(self.ideas_rec_knobs)
        st.midi_in_pulse = max(0.0, min(1.0, 1.0 - (now - self.midi_in_t) / 0.22)) if self.midi_in_t > 0.0 else 0.0
        st.midi_out_pulse = max(0.0, min(1.0, 1.0 - (now - self.midi_out_t) / 0.22)) if self.midi_out_t > 0.0 else 0.0
        st.ideas_rec_armed = 1 if self.ideas_rec_armed else 0
        st.ideas_part_bank = 1 if sp_idx >= 16 else 0
        st.ideas_active_lane = int(self.ideas_active_lane) & 7
        st.ideas_edit_mode = 1 if self.ideas_edit_mode else 0
        # Reflect per-track transpose on piano roll Y so visual matches playback pitch
        _cur_xp = int(cur_ip["inst_xpose"][st.ideas_active_lane])
        for ri in range(rcnt):
            ev = evts[len(evts) - rcnt + ri]
            _ln = self._ideas_event_lane(ev)
            _p = max(24, min(108, int(ev[1]) + int(cur_ip["inst_xpose"][_ln])))
            st.ideas_roll_y[ri] = max(0, min(100, int(round(((_p - 36.0) / 48.0) * 100.0))))
        _slot_idxs = self._ideas_slot_event_indices(cur_ip, st.ideas_active_lane)
        _sel_set = set()
        if not _slot_idxs:
            self.ideas_edit_note = -1
            st.ideas_edit_note = -1
            st.ideas_edit_sel_x = 0
            st.ideas_edit_sel_y = 0
            st.ideas_edit_sel_a = 0
            st.ideas_edit_sel_b = 0
            st.ideas_edit_vel = 100
            st.ideas_edit_len10 = 10
            st.ideas_edit_pitch = 60
        else:
            if self.ideas_edit_note >= len(_slot_idxs):
                self.ideas_edit_note = len(_slot_idxs) - 1
            st.ideas_edit_note = int(self.ideas_edit_note)
            if st.ideas_edit_note == -2:
                _sa = max(0, min(len(_slot_idxs) - 1, int(self.ideas_edit_sel_a)))
                _sb = max(0, min(len(_slot_idxs) - 1, int(self.ideas_edit_sel_b)))
                if _sa > _sb:
                    _sa, _sb = _sb, _sa
                st.ideas_edit_sel_a = _sa
                st.ideas_edit_sel_b = _sb
                _sel_set = set(_slot_idxs[_sa:_sb + 1])
                _evs = [evts[i] for i in _sel_set]
                st.ideas_edit_sel_x = 0
                st.ideas_edit_sel_y = 0
                st.ideas_edit_vel = max(0, min(127, int(round(sum(float(e[2]) for e in _evs) / len(_evs)))))
                st.ideas_edit_len10 = max(0, min(255, int(round(sum(float(e[3]) for e in _evs) * 10.0 / len(_evs)))))
                st.ideas_edit_pitch = max(0, min(127, int(round(sum(float(e[1]) + _cur_xp for e in _evs) / len(_evs)))))
            elif st.ideas_edit_note >= 0:
                _sel_set = {_slot_idxs[st.ideas_edit_note]}
                st.ideas_edit_sel_a = st.ideas_edit_note
                st.ideas_edit_sel_b = st.ideas_edit_note
                _ev = evts[_slot_idxs[st.ideas_edit_note]]
                st.ideas_edit_sel_x = max(0, min(100, int(round((float(_ev[0]) / float(sel_steps)) * 100.0))))
                st.ideas_edit_sel_y = max(0, min(100, int(round(((float(_ev[1]) + _cur_xp - 36.0) / 48.0) * 100.0))))
                st.ideas_edit_vel = max(0, min(127, int(_ev[2])))
                st.ideas_edit_len10 = max(0, min(255, int(round(float(_ev[3]) * 10.0))))
                st.ideas_edit_pitch = max(0, min(127, int(_ev[1]) + _cur_xp))
            else:
                _sel_set = set(_slot_idxs)
                st.ideas_edit_sel_a = 0
                st.ideas_edit_sel_b = max(0, len(_slot_idxs) - 1)
                st.ideas_edit_sel_x = 0
                st.ideas_edit_sel_y = 0
                _evs = [evts[i] for i in _slot_idxs]
                st.ideas_edit_vel = max(0, min(127, int(round(sum(float(e[2]) for e in _evs) / len(_evs)))))
                st.ideas_edit_len10 = max(0, min(255, int(round(sum(float(e[3]) for e in _evs) * 10.0 / len(_evs)))))
                st.ideas_edit_pitch = max(0, min(127, int(round(sum(float(e[1]) + _cur_xp for e in _evs) / len(_evs)))))
        for ri in range(rcnt):
            ev_i = len(evts) - rcnt + ri
            ev = evts[ev_i]
            st.ideas_roll_len10[ri] = max(1, min(255, int(round(float(ev[3]) * 10.0))))
            st.ideas_roll_sel[ri] = 1 if (self.ideas_edit_mode and ev_i in _sel_set) else 0
        st.ideas_erase_confirm = 1 if (self.ideas_mode and self.ideas_erase_confirm) else 0
        st.ideas_erase_sel = max(0, min(2, int(self.ideas_erase_sel)))
        p_pi = self._ideas_resolve_preset_idx(cur_ip, st.ideas_active_lane)
        p_nm = str(self.presets[p_pi].get("name", "SYNTH")) if (self.presets and 0 <= p_pi < len(self.presets)) else "SYNTH"
        st.ideas_part_preset = _cstr(p_nm, 20)
        # v21 packing
        st.ideas_others_mute = 1 if self.ideas_others_mute else 0
        st.ideas_loop_on = 1 if self.ideas_loop_on else 0
        st.ideas_metro_on = 1 if self.ideas_metro_on else 0
        st.ideas_xpose = max(-12, min(12, _cur_xp))
        st.ideas_take_confirm = 1 if (self.ideas_mode and self.ideas_take_confirm) else 0
        st.ideas_take_sel = 1 if self.ideas_take_sel else 0
        st.ideas_take_notes = max(0, min(255, int(self.ideas_take_notes)))
        _cut, _res = self._ideas_track_cut_res(cur_ip, st.ideas_active_lane)
        st.ideas_track_cut = max(40, min(12500, int(round(_cut))))
        st.ideas_track_res = max(0, min(100, int(round(_res))))
        st.ideas_track_vol = max(0, min(100, int(cur_ip["inst_vol"][st.ideas_active_lane])))
        st.ideas_track_pan = max(0, min(100, int(cur_ip["inst_pan"][st.ideas_active_lane])))
        st.ideas_track_sc = max(0, min(100, int(cur_ip["inst_sc"][st.ideas_active_lane])))
        st.ideas_browser_open = 1 if (self.ideas_mode and self.ideas_browser_open) else 0
        if self.lock_save_arm >= 0 and (self.page != "LOCK" or (now - self.lock_save_arm_t) > 2.2):
            self.lock_save_arm = -1
        st.lock_save_arm = int(self.lock_save_arm)
        # v22/v23: standalone SAMPLE mode + SD NI plugin browser
        st.sample_mode = 1 if self.sample_mode else 0
        st.sample_drums_on = 1 if self.sample_drums_on else 0
        st.sample_sub = int(self.sample_sub) & 3
        st.sample_plugin_cnt = min(16, len(self.sample_plugins))
        st.sample_plugin_sel = int(self.sample_plugin_sel) & 15
        for pi_s in range(16):
            if pi_s < len(self.sample_plugins):
                st.sample_plugin_names[pi_s].value = _cstr(self.sample_plugins[pi_s][0], 16)
            else:
                st.sample_plugin_names[pi_s].value = b""
        st.sample_scan_path = _cstr(self.sample_scan_path, 48)
        # v24: IDEAS 8-track mini-lane density dots & custom part names
        for _li in range(8):
            for _si in range(16):
                st.ideas_inst_lane_dots[_li][_si] = 0
        for ev in evts:
            if not isinstance(ev, (list, tuple)) or len(ev) < 1:
                continue
            _ln = self._ideas_event_lane(ev)
            _sl = max(0, min(15, int((float(ev[0]) / float(sel_steps)) * 16.0)))
            if st.ideas_inst_lane_dots[_ln][_sl] < 3:
                st.ideas_inst_lane_dots[_ln][_sl] += 1
        for _pi in range(IDEAS_MAX_PARTS):
            st.ideas_part_names[_pi].value = _cstr(self.ideas_parts[_pi].get("name", ""), 12)
        st.ideas_part_edit_open = 1 if (self.ideas_mode and self.ideas_part_edit_open) else 0
        st.ideas_part_edit_field = int(self.ideas_part_edit_field) % 3
        st.ideas_kb_open = 1 if (self.ideas_mode and self.ideas_kb_open) else 0
        st.ideas_kb_idx = max(0, min(41, int(self.ideas_kb_idx)))
        st.ideas_kb_buf = _cstr(self.ideas_kb_buf, 16)
        # v24: Celestial galaxy screensaver idle timer
        _ss_idx = max(0, min(len(SS_TIMEOUT_SECS) - 1, int(self.ui.get("ss_timeout", 2))))
        _ss_secs = SS_TIMEOUT_SECS[_ss_idx]
        if _ss_secs > 0 and not self.playing and not self.recording and (now - self.last_activity_t) >= _ss_secs:
            self.screensaver_on = True
        elif _ss_secs == 0:
            self.screensaver_on = False
        st.screensaver_on = 1 if self.screensaver_on else 0
        st.screensaver_idx = _ss_idx
        st.screensaver_t = float(now)
        # v24/v25: SAMPLE nested Samples/ browser + Elektron 16-slot RAM WAV sampler
        st.sample_step_lane = int(self.sample_step_lane) & 15
        st.sample_step_cur = int(self.sample_step_cur) & 15
        st.sample_browser_open = 1 if (self.sample_mode and self.sample_browser_open) else 0
        st.sample_browser_cur = int(self.sample_browser_cur) & 15
        st.sample_knob_bank = int(self.sample_knob_bank) & 1
        st.sample_lock_step = int(self.sample_lock_step) if -1 <= int(self.sample_lock_step) <= 15 else -1
        st.sample_replace_open = 1 if (self.sample_mode and self.sample_replace_open) else 0
        st.sample_top_sel = int(self.sample_top_sel) % 5
        st.sample_ratchet = max(1, min(4, int(self.sample_ratchet)))
        st.sample_autofill = int(self.sample_autofill) & 3
        st.sample_len = max(1, min(16, int(self.sample_len)))
        st.sample_swing = max(50, min(75, int(self.sample_swing)))
        st.sample_pending_wav = _cstr(self.sample_pending_wav[0], 16)
        st.autojam_sim_t = float(getattr(self, "aj_sim_t", 0.0))
        st.ss_color_mode = 0
        _act_slot = self.sample_slots[st.sample_step_lane]
        _lock_pl = _act_slot["plocks"].get(int(self.sample_lock_step)) if int(self.sample_lock_step) >= 0 else None
        _base_k = 8 if st.sample_knob_bank else 0
        for _ki in range(8):
            _pid = _base_k + _ki
            _val = _lock_pl[_pid] if (_lock_pl and _pid in _lock_pl) else _act_slot["params"][_pid]
            st.sample_knob_disp[_ki] = float(max(0.0, min(1.0, self.sample_knob_disp[_ki])))
            st.sample_knob_lbl[_ki].value = _cstr(SAMPLE_PARAM_DEFS[_pid][0], 10)
            st.sample_knob_val[_ki].value = _cstr(self._sample_fmt_param(_pid, _val), 12)
        for _si in range(16):
            st.sample_step_bits[_si] = int(self.sample_step_bits[_si]) & 0xFFFF
            st.sample_slot_loaded[_si] = 1 if self.sample_slots[_si]["loaded"] else 0
            st.sample_plock_mask[_si] = 1 if _act_slot["plocks"].get(_si) else 0
            if self.sample_browser_open:
                if _si < len(self.sample_dir_entries):
                    st.sample_dir_entries[_si].value = _cstr(self.sample_dir_entries[_si][0], 16)
                    st.sample_is_dir[_si] = 1 if self.sample_dir_entries[_si][2] else 0
                else:
                    st.sample_dir_entries[_si].value = b""
                    st.sample_is_dir[_si] = 0
            else:
                st.sample_dir_entries[_si].value = _cstr(self.sample_slots[_si]["name"], 16)
                st.sample_is_dir[_si] = 0
        _root = os.path.abspath(self.sample_root_dir)
        _cur = os.path.abspath(self.sample_cur_path)
        _rel = os.path.relpath(_cur, _root) if _cur.startswith(_root) else "."
        st.sample_folder_depth = 0 if _rel == "." else min(16, _rel.count(os.sep) + 1)
        st.sample_cur_dir = _cstr("Samples/" if _rel == "." else f"Samples/{_rel}", 32)
        return st


def compute_strip_leds(app, nimh, n_sled):
    """Build Smart Strip LED buffer with PERFORM/NOTES priority + combined PITCH(cyan) & MOD(purple) mix!"""
    sbuf = bytearray(n_sled)
    # 1) PERFORM and NOTES take strict LED priority over PITCH/MOD (mutually exclusive)
    if app.perform_mode or app.notes_mode:
        lit_col = ni_led_color(nimh, "LED_ORANGE" if app.perform_mode else "LED_GREEN")
        if app.strip_scrub_idx >= 0:
            pos = int(round((max(0, min(15, app.strip_scrub_idx)) / 15.0) * (n_sled - 1)))
            pos = max(0, min(n_sled - 1, pos))
            # Soft glowing cursor around active scrubbed pad
            if pos - 1 >= 0:
                sbuf[pos - 1] = nimh.led_byte(lit_col, nimh.DIM)
            sbuf[pos] = nimh.led_byte(lit_col, nimh.BRIGHT)
            if pos + 1 < n_sled:
                sbuf[pos + 1] = nimh.led_byte(lit_col, nimh.DIM)
        else:
            sbuf[n_sled // 2] = nimh.led_byte(lit_col, nimh.DIM)
        return bytes(sbuf)

    # 2) Combined PITCH (Cyan, center->pos) + MOD (Purple, 0->pos) with blended overlap!
    pb_val = max(-1.0, min(1.0, float(app.pitch_bend)))
    mw_val = max(0.0, min(1.0, float(app.mod_wheel)))
    live_pb = abs(pb_val) > 0.02
    live_mw = mw_val > 0.02
    show_pb = live_pb or (app.strip_mode == 1)
    show_mw = live_mw or (app.strip_mode == 2)
    if not (show_pb or show_mw):
        return bytes(sbuf)

    c_pb = ni_led_color(nimh, "LED_CYAN")
    c_mw = ni_led_color(nimh, "LED_PURPLE")
    c_mix = ni_led_color(nimh, "LED_BLUE")
    c_hi = ni_led_color(nimh, "LED_WHITE")
    mid = n_sled // 2

    pb_mask = [0] * n_sled  # 0=off, 1=dim, 2=bright
    mw_mask = [0] * n_sled
    pb_pos = mid
    if show_pb:
        val_n = max(0.0, min(1.0, (pb_val + 1.0) * 0.5))
        if val_n <= 0.03:
            pb_pos = 0
        elif val_n >= 0.97:
            pb_pos = n_sled - 1
        else:
            pb_pos = int(round(val_n * (n_sled - 1)))
        if live_pb:
            for si in range(min(mid, pb_pos), max(mid, pb_pos) + 1):
                pb_mask[si] = 2
        else:
            pb_mask[mid] = 1

    mw_pos = 0
    if show_mw:
        if mw_val <= 0.02:
            mw_pos = 0
        elif mw_val >= 0.97:
            mw_pos = n_sled - 1
        else:
            mw_pos = int(round(mw_val * (n_sled - 1)))
        if live_mw:
            for si in range(mw_pos + 1):
                mw_mask[si] = 2
        else:
            mw_mask[0] = 1

    for si in range(n_sled):
        pb_s = pb_mask[si]
        mw_s = mw_mask[si]
        if pb_s and mw_s:
            # Cyan + Purple overlap -> blended BLUE, white-hot at colliding endpoint tips!
            is_tip = (live_pb and live_mw and (si == pb_pos or si == mw_pos))
            sbuf[si] = nimh.led_byte(c_hi if is_tip else c_mix, nimh.BRIGHT if (pb_s == 2 or mw_s == 2) else nimh.DIM)
        elif pb_s:
            sbuf[si] = nimh.led_byte(c_pb, nimh.BRIGHT if pb_s == 2 else nimh.DIM)
        elif mw_s:
            sbuf[si] = nimh.led_byte(c_mw, nimh.BRIGHT if mw_s == 2 else nimh.DIM)
    return bytes(sbuf)


def build_led_rev_lut(nimh):
    """Build exact reverse lookup table: nimh LED byte -> (color_idx, brightness_0_1_2)."""
    lut = {0: (0, 0)}
    try:
        dim_b = getattr(nimh, "DIM", 1)
        bri_b = getattr(nimh, "BRIGHT", 2)
        for c in range(1, 20):
            lut[int(nimh.led_byte(c, dim_b)) & 0xFF] = (c, 1)
            lut[int(nimh.led_byte(c, bri_b)) & 0xFF] = (c, 2)
    except Exception:
        pass
    return lut


def build_ctrl_packet(app, nimh, leds, sbytes_out, st, rev_lut):
    """Serialize compact JSON control/LED snapshot (<= 1024 B) for the PC mirror deck."""
    def _dec(val):
        c, br = rev_lut.get(int(val) & 0xFF, (0, 0))
        return (c << 2) | br

    def _btn_led(bit_or_list):
        if isinstance(bit_or_list, (list, tuple, set)):
            best = 0
            for b in bit_or_list:
                bn = nimh.BUTTONS.get(b)
                ld = nimh.LEDS.get(bn) if bn else None
                if ld is not None and 0 <= ld < len(leds):
                    v = _dec(leds[ld])
                    if (v & 3) > (best & 3) or (best == 0 and v != 0):
                        best = v
            return best
        bn = nimh.BUTTONS.get(bit_or_list)
        ld = nimh.LEDS.get(bn) if bn else None
        return _dec(leds[ld]) if (ld is not None and 0 <= ld < len(leds)) else 0

    def _name_led(*names):
        for nm in names:
            ld = nimh.LEDS.get(nm) if nm in nimh.LEDS else None
            if ld is not None and 0 <= ld < len(leds):
                return _dec(leds[ld])
        return 0

    # 16 logical pads (0=bottom-left Pad 1 .. 15=top-right Pad 16): (col<<3)|(br<<1)|held
    pads = [0] * 16
    for pad in range(min(16, getattr(nimh, "NUM_PADS", 16))):
        pnum = (nimh.PAD_NUMBER[pad] - 1) if pad < len(nimh.PAD_NUMBER) else pad
        if 0 <= pnum < 16:
            ld = nimh.LED_PAD + pad
            c, br = rev_lut.get(int(leds[ld]) & 0xFF, (0, 0)) if 0 <= ld < len(leds) else (0, 0)
            held = 1 if (pad < len(app.pad_down) and app.pad_down[pad]) else 0
            pads[pnum] = (c << 3) | (br << 1) | held

    # Buttons dictionary using short semantic keys (omit zero/off entries to keep packet tiny!)
    btns = {}
    for bbit, idx1 in app.top_btn_bits.items():
        v = _btn_led(bbit)
        if v:
            btns[f"B{idx1}"] = v
    for bbit, d_idx in app.vert_map.items():
        v = _btn_led(bbit)
        if v:
            btns[f"V{d_idx}"] = v
    for bbit, t_idx in app.mute_map.items():
        v = _btn_led(bbit)
        if v:
            btns[f"G{chr(65 + (t_idx & 3))}"] = v
    for key, src in (
        ("GE", app.group_e_bits), ("GF", app.group_f_bits), ("GG", app.group_g_bits + app.sampling_bits),
        ("VL", app.vol_bits), ("TM", app.tempo_bits), ("SW", app.swing_bits),
        ("SV", app.save_bits), ("CH", app.chord_bits), ("PF", app.perform_bits),
        ("NT", app.notes_bits), ("PI", app.pitch_bits), ("MO", app.mod_bits),
        ("NR", app.arp_btn_bits), ("FV", app.fixed_vel_bits), ("MX", app.mixer_bits),
    ):
        v = _btn_led(src)
        if v:
            btns[key] = v
    for key, names in (
        ("PM", ("PAD_MODE",)), ("KB", ("KEYBOARD",)), ("ST", ("STEP",)),
        ("PL", ("PLAY",)), ("RC", ("REC", "RECORD")), ("SP", ("STOP",)),
        ("ER", ("ERASE",)), ("LK", ("LOCK",)), ("LT", ("LEFT",)), ("RT", ("RIGHT",)),
        ("SH", ("SHIFT",)), ("FL", ("FILE",)),
    ):
        v = _name_led(*names)
        if v:
            btns[key] = v
    if app.shift_down and "SH" not in btns:
        btns["SH"] = (17 << 2) | 2

    knobs = [max(0, min(100, int(round(float(st.k_pct[i]) * 100.0)))) for i in range(8)]
    strip = []
    if sbytes_out:
        strip = [_dec(b) for b in sbytes_out[:25]]

    # Compact state bitmask
    flags = (
        (1 if app.playing else 0)
        | (2 if app.recording else 0)
        | (4 if (app.ideas_mode and app.ideas_rec_armed) else 0)
        | (8 if app.shift_down else 0)
        | (16 if app.autojam_mode else 0)
        | (32 if app.ideas_mode else 0)
        | (64 if app.perform_mode else 0)
        | (128 if app.notes_mode else 0)
        | (256 if app.kb_mode else 0)
        | (512 if app.chord_mode else 0)
        | (1024 if app.page == "SEQ" else 0)
        | (2048 if app.sample_mode else 0)
    )
    pkt = {"p": pads, "b": btns, "k": knobs, "s": strip, "e": flags}
    raw = json.dumps(pkt, separators=(",", ":")).encode("utf-8")
    if len(raw) > 1024:
        pkt.pop("s", None)
        raw = json.dumps(pkt, separators=(",", ":")).encode("utf-8")
    return raw if len(raw) <= 1024 else None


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
    if not hasattr(lib, "mp_gfx_render_left") or not hasattr(lib, "mp_gfx_version") or lib.mp_gfx_version() < 25:
        say("ERROR: libstarfish_dsp.so is outdated (requires gfx v25). Re-upload & rebuild via GitHub Actions.")
        sys.exit(1)

    lib.mp_set_gain.argtypes = (ctypes.c_float,)
    lib.mp_set_param.argtypes = (ctypes.c_int, ctypes.c_float)
    lib.mp_note.argtypes = (ctypes.c_int, ctypes.c_int)
    lib.mp_note_track.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_int)
    lib.mp_aftertouch.argtypes = (ctypes.c_int,)
    lib.mp_set_playing.argtypes = (ctypes.c_int,)
    lib.mp_set_drum_step.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_int)
    lib.mp_get_drum_step.argtypes = (ctypes.c_int, ctypes.c_int)
    lib.mp_get_drum_step.restype = ctypes.c_int
    lib.mp_trigger_drum.argtypes = (ctypes.c_int, ctypes.c_int)
    if hasattr(lib, "mp_set_drum_voice_param"):
        lib.mp_set_drum_voice_param.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_float)
    if hasattr(lib, "mp_set_drum_fx"):
        lib.mp_set_drum_fx.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int)
    if hasattr(lib, "mp_set_drum_step_fx"):
        lib.mp_set_drum_step_fx.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int)
    if hasattr(lib, "mp_clear_drum_step_fx"):
        lib.mp_clear_drum_step_fx.argtypes = (ctypes.c_int, ctypes.c_int)
    if hasattr(lib, "mp_get_drum_step_plock"):
        lib.mp_get_drum_step_plock.argtypes = (ctypes.c_int, ctypes.c_int)
        lib.mp_get_drum_step_plock.restype = ctypes.c_int
    if hasattr(lib, "mp_get_meters"):
        lib.mp_get_meters.argtypes = (ctypes.POINTER(ctypes.c_float),)
    if hasattr(lib, "mp_set_track_mute"):
        lib.mp_set_track_mute.argtypes = (ctypes.c_int,)
    if hasattr(lib, "mp_set_drum_mute"):
        lib.mp_set_drum_mute.argtypes = (ctypes.c_int,)
    if hasattr(lib, "mp_trigger_metronome"):
        lib.mp_trigger_metronome.argtypes = (ctypes.c_int,)
    if hasattr(lib, "mp_mt_set_mode"):
        lib.mp_mt_set_mode.argtypes = (ctypes.c_int,)
    if hasattr(lib, "mp_mt_load_track_params"):
        lib.mp_mt_load_track_params.argtypes = (ctypes.c_int, ctypes.POINTER(ctypes.c_float), ctypes.c_int)
    if hasattr(lib, "mp_set_track_preset_params"):
        lib.mp_set_track_preset_params.argtypes = (ctypes.c_int, ctypes.POINTER(ctypes.c_float), ctypes.c_int)
    if hasattr(lib, "mp_clear_track_preset"):
        lib.mp_clear_track_preset.argtypes = (ctypes.c_int,)
    if hasattr(lib, "mp_mt_set_track_param"):
        lib.mp_mt_set_track_param.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_float)
    if hasattr(lib, "mp_mt_set_track_mix"):
        lib.mp_mt_set_track_mix.argtypes = (ctypes.c_int, ctypes.c_float, ctypes.c_float)
    if hasattr(lib, "mp_mt_set_track_sc"):
        lib.mp_mt_set_track_sc.argtypes = (ctypes.c_int, ctypes.c_float)
    if hasattr(lib, "mp_mt_set_mute"):
        lib.mp_mt_set_mute.argtypes = (ctypes.c_int,)
    if hasattr(lib, "mp_mt_note"):
        lib.mp_mt_note.argtypes = (ctypes.c_int, ctypes.c_int, ctypes.c_int)
    if hasattr(lib, "mp_mt_panic"):
        lib.mp_mt_panic.restype = None
    if hasattr(lib, "mp_smp_load_wav"):
        lib.mp_smp_load_wav.argtypes = (ctypes.c_int, ctypes.POINTER(ctypes.c_float), ctypes.c_int, ctypes.c_int, ctypes.c_uint32)
        lib.mp_smp_load_wav.restype = ctypes.c_int
    if hasattr(lib, "mp_smp_clear_slot"):
        lib.mp_smp_clear_slot.argtypes = (ctypes.c_int,)
    if hasattr(lib, "mp_smp_slot_loaded"):
        lib.mp_smp_slot_loaded.argtypes = (ctypes.c_int,)
        lib.mp_smp_slot_loaded.restype = ctypes.c_int
    if hasattr(lib, "mp_smp_stop_all"):
        lib.mp_smp_stop_all.restype = None
    if hasattr(lib, "mp_smp_trigger"):
        lib.mp_smp_trigger.argtypes = (ctypes.c_int, ctypes.c_float, ctypes.POINTER(ctypes.c_float))
    if hasattr(lib, "mp_get_fill_active"):
        lib.mp_get_fill_active.restype = ctypes.c_int
    if hasattr(lib, "mp_panic"):
        lib.mp_panic.restype = None
    lib.mp_get_cur_step.restype = ctypes.c_int
    lib.mp_get_peak.restype = ctypes.c_float
    lib.mp_get_scope.argtypes = (ctypes.POINTER(ctypes.c_float),)
    if hasattr(lib, "mp_get_reactive"):
        lib.mp_get_reactive.argtypes = (ctypes.POINTER(ctypes.c_float),)
    if hasattr(lib, "mp_get_active_notes"):
        lib.mp_get_active_notes.argtypes = (ctypes.POINTER(ctypes.c_uint32),)
    if hasattr(lib, "mp_get_drum_levels"):
        lib.mp_get_drum_levels.argtypes = (ctypes.POINTER(ctypes.c_float),)
    lib.mp_stats.argtypes = (ctypes.POINTER(ctypes.c_uint32),)
    lib.mp_gfx_clear.argtypes = (ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_int, ctypes.c_int)
    lib.mp_gfx_render_left.argtypes = (ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.POINTER(StarfishGfxState))
    lib.mp_gfx_render_right.argtypes = (ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.POINTER(StarfishGfxState))
    has_stream_ctrl = hasattr(lib, "mp_stream_submit_ctrl") and hasattr(lib, "mp_stream_active")
    if has_stream_ctrl:
        lib.mp_stream_submit_ctrl.argtypes = (ctypes.c_char_p, ctypes.c_int)
        lib.mp_stream_active.restype = ctypes.c_int

    lib.mp_set_gain(args.gain)
    lib.mp_boot()
    data = load_presets()
    app = StarfishApp(nimh, lib, data, say)
    app.base_gain = float(args.gain)
    app.apply_master_gain()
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
        say(f"vert_map={ {nimh.BUTTONS.get(b,'?'): d for b, d in app.vert_map.items()} } mute_map={ {nimh.BUTTONS.get(b,'?'): t for b, t in app.mute_map.items()} }")
        say(f"fixed_vel={app.fixed_vel_bits} mixer={app.mixer_bits} vol={app.vol_bits} tempo={app.tempo_bits} arp={app.arp_btn_bits} shift={app.shift_bits}")
        say(f"perform={app.perform_bits} notes={app.notes_bits} chord={app.chord_bits} pitch={app.pitch_bits} mod={app.mod_bits} save={app.save_bits} group_e={app.group_e_bits} group_f={app.group_f_bits}")
        say(f"nimh_led_attrs={ {k: getattr(nimh, k) for k in dir(nimh) if k.startswith('LED_') and isinstance(getattr(nimh, k), int)} }")
        say(f"nimh_strip_attrs={ [k for k in dir(nimh) if any(w in k.upper() for w in ('STRIP', 'SLIDER', 'TOUCH'))] }")
        say(f"mute_leds={ {nimh.BUTTONS.get(b,'?'): (t, nimh.LEDS.get(nimh.BUTTONS.get(b,'?'))) for b, t in app.mute_map.items()} }")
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
        midi_q = queue.Queue(maxsize=512)
        midi_in = AlsaMidiInput(midi_q, stop, log_fn=say)
        midi_in.start()
        lib.mp_audio_start()
        time.sleep(0.2)
        err = lib.mp_audio_error()
        if err:
            say(f"AUDIO ERROR {err} (check STARFISH_ALSA_DEV, default plughw:0,0)")

        zero_leds = bytes(nimh.NUM_LEDS)
        leds = bytearray(nimh.NUM_LEDS)
        sent = [None, None]
        sent_strip = None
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
        next_frame = app.boot_start
        say(f"STARFISH native {int(TARGET_FPS)}-FPS (2ms MIDI/tick loop) running. Hold FILE 1.5s or Ctrl-C to quit.")

        while not stop.is_set():
            # Low-jitter 2ms wake slice so MIDI, ARP, PROG & IDEAS stay tight (<2ms) while screens render at TARGET_FPS!
            tick_end = min(next_frame, time.monotonic() + 0.002)
            while True:
                rem = tick_end - time.monotonic()
                if rem <= 0.0:
                    try:
                        rep = reports.get_nowait()
                    except queue.Empty:
                        break
                else:
                    try:
                        rep = reports.get(timeout=rem)
                    except queue.Empty:
                        break
                if isinstance(rep, OSError):
                    raise rep
                app.on_report(rep)
            while True:
                try:
                    mev = midi_q.get_nowait()
                except queue.Empty:
                    break
                try:
                    app.on_midi_event(mev)
                except Exception:
                    say("MIDI ERROR:\n" + traceback.format_exc())
            now = time.monotonic()
            app.tick_tracks(now)
            if app.file_since is not None and not app.file_menu_open and now - app.file_since >= FILE_HOLD_SECS:
                unblank_fb("/dev/fb0")
                unblank_fb("/dev/fb1")
                app.file_menu_open = True
                app.file_menu_needs_release = True
                app.file_since = None
                say("FILE held 1.5s -> SYSTEM MENU opened")
            if getattr(app, "exit_requested", False):
                say("STOPPED: EXIT APP selected from SYSTEM MENU")
                break
            if app.restart_requested:
                say("RESTART requested from SYSTEM MENU")
                break
            if app.shutdown_requested:
                say("SHUTDOWN requested from SYSTEM MENU")
                break
            if app.rec_hold_since is not None and not app.rec_hold_cleared and (now - app.rec_hold_since) >= 1.0:
                app.rec_hold_cleared = True
                app.recording = False
                if app.rec_press_page == "IDEAS" or app.ideas_mode:
                    if app.shift_down:
                        part = app.ideas_parts[app.ideas_sel_part % IDEAS_MAX_PARTS]
                        part["events"].clear()
                        app.ideas_active_notes.clear()
                        app._save_ideas()
                        app.show_hud(f"PART {app.ideas_sel_part + 1:02d} ALL CLEARED", 1.3)
                    else:
                        app.ideas_clear_lane()
                elif app.rec_press_page == "SEQ" or app.page == "SEQ":
                    for v_i in range(8):
                        for s_i in range(64):
                            app.lib.mp_set_drum_step(v_i, s_i, 0)
                    app._clear_drum_step_fx()
                    app.page = "SEQ"
                    app.show_hud("ALL 4 BARS DRUMS CLEARED", 1.5)
                else:
                    app.rec_events.clear()
                    app.rec_active_notes.clear()
                    app.show_hud("LOOP CLEARED", 1.4)
            if now < next_frame:
                continue
            next_frame = max(next_frame + frame_dt, now + 0.002)
            lib.mp_get_scope(scope_buf)
            st = app.fill_gfx_state(now, scope_buf)
            lib.mp_gfx_render_left(lp, ls, lx, ly, lm, ctypes.byref(st))
            fb_l.flush()
            if fb_r:
                lib.mp_gfx_render_right(rp, rs, rx, ry, rm, ctypes.byref(st))
                fb_r.flush()
            leds[:] = zero_leds
            app.update_leds(leds)
            sbytes_out = None
            try:
                n_sled = int(getattr(nimh, "NUM_TOUCHSTRIP_LEDS", getattr(nimh, "NUM_STRIP_LEDS", 25)))
                sbytes_out = compute_strip_leds(app, nimh, n_sled)
                if not hasattr(nimh, "REPORT_STRIP_LEDS"):
                    for _k in ("LED_TOUCHSTRIP", "LED_SLIDER", "LED_STRIP"):
                        _v = getattr(nimh, _k, None)
                        if isinstance(_v, int) and 0 <= _v and _v + n_sled <= len(leds):
                            leds[_v:_v + n_sled] = sbytes_out
                            break
            except Exception:
                pass
            for i, (rid, part) in enumerate(((nimh.REPORT_LEDS_1, bytes(leds[:nimh.LED_REPORT_SPLIT])),
                                             (nimh.REPORT_LEDS_2, bytes(leds[nimh.LED_REPORT_SPLIT:])))):
                if part != sent[i]:
                    hid.write_report(rid, part)
                    sent[i] = part
            if sbytes_out is not None and hasattr(nimh, "REPORT_STRIP_LEDS") and sbytes_out != sent_strip:
                try:
                    hid.write_report(nimh.REPORT_STRIP_LEDS, sbytes_out)
                    sent_strip = sbytes_out
                except Exception:
                    pass
            if has_stream_ctrl and lib.mp_stream_active():
                _last_ct = getattr(app, "_last_stream_ctrl_t", 0.0)
                if (now - _last_ct) >= 0.045:
                    _lut = getattr(app, "_led_rev_lut", None)
                    if _lut is None:
                        _lut = build_led_rev_lut(nimh)
                        app._led_rev_lut = _lut
                    try:
                        _cp = build_ctrl_packet(app, nimh, leds, sbytes_out, st, _lut)
                        if _cp:
                            lib.mp_stream_submit_ctrl(_cp, len(_cp))
                    except Exception:
                        pass
                    app._last_stream_ctrl_t = now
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
        _flush_json_saves()
        if fb_l:
            clear_hw_fb(fb_l, lib)
        if fb_r:
            clear_hw_fb(fb_r, lib)
        try:
            if hid:
                hid.write_report(nimh.REPORT_LEDS_1, bytes(nimh.LED_REPORT_SPLIT))
                hid.write_report(nimh.REPORT_LEDS_2, bytes(nimh.NUM_LEDS - nimh.LED_REPORT_SPLIT))
                if hasattr(nimh, "REPORT_STRIP_LEDS"):
                    hid.write_report(nimh.REPORT_STRIP_LEDS, bytes(int(getattr(nimh, "NUM_TOUCHSTRIP_LEDS", getattr(nimh, "NUM_STRIP_LEDS", 25)))))
        except OSError:
            pass
        for h in (fb_r, fb_l, hid):
            if h:
                h.close()
        if logfile:
            logfile.close()
    if app.restart_requested:
        sys.exit(42)
    if app.shutdown_requested:
        sys.exit(43)


if __name__ == "__main__":
    main()
