/*
 * starfish_gfx.c — Ultra-fast native C99 anti-aliased dual 480x272 XRGB32 renderer
 * for Starfish on Native Instruments Maschine+ (Intel Atom E3940).
 *
 * Delivers locked 30–60 FPS (~1–2 ms/frame dual-screen) with:
 * - True Xiaolin-Wu sub-pixel anti-aliased lines & smooth SDF AA circles/rings/rounded rects
 * - True additive radial glow halos & deep-obsidian 0xFF-alpha LCD contrast
 * - Full restored animated FX visualizers (FX 1/3 Rack, FX 2/3 Echo Comb + Sat, FX 3/3 Trance Gate)
 * - 10 genuinely distinct animated Visual Kits matching STARFISH_VIS_PALETTES:
 *     0 DUNES   1 KOI     2 RUNNER  3 VOLCANO  4 SPACE
 *     5 AURORA  6 CORAL   7 LOTUS   8 STORM    9 INK     (+10 AUTO morph)
 * - 6 randomized mascot boot splash scenes + matching Screen 2 animated stage
 * - Exact 2x2 column-first K1-K4 / K5-K8 knob strips
 */

#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

#define SF_W 480
#define SF_H 272

/* Page IDs matching starfish_mplus.py */
enum {
    PG_HOME = 0,
    PG_FX   = 1,
    PG_SEL  = 2,
    PG_ENV  = 3,
    PG_LFO  = 4,
    PG_EDIT = 5,
    PG_GLO  = 6,
    PG_ARP  = 7,
    PG_SEQ  = 8,
    PG_SAVE = 9,
    PG_LOCK = 10,
    PG_REC  = 11
};

/* Parameter snapshot passed from Python each frame (packed cleanly for ctypes) */
typedef struct {
    float t;                /* monotonic seconds */
    float peak;             /* live audio peak 0..1 */
    float boot_pct;         /* < 0 when past boot splash; 0..1 during splash */
    int32_t boot_act;       /* 0..5 mascot scene */
    int32_t page;           /* PG_* */
    int32_t sub_idx;        /* active sub-page */
    int32_t sub_count;      /* total sub-pages */
    int32_t playing;        /* 0/1 */
    int32_t cur_step;       /* 0..15 */
    int32_t sel_drum;       /* 0..7 */
    int32_t drum_kit;       /* 0..11 */
    int32_t bpm;            /* 60..200 */
    int32_t browser_open;   /* 0/1 */
    int32_t preset_idx;     /* 0..N-1 */
    int32_t preset_count;
    int32_t pat_count;
    int32_t vis_kit;        /* 0..10 (10 = AUTO) */
    int32_t vis_intens;     /* 0..100 */
    int32_t vis_hue;        /* 0..360 deg */
    int32_t vis_chaos;      /* 0..100 */
    int32_t file_active;    /* 0/1 */
    float file_pct;         /* 0..1 */
    float file_rem;         /* seconds remaining */
    int32_t hud_active;     /* 0/1 */
    /* Synth / FX visual params */
    int32_t osc_wave;       /* 0..5 */
    int32_t unison;         /* 1..5 */
    float detune;           /* 0..100 */
    float pw;               /* 0..100 */
    float f1_cut, f1_res;
    int32_t f1_type;        /* 0..3 */
    float f2_cut, f2_res;
    int32_t f2_type;        /* 0..3 */
    int32_t f_route;        /* 0..2 */
    float atk, dec, sus, rel;
    float fatk, fdec, fsus, frel;
    float lfo_rate, lfo_depth;
    float lfo2_rate, lfo2_depth;
    int32_t lfo_wave, lfo2_wave;
    float swarm, swarm_rate, glide;
    float shimmer, cloud, dly_mix, dly_time, feedback, reverb, drive;
    int32_t space_era;      /* 0..4 (PLT, HAL, CSM, ARN, FRZ) */
    int32_t sat_mode;       /* 0..3 (SFT, TUB, HRD, OFF) */
    int32_t gate_shape, gate_rate;
    float gate_depth, gate_smooth;
    float synth_lvl, prog_lvl, arp_lvl, drum_lvl;
    float k_pct[8];         /* normalized bar fill 0..1 for K1..K8 */
    float scope[128];       /* live waveform -1..1 */
    uint8_t drum_grid[128]; /* 8 * 16 steps */
    /* Pre-formatted strings */
    char preset_name[32];
    char sub_title[24];
    char boot_title[24];
    char boot_jingle[24];
    char hud_text[32];
    char k_lbl[8][16];
    char k_val[8][16];
    char browser_names[8][36];
    int32_t browser_sel;    /* 0..7 highlighted row */
    int32_t browser_start;  /* first preset index shown */
    char drum_names[8][4];
    char eng_name[12];
    char gate_name[12];
    char gate_rate_name[8];
    char vis_title[16];
    uint32_t vis_col[4];    /* 0x00RRGGBB rotated palette colors */
    /* v4 live page-animation fields (EDIT, ARP, GLO, HOME, SAVE, SEL) */
    float osc_bal, osc2_semi, spread, sub_lvl, noise_lvl, ring_mod, fm_amt, uni_pan;
    int32_t sub_wave, osc_sync;
    int32_t arp_on, arp_latch, arp_mode, arp_rate, arp_oct;
    float arp_density, arp_gate, arp_accent;
    int32_t prog_style, prog_bars;
    int32_t root, scale, voice_mode, poly;
    float rand_chaos;
    int32_t save_slot, save_action;
    int32_t midi_synth_ch, midi_drum_ch, bt_mode, out_mode;
    float gain_db, tilt, width, punch;
    float f_balance, f_keyfollow, f_env_amt, f2_env, vel_sens;
    /* v5 OG parity: themes, AT dest, 128-slot Bank X, LOCK memory, 4-track prog+arp */
    int32_t theme, at_dest;
    int32_t prog_voicing, prog_mode, prog_bar_idx, prog_sec, prog_art, prog_is_min;
    char prog_chord_name[16];
    char prog_roman[12];
    char prog_notes_str[28];
    char prog_next_chords[4][12];
    int32_t arp_latch_cnt, arp_cur_step, arp_rot_shift;
    uint8_t bank_x_used[128];
    int32_t lock_slot, lock_action, lock_quant;
    uint8_t lock_used[16];
    int32_t lock_mode, recording;
    float note_pulse, drum_pulse, last_midi;
    int32_t mem_valid, chord_mode;
    char root_name[4];
    char scale_name[12];
    /* v7: per-voice drum hit levels for animated SEQ band & smooth vis_phase */
    float drum_hits[8];
    float vis_phase;
    /* v8: dedicated MIXER overlay & FIXED VEL indicator */
    int32_t mixer_open;
    int32_t fixed_vel;
    /* v9: 4 independent LFOs + 24 target names */
    float lfo3_rate, lfo3_depth, lfo4_rate, lfo4_depth;
    int32_t lfo3_wave, lfo4_wave;
    char lfo_tgt_name[12];
    /* v10: stereo meters, 3-band audio reactivity, VOLUME/TEMPO overlays, track mutes, REC menu, bank headers */
    float peak_l, peak_r, lim_gr;
    float band_low, band_mid, band_high;
    float bpm_exact;
    float master_gain_db;
    int32_t vol_overlay, tempo_overlay;
    int32_t mute_mask;
    int32_t rec_bars, rec_sync, rec_countin, metro_on, rec_count_left, rec_cur_bar;
    char bank_hdr[32];
    char browser_banks[8][6];
    /* v12: 4-bar SEQ, drum kit name, SWING overlay, CHORD mode, LOCK chain, PB/MW, ARP idle gate */
    int32_t view_bar, play_bar, drm_loop, bar_view, auto_fill, fill_active;
    char drum_kit_name[20];
    int32_t swing_overlay;
    float swing_pct;
    char chord_last_name[16];
    int32_t chain_len, chain_pos, chain_holding, chain_active;
    uint8_t chain_slots[16];
    float pitch_bend, mod_wheel;
    int32_t arp_has_input;
    /* v13: KB/NOTES/PERFORM/STRIP/MOD_DEST/LFO tgt idx/REC auto-arm & quant */
    int32_t kb_mode, notes_mode, perform_mode, perform_fx;
    int32_t strip_mode, mod_dest, lfo_tgt_idx;
    float strip_val;
    int32_t rec_auto_arm, rec_quant;
    /* v17: Yantra SEQ, LFO matrix, SEL 3-page, vertical MIXER + VOICES, KB/CHORD visualiser,
     * Bank X only SAVE, AUTO-JAM dual-screen panorama, undo/redo counts, per-track FX sends */
    uint8_t active_notes[16];
    int32_t active_note_count;
    int32_t lfo_tgt_all[4];
    int32_t mixer_sub;          /* 0=MIX+SEND, 1=ARP/PROG VOICES */
    float synth_fx_send, arp_fx_send, prog_fx_send;
    int32_t arp_voice, prog_voice;
    float arp_cutoff, arp_decay, prog_cutoff, prog_decay;
    int32_t save_bank_x_only;
    int32_t autojam_mode;       /* 0/1 */
    int32_t autojam_scene;      /* 0..15 */
    int32_t autojam_phase;      /* 0=AMBIENT 1=BUILD 2=PEAK 3=DROP */
    float autojam_energy, autojam_density, autojam_evolve, autojam_space;
    float autojam_harmony, autojam_movement, autojam_glitch, autojam_vis;
    float autojam_bar_prog;     /* 0..1 */
    int32_t undo_depth, redo_depth;
    int32_t strip_touch_active; /* 0/1 show bottom strip overlay only while actively touching */
    /* v18: per-track FX target, independent ARP/PROG preset names, Auto-Jam dashboard/stems */
    int32_t fx_target;          /* 0=SYNTH 1=ARP 2=PROG */
    char arp_preset_name[24];
    char prog_preset_name[24];
    int32_t autojam_drums_pct;  /* 0..100 (0 = pure ambient, NO drums) */
    float autojam_stems[4];     /* CHORD, ARP, MELODY, DRUMS live 0..1 */
    char autojam_key_info[32];  /* e.g. "C MIN | 03 ANJUNA | Fm7" */
    /* v16/v17: Save overwrite confirmation + standalone IDEAS (32 parts, 4 lanes, arm-REC) + MIDI LEDs */
    int32_t save_confirm;
    int32_t ideas_mode;
    int32_t ideas_sel_part;
    int32_t ideas_play_part;
    int32_t ideas_play_mode;
    int32_t ideas_cfg_row;
    int32_t ideas_drums_on;
    int32_t ideas_total_bars;
    int32_t ideas_chain_len;
    int32_t ideas_chain_pos;
    int32_t ideas_part_bars[32];
    uint8_t ideas_part_used[32];
    uint8_t ideas_part_type[32];
    uint8_t ideas_chain[32];
    float ideas_prog;
    float ideas_song_prog;
    int32_t ideas_cur_bar;
    int32_t ideas_cur_beat;
    int32_t ideas_evt_count;
    uint8_t ideas_roll_x[48];
    uint8_t ideas_roll_y[48];
    int32_t ideas_roll_cnt;
    int32_t ideas_quant;
    int32_t ideas_rec_knobs;
    int32_t ideas_part_events[32];
    /* v17: MIDI IN/OUT activity LEDs + IDEAS arm-first REC, 32-part Bank A/B & 4-lane overdub */
    float midi_in_pulse;
    float midi_out_pulse;
    int32_t ideas_rec_armed;
    int32_t ideas_part_bank;
    int32_t ideas_active_lane;
    int32_t ideas_lane_counts[4];
    uint8_t ideas_roll_lane[48];
    /* v18: IDEAS erase confirm toast + per-part instrument preset name */
    int32_t ideas_erase_confirm;
    int32_t ideas_erase_sel;
    char ideas_part_preset[20];
    /* v19: IDEAS 8-instrument overdub rack */
    int32_t ideas_inst_counts[8];
    uint8_t ideas_inst_mute;
    uint8_t ideas_overdub;
    uint8_t ideas_part_inst_mask[32];
    uint8_t ideas_pad0[2];
    char ideas_inst_names[8][12];
    /* v20: IDEAS EDIT mode (Button 8) + 8-knob OG M+ note editing */
    uint8_t ideas_edit_mode;      /* 0=SONG/INST knobs, 1=EDIT knobs */
    int8_t  ideas_edit_note;      /* -1=ALL notes in slot, >=0 single note index */
    int16_t ideas_edit_sel_x;     /* 0..100 highlighted note X in piano roll */
    int16_t ideas_edit_sel_y;     /* 0..100 highlighted note Y in piano roll */
    uint8_t ideas_edit_vel;       /* avg or selected note velocity 0..127 */
    uint8_t ideas_edit_len10;     /* avg or selected note duration * 10 (0..255) */
    uint8_t ideas_edit_pitch;     /* avg or selected MIDI pitch 0..127 */
    uint8_t ideas_edit_pad[3];    /* explicit 4-byte tail alignment */
    /* v21: IDEAS 8-track multi-timbral, loop/metro/solo/xpose, take KEEP/DISCARD, LOCK confirm */
    uint8_t ideas_others_mute;     /* K3: 0=PLAY others, 1=MUTE others (solo current track) */
    uint8_t ideas_loop_on;         /* K5: 1=LOOP ON, 0=STOP after bar len */
    uint8_t ideas_metro_on;        /* K6: 1=METRO ON, 0=OFF */
    int8_t  ideas_xpose;           /* K8: -12..+12 ST transpose for active track */
    uint8_t ideas_take_confirm;    /* 1=KEEP/DISCARD modal open after recording take */
    uint8_t ideas_take_sel;        /* 0=KEEP, 1=DISCARD */
    uint8_t ideas_take_notes;      /* count of new notes captured in this take */
    uint8_t ideas_track_pan;       /* 0..100 (50=center) for Edit K8 */
    uint8_t ideas_track_vol;       /* 0..100 for Edit K7 */
    uint8_t ideas_track_res;       /* 0..100 for Edit K6 */
    uint16_t ideas_track_cut;      /* Hz 40..12500 for Edit K5 */
    int8_t  lock_save_arm;         /* -1=none, 0..15=slot awaiting 2nd click to overwrite */
    uint8_t ideas_pad2[3];         /* explicit 4-byte tail alignment */
    /* v22: Standalone SAMPLE mode (SAMPLING / GROUP G) */
    uint8_t sample_mode;           /* 1=SAMPLE mode active */
    uint8_t sample_drums_on;       /* 1=optional GROUP D drums active */
    uint8_t sample_sub;            /* 0=PLUGIN, 1=GRANULAR, 2=RESAMPLE, 3=SAMPLE */
    uint8_t ideas_browser_open;    /* 1=4D PUSH bank/preset browser open in IDEAS mode */
    /* v23: IDEAS Shift multi-select, visual note lengths, K7 SC duck, SAMPLE plugin 16-pad browser */
    uint8_t ideas_edit_sel_a;      /* range select start index (when ideas_edit_note == -2) */
    uint8_t ideas_edit_sel_b;      /* range select end index */
    uint8_t ideas_track_sc;        /* 0..100 sidechain duck depth for Edit K7 */
    uint8_t sample_plugin_cnt;     /* 0..16 real SD plugins mapped across pads 1..16 */
    uint8_t sample_plugin_sel;     /* 0..15 active pad/plugin index */
    uint8_t v23_pad[3];            /* explicit 4-byte alignment */
    uint8_t ideas_roll_len10[48];  /* duration * 10 (1..255) for real-time gate bar widths */
    uint8_t ideas_roll_sel[48];    /* 1=selected in Edit Mode (single, Shift-range, or ALL) */
    char    sample_plugin_names[16][16];
    char    sample_scan_path[48];
    /* v24: IDEAS mini-lanes, Part Summary + OG keyboard, SAMPLE Elektron seq & nested Samples/, Galaxy screensaver */
    uint8_t ideas_inst_lane_dots[8][16];  /* 0..3 density per 1/16 slice across part length */
    char    ideas_part_names[32][12];     /* custom part names (empty = use type name) */
    uint8_t ideas_part_edit_open;         /* SHIFT+4D PUSH Part Summary editor open */
    uint8_t ideas_part_edit_field;        /* 0=TYPE, 1=NAME, 2=BARS */
    uint8_t ideas_kb_open;                /* OG M+ on-screen keyboard overlay open */
    uint8_t ideas_kb_idx;                 /* selected key index 0..41 */
    char    ideas_kb_buf[16];             /* live keyboard edit text */
    uint8_t screensaver_on;               /* 1=render dual-screen celestial galaxy screensaver */
    uint8_t screensaver_idx;              /* GLO 5/5 IDLE TIME 0=OFF,1=30S,2=1M,3=2M,4=5M,5=10M,6=15M */
    uint8_t sample_step_lane;             /* active WAV lane 0..15 */
    uint8_t sample_step_cur;              /* live Elektron sequencer playhead 0..15 */
    uint16_t sample_step_bits[16];        /* 16-step bitmask per WAV lane (Pads 1..16) */
    uint8_t sample_folder_depth;          /* nested subfolder depth inside Samples/ */
    uint8_t sample_is_dir[16];            /* 1=subfolder entry, 0=wav file */
    uint8_t v24_pad[3];                   /* explicit 4-byte tail alignment */
    float   screensaver_t;                /* monotonic time for galaxy & rare flying objects */
    char    sample_cur_dir[32];           /* relative folder label inside Samples/ */
    char    sample_dir_entries[16][16];   /* up to 16 nested folders/wavs or loaded slot names */
    /* v25: exact Pad Mode clock sync, screensaver palette cycling, Elektron 16-slot + 8+8 virtual knobs + p-locks */
    float   autojam_sim_t;                /* authoritative Python simulation clock for ALL 16 Pad Mode scenes */
    uint8_t ss_color_mode;                /* 0..4 screensaver palette cycling every 30s */
    uint8_t sample_knob_bank;             /* 0=K1..K8, 1=K9..K16 latched via SHIFT+LOCK */
    int8_t  sample_lock_step;             /* -1=normal, 0..15=holding step pad for p-lock */
    uint8_t sample_replace_open;          /* 1=Replace/Cancel toast open on Screen 1 */
    uint8_t sample_plock_mask[16];        /* non-zero = step has p-lock(s) on active lane */
    uint8_t sample_top_sel;               /* top-bar selected item 0..4 (TEMPO/FILL/RATCHET/SWING/LEN) */
    uint8_t sample_ratchet;               /* 1..4 ratchet repeats */
    uint8_t sample_autofill;              /* 0..3 auto-fill mode */
    uint8_t sample_len;                   /* 1..16 pattern length */
    uint8_t sample_swing;                 /* 50..75% swing */
    uint8_t sample_browser_open;          /* 1=browsing Samples/ folders on Screen 1 */
    uint8_t sample_slot_loaded[16];       /* 1=WAV loaded in RAM for slot 0..15 */
    uint8_t sample_browser_cur;           /* browser list cursor 0..15 when sample_browser_open=1 */
    uint8_t sample_v25_pad[2];            /* explicit 4-byte alignment */
    float   sample_knob_disp[8];          /* live animated display value 0..1 for 8 visible virtual knobs */
    char    sample_knob_lbl[8][10];       /* active bank knob labels */
    char    sample_knob_val[8][12];       /* active bank knob formatted values */
    char    sample_pending_wav[16];       /* WAV awaiting Replace/Cancel confirmation */
} StarfishGfxState;

/* Pitch-black OLED-grade high-contrast palette for Maschine+ IPS LCD */
#define C_BG        0x000000u
#define C_CARD      0x040407u
#define C_CARD_ALT  0x0A0A12u
#define C_TRACK     0x122034u
#define C_BORDER    0x1C324Bu
#define C_WHITE     0xF8FAFCu
#define C_SEC       0x94A3B8u
#define C_CYAN      0x22D3EEu
#define C_SKY       0x38BDF8u
#define C_AMBER     0xFBBF24u
#define C_ORANGE    0xFB923Cu
#define C_PINK      0xF472B6u
#define C_PURPLE    0xC084FCu
#define C_MINT      0x34D399u
#define C_GREEN     0x4ADE80u
#define C_MAG       0xE879F9u

static uint32_t g_fb_a[SF_W * SF_H];
static uint32_t g_fb_b[SF_W * SF_H];

static const uint32_t PAGE_COLS[12] = {
    0x22D3EEu, 0xC084FCu, 0x38BDF8u, 0x34D399u, 0xFBBF24u,
    0xF472B6u, 0x7DD3FCu, 0x60A5FAu, 0xF59E0Bu, 0xFBBF24u, 0x4ADE80u, 0xEF4444u
};
static uint32_t hsv_u32(float h_deg, float s, float v) {
    while (h_deg < 0.0f) h_deg += 360.0f;
    while (h_deg >= 360.0f) h_deg -= 360.0f;
    int hi = ((int)(h_deg / 60.0f)) % 6;
    float f = (h_deg / 60.0f) - (float)hi;
    float p = v * (1.0f - s), q = v * (1.0f - f * s), tt = v * (1.0f - (1.0f - f) * s);
    float r = 0, g = 0, b = 0;
    if (hi == 0) { r = v; g = tt; b = p; }
    else if (hi == 1) { r = q; g = v; b = p; }
    else if (hi == 2) { r = p; g = v; b = tt; }
    else if (hi == 3) { r = p; g = q; b = v; }
    else if (hi == 4) { r = tt; g = p; b = v; }
    else { r = v; g = p; b = q; }
    return (((uint32_t)(r * 255.0f)) << 16) | (((uint32_t)(g * 255.0f)) << 8) | ((uint32_t)(b * 255.0f));
}
static uint32_t theme_accent_col(const StarfishGfxState *st) {
    int th = ((st->theme % 8) + 8) % 8;
    if (th == 0) return 0xE2E8F0u; /* MONOLITH */
    if (th == 1) return 0x22D3EEu; /* ABYSSAL */
    if (th == 2) return 0x34D399u; /* EMERALD */
    if (th == 3) return 0xFBBF24u; /* SOLARIS */
    if (th == 4) return 0xFB7185u; /* CORALTID */
    if (th == 5) return 0xC084FCu; /* VAPOR */
    if (th == 6) return hsv_u32(st->t * 45.0f, 0.86f, 0.96f); /* PRISM */
    return hsv_u32((float)((((uint32_t)st->root * 73u + (uint32_t)st->scale * 137u + 150u) % 360u)), 0.78f, 0.95f); /* RANDOM */
}
static uint32_t theme_bg_tint(const StarfishGfxState *st) {
    int th = ((st->theme % 8) + 8) % 8;
    if (th == 0) return 0x07090Du;
    if (th == 1) return 0x01040Au;
    if (th == 2) return 0x020A07u;
    if (th == 3) return 0x0A0601u;
    if (th == 4) return 0x0B0306u;
    if (th == 5) return 0x07020Du;
    if (th == 6) return hsv_u32(st->t * 45.0f, 0.70f, 0.06f);
    return hsv_u32((float)((((uint32_t)st->root * 73u + (uint32_t)st->scale * 137u + 150u) % 360u)), 0.65f, 0.06f);
}
static uint32_t theme_border_col(const StarfishGfxState *st) {
    uint32_t ac = theme_accent_col(st);
    uint32_t r = ((ac >> 16) & 0xFF) / 3 + 12;
    uint32_t g = ((ac >> 8) & 0xFF) / 3 + 16;
    uint32_t b = (ac & 0xFF) / 3 + 22;
    return (r << 16) | (g << 8) | b;
}
static const int TOP_TAB_PG[8] = {
    PG_HOME, PG_SEL, PG_ENV, PG_FX, PG_LFO, PG_EDIT, PG_GLO, PG_SEQ
};
static const char *PAGE_LABELS[8] = {
    "INSTRUMENT", "SEL", "ENV", "FX", "LFO", "EDIT", "GLO", "SEQ"
};
static const uint32_t DRUM_COLS[8] = {
    0xF43F5Eu, 0xFB923Cu, 0xFACC15u, 0xA3E635u,
    0x34D399u, 0x38BDF8u, 0x22D3EEu, 0xF59E0Bu
};
static const char *FILTER_SHORT[4] = { "LP", "BP", "HP", "NCH" };
static const char *ROUTE_SHORT[3]  = { "PAR", "SER", "DUAL" };
static const char *SPACE_SHORT[5]  = { "PLT", "HAL", "CSM", "ARN", "FRZ" };
static const char *GATE_SHORT[20]  = {
    "OFF", "1/16 PMP", "TRANCE 1", "TRANCE 2", "SIDECHN", "STUTTER",
    "EURO", "TRIPLET", "OFFBEAT", "GALLOP", "SYNCOP", "HLD CHOP",
    "IDM GLIT", "EUC 5/16", "EUC 7/16", "REV SWEL", "SCATTER", "DUB CHOP",
    "ACID SQ", "POLY 3:4"
};
/* v19: 20x16 trance gate shapes matching DSP GATE_PATS[20][16] */
static const uint8_t GATE_SHAPE_BARS[20][16] = {
    {100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100},
    {  0, 35, 85,100,  0, 35, 85,100,  0, 35, 85,100,  0, 35, 85,100},
    {100,  0,100,100,  0,100,100,  0,100,  0,100,100,  0,100,  0,100},
    {100,100,  0,100,  0,100,  0,100,100,  0,100,100,  0,100,100,  0},
    {  5, 40, 85,100,  5, 40, 85,100,  5, 40, 85,100,  5, 40, 85,100},
    {100,  0,  0,  0,100,  0,100,  0,100,  0,  0,  0,100,100,  0,100},
    {100,  0,100,  0,100,100,  0,100,100,  0,100,  0,100,100,  0,  0},
    {100,  0,  0,100,  0,  0,100,  0,  0,100,  0,  0,100,  0,100,  0},
    {  0,  0,100,100,  0,  0,100,100,  0,  0,100,100,  0,  0,100,100},
    {100,  0,100,  0,100,  0,  0,100,100,  0,100,  0,100,  0,  0,100},
    {  0,100,  0,100,100,  0,100,  0,  0,100,100,  0,100,  0,100,100},
    {100,100,100,  0,100,  0,100,100,100,100,  0,100,100,  0,  0,  0},
    {100,  0,100, 30,  0,100,100,  0, 40,  0,100,  0,100,100, 20,100},
    {100,  0,  0,100,  0,  0,100,  0,  0,100,  0,  0,100,  0,  0,  0},
    {100,  0,100,  0,100,  0,  0,100,  0,100,  0,100,  0,100,  0,  0},
    {  6, 18, 42, 95,  0, 20, 52,100,  8, 25, 60,100,  0, 30, 72,100},
    {100,  0,  0,  0, 70,  0,100,  0,  0, 45,  0,100,  0,  0, 85,  0},
    {  0,  0,100,  0, 55,  0, 25,  0,  0,  0,100,  0, 65,  0, 35, 15},
    {100, 20,100,  0, 85,  0,100, 40,100,  0, 70,100,  0,100, 25, 90},
    {100,  0,  0, 80,  0,100, 65,  0,  0,100,  0, 90,100,  0, 60,  0}
};

/* Compact 5x7 uppercase bitmap font (ASCII 32..95 subset) */
static const uint8_t FONT_5X7[53][7] = {
    {0x0E,0x11,0x11,0x1F,0x11,0x11,0x11}, /* A */
    {0x1E,0x11,0x11,0x1E,0x11,0x11,0x1E}, /* B */
    {0x0E,0x11,0x10,0x10,0x10,0x11,0x0E}, /* C */
    {0x1C,0x12,0x11,0x11,0x11,0x12,0x1C}, /* D */
    {0x1F,0x10,0x10,0x1E,0x10,0x10,0x1F}, /* E */
    {0x1F,0x10,0x10,0x1E,0x10,0x10,0x10}, /* F */
    {0x0E,0x11,0x10,0x17,0x11,0x11,0x0F}, /* G */
    {0x11,0x11,0x11,0x1F,0x11,0x11,0x11}, /* H */
    {0x0E,0x04,0x04,0x04,0x04,0x04,0x0E}, /* I */
    {0x07,0x02,0x02,0x02,0x12,0x12,0x0C}, /* J */
    {0x11,0x12,0x14,0x18,0x14,0x12,0x11}, /* K */
    {0x10,0x10,0x10,0x10,0x10,0x10,0x1F}, /* L */
    {0x11,0x1B,0x15,0x15,0x11,0x11,0x11}, /* M */
    {0x11,0x19,0x15,0x13,0x11,0x11,0x11}, /* N */
    {0x0E,0x11,0x11,0x11,0x11,0x11,0x0E}, /* O */
    {0x1E,0x11,0x11,0x1E,0x10,0x10,0x10}, /* P */
    {0x0E,0x11,0x11,0x11,0x15,0x12,0x0D}, /* Q */
    {0x1E,0x11,0x11,0x1E,0x14,0x12,0x11}, /* R */
    {0x0F,0x10,0x10,0x0E,0x01,0x01,0x1E}, /* S */
    {0x1F,0x04,0x04,0x04,0x04,0x04,0x04}, /* T */
    {0x11,0x11,0x11,0x11,0x11,0x11,0x0E}, /* U */
    {0x11,0x11,0x11,0x11,0x11,0x0A,0x04}, /* V */
    {0x11,0x11,0x11,0x15,0x15,0x1B,0x11}, /* W */
    {0x11,0x11,0x0A,0x04,0x0A,0x11,0x11}, /* X */
    {0x11,0x11,0x0A,0x04,0x04,0x04,0x04}, /* Y */
    {0x1F,0x01,0x02,0x04,0x08,0x10,0x1F}, /* Z */
    {0x0E,0x11,0x13,0x15,0x19,0x11,0x0E}, /* 0 */
    {0x04,0x0C,0x04,0x04,0x04,0x04,0x0E}, /* 1 */
    {0x0E,0x11,0x01,0x06,0x08,0x10,0x1F}, /* 2 */
    {0x1F,0x02,0x04,0x06,0x01,0x11,0x0E}, /* 3 */
    {0x02,0x06,0x0A,0x12,0x1F,0x02,0x02}, /* 4 */
    {0x1F,0x10,0x1E,0x01,0x01,0x11,0x0E}, /* 5 */
    {0x06,0x08,0x10,0x1E,0x11,0x11,0x0E}, /* 6 */
    {0x1F,0x01,0x02,0x04,0x08,0x08,0x08}, /* 7 */
    {0x0E,0x11,0x11,0x0E,0x11,0x11,0x0E}, /* 8 */
    {0x0E,0x11,0x11,0x0F,0x01,0x02,0x0C}, /* 9 */
    {0x00,0x04,0x04,0x00,0x04,0x04,0x00}, /* : 36 */
    {0x00,0x00,0x00,0x00,0x00,0x0C,0x0C}, /* . 37 */
    {0x00,0x00,0x00,0x1F,0x00,0x00,0x00}, /* - 38 */
    {0x00,0x04,0x04,0x1F,0x04,0x04,0x00}, /* + 39 */
    {0x01,0x01,0x02,0x04,0x08,0x10,0x10}, /* / 40 */
    {0x18,0x19,0x02,0x04,0x08,0x13,0x03}, /* % 41 */
    {0x04,0x04,0x04,0x04,0x04,0x00,0x04}, /* ! 42 */
    {0x02,0x04,0x08,0x08,0x08,0x04,0x02}, /* ( 43 */
    {0x08,0x04,0x02,0x02,0x02,0x04,0x08}, /* ) 44 */
    {0x04,0x04,0x04,0x04,0x04,0x04,0x04}, /* | 45 */
    {0x10,0x08,0x04,0x02,0x04,0x08,0x10}, /* > 46 */
    {0x0A,0x0A,0x1F,0x0A,0x1F,0x0A,0x0A}, /* # 47 */
    {0x04,0x04,0x08,0x00,0x00,0x00,0x00}, /* ' 48 */
    {0x0C,0x12,0x14,0x08,0x15,0x12,0x0D}, /* & 49 */
    {0x00,0x00,0x00,0x00,0x04,0x04,0x08}, /* , 50 */
    {0x0C,0x12,0x12,0x0C,0x00,0x00,0x00}, /* deg (^) 51 */
    {0x00,0x00,0x00,0x00,0x00,0x00,0x00}, /* space 52 */
};

static int glyph_idx(char ch) {
    if (ch >= 'a' && ch <= 'z') ch = (char)(ch - 32);
    if (ch >= 'A' && ch <= 'Z') return ch - 'A';
    if (ch >= '0' && ch <= '9') return 26 + (ch - '0');
    switch (ch) {
        case ':': return 36; case '.': return 37; case '-': return 38;
        case '+': return 39; case '/': return 40; case '%': return 41;
        case '!': return 42; case '(': return 43; case ')': return 44;
        case '|': return 45; case '>': return 46; case '#': return 47;
        case '\'': return 48; case '&': return 49; case ',': return 50;
        case '^': return 51;
        default: return 52;
    }
}

static inline float clamp01(float v) { return v < 0.0f ? 0.0f : (v > 1.0f ? 1.0f : v); }
static inline uint32_t pack_rgb(int r, int g, int b) {
    if (r < 0) r = 0; else if (r > 255) r = 255;
    if (g < 0) g = 0; else if (g > 255) g = 255;
    if (b < 0) b = 0; else if (b > 255) b = 255;
    return 0xFF000000u | ((uint32_t)r << 16) | ((uint32_t)g << 8) | (uint32_t)b;
}
static inline uint32_t lerp_col(uint32_t a, uint32_t b, float t) {
    t = clamp01(t);
    int ar = (a >> 16) & 0xFF, ag = (a >> 8) & 0xFF, ab = a & 0xFF;
    int br = (b >> 16) & 0xFF, bg = (b >> 8) & 0xFF, bb = b & 0xFF;
    return pack_rgb(
        ar + (int)((br - ar) * t),
        ag + (int)((bg - ag) * t),
        ab + (int)((bb - ab) * t)
    );
}
static inline uint32_t dim_c(uint32_t c, float f) {
    f = clamp01(f);
    return pack_rgb((int)(((c >> 16) & 0xFF) * f), (int)(((c >> 8) & 0xFF) * f), (int)((c & 0xFF) * f));
}

static inline void px_blend(uint32_t *fb, int x, int y, uint32_t col, float a) {
    if ((unsigned)x >= SF_W || (unsigned)y >= SF_H || a <= 0.004f) return;
    if (a > 1.0f) a = 1.0f;
    uint32_t *p = &fb[y * SF_W + x];
    uint32_t dst = *p;
    float inv = 1.0f - a;
    int r = (int)(((dst >> 16) & 0xFF) * inv + ((col >> 16) & 0xFF) * a);
    int g = (int)(((dst >> 8) & 0xFF) * inv + ((col >> 8) & 0xFF) * a);
    int b = (int)((dst & 0xFF) * inv + (col & 0xFF) * a);
    *p = 0xFF000000u | ((uint32_t)r << 16) | ((uint32_t)g << 8) | (uint32_t)b;
}

static inline void px_add(uint32_t *fb, int x, int y, uint32_t col, float a) {
    if ((unsigned)x >= SF_W || (unsigned)y >= SF_H || a <= 0.004f) return;
    uint32_t *p = &fb[y * SF_W + x];
    uint32_t dst = *p;
    int r = ((dst >> 16) & 0xFF) + (int)(((col >> 16) & 0xFF) * a);
    int g = ((dst >> 8) & 0xFF) + (int)(((col >> 8) & 0xFF) * a);
    int b = (dst & 0xFF) + (int)((col & 0xFF) * a);
    *p = pack_rgb(r, g, b);
}

static void fb_clear(uint32_t *fb, uint32_t col) {
    uint32_t c = 0xFF000000u | col;
    for (int i = 0; i < SF_W * SF_H; i++) fb[i] = c;
}

static void fb_rect(uint32_t *fb, int x, int y, int w, int h, uint32_t col) {
    int x0 = x < 0 ? 0 : x, y0 = y < 0 ? 0 : y;
    int x1 = x + w > SF_W ? SF_W : x + w;
    int y1 = y + h > SF_H ? SF_H : y + h;
    uint32_t c = 0xFF000000u | col;
    for (int yy = y0; yy < y1; yy++) {
        uint32_t *row = fb + yy * SF_W + x0;
        for (int xx = x0; xx < x1; xx++) *row++ = c;
    }
}

static void fb_rect_blend(uint32_t *fb, int x, int y, int w, int h, uint32_t col, float a) {
    int x0 = x < 0 ? 0 : x, y0 = y < 0 ? 0 : y;
    int x1 = x + w > SF_W ? SF_W : x + w;
    int y1 = y + h > SF_H ? SF_H : y + h;
    for (int yy = y0; yy < y1; yy++)
        for (int xx = x0; xx < x1; xx++) px_blend(fb, xx, yy, col, a);
}

static void fb_vgrad(uint32_t *fb, int x, int y, int w, int h, uint32_t top, uint32_t bot) {
    int x0 = x < 0 ? 0 : x, y0 = y < 0 ? 0 : y;
    int x1 = x + w > SF_W ? SF_W : x + w;
    int y1 = y + h > SF_H ? SF_H : y + h;
    float inv = h > 1 ? 1.0f / (float)(h - 1) : 0.0f;
    for (int yy = y0; yy < y1; yy++) {
        uint32_t c = lerp_col(top, bot, (float)(yy - y) * inv);
        uint32_t *row = fb + yy * SF_W + x0;
        for (int xx = x0; xx < x1; xx++) *row++ = c;
    }
}

static void fb_rrect(uint32_t *fb, int x, int y, int w, int h, float rad, uint32_t col, float a) {
    if (w <= 0 || h <= 0) return;
    if (rad > w * 0.5f) rad = w * 0.5f;
    if (rad > h * 0.5f) rad = h * 0.5f;
    int x0 = x < 0 ? 0 : x, y0 = y < 0 ? 0 : y;
    int x1 = x + w > SF_W ? SF_W : x + w;
    int y1 = y + h > SF_H ? SF_H : y + h;
    float cx = x + w * 0.5f, cy = y + h * 0.5f;
    float hx = w * 0.5f - rad, hy = h * 0.5f - rad;
    for (int yy = y0; yy < y1; yy++) {
        float dy = fabsf((yy + 0.5f) - cy) - hy;
        if (dy < 0.0f) dy = 0.0f;
        for (int xx = x0; xx < x1; xx++) {
            float dx = fabsf((xx + 0.5f) - cx) - hx;
            if (dx < 0.0f) dx = 0.0f;
            float d = sqrtf(dx * dx + dy * dy) - rad;
            if (d <= -0.5f) px_blend(fb, xx, yy, col, a);
            else if (d < 0.5f) px_blend(fb, xx, yy, col, a * (0.5f - d));
        }
    }
}

static void fb_rrect_border(uint32_t *fb, int x, int y, int w, int h, float rad, float thick, uint32_t col, float a) {
    if (w <= 0 || h <= 0) return;
    int x0 = x - 1 < 0 ? 0 : x - 1, y0 = y - 1 < 0 ? 0 : y - 1;
    int x1 = x + w + 1 > SF_W ? SF_W : x + w + 1;
    int y1 = y + h + 1 > SF_H ? SF_H : y + h + 1;
    float cx = x + w * 0.5f, cy = y + h * 0.5f;
    float hx = w * 0.5f - rad, hy = h * 0.5f - rad;
    for (int yy = y0; yy < y1; yy++) {
        float dy = fabsf((yy + 0.5f) - cy) - hy;
        float dyc = dy > 0.0f ? dy : 0.0f;
        for (int xx = x0; xx < x1; xx++) {
            float dx = fabsf((xx + 0.5f) - cx) - hx;
            float dxc = dx > 0.0f ? dx : 0.0f;
            float d = sqrtf(dxc * dxc + dyc * dyc) + fminf(fmaxf(dx, dy), 0.0f) - rad;
            float edge = fabsf(d) - thick * 0.5f;
            if (edge < 0.7f) px_blend(fb, xx, yy, col, a * clamp01(0.7f - edge));
        }
    }
}

static void fb_circle(uint32_t *fb, float cx, float cy, float r, uint32_t col, float a) {
    int x0 = (int)floorf(cx - r - 1.5f), x1 = (int)ceilf(cx + r + 1.5f);
    int y0 = (int)floorf(cy - r - 1.5f), y1 = (int)ceilf(cy + r + 1.5f);
    if (x0 < 0) x0 = 0;
    if (x1 >= SF_W) x1 = SF_W - 1;
    if (y0 < 0) y0 = 0;
    if (y1 >= SF_H) y1 = SF_H - 1;
    for (int yy = y0; yy <= y1; yy++) {
        float dy = (yy + 0.5f) - cy;
        for (int xx = x0; xx <= x1; xx++) {
            float dx = (xx + 0.5f) - cx;
            float d = sqrtf(dx * dx + dy * dy) - r;
            if (d <= -0.6f) px_blend(fb, xx, yy, col, a);
            else if (d < 0.6f) px_blend(fb, xx, yy, col, a * (0.6f - d) / 1.2f);
        }
    }
}

static void fb_ring(uint32_t *fb, float cx, float cy, float r, float thick, uint32_t col, float a) {
    int x0 = (int)floorf(cx - r - thick - 1.5f), x1 = (int)ceilf(cx + r + thick + 1.5f);
    int y0 = (int)floorf(cy - r - thick - 1.5f), y1 = (int)ceilf(cy + r + thick + 1.5f);
    if (x0 < 0) x0 = 0;
    if (x1 >= SF_W) x1 = SF_W - 1;
    if (y0 < 0) y0 = 0;
    if (y1 >= SF_H) y1 = SF_H - 1;
    float ht = thick * 0.5f;
    for (int yy = y0; yy <= y1; yy++) {
        float dy = (yy + 0.5f) - cy;
        for (int xx = x0; xx <= x1; xx++) {
            float dx = (xx + 0.5f) - cx;
            float d = fabsf(sqrtf(dx * dx + dy * dy) - r) - ht;
            if (d < 0.8f) px_blend(fb, xx, yy, col, a * clamp01(0.8f - d));
        }
    }
}

static void fb_glow(uint32_t *fb, float cx, float cy, float r, uint32_t col, float intensity) {
    if (r < 1.0f || intensity <= 0.005f) return;
    int x0 = (int)floorf(cx - r), x1 = (int)ceilf(cx + r);
    int y0 = (int)floorf(cy - r), y1 = (int)ceilf(cy + r);
    if (x0 < 0) x0 = 0;
    if (x1 >= SF_W) x1 = SF_W - 1;
    if (y0 < 0) y0 = 0;
    if (y1 >= SF_H) y1 = SF_H - 1;
    float inv_r = 1.0f / r;
    for (int yy = y0; yy <= y1; yy++) {
        float dy = (yy + 0.5f) - cy;
        float dy2 = dy * dy;
        for (int xx = x0; xx <= x1; xx++) {
            float dx = (xx + 0.5f) - cx;
            float d2 = dx * dx + dy2;
            if (d2 < r * r) {
                float t = 1.0f - sqrtf(d2) * inv_r;
                px_add(fb, xx, yy, col, t * t * intensity);
            }
        }
    }
}

static void fb_ellipse(uint32_t *fb, float cx, float cy, float rx, float ry, uint32_t col, float a) {
    if (rx < 1.0f || ry < 1.0f) return;
    int x0 = (int)floorf(cx - rx - 1.5f), x1 = (int)ceilf(cx + rx + 1.5f);
    int y0 = (int)floorf(cy - ry - 1.5f), y1 = (int)ceilf(cy + ry + 1.5f);
    if (x0 < 0) x0 = 0;
    if (x1 >= SF_W) x1 = SF_W - 1;
    if (y0 < 0) y0 = 0;
    if (y1 >= SF_H) y1 = SF_H - 1;
    for (int yy = y0; yy <= y1; yy++) {
        float ny = ((yy + 0.5f) - cy) / ry;
        for (int xx = x0; xx <= x1; xx++) {
            float nx = ((xx + 0.5f) - cx) / rx;
            float d = sqrtf(nx * nx + ny * ny);
            if (d <= 0.96f) px_blend(fb, xx, yy, col, a);
            else if (d < 1.06f) px_blend(fb, xx, yy, col, a * (1.06f - d) * 10.0f);
        }
    }
}

/* Smooth thick SDF anti-aliased line segment */
static void fb_line(uint32_t *fb, float x0, float y0, float x1, float y1, float thick, uint32_t col, float a) {
    float dx = x1 - x0, dy = y1 - y0;
    float len2 = dx * dx + dy * dy;
    float pad = thick + 1.5f;
    int minx = (int)floorf(fminf(x0, x1) - pad), maxx = (int)ceilf(fmaxf(x0, x1) + pad);
    int miny = (int)floorf(fminf(y0, y1) - pad), maxy = (int)ceilf(fmaxf(y0, y1) + pad);
    if (minx < 0) minx = 0;
    if (maxx >= SF_W) maxx = SF_W - 1;
    if (miny < 0) miny = 0;
    if (maxy >= SF_H) maxy = SF_H - 1;
    float ht = thick * 0.5f;
    if (len2 < 0.0001f) { fb_circle(fb, x0, y0, ht, col, a); return; }
    float inv_len2 = 1.0f / len2;
    for (int yy = miny; yy <= maxy; yy++) {
        float py = yy + 0.5f;
        for (int xx = minx; xx <= maxx; xx++) {
            float px = xx + 0.5f;
            float t = ((px - x0) * dx + (py - y0) * dy) * inv_len2;
            if (t < 0.0f) t = 0.0f; else if (t > 1.0f) t = 1.0f;
            float ex = px - (x0 + t * dx), ey = py - (y0 + t * dy);
            float d = sqrtf(ex * ex + ey * ey) - ht;
            if (d <= -0.5f) px_blend(fb, xx, yy, col, a);
            else if (d < 0.7f) px_blend(fb, xx, yy, col, a * (0.7f - d) / 1.2f);
        }
    }
}

/* Smooth anti-aliased radial arc gauge */
static void fb_arc(uint32_t *fb, float cx, float cy, float r, float thick, float a0_deg, float sweep_deg, uint32_t col, float a, float *tip_x, float *tip_y) {
    int segs = (int)(fabsf(sweep_deg) / 8.0f);
    if (segs < 8) segs = 8;
    float px = 0, py = 0;
    for (int i = 0; i <= segs; i++) {
        float ang = (a0_deg + sweep_deg * ((float)i / (float)segs)) * (float)(M_PI / 180.0);
        float nx = cx + cosf(ang) * r;
        float ny = cy + sinf(ang) * r;
        if (i > 0) fb_line(fb, px, py, nx, ny, thick, col, a);
        px = nx; py = ny;
    }
    if (tip_x) *tip_x = px;
    if (tip_y) *tip_y = py;
}

/* Smooth anti-aliased quadratic Bezier curve */
static void fb_quad(uint32_t *fb, float x0, float y0, float cx, float cy, float x1, float y1, int segs, float thick, uint32_t col, float a) {
    if (segs < 4) segs = 4;
    float px = x0, py = y0;
    for (int i = 1; i <= segs; i++) {
        float u = (float)i / (float)segs;
        float iu = 1.0f - u;
        float nx = iu * iu * x0 + 2.0f * iu * u * cx + u * u * x1;
        float ny = iu * iu * y0 + 2.0f * iu * u * cy + u * u * y1;
        fb_line(fb, px, py, nx, ny, thick, col, a);
        px = nx; py = ny;
    }
}

/* Fast filled triangle with edge coverage clamping (for koi fins, pyramids, prisms) */
static void fb_tri(uint32_t *fb, float x0, float y0, float x1, float y1, float x2, float y2, uint32_t col, float a) {
    int minx = (int)floorf(fminf(x0, fminf(x1, x2)));
    int maxx = (int)ceilf(fmaxf(x0, fmaxf(x1, x2)));
    int miny = (int)floorf(fminf(y0, fminf(y1, y2)));
    int maxy = (int)ceilf(fmaxf(y0, fmaxf(y1, y2)));
    if (minx < 0) minx = 0;
    if (maxx >= SF_W) maxx = SF_W - 1;
    if (miny < 0) miny = 0;
    if (maxy >= SF_H) maxy = SF_H - 1;
    float area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    if (fabsf(area) < 0.01f) return;
    float inv = 1.0f / area;
    for (int yy = miny; yy <= maxy; yy++) {
        float py = yy + 0.5f;
        for (int xx = minx; xx <= maxx; xx++) {
            float px = xx + 0.5f;
            float w0 = ((x1 - px) * (y2 - py) - (y1 - py) * (x2 - px)) * inv;
            float w1 = ((x2 - px) * (y0 - py) - (y2 - py) * (x0 - px)) * inv;
            float w2 = 1.0f - w0 - w1;
            if (w0 >= 0.0f && w1 >= 0.0f && w2 >= 0.0f) {
                px_blend(fb, xx, yy, col, a);
            }
        }
    }
}

/* Fast filled vertical-axis/arbitrary-angle ellipse (used for anatomical koi body/spots/petals) */
static void fb_ell_rot(uint32_t *fb, float cx, float cy, float rx, float ry, float ang, uint32_t col, float a) {
    if (rx < 0.6f || ry < 0.6f) return;
    float ca = cosf(ang), sa = sinf(ang);
    float br = fmaxf(rx, ry) + 1.5f;
    int x0 = (int)floorf(cx - br), x1 = (int)ceilf(cx + br);
    int y0 = (int)floorf(cy - br), y1 = (int)ceilf(cy + br);
    if (x0 < 0) x0 = 0;
    if (x1 >= SF_W) x1 = SF_W - 1;
    if (y0 < 0) y0 = 0;
    if (y1 >= SF_H) y1 = SF_H - 1;
    float irx = 1.0f / rx, iry = 1.0f / ry;
    for (int yy = y0; yy <= y1; yy++) {
        float dy = (yy + 0.5f) - cy;
        for (int xx = x0; xx <= x1; xx++) {
            float dx = (xx + 0.5f) - cx;
            float u = (dx * ca + dy * sa) * irx;
            float v = (-dx * sa + dy * ca) * iry;
            float d = sqrtf(u * u + v * v);
            if (d <= 0.92f) px_blend(fb, xx, yy, col, a);
            else if (d < 1.08f) px_blend(fb, xx, yy, col, a * (1.08f - d) * 6.25f);
        }
    }
}

static void fb_text(uint32_t *fb, int x, int y, const char *s, uint32_t col, int scale) {
    if (!s) return;
    if (scale < 1) scale = 1;
    int cx = x;
    uint32_t c = 0xFF000000u | col;
    for (const char *p = s; *p; p++) {
        int gi = glyph_idx(*p);
        for (int ry = 0; ry < 7; ry++) {
            uint8_t bits = FONT_5X7[gi][ry];
            for (int rx = 0; rx < 5; rx++) {
                if (bits & (0x10 >> rx)) {
                    for (int sy = 0; sy < scale; sy++) {
                        int yy = y + ry * scale + sy;
                        if ((unsigned)yy >= SF_H) continue;
                        for (int sx = 0; sx < scale; sx++) {
                            int xx = cx + rx * scale + sx;
                            if ((unsigned)xx < SF_W) fb[yy * SF_W + xx] = c;
                        }
                    }
                }
            }
        }
        cx += 6 * scale;
    }
}

static void fb_text_center(uint32_t *fb, int cx, int y, const char *s, uint32_t col, int scale) {
    int len = s ? (int)strlen(s) : 0;
    fb_text(fb, cx - (len * 6 * scale) / 2, y, s, col, scale);
}

static void fb_text_right(uint32_t *fb, int rx, int y, const char *s, uint32_t col, int scale) {
    int len = s ? (int)strlen(s) : 0;
    fb_text(fb, rx - len * 6 * scale, y, s, col, scale);
}

extern void mp_stream_submit_frame(int screen_idx, const uint32_t *xrgb);

static void blit_buf(const uint32_t *src, uint8_t *dst, uint32_t stride, int dst_x, int dst_y, int buf_len) {
    if (src == g_fb_a) mp_stream_submit_frame(0, src);
    else if (src == g_fb_b) mp_stream_submit_frame(1, src);
    if (!dst || buf_len <= 0) return;
    if (dst_x < 0) dst_x = 0;
    if (dst_y < 0) dst_y = 0;
    int fb_px_w = (int)(stride / 4);
    if (fb_px_w <= 0) fb_px_w = SF_W;
    /* Dedicated 480px-wide /dev/fb1 reporting logical fb_x=480 must reset to 0 */
    if (dst_x + SF_W > fb_px_w) dst_x = 0;
    int copy_w = SF_W;
    if (dst_x + copy_w > fb_px_w) copy_w = fb_px_w - dst_x;
    if (copy_w <= 0) return;
    size_t row_bytes = (size_t)copy_w * 4;
    for (int y = 0; y < SF_H; y++) {
        size_t off = (size_t)(dst_y + y) * stride + (size_t)dst_x * 4;
        if (off + row_bytes > (size_t)buf_len) break;
        memcpy(dst + off, src + y * SF_W, row_bytes);
    }
}

/* ==================== SHARED UI WIDGETS ==================== */

static void draw_top_tabs(uint32_t *fb, int start_idx, int active_page, uint32_t th_ac, uint32_t th_bd) {
    int bw = (SF_W - 22) / 4;
    for (int i = 0; i < 4; i++) {
        int pg_i = start_idx + i; /* 0..7 -> HOME, SEL, ENV, FX, LFO, EDIT, GLO, SEQ */
        int pg_id = TOP_TAB_PG[pg_i];
        int act = (active_page == pg_id);
        uint32_t pc = th_ac ? lerp_col(PAGE_COLS[pg_id], th_ac, act ? 0.85f : 0.65f) : PAGE_COLS[pg_id];
        uint32_t bd = th_bd ? th_bd : C_BORDER;
        int bx = 8 + i * (bw + 2);
        fb_rrect(fb, bx, 6, bw, 18, 3.0f, act ? pc : C_CARD, 1.0f);
        fb_rrect_border(fb, bx, 6, bw, 18, 3.0f, 1.0f, act ? C_WHITE : bd, act ? 0.95f : 0.78f);
        fb_text_center(fb, bx + bw / 2, 11, PAGE_LABELS[pg_i], act ? 0x040812u : pc, 1);
    }
}

static void draw_kstrip(uint32_t *fb, const StarfishGfxState *st, int start_idx, int start_num, uint32_t accent) {
    int kw = (SF_W - 20) / 2;
    /* 2x2 column-first: K1 top-left, K2 bottom-left, K3 top-right, K4 bottom-right */
    for (int i = 0; i < 4; i++) {
        int col = i / 2;
        int row = i % 2;
        int kx = 8 + col * (kw + 4);
        int ky = 204 + row * 32;
        char ktag[24];
        snprintf(ktag, sizeof(ktag), "K%d %s", start_num + i, st->k_lbl[start_idx + i]);
        fb_rrect(fb, kx, ky, kw, 28, 3.0f, C_CARD, 1.0f);
        fb_rrect_border(fb, kx, ky, kw, 28, 3.0f, 1.0f, accent, 0.42f);
        fb_text(fb, kx + 7, ky + 6, ktag, accent, 1);
        fb_text_right(fb, kx + kw - 7, ky + 6, st->k_val[start_idx + i], C_WHITE, 1);
        int tw = kw - 14;
        fb_rrect(fb, kx + 7, ky + 19, tw, 4, 2.0f, C_TRACK, 1.0f);
        float pct = clamp01(st->k_pct[start_idx + i]);
        int fw = (int)(tw * pct);
        if (fw > 2) {
            fb_rrect(fb, kx + 7, ky + 19, fw, 4, 2.0f, accent, 1.0f);
            fb_circle(fb, kx + 7 + (float)fw, ky + 21.0f, 2.5f, C_WHITE, 0.9f);
        }
    }
}

/* ==================== BOOT SPLASH (6 MASCOT SCENES) ==================== */

static void draw_boot_left(uint32_t *fb, const StarfishGfxState *st) {
    /* v20: Zero purple/magenta across all 6 tropical/ocean/golden palettes */
    static const uint32_t SKY_T[6] = { 0x062133u, 0x041C24u, 0x021426u, 0x062620u, 0x0A2538u, 0x1E140Au };
    static const uint32_t SKY_M[6] = { 0xD96B27u, 0x0E4F60u, 0x084C61u, 0x0F766Eu, 0x0284C7u, 0xB45309u };
    static const uint32_t GND[6]   = { 0x083A4Eu, 0x041E2Au, 0x031828u, 0x052822u, 0x04283Au, 0x26160Bu };
    int act = st->boot_act % 6; if (act < 0) act = 0;
    float t = st->t;
    int sh = 204;
    fb_vgrad(fb, 0, 0, SF_W, 134, SKY_T[act], SKY_M[act]);
    fb_vgrad(fb, 0, 134, SF_W, sh - 134, SKY_M[act], GND[act]);

    for (int i = 0; i < 42; i++) {
        int sx = 14 + (i * 97 + 23) % (SF_W - 28);
        int sy = 18 + (i * 53 + 11) % 162;
        float tw = 0.5f + 0.5f * sinf(t * 2.8f + i * 1.1f);
        if (act == 1 || act == 2 || act == 3) {
            float by = fmodf(sy - t * (14.0f + (i % 5) * 4.0f) + 1800.0f, (float)(sh - 20)) + 10.0f;
            fb_ring(fb, (float)sx, by, 1.8f + (i % 3), 1.0f, 0xBAE6FDu, 0.32f + tw * 0.45f);
        } else if (tw > 0.28f) {
            fb_circle(fb, (float)sx, (float)sy, (i % 4 == 0) ? 1.8f : 1.1f, act == 0 ? 0xFEF08Au : 0xE0F2FEu, tw);
        }
    }

    float cx = SF_W * 0.5f, cy = 114.0f;
    if (act == 2) {
        fb_ellipse(fb, cx, cy + 4, 122, 58, 0x0E7490u, 0.65f);
        fb_glow(fb, cx, cy, 92, 0x38BDF8u, 0.32f);
    } else if (act == 0) {
        fb_glow(fb, cx, 128, 92, 0xF59E0Bu, 0.52f);
        fb_circle(fb, cx, 128, 48, 0xFDE047u, 0.90f);
        for (int i = 0; i < 8; i++) {
            float ry = 142.0f + i * 7.5f;
            float rw = 160.0f - i * 15.0f + sinf(t * 3.0f + i) * 14.0f;
            fb_rrect(fb, (int)(cx - rw * 0.5f), (int)ry, (int)rw, 2, 1.0f, 0xFEF08Au, 0.80f - i * 0.08f);
        }
    } else if (act == 4) {
        fb_glow(fb, cx, 110, 88, 0x38BDF8u, 0.42f);
        for (int yy = 142; yy < sh; yy += 11) fb_rect(fb, 0, yy, SF_W, 1, 0x22D3EEu);
        for (int lx = -5; lx <= 5; lx++) fb_line(fb, cx + lx * 16, 138, cx + lx * 82, (float)sh, 1.0f, 0x7DD3FCu, 0.65f);
    } else {
        fb_glow(fb, cx, cy + 4, 90, 0xFBBF24u, 0.38f);
        fb_circle(fb, cx, cy + 4, 46, 0xFEF3C7u, 0.25f);
    }

    /* v20: Cute, plump, bigger, smiling Starfish mascot (NO purple!) */
    float my = cy + 2.0f + sinf(t * 2.5f) * 4.5f;
    float rot = -((float)M_PI * 0.5f) + sinf(t * 1.4f) * 0.09f;
    float breathe = 1.0f + 0.045f * sinf(t * 3.0f);
    uint32_t sf_glow = (act == 2 || act == 4) ? 0x38BDF8u : (act == 3 ? 0x2DD4BFu : 0xFB923Cu);
    uint32_t sf_rim  = (act == 2 || act == 4) ? 0x0369A1u : (act == 3 ? 0x0F766Eu : 0x9A3412u);
    uint32_t sf_body = (act == 2 || act == 4) ? 0x38BDF8u : (act == 3 ? 0x2DD4BFu : 0xFF7B4Fu);
    uint32_t sf_hi   = (act == 2 || act == 4) ? 0xBAE6FDu : (act == 3 ? 0x99F6E4u : 0xFED7AAu);
    uint32_t sf_belly= (act == 2 || act == 4) ? 0xE0F2FEu : (act == 3 ? 0xCCFBF1u : 0xFFE8CCu);
    uint32_t sf_cheek= (act == 2 || act == 4) ? 0xFCA5A5u : 0xFB7185u;

    fb_glow(fb, cx, my, 76.0f * breathe, sf_glow, 0.42f + 0.08f * sinf(t * 3.0f));

    /* Build plump soft-curved 5-arm silhouette from overlapping rounded capsules + central body */
    float r_out = 58.0f * breathe;
    float tip_x[5], tip_y[5];
    for (int i = 0; i < 5; i++) {
        float arm_a = rot + i * (2.0f * (float)M_PI / 5.0f) + sinf(t * 2.5f + i * 1.1f) * 0.035f;
        float rl = r_out * (0.98f + 0.04f * sinf(t * 3.0f + i * 0.9f));
        tip_x[i] = cx + cosf(arm_a) * rl;
        tip_y[i] = my + sinf(arm_a) * rl;
    }
    /* Soft dark-warm outer outline pass */
    fb_circle(fb, cx, my, 32.5f * breathe, sf_rim, 0.96f);
    for (int i = 0; i < 5; i++) {
        for (int k = 1; k <= 12; k++) {
            float u = (float)k / 12.0f;
            float ax = cx + (tip_x[i] - cx) * u;
            float ay = my + (tip_y[i] - my) * u;
            float rad = (24.5f * (1.0f - u * 0.60f)) * breathe;
            fb_circle(fb, ax, ay, rad + 2.8f, sf_rim, 0.96f);
        }
    }
    /* Plump bright body fill pass */
    fb_circle(fb, cx, my, 31.0f * breathe, sf_body, 1.0f);
    for (int i = 0; i < 5; i++) {
        for (int k = 1; k <= 12; k++) {
            float u = (float)k / 12.0f;
            float ax = cx + (tip_x[i] - cx) * u;
            float ay = my + (tip_y[i] - my) * u;
            float rad = (23.8f * (1.0f - u * 0.60f)) * breathe;
            fb_circle(fb, ax, ay, rad, sf_body, 1.0f);
        }
    }
    /* Soft belly highlight + tiny cute arm freckles/dots */
    fb_circle(fb, cx - 2.0f, my - 3.0f, 22.5f * breathe, sf_hi, 0.42f);
    fb_circle(fb, cx, my + 2.0f, 18.0f * breathe, sf_belly, 0.30f);
    for (int i = 0; i < 5; i++) {
        for (int k = 1; k <= 3; k++) {
            float u = 0.38f + k * 0.17f;
            float dx = cx + (tip_x[i] - cx) * u;
            float dy = my + (tip_y[i] - my) * u;
            fb_circle(fb, dx, dy, (3.2f - k * 0.6f) * breathe, sf_belly, 0.72f);
        }
    }

    /* Adorable sparkling kawaii face (blinks gently every ~3.4s) */
    float eye_y = my - 3.0f;
    float eye_dx = 10.5f * breathe;
    float blink_ph = fmodf(t, 3.4f);
    int blinking = (blink_ph > 3.18f && blink_ph < 3.34f);
    if (blinking) {
        fb_line(fb, cx - eye_dx - 4.0f, eye_y, cx - eye_dx + 4.0f, eye_y, 2.2f, 0x1E1B18u, 0.95f);
        fb_line(fb, cx + eye_dx - 4.0f, eye_y, cx + eye_dx + 4.0f, eye_y, 2.2f, 0x1E1B18u, 0.95f);
    } else {
        /* Left & right big glossy eyes */
        fb_circle(fb, cx - eye_dx, eye_y, 5.4f * breathe, 0x1E1B18u, 1.0f);
        fb_circle(fb, cx + eye_dx, eye_y, 5.4f * breathe, 0x1E1B18u, 1.0f);
        fb_circle(fb, cx - eye_dx - 1.6f, eye_y - 1.8f, 2.1f * breathe, C_WHITE, 1.0f);
        fb_circle(fb, cx + eye_dx - 1.6f, eye_y - 1.8f, 2.1f * breathe, C_WHITE, 1.0f);
        fb_circle(fb, cx - eye_dx + 1.6f, eye_y + 1.6f, 1.0f * breathe, 0xFEF9C3u, 0.9f);
        fb_circle(fb, cx + eye_dx + 1.6f, eye_y + 1.6f, 1.0f * breathe, 0xFEF9C3u, 0.9f);
    }
    /* Rosy cheeks */
    fb_ellipse(fb, cx - eye_dx - 6.8f, eye_y + 6.5f, 5.2f * breathe, 3.0f * breathe, sf_cheek, 0.65f);
    fb_ellipse(fb, cx + eye_dx + 6.8f, eye_y + 6.5f, 5.2f * breathe, 3.0f * breathe, sf_cheek, 0.65f);
    /* Cute happy smile arc */
    float sx_p = 0, sy_p = 0;
    for (int s = 0; s <= 12; s++) {
        float u = (float)s / 12.0f;
        float a = 0.25f + u * ((float)M_PI - 0.50f);
        float sx = cx + cosf(a) * (7.2f * breathe);
        float sy = my + 4.8f + sinf(a) * (4.6f * breathe);
        if (s > 0) fb_line(fb, sx_p, sy_p, sx, sy, 2.0f, 0x3B1D14u, 0.95f);
        sx_p = sx; sy_p = sy;
    }
    /* Floating joyful sparkles beside the mascot */
    for (int k = 0; k < 4; k++) {
        float ang = t * 1.1f + k * 1.57f;
        float fx = cx + cosf(ang) * (68.0f + sinf(t * 2.0f + k) * 6.0f);
        float fy = my + sinf(ang * 1.3f) * 34.0f;
        fb_circle(fb, fx, fy, 2.2f, (k & 1) ? 0xFEF08Au : 0xBAE6FDu, 0.78f);
    }

    fb_rrect(fb, (int)cx - 68, 8, 136, 22, 4.0f, 0x040812u, 0.92f);
    fb_rrect_border(fb, (int)cx - 68, 8, 136, 22, 4.0f, 1.0f, C_CYAN, 0.95f);
    fb_text_center(fb, (int)cx, 12, "STARFISH", C_WHITE, 2);

    fb_rect(fb, 0, sh, SF_W, SF_H - sh, C_BG);
    fb_rect(fb, 0, sh, SF_W, 2, C_CYAN);
    char foot[64];
    snprintf(foot, sizeof(foot), "STARFISH | %s", st->boot_title);
    fb_text_center(fb, SF_W / 2, sh + 11, foot, C_SKY, 1);
    char sub[80];
    snprintf(sub, sizeof(sub), "%s | %s", st->boot_jingle, st->preset_name);
    fb_text_center(fb, SF_W / 2, sh + 25, sub, C_SEC, 1);
    int bx = 56, bw = SF_W - 112;
    fb_rrect(fb, bx, sh + 44, bw, 10, 4.0f, C_TRACK, 1.0f);
    int pw = (int)(bw * clamp01(st->boot_pct));
    if (pw > 4) {
        fb_rrect(fb, bx, sh + 44, pw, 10, 4.0f, 0x06B6D4u, 1.0f);
        fb_rrect(fb, bx + 2, sh + 45, pw - 4, 3, 1.5f, 0xA5F3FCu, 0.9f);
        fb_glow(fb, (float)(bx + pw), sh + 49.0f, 14.0f, C_CYAN, 0.75f);
    }
}

static void draw_boot_right(uint32_t *fb, const StarfishGfxState *st) {
    float t = st->t;
    fb_vgrad(fb, 0, 0, SF_W, SF_H, 0x020612u, 0x061A30u);
    /* Always render Screen 2's 4 top button tabs (EDIT | GLO | ARP | SEQ) from frame 1 */
    draw_top_tabs(fb, 4, st->page, 0, 0);
    float cx = SF_W * 0.5f, cy = 128.0f;
    float p = sinf(t * 3.0f) * 4.5f;
    fb_glow(fb, cx, cy, 88.0f + p, C_CYAN, 0.42f);
    for (int i = 0; i < 3; i++) {
        fb_ring(fb, cx, cy, 30.0f + i * 21.0f + p * (0.4f + i * 0.2f), 2.0f - i * 0.4f, i == 0 ? 0xA5F3FCu : (i == 1 ? C_CYAN : 0x0E7490u), 0.9f - i * 0.2f);
    }
    for (int i = 0; i < 12; i++) {
        float ang = t * 0.8f + i * (float)(2.0 * M_PI / 12.0);
        float rx = cx + cosf(ang) * 72.0f, ry = cy + sinf(ang) * 72.0f;
        fb_circle(fb, rx, ry, 2.4f, i % 2 ? C_SKY : C_WHITE, 0.85f);
    }
    fb_text_center(fb, SF_W / 2, 34, "SYNTH STAGE", C_WHITE, 2);
    char info[64];
    snprintf(info, sizeof(info), "%d PRESETS | %d PATTERNS | 30 VISUAL KITS", st->preset_count, st->pat_count);
    fb_text_center(fb, SF_W / 2, 214, info, C_SKY, 1);
    fb_text_center(fb, SF_W / 2, 232, "HOLD FILE 1.5S TO EXIT", C_AMBER, 1);
}

/* ==================== LFO LIVE VISUAL MODULATION (ZERO ABI CHANGE) ==================== */

static float gfx_lfo_wave_eval(int sh, float cyc) {
    float cyc01 = cyc - floorf(cyc);
    int s = ((sh % 6) + 6) % 6;
    if (s == 1) return cyc01 < 0.25f ? cyc01 * 4.0f : (cyc01 < 0.75f ? 2.0f - cyc01 * 4.0f : cyc01 * 4.0f - 4.0f);
    if (s == 2) return 2.0f * cyc01 - 1.0f;
    if (s == 3) return cyc01 < 0.5f ? 1.0f : -1.0f;
    if (s == 4) return 1.0f - 2.0f * cyc01;
    if (s == 5) {
        int step = (int)floorf(cyc * 4.0f);
        float h = sinf((float)step * 12.9898f + 78.233f) * 43758.5453f;
        return (h - floorf(h)) * 2.0f - 1.0f;
    }
    return sinf(cyc * 6.2831853f);
}

static float gfx_lfo_mod(const StarfishGfxState *st, int target_id) {
    const int shs[4] = { st->lfo_wave, st->lfo2_wave, st->lfo3_wave, st->lfo4_wave };
    const float rts[4] = { st->lfo_rate, st->lfo2_rate, st->lfo3_rate, st->lfo4_rate };
    const float dps[4] = { st->lfo_depth, st->lfo2_depth, st->lfo3_depth, st->lfo4_depth };
    float acc = 0.0f;
    for (int r = 0; r < 4; r++) {
        int tid = ((st->lfo_tgt_all[r] % 24) + 24) % 24;
        if (tid != target_id) continue;
        float dp = clamp01(dps[r] * 0.01f);
        if (dp <= 0.005f) continue;
        float hz = fmaxf(0.08f, fminf(12.0f, rts[r] * 0.55f));
        acc += gfx_lfo_wave_eval(shs[r], st->t * hz) * dp;
    }
    return fmaxf(-1.0f, fminf(1.0f, acc));
}

static int gfx_lfo_has_target(const StarfishGfxState *st, int target_id) {
    const float dps[4] = { st->lfo_depth, st->lfo2_depth, st->lfo3_depth, st->lfo4_depth };
    for (int r = 0; r < 4; r++) {
        int tid = ((st->lfo_tgt_all[r] % 24) + 24) % 24;
        if (tid == target_id && dps[r] > 0.5f) return 1;
    }
    return 0;
}

/* ==================== LEFT SCREEN PAGES ==================== */

static void draw_fx_cards_og(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph, int sub) {
    /* v19: 4-page FX grouped cleanly: 0=DELAY, 1=REVERB, 2=TONE & MOD, 3=TRANCE GATE */
    static const char *const LBL_DLY[4] = { "DLY SND", "TIME", "MIX", "FEEDBK" };
    static const char *const LBL_REV[4] = { "REV SND", "REVERB", "SHIMMER", "SPACE" };
    static const char *const LBL_TON[4] = { "CHORUS", "TRK DRV", "SAT", "DRIVE" };
    static const char *const TRK_LBL[3] = { "A:SYNTH", "B:ARP", "C:PROG" };
    static const uint32_t TRK_COL[3] = { C_CYAN, C_ORANGE, C_MINT };
    float t = st->t, pk = st->peak;
    int sat = st->sat_mode & 3;
    int sp = st->space_era % 5;
    int tgt = ((st->fx_target % 3) + 3) % 3;
    float dly_tm = st->dly_time;
    float dly_mx = st->dly_mix;
    float del_sec = dly_tm * 0.01f;
    if (del_sec < 0.12f) del_sec = 0.12f;
    if (del_sec > 0.85f) del_sec = 0.85f;

    /* Per-track FX target switcher header bar (matching glowing Group A/B/C button) */
    fb_text(fb, x0 + 10, y0 + 7, "FX:", C_SEC, 1);
    for (int ti = 0; ti < 3; ti++) {
        int px = x0 + 34 + ti * 68;
        int is_t = (ti == tgt);
        uint32_t tc = TRK_COL[ti];
        fb_rrect(fb, px, y0 + 4, 62, 14, 3.0f, is_t ? dim_c(tc, 0.36f) : 0x050B15u, 1.0f);
        fb_rrect_border(fb, px, y0 + 4, 62, 14, 3.0f, is_t ? 1.5f : 0.8f, is_t ? tc : 0x1E293Bu, 0.96f);
        fb_text_center(fb, px + 31, y0 + 7, TRK_LBL[ti], is_t ? C_WHITE : C_SEC, 1);
    }
    fb_text_right(fb, x0 + pw - 10, y0 + 7, "SHIFT+GRP / 4D", 0x94A3B8u, 1);

    int cw = (pw - 30) / 4;
    for (int i = 0; i < 4; i++) {
        int bx = x0 + 6 + i * (cw + 6);
        int by = y0 + 23;
        int ch = ph - 29;
        float cx = bx + cw * 0.5f;
        float cy = by + 39.0f;
        const char *lbl = (sub == 0) ? LBL_DLY[i] : (sub == 1) ? LBL_REV[i] : LBL_TON[i];
        uint32_t col = C_CYAN;
        float norm = 0.0f;
        char val_txt[16];
        snprintf(val_txt, sizeof(val_txt), "%s", st->k_val[i][0] ? st->k_val[i] : "0%");
        norm = clamp01(st->k_pct[i]);

        int lfo_tid = -1;
        if (sub == 0) {
            /* DELAY page: DLY SND (per-track), DLY TIME, DLY MIX, DLY FB */
            col = (i == 0) ? TRK_COL[tgt] : (i == 1) ? C_CYAN : (i == 2) ? C_AMBER : C_GREEN;
            if (i == 0) lbl = (tgt == 0) ? "A:DLY" : (tgt == 1 ? "B:DLY" : "C:DLY");
            else if (i == 1) lfo_tid = 20;
            else if (i == 2) lfo_tid = 8;
        } else if (sub == 1) {
            /* REVERB page: REV SND (per-track), REVERB, SHIMMER, SPACE */
            col = (i == 0) ? TRK_COL[tgt] : (i == 1) ? C_CYAN : (i == 2) ? C_MINT : C_GREEN;
            if (i == 0) lbl = (tgt == 0) ? "A:REV" : (tgt == 1 ? "B:REV" : "C:REV");
            else if (i == 1) lfo_tid = 8;
            else if (i == 2) lfo_tid = 14;
            else if (i == 3) { norm = 0.2f + sp * 0.2f; lbl = SPACE_SHORT[sp]; snprintf(val_txt, sizeof(val_txt), "SPACE"); }
        } else {
            /* TONE & MOD page: CHORUS, TRK DRV (per-track), SAT MODE, DRIVE */
            col = (i == 0) ? C_GREEN : (i == 1) ? TRK_COL[tgt] : (i == 2) ? C_ORANGE : C_AMBER;
            if (i == 0) lfo_tid = 22;
            else if (i == 1) { lbl = (tgt == 0) ? "A:DRV" : (tgt == 1 ? "B:DRV" : "C:DRV"); lfo_tid = 9; }
            else if (i == 2) {
                static const char *const SAT_LBL[4] = { "SOFT", "TUBE", "HARD", "OFF" };
                lbl = SAT_LBL[sat];
                norm = (sat == 3) ? 0.0f : (0.35f + sat * 0.3f);
                snprintf(val_txt, sizeof(val_txt), "SAT MODE");
            } else lfo_tid = 9;
        }
        int lfo_on = (lfo_tid >= 0) && gfx_lfo_has_target(st, lfo_tid);
        float base_norm = norm;
        if (lfo_on) norm = clamp01(norm + gfx_lfo_mod(st, lfo_tid) * 0.38f);

        int active = (norm > 0.02f || lfo_on);
        uint32_t ink = active ? col : 0x475569u;
        uint32_t dim_ink = active ? dim_c(col, 0.48f) : 0x1E293Bu;

        fb_rrect(fb, bx, by, cw, ch, 5.0f, 0x070E1Bu, 1.0f);
        fb_rrect_border(fb, bx, by, cw, ch, 5.0f, 1.2f, active ? dim_c(col, 0.72f) : C_BORDER, 1.0f);
        if (active) fb_glow(fb, cx, cy, 22.0f + pk * 7.0f, col, 0.14f + norm * 0.16f);

        if (sub == 0) {
            if (i == 0 || i == 1) {
                /* Staggered echo trail diamonds synced to delay time */
                float ping = (dly_mx > 2.0f || norm > 0.05f) ? (0.5f + 0.5f * cosf((t / del_sec) * (float)M_PI)) : 0.0f;
                for (int k = 0; k < 3; k++) {
                    float ox = (k - 1) * 16.5f;
                    float dr = (k == 0) ? 11.0f : (k == 1) ? 8.5f : 6.5f;
                    uint32_t dc = (k == 0) ? ink : (k == 1) ? (ping > 0.65f ? C_WHITE : ink) : (ping > 0.45f ? ink : dim_ink);
                    float dx = cx + ox, dy = cy - 1.0f;
                    fb_line(fb, dx, dy - dr, dx + dr, dy, 2.0f, dc, 1.0f);
                    fb_line(fb, dx + dr, dy, dx, dy + dr, 2.0f, dc, 1.0f);
                    fb_line(fb, dx, dy + dr, dx - dr, dy, 2.0f, dc, 1.0f);
                    fb_line(fb, dx - dr, dy, dx, dy - dr, 2.0f, dc, 1.0f);
                }
            } else if (i == 2) {
                /* DMX: Twin energy beam splitter */
                float wet_len = 8.0f + norm * 36.0f;
                float px = (active && wet_len > 6.0f) ? fmodf(t * 32.0f, wet_len) : 0.0f;
                fb_line(fb, cx - 22, cy - 9, cx + 12, cy - 9, 2.0f, 0x334155u, 1.0f);
                fb_rrect(fb, (int)(cx - 22), (int)(cy + 2), 44, 7, 3.0f, dim_ink, 1.0f);
                fb_rrect(fb, (int)(cx - 22), (int)(cy + 2), (int)wet_len, 7, 3.0f, ink, 1.0f);
                if (active) {
                    fb_rrect(fb, (int)(cx - 22 + px), (int)(cy - 1), 4, 11, 1.5f, C_WHITE, 1.0f);
                }
            } else {
                /* DFB: Spiral portal vortex arcs */
                int pips = active ? (1 + (int)(norm * 2.5f)) : 0;
                fb_arc(fb, cx, cy - 1, 19.0f, 2.0f, 18.0f, 168.0f, dim_ink, 1.0f, NULL, NULL);
                fb_arc(fb, cx, cy - 1, 19.0f, 2.2f, 198.0f, 168.0f, ink, 1.0f, NULL, NULL);
                fb_arc(fb, cx, cy - 1, 9.5f, 2.0f, 46.0f, 290.0f, ink, 1.0f, NULL, NULL);
                for (int k = 0; k < pips; k++) {
                    float ang = t * 1.7f - k * 1.2f;
                    fb_circle(fb, cx + cosf(ang) * 19.0f, (cy - 1) + sinf(ang) * 19.0f, k == 0 ? 3.0f : 2.0f, k == 0 ? C_WHITE : ink, 1.0f);
                }
            }
        } else if (sub == 1) {
            if (i == 0 || i == 1) {
                /* Reverb aura orb + rising ember wisps */
                float b = active ? (1.0f + sinf(t * 1.1f)) * 2.2f : 0.0f;
                fb_ring(fb, cx, cy, 19.0f + b, 1.6f, dim_ink, 1.0f);
                fb_ring(fb, cx, cy, 10.5f, 2.2f, ink, 1.0f);
                if (active) {
                    float rise = fmodf(t * 10.0f, 16.0f);
                    fb_circle(fb, cx - 11, cy - 5 - rise * 1.1f, 2.2f, C_AMBER, 1.0f);
                    fb_circle(fb, cx + 9, cy - 2 - fmodf(rise + 8.0f, 16.0f) * 1.1f, 2.0f, C_CYAN, 1.0f);
                    fb_circle(fb, cx, cy, 3.0f + pk * 3.0f, C_WHITE, 1.0f);
                }
            } else if (i == 2) {
                /* Shimmer +12st crystal rays */
                float ly = active ? fmodf(t * 7.5f, 11.0f) * (0.4f + norm * 0.6f) : 0.0f;
                fb_line(fb, cx - 22, cy + 10, cx + 22, cy + 10, 1.6f, dim_ink, 1.0f);
                fb_line(fb, cx, cy + 14, cx, cy - 20, 1.6f, dim_ink, 1.0f);
                float dy = cy + 4.0f - ly;
                fb_line(fb, cx, dy - 10, cx + 9, dy, 2.2f, ink, 1.0f);
                fb_line(fb, cx + 9, dy, cx, dy + 10, 2.2f, ink, 1.0f);
                fb_line(fb, cx, dy + 10, cx - 9, dy, 2.2f, ink, 1.0f);
                fb_line(fb, cx - 9, dy, cx, dy - 10, 2.2f, ink, 1.0f);
            } else {
                /* SPACE Era emblem */
                if (sp == 0) {
                    float r = 3.2f * sinf(t * 2.2f);
                    fb_rrect_border(fb, (int)(cx - 21), (int)(cy - 12), 42, 23, 3.0f, 1.6f, dim_ink, 1.0f);
                    fb_line(fb, cx - 15, cy - 1 + r, cx + 15, cy - 1 - r, 2.4f, ink, 1.0f);
                } else if (sp == 1) {
                    fb_arc(fb, cx, cy + 1, 20.0f, 2.0f, 180.0f, 180.0f, dim_ink, 1.0f, NULL, NULL);
                    fb_arc(fb, cx, cy + 3, 10.5f, 2.2f, 180.0f, 180.0f, ink, 1.0f, NULL, NULL);
                } else if (sp == 2) {
                    float rot = t * 1.1f;
                    fb_ring(fb, cx, cy, 19.0f, 1.8f, dim_ink, 1.0f);
                    fb_ring(fb, cx, cy, 8.5f, 2.2f, ink, 1.0f);
                    fb_circle(fb, cx + cosf(rot) * 20.0f, cy + sinf(rot) * 8.5f, 2.8f, C_WHITE, 1.0f);
                } else if (sp == 3) {
                    fb_arc(fb, cx - 12, cy, 22.0f, 2.0f, -45.0f, 90.0f, dim_ink, 1.0f, NULL, NULL);
                    fb_arc(fb, cx - 12, cy, 13.0f, 2.2f, -45.0f, 90.0f, ink, 1.0f, NULL, NULL);
                    fb_circle(fb, cx - 12, cy, 3.6f, C_WHITE, 1.0f);
                } else {
                    fb_line(fb, cx - 18, cy, cx + 18, cy, 2.0f, ink, 1.0f);
                    fb_line(fb, cx, cy - 18, cx, cy + 18, 2.0f, ink, 1.0f);
                    fb_line(fb, cx - 13, cy - 13, cx + 13, cy + 13, 1.8f, ink, 1.0f);
                    fb_line(fb, cx - 13, cy + 13, cx + 13, cy - 13, 1.8f, ink, 1.0f);
                }
            }
        } else {
            if (i == 0) {
                /* Chorus twin quadrature arcs */
                float ph1 = active ? sinf(t * 2.1f) * (3.0f + norm * 7.0f) : 0.0f;
                float ph2 = active ? cosf(t * 2.1f) * (3.0f + norm * 7.0f) : 0.0f;
                fb_ring(fb, cx - 10.0f + ph1 * 0.6f, cy, 12.0f, 2.0f, ink, 0.92f);
                fb_ring(fb, cx + 10.0f + ph2 * 0.6f, cy, 12.0f, 2.0f, dim_ink, 0.92f);
                fb_circle(fb, cx, cy, 3.0f + norm * 2.5f, active ? C_WHITE : dim_ink, 0.95f);
            } else {
                /* Drive / Saturation flame core */
                float sway = (active && !(i == 2 && sat == 3)) ? sinf(t * 2.6f) * 2.2f : 0.0f;
                if (i == 2 && sat == 3) {
                    fb_ring(fb, cx, cy, 11.0f, 1.8f, 0x334155u, 1.0f);
                    fb_circle(fb, cx, cy, 2.5f, 0x475569u, 1.0f);
                } else {
                    float h = 16.0f + norm * 18.0f;
                    fb_quad(fb, cx, cy + 15, cx - 16, cy + 7, cx + sway, cy + 15 - h, 12, 2.2f, ink, 1.0f);
                    fb_quad(fb, cx, cy + 15, cx + 16, cy + 7, cx + sway, cy + 15 - h, 12, 2.2f, ink, 1.0f);
                    if (active) fb_circle(fb, cx + sway * 0.5f, cy + 5, 3.2f, C_WHITE, 1.0f);
                }
            }
        }

        fb_text_center(fb, bx + cw / 2, by + 73, lbl, active ? C_WHITE : C_SEC, 1);
        fb_text_center(fb, bx + cw / 2, by + 86, val_txt, active ? col : 0x475569u, 1);
        int bw = cw - 16;
        fb_rrect(fb, bx + 8, by + ch - 11, bw, 5, 2.0f, C_TRACK, 1.0f);
        if ((int)(bw * base_norm) > 1) fb_rrect(fb, bx + 8, by + ch - 11, (int)(bw * base_norm), 5, 2.0f, ink, 1.0f);
        if (lfo_on) {
            int mx = bx + 8 + (int)(bw * norm);
            fb_rect(fb, mx - 1, by + ch - 13, 3, 9, C_MINT);
            fb_glow(fb, (float)mx, (float)(by + ch - 9), 7.0f, C_MINT, 0.72f);
            fb_circle(fb, bx + cw - 9, by + 9, 2.4f, C_MINT, 0.95f);
        }
    }
}

static void draw_fx_rack(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    draw_fx_cards_og(fb, st, x0, y0, pw, ph, 0);
}

static void draw_delay_sat(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    draw_fx_cards_og(fb, st, x0, y0, pw, ph, 1);
}

static void draw_fx_tone(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    draw_fx_cards_og(fb, st, x0, y0, pw, ph, 2);
}

static void draw_trance_gate(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    /* v19: 20 shapes & 8 rates synced to DSP GATE_PATS[20][16] & GATE_MULT[8] */
    static const float RATE_SPB[8] = { 0.5f, 1.0f, 1.333333f, 2.0f, 3.0f, 4.0f, 6.0f, 8.0f };
    int gs = st->gate_shape % 20;
    if (gs < 0) gs = 0;
    int is_on = (gs > 0);
    int gd_pct = (int)(st->gate_depth + 0.5f);
    int sm_pct = (int)(st->gate_smooth + 0.5f);
    float gd = clamp01(st->gate_depth * 0.01f);
    float sm = clamp01(st->gate_smooth * 0.01f);
    int gr = st->gate_rate & 7;
    float steps_per_beat = RATE_SPB[gr];
    float play_f = fmodf(st->t * (st->bpm / 60.0f) * steps_per_beat, 16.0f);
    int play_s = ((int)play_f) & 15;

    char glbl[40], grinfo[40];
    snprintf(glbl, sizeof(glbl), "GATE: %s", GATE_SHORT[gs]);
    snprintf(grinfo, sizeof(grinfo), "%s  D%d  S%d", st->gate_rate_name, gd_pct, sm_pct);
    int gate_lfo = gfx_lfo_has_target(st, 21);
    fb_rrect(fb, x0 + 8, y0 + 5, 168, 17, 3.0f, is_on ? 0x2E1038u : C_CARD_ALT, 1.0f);
    fb_text(fb, x0 + 14, y0 + 10, glbl, is_on ? 0xF5D0FEu : C_SEC, 1);
    if (gate_lfo) {
        fb_glow(fb, x0 + 190.0f, y0 + 13.0f, 8.0f, C_MINT, 0.65f);
        fb_text(fb, x0 + 184, y0 + 10, "LFO SYNC", C_MINT, 1);
    }
    fb_text_right(fb, x0 + pw - 10, y0 + 10, grinfo, is_on ? C_MAG : 0x64748Bu, 1);

    int area_x = x0 + 10;
    int area_w = pw - 20;
    int bar_top = y0 + 29;
    int bar_h = ph - 49;
    int bar_bot = bar_top + bar_h;
    int step_w = area_w / 16;
    float ptx = 0.0f, pty = 0.0f;

    for (int s = 0; s < 16; s++) {
        uint8_t raw = GATE_SHAPE_BARS[gs][s];
        float eff = is_on ? (1.0f - gd * (1.0f - (float)raw * 0.01f)) : 1.0f;
        int bh = (int)(eff * (float)bar_h + 0.5f);
        if (bh < 6) bh = 6;
        if (bh > bar_h) bh = bar_h;
        int bx = area_x + (s * area_w) / 16;
        int bw = step_w - 4;
        if (bw < 6) bw = 6;
        int by = bar_bot - bh;
        int is_cur = (is_on && s == play_s);

        uint32_t bcol;
        if (is_cur) bcol = C_WHITE;
        else if (!is_on) bcol = 0x334155u;
        else if (raw >= 70) bcol = ((s & 3) == 0) ? C_MAG : C_CYAN;
        else if (raw >= 20) bcol = C_PURPLE;
        else bcol = 0x1E293Bu;

        fb_rrect(fb, bx, bar_top, bw, bar_h, 2.5f, 0x0B1322u, 1.0f);
        fb_rrect(fb, bx, by, bw, bh, 2.5f, bcol, is_on ? 0.96f : 0.48f);
        if (is_cur) {
            fb_glow(fb, bx + bw * 0.5f, by + bh * 0.5f, 16.0f, C_CYAN, 0.35f);
            fb_rrect(fb, bx, bar_bot + 3, bw, 4, 1.5f, C_AMBER, 1.0f);
        }
        float cx = bx + bw * 0.5f, cy = (float)by;
        if (s > 0 && is_on && sm > 0.05f) {
            fb_line(fb, ptx, pty, cx, cy, 1.6f, 0xFDF4FFu, 0.28f + sm * 0.68f);
        }
        ptx = cx; pty = cy;
    }

    int phx = area_x + (int)((play_f / 16.0f) * area_w);
    if (is_on) {
        fb_rect(fb, phx, bar_top - 2, 2, bar_h + 4, 0xF8FAFCu);
    }
}

static float svf_resp(float hz, float fc, float res, int ftype) {
    if (fc < 40.0f) fc = 40.0f;
    float r = hz / fc;
    float mag;
    if (ftype == 1) mag = 1.0f / sqrtf(1.0f + powf(r - 1.0f / fmaxf(0.04f, r), 2.0f) * 2.4f);
    else if (ftype == 2) mag = (r * r) / sqrtf(1.0f + r * r * r * r);
    else if (ftype == 3) mag = fminf(1.0f, fabsf(r - 1.0f / fmaxf(0.04f, r)) * 0.9f);
    else mag = 1.0f / sqrtf(1.0f + r * r * r * r);
    float lr = logf(fmaxf(0.05f, r));
    float pk = (res / 100.0f) * 0.44f * expf(-lr * lr * 7.5f);
    return fminf(1.2f, mag + pk);
}

static void draw_dual_filter(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph, int show_mod) {
    /* v20: Full Y-axis dynamic range (0.0 at bottom floor -> peak at top) with crisp Hz & level scale */
    int plot_l = x0 + 28;
    int plot_r = x0 + pw - 8;
    int plot_w = plot_r - plot_l;
    int top = y0 + 20;
    int bot = y0 + ph - 14;
    int span = bot - top;

    /* Vertical log-Hz grid + labels (40, 250, 1K, 4K, 12K) */
    static const float HZ_MARKS[5] = { 40.0f, 250.0f, 1000.0f, 4000.0f, 12000.0f };
    static const char *const HZ_LBL[5] = { "40", "250", "1K", "4K", "12K" };
    for (int g = 0; g < 5; g++) {
        float u = logf(HZ_MARKS[g] / 40.0f) / logf(12500.0f / 40.0f);
        int gx = plot_l + (int)(u * (float)plot_w);
        fb_rect(fb, gx, top, 1, span, 0x0F1D2Eu);
        if (g == 0) fb_text(fb, gx, bot + 3, HZ_LBL[g], 0x475569u, 1);
        else if (g == 4) fb_text_right(fb, gx, bot + 3, HZ_LBL[g], 0x475569u, 1);
        else fb_text_center(fb, gx, bot + 3, HZ_LBL[g], 0x475569u, 1);
    }
    /* Horizontal Y-axis amplitude lines from 100% down to true 0 floor */
    fb_rect(fb, plot_l, top, plot_w, 1, 0x132438u);
    fb_rect(fb, plot_l, top + span / 3, plot_w, 1, 0x0C1A2Au);
    fb_rect(fb, plot_l, top + (span * 2) / 3, plot_w, 1, 0x0C1A2Au);
    fb_rect(fb, plot_l, bot, plot_w, 1, 0x1E3A54u);
    fb_text_right(fb, plot_l - 4, top - 2, "PK", 0x475569u, 1);
    fb_text_right(fb, plot_l - 4, top + span / 2 - 3, "50", 0x475569u, 1);
    fb_text_right(fb, plot_l - 4, bot - 5, " 0", 0x64748Bu, 1);

    float np = clamp01(st->note_pulse);
    float pk = clamp01(st->peak);
    float lfo_c1 = gfx_lfo_mod(st, 0), lfo_c2 = gfx_lfo_mod(st, 1);
    float lfo_r1 = gfx_lfo_mod(st, 7), lfo_r2 = gfx_lfo_mod(st, 19);
    int has_lfo_f1 = gfx_lfo_has_target(st, 0) || gfx_lfo_has_target(st, 7);
    int has_lfo_f2 = gfx_lfo_has_target(st, 1) || gfx_lfo_has_target(st, 19);
    float env_breathe = np * (fabsf(st->f_env_amt) * 0.012f + 0.18f);
    float cut1_eff = fmaxf(40.0f, fminf(12500.0f, st->f1_cut * powf(2.0f, env_breathe * 1.6f + lfo_c1 * 1.85f)));
    float cut2_eff = fmaxf(40.0f, fminf(12500.0f, st->f2_cut * powf(2.0f, lfo_c2 * 1.85f)));
    float res1_eff = fmaxf(0.0f, fminf(100.0f, st->f1_res + np * 10.0f + lfo_r1 * 42.0f));
    float res2_eff = fmaxf(0.0f, fminf(100.0f, st->f2_res + lfo_r2 * 42.0f));
    float pk_pulse = 0.80f + 0.20f * sinf(st->t * 2.8f) + np * 0.50f + pk * 0.40f;
    float px = 0, py = 0, pkx = (float)plot_l, pky = (float)bot;
    int n = 128;
    for (int i = 0; i < n; i++) {
        float u = (float)i / (float)(n - 1);
        float xx = plot_l + plot_w * u;
        float hz = 40.0f * powf(12500.0f / 40.0f, u);
        /* Map response across FULL Y-axis (0.0 -> bot floor, 1.15 peak -> top) */
        float resp = svf_resp(hz, cut1_eff, res1_eff, st->f1_type & 3);
        float norm_y = clamp01(resp / 1.15f);
        float yy = (float)bot - norm_y * (float)(span - 2);
        if (yy < pky) { pkx = xx; pky = yy; }
        int top_y = (int)yy;
        if (top_y < bot) {
            fb_rect_blend(fb, (int)xx, top_y, 4, bot - top_y, has_lfo_f1 ? 0x065F46u : 0x064E63u, 0.30f + pk * 0.28f);
        }
        if (i > 0) fb_line(fb, px, py, xx, yy, 2.3f + pk * 0.8f, has_lfo_f1 ? lerp_col(C_CYAN, C_MINT, 0.35f) : C_CYAN, 1.0f);
        px = xx; py = yy;
    }
    /* F2 dashed smooth curve across full Y-axis */
    for (int i = 0; i < n; i++) {
        float u = (float)i / (float)(n - 1);
        float xx = plot_l + plot_w * u;
        float hz = 40.0f * powf(12500.0f / 40.0f, u);
        float resp = svf_resp(hz, cut2_eff, res2_eff, st->f2_type & 3);
        float yy = (float)bot - clamp01(resp / 1.15f) * (float)(span - 2);
        if (i > 0 && (i % 3 != 2)) fb_line(fb, px, py, xx, yy, 1.6f, has_lfo_f2 ? C_MINT : (show_mod ? C_AMBER : 0x7DD3FCu), 0.90f);
        px = xx; py = yy;
    }
    /* Live oscilloscope trace spanning full plot height (anchored symmetrically to 0 midline -> edge) */
    float sc_gain = (float)span * (0.44f + pk * 0.06f);
    float sc_mid = (float)(top + bot) * 0.5f;
    for (int i = 0; i < 127; i++) {
        float sx0 = plot_l + plot_w * (i / 127.0f);
        float sx1 = plot_l + plot_w * ((i + 1) / 127.0f);
        float sy0 = sc_mid - fmaxf(-1.0f, fminf(1.0f, st->scope[i])) * sc_gain;
        float sy1 = sc_mid - fmaxf(-1.0f, fminf(1.0f, st->scope[i + 1])) * sc_gain;
        fb_line(fb, sx0, sy0, sx1, sy1, 1.4f + pk * 0.6f, 0xECFEFFu, 0.68f + pk * 0.28f);
    }
    /* Glowing cutoff & resonance handle */
    fb_glow(fb, pkx, pky, 12.0f * pk_pulse, C_CYAN, fminf(0.95f, 0.5f + 0.35f * np + 0.25f * pk));
    fb_circle(fb, pkx, pky, 3.2f + np * 1.4f, C_WHITE, 1.0f);
    if (np > 0.08f) fb_ring(fb, pkx, pky, 6.0f + (1.0f - np) * 22.0f, 1.4f, C_CYAN, np * 0.85f);

    if (show_mod) {
        float env_norm = clamp01(fabsf(st->f_env_amt) * 0.01f);
        float sweep = sinf(st->t * 2.2f) * (env_norm * 0.25f + 0.025f);
        float mx_n = clamp01(logf(fmaxf(40.0f, st->f1_cut) / 40.0f) / logf(12500.0f / 40.0f) + sweep);
        float mx = plot_l + plot_w * mx_n;
        float my = top + span * 0.44f + sinf(st->t * 3.1f) * 3.0f;
        fb_rect_blend(fb, (int)mx - 1, top, 3, span, C_AMBER, 0.55f + 0.2f * pk_pulse);
        fb_glow(fb, mx, my, 12.0f * pk_pulse, C_AMBER, 0.6f);
        fb_circle(fb, mx, my, 2.8f, C_WHITE, 1.0f);
        char mtxt[48];
        snprintf(mtxt, sizeof(mtxt), "E1:%+d  KF:%d  VEL:%d", (int)st->f_env_amt, (int)st->f_keyfollow, (int)st->vel_sens);
        fb_text(fb, plot_l + 4, bot - 12, mtxt, C_AMBER, 1);
    }

    char lhdr[32], rhdr[32];
    snprintf(lhdr, sizeof(lhdr), "F1 %s %dHZ  R%d", FILTER_SHORT[st->f1_type & 3], (int)st->f1_cut, (int)st->f1_res);
    snprintf(rhdr, sizeof(rhdr), "F2 %s %dHZ  %s", FILTER_SHORT[st->f2_type & 3], (int)st->f2_cut, ROUTE_SHORT[st->f_route % 3]);
    fb_text(fb, x0 + 8, y0 + 6, lhdr, C_CYAN, 1);
    fb_text_right(fb, x0 + pw - 8, y0 + 6, rhdr, show_mod ? C_AMBER : 0x7DD3FCu, 1);
}

static void draw_sel_panel(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph, int sub) {
    /* v17: Cohesive 3-page SEL overhaul: 0=FILTER ARCH, 1=FILTER MOD, 2=DRIFT & GLIDE */
    float t = st->t, pk = clamp01(st->peak), np = clamp01(st->note_pulse);
    if (sub == 0) {
        /* 1/3 FILTER ARCH: Live dual-filter frequency response curve + routing badge */
        fb_text(fb, x0 + 12, y0 + 7, "FILTER ARCH  F1+F2 RESPONSE", C_CYAN, 1);
        char rt_lbl[40];
        snprintf(rt_lbl, sizeof(rt_lbl), "%s | BAL %d%%", ROUTE_SHORT[st->f_route % 3], (int)(st->f_balance + 0.5f));
        fb_text_right(fb, x0 + pw - 12, y0 + 7, rt_lbl, C_SKY, 1);

        int gx = x0 + 12, gy = y0 + 24, gw = pw - 24, gh = ph - 52;
        fb_rrect(fb, gx, gy, gw, gh, 4.0f, 0x040B16u, 1.0f);
        fb_rrect_border(fb, gx, gy, gw, gh, 4.0f, 1.0f, 0x162C46u, 0.9f);
        /* Grid */
        for (int i = 1; i < 4; i++) {
            fb_rect(fb, gx + (gw * i) / 4, gy + 2, 1, gh - 4, 0x0C1B2Eu);
            fb_rect(fb, gx + 2, gy + (gh * i) / 4, gw - 4, 1, 0x0C1B2Eu);
        }

        float lfo_c1 = gfx_lfo_mod(st, 0), lfo_c2 = gfx_lfo_mod(st, 1);
        float lfo_r1 = gfx_lfo_mod(st, 7), lfo_r2 = gfx_lfo_mod(st, 19);
        float lfo_bal = gfx_lfo_mod(st, 18);
        float c1n = clamp01(logf(fmaxf(40.0f, st->f1_cut) / 40.0f) / logf(12500.0f / 40.0f) + lfo_c1 * 0.32f);
        float c2n = clamp01(logf(fmaxf(40.0f, st->f2_cut) / 40.0f) / logf(12500.0f / 40.0f) + lfo_c2 * 0.32f);
        float r1n = clamp01(st->f1_res / 100.0f + lfo_r1 * 0.38f), r2n = clamp01(st->f2_res / 100.0f + lfo_r2 * 0.38f);
        float bal = clamp01(st->f_balance / 100.0f + lfo_bal * 0.42f);
        int base_y = gy + gh - 8;
        float prev_x = 0.0f, prev_y1 = 0.0f, prev_y2 = 0.0f, prev_yc = 0.0f;
        int n = 64;
        for (int i = 0; i <= n; i++) {
            float u = (float)i / (float)n;
            float px = gx + 4.0f + u * (gw - 8.0f);
            float d1 = u - c1n, d2 = u - c2n;
            float resp1 = 1.0f, resp2 = 1.0f;
            int t1 = st->f1_type & 3, t2 = st->f2_type & 3;
            if (t1 == 0) resp1 = 1.0f / (1.0f + expf(d1 * 18.0f)) + r1n * 0.55f * expf(-d1 * d1 * 90.0f);
            else if (t1 == 1) resp1 = (0.35f + r1n * 0.75f) * expf(-d1 * d1 * 48.0f);
            else if (t1 == 2) resp1 = 1.0f / (1.0f + expf(-d1 * 18.0f)) + r1n * 0.55f * expf(-d1 * d1 * 90.0f);
            else resp1 = 1.0f - 0.85f * expf(-d1 * d1 * 90.0f);

            if (t2 == 0) resp2 = 1.0f / (1.0f + expf(d2 * 18.0f)) + r2n * 0.55f * expf(-d2 * d2 * 90.0f);
            else if (t2 == 1) resp2 = (0.35f + r2n * 0.75f) * expf(-d2 * d2 * 48.0f);
            else if (t2 == 2) resp2 = 1.0f / (1.0f + expf(-d2 * 18.0f)) + r2n * 0.55f * expf(-d2 * d2 * 90.0f);
            else resp2 = 1.0f - 0.85f * expf(-d2 * d2 * 90.0f);

            float comb = (st->f_route % 3 == 0) ? (resp1 * (1.0f - bal * 0.6f) + resp1 * resp2 * bal * 0.9f)
                                                : (resp1 * (1.0f - bal) + resp2 * bal);
            float y1 = base_y - clamp01(resp1 * 0.76f) * (gh - 18);
            float y2 = base_y - clamp01(resp2 * 0.76f) * (gh - 18);
            float yc = base_y - clamp01(comb * 0.76f) * (gh - 18);
            if (i > 0) {
                fb_line(fb, prev_x, prev_y1, px, y1, 1.3f, C_CYAN, 0.58f);
                fb_line(fb, prev_x, prev_y2, px, y2, 1.3f, C_AMBER, 0.58f);
                fb_line(fb, prev_x, prev_yc, px, yc, 2.2f, C_WHITE, 0.92f);
            }
            if ((i & 1) == 0 && yc < base_y) {
                fb_rect_blend(fb, (int)px, (int)yc, 2, (int)(base_y - yc), lerp_col(C_CYAN, C_AMBER, bal), 0.14f + np * 0.08f);
            }
            prev_x = px; prev_y1 = y1; prev_y2 = y2; prev_yc = yc;
        }
        /* Animated cutoff beacons */
        float mx1 = gx + 4.0f + c1n * (gw - 8.0f);
        float mx2 = gx + 4.0f + c2n * (gw - 8.0f);
        fb_glow(fb, mx1, gy + gh * 0.45f, 10.0f + np * 8.0f, C_CYAN, 0.45f + np * 0.4f);
        fb_glow(fb, mx2, gy + gh * 0.45f, 10.0f + np * 8.0f, C_AMBER, 0.45f + np * 0.4f);
        fb_rect(fb, (int)mx1, gy + 4, 1, gh - 8, C_CYAN);
        fb_rect(fb, (int)mx2, gy + 4, 1, gh - 8, C_AMBER);
        /* Bottom F1/F2 frequency labels (v22: removed distracting moving dot between F1 and F2) */
        char s1[32], s2[32];
        snprintf(s1, sizeof(s1), "F1 %s %dHZ", FILTER_SHORT[st->f1_type & 3], (int)st->f1_cut);
        snprintf(s2, sizeof(s2), "F2 %s %dHZ", FILTER_SHORT[st->f2_type & 3], (int)st->f2_cut);
        fb_text(fb, gx + 4, y0 + ph - 18, s1, C_CYAN, 1);
        fb_text_right(fb, gx + gw - 4, y0 + ph - 18, s2, C_AMBER, 1);
    } else if (sub == 1) {
        /* v22 2/3 FILTER MOD: Dynamic dual F1/F2 envelope sweep curves + Velocity response curve + Keyfollow slope */
        fb_text(fb, x0 + 12, y0 + 7, "FILTER MOD  LIVE ENV / VEL / KF", C_AMBER, 1);
        fb_text_right(fb, x0 + pw - 12, y0 + 7, ROUTE_SHORT[st->f_route % 3], C_CYAN, 1);

        int ex = x0 + 12, ey = y0 + 24, ew = pw - 196, eh = ph - 48;
        fb_rrect(fb, ex, ey, ew, eh, 4.0f, 0x040B16u, 1.0f);
        fb_rrect_border(fb, ex, ey, ew, eh, 4.0f, 1.0f, 0x1E3A5Fu, 0.9f);
        int mid_y = ey + eh / 2;
        for (int gx = ex + 44; gx < ex + ew - 10; gx += 44) {
            fb_rect(fb, gx, ey + 3, 1, eh - 6, 0x0C1B2Eu);
        }
        for (int gx = ex + 6; gx < ex + ew - 6; gx += 8) {
            fb_rect(fb, gx, mid_y, 4, 1, 0x334155u);
        }
        float e1 = fmaxf(-1.0f, fminf(1.0f, st->f_env_amt / 100.0f));
        float e2 = fmaxf(-1.0f, fminf(1.0f, st->f2_env / 100.0f));
        float att = 0.08f + clamp01(st->atk / 100.0f) * 0.24f;
        float dec = 0.25f + clamp01(st->dec / 100.0f) * 0.50f;
        float amp_h = (eh * 0.42f);
        float px0 = 0.0f, p1y = (float)mid_y, p2y = (float)mid_y;
        int segs = 48;
        for (int i = 0; i <= segs; i++) {
            float u = (float)i / (float)segs;
            float env = (u < att) ? (u / att) : expf(-(u - att) * (3.2f / fmaxf(0.18f, dec)));
            float live_mod = env * (0.90f + 0.14f * np + 0.08f * sinf(t * 2.8f + u * 4.0f));
            float xx = ex + 6.0f + u * (ew - 12.0f);
            float y1 = mid_y - e1 * live_mod * amp_h;
            float y2 = mid_y - e2 * live_mod * amp_h;
            if ((i & 1) == 0) {
                int ytop = (int)fminf(y1, (float)mid_y);
                int bh = (int)fabsf(y1 - (float)mid_y);
                if (bh > 1) fb_rect_blend(fb, (int)xx, ytop, 2, bh, C_CYAN, 0.18f);
                ytop = (int)fminf(y2, (float)mid_y);
                bh = (int)fabsf(y2 - (float)mid_y);
                if (bh > 1) fb_rect_blend(fb, (int)xx, ytop, 2, bh, C_AMBER, 0.16f);
            }
            if (i > 0) {
                fb_line(fb, px0, p1y, xx, y1, 2.1f, C_CYAN, 0.95f);
                fb_line(fb, px0, p2y, xx, y2, 1.9f, C_AMBER, 0.92f);
            }
            px0 = xx; p1y = y1; p2y = y2;
        }
        /* Animated sweep beacons riding both envelope curves */
        float su = fmodf(t * 0.72f, 1.0f);
        float senv = (su < att) ? (su / att) : expf(-(su - att) * (3.2f / fmaxf(0.18f, dec)));
        float sdx = ex + 6.0f + su * (ew - 12.0f);
        float sd1y = mid_y - e1 * senv * amp_h;
        float sd2y = mid_y - e2 * senv * amp_h;
        fb_glow(fb, sdx, sd1y, 7.0f + np * 5.0f, C_CYAN, 0.85f);
        fb_circle(fb, sdx, sd1y, 2.8f, C_WHITE, 1.0f);
        fb_glow(fb, sdx, sd2y, 7.0f + np * 5.0f, C_AMBER, 0.85f);
        fb_circle(fb, sdx, sd2y, 2.6f, C_WHITE, 1.0f);
        fb_text(fb, ex + 6, ey + 4, "F1+F2 ENV SWEEP", C_SEC, 1);

        /* Velocity response curve card */
        int vx = ex + ew + 8, vy = ey, vw = 82, vh = eh;
        fb_rrect(fb, vx, vy, vw, vh, 4.0f, 0x090612u, 1.0f);
        fb_rrect_border(fb, vx, vy, vw, vh, 4.0f, 1.0f, C_PINK, 0.75f);
        fb_text_center(fb, vx + vw / 2, vy + 5, "VEL CURVE", C_PINK, 1);
        float vel_n = clamp01(st->vel_sens / 100.0f);
        float pvx = 0.0f, pvy = 0.0f;
        float exp_v = 0.35f + (1.0f - vel_n) * 1.65f;
        for (int i = 0; i <= 18; i++) {
            float u = (float)i / 18.0f;
            float crv = powf(u, exp_v);
            float xx = vx + 9.0f + u * (vw - 18.0f);
            float yy = vy + vh - 12.0f - crv * (vh - 30.0f);
            if (i > 0) fb_line(fb, pvx, pvy, xx, yy, 2.0f, C_PINK, 0.94f);
            pvx = xx; pvy = yy;
        }
        float vdot = 0.2f + 0.72f * (0.5f + 0.5f * sinf(t * 2.1f) * (0.4f + np * 0.6f));
        float vdx = vx + 9.0f + vdot * (vw - 18.0f);
        float vdy = vy + vh - 12.0f - powf(vdot, exp_v) * (vh - 30.0f);
        fb_glow(fb, vdx, vdy, 7.0f + np * 5.0f, C_PINK, 0.85f);
        fb_circle(fb, vdx, vdy, 2.7f, C_WHITE, 1.0f);

        /* Keyfollow Slope card */
        int rx = vx + vw + 8, ry = ey, rw = 78, rh = eh;
        fb_rrect(fb, rx, ry, rw, rh, 4.0f, 0x050D1Bu, 1.0f);
        fb_rrect_border(fb, rx, ry, rw, rh, 4.0f, 1.0f, C_GREEN, 0.75f);
        fb_text_center(fb, rx + rw / 2, ry + 5, "KF SLOPE", C_GREEN, 1);
        float kfn = clamp01(st->f_keyfollow / 100.0f);
        float sy0 = ry + rh * 0.60f + kfn * 22.0f;
        float sy1 = ry + rh * 0.60f - kfn * 26.0f;
        fb_line(fb, rx + 8, sy0, rx + rw - 8, sy1, 2.2f, C_GREEN, 0.95f);
        float dot_u = 0.5f + 0.44f * sinf(t * 1.9f + 0.8f);
        float dot_x = rx + 8 + dot_u * (rw - 16);
        float dot_y = sy0 + (sy1 - sy0) * dot_u;
        fb_glow(fb, dot_x, dot_y, 7.0f + pk * 5.0f, C_GREEN, 0.82f);
        fb_circle(fb, dot_x, dot_y, 2.8f, C_WHITE, 1.0f);

        /* Compact live numeric footer strip */
        char f1t[24], f2t[24], kft[20], vlt[20];
        snprintf(f1t, sizeof(f1t), "F1 ENV %+d%%", (int)st->f_env_amt);
        snprintf(f2t, sizeof(f2t), "F2 ENV %+d%%", (int)st->f2_env);
        snprintf(kft, sizeof(kft), "KF %d%%", (int)st->f_keyfollow);
        snprintf(vlt, sizeof(vlt), "VEL %d%%", (int)st->vel_sens);
        fb_text(fb, x0 + 14, y0 + ph - 17, f1t, C_CYAN, 1);
        fb_text(fb, x0 + 130, y0 + ph - 17, f2t, C_AMBER, 1);
        fb_text(fb, vx + 8, y0 + ph - 17, vlt, C_PINK, 1);
        fb_text(fb, rx + 10, y0 + ph - 17, kft, C_GREEN, 1);
    } else {
        /* 3/3 DRIFT & GLIDE (moved from LFO 5/5): Swarm drift orbs + Detune ring + Glide arc */
        char hdr[72];
        snprintf(hdr, sizeof(hdr), "DRIFT & GLIDE  SWM %d%%  DET %d  GLD %d", (int)(st->swarm + 0.5f), (int)(st->detune + 0.5f), (int)(st->glide + 0.5f));
        fb_text(fb, x0 + 12, y0 + 7, hdr, C_CYAN, 1);
        /* Left: Swarm multi-voice drift field */
        int lx = x0 + 12, ly = y0 + 25, lw = (int)(pw * 0.54f), lh = ph - 36;
        fb_rrect(fb, lx, ly, lw, lh, 4.0f, 0x040B16u, 1.0f);
        fb_rrect_border(fb, lx, ly, lw, lh, 4.0f, 1.0f, 0x164E63u, 0.9f);
        float fcx = lx + lw * 0.5f, fcy = ly + lh * 0.52f;
        float sw_n = clamp01(st->swarm / 100.0f);
        float det_n = clamp01(st->detune / 100.0f);
        float spd = 0.55f + st->swarm_rate * 0.045f;
        fb_ring(fb, fcx, fcy, 16.0f + det_n * 24.0f, 1.2f, C_CYAN, 0.45f);
        fb_ring(fb, fcx, fcy, 10.0f + sw_n * 18.0f, 1.0f, C_SKY, 0.30f);
        static const uint32_t ORB_C[5] = { C_CYAN, C_SKY, C_MINT, C_AMBER, C_WHITE };
        for (int i = 0; i < 5; i++) {
            float ang = t * spd * (0.7f + i * 0.23f) + i * 1.256f;
            float rx_o = (8.0f + det_n * 38.0f + sw_n * 24.0f) * (0.55f + 0.45f * sinf(t * spd * 1.3f + i));
            float ry_o = (6.0f + sw_n * 26.0f) * cosf(t * spd * 0.9f + i * 2.1f);
            float ox = fcx + cosf(ang) * rx_o;
            float oy = fcy + sinf(ang) * (ry_o + 12.0f);
            fb_line(fb, fcx, fcy, ox, oy, 1.0f, ORB_C[i], 0.26f);
            fb_glow(fb, ox, oy, 7.0f + np * 5.0f, ORB_C[i], 0.6f);
            fb_circle(fb, ox, oy, 3.0f + (i == 0 ? 1.2f : 0.0f), ORB_C[i], 0.95f);
        }
        fb_text(fb, lx + 6, ly + 5, "SWARM DRIFT", C_SKY, 1);
        /* Right: Live portamento glide curve */
        int gx = lx + lw + 10, gw = pw - (gx - x0) - 12;
        fb_rrect(fb, gx, ly, gw, lh, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, gx, ly, gw, lh, 4.0f, 1.0f, 0x78350Fu, 0.9f);
        fb_text(fb, gx + 8, ly + 5, "GLIDE CURVE", C_AMBER, 1);
        float gn = clamp01(st->glide / 85.0f);
        float hi_y = ly + 26.0f, lo_y = ly + lh - 14.0f;
        float tau = 0.015f + gn * 0.42f;
        float cur_y = lo_y, px = 0.0f, py = 0.0f;
        int pts = 48;
        for (int i = 0; i <= pts; i++) {
            float nx = (float)i / (float)pts;
            float ty = (nx < 0.22f || nx > 0.72f) ? lo_y : hi_y;
            float alpha = 1.0f - expf(-(1.0f / (float)pts) / tau);
            cur_y += (ty - cur_y) * alpha;
            float xx = gx + 8 + nx * (gw - 16);
            if (i > 0) fb_line(fb, px, py, xx, cur_y, 2.2f, C_AMBER, 0.96f);
            px = xx; py = cur_y;
        }
        float gu = fmodf(t * (0.9f - gn * 0.48f), 1.0f);
        float dot_y = lo_y;
        for (int i = 0; i <= (int)(gu * pts); i++) {
            float nx = (float)i / (float)pts;
            float ty = (nx < 0.22f || nx > 0.72f) ? lo_y : hi_y;
            dot_y += (ty - dot_y) * (1.0f - expf(-(1.0f / (float)pts) / tau));
        }
        float dgx = gx + 8 + gu * (gw - 16);
        fb_glow(fb, dgx, dot_y, 8.0f, C_AMBER, 0.8f);
        fb_circle(fb, dgx, dot_y, 3.0f, C_WHITE, 1.0f);
    }
}

static void draw_env_curves(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    float bot = (float)(y0 + ph - 12), top = (float)(y0 + 24);
    for (int gx = x0 + 60; gx < x0 + pw - 16; gx += 72) fb_rect(fb, gx, (int)top, 1, (int)(bot - top), 0x0F1D2Eu);
    fb_rect(fb, x0 + 8, (int)bot, pw - 16, 1, C_BORDER);

    for (int pass = 0; pass < 2; pass++) {
        float a = pass == 0 ? st->fatk : st->atk;
        float d = pass == 0 ? st->fdec : st->dec;
        float s = pass == 0 ? st->fsus : st->sus;
        float r = pass == 0 ? st->frel : st->rel;
        uint32_t col = pass == 0 ? C_AMBER : C_CYAN;
        float xs[5], ys[5];
        xs[0] = x0 + 10.0f; ys[0] = bot;
        xs[1] = xs[0] + (a / 100.0f) * (pw - 24) * 0.24f; ys[1] = top;
        xs[2] = xs[1] + 8.0f + (d / 100.0f) * (pw - 24) * 0.26f; ys[2] = bot - (s / 100.0f) * (bot - top);
        xs[3] = fmaxf(xs[2] + 22.0f, x0 + pw * 0.72f); ys[3] = ys[2];
        xs[4] = fminf(x0 + pw - 10.0f, xs[3] + 10.0f + (r / 100.0f) * (pw - 24) * 0.24f); ys[4] = bot;

        for (int seg = 0; seg < 4; seg++) {
            float dx = fmaxf(1.0f, xs[seg + 1] - xs[seg]);
            for (int xx = (int)xs[seg]; xx < (int)xs[seg + 1]; xx += 2) {
                float u = (xx - xs[seg]) / dx;
                float yy = ys[seg] + (ys[seg + 1] - ys[seg]) * u;
                if (yy < bot) fb_rect_blend(fb, xx, (int)yy, 2, (int)(bot - yy), col, pass == 0 ? 0.14f : 0.22f);
            }
            fb_line(fb, xs[seg], ys[seg], xs[seg + 1], ys[seg + 1], 2.2f, col, 1.0f);
        }
        for (int k = 1; k <= 3; k++) {
            fb_glow(fb, xs[k], ys[k], 7.0f, col, 0.55f);
            fb_circle(fb, xs[k], ys[k], 3.0f, C_WHITE, 1.0f);
        }
        if (pass == 1) {
            float u = fmodf(st->t * 0.45f, 1.0f);
            int si = (int)(u * 4.0f); if (si > 3) si = 3;
            float sf = u * 4.0f - si;
            float px = xs[si] + (xs[si + 1] - xs[si]) * sf;
            float py = ys[si] + (ys[si + 1] - ys[si]) * sf;
            fb_glow(fb, px, py, 10.0f, C_CYAN, 0.8f);
            fb_circle(fb, px, py, 3.2f, C_WHITE, 1.0f);
        }
    }
    fb_text(fb, x0 + 8, y0 + 6, "AMP ENV", C_CYAN, 1);
    fb_text_right(fb, x0 + pw - 8, y0 + 6, "FILTER ENV", C_AMBER, 1);
}

static float eval_lfo_wave(int sh, float cyc) {
    float cyc01 = cyc - floorf(cyc);
    int s = sh % 6;
    if (s < 0) s += 6;
    if (s == 1) return cyc01 < 0.25f ? cyc01 * 4.0f : (cyc01 < 0.75f ? 2.0f - cyc01 * 4.0f : cyc01 * 4.0f - 4.0f); /* TRI */
    if (s == 2) return 2.0f * cyc01 - 1.0f;                                                                        /* SAW UP */
    if (s == 3) return cyc01 < 0.5f ? 1.0f : -1.0f;                                                                /* SQR */
    if (s == 4) return 1.0f - 2.0f * cyc01;                                                                        /* RMP DN */
    if (s == 5) {                                                                                                  /* S&H */
        int step = (int)floorf(cyc * 4.0f);
        float h = sinf((float)step * 12.9898f + 78.233f) * 43758.5453f;
        return (h - floorf(h)) * 2.0f - 1.0f;
    }
    return sinf(cyc * (float)(2.0 * M_PI));                                                                        /* SINE */
}

static void draw_lfo_panel(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    /* v17: Unified 4-row LFO Assignment Matrix Table with live mini-waveforms per row */
    static const char *const LFO_SH_NAMES[6] = { "SINE", "TRI ", "SAW ", "SQR ", "RMP ", "S&H " };
    static const char *const LFO_TGT_SHORT[24] = {
        "F1 CUT", "F2 CUT", "PITCH", "AMP", "PAN", "PW/WT", "DETUNE", "RESO",
        "FX MIX", "DRIVE", "FM", "RING", "SUB", "NOISE", "SHIM", "SPREAD",
        "OSCBAL", "OSC2", "F BAL", "F2 RES", "DLY TM", "GATE S", "CHORUS", "WIDTH"
    };
    static const uint32_t LFO_COLS[4] = { C_GREEN, C_CYAN, C_SKY, C_ORANGE };
    float t = st->t;
    int active_row = st->sub_idx & 3;
    int shs[4] = { st->lfo_wave, st->lfo2_wave, st->lfo3_wave, st->lfo4_wave };
    float rts[4] = { st->lfo_rate, st->lfo2_rate, st->lfo3_rate, st->lfo4_rate };
    float dps[4] = { st->lfo_depth, st->lfo2_depth, st->lfo3_depth, st->lfo4_depth };

    /* Table Header — v21: DEPTH and DEST columns swapped */
    fb_text(fb, x0 + 12, y0 + 7, "LFO", C_SEC, 1);
    fb_text(fb, x0 + 50, y0 + 7, "SHAPE", C_SEC, 1);
    fb_text(fb, x0 + 102, y0 + 7, "RATE", C_SEC, 1);
    fb_text(fb, x0 + 166, y0 + 7, "DEPTH", C_SEC, 1);
    fb_text(fb, x0 + 246, y0 + 7, "DEST", C_SEC, 1);
    fb_text(fb, x0 + 320, y0 + 7, "LIVE WAVE", C_SEC, 1);
    fb_rect(fb, x0 + 8, y0 + 19, pw - 16, 1, C_BORDER);

    int row_h = (ph - 28) / 4;
    for (int r = 0; r < 4; r++) {
        int ry = y0 + 23 + r * row_h;
        int is_act = (r == active_row);
        uint32_t col = LFO_COLS[r];
        int sh = ((shs[r] % 6) + 6) % 6;
        int tid = ((st->lfo_tgt_all[r] % 24) + 24) % 24;
        float rt = rts[r];
        float dp = clamp01(dps[r] * 0.01f);

        fb_rrect(fb, x0 + 8, ry, pw - 16, row_h - 4, 3.5f, is_act ? lerp_col(0x06101Eu, dim_c(col, 0.25f), 0.7f) : 0x050B15u, 1.0f);
        fb_rrect_border(fb, x0 + 8, ry, pw - 16, row_h - 4, 3.5f, is_act ? 1.6f : 0.8f, is_act ? col : 0x162A42u, is_act ? 0.98f : 0.75f);

        int ty = ry + (row_h - 11) / 2;
        char id_t[8], rt_t[16], dp_t[12];
        snprintf(id_t, sizeof(id_t), "L%d", r + 1);
        if (tid == 21) {
            static const char *const BSYNC[6] = { "1/4B", "1/2B", "1BAR", "2BAR", "4BAR", "8BAR" };
            int bi = (rt < 0.8f) ? 0 : (rt < 2.0f) ? 1 : (rt < 4.5f) ? 2 : (rt < 8.5f) ? 3 : (rt < 13.5f) ? 4 : 5;
            snprintf(rt_t, sizeof(rt_t), "%s", BSYNC[bi]);
        } else {
            snprintf(rt_t, sizeof(rt_t), "%.1fHZ", rt);
        }
        snprintf(dp_t, sizeof(dp_t), "%d%%", (int)(dps[r] + 0.5f));

        fb_rrect(fb, x0 + 12, ry + 4, 28, row_h - 12, 2.5f, is_act ? col : dim_c(col, 0.25f), 1.0f);
        fb_text_center(fb, x0 + 26, ty, id_t, is_act ? 0x040812u : col, 1);
        fb_text(fb, x0 + 50, ty, LFO_SH_NAMES[sh], is_act ? C_WHITE : C_SEC, 1);
        fb_text(fb, x0 + 102, ty, rt_t, is_act ? C_WHITE : C_SEC, 1);
        fb_text(fb, x0 + 166, ty, dp_t, dp > 0.01f ? C_WHITE : 0x475569u, 1);

        /* Mini depth bar right beside DEPTH */
        int bar_x = x0 + 202, bar_w = 34;
        fb_rrect(fb, bar_x, ty + 2, bar_w, 5, 2.0f, C_TRACK, 1.0f);
        if ((int)(bar_w * dp) > 1) fb_rrect(fb, bar_x, ty + 2, (int)(bar_w * dp), 5, 2.0f, col, 0.9f);

        if (tid == 21) {
            char gtxt[18];
            snprintf(gtxt, sizeof(gtxt), "G%02d:%.6s", st->gate_shape % 20, GATE_SHORT[st->gate_shape % 20]);
            fb_text(fb, x0 + 244, ty, gtxt, is_act ? C_MAG : col, 1);
        } else {
            fb_text(fb, x0 + 246, ty, LFO_TGT_SHORT[tid], is_act ? col : 0xCBD5E1u, 1);
        }

        /* Live animated mini-waveform */
        int wx = x0 + 320, ww = pw - (wx - x0) - 18;
        float mid_y = ry + (row_h - 4) * 0.5f;
        float amp = (row_h * 0.30f) * (0.20f + 0.80f * dp);
        float px = 0.0f, py = 0.0f;
        float freq = 1.6f + rt * 0.05f;
        float spd = 0.35f + rt * 0.12f;
        for (int i = 0; i <= 28; i++) {
            float u = (float)i / 28.0f;
            float xx = wx + u * ww;
            float yy = mid_y - eval_lfo_wave(sh, u * freq + t * spd) * amp;
            if (i > 0) fb_line(fb, px, py, xx, yy, is_act ? 1.8f : 1.2f, col, is_act ? 0.98f : (dp > 0.01f ? 0.72f : 0.30f));
            px = xx; py = yy;
        }
        float du = fmodf(t * (0.3f + spd * 0.2f), 1.0f);
        float dy = mid_y - eval_lfo_wave(sh, du * freq + t * spd) * amp;
        if (is_act || dp > 0.05f) {
            fb_circle(fb, wx + du * ww, dy, is_act ? 2.4f : 1.6f, C_WHITE, is_act ? 0.98f : 0.75f);
        }
    }
}

static void draw_edit_panel(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    /* FX-standard animated EDIT panels for all 3 sub-pages */
    float t = st->t, pk = st->peak;
    int sub = st->sub_idx;

    if (sub == 0) {
        /* EDIT 1/3: Separate Cyan OSC1 + Warm Orange OSC2 + White Blend + Unison Detune Fan */
        int split = (int)(pw * 0.62f);
        char hdr[48];
        snprintf(hdr, sizeof(hdr), "%s  BAL %d%%", st->eng_name, (int)st->osc_bal);
        fb_text(fb, x0 + 8, y0 + 6, hdr, C_CYAN, 1);
        char o2h[24];
        snprintf(o2h, sizeof(o2h), "OSC2 %+dST", (int)st->osc2_semi);
        fb_text(fb, x0 + split - 78, y0 + 6, o2h, C_ORANGE, 1);
        fb_text_right(fb, x0 + pw - 8, y0 + 6, "UNISON FAN", C_CYAN, 1);
        fb_rect(fb, x0 + split, y0 + 22, 1, ph - 30, C_BORDER);

        float mid_y = y0 + ph * 0.56f;
        int w_w = split - 16;
        fb_rect(fb, x0 + 8, (int)mid_y, w_w, 1, C_BORDER);
        int eng = st->osc_wave % 12;
        if (eng < 0) eng += 12;
        float bal = clamp01(st->osc_bal * 0.01f + gfx_lfo_mod(st, 16) * 0.42f);
        float pwf = fmaxf(0.08f, fminf(0.92f, st->pw * 0.01f + gfx_lfo_mod(st, 5) * 0.34f));
        float ratio2 = powf(2.0f, (st->osc2_semi + gfx_lfo_mod(st, 17) * 12.0f) / 12.0f);
        float spr = clamp01(st->spread * 0.01f + gfx_lfo_mod(st, 15) * 0.38f + gfx_lfo_mod(st, 6) * 0.25f);
        float px1 = 0, py1 = 0, px2 = 0, py2 = 0, pxm = 0, pym = 0;
        int n = 96;
        for (int i = 0; i < n; i++) {
            float nx = (float)i / (float)(n - 1);
            float xx = x0 + 8 + nx * w_w;
            float p1 = fmodf(nx * 2.5f + t * 0.9f, 1.0f);
            float p2 = fmodf(nx * 2.5f * ratio2 + t * (0.9f * ratio2 + spr * 0.35f), 1.0f);
            float v1, v2;
            if (eng <= 1) { v1 = p1 * 2.0f - 1.0f; v2 = p2 * 2.0f - 1.0f; }
            else if (eng == 2) { v1 = p1 < pwf ? 0.85f : -0.85f; v2 = p2 < pwf ? 0.85f : -0.85f; }
            else if (eng == 3) { v1 = 1.0f - 4.0f * fabsf(p1 - 0.5f); v2 = 1.0f - 4.0f * fabsf(p2 - 0.5f); }
            else if (eng == 4) { float sp = fmodf(p1 * (1.0f + spr * 2.5f), 1.0f); v1 = sp * 2.0f - 1.0f; v2 = p2 * 2.0f - 1.0f; }
            else if (eng == 5) { v1 = sinf(p1 * 6.28318f + sinf(p1 * 12.566f) * (0.3f + pwf * 1.9f)); v2 = sinf(p2 * 6.28318f); }
            else if (eng == 6) { v1 = sinf(p1 * 6.28318f + sinf(p1 * 12.566f) * (0.5f + pwf * 3.8f)); v2 = sinf(p2 * 12.566f) * 0.7f; } /* 2-OP FM */
            else if (eng == 7) { v1 = sinf(sinf(p1 * 6.28318f) * (1.0f + pwf * 5.2f)); v2 = sinf(sinf(p2 * 6.28318f) * (1.0f + pwf * 3.0f)); } /* WAVEFOLD */
            else if (eng == 8) { /* SUPERSQR */
                float s1 = p1 < 0.5f ? 0.6f : -0.6f;
                float s2 = fmodf(p1 + 0.14f + spr * 0.25f, 1.0f) < 0.5f ? 0.35f : -0.35f;
                v1 = s1 + s2;
                v2 = p2 < 0.5f ? 0.75f : -0.75f;
            }
            else if (eng == 9) { /* FORMANT vowel */
                float fn = 2.0f + pwf * 6.0f;
                v1 = sinf(p1 * 6.28318f * fn) * (0.35f + 0.65f * (1.0f - p1));
                v2 = sinf(p2 * 6.28318f) * 0.65f;
            }
            else if (eng == 10) { /* CHORD harmonic stack */
                float r2 = (pwf < 0.25f) ? 1.5f : (pwf < 0.6f ? 1.2f : 1.25f);
                v1 = 0.5f * sinf(p1 * 6.28318f) + 0.35f * sinf(p1 * 6.28318f * r2) + 0.25f * sinf(p1 * 6.28318f * 1.5f);
                v2 = sinf(p2 * 6.28318f) * 0.6f;
            }
            else { /* PLUCK Karplus-Strong decaying ring */
                float dec = expf(-nx * (1.2f + pwf * 3.8f));
                v1 = (sinf(p1 * 6.28318f) * 0.7f + sinf(p1 * 18.85f) * 0.3f * (1.0f - pwf)) * dec;
                v2 = sinf(p2 * 6.28318f) * dec * 0.65f;
            }
            float yy1 = mid_y - v1 * (30.0f + pk * 6.0f);
            float yy2 = mid_y - v2 * (26.0f + pk * 5.0f) * (0.35f + bal * 0.75f);
            float vm = v1 * (1.0f - bal * 0.65f) + v2 * (bal * 0.65f);
            float yym = mid_y - vm * (38.0f + pk * 8.0f);
            if (i % 3 == 0) {
                int yt = (int)fminf(yy1, mid_y), hf = (int)fabsf(yy1 - mid_y);
                if (hf > 0) fb_rect_blend(fb, (int)xx, yt, 2, hf, C_CYAN, 0.14f);
            }
            if (i > 0) {
                fb_line(fb, px1, py1, xx, yy1, 1.8f, C_CYAN, 0.92f);     /* OSC 1: Cyan */
                fb_line(fb, px2, py2, xx, yy2, 1.8f, C_ORANGE, 0.92f);   /* OSC 2: Warm Orange */
                fb_line(fb, pxm, pym, xx, yym, 1.3f, C_WHITE, 0.55f);    /* Blend trace */
            }
            px1 = xx; py1 = yy1; px2 = xx; py2 = yy2; pxm = xx; pym = yym;
        }
        /* Two colored playhead dots tracking OSC 1 (Cyan) and OSC 2 (Orange) */
        float u = fmodf(t * 0.65f, 1.0f);
        float dx = x0 + 8 + u * w_w;
        float pd1 = fmodf(u * 2.5f + t * 0.9f, 1.0f);
        float pd2 = fmodf(u * 2.5f * ratio2 + t * (0.9f * ratio2 + spr * 0.35f), 1.0f);
        fb_glow(fb, dx, mid_y - sinf(pd1 * 6.283f) * 28.0f, 8.0f, C_CYAN, 0.85f);
        fb_circle(fb, dx, mid_y - sinf(pd1 * 6.283f) * 28.0f, 2.8f, C_CYAN, 1.0f);
        fb_glow(fb, dx, mid_y - sinf(pd2 * 6.283f) * 24.0f, 8.0f, C_ORANGE, 0.85f);
        fb_circle(fb, dx, mid_y - sinf(pd2 * 6.283f) * 24.0f, 2.8f, C_ORANGE, 1.0f);

        /* Legend pills bottom-left */
        fb_rect(fb, x0 + 10, y0 + ph - 14, 10, 4, C_CYAN);
        fb_text(fb, x0 + 23, y0 + ph - 16, "OSC1", C_CYAN, 1);
        fb_rect(fb, x0 + 60, y0 + ph - 14, 10, 4, C_ORANGE);
        fb_text(fb, x0 + 73, y0 + ph - 16, "OSC2", C_ORANGE, 1);
        fb_rect(fb, x0 + 110, y0 + ph - 14, 10, 4, C_WHITE);
        fb_text(fb, x0 + 123, y0 + ph - 16, "MIX", C_SEC, 1);

        /* Right: Symmetric 1V-5V Unison Detune Fan (Cyan L / White C / Orange R) */
        int fx0 = x0 + split + 10, fw = pw - split - 18;
        float fcx = fx0 + fw * 0.5f, fcy = y0 + ph * 0.58f;
        int uni = st->unison < 1 ? 1 : (st->unison > 5 ? 5 : st->unison);
        fb_rect(fb, fx0 + 4, (int)fcy + 34, fw - 8, 1, C_BORDER);
        for (int vi = 0; vi < uni; vi++) {
            float off = (uni == 1) ? 0.0f : ((float)vi / (float)(uni - 1) * 2.0f - 1.0f);
            float spread_x = off * (18.0f + spr * (fw * 0.34f)) + sinf(t * (2.6f + vi * 0.5f) + vi) * (2.0f + spr * 6.0f);
            float bh = 58.0f - fabsf(off) * 16.0f + sinf(t * 4.2f + vi * 1.3f) * (6.0f + pk * 14.0f);
            uint32_t vc = (fabsf(off) < 0.01f) ? C_WHITE : (off < 0 ? C_CYAN : C_ORANGE);
            fb_line(fb, fcx, fcy + 34.0f, fcx + spread_x, fcy + 34.0f - bh, 2.4f, vc, 0.9f);
            fb_glow(fb, fcx + spread_x, fcy + 34.0f - bh, 8.0f, vc, 0.65f);
            fb_circle(fb, fcx + spread_x, fcy + 34.0f - bh, 2.8f, C_WHITE, 1.0f);
        }
        char utxt[24];
        snprintf(utxt, sizeof(utxt), "%dV  SPR %d%%", uni, (int)st->spread);
        fb_text_center(fb, (int)fcx, y0 + ph - 16, utxt, C_SEC, 1);
        return;
    }

    /* EDIT 2/3 & 3/3: 4 FX-standard animated icon cards */
    int cw = (pw - 30) / 4;
    for (int i = 0; i < 4; i++) {
        int bx = x0 + 6 + i * (cw + 6), by = y0 + 10, ch = ph - 18;
        float cx = bx + cw * 0.5f, cy = by + 46.0f;
        uint32_t col = (i == 0) ? C_PINK : (i == 1 ? C_CYAN : (i == 2 ? C_AMBER : C_ORANGE));
        const char *lbl = "";
        char vtxt[16];
        float norm = 0.0f;
        int lfo_tid = -1;
        if (sub == 1) {
            static const char *L2[4] = { "SUB", "WAVE", "NOISE", "RING" };
            static const char *SWN[3] = { "SQR", "SIN", "TRI" };
            lbl = L2[i];
            if (i == 0) { norm = clamp01(st->sub_lvl * 0.01f); lfo_tid = 12; snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->sub_lvl); }
            else if (i == 1) { norm = (st->sub_wave % 3 + 1) / 3.0f; snprintf(vtxt, sizeof(vtxt), "%s", SWN[st->sub_wave % 3]); }
            else if (i == 2) { norm = clamp01(st->noise_lvl * 0.01f); lfo_tid = 13; snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->noise_lvl); }
            else { norm = clamp01(st->ring_mod * 0.01f); lfo_tid = 11; snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->ring_mod); }
        } else {
            static const char *L3[4] = { "SYNC", "FM", "PAN", "DRIVE" };
            lbl = L3[i];
            if (i == 0) { norm = st->osc_sync ? 1.0f : 0.0f; col = st->osc_sync ? C_GREEN : 0x64748Bu; snprintf(vtxt, sizeof(vtxt), "%s", st->osc_sync ? "ON" : "OFF"); }
            else if (i == 1) { norm = clamp01(st->fm_amt * 0.01f); lfo_tid = 10; snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->fm_amt); }
            else if (i == 2) { norm = clamp01(st->uni_pan * 0.01f); lfo_tid = 4; snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->uni_pan); }
            else { norm = clamp01(st->drive * 0.01f); lfo_tid = 9; snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->drive); }
        }
        int lfo_on = (lfo_tid >= 0) && gfx_lfo_has_target(st, lfo_tid);
        float base_norm = norm;
        if (lfo_on) norm = clamp01(norm + gfx_lfo_mod(st, lfo_tid) * 0.38f);
        int active = norm > 0.02f || lfo_on;
        uint32_t ink = active ? col : 0x475569u;
        fb_rrect(fb, bx, by, cw, ch, 5.0f, 0x070E1Bu, 1.0f);
        fb_rrect_border(fb, bx, by, cw, ch, 5.0f, 1.2f, active ? dim_c(col, 0.72f) : C_BORDER, 1.0f);
        if (active) fb_glow(fb, cx, cy, 22.0f + pk * 8.0f, col, 0.16f + norm * 0.18f);

        if (sub == 1) {
            if (i == 0) { /* SUB bass pulsing cone */
                float r = 10.0f + sinf(t * 4.5f) * (2.0f + norm * 6.0f) + pk * 5.0f;
                fb_ring(fb, cx, cy, 20.0f, 1.6f, dim_c(ink, 0.55f), 1.0f);
                fb_ring(fb, cx, cy, r, 2.4f, ink, 1.0f);
                fb_circle(fb, cx, cy, 4.0f + norm * 3.0f, C_WHITE, 0.95f);
            } else if (i == 1) { /* SUB WAVE live mini-scope */
                float ppx = 0, ppy = 0;
                int sw = st->sub_wave % 3;
                for (int s = 0; s <= 28; s++) {
                    float u = s / 28.0f;
                    float cyc = fmodf(u * 2.0f + t * 1.1f, 1.0f);
                    float v = sw == 0 ? (cyc < 0.5f ? 0.8f : -0.8f) : (sw == 1 ? sinf(cyc * 6.283f) : (1.0f - 4.0f * fabsf(cyc - 0.5f)));
                    float xx = cx - 26 + u * 52, yy = cy - v * 16.0f;
                    if (s > 0) fb_line(fb, ppx, ppy, xx, yy, 2.2f, ink, 1.0f);
                    ppx = xx; ppy = yy;
                }
            } else if (i == 2) { /* NOISE animated grain shimmer */
                int dots = 10 + (int)(norm * 20);
                for (int d = 0; d < dots; d++) {
                    float h1 = sinf(d * 12.9898f + floorf(t * 16.0f) * 4.1f);
                    float h2 = cosf(d * 78.233f + floorf(t * 14.0f) * 2.7f);
                    fb_circle(fb, cx + h1 * 24.0f, cy + h2 * 18.0f, 1.6f, (d % 3 == 0) ? C_WHITE : ink, 0.88f);
                }
            } else { /* RING MOD counter-rotating Lissajous lobes */
                float ppx = 0, ppy = 0;
                float k = 1.0f + norm * 3.0f;
                for (int s = 0; s <= 40; s++) {
                    float a = (s / 40.0f) * 6.28318f;
                    float r = 10.0f + 9.0f * cosf(a * 3.0f + t * k);
                    float xx = cx + cosf(a) * r, yy = cy + sinf(a) * r;
                    if (s > 0) fb_line(fb, ppx, ppy, xx, yy, 1.8f, ink, 1.0f);
                    ppx = xx; ppy = yy;
                }
                fb_circle(fb, cx, cy, 2.6f, C_WHITE, 1.0f);
            }
        } else {
            if (i == 0) { /* SYNC phase-reset saw */
                float ppx = 0, ppy = 0;
                float resets = st->osc_sync ? 3.5f : 1.5f;
                for (int s = 0; s <= 32; s++) {
                    float u = s / 32.0f;
                    float v = fmodf(u * resets + t * 1.4f, 1.0f) * 2.0f - 1.0f;
                    float xx = cx - 26 + u * 52, yy = cy - v * 16.0f;
                    if (s > 0) fb_line(fb, ppx, ppy, xx, yy, 2.1f, ink, 1.0f);
                    ppx = xx; ppy = yy;
                }
            } else if (i == 1) { /* FM modulation wave */
                float ppx = 0, ppy = 0;
                float idx = norm * 4.2f;
                for (int s = 0; s <= 44; s++) {
                    float u = s / 44.0f;
                    float phs = u * 6.283f * 1.5f + t * 2.2f;
                    float v = sinf(phs + sinf(phs * 2.0f + t * 1.5f) * idx);
                    float xx = cx - 26 + u * 52, yy = cy - v * 17.0f;
                    if (s > 0) fb_line(fb, ppx, ppy, xx, yy, 2.0f, ink, 1.0f);
                    ppx = xx; ppy = yy;
                }
            } else if (i == 2) { /* UNI PAN stereo radar */
                fb_arc(fb, cx, cy + 8, 22.0f, 1.8f, 190.0f, 160.0f, dim_c(ink, 0.5f), 1.0f, NULL, NULL);
                float sp = sinf(t * 2.8f) * norm * 19.0f;
                fb_circle(fb, cx - sp, cy - 2, 4.0f, ink, 0.95f);
                fb_circle(fb, cx + sp, cy - 2, 4.0f, C_WHITE, 0.95f);
                fb_line(fb, cx - sp, cy - 2, cx + sp, cy - 2, 1.4f, ink, 0.6f);
            } else { /* DRIVE live tanh curve */
                float g = 1.0f + norm * 4.5f, ppx = 0, ppy = 0;
                for (int s = 0; s <= 28; s++) {
                    float nx = (s / 28.0f) * 2.0f - 1.0f;
                    float xx = cx - 24 + (s / 28.0f) * 48, yy = cy - tanhf(nx * g) * 18.0f;
                    if (s > 0) fb_line(fb, ppx, ppy, xx, yy, 2.2f, ink, 1.0f);
                    ppx = xx; ppy = yy;
                }
                float bx0 = sinf(t * 3.4f);
                fb_circle(fb, cx + bx0 * 24.0f, cy - tanhf(bx0 * g) * 18.0f, 3.0f, C_WHITE, 1.0f);
            }
        }
        fb_text_center(fb, bx + cw / 2, by + 82, lbl, active ? C_WHITE : C_SEC, 1);
        fb_text_center(fb, bx + cw / 2, by + 95, vtxt, active ? col : 0x475569u, 1);
        int bw = cw - 16;
        fb_rrect(fb, bx + 8, by + ch - 12, bw, 5, 2.0f, C_TRACK, 1.0f);
        if ((int)(bw * base_norm) > 1) fb_rrect(fb, bx + 8, by + ch - 12, (int)(bw * base_norm), 5, 2.0f, ink, 1.0f);
        if (lfo_on) {
            int mx = bx + 8 + (int)(bw * norm);
            fb_rect(fb, mx - 1, by + ch - 14, 3, 9, C_MINT);
            fb_glow(fb, (float)mx, (float)(by + ch - 10), 7.0f, C_MINT, 0.72f);
            fb_circle(fb, bx + cw - 9, by + 9, 2.4f, C_MINT, 0.95f);
        }
    }
}

static void draw_arp_panel(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    float t = st->t;
    int sub = st->sub_idx;
    float bpm_hz = st->bpm / 60.0f;
    uint32_t ac = theme_accent_col(st);

    if (sub == 0) {
        /* ARP 1/3: ALL 9 exact OG modes incl. RND WLK, ROTATE(S), ROTATE(M), ROTATE(F) */
        static const char *MODES[9] = {
            "UP", "DOWN", "UP/DN", "RAND", "RND WLK", "ORDER", "ROT(S)", "ROT(M)", "ROT(F)"
        };
        static const uint8_t PAT_H[9][8] = {
            {6, 11, 16, 21, 26, 30, 34, 38},
            {38, 32, 26, 21, 16, 12, 8, 5},
            {8, 17, 26, 36, 30, 21, 14, 8},
            {23, 10, 34, 15, 30, 7, 27, 19},
            {12, 18, 14, 20, 26, 21, 28, 34},
            {16, 28, 10, 34, 22, 14, 30, 20},
            {8, 15, 22, 30, 36, 28, 20, 13},
            {8, 16, 24, 33, 38, 29, 20, 12},
            {10, 18, 26, 35, 38, 30, 22, 14}
        };
        int am = ((st->arp_mode % 9) + 9) % 9;
        int rot = (am >= 6) ? (st->arp_rot_shift & 7) : 0;
        char hdr[56];
        snprintf(hdr, sizeof(hdr), "ARP %s  %s  %s", st->arp_on ? "ON" : "OFF",
                 st->arp_latch ? "LATCH" : "FREE", MODES[am]);
        fb_text(fb, x0 + 10, y0 + 6, hdr, st->arp_latch ? C_AMBER : (st->arp_on ? C_GREEN : ac), 1);
        if (st->arp_latch) {
            char lc[24];
            snprintf(lc, sizeof(lc), "HELD:%d", st->arp_latch_cnt);
            fb_text_right(fb, x0 + pw - 10, y0 + 6, lc, C_AMBER, 1);
        }
        int arp_anim = (st->arp_on && st->arp_has_input);
        int cur = arp_anim ? (st->arp_cur_step & 7) : -1;
        int bw = (pw - 32) / 8;
        for (int i = 0; i < 8; i++) {
            int h_raw = PAT_H[am][(i + rot) & 7];
            int bh = 18 + (h_raw * (ph - 64)) / 38;
            int bx = x0 + 14 + i * (bw + 1), by = y0 + ph - 18 - bh;
            int hit = (arp_anim && i == cur);
            uint32_t col = hit ? C_WHITE : (st->arp_latch && st->arp_has_input ? C_AMBER : (am >= 6 ? C_PURPLE : (arp_anim ? ac : 0x334155u)));
            fb_rrect(fb, bx, y0 + 28, bw - 4, ph - 46, 3.0f, 0x0A1322u, 1.0f);
            fb_rrect(fb, bx, by, bw - 4, bh, 3.0f, col, arp_anim || hit ? 0.96f : 0.45f);
            if (hit) fb_glow(fb, bx + (bw - 4) * 0.5f, (float)by, 14.0f, col, 0.72f);
        }
        if (st->arp_on && !st->arp_has_input) {
            fb_text_center(fb, x0 + pw / 2, y0 + ph / 2, "HOLD OR LATCH NOTES", C_SEC, 1);
        }
    } else if (sub == 1) {
        /* ARP 2/3: 8-bar octave/density/gate/accent sequencer matching OG app/app.c */
        char hdr[48];
        snprintf(hdr, sizeof(hdr), "OCT %d  DENS %d%%  GATE %d%%  ACC %d%%", st->arp_oct, (int)st->arp_density, (int)st->arp_gate, (int)st->arp_accent);
        fb_text(fb, x0 + 10, y0 + 6, hdr, ac, 1);
        int arp_anim = (st->arp_on && st->arp_has_input);
        int cur = arp_anim ? (st->arp_cur_step & 7) : -1;
        int gw = (pw - 28) / 8;
        for (int i = 0; i < 8; i++) {
            int db = ((i & 3) == 0);
            int dropped = (!db && (((i * 37 + 19) % 100) >= (int)st->arp_density));
            int bh = 22 + ((i * 19 + st->arp_oct * 11) % 44) + (db ? (int)(st->arp_accent * 0.24f) : 0);
            if (bh > ph - 46) bh = ph - 46;
            int bx = x0 + 14 + i * gw, bw = gw - 5;
            int fill_w = (int)(bw * clamp01(st->arp_gate * 0.01f));
            if (fill_w < 5) fill_w = 5;
            uint32_t col = dropped ? 0x1E293Bu : ((arp_anim && i == cur) ? C_AMBER : (db ? (arp_anim ? C_GREEN : 0x264B3Eu) : (arp_anim ? ac : 0x334155u)));
            fb_rrect(fb, bx, y0 + 28, bw, ph - 44, 3.0f, 0x0A1322u, 1.0f);
            fb_rrect(fb, bx, y0 + ph - 16 - bh, fill_w, bh, 3.0f, col, dropped ? 0.5f : (arp_anim ? 0.96f : 0.48f));
            if (arp_anim && i == cur && !dropped) fb_glow(fb, bx + fill_w * 0.5f, y0 + ph - 16 - bh, 12.0f, C_AMBER, 0.7f);
        }
    } else {
        /* ARP 3/3: Exact OG Progression Hero Card + Rolling 4-Bar Strip + 4..16 Pip Map */
        static const char *SECTS[6] = { "INTRO", "VERSE", "BRIDGE", "BREAK", "CHORUS", "END" };
        static const char *ARTS[6] = { "PAD", "STAB", "OFFBT", "STRUM", "RIFF", "MINML" };
        static const char *VOIC[4] = { "CLOSE", "OPEN 5TH", "VOICE LD", "OCT BASS" };
        static const char *PMOD[3] = { "KEY TRIG", "AUTO OVR", "AUTO LEAD" };
        static const uint32_t SECC[6] = { 0x38BDF8u, 0x22D3EEu, 0xFBBF24u, 0xC084FCu, 0x4ADE80u, 0xFB7185u };
        int sec = st->prog_sec % 6;
        uint32_t scol = SECC[sec];
        char hdr[56];
        snprintf(hdr, sizeof(hdr), "%s %s  |  %s  |  %s", st->root_name, st->scale_name, VOIC[st->prog_voicing & 3], PMOD[st->prog_mode % 3]);
        fb_text(fb, x0 + 10, y0 + 6, hdr, st->prog_style ? ac : C_SEC, 1);
        if (st->prog_style) fb_text_right(fb, x0 + pw - 10, y0 + 6, SECTS[sec], scol, 1);

        /* Left Hero Chord Card */
        int hw = (int)(pw * 0.56f);
        fb_rrect(fb, x0 + 8, y0 + 24, hw, 84, 5.0f, 0x0A1322u, 1.0f);
        fb_rrect_border(fb, x0 + 8, y0 + 24, hw, 84, 5.0f, 1.4f, st->prog_style ? scol : 0x1E293Bu, 1.0f);
        if (st->prog_style == 0) {
            fb_text(fb, x0 + 18, y0 + 44, "PROG OFF", 0x475569u, 2);
            fb_text(fb, x0 + 18, y0 + 72, "CHOOSE STYLE FOR AUTO CHORDS", 0x334155u, 1);
        } else {
            fb_text(fb, x0 + 18, y0 + 38, st->prog_chord_name, st->prog_is_min ? C_SEC : C_WHITE, 3);
            fb_text_right(fb, x0 + hw - 4, y0 + 34, st->prog_roman, scol, 2);
            fb_text_right(fb, x0 + hw - 4, y0 + 58, ARTS[st->prog_art % 6], C_AMBER, 1);
            fb_text(fb, x0 + 18, y0 + 84, st->prog_notes_str, ac, 1);
            if (st->playing || st->arp_has_input) {
                float pulse = 0.5f + 0.5f * sinf(t * bpm_hz * 6.283f);
                fb_glow(fb, x0 + 22.0f, y0 + 96.0f, 12.0f + pulse * 6.0f, scol, 0.35f);
            }
        }

        /* Right Rolling 4-Bar Strip (nothing lit when PROG OFF) */
        int rx = x0 + hw + 14, rw = pw - hw - 22;
        fb_rrect(fb, rx, y0 + 24, rw, 84, 5.0f, 0x0A1322u, 1.0f);
        fb_rrect_border(fb, rx, y0 + 24, rw, 84, 5.0f, 1.0f, st->prog_style ? C_BORDER : 0x1E293Bu, 1.0f);
        int tot = st->prog_bars < 4 ? 4 : (st->prog_bars > 16 ? 16 : st->prog_bars);
        for (int i = 0; i < 4; i++) {
            int ry = y0 + 28 + i * 19;
            if (st->prog_style && i == 0) fb_rrect(fb, rx + 2, ry, rw - 4, 17, 3.0f, dim_c(scol, 0.45f), 1.0f);
            char bnum[8];
            snprintf(bnum, sizeof(bnum), "%02d", st->prog_style ? (((st->prog_bar_idx + i) % tot) + 1) : (i + 1));
            uint32_t nc = st->prog_style ? (i == 0 ? C_WHITE : C_SEC) : 0x263449u;
            uint32_t cc = st->prog_style ? (i == 0 ? scol : C_SEC) : 0x263449u;
            fb_text(fb, rx + 8, ry + 5, bnum, nc, 1);
            fb_text(fb, rx + 28, ry + 5, st->prog_style ? st->prog_next_chords[i] : "--", cc, 1);
        }

        /* Bottom 4..16 Pip Bar Progression Map (completely unlit & playhead at 0 when PROG OFF) */
        int gap = 3;
        int pip_w = (pw - 16 - (tot - 1) * gap) / tot;
        if (pip_w < 6) pip_w = 6;
        float bar_phase = st->prog_style ? fmodf(t * bpm_hz * 0.25f, 1.0f) : 0.0f;
        for (int b = 0; b < tot; b++) {
            int px = x0 + 8 + b * (pip_w + gap);
            int cur = st->prog_style && (b == (st->prog_bar_idx % tot));
            fb_rrect(fb, px, y0 + 116, pip_w, 16, 2.5f, cur ? scol : (st->prog_style ? 0x162436u : 0x0B1320u), 1.0f);
            if (!st->prog_style) fb_rrect_border(fb, px, y0 + 116, pip_w, 16, 2.5f, 0.8f, 0x162235u, 0.8f);
            if (cur) {
                int sx = px + (int)(bar_phase * (float)(pip_w - 3));
                fb_rect(fb, sx, y0 + 116, 3, 16, C_WHITE);
            }
        }
    }
}

static void draw_glo_panel(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    float t = st->t, pk = st->peak;
    int sub = st->sub_idx;
    uint32_t ac = theme_accent_col(st);

    if (sub == 0) {
        /* GLO 1/4: 12-note circular scale wheel + pulsing BPM metronome halo */
        float cx = x0 + pw * 0.34f, cy = y0 + ph * 0.54f, r = 46.0f;
        static const int MASKS[12] = {
            0xFFF, 0xAB5, 0x5AD, 0x9AD, 0xAAD, 0x6AD, 0x5AB, 0xAB7, 0x6B5, 0x55B, 0x295, 0x4A9
        };
        int mask = MASKS[st->scale % 12];
        fb_ring(fb, cx, cy, r, 1.6f, theme_border_col(st), 0.9f);
        int active_n = ((int)(t * (st->bpm / 60.0f) * 2.0f)) % 12;
        for (int n = 0; n < 12; n++) {
            float a = -1.5708f + n * (6.28318f / 12.0f);
            float nx = cx + cosf(a) * r, ny = cy + sinf(a) * r;
            int in_s = (mask >> ((n - st->root + 12) % 12)) & 1;
            int is_rt = (n == st->root);
            uint32_t nc = is_rt ? C_AMBER : (in_s ? ac : 0x1E293Bu);
            if (is_rt || (n == active_n && in_s)) fb_glow(fb, nx, ny, 10.0f, nc, 0.65f);
            fb_circle(fb, nx, ny, is_rt ? 5.2f : (in_s ? 3.8f : 2.2f), nc, 1.0f);
        }
        fb_text_center(fb, (int)cx, (int)cy - 4, st->root_name, C_WHITE, 2);

        /* Right side: Master Tune & Velocity Curve cards (replaces Tempo/Chord) */
        int rx = x0 + (int)(pw * 0.56f), rw = (int)(pw * 0.40f);
        fb_rrect(fb, rx, y0 + 18, rw, 50, 5.0f, 0x070E1Bu, 1.0f);
        fb_rrect_border(fb, rx, y0 + 18, rw, 50, 5.0f, 1.2f, dim_c(C_AMBER, 0.8f), 1.0f);
        fb_text_center(fb, rx + rw / 2, y0 + 26, "MASTER TUNE", C_AMBER, 1);
        fb_text_center(fb, rx + rw / 2, y0 + 44, st->k_val[2], C_WHITE, 2);

        fb_rrect(fb, rx, y0 + 76, rw, 50, 5.0f, 0x070E1Bu, 1.0f);
        fb_rrect_border(fb, rx, y0 + 76, rw, 50, 5.0f, 1.2f, dim_c(ac, 0.8f), 1.0f);
        fb_text_center(fb, rx + rw / 2, y0 + 84, "VEL CURVE", ac, 1);
        fb_text_center(fb, rx + rw / 2, y0 + 102, st->k_val[3], C_WHITE, 2);
    } else if (sub == 1) {
        /* GLO 2/4: Real OG 8-Theme Swatch Selector + VOICE + POLY + 6 AT DEST */
        static const char *TH_SH[8] = { "MONO", "ABYS", "EMRL", "SOLR", "CORL", "VAPR", "PRSM", "RND*" };
        static const uint32_t TH_COL[8] = { 0xE2E8F0u, 0x22D3EEu, 0x34D399u, 0xFBBF24u, 0xFB7185u, 0xC084FCu, 0xF472B6u, 0x38BDF8u };
        static const char *VN[3] = { "POLY", "MONO", "LEGATO" };
        static const char *ATN[6] = { "CUTOFF", "VIBRATO", "RESO", "DRIVE", "AMP", "OFF" };
        int cw = (pw - 30) / 4;
        for (int i = 0; i < 4; i++) {
            int bx = x0 + 6 + i * (cw + 6), by = y0 + 10, ch = ph - 18;
            float cx = bx + cw * 0.5f, cy = by + 44.0f;
            uint32_t col = i == 0 ? ac : (i == 1 ? C_CYAN : (i == 2 ? C_GREEN : C_AMBER));
            fb_rrect(fb, bx, by, cw, ch, 5.0f, 0x070E1Bu, 1.0f);
            fb_rrect_border(fb, bx, by, cw, ch, 5.0f, 1.3f, dim_c(col, 0.8f), 1.0f);
            if (i == 0) {
                /* 4x2 grid of ALL 8 live OG themes */
                for (int k = 0; k < 8; k++) {
                    int gx = bx + 8 + (k % 2) * ((cw - 20) / 2 + 4);
                    int gy = by + 12 + (k / 2) * 16;
                    int gw = (cw - 20) / 2;
                    int sel = (k == (st->theme % 8));
                    uint32_t sc = (k == 6) ? hsv_u32(t * 90.0f + k * 25.0f, 0.85f, 0.95f) : TH_COL[k];
                    fb_rrect(fb, gx, gy, gw, 13, 2.0f, sel ? sc : dim_c(sc, 0.25f), 1.0f);
                    fb_text_center(fb, gx + gw / 2, gy + 3, TH_SH[k], sel ? 0x040812u : sc, 1);
                }
            } else if (i == 1) {
                int vm = st->voice_mode % 3;
                for (int v = 0; v < (vm == 0 ? 3 : 1); v++) {
                    fb_ring(fb, cx + (v - (vm == 0 ? 1 : 0)) * 10.0f, cy, 12.0f + sinf(t * 3.0f + v) * 2.0f, 2.0f, col, 0.95f);
                }
                fb_text_center(fb, bx + cw / 2, by + 84, VN[vm], C_WHITE, 1);
            } else if (i == 2) {
                for (int o = 0; o < 8; o++) {
                    float ox = cx - 21 + (o % 4) * 14, oy = cy - 8 + (o / 4) * 16;
                    int on = o < st->poly;
                    if (on) fb_glow(fb, ox, oy, 7.0f + pk * 5.0f, col, 0.45f);
                    fb_circle(fb, ox, oy, on ? 4.2f : 2.5f, on ? col : 0x1E293Bu, 1.0f);
                }
                char pv[12];
                snprintf(pv, sizeof(pv), "%d VOX", st->poly);
                fb_text_center(fb, bx + cw / 2, by + 84, pv, C_WHITE, 1);
            } else {
                float p = 0.5f + 0.5f * sinf(t * 2.6f);
                fb_arc(fb, cx, cy, 20.0f, 2.2f, 135.0f, 270.0f, C_TRACK, 1.0f, NULL, NULL);
                fb_arc(fb, cx, cy, 20.0f, 3.0f, 135.0f, 20.0f + p * 250.0f, col, 1.0f, NULL, NULL);
                fb_text_center(fb, bx + cw / 2, by + 84, ATN[st->at_dest % 6], C_WHITE, 1);
            }
            fb_text_center(fb, bx + cw / 2, by + 98, st->k_val[i], col, 1);
        }
    } else if (sub == 2) {
        /* GLO 3/4: Spinning Randomizer Chaos Nebula */
        float cx = x0 + pw * 0.5f, cy = y0 + ph * 0.52f;
        float ch = clamp01(st->rand_chaos * 0.01f);
        fb_glow(fb, cx, cy, 46.0f + ch * 26.0f, ac, 0.35f + ch * 0.25f);
        int orbs = 12 + (int)(ch * 14);
        for (int i = 0; i < orbs; i++) {
            float a = t * (0.7f + ch * 2.4f + (i % 5) * 0.15f) + i * 2.39996f;
            float r = 18.0f + sinf(t * 2.0f + i) * (10.0f + ch * 24.0f) + (i % 4) * 14.0f;
            float ox = cx + cosf(a) * r, oy = cy + sinf(a) * r * 0.45f;
            uint32_t oc = (i % 3 == 0) ? ac : (i % 3 == 1 ? C_ORANGE : C_AMBER);
            fb_circle(fb, ox, oy, 2.2f + (i % 3) * 0.9f, oc, 0.92f);
        }
        fb_ring(fb, cx, cy, 24.0f + sinf(t * 3.0f) * 3.0f, 1.8f, C_WHITE, 0.85f);
        char ct[32];
        snprintf(ct, sizeof(ct), "CHAOS %d%%", (int)st->rand_chaos);
        fb_text_center(fb, (int)cx, (int)cy - 3, ct, C_WHITE, 1);
        fb_text_center(fb, (int)cx, y0 + ph - 16, "RANDOMIZE ENGINE READY", ac, 1);
    } else if (sub == 3) {
        /* GLO 4/5: All 4 MIDI Channel Routers on one clean page (SYNTH, ARP, PROG, DRUM) */
        static const char *const CH_LBL[4] = { "SYNTH MIDI CH", "ARP MIDI CH", "PROG MIDI CH", "DRUM MIDI CH" };
        const uint32_t ch_col[4] = { ac, C_PURPLE, C_MINT, C_AMBER };
        fb_text(fb, x0 + 12, y0 + 8, "MIDI CHANNEL ROUTING (INDEPENDENT VOICES)", ac, 1);
        for (int l = 0; l < 4; l++) {
            int ly = y0 + 26 + l * 28;
            uint32_t lc = ch_col[l];
            fb_rrect(fb, x0 + 10, ly, pw - 20, 22, 3.5f, 0x070E1Bu, 1.0f);
            fb_rrect_border(fb, x0 + 10, ly, pw - 20, 22, 3.5f, 1.0f, dim_c(lc, 0.72f), 0.95f);
            fb_rect(fb, x0 + 14, ly + 4, 4, 14, lc);
            fb_text(fb, x0 + 24, ly + 7, CH_LBL[l], lc, 1);
            int bx = x0 + 132, bw_bar = pw - 216;
            fb_rrect(fb, bx, ly + 7, bw_bar, 8, 3.0f, C_TRACK, 1.0f);
            float p = st->k_pct[l];
            if (p < 0.0f) p = 0.0f;
            if (p > 1.0f) p = 1.0f;
            int fill_w = (int)(p * (float)(bw_bar - 14)) + 7;
            fb_rrect(fb, bx, ly + 7, fill_w, 8, 3.0f, dim_c(lc, 0.72f), 1.0f);
            float px = bx + p * (float)(bw_bar - 14);
            fb_glow(fb, px + 7.0f, ly + 11.0f, 8.0f, lc, 0.55f);
            fb_rrect(fb, (int)px, ly + 7, 14, 8, 3.0f, C_WHITE, 1.0f);
            fb_rrect(fb, x0 + pw - 74, ly + 4, 58, 14, 2.5f, dim_c(lc, 0.24f), 1.0f);
            fb_text_center(fb, x0 + pw - 45, ly + 7, st->k_val[l], C_WHITE, 1);
        }
    } else {
        /* GLO 5/5: Screensaver idle timeout + OUT TRIM, BT MODE, SPARE slot */
        static const char *const SS_LBL[7] = { "OFF", "30 SEC", "1 MIN", "2 MIN", "5 MIN", "10 MIN", "15 MIN" };
        int sidx = st->screensaver_idx % 7;
        int rx = x0 + 10, rw = (int)(pw * 0.56f);
        /* Mini celestial preview card */
        fb_rrect(fb, rx, y0 + 10, rw, ph - 20, 5.0f, 0x030614u, 1.0f);
        fb_rrect_border(fb, rx, y0 + 10, rw, ph - 20, 5.0f, 1.2f, dim_c(C_PURPLE, 0.85f), 1.0f);
        float gcx = rx + rw * 0.34f, gcy = y0 + 48.0f;
        fb_glow(fb, gcx, gcy, 34.0f, 0x6366F1u, 0.38f);
        fb_glow(fb, gcx, gcy, 18.0f, 0xC084FCu, 0.45f);
        fb_glow(fb, gcx, gcy, 8.0f, 0xFEF3C7u, 0.72f);
        for (int arm = 0; arm < 2; arm++) {
            for (int k = 1; k < 18; k++) {
                float u = (float)k / 18.0f;
                float a = u * 4.4f + arm * 3.14159f + t * 0.25f;
                float r = u * 30.0f;
                fb_circle(fb, gcx + cosf(a) * r, gcy + sinf(a) * r * 0.52f, 1.4f, k < 8 ? 0xDDD6FEu : 0x38BDF8u, 0.75f * (1.0f - u * 0.4f));
            }
        }
        float px_p = rx + rw - 38.0f, py_p = y0 + 52.0f;
        fb_glow(fb, px_p, py_p, 18.0f, 0x3B82F6u, 0.25f);
        fb_circle(fb, px_p, py_p, 13.0f, 0x0B193Au, 1.0f);
        fb_ring(fb, px_p, py_p, 13.5f, 1.2f, 0x60A5FAu, 0.9f);
        fb_text_center(fb, rx + rw / 2, y0 + 18, "GALAXY SCREENSAVER", C_CYAN, 1);
        fb_rrect(fb, rx + 26, y0 + ph - 38, rw - 52, 20, 3.0f, sidx == 0 ? 0x1E293Bu : 0x1E1B4Bu, 0.95f);
        fb_rrect_border(fb, rx + 26, y0 + ph - 38, rw - 52, 20, 3.0f, 1.0f, sidx == 0 ? 0x475569u : C_PURPLE, 0.95f);
        char sbuf[32];
        snprintf(sbuf, sizeof(sbuf), "IDLE: %s", SS_LBL[sidx]);
        fb_text_center(fb, rx + rw / 2, y0 + ph - 31, sbuf, sidx == 0 ? 0x94A3B8u : C_WHITE, 1);

        /* Right column: OUT TRIM, BT MODE, SPARE */
        int cx2 = rx + rw + 8, cw2 = pw - (cx2 - x0) - 10;
        const char *cl[3] = { "OUT TRIM", "BT MODE", "SPARE SLOT" };
        const uint32_t cc[3] = { C_GREEN, C_CYAN, 0x64748Bu };
        for (int i = 0; i < 3; i++) {
            int cy2 = y0 + 10 + i * 40;
            fb_rrect(fb, cx2, cy2, cw2, 34, 4.0f, 0x070E1Bu, 1.0f);
            fb_rrect_border(fb, cx2, cy2, cw2, 34, 4.0f, 1.0f, dim_c(cc[i], 0.72f), 0.92f);
            fb_text_center(fb, cx2 + cw2 / 2, cy2 + 6, cl[i], cc[i], 1);
            fb_text_center(fb, cx2 + cw2 / 2, cy2 + 19, i == 2 ? "OPEN / READY" : st->k_val[i + 1], i == 2 ? 0x64748Bu : C_WHITE, 1);
        }
    }
}

static void draw_home_stage(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    /* HOME 2/3: 4 FX-standard macro stage cards (GAIN, TILT, WIDTH, PUNCH) */
    float t = st->t, pk = st->peak;
    uint32_t ac = theme_accent_col(st);
    int cw = (pw - 30) / 4;
    for (int i = 0; i < 4; i++) {
        int bx = x0 + 6 + i * (cw + 6), by = y0 + 10, ch = ph - 18;
        float cx = bx + cw * 0.5f, cy = by + 46.0f;
        uint32_t col = i == 0 ? ac : (i == 1 ? C_SKY : (i == 2 ? C_PURPLE : C_AMBER));
        float base_norm = st->k_pct[i];
        int lfo_tid = (i == 0) ? 3 : ((i == 2) ? 23 : -1);
        int lfo_on = (lfo_tid >= 0) && gfx_lfo_has_target(st, lfo_tid);
        float norm = lfo_on ? clamp01(base_norm + gfx_lfo_mod(st, lfo_tid) * 0.36f) : base_norm;
        fb_rrect(fb, bx, by, cw, ch, 5.0f, 0x070E1Bu, 1.0f);
        fb_rrect_border(fb, bx, by, cw, ch, 5.0f, 1.2f, dim_c(col, 0.72f), 1.0f);
        fb_glow(fb, cx, cy, 20.0f + pk * 10.0f, col, 0.2f + norm * 0.2f);
        if (i == 0) {
            float r = 10.0f + norm * 12.0f + pk * 6.0f;
            fb_arc(fb, cx, cy, 22.0f, 2.2f, 135.0f, 270.0f, C_TRACK, 1.0f, NULL, NULL);
            fb_arc(fb, cx, cy, 22.0f, 3.0f, 135.0f, 10.0f + norm * 260.0f, col, 1.0f, NULL, NULL);
            fb_circle(fb, cx, cy, r * 0.35f, C_WHITE, 0.95f);
        } else if (i == 1) {
            float ang = (norm - 0.5f) * 0.9f + sinf(t * 2.0f) * 0.08f;
            fb_line(fb, cx - cosf(ang) * 22.0f, cy - sinf(ang) * 22.0f, cx + cosf(ang) * 22.0f, cy + sinf(ang) * 22.0f, 3.0f, col, 1.0f);
            fb_circle(fb, cx, cy, 3.5f, C_WHITE, 1.0f);
        } else if (i == 2) {
            float w = 8.0f + norm * 18.0f;
            fb_ell_rot(fb, cx, cy, w, 12.0f, t * 1.4f, col, 0.55f);
            fb_ell_rot(fb, cx, cy, w, 12.0f, -t * 1.4f, C_WHITE, 0.35f);
        } else {
            float phs = fmodf(t * 2.2f, 1.0f);
            fb_ring(fb, cx, cy, 6.0f + phs * 18.0f, 2.2f, col, (1.0f - phs) * (0.5f + norm * 0.5f));
            fb_circle(fb, cx, cy, 5.0f + pk * 6.0f, C_WHITE, 1.0f);
        }
        fb_text_center(fb, bx + cw / 2, by + 82, st->k_lbl[i], C_WHITE, 1);
        fb_text_center(fb, bx + cw / 2, by + 95, st->k_val[i], col, 1);
        int bw = cw - 16;
        fb_rrect(fb, bx + 8, by + ch - 12, bw, 5, 2.0f, C_TRACK, 1.0f);
        if ((int)(bw * base_norm) > 1) fb_rrect(fb, bx + 8, by + ch - 12, (int)(bw * base_norm), 5, 2.0f, col, 1.0f);
        if (lfo_on) {
            int mx = bx + 8 + (int)(bw * norm);
            fb_rect(fb, mx - 1, by + ch - 14, 3, 9, C_MINT);
            fb_circle(fb, bx + cw - 9, by + 9, 2.4f, C_MINT, 0.95f);
        }
    }
}

static void draw_vu_meter(uint32_t *fb, int x, int y, int w, int h, float pl, float pr, float gr) {
    pl = clamp01(pl);
    pr = clamp01(pr);
    gr = clamp01(gr);
    int bar_h = (h - 2) / 2;
    if (bar_h < 2) bar_h = 2;
    int y_l = y;
    int y_r = y + bar_h + 2;
    fb_rrect(fb, x, y_l, w, bar_h, 1.5f, 0x0A1422u, 0.95f);
    fb_rrect(fb, x, y_r, w, bar_h, 1.5f, 0x0A1422u, 0.95f);
    int segs = (w >= 80) ? 20 : ((w >= 48) ? 12 : 8);
    float sw = (float)(w - 2) / (float)segs;
    for (int ch = 0; ch < 2; ch++) {
        float lv = (ch == 0) ? pl : pr;
        int cy = (ch == 0) ? y_l : y_r;
        int lit = (int)(lv * (float)segs + 0.35f);
        for (int i = 0; i < segs; i++) {
            int sx = x + 1 + (int)(i * sw);
            int bw = (int)sw - 1;
            if (bw < 2) bw = 2;
            uint32_t sc = (i >= (segs * 4) / 5) ? 0xEF4444u : ((i >= (segs * 3) / 5) ? 0xFBBF24u : 0x22C55Eu);
            if (i < lit) fb_rect(fb, sx, cy, bw, bar_h, sc);
            else fb_rect(fb, sx, cy, bw, bar_h, dim_c(sc, 0.14f));
        }
    }
    if (gr > 0.015f) {
        int gw = (int)(w * gr);
        if (gw < 2) gw = 2;
        fb_rect(fb, x + w - gw, y_r + bar_h + 1, gw, 2, 0xF97316u);
    }
}

static void draw_home_mix(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    /* v22: 3-page Pro Mixer: 0=LEVELS (upgraded stereo animated), 1=MASTER BUS (producer mix), 2=DRUM DUCK */
    float t = st->t, pk = clamp01(st->peak), np = clamp01(st->note_pulse), dp = clamp01(st->drum_pulse);
    uint32_t th_ac = theme_accent_col(st);

    if (st->mixer_sub == 1) {
        /* 2/3 MASTER BUS: Live Tilt EQ + Stereo Vectorscope + Punch/Limiter GR + Presets */
        fb_text(fb, x0 + 12, y0 + 7, "MIXER 2/3  MASTER BUS", th_ac, 1);
        draw_vu_meter(fb, x0 + pw - 124, y0 + 7, 72, 10, st->peak_l, st->peak_r, st->lim_gr);
        fb_text_right(fb, x0 + pw - 12, y0 + 7, st->playing ? "LIVE" : "IDLE", st->playing ? C_GREEN : C_SEC, 1);

        int top_y = y0 + 25, ch = ph - 40;
        int c1w = 138, c2w = 148, c3w = pw - 38 - c1w - c2w;
        int c1x = x0 + 10, c2x = c1x + c1w + 9, c3x = c2x + c2w + 9;

        /* Card 1: Tilt EQ Curve */
        fb_rrect(fb, c1x, top_y, c1w, ch, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, c1x, top_y, c1w, ch, 4.0f, 1.0f, dim_c(C_CYAN, 0.7f), 0.9f);
        fb_text_center(fb, c1x + c1w / 2, top_y + 5, "TILT EQ", C_CYAN, 1);
        int eq_mid = top_y + ch / 2 + 2;
        fb_rect(fb, c1x + 8, eq_mid, c1w - 16, 1, 0x243B55u);
        float tilt_n = fmaxf(-1.0f, fminf(1.0f, st->tilt / 7.0f));
        float px0 = 0.0f, py0 = 0.0f;
        for (int i = 0; i <= 24; i++) {
            float u = (float)i / 24.0f;
            float s = (u * 2.0f - 1.0f) * tilt_n;
            float xx = c1x + 10.0f + u * (c1w - 20.0f);
            float yy = eq_mid - s * 22.0f - sinf(t * 3.5f + u * 5.0f) * pk * 6.0f;
            if ((i & 1) == 0) {
                int yt = (int)fminf(yy, (float)eq_mid);
                int hh = (int)fabsf(yy - (float)eq_mid);
                if (hh > 1) fb_rect_blend(fb, (int)xx, yt, 2, hh, u < 0.5f ? C_CYAN : C_AMBER, 0.22f);
            }
            if (i > 0) fb_line(fb, px0, py0, xx, yy, 2.0f, lerp_col(C_CYAN, C_AMBER, u), 0.95f);
            px0 = xx; py0 = yy;
        }
        fb_text_center(fb, c1x + c1w / 2, top_y + ch - 13, st->k_val[0], C_WHITE, 1);

        /* Card 2: M/S Stereo Width Vectorscope + Pan Mode */
        fb_rrect(fb, c2x, top_y, c2w, ch, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, c2x, top_y, c2w, ch, 4.0f, 1.0f, dim_c(C_MINT, 0.7f), 0.9f);
        fb_text_center(fb, c2x + c2w / 2, top_y + 5, "M/S WIDTH", C_MINT, 1);
        float vcx = c2x + c2w * 0.5f, vcy = top_y + ch * 0.50f;
        float wn = clamp01(st->width / 200.0f);
        fb_ring(fb, vcx, vcy, 29.0f, 1.0f, 0x1E3A5Fu, 0.7f);
        fb_line(fb, vcx - 26, vcy, vcx + 26, vcy, 1.0f, 0x1E3A5Fu, 0.5f);
        fb_line(fb, vcx, vcy - 26, vcx, vcy + 26, 1.0f, 0x1E3A5Fu, 0.5f);
        float sx0 = vcx, sy0 = vcy;
        for (int i = 0; i <= 32; i++) {
            float a = (float)i / 32.0f * 6.28318f + t * 1.4f;
            float amp = 10.0f + pk * 18.0f + np * 6.0f;
            float xx = vcx + sinf(a * 2.0f + t) * amp * (0.20f + wn * 0.95f);
            float yy = vcy + cosf(a * 3.0f - t * 0.7f) * amp * 0.78f;
            if (i > 0) fb_line(fb, sx0, sy0, xx, yy, 1.4f, lerp_col(C_MINT, C_CYAN, (float)i / 32.0f), 0.85f);
            sx0 = xx; sy0 = yy;
        }
        char pmb[24];
        snprintf(pmb, sizeof(pmb), "PAN:%s", st->k_val[4][0] ? st->k_val[4] : "OFF");
        fb_text_center(fb, c2x + c2w / 2, top_y + ch - 13, pmb, C_WHITE, 1);

        /* Card 3: Punch / Limiter GR Arc + Presets */
        fb_rrect(fb, c3x, top_y, c3w, ch, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, c3x, top_y, c3w, ch, 4.0f, 1.0f, dim_c(C_AMBER, 0.75f), 0.9f);
        fb_text_center(fb, c3x + c3w / 2, top_y + 5, "COMP / LIM", C_AMBER, 1);
        float lcx = c3x + c3w * 0.5f, lcy = top_y + 49.0f;
        float punch_n = clamp01(st->punch / 100.0f);
        float gr_n = clamp01(st->lim_gr * 2.5f + punch_n * pk * 0.45f);
        float tx, ty;
        fb_arc(fb, lcx, lcy, 25.0f, 5.0f, 140.0f, 260.0f, 0x1E293Bu, 1.0f, NULL, NULL);
        fb_arc(fb, lcx, lcy, 25.0f, 5.0f, 140.0f, 260.0f * (0.12f + punch_n * 0.88f), C_AMBER, 0.92f, &tx, &ty);
        if (gr_n > 0.05f) {
            fb_arc(fb, lcx, lcy, 19.0f, 3.0f, 400.0f - gr_n * 220.0f, gr_n * 220.0f, 0xEF4444u, 0.95f, NULL, NULL);
        }
        fb_text_center(fb, (int)lcx, (int)lcy - 3, st->k_val[3], C_WHITE, 1);
        char lmb[24];
        snprintf(lmb, sizeof(lmb), "LIM:%s", st->k_val[5][0] ? st->k_val[5] : "SOFT");
        fb_text_center(fb, c3x + c3w / 2, top_y + ch - 23, lmb, C_AMBER, 1);
        char apm[32];
        snprintf(apm, sizeof(apm), "A:%.6s P:%.6s", st->k_val[6][0] ? st->k_val[6] : "SAME", st->k_val[7][0] ? st->k_val[7] : "SAME");
        fb_text_center(fb, c3x + c3w / 2, top_y + ch - 11, apm, C_SEC, 1);
        return;
    }

    if (st->mixer_sub == 2) {
        /* 3/3 DRUM DUCK: Animated sidechain ducking envelope + ARP/PROG quick tone cards */
        fb_text(fb, x0 + 12, y0 + 7, "MIXER 3/3  DRUM DUCK  (4D:PAGE)", th_ac, 1);
        fb_text_right(fb, x0 + pw - 12, y0 + 7, st->k_val[3], C_ORANGE, 1);

        int gx = x0 + 12, gy = y0 + 25, gw = pw - 166, gh = ph - 40;
        fb_rrect(fb, gx, gy, gw, gh, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, gx, gy, gw, gh, 4.0f, 1.0f, dim_c(C_ORANGE, 0.72f), 0.9f);
        for (int b = 1; b < 4; b++) {
            fb_rect(fb, gx + (gw * b) / 4, gy + 3, 1, gh - 6, 0x16243Au);
        }
        float d_amt = clamp01(st->k_pct[0]);
        float d_rel = 0.25f + clamp01(st->k_pct[2]) * 0.75f;
        float top_l = gy + 22.0f, bot_l = gy + gh - 20.0f;
        float px0 = 0.0f, py0 = 0.0f;
        for (int i = 0; i <= 64; i++) {
            float u = (float)i / 64.0f;
            float beat_u = fmodf(u * 4.0f + t * 0.8f, 1.0f);
            float duck = expf(-beat_u * (5.2f / d_rel)) * d_amt;
            float lvl = 1.0f - duck * (0.85f + dp * 0.15f);
            float xx = gx + 8.0f + u * (gw - 16.0f);
            float yy = bot_l - lvl * (bot_l - top_l);
            if ((i & 1) == 0) fb_rect_blend(fb, (int)xx, (int)yy, 2, (int)(bot_l - yy), lerp_col(0xEF4444u, C_CYAN, lvl), 0.22f);
            if (i > 0) fb_line(fb, px0, py0, xx, yy, 2.2f, lerp_col(C_ORANGE, C_CYAN, lvl), 0.95f);
            px0 = xx; py0 = yy;
        }
        char dk_lbl[72];
        snprintf(dk_lbl, sizeof(dk_lbl), "DUCK %s  SRC:%s  REL:%s", st->k_val[0], st->k_val[1], st->k_val[2]);
        fb_text(fb, gx + 8, gy + 6, dk_lbl, C_WHITE, 1);
        fb_text(fb, gx + 8, gy + gh - 13, "SIDECHAIN PUMP CURVE", C_SEC, 1);

        /* Right: ARP & PROG CUT/DEC tone cards */
        int rx = gx + gw + 8, rw = pw - (rx - x0) - 12, ch2 = (gh - 8) / 2;
        for (int c = 0; c < 2; c++) {
            int cy = gy + c * (ch2 + 8);
            uint32_t tc = c == 0 ? C_ORANGE : C_MINT;
            float cut_n = clamp01(st->k_pct[4 + c * 2]);
            float dec_n = clamp01(st->k_pct[5 + c * 2]);
            fb_rrect(fb, rx, cy, rw, ch2, 4.0f, 0x050C18u, 1.0f);
            fb_rrect_border(fb, rx, cy, rw, ch2, 4.0f, 1.0f, dim_c(tc, 0.78f), 0.9f);
            fb_text(fb, rx + 7, cy + 5, c == 0 ? "ARP TONE" : "PROG TONE", tc, 1);
            char tv[28];
            snprintf(tv, sizeof(tv), "C:%s D:%s", st->k_val[4 + c * 2], st->k_val[5 + c * 2]);
            fb_text(fb, rx + 7, cy + ch2 - 12, tv, C_WHITE, 1);
            int mx0 = rx + 8, mxw = rw - 16, my_b = cy + ch2 - 16, my_h = ch2 - 30;
            float mxp = 0.0f, myp = 0.0f;
            for (int s = 0; s <= 16; s++) {
                float u = (float)s / 16.0f;
                float env = expf(-u * (4.0f - dec_n * 2.8f));
                float xx = mx0 + u * mxw;
                float yy = my_b - env * (0.25f + cut_n * 0.75f) * my_h;
                if (s > 0) fb_line(fb, mxp, myp, xx, yy, 1.8f, tc, 0.92f);
                mxp = xx; myp = yy;
            }
        }
        return;
    }

    /* 1/3 LEVELS: Upgraded pro 4-track stereo split LED meters + peak hold + glow caps */
    const char *lbls[4] = { "SYNTH", "ARP", "PROG", "DRUMS" };
    const char *grps[4] = { "A", "B", "C", "D" };
    float vals[4] = { st->synth_lvl, st->arp_lvl, st->prog_lvl, st->drum_lvl };
    float snds[4] = { st->synth_fx_send, st->arp_fx_send, st->prog_fx_send, -1.0f };
    uint32_t cols[4] = { C_CYAN, C_ORANGE, C_MINT, C_GREEN };
    float react[4] = {
        0.55f + np * 0.45f + st->peak_l * 0.15f,
        0.48f + np * 0.36f + st->band_mid * 0.28f,
        0.45f + pk * 0.42f + st->band_low * 0.22f,
        0.42f + dp * 0.58f
    };

    fb_text(fb, x0 + 12, y0 + 7, "MIXER 1/3  LEVELS  (4D:NEXT)", th_ac, 1);
    draw_vu_meter(fb, x0 + pw - 146, y0 + 7, 92, 10, st->peak_l, st->peak_r, st->lim_gr);
    fb_text_right(fb, x0 + pw - 12, y0 + 7, st->playing ? "PLAY" : "IDLE", st->playing ? C_GREEN : C_SEC, 1);

    int bar_top = y0 + 24;
    int bar_h = ph - 59;
    int col_w = (pw - 86) / 4;
    /* Subtle horizontal dB gridlines behind meters */
    for (int g = 0; g <= 4; g++) {
        int gy = bar_top + (bar_h * g) / 4;
        fb_rect(fb, x0 + 34, gy, pw - 50, 1, (g == 0) ? 0x334155u : 0x101E30u);
    }
    for (int i = 0; i < 4; i++) {
        int cx = x0 + 36 + i * col_w + col_w / 2;
        int muted = (st->mute_mask & (1 << i)) != 0;
        float lvl = clamp01(vals[i] / 100.0f);
        float sh_l = 0.5f + 0.5f * sinf(t * (4.2f + i * 1.1f));
        float sh_r = 0.5f + 0.5f * cosf(t * (3.7f + i * 0.9f));
        /* Meter follows true fader height so 100% reaches all 14 LED segments cleanly, with gentle audio pulse */
        float mod_l = 0.96f + 0.04f * (react[i] * sh_l);
        float mod_r = 0.95f + 0.05f * (react[i] * sh_r);
        float live_l = muted ? 0.0f : clamp01(lvl * mod_l + pk * 0.04f);
        float live_r = muted ? 0.0f : clamp01(lvl * mod_r + st->peak_r * 0.04f);
        if (!muted && vals[i] >= 99.5f) { live_l = 1.0f; live_r = 1.0f; }
        uint32_t bc = muted ? 0xEF4444u : cols[i];

        int bw = 42, bx = cx - bw / 2;
        fb_rrect(fb, bx, bar_top, bw, bar_h, 4.0f, muted ? 0x260808u : 0x050C18u, 1.0f);
        fb_rrect_border(fb, bx, bar_top, bw, bar_h, 4.0f, 1.0f, muted ? 0xEF4444u : dim_c(cols[i], 0.62f), 0.92f);

        /* Dual L/R segmented LED bars */
        int segs = 14;
        int seg_h = (bar_h - 8) / segs;
        for (int s = 0; s < segs; s++) {
            float su = (float)(s + 1) / (float)segs;
            int sy = bar_top + bar_h - 4 - (s + 1) * seg_h;
            uint32_t sc = muted ? 0x551212u : (su > 0.86f ? 0xEF4444u : (su > 0.68f ? C_AMBER : bc));
            int on_l = (!muted && su <= live_l + 0.02f);
            int on_r = (!muted && su <= live_r + 0.02f);
            fb_rrect(fb, bx + 4, sy + 1, 15, seg_h - 2, 1.5f, on_l ? sc : 0x0E1A2Bu, on_l ? 0.95f : 0.7f);
            fb_rrect(fb, bx + 23, sy + 1, 15, seg_h - 2, 1.5f, on_r ? sc : 0x0E1A2Bu, on_r ? 0.95f : 0.7f);
        }
        /* Peak hold glow caps */
        if (!muted && (live_l > 0.05f || live_r > 0.05f)) {
            int pky_l = bar_top + 2 + (int)((1.0f - clamp01(live_l)) * (bar_h - 6));
            int pky_r = bar_top + 2 + (int)((1.0f - clamp01(live_r)) * (bar_h - 6));
            fb_rect(fb, bx + 4, pky_l, 15, 2, C_WHITE);
            fb_rect(fb, bx + 23, pky_r, 15, 2, C_WHITE);
        }
        /* White fader level notch showing exact knob position */
        int cap_y = bar_top + 2 + (int)((1.0f - lvl) * (bar_h - 6));
        fb_rect(fb, bx - 4, cap_y, 5, 2, muted ? 0x991B1Bu : C_WHITE);
        fb_rect(fb, bx + bw - 1, cap_y, 5, 2, muted ? 0x991B1Bu : C_WHITE);

        char lt[16], stxt[16];
        snprintf(lt, sizeof(lt), "%s:%s", grps[i], lbls[i]);
        fb_text_center(fb, cx, bar_top + bar_h + 4, lt, muted ? 0xF87171u : C_WHITE, 1);
        if (muted) snprintf(stxt, sizeof(stxt), "MUTE");
        else if (snds[i] >= 0.0f) snprintf(stxt, sizeof(stxt), "%d%% S%d", (int)(vals[i] + 0.5f), (int)(snds[i] + 0.5f));
        else snprintf(stxt, sizeof(stxt), "%d%% DRY", (int)(vals[i] + 0.5f));
        fb_text_center(fb, cx, bar_top + bar_h + 16, stxt, muted ? 0xEF4444u : cols[i], 1);
    }
    fb_text(fb, x0 + 10, bar_top, " 0", C_SEC, 1);
    fb_text(fb, x0 + 10, bar_top + bar_h / 2 - 3, "-6", C_SEC, 1);
    fb_text(fb, x0 + 6, bar_top + bar_h - 8, "-INF", 0x475569u, 1);
}

static void draw_rec_panel(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    static const int BAR_OPTS[5] = { 1, 2, 4, 8, 16 };
    int bi = st->rec_bars; if (bi < 0 || bi > 4) bi = 2;
    int total_bars = BAR_OPTS[bi];
    int cur_bar = st->rec_cur_bar;
    if (cur_bar < 0) cur_bar = 0;
    if (cur_bar >= total_bars) cur_bar = total_bars - 1;

    float pulse = 0.65f + 0.35f * sinf(st->t * 7.2f);
    char banner[48];
    uint32_t bcol = 0x94A3B8u;
    uint32_t bbg = 0x0B1526u;
    if (st->rec_count_left > 0) {
        snprintf(banner, sizeof(banner), "COUNT-IN: %d", st->rec_count_left);
        bcol = C_AMBER;
        bbg = 0x451A03u;
    } else if (st->recording) {
        snprintf(banner, sizeof(banner), "RECORDING BAR %d/%d", cur_bar + 1, total_bars);
        bcol = 0xEF4444u;
        bbg = lerp_col(0x450A0Au, 0x7F1D1Du, pulse);
    } else {
        snprintf(banner, sizeof(banner), "SYNTH REC  %d BAR LOOP", total_bars);
        bcol = 0xF87171u;
        bbg = 0x1E0D14u;
    }
    fb_rrect(fb, x0 + 12, y0 + 9, pw - 24, 30, 5.0f, bbg, 0.96f);
    fb_rrect_border(fb, x0 + 12, y0 + 9, pw - 24, 30, 5.0f, 1.5f, bcol, 0.95f);
    fb_circle(fb, x0 + 28.0f, y0 + 24.0f, 5.5f, bcol, st->recording ? pulse : 0.7f);
    fb_text_center(fb, x0 + pw / 2 + 4, y0 + 17, banner, C_WHITE, 2);

    /* Bar progress segments (supports up to 16 bars!) */
    int seg_gap = total_bars >= 16 ? 2 : 5;
    int seg_w = (pw - 24 - (total_bars - 1) * seg_gap) / total_bars;
    for (int i = 0; i < total_bars; i++) {
        int sx = x0 + 12 + i * (seg_w + seg_gap);
        int active = st->recording && st->rec_count_left == 0 && (i == cur_bar);
        int past = st->recording && st->rec_count_left == 0 && (i < cur_bar);
        uint32_t sc = active ? 0xEF4444u : (past ? 0x991B1Bu : 0x101E32u);
        fb_rrect(fb, sx, y0 + 47, seg_w, 12, 2.5f, sc, 1.0f);
        fb_rrect_border(fb, sx, y0 + 47, seg_w, 12, 2.5f, 1.0f, active ? C_WHITE : C_BORDER, active ? 0.95f : 0.7f);
    }

    const char *clbl[4] = { "BARS", "AUTO ARM", "REC MODE", "METRONOME" };
    char cval[4][16];
    snprintf(cval[0], sizeof(cval[0]), "%d BAR%s", total_bars, total_bars == 1 ? "" : "S");
    snprintf(cval[1], sizeof(cval[1]), "%s", st->rec_auto_arm ? "ON" : "OFF");
    snprintf(cval[2], sizeof(cval[2]), "%s", st->rec_quant ? "FREE" : "QUANT");
    snprintf(cval[3], sizeof(cval[3]), "%s", st->metro_on ? "ON" : "OFF");
    uint32_t ccol[4] = { 0xEF4444u, st->rec_auto_arm ? C_AMBER : C_SEC, C_CYAN, st->metro_on ? C_GREEN : C_SEC };
    int cw = (pw - 36) / 4;
    for (int i = 0; i < 4; i++) {
        int cx = x0 + 10 + i * (cw + 5);
        int cy = y0 + 68;
        fb_rrect(fb, cx, cy, cw, 54, 4.0f, 0x0A1322u, 1.0f);
        fb_rrect_border(fb, cx, cy, cw, 54, 4.0f, 1.2f, ccol[i], 0.78f);
        fb_text_center(fb, cx + cw / 2, cy + 10, clbl[i], C_SEC, 1);
        fb_text_center(fb, cx + cw / 2, cy + 30, cval[i], C_WHITE, 1);
        if (i == 3 && st->metro_on) {
            float beat_p = st->playing ? fmodf(st->t * (fmaxf(60.0f, st->bpm_exact) / 60.0f), 1.0f) : 0.8f;
            float bp = 1.0f - clamp01(beat_p * 3.0f);
            fb_circle(fb, cx + cw - 12.0f, cy + 12.0f, 3.5f, C_GREEN, 0.35f + bp * 0.65f);
        }
    }

    fb_text_center(fb, x0 + pw / 2, y0 + ph - 14, "SYNTH ONLY  |  TAP REC: EXIT  |  HOLD REC: CLEAR LOOP", C_SEC, 1);
}

static void draw_vol_overlay(uint32_t *fb, const StarfishGfxState *st) {
    int bx = 56, by = 64, bw = SF_W - 112, bh = 122;
    fb_glow(fb, SF_W * 0.5f, by + bh * 0.5f, 88.0f, C_CYAN, 0.22f);
    fb_rrect(fb, bx, by, bw, bh, 7.0f, 0x040B16u, 0.97f);
    fb_rrect_border(fb, bx, by, bw, bh, 7.0f, 2.0f, C_CYAN, 1.0f);
    fb_text_center(fb, SF_W / 2, by + 10, "MASTER VOLUME", C_CYAN, 1);

    char db_txt[24];
    float db = st->master_gain_db;
    if (db <= -23.95f) snprintf(db_txt, sizeof(db_txt), "-INF dB");
    else snprintf(db_txt, sizeof(db_txt), "%+.1f dB", db);
    fb_text_center(fb, SF_W / 2, by + 28, db_txt, C_WHITE, 3);

    float pct = clamp01((db + 24.0f) / 30.0f);
    int mx = bx + 24, mw = bw - 48;
    fb_rrect(fb, mx, by + 62, mw, 10, 4.0f, 0x102034u, 1.0f);
    int fw = (int)(mw * pct);
    if (fw > 2) {
        uint32_t lc = (db > 1.5f) ? 0xF97316u : C_CYAN;
        fb_rrect(fb, mx, by + 62, fw, 10, 4.0f, lc, 1.0f);
    }

    fb_text(fb, mx, by + 81, "L/R", C_SEC, 1);
    draw_vu_meter(fb, mx + 26, by + 80, mw - 26, 14, st->peak_l, st->peak_r, st->lim_gr);
    if (st->lim_gr > 0.02f) {
        char grs[16];
        snprintf(grs, sizeof(grs), "GR -%.1f", st->lim_gr * 12.0f);
        fb_text_right(fb, mx + mw, by + 99, grs, 0xF97316u, 1);
    }
    fb_text(fb, mx, by + 100, "4D: ADJUST  |  VOL: CLOSE", C_SEC, 1);
}

static void draw_tempo_overlay(uint32_t *fb, const StarfishGfxState *st) {
    int bx = 66, by = 68, bw = SF_W - 132, bh = 114;
    fb_glow(fb, SF_W * 0.5f, by + bh * 0.5f, 82.0f, C_AMBER, 0.20f);
    fb_rrect(fb, bx, by, bw, bh, 7.0f, 0x070B14u, 0.97f);
    fb_rrect_border(fb, bx, by, bw, bh, 7.0f, 2.0f, C_AMBER, 1.0f);
    fb_text_center(fb, SF_W / 2, by + 11, "MASTER TEMPO", C_AMBER, 1);

    float bpm = st->bpm_exact > 1.0f ? st->bpm_exact : (float)st->bpm;
    char bt[24];
    snprintf(bt, sizeof(bt), "%.1f BPM", bpm);
    fb_text_center(fb, SF_W / 2, by + 35, bt, C_WHITE, 3);

    float beat_p = fmodf(st->t * (bpm / 60.0f), 1.0f);
    float pulse = 1.0f - clamp01(beat_p * 3.5f);
    fb_circle(fb, SF_W * 0.5f, by + 76.0f, 6.0f + pulse * 2.5f, st->playing ? C_GREEN : C_AMBER, 0.35f + pulse * 0.65f);
    fb_text_center(fb, SF_W / 2, by + 93, "4D: +-1.0  |  SHIFT+4D: +-0.1", C_SEC, 1);
}

static void draw_swing_overlay(uint32_t *fb, const StarfishGfxState *st) {
    int bx = 66, by = 68, bw = SF_W - 132, bh = 114;
    fb_glow(fb, SF_W * 0.5f, by + bh * 0.5f, 82.0f, C_CYAN, 0.22f);
    fb_rrect(fb, bx, by, bw, bh, 7.0f, 0x070B14u, 0.97f);
    fb_rrect_border(fb, bx, by, bw, bh, 7.0f, 2.0f, C_CYAN, 1.0f);
    fb_text_center(fb, SF_W / 2, by + 11, "GLOBAL SWING (DRUMS + ARP + LOOP)", C_CYAN, 1);

    float sw = st->swing_pct;
    if (sw < 50.0f) sw = 50.0f;
    if (sw > 75.0f) sw = 75.0f;
    char stxt[24];
    snprintf(stxt, sizeof(stxt), "%d%%", (int)(sw + 0.5f));
    fb_text_center(fb, SF_W / 2, by + 35, stxt, C_WHITE, 3);

    int mw = bw - 60, mx = bx + 30;
    float norm = (sw - 50.0f) / 25.0f;
    fb_rrect(fb, mx, by + 72, mw, 10, 4.0f, C_TRACK, 1.0f);
    int fw = (int)(mw * norm);
    if (fw > 2) fb_rrect(fb, mx, by + 72, fw, 10, 4.0f, C_CYAN, 1.0f);
    fb_text_center(fb, SF_W / 2, by + 93, "4D: ADJUST  |  SWING: CLOSE", C_SEC, 1);
}

static void draw_save_panel(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    /* Pure 128-slot Bank X selector (X000..X127) with ZERO knob parameters + overwrite modal */
    float t = st->t;
    int slot = ((st->save_slot % 128) + 128) % 128;
    int used = st->bank_x_used[slot];
    int confirm = st->save_confirm != 0;
    char hdr[64];
    snprintf(hdr, sizeof(hdr), "SAVE TO BANK X%03d  %s", slot, used ? "[OCCUPIED]" : "[EMPTY]");
    fb_text(fb, x0 + 12, y0 + 10, hdr, used ? C_AMBER : C_GREEN, 1);
    fb_text_right(fb, x0 + pw - 12, y0 + 10, "ALL PARAMS SAVED TOGETHER", C_SEC, 1);
    fb_rect(fb, x0 + 10, y0 + 23, pw - 20, 1, C_BORDER);

    /* Generous 16x8 = 128-slot Bank X matrix with row offset labels (00..112) */
    int cols = 16, rows = 8;
    int label_w = 24;
    int grid_x = x0 + 10 + label_w;
    int grid_w = pw - 20 - label_w;
    int cell_w = (grid_w - (cols - 1) * 3) / cols;
    int cell_h = (ph - 52 - (rows - 1) * 3) / rows;
    int oy = y0 + 29;
    float pulse = 0.65f + 0.35f * sinf(t * 5.2f);
    for (int r = 0; r < rows; r++) {
        char rlbl[8];
        snprintf(rlbl, sizeof(rlbl), "%03d", r * cols);
        fb_text(fb, x0 + 9, oy + r * (cell_h + 3) + (cell_h - 7) / 2, rlbl, (slot / cols == r) ? C_AMBER : 0x475569u, 1);
    }
    for (int i = 0; i < 128; i++) {
        int c = i % cols, r = i / cols;
        int sx = grid_x + c * (cell_w + 3), sy = oy + r * (cell_h + 3);
        int sel = (i == slot);
        int u = st->bank_x_used[i];
        uint32_t bg = sel ? C_AMBER : (u ? 0x166534u : 0x0A1322u);
        uint32_t bd = sel ? C_WHITE : (u ? 0x22C55Eu : 0x1E293Bu);
        fb_rrect(fb, sx, sy, cell_w, cell_h, 2.5f, bg, sel ? (0.85f + 0.15f * pulse) : 1.0f);
        if (sel) {
            fb_rrect_border(fb, sx - 1, sy - 1, cell_w + 2, cell_h + 2, 3.0f, 1.5f, C_WHITE, 1.0f);
        } else if (u) {
            fb_rrect_border(fb, sx, sy, cell_w, cell_h, 2.5f, 0.8f, bd, 0.65f);
        }
        if (sel && cell_w >= 20 && cell_h >= 12) {
            char sn[6];
            snprintf(sn, sizeof(sn), "%02d", i % 100);
            fb_text_center(fb, sx + cell_w / 2, sy + (cell_h - 7) / 2, sn, 0x040812u, 1);
        }
    }
    fb_text_center(fb, x0 + pw / 2, y0 + ph - 14, "TURN:+/-1   L/R:+/-4   U/D:+/-16   PUSH:SAVE   STOP:CANCEL", C_SEC, 1);

    if (confirm) {
        int mw = 316, mh = 96;
        int mx = x0 + (pw - mw) / 2;
        int my = y0 + (ph - mh) / 2;
        fb_rect_blend(fb, x0, y0, pw, ph, 0x000000u, 0.58f);
        fb_glow(fb, mx + mw * 0.5f, my + mh * 0.5f, 120.0f, C_AMBER, 0.22f);
        fb_rrect(fb, mx, my, mw, mh, 6.0f, 0x070C17u, 0.99f);
        fb_rrect_border(fb, mx, my, mw, mh, 6.0f, 2.0f, C_AMBER, 1.0f);
        char title[48];
        snprintf(title, sizeof(title), "OVERWRITE BANK X%03d?", slot);
        fb_text_center(fb, mx + mw / 2, my + 16, title, C_AMBER, 2);
        fb_text_center(fb, mx + mw / 2, my + 39, "EXISTING PATCH WILL BE REPLACED", C_SEC, 1);
        /* Two clean choice buttons */
        int bw = 136, bh = 28;
        int bx1 = mx + 16, bx2 = mx + mw - 16 - bw, by = my + 56;
        fb_rrect(fb, bx1, by, bw, bh, 4.0f, 0x78350Fu, 1.0f);
        fb_rrect_border(fb, bx1, by, bw, bh, 4.0f, 1.5f, C_AMBER, 1.0f);
        fb_text_center(fb, bx1 + bw / 2, by + 10, "1 / PUSH: OVERWRITE", C_WHITE, 1);
        fb_rrect(fb, bx2, by, bw, bh, 4.0f, 0x0F172Au, 1.0f);
        fb_rrect_border(fb, bx2, by, bw, bh, 4.0f, 1.2f, C_CYAN, 0.95f);
        fb_text_center(fb, bx2 + bw / 2, by + 10, "2 / STOP: CANCEL", C_WHITE, 1);
    }
}

static void draw_lock_panel(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    /* 16 colour-coded Save / Recall / Clear / Chain slots mapped 1:1 to all 16 Maschine+ pads */
    static const uint32_t LOCK_COLS[16] = {
        0x22D3EEu, 0x14B8A6u, 0x4ADE80u, 0xA3E635u,
        0xFACC15u, 0xFB923Cu, 0xF97316u, 0xEF4444u,
        0xFB7185u, 0xF472B6u, 0xE879F9u, 0xD946EFu,
        0xC084FCu, 0x818CF8u, 0x60A5FAu, 0xE2E8F0u
    };
    int mode = st->lock_mode & 3; /* 0=SAVE, 1=RECALL, 2=CLEAR, 3=CHAIN */
    int sel_slot = ((st->lock_slot % 16) + 16) % 16;
    static const char *MODE_NM[4] = { "SAVE", "RECALL", "CLEAR", "CHAIN" };
    static const uint32_t MODE_COL[4] = { C_ORANGE, C_GREEN, 0xEF4444u, C_CYAN };
    uint32_t mcol = MODE_COL[mode];

    /* Top 4 buttons: 1:SAVE (Orange) | 2:RECALL (Green) | 3:CLEAR (Red) | 4:CHAIN (Cyan) */
    const char *btns[4] = { "1:SAVE", "2:RECALL", "3:CLEAR", "4:CHAIN" };
    int bw = (pw - 36) / 4;
    for (int i = 0; i < 4; i++) {
        int bx = x0 + 10 + i * (bw + 5);
        int act = (i == mode) || (i == 3 && (st->chain_holding || st->chain_active));
        uint32_t bc = MODE_COL[i];
        fb_rrect(fb, bx, y0 + 5, bw, 17, 3.0f, act ? dim_c(bc, 0.38f) : C_CARD_ALT, 1.0f);
        fb_rrect_border(fb, bx, y0 + 5, bw, 17, 3.0f, act ? 1.6f : 1.0f, act ? bc : C_BORDER, 1.0f);
        fb_text_center(fb, bx + bw / 2, y0 + 9, btns[i], act ? C_WHITE : bc, 1);
    }

    /* Chain readout placed IMMEDIATELY BELOW the top 4 M+ buttons! */
    int chain_y = y0 + 25;
    if (st->chain_len > 0) {
        char cstr[64] = "";
        int off = 0;
        int show = st->chain_len > 10 ? 10 : st->chain_len;
        for (int i = 0; i < show && off < 54; i++) {
            off += snprintf(cstr + off, sizeof(cstr) - off, "%s%s%d", i > 0 ? " > " : "",
                            (st->chain_active && i == (st->chain_pos % st->chain_len)) ? "(" : "",
                            st->chain_slots[i] + 1);
            if (st->chain_active && i == (st->chain_pos % st->chain_len) && off < 60)
                off += snprintf(cstr + off, sizeof(cstr) - off, ")");
        }
        if (st->chain_len > 10 && off < 58) snprintf(cstr + off, sizeof(cstr) - off, "+%d", st->chain_len - 10);
        fb_rrect(fb, x0 + 10, chain_y, pw - 20, 14, 3.0f, 0x061624u, 1.0f);
        fb_rrect_border(fb, x0 + 10, chain_y, pw - 20, 14, 3.0f, 1.0f, C_CYAN, 0.72f);
        fb_text(fb, x0 + 16, chain_y + 3, st->chain_holding ? "CHAINING:" : "CHAIN:", C_CYAN, 1);
        fb_text(fb, x0 + 72, chain_y + 3, cstr, C_WHITE, 1);
    }

    /* 4x4 grid matching physical Maschine+ pads (Row 0 top = L13..L16, Row 3 bottom = L01..L04) */
    static const int PAD_ROWS[4][4] = { {12,13,14,15}, {8,9,10,11}, {4,5,6,7}, {0,1,2,3} };
    int gy0 = y0 + (st->chain_len > 0 ? 42 : 27);
    int cw = (pw - 36) / 4, ch = (y0 + ph - 16 - gy0) / 4;
    for (int r = 0; r < 4; r++) {
        for (int c = 0; c < 4; c++) {
            int idx = PAD_ROWS[r][c];
            int sx = x0 + 10 + c * (cw + 5), sy = gy0 + r * ch;
            int used = st->lock_used[idx];
            int is_sel = (idx == sel_slot);
            int in_cur_ch = (st->chain_active && st->chain_len > 0 && st->chain_slots[st->chain_pos % st->chain_len] == idx);
            int is_arm = (mode == 0 && st->lock_save_arm == idx);
            uint32_t scol = LOCK_COLS[idx];
            /* Empty slots stay completely UNFILLED (hollow border only)! */
            if (is_arm) {
                float ap = 0.45f + 0.55f * (0.5f + 0.5f * sinf(st->t * 10.0f));
                fb_rrect(fb, sx, sy, cw, ch - 3, 3.0f, 0x78350Fu, ap);
            } else if (used) {
                uint32_t bg = dim_c(scol, mode == 2 ? 0.25f : (in_cur_ch ? 0.65f : 0.42f));
                fb_rrect(fb, sx, sy, cw, ch - 3, 3.0f, bg, 1.0f);
            }
            uint32_t brd = is_arm ? 0xFBBF24u : (in_cur_ch ? C_CYAN : (is_sel ? C_WHITE : (used ? scol : 0x1E293Bu)));
            fb_rrect_border(fb, sx, sy, cw, ch - 3, 3.0f, (is_arm || is_sel || in_cur_ch) ? 1.8f : 1.0f, brd, 1.0f);
            char lbl[16];
            if (is_arm) snprintf(lbl, sizeof(lbl), "2X!");
            else snprintf(lbl, sizeof(lbl), "L%02d", idx + 1);
            fb_text_center(fb, sx + cw / 2, sy + ((ch - 3) / 2) - 3, lbl, is_arm ? 0xFEF08Au : (used ? C_WHITE : 0x334155u), 1);
        }
    }
    char ftr[64];
    if (mode == 0 && st->lock_save_arm >= 0) {
        snprintf(ftr, sizeof(ftr), "CLICK L%02d AGAIN TO %s  |  OTHER: CANCEL",
                 st->lock_save_arm + 1, st->lock_used[st->lock_save_arm & 15] ? "OVERWRITE" : "SAVE");
        fb_text_center(fb, x0 + pw / 2, y0 + ph - 12, ftr, 0xFBBF24u, 1);
    } else if (st->chain_active) {
        snprintf(ftr, sizeof(ftr), "CHAIN RUNNING  |  STOP: CANCEL  |  LOCK: EXIT");
        fb_text_center(fb, x0 + pw / 2, y0 + ph - 12, ftr, mcol, 1);
    } else if (mode == 3) {
        snprintf(ftr, sizeof(ftr), "TAP PADS TO CHAIN  |  STOP: CANCEL  |  LOCK: EXIT");
        fb_text_center(fb, x0 + pw / 2, y0 + ph - 12, ftr, mcol, 1);
    } else if (mode == 0) {
        snprintf(ftr, sizeof(ftr), "SAVE MODE: DOUBLE-CLICK SLOT  |  LOCK: EXIT");
        fb_text_center(fb, x0 + pw / 2, y0 + ph - 12, ftr, 0xFBBF24u, 1);
    } else {
        snprintf(ftr, sizeof(ftr), "MODE: %s  |  4:CHAIN  |  LOCK: EXIT", MODE_NM[mode]);
        fb_text_center(fb, x0 + pw / 2, y0 + ph - 12, ftr, mcol, 1);
    }
}

/* ==================== ANIMATED NON-PURPLE YANTRA DRUM VISUALIZER (SEQ) ==================== */

static void draw_starfish_band(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    /* v18: Full-frame high-impact acoustic Drum Resonance Stage (NO YANTRA text, NO purple) */
    static const char *const DN[8] = { "BD", "SD", "CH", "OH", "LT", "HT", "CP", "RS" };
    static const uint32_t R_BG[5]  = { 0x020A12u, 0x0E0702u, 0x020C08u, 0x100405u, 0x020912u };
    static const uint32_t R_C1[5]  = { 0x22D3EEu, 0xFBBF24u, 0x34D399u, 0xFB7185u, 0x38BDF8u };
    static const uint32_t R_C2[5]  = { 0x38BDF8u, 0xF97316u, 0x2DD4BFu, 0xFDBA74u, 0x22D3EEu };
    static const uint32_t R_C3[5]  = { 0xE0F2FEu, 0xFEF08Au, 0xA7F3D0u, 0xFECDD3u, 0xBAE6FDu };

    float t = st->t;
    float d[8];
    float total_e = 0.0f;
    for (int v = 0; v < 8; v++) { d[v] = clamp01(st->drum_hits[v]); total_e += d[v]; }
    float avg_e = clamp01(total_e * 0.25f);
    float kick_e = d[0], snare_e = d[1];
    int sv = st->sel_drum & 7;

    /* Smooth rotating non-purple palette blend */
    float p_pos = fmodf(t * 0.048f + (float)st->vis_hue / 72.0f, 5.0f);
    int pi0 = ((int)p_pos) % 5, pi1 = (pi0 + 1) % 5;
    float pf = p_pos - floorf(p_pos);
    uint32_t bg_tint = lerp_col(R_BG[pi0], R_BG[pi1], pf);
    uint32_t col1 = lerp_col(R_C1[pi0], R_C1[pi1], pf);
    uint32_t col2 = lerp_col(R_C2[pi0], R_C2[pi1], pf);
    uint32_t col3 = lerp_col(R_C3[pi0], R_C3[pi1], pf);

    int stage_h = ph - 22;
    float cx = x0 + pw * 0.5f;
    float cy = y0 + stage_h * 0.50f;
    float stage_rad = (float)stage_h * 0.49f;

    /* Deep tinted stage background */
    fb_vgrad(fb, x0 + 2, y0 + 2, pw - 4, ph - 4, 0x010307u, bg_tint);

    /* Subtle wide acoustic grid sweep lines */
    for (int g = -3; g <= 3; g++) {
        float gy = cy + g * 18.0f;
        if (gy > y0 + 4 && gy < y0 + stage_h - 2) {
            fb_line(fb, (float)(x0 + 8), gy, (float)(x0 + pw - 8), gy, 0.7f, dim_c(col1, 0.16f), 0.35f + avg_e * 0.25f);
        }
    }

    /* Full-frame expanding horizontal kick shockwave rings */
    for (int w = 0; w < 3; w++) {
        float phase = fmodf(t * (st->playing ? 1.05f : 0.32f) + w * 0.333f, 1.0f);
        float rr = 22.0f + phase * (pw * 0.48f);
        float fade = (1.0f - phase) * (0.28f + kick_e * 0.62f + avg_e * 0.22f);
        if (rr < (float)stage_h * 0.52f) {
            fb_ring(fb, cx, cy, rr, 1.4f + kick_e * 1.4f, lerp_col(col1, col3, kick_e * 0.5f), fade);
        }
        /* Wide horizontal wing arcs to fill the 464px width dramatically */
        float lx = cx - rr;
        float rx = cx + rr;
        if (lx > x0 + 10.0f) {
            float wh = (1.0f - phase) * (20.0f + kick_e * 28.0f + snare_e * 14.0f);
            fb_line(fb, lx, cy - wh, lx, cy + wh, 2.0f, col2, fade * 0.85f);
            fb_line(fb, rx, cy - wh, rx, cy + wh, 2.0f, col2, fade * 0.85f);
        }
    }

    /* Giant central acoustic drum membrane halo — dark obsidian core + wide edge-to-edge waves */
    fb_glow(fb, cx, cy, stage_rad * 2.3f + kick_e * 28.0f, col1, 0.22f + avg_e * 0.28f);

    /* 8 BOLD radial harmonic drum spokes fanning outward (elongated to fill wide 464px canvas) */
    float rot_base = t * (st->playing ? 0.20f : 0.05f);
    for (int v = 0; v < 8; v++) {
        float lv = d[v];
        uint32_t vc = DRUM_COLS[v];
        float a_rad = (rot_base + (float)v * 0.785398f);
        float r_in = stage_rad * 0.50f;
        float r_out = stage_rad * (0.72f + lv * 0.58f);
        if (r_out > (float)stage_h * 0.56f) r_out = (float)stage_h * 0.56f;
        float x_scale = 2.05f;
        float sx0 = cx + cosf(a_rad) * r_in * x_scale;
        float sy0 = cy + sinf(a_rad) * r_in * 0.88f;
        float sx1 = cx + cosf(a_rad) * r_out * x_scale;
        float sy1 = cy + sinf(a_rad) * r_out * 0.88f;
        fb_line(fb, sx0, sy0, sx1, sy1, 2.0f + lv * 3.6f, lerp_col(vc, C_WHITE, lv * 0.50f), 0.38f + lv * 0.62f);
        if (lv > 0.14f) {
            fb_glow(fb, sx1, sy1, 9.0f + lv * 16.0f, vc, 0.26f + lv * 0.52f);
        }
        fb_circle(fb, sx1, sy1, 2.2f + lv * 3.2f, lv > 0.52f ? C_WHITE : vc, 0.92f);
    }

    /* Dark obsidian inner stage so layered glowing harmonic ribbons POP dramatically */
    fb_circle(fb, cx, cy, stage_rad * 0.78f, 0x02050Bu, 0.88f);
    fb_ring(fb, cx, cy, stage_rad * (0.94f + kick_e * 0.06f), 1.8f, lerp_col(col1, col3, kick_e * 0.5f), 0.65f + avg_e * 0.30f);

    /* 6 bold multi-echo glowing 10-petal harmonic ribbon waves (non-purple rotating palette!) */
    int pts = 88;
    for (int layer = 5; layer >= 0; layer--) {
        float lf = (float)layer / 5.0f;
        float alpha = (layer == 0) ? 0.98f : (0.14f + (1.0f - lf) * 0.32f);
        float lw = (layer == 0) ? 2.4f : (1.1f + (1.0f - lf) * 0.7f);
        uint32_t lc = (layer == 0) ? col3 : lerp_col(col1, col2, lf);
        float l_rot = t * (st->playing ? 0.42f : 0.12f) - (float)layer * 0.14f;
        float base_rr = stage_rad * (0.48f + kick_e * 0.11f - lf * 0.03f);
        float p_amp = stage_rad * (0.24f + avg_e * 0.20f + snare_e * 0.10f) * (1.0f - lf * 0.08f);
        float px0 = 0.0f, py0 = 0.0f, fx0 = 0.0f, fy0 = 0.0f;
        for (int i = 0; i <= pts; i++) {
            float u = (float)i / (float)pts;
            float ang = u * 6.283185f;
            int di = ((int)(u * 8.0f)) & 7;
            float sc = st->scope[(i * 2) & 127];
            float star = sinf(ang * 10.0f + l_rot * 2.1f) * 0.72f
                       + cosf(ang * 5.0f - l_rot * 1.4f) * (0.28f + d[2] * 0.20f);
            float rr = base_rr + star * p_amp + d[di] * stage_rad * 0.22f + fabsf(sc) * 8.0f;
            float px = cx + cosf(ang + l_rot * 0.22f) * rr * 1.55f;
            float py = cy + sinf(ang + l_rot * 0.22f) * rr * 0.92f;
            if (i == 0) { fx0 = px; fy0 = py; }
            else fb_line(fb, px0, py0, px, py, lw, lc, alpha);
            px0 = px; py0 = py;
        }
        fb_line(fb, px0, py0, fx0, fy0, lw, lc, alpha);
    }

    /* Crisp tiny glowing center pinpoint (NOT a flat white ball) */
    fb_glow(fb, cx, cy, 18.0f + kick_e * 18.0f, col1, 0.35f + kick_e * 0.45f);
    fb_ring(fb, cx, cy, 9.0f + kick_e * 10.0f, 1.4f, col3, 0.70f + kick_e * 0.30f);
    fb_circle(fb, cx, cy, 2.4f + kick_e * 2.6f, C_WHITE, 0.95f);

    /* Top-right clear hint only (NO YANTRA label!) */
    fb_text_right(fb, x0 + pw - 8, y0 + 6, "HOLD REC: CLR ALL", 0x94A3B8u, 1);

    /* Clean modern bottom drum activity meter strip (BD..RS) */
    for (int v = 0; v < 8; v++) {
        float lv = d[v];
        int dx = x0 + 24 + v * 54;
        int my_bar = y0 + ph - 18;
        uint32_t vc = DRUM_COLS[v];
        int is_sel = (v == sv);
        fb_rrect(fb, dx, my_bar, 44, 13, 2.5f, lerp_col(0x091322u, dim_c(vc, 0.78f), lv), 1.0f);
        int fw = (int)(40.0f * clamp01(lv));
        if (fw > 1) fb_rect(fb, dx + 2, my_bar + 10, fw, 2, lerp_col(vc, C_WHITE, lv * 0.45f));
        fb_rrect_border(fb, dx, my_bar, 44, 13, 2.5f, is_sel ? 1.6f : 0.9f, is_sel ? C_WHITE : dim_c(vc, 0.62f), 0.95f);
        fb_text_center(fb, dx + 22, my_bar + 2, DN[v], lv > 0.72f ? 0x040812u : C_WHITE, 1);
    }
}

/* ==================== v18 PRO STUDIO KEYBOARD / CHORD VISUALISER ==================== */

static void draw_piano_ribbon(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    static const char *const N_SHARP[12] = { "C","C#","D","D#","E","F","F#","G","G#","A","A#","B" };
    int is_chord = st->chord_mode && !st->kb_mode;
    uint32_t ac = is_chord ? C_AMBER : C_CYAN;

    /* Studio brushed header bar */
    fb_rect(fb, x0 + 4, y0 + 2, pw - 8, 19, 0x040810u);
    fb_rect(fb, x0 + 4, y0 + 21, pw - 8, 1, 0x162436u);
    fb_text(fb, x0 + 12, y0 + 7, is_chord ? "CHORD" : "KEYBOARD", ac, 1);

    /* Compact ARP LATCH badge when arp & keyboard coexist cleanly */
    if (st->arp_on && st->arp_latch) {
        int bx = x0 + (is_chord ? 54 : 74);
        fb_rrect(fb, bx, y0 + 5, 62, 13, 2.5f, dim_c(C_ORANGE, 0.30f), 1.0f);
        fb_rrect_border(fb, bx, y0 + 5, 62, 13, 2.5f, 1.0f, C_ORANGE, 0.95f);
        fb_text_center(fb, bx + 31, y0 + 7, "ARP LATCH", 0xFDBA74u, 1);
    }

    /* Center readout: real chord name or live sharp/flat note list */
    int cnt = st->active_note_count;
    if (cnt > 16) cnt = 16;
    if (is_chord && st->chord_last_name[0]) {
        fb_text_center(fb, x0 + pw / 2 + 12, y0 + 7, st->chord_last_name, C_WHITE, 1);
    } else if (cnt > 0) {
        char nbuf[48] = {0};
        int pos = 0;
        int show = cnt > 4 ? 4 : cnt;
        for (int i = 0; i < show; i++) {
            int m = (int)st->active_notes[i];
            int oct = (m / 12) - 1;
            int pc = ((m % 12) + 12) % 12;
            int wrote = snprintf(nbuf + pos, sizeof(nbuf) - (size_t)pos, "%s%s%d", i ? " " : "", N_SHARP[pc], oct);
            if (wrote > 0 && pos + wrote < (int)sizeof(nbuf)) pos += wrote;
        }
        fb_text_center(fb, x0 + pw / 2 + 14, y0 + 7, nbuf, C_WHITE, 1);
    } else {
        fb_text_center(fb, x0 + pw / 2 + 14, y0 + 7, is_chord ? "READY" : "C3 - B4", 0x64748Bu, 1);
    }
    fb_text_right(fb, x0 + pw - 12, y0 + 7, is_chord ? "K5-8: CHORD" : "OCT: L/R", C_SEC, 1);

    /* 2-octave matte studio keyboard (24 semitones; active MIDI mapped mod 24) */
    uint32_t held_mask = 0u;
    for (int i = 0; i < cnt; i++) {
        int m = ((int)st->active_notes[i]) % 24;
        if (m < 0) m += 24;
        held_mask |= (1u << m);
    }
    static const int W_SEMI[14] = { 0,2,4,5,7,9,11, 12,14,16,17,19,21,23 };
    static const int B_SEMI[10] = { 1,3,6,8,10, 13,15,18,20,22 };
    static const int B_POS[10]  = { 0,1,3,4,5,  7,8,10,11,12 };
    static const char *const W_LBL[14] = { "C","D","E","F","G","A","B","C","D","E","F","G","A","B" };
    static const char *const B_LBL[10] = { "#","#","#","#","#","#","#","#","#","#" };

    int kx = x0 + 12, ky = y0 + 25, kw = pw - 24, kh = ph - 45;
    int ww = kw / 14;
    int total_w = ww * 14;
    kx += (kw - total_w) / 2;

    /* Subtle dark recessed keybed behind keys */
    fb_rect(fb, kx - 2, ky - 1, total_w + 4, kh + 3, 0x02050Bu);

    /* Fast matte ivory white keys (optimized integer fills for snappy Atom E3940 response) */
    for (int i = 0; i < 14; i++) {
        int on = (held_mask & (1u << W_SEMI[i])) != 0;
        int sx = kx + i * ww;
        if (on) {
            uint32_t body = lerp_col(0x101E2Fu, ac, 0.52f);
            fb_rect(fb, sx + 1, ky, ww - 2, kh, body);
            fb_rect(fb, sx + 1, ky, ww - 2, 4, lerp_col(ac, C_WHITE, 0.55f));
            fb_rect(fb, sx + 1, ky + kh - 3, ww - 2, 3, ac);
            fb_text_center(fb, sx + ww / 2, ky + kh - 14, W_LBL[i], C_WHITE, 1);
        } else {
            fb_rect(fb, sx + 1, ky, ww - 2, kh, 0xB8C3D1u);
            fb_rect(fb, sx + 1, ky + kh - 6, ww - 2, 6, 0x9AA8BAu);
            fb_rect(fb, sx + 1, ky, ww - 2, 2, 0xCFD8E4u);
            if (i == 0 || i == 7) {
                fb_text_center(fb, sx + ww / 2, ky + kh - 15, i == 0 ? "C3" : "C4", 0x334155u, 1);
            } else {
                fb_text_center(fb, sx + ww / 2, ky + kh - 15, W_LBL[i], 0x475569u, 1);
            }
        }
    }

    /* Fast matte ebony black keys (no expensive alpha drop shadows) */
    int bw = (int)(ww * 0.64f);
    if (bw < 14) bw = 14;
    int bh = (int)(kh * 0.58f);
    for (int i = 0; i < 10; i++) {
        int on = (held_mask & (1u << B_SEMI[i])) != 0;
        int sx = kx + (B_POS[i] + 1) * ww - bw / 2;
        if (on) {
            uint32_t bcol = lerp_col(0x0B1522u, ac, 0.80f);
            fb_rect(fb, sx - 1, ky, bw + 2, bh + 1, C_WHITE);
            fb_rect(fb, sx, ky + 1, bw, bh - 1, bcol);
            fb_rect(fb, sx + 1, ky + 1, bw - 2, 3, C_WHITE);
            fb_text_center(fb, sx + bw / 2, ky + bh - 12, B_LBL[i], C_WHITE, 1);
        } else {
            fb_rect(fb, sx - 1, ky, bw + 2, bh + 1, 0x02050Bu);
            fb_rect(fb, sx, ky, bw, bh, 0x111924u);
            fb_rect(fb, sx + 1, ky + bh - 5, bw - 2, 5, 0x060A10u);
            fb_rect(fb, sx + 2, ky + 1, bw - 4, 1, 0x334155u);
        }
    }

    fb_text_center(fb, x0 + pw / 2, y0 + ph - 13,
        is_chord ? "PADS 1-16: HARMONISED CHORDS  |  CHORD: EXIT"
                 : "PADS / BT MIDI KEYBOARD  |  KB: EXIT",
        0x94A3B8u, 1);
}

/* ==================== v21 PAD MODE: 16 LUCID RHYTHMS VISUALS ==================== */

static void draw_space_pendulum_panel(uint32_t *fb, const StarfishGfxState *st, int side, float t, float pk) {
    /* Faithful port of attached space_pendulum_e45d4eed.html:
       Central vertical mast + crown rings + pivot collars + 7 outer bass + 14 inner chime pendulums */
    /* v24: Ultra-slow curved tempo + K2 COUNT controls exact number of pendulums (2..7 outer, 2..14 inner) */
    float en_k   = clamp01(st->autojam_energy);
    float den_k  = clamp01(st->autojam_density / 100.0f);
    float tempo  = 0.04f + powf(en_k, 1.8f) * 1.40f;                      /* K1 TEMPO (luxuriously slow at low end) */
    int n_outer  = 2 + (int)(den_k * 5.0f + 0.5f);                        /* K2 COUNT: 2..7 outer bass */
    int n_inner  = 2 + (int)(den_k * 12.0f + 0.5f);                       /* K2 COUNT: 2..14 inner chime */
    if (n_outer > 7) n_outer = 7;
    if (n_inner > 14) n_inner = 14;
    float phase_d = 0.014f + den_k * 0.018f;                              /* subtle phase separation */
    float swing_d = 0.22f + clamp01(st->autojam_movement / 100.0f) * 1.18f;  /* K3 SWING */
    float trails = clamp01(st->autojam_evolve / 100.0f);                  /* K4 TRAILS */
    float glow_k = 0.25f + clamp01(st->autojam_space / 100.0f) * 0.95f;   /* K5 GLOW */
    float mix_bc = clamp01(st->autojam_harmony / 100.0f);                 /* K6 BASS/CH */
    float decay_s = 0.4f + clamp01(st->autojam_glitch / 100.0f) * 2.2f;   /* K7 DECAY */
    float space_w = clamp01(st->autojam_vis / 100.0f);                    /* K8 SPACE */
    (void)tempo;
    float sim_t = st->autojam_sim_t;

    /* Pitch-black space background for OLED contrast — full-screen 480x272, NO base plinth */
    fb_clear(fb, 0x000000u);
    float cx = SF_W * 0.5f;
    float mast_top = 26.0f;
    float usable_h = 176.0f;
    float mast_bot = 210.0f;
    fb_glow(fb, cx, mast_top + usable_h * 0.48f, 195.0f + space_w * 55.0f, 0x1E3A8Au, 0.14f + space_w * 0.14f);

    /* Twinkling full-screen starfield */
    for (int i = 0; i < 64; i++) {
        float sx = fmodf(i * 97.3f + 23.0f, (float)(SF_W - 16)) + 8.0f;
        float sy = fmodf(i * 53.7f + 19.0f, 192.0f) + 22.0f;
        float tw = 0.28f + 0.72f * fabsf(sinf(t * (0.7f + (i & 7) * 0.22f) + i * 1.9f));
        fb_circle(fb, sx, sy, (i % 5 == 0) ? 1.4f : 0.85f, 0xE2E8F0u, tw * (0.36f + space_w * 0.36f));
    }

    if (side == 0) {
        static const uint32_t OUTER_C[7] = {
            0x38BDF8u, 0x0EA5E9u, 0x3B82F6u, 0x60A5FAu, 0x14B8A6u, 0x2DD4BFu, 0x06B6D4u
        };
        static const uint32_t INNER_C[14] = {
            0x22D3EEu, 0x38BDF8u, 0x67E8F9u, 0x34D399u, 0xA3E635u, 0xFACC15u, 0xFBBF24u,
            0xFB923Cu, 0xFDA4AFu, 0x5EEAD4u, 0x7DD3FCu, 0xFDE047u, 0x6EE7B7u, 0xFDBA74u
        };

        /* Central vertical mast aura & illuminated column extending cleanly across visual frame (no base) */
        fb_line(fb, cx, mast_top, cx, mast_bot, 9.0f, 0x38BDF8u, 0.14f * glow_k);
        fb_line(fb, cx, mast_top, cx, mast_bot, 2.4f, 0xE0F2FEu, 0.72f);
        /* Crown cross-strut & sweeping concentric hub rings cleanly below header */
        fb_line(fb, cx - 88.0f, mast_top + 6.0f, cx + 88.0f, mast_top + 6.0f, 1.5f, 0xBAE6FDu, 0.52f);
        fb_ring(fb, cx, mast_top + 2.0f, 9.0f, 1.1f, 0x7DD3FCu, 0.48f);
        fb_ring(fb, cx, mast_top + 2.0f, 18.0f, 1.0f, 0x7DD3FCu, 0.30f);
        fb_ring(fb, cx, mast_top + 2.0f, 28.0f, 0.9f, 0x38BDF8u, 0.18f + space_w * 0.10f);

        /* Compute & draw n_outer bass pendulums filling full 480x272 screen + connecting wave ribbon */
        float ox[7], oy[7];
        for (int i = 0; i < n_outer; i++) {
            float norm = (n_outer > 1) ? ((float)i / (float)(n_outer - 1)) : 0.0f;
            float collar_y = mast_top + usable_h * (0.04f + norm * 0.14f);
            float len = usable_h * (0.58f + norm * 0.34f);
            float amp = fminf(1.48f, (0.98f - norm * 0.10f) * swing_d);
            float omega = 0.62f + i * (0.045f + phase_d * 10.0f);
            float theta = amp * sinf(omega * sim_t);
            float bx = cx + sinf(theta) * len;
            float by = fminf(206.0f, collar_y + cosf(theta) * len);
            ox[i] = bx; oy[i] = by;

            uint32_t oc = lerp_col(OUTER_C[i], 0xFDE68Au, mix_bc * 0.25f);
            /* Mast pivot collar */
            fb_line(fb, cx - 10.0f, collar_y, cx + 10.0f, collar_y, 1.5f, oc, 0.58f);
            fb_circle(fb, cx, collar_y, 2.2f, C_WHITE, 0.88f);

            /* Sweeping motion trail arcs when K4 TRAILS > 0 */
            if (trails > 0.04f) {
                for (int tr = 1; tr <= 5; tr++) {
                    float tt = amp * sinf(omega * (sim_t - tr * 0.045f * (0.5f + trails)));
                    float tx = cx + sinf(tt) * len;
                    float ty = fminf(206.0f, collar_y + cosf(tt) * len);
                    fb_circle(fb, tx, ty, (6.0f - tr * 0.9f), oc, (1.0f - tr * 0.17f) * 0.28f * trails);
                }
            }
            /* Zero-crossing flash ring along central mast */
            float near0 = clamp01(1.0f - fabsf(theta) / (0.14f + 0.06f * decay_s));
            if (near0 > 0.08f) {
                fb_ring(fb, cx, fminf(204.0f, collar_y + len), 8.0f + (1.0f - near0) * 34.0f, 1.6f, oc, near0 * 0.78f * (1.0f - mix_bc * 0.45f));
            }
            /* Rod + oversized luminous bob */
            fb_line(fb, cx, collar_y, bx, by, 1.3f, oc, 0.34f + near0 * 0.38f);
            float br = 5.6f + near0 * 3.0f;
            fb_glow(fb, bx, by, br * (2.8f + glow_k * 1.5f), oc, (0.36f + near0 * 0.38f) * glow_k);
            fb_circle(fb, bx, by, br, oc, 0.96f);
            fb_circle(fb, bx, by, br * 0.44f, C_WHITE, 0.98f);
        }
        for (int i = 0; i < n_outer - 1; i++) fb_line(fb, ox[i], oy[i], ox[i + 1], oy[i + 1], 1.6f, 0x38BDF8u, 0.42f);

        /* Compute & draw n_inner chime pendulums + cyan ribbon */
        float ix[14], iy[14];
        for (int i = 0; i < n_inner; i++) {
            float norm = (n_inner > 1) ? ((float)i / (float)(n_inner - 1)) : 0.0f;
            float collar_y = mast_top + usable_h * (0.20f + norm * 0.24f);
            float len = usable_h * (0.24f + norm * 0.34f);
            float amp = fminf(1.44f, (0.94f - norm * 0.12f) * swing_d);
            float omega = 1.08f + i * (0.06f + phase_d * 13.0f);
            float theta = amp * sinf(omega * sim_t);
            float bx = cx + sinf(theta) * len;
            float by = fminf(206.0f, collar_y + cosf(theta) * len);
            ix[i] = bx; iy[i] = by;

            if (trails > 0.06f) {
                float tt = amp * sinf(omega * (sim_t - 0.055f * (0.5f + trails)));
                fb_line(fb, cx + sinf(tt) * len, fminf(206.0f, collar_y + cosf(tt) * len), bx, by, 2.2f, INNER_C[i], 0.30f * trails);
            }
            float near0 = clamp01(1.0f - fabsf(theta) / (0.16f + 0.05f * decay_s));
            if (near0 > 0.12f) {
                fb_circle(fb, cx, fminf(204.0f, collar_y + len), 3.0f + near0 * 5.2f, INNER_C[i], near0 * 0.58f * (0.35f + mix_bc * 0.65f));
            }
            fb_line(fb, cx, collar_y, bx, by, 0.95f, INNER_C[i], 0.25f + near0 * 0.28f);
            float br = 3.4f + near0 * 2.2f;
            fb_glow(fb, bx, by, br * (2.4f + glow_k * 1.3f), INNER_C[i], 0.34f * glow_k);
            fb_circle(fb, bx, by, br, INNER_C[i], 0.96f);
            fb_circle(fb, bx, by, br * 0.42f, C_WHITE, 0.98f);
        }
        for (int i = 0; i < n_inner - 1; i++) fb_line(fb, ix[i], iy[i], ix[i + 1], iy[i + 1], 1.25f, 0x67E8F9u, 0.46f);
    } else {
        /* Screen 2: Live harmonic pendulum resonance field & bass/chime energy arcs */
        fb_glow(fb, cx, 106.0f, 150.0f + pk * 32.0f, 0x0EA5E9u, 0.16f + space_w * 0.14f);
        for (int r = 0; r < 6; r++) {
            float ry = 54.0f + r * 22.0f;
            uint32_t rc = (r < 2) ? 0x38BDF8u : (r < 4 ? 0x2DD4BFu : 0xFBBF24u);
            float amp = 10.0f + swing_d * 10.0f + pk * 10.0f;
            float px0 = 0.0f, py0 = 0.0f;
            for (int s = 0; s <= 40; s++) {
                float u = (float)s / 40.0f;
                float lx = 18.0f + u * (SF_W - 36.0f);
                float env = sinf(u * 3.14159f);
                float y = ry + sinf(u * 6.283f * (1.2f + r * 0.32f) + sim_t * (0.6f + r * 0.18f)) * amp * env;
                if (s > 0) fb_line(fb, px0, py0, lx, y, 1.5f + pk * 1.1f, rc, (0.35f + env * 0.55f) * glow_k);
                px0 = lx; py0 = y;
            }
        }
        /* Strike echoes along center vertical axis */
        for (int i = 0; i < 7; i++) {
            float ph = fmodf(sim_t * (0.45f + i * 0.07f) + i * 0.31f, 1.0f);
            float rx = 56.0f + i * 61.0f;
            float rad = 6.0f + ph * (28.0f + space_w * 20.0f);
            fb_ring(fb, rx, 110.0f, rad, 1.2f, (i & 1) ? 0x22D3EEu : 0xFBBF24u, (1.0f - ph) * 0.65f);
            fb_circle(fb, rx, 110.0f, 2.2f, C_WHITE, 0.85f);
        }
    }
}

/* Forward declarations for Screen 2 atmospheric helpers reused in high-res Pad Mode visuals */
static void vis_starfield(uint32_t *fb, int sx, int sy, int sw, int max_h, int count, float t, uint32_t col);
static void vis_aurora_curtains(uint32_t *fb, int sx, int sy, int sw, int max_y, float t, float pk, float glow,
                                uint32_t c_base, uint32_t c_mid, uint32_t c_top, float intensity);

/* v26: High-resolution procedural cosmic backdrop helpers (cached for silky 60 FPS on Atom) */
static inline float aj_hash2(int x, int y) {
    uint32_t h = (uint32_t)(x * 374761393u + y * 668265263u);
    h = (h ^ (h >> 13)) * 1274126177u;
    h ^= h >> 16;
    return (float)(h & 0xFFFFu) / 65535.0f;
}

static float aj_noise2(float x, float y) {
    int ix = (int)floorf(x), iy = (int)floorf(y);
    float fx = x - (float)ix, fy = y - (float)iy;
    float ux = fx * fx * (3.0f - 2.0f * fx);
    float uy = fy * fy * (3.0f - 2.0f * fy);
    float a = aj_hash2(ix, iy), b = aj_hash2(ix + 1, iy);
    float c = aj_hash2(ix, iy + 1), d = aj_hash2(ix + 1, iy + 1);
    return (a + (b - a) * ux) + ((c - a) + (a - b - c + d) * ux) * uy;
}

static float aj_fbm4(float x, float y) {
    float v = 0.0f, amp = 0.52f;
    for (int i = 0; i < 4; i++) {
        v += amp * aj_noise2(x, y);
        float nx = x * 1.97f - y * 0.62f + 13.7f;
        float ny = x * 0.62f + y * 1.97f + 7.3f;
        x = nx; y = ny;
        amp *= 0.50f;
    }
    return v;
}

static void aj_draw_spike_star(uint32_t *fb, float sx, float sy, float len, uint32_t col, float alpha) {
    int ix = (int)sx, iy = (int)sy;
    int il = (int)len;
    fb_glow(fb, sx, sy, len * 0.95f, col, alpha * 0.42f);
    for (int d = -il; d <= il; d++) {
        float w = 1.0f - fabsf((float)d) / (len + 0.5f);
        w *= w;
        px_add(fb, ix + d, iy, lerp_col(col, 0xFFFFFFu, w * 0.6f), alpha * w * 0.85f);
        px_add(fb, ix, iy + d, lerp_col(col, 0xFFFFFFu, w * 0.6f), alpha * w * 0.85f);
    }
    fb_circle(fb, sx, sy, fmaxf(1.2f, len * 0.16f), 0xFFFFFFu, alpha);
}

static void aj_ell_ring_rot(uint32_t *fb, float cx, float cy, float rx, float ry, float ang, float thick, uint32_t col, float a) {
    if (rx < 1.0f || ry < 1.0f || a <= 0.004f) return;
    float ca = cosf(ang), sa = sinf(ang);
    int segs = 96;
    float step = 6.2831853f / (float)segs;
    float px0 = cx + rx * ca;
    float py0 = cy + rx * sa;
    for (int i = 1; i <= segs; i++) {
        float th = (float)i * step;
        float lx = cosf(th) * rx, ly = sinf(th) * ry;
        float px1 = cx + lx * ca - ly * sa;
        float py1 = cy + lx * sa + ly * ca;
        fb_line(fb, px0, py0, px1, py1, thick, col, a);
        px0 = px1; py0 = py1;
    }
}

static void aj_render_pastel_clouds_bg(uint32_t *fb) {
    /* Cached high-resolution dreamy pastel sky & sunlit cumulus cloud sea matching image_cc52a384.png */
    static uint32_t s_cld[SF_W * SF_H];
    static int s_cld_ready = 0;
    if (!s_cld_ready) {
        s_cld_ready = 1;
        for (int y = 0; y < SF_H; y++) {
            float v = (float)y / (float)SF_H;
            for (int x = 0; x < SF_W; x++) {
                float u = (float)x / (float)SF_W;
                /* Deep twilight sky gradient: muted teal-aqua top-left -> dusky peach/apricot horizon (no blinding white!) */
                float sun_d = sqrtf((u - 0.14f) * (u - 0.14f) * 1.15f + (v - 0.56f) * (v - 0.56f) * 1.85f);
                float sun_g = expf(-sun_d * sun_d * 5.2f);
                float horiz = clamp01((v - 0.10f) / 0.58f);
                float r = 24.0f + horiz * 92.0f + u * 22.0f + sun_g * 54.0f;
                float g = 74.0f + horiz * 12.0f - u * 16.0f + sun_g * 28.0f;
                float b = 98.0f - horiz * 6.0f + u * 18.0f - sun_g * 6.0f;

                /* Subtle wispy cirrus streaks drifting across upper dusk sky */
                float cu = u * 4.5f + v * 2.2f;
                float cv = v * 9.0f - u * 2.6f;
                float cw = aj_fbm4(cu, cv);
                float cirrus = powf(clamp01(cw - 0.50f) * 2.1f, 1.8f) * clamp01(1.0f - v * 2.2f) * 0.28f;
                r = r * (1.0f - cirrus) + 178.0f * cirrus;
                g = g * (1.0f - cirrus) + 148.0f * cirrus;
                b = b * (1.0f - cirrus) + 162.0f * cirrus;

                /* Sculpted multi-layer billowing cumulus clouds (warm peach/rose rims + rich plum/slate bellies) */
                float nx = u * 3.8f;
                float f1 = aj_fbm4(nx + 0.9f, v * 2.8f + 1.3f);
                float f2 = aj_fbm4(nx * 2.1f - f1 * 0.9f, v * 5.2f + f1 * 0.8f);
                float puff = f1 * 0.65f + f2 * 0.35f;

                /* Layer 1: Towering dusky coral-rose right cloud bank */
                float top1 = 0.64f - 0.48f * powf(clamp01((u - 0.38f) * 1.65f), 1.25f)
                           - 0.14f * expf(-powf((u - 0.28f) * 5.5f, 2.0f))
                           - (puff - 0.48f) * 0.28f;
                if (v > top1) {
                    float d1 = clamp01((v - top1) / 0.18f);
                    float rim1 = expf(-powf((v - top1) / 0.042f, 2.0f));
                    float cr = 132.0f - d1 * 42.0f + rim1 * 44.0f;
                    float cg = 84.0f - d1 * 34.0f + rim1 * 32.0f;
                    float cb = 112.0f - d1 * 24.0f + rim1 * 22.0f;
                    float a1 = clamp01((v - top1) / 0.018f);
                    r = r * (1.0f - a1) + cr * a1;
                    g = g * (1.0f - a1) + cg * a1;
                    b = b * (1.0f - a1) + cb * a1;
                }

                /* Layer 2: Mid muted blush-mauve & warm apricot sunlit billows */
                float top2 = 0.68f - 0.16f * sinf(u * 4.8f - 0.6f)
                           - 0.14f * expf(-powf((u - 0.88f) * 4.8f, 2.0f))
                           - (f2 - 0.50f) * 0.26f;
                if (v > top2) {
                    float d2 = clamp01((v - top2) / 0.18f);
                    float rim2 = expf(-powf((v - top2) / 0.036f, 2.0f));
                    float cr = 116.0f - d2 * 40.0f + rim2 * 42.0f;
                    float cg = 70.0f - d2 * 28.0f + rim2 * 30.0f;
                    float cb = 118.0f - d2 * 24.0f + rim2 * 18.0f;
                    float a2 = clamp01((v - top2) / 0.016f);
                    r = r * (1.0f - a2) + cr * a2;
                    g = g * (1.0f - a2) + cg * a2;
                    b = b * (1.0f - a2) + cb * a2;
                }

                /* Layer 3: Lower velvety indigo-plum -> deep slate-teal sea of clouds */
                float top3 = 0.78f - 0.09f * cosf(u * 6.5f + 0.9f)
                           - 0.06f * (f1 - 0.50f) * 2.4f;
                if (v > top3) {
                    float d3 = clamp01((v - top3) / 0.22f);
                    float cr = 58.0f - d3 * 36.0f;
                    float cg = 54.0f - d3 * 22.0f;
                    float cb = 92.0f - d3 * 34.0f;
                    float a3 = clamp01((v - top3) / 0.022f);
                    r = r * (1.0f - a3) + cr * a3;
                    g = g * (1.0f - a3) + cg * a3;
                    b = b * (1.0f - a3) + cb * a3;
                }

                /* Dark top/bottom scrims so white HUD text & K1-K4 bars stay super crisp */
                float top_sc = clamp01(1.0f - v / 0.16f) * 0.58f;
                float bot_sc = clamp01((v - 0.70f) / 0.30f) * 0.56f;
                float dim = 1.0f - fmaxf(top_sc, bot_sc);
                s_cld[y * SF_W + x] = pack_rgb((int)(r * dim), (int)(g * dim), (int)(b * dim));
            }
        }
        /* Delicate twinkling stardust specks in the upper aqua sky */
        for (int i = 0; i < 65; i++) {
            float sx = aj_hash2(i * 19 + 5, 31) * (SF_W - 20) + 10.0f;
            float sy = aj_hash2(i * 23 + 11, 13) * 90.0f + 16.0f;
            float br = 0.35f + 0.65f * aj_hash2(i, 73);
            if (i % 13 == 0) aj_draw_spike_star(s_cld, sx, sy, 4.0f + br * 3.5f, 0xFFFFFFu, br * 0.65f);
            else px_add(s_cld, (int)sx, (int)sy, 0xFFFFFFu, br * 0.70f);
        }
    }
    memcpy(fb, s_cld, sizeof(s_cld));
}

static void aj_render_fairy_bg(uint32_t *fb) {
    /* Cached rich warm espresso-to-antique-gold bokeh & stardust backdrop matching image_60e3dce0.png */
    static uint32_t s_fbg[SF_W * SF_H];
    static int s_fbg_ready = 0;
    if (!s_fbg_ready) {
        s_fbg_ready = 1;
        for (int y = 0; y < SF_H; y++) {
            float v = (float)y / (float)SF_H;
            for (int x = 0; x < SF_W; x++) {
                float u = (float)x / (float)SF_W;
                /* Deep espresso-black top -> rich dark amber-olive bottom with subtle warm bloom */
                float glow_c = expf(-((u - 0.45f) * (u - 0.45f) * 3.2f + (v - 0.20f) * (v - 0.20f) * 4.5f));
                float r = 12.0f + v * 68.0f + glow_c * 34.0f;
                float g = 6.0f + v * 54.0f + glow_c * 24.0f;
                float b = 2.0f + v * 12.0f + glow_c * 4.0f;
                s_fbg[y * SF_W + x] = pack_rgb((int)r, (int)g, (int)b);
            }
        }
        /* Layered soft out-of-focus bokeh orbs in warm honey & champagne-gold */
        for (int i = 0; i < 36; i++) {
            float bx = aj_hash2(i * 17 + 3, 29) * SF_W;
            float by = aj_hash2(i * 31 + 7, 53) * (SF_H - 40) + 20.0f;
            float br = 8.0f + aj_hash2(i, 61) * 20.0f;
            float ba = 0.045f + aj_hash2(i * 7, 19) * 0.065f;
            uint32_t bc = (i % 3 == 0) ? 0xFDE68Au : ((i % 3 == 1) ? 0xF59E0Bu : 0xD97706u);
            fb_circle(s_fbg, bx, by, br, bc, ba);
            fb_ring(s_fbg, bx, by, br, 1.0f, bc, ba * 0.55f);
        }
        /* Lush cascading golden stardust shower denser toward top edge (matching image_60e3dce0.png) */
        for (int i = 0; i < 420; i++) {
            float sx = aj_hash2(i * 11 + 13, 41) * SF_W;
            float ry = powf(aj_hash2(i * 29 + 3, 83), 1.75f); /* clusters near top */
            float sy = 10.0f + ry * 176.0f;
            float br = (1.0f - ry * 0.55f) * (0.35f + 0.65f * aj_hash2(i, 97));
            uint32_t sc = (i % 4 == 0) ? 0xFFFBEBu : ((i % 2 == 0) ? 0xFDE68Au : 0xFBBF24u);
            if (i % 11 == 0) {
                fb_glow(s_fbg, sx, sy, 3.6f, sc, br * 0.52f);
                fb_circle(s_fbg, sx, sy, 1.25f, 0xFFFBEBu, br * 0.92f);
            } else if (i % 3 == 0) {
                fb_circle(s_fbg, sx, sy, 0.95f, sc, br * 0.80f);
            } else {
                px_add(s_fbg, (int)sx, (int)sy, sc, br * 0.72f);
            }
        }
    }
    memcpy(fb, s_fbg, sizeof(s_fbg));
}

static void aj_render_rain_water_bg(uint32_t *fb) {
    /* Cached macro dark-teal perspective rain-puddle canvas matching image_369428fd.png */
    static uint32_t s_rbg[SF_W * SF_H];
    static int s_rbg_ready = 0;
    if (!s_rbg_ready) {
        s_rbg_ready = 1;
        for (int y = 0; y < SF_H; y++) {
            float v = (float)y / (float)SF_H;
            for (int x = 0; x < SF_W; x++) {
                float u = (float)x / (float)SF_W;
                /* Near pitch-black upper air -> deep dark-teal luminous caustic pool below */
                float water = clamp01((v - 0.14f) / 0.86f);
                float dx = u - 0.52f, dy = (v - 0.62f) * 1.45f;
                float pool = expf(-(dx * dx * 3.8f + dy * dy * 4.5f));
                float n1 = aj_fbm4(u * 6.5f + 1.4f, v * 12.0f + 0.7f);
                float n2 = aj_fbm4(u * 13.0f - n1 * 1.2f, v * 22.0f + n1 * 0.9f);
                float caus = powf(clamp01(n1 * 0.55f + n2 * 0.62f - 0.24f), 2.1f) * pool * water;
                /* Subtle warm amber-gold caustic glint reflecting from left-center */
                float gdx = u - 0.34f, gdy = (v - 0.58f) * 1.8f;
                float gold_p = expf(-(gdx * gdx * 12.0f + gdy * gdy * 14.0f)) * powf(clamp01(n2 - 0.34f), 1.6f) * water;
                float r = water * 4.0f + caus * 42.0f + gold_p * 175.0f;
                float g = water * 18.0f + pool * 38.0f + caus * 155.0f + gold_p * 126.0f;
                float b = water * 26.0f + pool * 46.0f + caus * 182.0f + gold_p * 42.0f;
                /* Soft darkening top & bottom for crisp header/footer legibility */
                float vig = 1.0f - 0.58f * powf(fabsf(v - 0.56f) * 1.65f, 2.2f);
                if (vig < 0.18f) vig = 0.18f;
                s_rbg[y * SF_W + x] = pack_rgb((int)(r * vig), (int)(g * vig), (int)(b * vig));
            }
        }
        /* Subtle ambient frozen background micro-ripples for rich optical depth */
        for (int i = 0; i < 9; i++) {
            float rx = 44.0f + aj_hash2(i * 19, 11) * (SF_W - 88.0f);
            float ry = 76.0f + aj_hash2(i * 23, 37) * 108.0f;
            float sc_y = 0.26f + 0.12f * ((ry - 76.0f) / 108.0f);
            for (int ring = 1; ring <= 3; ring++) {
                float rr = (float)ring * (10.0f + aj_hash2(i, 71) * 14.0f);
                uint32_t rc = (ring & 1) ? 0x22D3EEu : 0x0EA5E9u;
                aj_ell_ring_rot(s_rbg, rx, ry, rr, rr * sc_y, 0.0f, 0.9f, rc, 0.10f / (float)ring);
            }
        }
    }
    memcpy(fb, s_rbg, sizeof(s_rbg));
}

static void aj_render_nebula_bg(uint32_t *fb) {
    /* Cached high-resolution M16 Eagle Nebula backdrop matching user reference image_c4bce147.png */
    static uint32_t s_neb[SF_W * SF_H];
    static int s_neb_ready = 0;
    if (!s_neb_ready) {
        s_neb_ready = 1;
        for (int y = 0; y < SF_H; y++) {
            float v = (float)y / (float)SF_H;
            for (int x = 0; x < SF_W; x++) {
                float u = (float)x / (float)SF_W;
                /* Domain-warped diagonal cloud structure */
                float wx = u * 3.4f - v * 1.15f;
                float wy = v * 2.9f + u * 0.65f;
                float qx = aj_fbm4(wx + 1.2f, wy + 2.7f);
                float qy = aj_fbm4(wx + 5.1f, wy - 1.4f);
                float cloud = aj_fbm4(wx + qx * 1.65f, wy + qy * 1.65f);
                float fine  = aj_fbm4(wx * 2.4f - qy * 1.1f, wy * 2.4f + qx * 1.1f);

                /* Wing envelope sweeping lower-left/upper-left to right (high-contrast Eagle Nebula) */
                float dx = (u - 0.50f) * 1.45f, dy = (v - 0.50f) * 1.65f;
                float wing = expf(-(dx * dx * 1.15f + dy * dy * 1.35f));
                float diag = expf(-powf((v - 0.72f + u * 0.38f) * 2.7f, 2.0f));
                float heart = expf(-((u - 0.52f) * (u - 0.52f) * 19.0f + (v - 0.45f) * (v - 0.45f) * 24.0f));
                float dens = powf(clamp01((cloud * 0.85f + fine * 0.32f - 0.28f) * (0.45f + 0.92f * wing + 0.52f * diag)), 1.25f);
                float ridge = powf(clamp01(1.0f - fabsf(fine - 0.52f) * 4.2f), 2.0f) * wing;

                /* Pillars of Creation sharp silhouette spires rising from bottom toward bright center */
                float pil = 0.0f;
                float p1x = (u - 0.46f) / 0.015f, p1y = (v - 0.59f);
                if (p1y > -0.10f && p1y < 0.28f) pil = fmaxf(pil, expf(-p1x * p1x) * clamp01(1.0f - fabsf(p1y - 0.08f) * 4.2f));
                float p2x = (u - 0.495f) / 0.011f, p2y = (v - 0.62f);
                if (p2y > -0.06f && p2y < 0.26f) pil = fmaxf(pil, expf(-p2x * p2x) * clamp01(1.0f - fabsf(p2y - 0.10f) * 4.4f));
                float p3x = (u - 0.43f) / 0.009f, p3y = (v - 0.64f);
                if (p3y > -0.04f && p3y < 0.24f) pil = fmaxf(pil, expf(-p3x * p3x) * clamp01(1.0f - fabsf(p3y - 0.09f) * 4.8f));
                float rim_dark = clamp01(pil * (0.72f + 0.28f * fine));

                /* Rich dark velvet space -> deep wine crimson -> rose-magenta -> cool sapphire-ice heart */
                float r = 2.0f + dens * (128.0f + 72.0f * qx) + ridge * 46.0f + heart * (42.0f + fine * 26.0f);
                float g = 2.0f + dens * (24.0f + 44.0f * qy) + ridge * 24.0f + heart * (68.0f + fine * 34.0f);
                float b = 7.0f + dens * (62.0f + 78.0f * fine) + ridge * 58.0f + heart * (112.0f + fine * 38.0f);

                /* Edge rim crimson/ruby glow outside the main rose lobes */
                float outer = powf(clamp01((cloud - 0.38f) * 2.1f), 1.4f) * (1.0f - wing * 0.62f);
                r += outer * 78.0f;
                g += outer * 10.0f;
                b += outer * 20.0f;

                /* Apply dust pillars */
                r *= (1.0f - rim_dark * 0.86f);
                g *= (1.0f - rim_dark * 0.88f);
                b *= (1.0f - rim_dark * 0.86f);

                /* Subtle vignette so header & footer strip stay crisp */
                float vig = 1.0f - 0.34f * powf(fabsf(v - 0.46f) * 1.9f, 2.2f);
                s_neb[y * SF_W + x] = pack_rgb((int)(r * vig), (int)(g * vig), (int)(b * vig));
            }
        }
        /* Dense multi-colored deep-field starfield baked directly onto nebula canvas */
        static const uint32_t SCOLS[5] = { 0xFFFFFFu, 0xBFDBFEu, 0xFCE7F3u, 0xFDE68Au, 0x93C5FDu };
        for (int i = 0; i < 290; i++) {
            float sx = aj_hash2(i * 13 + 7, 19) * (SF_W - 8) + 4.0f;
            float sy = aj_hash2(i * 29 + 3, 47) * (SF_H - 12) + 6.0f;
            float br = 0.28f + 0.72f * powf(aj_hash2(i, 91), 2.1f);
            uint32_t sc = SCOLS[i % 5];
            if (i % 19 == 0) {
                aj_draw_spike_star(s_neb, sx, sy, 6.0f + br * 6.0f, sc, 0.72f + br * 0.25f);
            } else if (i % 5 == 0) {
                fb_glow(s_neb, sx, sy, 3.8f, sc, br * 0.45f);
                px_add(s_neb, (int)sx, (int)sy, 0xFFFFFFu, br * 0.92f);
            } else {
                px_add(s_neb, (int)sx, (int)sy, sc, br * 0.72f);
            }
        }
    }
    memcpy(fb, s_neb, sizeof(s_neb));
}

static void aj_render_blackhole_vortex(uint32_t *fb, float cx, float cy, float t, float k_spd, float k_den, float k_sp, float pk) {
    /* High-resolution fiery swirling spiral accretion vortex matching user reference image_a26b4522.png */
    static float s_r[SF_W * SF_H];
    static float s_lr[SF_W * SF_H];
    static float s_th[SF_W * SF_H];
    static uint8_t s_tex[256 * 256]; /* seamless-style multi-octave plasma noise LUT (64 KB) */
    static int s_bh_ready = 0;
    if (!s_bh_ready) {
        s_bh_ready = 1;
        for (int ty = 0; ty < 256; ty++) {
            float fy = (float)ty / 256.0f * 6.2831853f;
            for (int tx = 0; tx < 256; tx++) {
                float fx = (float)tx / 256.0f * 6.2831853f;
                /* Toroidal 4D->2D projection via trig gives truly seamless tiling */
                float nx = cosf(fx) * 1.45f + sinf(fy) * 0.55f + 3.2f;
                float ny = sinf(fx) * 1.45f + cosf(fy) * 0.55f - 1.7f;
                float v1 = aj_fbm4(nx * 1.6f, ny * 1.6f);
                float v2 = aj_fbm4(nx * 3.8f + v1 * 1.8f, ny * 3.8f - v1 * 1.4f);
                s_tex[(ty << 8) | tx] = (uint8_t)(clamp01(v1 * 0.48f + v2 * 0.58f) * 255.0f);
            }
        }
        for (int y = 0; y < SF_H; y++) {
            float dy = ((float)y - cy) * 1.12f;
            for (int x = 0; x < SF_W; x++) {
                float dx = ((float)x - cx) * 0.92f;
                float r = sqrtf(dx * dx + dy * dy);
                float th = atan2f(dy, dx);
                int idx = y * SF_W + x;
                s_r[idx] = r;
                s_lr[idx] = logf(r + 8.0f);
                s_th[idx] = th;
            }
        }
    }
    float rot = t * (0.26f + k_spd * 0.60f);
    float eh_r = 35.0f + pk * 2.4f; /* crisp pitch-black event horizon radius */
    float bright_k = 0.88f + k_sp * 0.24f + pk * 0.18f;

    /* Per-pixel spiral-warped fBm shader: organic fiery plasma wisps, zero concentric zebra rings */
    for (int y = 0; y < SF_H; y++) {
        uint32_t *row = fb + y * SF_W;
        int base = y * SF_W;
        for (int x = 0; x < SF_W; x++) {
            int idx = base + x;
            float r = s_r[idx];
            if (r < eh_r - 1.5f) {
                row[x] = 0x000000u;
                continue;
            }
            float th = s_th[idx];
            float lr = s_lr[idx];

            /* Primary broad sweeping spiral warp */
            float a1 = th + lr * 2.35f - rot * 0.52f;
            float rs1 = powf(r + 12.0f, 0.72f) * 1.45f;
            int u1 = ((int)(cosf(a1) * rs1 * 3.1f + 512.0f)) & 255;
            int v1 = ((int)(sinf(a1) * rs1 * 3.1f + lr * 28.0f + 512.0f)) & 255;
            float n1 = (float)s_tex[(v1 << 8) | u1] * (1.0f / 255.0f);

            /* Fine wispy shear filament warp (domain-warped by n1!) */
            float a2 = th + lr * 3.65f - rot * 0.85f + (n1 - 0.5f) * 0.95f;
            int u2 = ((int)(cosf(a2) * rs1 * 5.2f + n1 * 44.0f + 768.0f)) & 255;
            int v2 = ((int)(sinf(a2) * rs1 * 5.2f - rot * 22.0f + 768.0f)) & 255;
            float n2 = (float)s_tex[(v2 << 8) | u2] * (1.0f / 255.0f);

            /* Broad diagonal fiery wing sweep (bright lower-left & upper-left/lower-right arcs matching image_a26b4522.png) */
            float wing = 0.42f + 0.58f * powf(0.5f + 0.5f * cosf(th * 2.0f + 0.92f + (n1 - 0.5f) * 0.65f), 1.35f);
            float radial = expf(-fmaxf(0.0f, r - eh_r) / (58.0f + 62.0f * n1));
            float outer_mist = expf(-r / 235.0f) * powf(n1, 1.45f) * 0.55f;

            /* Fiery inner crescent rim hugging event horizon */
            float inner_rim = expf(-powf((r - (eh_r + 7.5f)) / 9.5f, 2.0f)) * (0.42f + 0.72f * n2) * (0.58f + 0.48f * wing);
            float filaments = powf(clamp01(n1 * 0.44f + n2 * 0.72f - 0.14f), 1.45f) * radial * wing;
            float flare = powf(clamp01(n2 - 0.50f) * 2.0f, 2.2f) * radial * (0.45f + 0.75f * wing);

            float heat = clamp01((filaments * 1.42f + inner_rim * 0.78f + flare * 0.58f + outer_mist * 0.36f) * bright_k);
            float h2 = heat * heat;

            /* Subtle greenish-olive/gold relativistic photon ring grazing pitch-black void */
            float eh_edge = clamp01((r - (eh_r - 1.5f)) / 6.0f);
            float photon = expf(-powf((r - (eh_r + 3.0f)) / 4.2f, 2.0f)) * (0.35f + 0.65f * powf(0.5f + 0.5f * sinf(th * 2.0f + 2.2f), 1.2f));

            /* Deep volcanic black-crimson -> blood red -> burnt orange -> hot amber-gold crest */
            float rr = powf(heat, 1.08f) * 260.0f + outer_mist * 88.0f + photon * 42.0f;
            float gg = powf(heat, 2.45f) * 195.0f + flare * 52.0f + photon * 64.0f;
            float bb = h2 * h2 * 105.0f + flare * 26.0f + photon * 30.0f;

            float core_m = eh_edge * eh_edge;
            row[x] = pack_rgb((int)(rr * core_m), (int)(gg * core_m), (int)(bb * core_m));
        }
    }
    /* Crisp warm ember stars twinkling outside the event horizon */
    int ns = 55 + (int)(k_den * 45.0f);
    for (int i = 0; i < ns; i++) {
        float sx = aj_hash2(i * 19 + 5, 31) * (SF_W - 12) + 6.0f;
        float sy = aj_hash2(i * 41 + 11, 7) * (SF_H - 12) + 6.0f;
        float dx = (sx - cx) * 0.92f, dy = (sy - cy) * 1.12f;
        if (dx * dx + dy * dy < (eh_r + 14.0f) * (eh_r + 14.0f)) continue;
        float tw = 0.45f + 0.55f * sinf(t * (1.4f + (i & 7) * 0.35f) + i * 1.7f);
        px_add(fb, (int)sx, (int)sy, (i % 3 == 0) ? 0xFFFBEBu : 0xFDBA74u, tw * 0.78f);
    }
}

static void draw_autojam_pano(uint32_t *fb, const StarfishGfxState *st, int side) {
    /* v26 PAD MODE: 16 high-resolution unique visuals on Screen 1 + live animated 8-knob control dashboard on Screen 2 */
    static const char *const SCENES[16] = {
        "SPACE PENDULUM", "HAMMER WAVES", "FADING SCAPES", "VOID HARP",
        "RAIN SERENADE", "GOLDEN CAVE", "BLACK HOLE", "SINE RHYTHMS",
        "SACRED PRISM", "GLASS TIDES", "SOLAR ORBIT", "ECHO CANYON",
        "CRYSTAL BLOOM", "SUBMERGED", "PHASE CHIMES", "STARLIGHT PULSE"
    };
    static const char *const VIS_KL[16][4] = {
        {"TEMPO", "COUNT", "LOUD", "TRAIL"},     {"SPEED", "STRINGS", "LOUD", "ECHO"},
        {"DRIFT", "RIDGES", "LOUD", "DELAY"},    {"PULSE", "STRINGS", "LOUD", "ECHO"},
        {"RATE", "DROPS", "LOUD", "TRAIL"},      {"PACE", "COLUMNS", "LOUD", "ECHO"},
        {"ORBIT", "STARS", "LOUD", "TRAIL"},     {"CLOCK", "RATIO", "LOUD", "DELAY"},
        {"SPIN", "PETALS", "LOUD", "TRAIL"},     {"SURGE", "LAYERS", "LOUD", "ECHO"},
        {"YEAR", "MOONS", "LOUD", "TRAIL"},      {"PACE", "WALLS", "LOUD", "DELAY"},
        {"GROWTH", "FACETS", "LOUD", "ECHO"},    {"DRIFT", "BUBBLES", "LOUD", "PING"},
        {"SHIFT", "BARS", "LOUD", "DELAY"},      {"PULSE", "STARS", "LOUD", "TRAIL"}
    };
    static const char *const VIS_KR[16][4] = {
        {"REVERB", "BASS/CH", "DECAY", "GLOW"},  {"REVERB", "HARMONY", "STRIKE", "BLOOM"},
        {"MIST", "CHORD", "DECAY", "DEPTH"},     {"VOID", "TUNING", "DECAY", "AURORA"},
        {"HALL", "MODE", "DECAY", "NIGHT"},      {"CAVERN", "FIFTHS", "DECAY", "AMBER"},
        {"ABYSS", "DRONE", "DECAY", "HORIZON"},  {"SPACE", "SPREAD", "DECAY", "GLOW"},
        {"HALO", "TONE", "DECAY", "LIGHT"},      {"GLASS", "SHIME", "DECAY", "TIDE"},
        {"CORONA", "CHORD", "DECAY", "GOLD"},    {"ECHO", "RANGE", "DECAY", "AIR"},
        {"HALL", "OCTAVE", "DECAY", "BLOOM"},    {"DEPTH", "SUB", "DECAY", "ABYSS"},
        {"RING", "INTERVL", "DECAY", "GLOW"},    {"COSMOS", "CHORD", "DECAY", "BRIGHT"}
    };
    static const uint32_t PAL_A[16] = {
        0x38BDF8u, 0x2DD4BFu, 0x60A5FAu, 0x34D399u,
        0x7DD3FCu, 0xFBBF24u, 0xFB923Cu, 0x22D3EEu,
        0xF472B6u, 0x14B8A6u, 0xFACC15u, 0xA78BFAu,
        0x67E8F9u, 0x0EA5E9u, 0x4ADE80u, 0x93C5FDu
    };
    static const uint32_t PAL_B[16] = {
        0x67E8F9u, 0xFBBF24u, 0xF59E0Bu, 0xA7F3D0u,
        0x38BDF8u, 0xFDE68Au, 0xEF4444u, 0xF472B6u,
        0xFBBF24u, 0x7DD3FCu, 0xFB923Cu, 0x38BDF8u,
        0xF472B6u, 0x2DD4BFu, 0xFACC15u, 0xFFFFFFu
    };

    float t = st->t;
    int sc = st->autojam_scene & 15;
    float pk = clamp01(st->peak), np = clamp01(st->note_pulse);
    float k_spd = 0.06f + powf(clamp01(st->autojam_energy), 1.8f) * 1.55f;
    float k_den = clamp01(st->autojam_density / 100.0f);
    float k_mov = clamp01(st->autojam_movement / 100.0f);
    float k_ev  = clamp01(st->autojam_evolve / 100.0f);
    float k_sp  = clamp01(st->autojam_space / 100.0f);
    float k_hm  = clamp01(st->autojam_harmony / 100.0f);
    float k_gl  = clamp01(st->autojam_glitch / 100.0f);
    float k_vs  = clamp01(st->autojam_vis / 100.0f);
    /* Global harmonic palette & depth modifiers so ALL 8 knobs visibly transform every scene */
    uint32_t c1 = lerp_col(PAL_A[sc], PAL_B[sc], k_hm * 0.65f);
    uint32_t c2 = lerp_col(PAL_B[sc], 0xFFFFFFu, k_vs * 0.28f);
    float halo_k = 0.35f + k_sp * 0.95f;
    float glow_v = 0.45f + k_vs * 0.85f;
    float dec_k  = 0.35f + k_gl * 1.45f;
    int trail_n  = 1 + (int)(k_ev * 4.0f);
    /* v25 FIX: single authoritative Python simulation clock eliminates 100% of audio/visual drift! */
    (void)k_spd;
    float st_t = st->autojam_sim_t;
    float cx = SF_W * 0.5f, cy = 108.0f;

    if (side == 1) {
        /* v23 SCREEN 2: Clean 8-Knob Context-Sensitive Control Dashboard (no background wave) */
        fb_clear(fb, 0x000000u);
        fb_glow(fb, cx, cy, 155.0f + pk * 24.0f, c1, 0.08f + k_sp * 0.07f);
        float pcts[8] = {
            clamp01(st->autojam_energy), k_den, k_mov, k_ev,
            k_sp, k_hm, k_gl, k_vs
        };
        int cw = (SF_W - 36) / 4, ch = 76;
        for (int i = 0; i < 8; i++) {
            int col = i % 4, row = i / 4;
            int bx = 10 + col * (cw + 5), by = 32 + row * (ch + 10);
            uint32_t ac = (i < 4) ? c1 : c2;
            const char *nm = (i < 4) ? VIS_KL[sc][i] : VIS_KR[sc][i - 4];
            float val = pcts[i];
            float pulse = 0.5f + 0.5f * sinf(st_t * (1.8f + i * 0.42f));
            fb_rrect(fb, bx, by, cw, ch, 5.0f, 0x04070Eu, 0.90f);
            fb_rrect_border(fb, bx, by, cw, ch, 5.0f, 1.0f, lerp_col(dim_c(ac, 0.48f), ac, pulse * 0.35f + pk * 0.35f), 0.90f);
            float gcx = bx + cw * 0.5f, gcy = by + 35.0f, gr = 20.0f + pk * 1.5f;
            float tip_x = gcx, tip_y = gcy;
            fb_arc(fb, gcx, gcy, gr, 4.0f, 135.0f, 270.0f, 0x132238u, 1.0f, NULL, NULL);
            fb_arc(fb, gcx, gcy, gr, 4.0f, 135.0f, fmaxf(4.0f, 270.0f * val), ac, 0.95f, &tip_x, &tip_y);
            fb_glow(fb, tip_x, tip_y, 7.0f + np * 5.0f, ac, 0.65f);
            fb_circle(fb, tip_x, tip_y, 2.5f, C_WHITE, 1.0f);
            char pv[12];
            snprintf(pv, sizeof(pv), "%d%%", (int)(val * 100.0f + 0.5f));
            fb_text_center(fb, (int)gcx, (int)gcy - 3, pv, C_WHITE, 1);
            char kl[20];
            snprintf(kl, sizeof(kl), "K%d %s", i + 1, nm);
            fb_text_center(fb, bx + cw / 2, by + ch - 13, kl, ac, 1);
        }
        char rhdr[72];
        snprintf(rhdr, sizeof(rhdr), "PAD %02d CONTROLS  |  %.30s", sc + 1, st->autojam_key_info[0] ? st->autojam_key_info : "SYNTH ONLY");
        fb_rrect(fb, 6, 4, SF_W - 12, 18, 3.0f, 0x050914u, 0.86f);
        fb_text(fb, 12, 9, rhdr, c2, 1);
        int drm_muted = (st->mute_mask & 8) != 0;
        fb_text_right(fb, SF_W - 12, 9, drm_muted ? "D:MUTE" : "D:DRMS", drm_muted ? 0xEF4444u : C_GREEN, 1);
        draw_kstrip(fb, st, 4, 5, c2);
        return;
    }

    /* v28 SCREEN 1: Pitch-black OLED-grade default backdrop so glowing visuals pop! */
    if (sc == 0) {
        draw_space_pendulum_panel(fb, st, 0, t, pk);
    } else {
        fb_clear(fb, 0x000000u);
        if (sc != 8 && sc != 6 && sc != 10 && sc != 2 && sc != 3 && sc != 4) {
            fb_glow(fb, cx, cy, 120.0f + k_sp * 42.0f + pk * 22.0f, c1, 0.10f + k_sp * 0.09f);
        }

        switch (sc) {
        case 1: { /* HAMMER WAVES: starfield + beveled marimba bars + glowing mallets + strike trails */
            vis_starfield(fb, 0, 18, SF_W, 130, 48 + (int)(k_vs * 44.0f), t, c1);
            int nb = 8 + (int)(k_den * 8.0f);
            for (int i = 0; i < nb; i++) {
                float u = (float)i / (float)(nb - 1);
                float bx = 30.0f + u * (SF_W - 60.0f);
                float ph = fabsf(sinf(st_t * (0.9f + i * (0.07f + k_ev * 0.09f))));
                float bh = 22.0f + (1.0f - u * 0.42f) * (36.0f + k_hm * 12.0f);
                float hit = clamp01(1.0f - ph * (6.2f - k_gl * 2.8f));
                int by_t = 176 - (int)bh;
                fb_vgrad(fb, (int)bx - 8, by_t, 16, (int)bh, lerp_col(c1, c2, hit * 0.85f), dim_c(c1, 0.22f));
                fb_rrect_border(fb, (int)bx - 8, by_t, 16, (int)bh, 3.0f, 1.0f, lerp_col(dim_c(c1, 0.55f), C_WHITE, hit * 0.7f), 0.90f);
                fb_line(fb, bx - 6.0f, (float)(by_t + 1), bx + 6.0f, (float)(by_t + 1), 1.5f, C_WHITE, (0.40f + hit * 0.55f) * glow_v);
                float hy = 170.0f - bh - ph * (42.0f + k_mov * 40.0f);
                for (int tr = 1; tr <= trail_n; tr++) {
                    float tph = fabsf(sinf((st_t - tr * 0.06f) * (0.9f + i * (0.07f + k_ev * 0.09f))));
                    float thy = 170.0f - bh - tph * (42.0f + k_mov * 40.0f);
                    fb_circle(fb, bx, thy, 3.2f - tr * 0.4f, c2, (0.28f - tr * 0.05f) * glow_v);
                }
                fb_line(fb, bx, hy, bx, hy - 18.0f, 1.2f, c1, 0.35f + k_sp * 0.3f);
                fb_glow(fb, bx, hy, (10.0f + hit * 14.0f) * halo_k, c2, (0.38f + hit * 0.46f) * glow_v);
                fb_circle(fb, bx, hy, 4.2f + hit * 2.4f, hit > 0.30f ? C_WHITE : c2, 0.98f);
                if (hit > 0.16f) {
                    fb_ring(fb, bx, (float)by_t, (1.0f - hit) * (24.0f + dec_k * 16.0f) + 5.0f, 1.3f, c2, hit * 0.80f * halo_k);
                    fb_glow(fb, bx, (float)by_t, 16.0f * hit * halo_k, C_WHITE, hit * 0.55f);
                }
                fb_rect_blend(fb, (int)bx - 7, 178, 14, 18 + (int)(k_sp * 14.0f), lerp_col(c1, c2, hit * 0.75f), (0.14f + hit * 0.18f) * glow_v);
            }
            fb_line(fb, 18.0f, 177.0f, SF_W - 18.0f, 177.0f, 1.0f, c1, 0.36f + k_sp * 0.25f);
            break;
        }
        case 2: { /* FADING SCAPES: silky twilight crepuscular rays, smooth drifting cumulus hills, fireflies & ripples */
            aj_render_pastel_clouds_bg(fb);
            float sun_x = 68.0f + sinf(st_t * 0.18f) * 14.0f;
            float sun_y = 128.0f + cosf(st_t * 0.12f) * 6.0f;
            /* Silky feathered crepuscular twilight rays (nested soft-alpha wedges, zero harsh edges) */
            int n_rays = 4 + (int)(k_sp * 4.0f);
            for (int r = 0; r < n_rays; r++) {
                float ra = -0.78f + (float)r * (1.35f / (float)n_rays) + sinf(st_t * 0.22f + r * 1.1f) * 0.08f;
                float rl = 290.0f + k_vs * 140.0f;
                uint32_t rcol = lerp_col(0xF59E0Bu, 0xF472B6u, k_hm * 0.55f);
                for (int sh = 0; sh < 3; sh++) {
                    float hw = 0.070f - sh * 0.021f;
                    float rx1 = sun_x + cosf(ra - hw) * rl, ry1 = sun_y + sinf(ra - hw) * rl;
                    float rx2 = sun_x + cosf(ra + hw) * rl, ry2 = sun_y + sinf(ra + hw) * rl;
                    fb_tri(fb, sun_x, sun_y, rx1, ry1, rx2, ry2, rcol, (0.015f + sh * 0.010f) * (0.6f + k_sp * 0.9f));
                }
            }
            /* Warm muted twilight sun halo (rich contrast, no washed-out white) */
            fb_glow(fb, sun_x, sun_y, 64.0f + k_sp * 28.0f + pk * 18.0f, lerp_col(0xD97706u, 0xE11D48u, k_hm * 0.45f), 0.28f + k_vs * 0.12f);
            fb_circle(fb, sun_x, sun_y, 13.0f + pk * 2.5f, lerp_col(0xFDBA74u, 0xFECDD3u, k_hm * 0.4f), 0.48f);

            /* Faint celestial meridian + expanding harmonic horizon ripple rings */
            fb_line(fb, cx, 22.0f, cx, 204.0f, 1.0f, lerp_col(0x67E8F9u, 0xFDE68Au, k_hm), 0.16f + k_ev * 0.14f);
            for (int rg = 0; rg < 3; rg++) {
                float rph = fmodf(st_t * (0.22f + k_ev * 0.22f) + rg * 0.33f, 1.0f);
                float rrad = 18.0f + rph * (92.0f + k_sp * 44.0f);
                aj_ell_ring_rot(fb, cx, 148.0f, rrad, rrad * 0.24f, 0.0f, 1.1f,
                                lerp_col(0x67E8F9u, 0xF9A8D4u, k_hm), (1.0f - rph) * (0.20f + k_gl * 0.24f));
            }

            /* 4..7 smooth undulating silk ridge / cloud layers (no jagged V-kinks!) */
            int nl = 4 + (int)(k_den * 3.0f);
            for (int l = 0; l < nl; l++) {
                float fl = (float)l / (float)nl;
                float by = 104.0f + fl * 68.0f;
                uint32_t base_b = (l % 3 == 0) ? 0x500724u : ((l % 3 == 1) ? 0x2E1065u : 0x0C4A6Eu);
                uint32_t alt_b  = (l % 3 == 0) ? 0x3B0764u : ((l % 3 == 1) ? 0x164E63u : 0x4C1D95u);
                uint32_t body_c = lerp_col(base_b, alt_b, k_hm);
                uint32_t rim_c  = lerp_col((l % 3 == 0) ? 0xF472B6u : ((l % 3 == 1) ? 0xC4B5FDu : 0x67E8F9u),
                                           0xFDE68Au, k_hm * 0.55f);
                float speed_l = 0.14f + fl * 0.28f;
                float amp_l = (10.0f + k_mov * 14.0f) * (0.72f + fl * 0.35f);
                float px0 = 0.0f, py0 = by;
                for (int s = 0; s <= 120; s++) {
                    float u = (float)s / 120.0f;
                    float x = u * SF_W;
                    float h = sinf(u * 6.283f * (1.2f + fl * 0.3f) + st_t * speed_l + l * 1.9f) * amp_l
                            + sinf(u * 6.283f * 2.4f - st_t * speed_l * 0.55f + l * 1.3f) * (4.5f + k_ev * 3.5f)
                            + cosf(u * 6.283f * 4.2f + st_t * (0.12f + k_ev * 0.25f) + l * 2.7f) * 1.8f;
                    float y = by + h * 0.68f - fabsf(h * 0.18f);
                    if (s > 0) {
                        int rx0 = (int)px0, rx1 = (int)x;
                        if (rx1 > rx0) fb_rect_blend(fb, rx0, (int)y, rx1 - rx0, (int)(214.0f - y), body_c, 0.22f + fl * 0.18f);
                        /* Soft backlit upper aura + silky luminous ridge line */
                        fb_line(fb, px0, py0, x, y, 4.2f, rim_c, (0.10f + k_gl * 0.10f) * glow_v);
                        fb_line(fb, px0, py0, x, y, 1.4f, lerp_col(rim_c, 0xFFF7EDu, k_gl * 0.32f), (0.64f - fl * 0.10f) * glow_v);
                    }
                    px0 = x; py0 = y;
                }
                /* Harmonic node flash where crest crosses center meridian */
                float c_hit = clamp01(1.0f - fabsf(sinf(3.14159f * (1.2f + fl * 0.3f) + st_t * speed_l + l * 1.9f)) * (5.2f - k_gl * 2.0f));
                if (c_hit > 0.08f) {
                    float ny = by - 4.0f;
                    fb_glow(fb, cx, ny, (16.0f + c_hit * 24.0f) * halo_k, 0xF59E0Bu, c_hit * 0.44f);
                    fb_ring(fb, cx, ny, 5.0f + (1.0f - c_hit) * (22.0f + dec_k * 12.0f), 1.3f, rim_c, c_hit * 0.68f);
                    fb_circle(fb, cx, ny, 2.2f + c_hit * 2.2f, 0xFEF3C7u, c_hit * 0.85f);
                }
            }
            /* Drifting atmospheric dusk fireflies / stardust motes */
            int n_motes = 18 + (int)(k_den * 18.0f);
            for (int m = 0; m < n_motes; m++) {
                float mx = fmodf(aj_hash2(m * 17, 11) * SF_W + st_t * (6.0f + (m % 5) * 3.0f), (float)SF_W);
                float my = 28.0f + aj_hash2(m * 23, 37) * 165.0f + sinf(st_t * 0.8f + m * 1.7f) * (6.0f + k_mov * 8.0f);
                float tw = 0.25f + 0.75f * fabsf(sinf(t * (1.2f + (m & 3) * 0.4f) + m));
                uint32_t mc = (m % 3 == 0) ? 0xFDE68Au : ((m % 3 == 1) ? 0xF9A8D4u : 0x67E8F9u);
                fb_glow(fb, mx, my, (4.0f + k_sp * 4.0f), mc, tw * 0.34f * glow_v);
                fb_circle(fb, mx, my, 1.0f + (m % 2) * 0.5f, 0xFFF7EDu, tw * 0.72f);
            }
            break;
        }
        case 3: { /* VOID HARP: warm golden hanging fairy-light strings & stardust bokeh */
            aj_render_fairy_bg(fb);
            int ns = 7 + (int)(k_den * 9.0f);
            fb_line(fb, 20.0f, 104.0f, SF_W - 20.0f, 104.0f, 1.0f, lerp_col(0xFBBF24u, c1, k_hm * 0.5f), 0.24f + k_sp * 0.25f);
            for (int i = 0; i < ns; i++) {
                float base_x = 28.0f + i * ((SF_W - 56.0f) / (float)(ns - 1));
                float strand_len = 86.0f + (float)((i * 37) % 68) * (0.78f + k_ev * 0.30f);
                float sv = sinf(st_t * (0.45f + i * 0.12f));
                float pluck = clamp01(1.0f - fabsf(sv) * (6.2f - k_gl * 2.4f));
                float amp = (4.5f + k_mov * 7.5f) * fabsf(sv) + pluck * 6.0f;
                float vib = sinf(st_t * (9.5f + i * 1.4f)) * amp;
                float sway_c = sinf(st_t * 0.35f + i * 1.3f) * (6.0f + k_mov * 5.0f);
                float px0 = base_x, py0 = 18.0f;
                for (int s = 1; s <= 24; s++) {
                    float u = (float)s / 24.0f;
                    float yy = 18.0f + u * strand_len;
                    float curve = sinf(u * 3.14159f * (1.15f + (i % 2) * 0.35f)) * sway_c + vib * sinf(u * 3.14159f);
                    float xx = base_x + curve;
                    fb_line(fb, px0, py0, xx, yy, 1.4f, 0x1A1004u, 0.92f);
                    fb_line(fb, px0, py0, xx, yy, 0.8f, lerp_col(0x78350Fu, lerp_col(0xFDE68Au, c2, k_hm * 0.4f), pluck * 0.8f), (0.38f + pluck * 0.42f) * glow_v);
                    px0 = xx; py0 = yy;
                }
                int n_bulbs = 4 + (strand_len > 125.0f ? 2 : 1);
                for (int b_i = 0; b_i < n_bulbs; b_i++) {
                    float bu = 0.14f + (float)b_i / (float)n_bulbs * 0.84f;
                    float by = 18.0f + bu * strand_len;
                    float bcurve = sinf(bu * 3.14159f * (1.15f + (i % 2) * 0.35f)) * sway_c + vib * sinf(bu * 3.14159f);
                    float bx = base_x + bcurve;
                    float side_dir = ((i + b_i) & 1) ? 1.0f : -1.0f;
                    float bulb_x = bx + side_dir * 6.5f;
                    float bulb_y = by + 1.5f;
                    float b_twk = 0.72f + 0.28f * sinf(t * (2.2f + (i % 5) * 0.5f) + b_i * 1.9f + i);
                    float glow_a = clamp01((0.52f + k_vs * 0.32f) * b_twk + pluck * 0.55f);
                    uint32_t bcol = lerp_col(0xF59E0Bu, c1, k_hm * 0.45f);
                    fb_line(fb, bx, by, bulb_x - side_dir * 2.5f, bulb_y, 2.0f, 0x1C1408u, 0.95f);
                    fb_glow(fb, bulb_x, bulb_y, (11.0f + pluck * 10.0f + pk * 4.0f) * halo_k, bcol, glow_a * 0.52f);
                    fb_glow(fb, bulb_x, bulb_y, 6.2f + pluck * 4.0f, 0xFDE68Au, glow_a * 0.82f);
                    fb_circle(fb, bulb_x, bulb_y, 2.9f + pluck * 0.9f, 0xFEF3C7u, 0.96f);
                    fb_circle(fb, bulb_x, bulb_y, 1.5f, 0xFFFFFFu, 0.98f);
                }
                if (pluck > 0.15f) {
                    float hx = base_x + sinf(((104.0f - 18.0f) / strand_len) * 3.14159f * (1.15f + (i % 2) * 0.35f)) * sway_c;
                    fb_glow(fb, hx, 104.0f, (16.0f + pluck * 18.0f) * halo_k, 0xFDE68Au, pluck * 0.72f);
                    fb_ring(fb, hx, 104.0f, 5.0f + (1.0f - pluck) * (20.0f + dec_k * 12.0f), 1.3f, 0xFFFBEBu, pluck * 0.84f);
                }
            }
            break;
        }
        case 4: { /* RAIN SERENADE: macro dark-teal water ripples + splash crowns + glossy drops */
            aj_render_rain_water_bg(fb);
            int nd = 8 + (int)(k_den * 10.0f);
            float wind = (k_mov - 0.5f) * 24.0f;
            for (int i = 0; i < nd; i++) {
                float p = fmodf(st_t * (0.55f + (i % 5) * (0.10f + k_ev * 0.08f)) + i * 0.19f, 1.0f);
                float pool_x = 34.0f + fmodf(i * 73.7f + 27.0f, (float)(SF_W - 68));
                float depth_u = (float)(i % 5) / 4.0f;
                float pool_y = 92.0f + depth_u * 82.0f;
                float persp = 0.25f + depth_u * 0.11f;
                uint32_t w_col = lerp_col((i % 3 == 0) ? 0x67E8F9u : ((i % 3 == 1) ? 0x22D3EEu : 0xFDE68Au), c1, k_hm * 0.5f);

                if (p < 0.72f) {
                    float fp = p / 0.72f;
                    float dx = pool_x + (1.0f - fp) * (-wind * 0.6f);
                    float dy = 16.0f + fp * fp * (pool_y - 16.0f);
                    float dr = 2.6f + depth_u * 2.2f;
                    fb_line(fb, dx - wind * 0.08f, dy - dr * (3.2f + k_ev * 2.4f), dx, dy - dr * 0.6f, 1.0f, 0x7DD3FCu, 0.34f * glow_v);
                    fb_glow(fb, dx, dy, dr * 2.4f * halo_k, w_col, 0.32f * glow_v);
                    fb_tri(fb, dx, dy - dr * 2.4f, dx - dr * 0.95f, dy + dr * 0.1f, dx + dr * 0.95f, dy + dr * 0.1f, 0x0B2530u, 0.85f);
                    fb_circle(fb, dx, dy, dr * 0.95f, 0x0B2530u, 0.92f);
                    fb_ring(fb, dx, dy, dr * 0.95f, 1.0f, 0xBAE6FDu, 0.88f);
                    fb_circle(fb, dx - dr * 0.30f, dy - dr * 0.28f, fmaxf(0.8f, dr * 0.34f), 0xFFFFFFu, 0.96f);
                    if (i % 3 == 0) px_add(fb, (int)(dx + dr * 0.45f), (int)(dy + dr * 0.25f), 0xFDE68Au, 0.88f);
                } else {
                    float rp = (p - 0.72f) / 0.28f;
                    float fade = (1.0f - rp);
                    float base_r = 6.0f + rp * (32.0f + depth_u * 28.0f + dec_k * 12.0f);
                    int n_rings = 3 + (k_ev > 0.45f ? 1 : 0);
                    for (int rg = 0; rg < n_rings; rg++) {
                        float rr = base_r * (1.0f - rg * 0.21f);
                        if (rr < 2.0f) continue;
                        float ra = fade * (0.86f - rg * 0.16f) * glow_v;
                        uint32_t rc = (rg == 0) ? 0xA5F3FCu : ((rg == 1) ? w_col : ((rg == 2 && i % 3 == 0) ? 0xFDE68Au : 0x0EA5E9u));
                        aj_ell_ring_rot(fb, pool_x, pool_y, rr, rr * persp, 0.0f, 1.6f - rg * 0.25f, rc, ra);
                        if (rg == 0) aj_ell_ring_rot(fb, pool_x, pool_y - 0.8f, rr * 0.98f, rr * persp * 0.95f, 0.0f, 0.9f, 0xFFFFFFu, ra * 0.55f);
                    }
                    if (rp < 0.78f) {
                        float sp_h = sinf((rp / 0.78f) * 3.14159f) * (14.0f + depth_u * 14.0f + k_gl * 8.0f + pk * 6.0f);
                        float cr_w = 5.0f + rp * 11.0f;
                        fb_glow(fb, pool_x, pool_y - sp_h * 0.4f, (10.0f + fade * 10.0f) * halo_k, 0x67E8F9u, fade * 0.48f);
                        fb_line(fb, pool_x, pool_y, pool_x, pool_y - sp_h, 1.8f, 0xE0F2FEu, fade * 0.92f);
                        fb_line(fb, pool_x - 3.0f, pool_y, pool_x - cr_w, pool_y - sp_h * 0.48f, 1.1f, 0xBAE6FDu, fade * 0.74f);
                        fb_line(fb, pool_x + 3.0f, pool_y, pool_x + cr_w, pool_y - sp_h * 0.48f, 1.1f, 0xBAE6FDu, fade * 0.74f);
                        fb_circle(fb, pool_x, pool_y - sp_h - 1.5f, 2.2f + depth_u * 1.1f, 0xFFFFFFu, fade * 0.98f);
                        fb_circle(fb, pool_x - cr_w, pool_y - sp_h * 0.52f, 1.1f, 0xE0F2FEu, fade * 0.85f);
                        fb_circle(fb, pool_x + cr_w, pool_y - sp_h * 0.52f, 1.1f, 0xE0F2FEu, fade * 0.85f);
                    }
                }
            }
            break;
        }
        case 5: { /* GOLDEN CAVE: volumetric amber light shafts + faceted mineral pillars + floating lanterns */
            fb_vgrad(fb, 0, 0, SF_W, SF_H, 0x0B0603u, 0x1F1006u);
            int nrays = 3 + (int)(k_sp * 4.0f);
            for (int r = 0; r < nrays; r++) {
                float rx = 55.0f + r * ((SF_W - 110.0f) / (float)nrays) + sinf(st_t * 0.3f + r) * (12.0f + k_ev * 14.0f);
                fb_tri(fb, rx - 18.0f, 22.0f, rx + 18.0f, 22.0f, rx + 58.0f, 198.0f, c2, (0.04f + k_sp * 0.08f) * glow_v);
            }
            int np_c = 6 + (int)(k_den * 6.0f);
            fb_line(fb, 18.0f, 104.0f, SF_W - 18.0f, 104.0f, 1.0f, c2, 0.25f + k_hm * 0.2f);
            for (int i = 0; i < np_c; i++) {
                float px = 30.0f + i * ((SF_W - 60.0f) / (float)(np_c - 1));
                float ht = 24.0f + 36.0f * (0.5f + 0.5f * sinf(i * 1.9f + k_ev * 1.6f));
                float hb = 22.0f + 30.0f * (0.5f + 0.5f * cosf(i * 1.4f - k_ev * 1.4f));
                fb_tri(fb, px - 14.0f, 22.0f, px + 14.0f, 22.0f, px, 22.0f + ht, dim_c(c1, 0.42f * glow_v), 0.92f);
                fb_tri(fb, px, 22.0f, px + 14.0f, 22.0f, px, 22.0f + ht, dim_c(c2, 0.58f * glow_v), 0.55f);
                fb_tri(fb, px - 15.0f, 190.0f, px + 15.0f, 190.0f, px, 190.0f - hb, dim_c(c1, 0.34f * glow_v), 0.92f);
                fb_tri(fb, px, 190.0f, px + 15.0f, 190.0f, px, 190.0f - hb, dim_c(c2, 0.50f * glow_v), 0.55f);
                float sv = sinf(st_t * (0.7f + i * 0.16f) + i);
                float oy = 104.0f + sv * (20.0f + k_mov * 26.0f);
                float hit = clamp01(1.0f - fabsf(sv) * (6.0f - k_gl * 2.5f));
                fb_glow(fb, px, oy, (14.0f + hit * 18.0f + pk * 8.0f) * halo_k, c2, (0.42f + hit * 0.45f) * glow_v);
                fb_circle(fb, px, oy, 4.0f + hit * 2.4f, C_WHITE, 0.98f);
                if (hit > 0.18f) fb_ring(fb, px, 104.0f, 6.0f + (1.0f - hit) * (20.0f + dec_k * 12.0f), 1.3f, c2, hit * 0.78f);
            }
            break;
        }
        case 6: { /* BLACK HOLE: high-res fiery swirling vortex + lensing particle rings */
            aj_render_blackhole_vortex(fb, cx, cy + 4.0f, t, k_spd, k_den, k_sp, pk);
            fb_line(fb, 20.0f, cy + 4.0f, SF_W - 20.0f, cy + 4.0f, 0.8f, lerp_col(0xFDBA74u, c1, k_hm * 0.5f), 0.18f + k_vs * 0.25f);
            int np_bh = 16 + (int)(k_den * 18.0f);
            for (int i = 0; i < np_bh; i++) {
                float a = st_t * (0.6f + (i % 5) * (0.14f + k_ev * 0.10f)) + i * 0.72f;
                float rr = (42.0f + (i % 7) * 18.0f) * (0.85f + k_mov * 0.28f);
                float dx = cx + cosf(a) * rr * 1.48f, dy = cy + 4.0f + sinf(a) * rr * (0.36f + k_mov * 0.20f);
                float hit = (i < 16) ? clamp01(1.0f - fabsf(sinf(a)) * (6.8f - k_gl * 2.8f)) : 0.0f;
                uint32_t pc = lerp_col((hit > 0.25f || (i & 1)) ? 0xFFFBEBu : 0xFB923Cu, c2, k_hm * 0.45f);
                if (hit > 0.18f) {
                    fb_glow(fb, dx, cy + 4.0f, (10.0f + hit * 14.0f) * halo_k, 0xFBBF24u, hit * 0.72f * glow_v);
                    fb_ring(fb, dx, cy + 4.0f, 4.0f + (1.0f - hit) * (14.0f + dec_k * 10.0f), 1.2f, 0xFFFBEBu, hit * 0.65f);
                }
                fb_circle(fb, dx, dy, 1.5f + (i % 3) * 0.6f + hit * 1.6f, pc, 0.90f * glow_v);
            }
            break;
        }
        case 7: { /* SINE RHYTHMS: high-res 192-segment glowing Lissajous ribbon + phosphor comet tail */
            vis_starfield(fb, 0, 18, SF_W, 180, 48 + (int)(k_vs * 48.0f), t, c1);
            float fx = 2.0f + floorf(k_den * 4.0f);
            float fy = 3.0f + floorf(k_ev * 4.0f);
            float rx = 152.0f * (0.55f + k_mov * 0.45f), ry = 62.0f * (0.55f + k_mov * 0.45f);
            fb_line(fb, cx, 30.0f, cx, 182.0f, 1.0f, c1, 0.22f + k_sp * 0.24f);
            fb_line(fb, 36.0f, cy, SF_W - 36.0f, cy, 1.0f, c2, 0.22f + k_sp * 0.24f);
            float lx0 = 0.0f, ly0 = 0.0f;
            for (int s = 0; s <= 192; s++) {
                float u = (float)s / 192.0f * 6.2831853f;
                float xx = cx + sinf(u * fx + st_t * 0.8f) * rx;
                float yy = cy + sinf(u * fy + k_hm * 1.57f) * ry;
                if (s > 0) {
                    uint32_t lc = lerp_col(c1, c2, (float)s / 192.0f);
                    fb_line(fb, lx0, ly0, xx, yy, 2.8f + k_sp * 3.0f, lc, 0.14f + k_sp * 0.12f);
                    fb_line(fb, lx0, ly0, xx, yy, 1.5f, lc, 0.86f * glow_v);
                }
                lx0 = xx; ly0 = yy;
            }
            float cu = st_t * 1.3f;
            float sx = sinf(cu * fx + st_t * 0.8f);
            float sy = sinf(cu * fy + k_hm * 1.57f);
            float bx = cx + sx * rx, by = cy + sy * ry;
            float hx = clamp01(1.0f - fabsf(sx) * (6.8f - k_gl * 2.6f));
            float hy = clamp01(1.0f - fabsf(sy) * (6.8f - k_gl * 2.6f));
            if (hx > 0.15f) fb_ring(fb, cx, by, 6.0f + (1.0f - hx) * (20.0f + dec_k * 12.0f), 1.5f, c1, hx * 0.88f);
            if (hy > 0.15f) fb_ring(fb, bx, cy, 6.0f + (1.0f - hy) * (20.0f + dec_k * 12.0f), 1.5f, c2, hy * 0.88f);
            fb_line(fb, bx, 30.0f, bx, 182.0f, 0.9f, c1, 0.25f + hy * 0.45f);
            fb_line(fb, 36.0f, by, SF_W - 36.0f, by, 0.9f, c2, 0.25f + hx * 0.45f);
            aj_draw_spike_star(fb, bx, by, (10.0f + fmaxf(hx, hy) * 10.0f + pk * 6.0f) * halo_k, C_WHITE, 0.92f * glow_v);
            break;
        }
        case 8: { /* SACRED PRISM: pitch-black OLED gold+cyan glowing waveform lotus mandala */
            fb_clear(fb, 0x000000u);
            fb_glow(fb, cx, cy, (110.0f + k_sp * 42.0f + pk * 20.0f), lerp_col(0x0F766Eu, c1, k_hm * 0.5f), 0.20f + k_sp * 0.16f);
            fb_glow(fb, cx, cy, (52.0f + pk * 16.0f) * halo_k, lerp_col(0xFBBF24u, c2, k_hm * 0.5f), 0.20f * glow_v);

            int n_dust = 48 + (int)(k_vs * 48.0f);
            for (int d = 0; d < n_dust; d++) {
                float da = aj_hash2(d * 13, 17) * 6.2831853f + st_t * (0.04f + k_mov * 0.12f);
                float dr = 40.0f + aj_hash2(d * 29, 43) * 140.0f;
                float dx = cx + cosf(da) * dr * 1.28f;
                float dy = cy + sinf(da) * dr * 0.72f;
                float tw = 0.35f + 0.65f * (0.5f + 0.5f * sinf(t * 2.4f + d * 1.7f));
                px_add(fb, (int)dx, (int)dy, (d % 3 == 0) ? 0x67E8F9u : c2, tw * 0.78f * glow_v);
            }

            static const float R_ANG[6] = { 0.0f, 3.14159f, 0.44f, 2.70f, -0.44f, -2.70f };
            for (int r = 0; r < 6; r++) {
                float ra = R_ANG[r] + (k_mov - 0.5f) * 0.24f;
                float ca = cosf(ra), sa = sinf(ra);
                float nx = -sa, ny = ca;
                uint32_t wc = (r < 2) ? c2 : c1;
                fb_line(fb, cx + ca * 42.0f, cy + sa * 42.0f, cx + ca * 212.0f, cy + sa * 124.0f, 1.0f, wc, 0.30f * glow_v);
                for (int w = 0; w < 22; w++) {
                    float wu = 72.0f + (float)w * 6.0f;
                    float env = expf(-powf(((float)w - 9.0f) / 6.2f, 2.0f));
                    float amp = (2.0f + (sinf(t * 4.5f + w * 0.75f + r * 1.1f) * 0.5f + 0.5f) * (8.0f + k_gl * 10.0f + pk * 8.0f)) * env;
                    float wx = cx + ca * wu, wy = cy + sa * wu * 0.66f;
                    fb_line(fb, wx - nx * amp, wy - ny * amp, wx + nx * amp, wy + ny * amp, 1.1f, wc, (0.40f + env * 0.38f) * glow_v);
                }
            }

            int petals = 8 + (int)(k_den * 4.0f);
            float z_step = 6.2831853f / (float)petals;
            for (int ring = 2; ring >= 0; ring--) {
                float rr = 34.0f + (float)ring * (22.0f + k_mov * 6.0f) + pk * 4.0f;
                float rot = st_t * (0.18f + ring * 0.08f) * ((ring & 1) ? -1.0f : 1.0f);
                float rp = fmodf(rot * 100.0f + 6283.1853f, z_step * 100.0f) / (z_step * 100.0f);
                float hit = clamp01(1.0f - fminf(rp, 1.0f - rp) * (10.5f - k_gl * 3.5f));
                uint32_t pc_a = (ring == 1) ? c2 : c1;
                uint32_t pc_b = (ring == 1) ? c1 : 0xFDE68Au;
                fb_ring(fb, cx, cy, rr * 0.96f, 0.8f, pc_a, 0.22f + hit * 0.22f);
                for (int p = 0; p < petals; p++) {
                    float a = rot + (float)p * z_step;
                    uint32_t pc = (p & 1) ? pc_a : pc_b;
                    float pw = z_step * (0.46f + k_ev * 0.16f);
                    float ca = cosf(a), sa = sinf(a);
                    float tip_x = cx + ca * (rr * 1.18f);
                    float tip_y = cy + sa * (rr * 0.88f);
                    float lx0 = cx, ly0 = cy, rx0 = cx, ry0 = cy;
                    for (int seg = 1; seg <= 10; seg++) {
                        float u = (float)seg / 10.0f;
                        float arch = sinf(u * 3.14159f) * (1.0f - u * 0.28f);
                        float rad_s = u * rr * 1.18f;
                        float al = a - arch * pw, ar = a + arch * pw;
                        float lx = cx + cosf(al) * rad_s, ly = cy + sinf(al) * rad_s * 0.75f;
                        float rx = cx + cosf(ar) * rad_s, ry = cy + sinf(ar) * rad_s * 0.75f;
                        fb_line(fb, lx0, ly0, lx, ly, 2.8f, pc, (0.14f + hit * 0.14f) * halo_k);
                        fb_line(fb, lx0, ly0, lx, ly, 1.1f, lerp_col(pc, 0xFFFFFFu, 0.45f + hit * 0.35f), 0.84f * glow_v);
                        fb_line(fb, rx0, ry0, rx, ry, 2.8f, pc, (0.14f + hit * 0.14f) * halo_k);
                        fb_line(fb, rx0, ry0, rx, ry, 1.1f, lerp_col(pc, 0xFFFFFFu, 0.45f + hit * 0.35f), 0.84f * glow_v);
                        lx0 = lx; ly0 = ly; rx0 = rx; ry0 = ry;
                    }
                    fb_line(fb, cx + ca * 8.0f, cy + sa * 6.0f, tip_x, tip_y * 0.85f + cy * 0.15f, 0.75f, 0xFFFFFFu, 0.32f + hit * 0.30f);
                    fb_circle(fb, lx0, ly0, 1.3f + hit * 1.0f, 0xFFFFFFu, 0.88f);
                }
                if (hit > 0.20f) {
                    fb_ring(fb, cx, cy - rr * 0.75f, 5.0f + (1.0f - hit) * (16.0f + dec_k * 12.0f), 1.3f, 0xFEF3C7u, hit * 0.82f);
                }
            }
            fb_glow(fb, cx, cy, (22.0f + pk * 10.0f) * halo_k, 0x67E8F9u, 0.72f * glow_v);
            aj_draw_spike_star(fb, cx, cy, (16.0f + pk * 10.0f) * glow_v, 0xFEF3C7u, 0.96f);
            fb_circle(fb, cx, cy, 6.5f + pk * 2.0f, 0xFFFFFFu, 0.98f);
            break;
        }
        case 9: { /* GLASS TIDES: deep twilight backdrop + 80-seg double-pass translucent ocean ribbons */
            vis_starfield(fb, 0, 18, SF_W, 120, 48 + (int)(k_vs * 52.0f), t, 0xBAE6FDu);
            int nw = 4 + (int)(k_den * 5.0f);
            fb_line(fb, cx, 36.0f, cx, 182.0f, 1.0f, c2, 0.22f + k_sp * 0.24f);
            for (int r = 0; r < nw; r++) {
                float by = 56.0f + r * (108.0f / (float)nw);
                uint32_t rc = lerp_col(c1, c2, (float)r / (float)nw);
                float px0 = 0.0f, py0 = by;
                for (int s = 0; s <= 80; s++) {
                    float u = (float)s / 80.0f;
                    float lx = 12.0f + u * (SF_W - 24.0f);
                    float env = sinf(u * 3.14159f);
                    float y = by + sinf(u * 6.283f * (1.2f + r * (0.20f + k_ev * 0.14f)) + st_t * (0.5f + r * 0.16f)) * (10.0f + k_mov * 18.0f) * env;
                    if (s > 0) {
                        fb_line(fb, px0, py0, lx, y, 3.6f + k_sp * 3.0f, rc, (0.12f + env * 0.16f) * halo_k);
                        fb_line(fb, px0, py0, lx, y, 1.8f, lerp_col(rc, C_WHITE, 0.28f), (0.48f + env * 0.48f) * glow_v);
                    }
                    if ((s % 16) == 0 && env > 0.45f) fb_circle(fb, lx, y, 2.2f + k_hm * 0.8f, C_WHITE, 0.72f * glow_v);
                    px0 = lx; py0 = y;
                }
                float cs = sinf(3.1415f * (1.2f + r * (0.20f + k_ev * 0.14f)) + st_t * (0.5f + r * 0.16f));
                float hit = clamp01(1.0f - fabsf(cs) * (6.2f - k_gl * 2.6f));
                if (hit > 0.18f) {
                    fb_glow(fb, cx, by, (12.0f + hit * 16.0f) * halo_k, C_WHITE, hit * 0.76f);
                    fb_ring(fb, cx, by, 4.0f + (1.0f - hit) * (16.0f + dec_k * 12.0f), 1.3f, c2, hit * 0.76f);
                }
            }
            break;
        }
        case 10: { /* SOLAR ORBIT: colorful Eagle Nebula scene + 5..8 planets + moons! */
            aj_render_nebula_bg(fb);
            fb_glow(fb, cx, cy, (44.0f + k_sp * 28.0f + pk * 22.0f), lerp_col(0xFBBF24u, c1, k_hm * 0.4f), 0.44f * glow_v);
            fb_glow(fb, cx, cy, 24.0f + pk * 10.0f, 0xFFFBEBu, 0.72f * glow_v);
            aj_draw_spike_star(fb, cx, cy, (20.0f + pk * 12.0f) * halo_k, 0xFDE68Au, 0.90f);
            fb_circle(fb, cx, cy, 11.5f + pk * 2.5f, 0xFFFBEBu, 0.98f);

            static const uint32_t PL_COL[8] = {
                0xFDE68Au, 0x93C5FDu, 0xF9A8D4u, 0x67E8F9u,
                0xFDBA74u, 0xC4B5FDu, 0xFDA4AFu, 0x5EEAD4u
            };
            int n_planets = 5 + (int)(k_den * 3.0f);
            if (n_planets > 8) n_planets = 8;
            for (int o = 1; o <= n_planets; o++) {
                float rx = 34.0f + (float)o * 22.0f;
                float ry = 14.0f + (float)o * 8.6f;
                float tilt = ((float)o - 4.0f) * 0.11f * (0.45f + k_mov * 0.85f);
                float ct = cosf(tilt), sn = sinf(tilt);
                uint32_t pc = lerp_col(PL_COL[o - 1], c2, k_hm * 0.35f);
                aj_ell_ring_rot(fb, cx, cy, rx, ry, tilt, 1.0f, lerp_col(pc, 0xFFFFFFu, 0.38f), (0.30f + k_ev * 0.22f) * glow_v);

                float spd = 1.45f / (0.65f + 0.35f * (float)o);
                float a = st_t * spd + (float)o * 1.45f;
                float ap = fmodf(a, 6.2831853f) / 6.2831853f;
                float ap2 = fmodf(a + 3.1415926f, 6.2831853f) / 6.2831853f;
                float hit = fmaxf(clamp01(1.0f - fminf(ap, 1.0f - ap) * (11.0f - k_gl * 4.0f)),
                                  clamp01(1.0f - fminf(ap2, 1.0f - ap2) * (11.0f - k_gl * 4.0f)));

                int n_tr = 5 + (int)(k_ev * 6.0f);
                for (int tr = 1; tr <= n_tr; tr++) {
                    float ta = a - (float)tr * 0.08f;
                    float tx = cosf(ta) * rx, ty = sinf(ta) * ry;
                    float wt_x = cx + tx * ct - ty * sn;
                    float wt_y = cy + tx * sn + ty * ct;
                    float f_a = (1.0f - (float)tr / (float)(n_tr + 1));
                    fb_circle(fb, wt_x, wt_y, 2.2f * f_a + 0.7f, pc, f_a * (0.42f + k_ev * 0.34f));
                }

                float px = cosf(a) * rx, py = sinf(a) * ry;
                float wx = cx + px * ct - py * sn;
                float wy = cy + px * sn + py * ct;
                float pr = 3.2f + (o == 5 || o == 6 ? 2.2f : (o % 3 == 0 ? 1.2f : 0.4f)) + hit * 1.6f;

                if (o == 5) {
                    aj_ell_ring_rot(fb, wx, wy, pr * 2.35f, pr * 0.80f, -0.35f, 1.8f, 0xFDE68Au, 0.82f);
                    aj_ell_ring_rot(fb, wx, wy, pr * 1.85f, pr * 0.62f, -0.35f, 1.0f, 0xFDBA74u, 0.58f);
                }
                fb_glow(fb, wx, wy, (pr * 2.8f + hit * 12.0f) * halo_k, pc, 0.56f + hit * 0.36f);
                fb_circle(fb, wx, wy, pr, pc, 0.98f);
                fb_circle(fb, wx - pr * 0.28f, wy - pr * 0.28f, pr * 0.46f, 0xFFFFFFu, 0.85f);
                if (hit > 0.18f) {
                    fb_ring(fb, wx, wy, 6.0f + (1.0f - hit) * (18.0f + dec_k * 12.0f), 1.3f, pc, hit * 0.82f);
                }
                if (o >= 2) {
                    int n_m = (o >= 4 && k_den > 0.35f) ? 2 : 1;
                    for (int m_i = 0; m_i < n_m; m_i++) {
                        float mr = pr + 5.5f + m_i * 4.5f;
                        float ma = st_t * (2.2f + 0.45f * (float)o + (float)m_i * 1.15f) + (float)o * 2.3f + (float)m_i * 3.1f;
                        float mx = wx + cosf(ma) * mr;
                        float my = wy + sinf(ma) * (mr * 0.65f);
                        float mp = fmodf(ma, 6.2831853f) / 6.2831853f;
                        float mhit = clamp01(1.0f - fminf(mp, 1.0f - mp) * 9.0f);
                        fb_ring(fb, wx, wy, mr, 0.7f, 0xFFFFFFu, 0.16f);
                        fb_glow(fb, mx, my, (4.5f + mhit * 7.0f) * halo_k, 0xE0F2FEu, 0.58f + mhit * 0.38f);
                        fb_circle(fb, mx, my, 1.7f + mhit * 1.0f, 0xFFFFFFu, 0.96f);
                    }
                }
            }
            break;
        }
        case 11: { /* ECHO CANYON: deep cosmic vault, beveled perspective ribs, traveling echo rails & sparks */
            fb_vgrad(fb, 0, 0, SF_W, SF_H, lerp_col(0x070210u, 0x051026u, k_hm), lerp_col(0x1E0834u, 0x0E1B3Bu, k_hm));
            vis_starfield(fb, 0, 14, SF_W, 200, 64 + (int)(k_vs * 64.0f), t, lerp_col(0xDDD6FEu, c2, 0.5f));
            /* Horizon atmospheric vanish core with gentle drift */
            float vx = cx + sinf(st_t * 0.32f) * (k_mov * 36.0f);
            float vy = cy + cosf(st_t * 0.24f) * (k_mov * 16.0f);
            fb_glow(fb, vx, vy, (96.0f + pk * 26.0f) * halo_k, c1, 0.30f + k_sp * 0.18f);
            fb_glow(fb, vx, vy, 38.0f + pk * 14.0f, c2, 0.28f * glow_v);

            /* 4 converging luminous canyon guide rails + traveling echo pulse beads */
            static const float RX_C[4] = { 0.0f, 480.0f, 0.0f, 480.0f };
            static const float RY_C[4] = { 18.0f, 18.0f, 212.0f, 212.0f };
            for (int rl = 0; rl < 4; rl++) {
                uint32_t rc = (rl < 2) ? c1 : c2;
                fb_line(fb, RX_C[rl], RY_C[rl], vx, vy, 2.2f, rc, 0.18f * halo_k);
                fb_line(fb, RX_C[rl], RY_C[rl], vx, vy, 1.0f, lerp_col(rc, C_WHITE, 0.35f), 0.42f * glow_v);
                int n_beads = 1 + (int)(k_ev * 3.0f);
                for (int b = 0; b < n_beads; b++) {
                    float bz = fmodf(st_t * (0.65f + rl * 0.05f) + (float)b / (float)n_beads + rl * 0.17f, 1.0f);
                    float sz = bz * bz;
                    float px = vx + (RX_C[rl] - vx) * sz;
                    float py = vy + (RY_C[rl] - vy) * sz;
                    fb_glow(fb, px, py, (6.0f + sz * 12.0f) * halo_k, rc, sz * 0.65f);
                    fb_circle(fb, px, py, 1.4f + sz * 2.2f, C_WHITE, 0.45f + sz * 0.55f);
                }
            }

            /* 8..14 beveled perspective canyon arches with side-buttress ribs & depth fog */
            int n_arch = 8 + (int)(k_den * 6.0f);
            for (int d = 0; d < n_arch; d++) {
                float z = fmodf(st_t * 0.52f + (float)d / (float)n_arch, 1.0f);
                float sc_z = 0.08f + z * z * 1.04f;
                float gw_f = SF_W * sc_z * 0.94f;
                float gh_f = 190.0f * sc_z;
                float ax = vx + (cx - vx) * z;
                float ay = vy + (cy - vy) * z;
                int gx = (int)(ax - gw_f * 0.5f), gy = (int)(ay - gh_f * 0.5f);
                int gw = (int)gw_f, gh = (int)gh_f;
                float near = (z > 0.84f) ? clamp01((z - 0.84f) / 0.16f) : 0.0f;
                uint32_t ac = lerp_col(lerp_col(c2, c1, z), C_WHITE, near * 0.72f);
                float fade_a = (0.14f + z * 0.84f) * glow_v;
                /* Soft ambient wall aura + crisp double-beveled canyon arch */
                fb_rrect_border(fb, gx, gy, gw, gh, 10.0f * sc_z, 3.6f, ac, fade_a * 0.24f * halo_k);
                fb_rrect_border(fb, gx, gy, gw, gh, 10.0f * sc_z, 1.2f + near * 1.8f, ac, clamp01(fade_a));
                /* Structural side-buttress highlight ribs */
                float rib_len = 8.0f * sc_z;
                fb_line(fb, (float)gx, (float)(gy + gh * 0.32f), (float)gx + rib_len, (float)(gy + gh * 0.32f), 1.0f, C_WHITE, fade_a * 0.42f);
                fb_line(fb, (float)(gx + gw), (float)(gy + gh * 0.32f), (float)(gx + gw) - rib_len, (float)(gy + gh * 0.32f), 1.0f, C_WHITE, fade_a * 0.42f);
                fb_line(fb, (float)gx, (float)(gy + gh * 0.68f), (float)gx + rib_len, (float)(gy + gh * 0.68f), 1.0f, ac, fade_a * 0.52f);
                fb_line(fb, (float)(gx + gw), (float)(gy + gh * 0.68f), (float)(gx + gw) - rib_len, (float)(gy + gh * 0.68f), 1.0f, ac, fade_a * 0.52f);
            }

            /* Parabolic echo spark wakes streaming outward from the canyon heart */
            int n_sparks = 10 + (int)(k_den * 12.0f);
            for (int i = 0; i < n_sparks; i++) {
                float p = fmodf(st_t * (0.45f + (i % 4) * 0.14f) + i * 0.19f, 1.0f);
                float ang = aj_hash2(i * 19, 43) * 6.2831853f;
                float dist = p * p * 185.0f;
                float sx = vx + cosf(ang) * dist * 1.32f;
                float sy = vy + sinf(ang) * dist * 0.72f;
                float tail = fmaxf(0.0f, p - 0.08f) * fmaxf(0.0f, p - 0.08f) * 185.0f;
                float tx = vx + cosf(ang) * tail * 1.32f;
                float ty = vy + sinf(ang) * tail * 0.72f;
                fb_line(fb, tx, ty, sx, sy, 1.0f + p * 1.4f, (i & 1) ? c1 : c2, p * (0.45f + k_gl * 0.40f));
                fb_circle(fb, sx, sy, 1.0f + p * 1.4f, C_WHITE, p * 0.85f);
            }

            /* Concentric resonant echo shockwaves pulsing from radiant core */
            int n_waves = 2 + (k_ev > 0.35f ? 1 : 0);
            for (int w = 0; w < n_waves; w++) {
                float wp = fmodf(st_t * 0.78f + (float)w / (float)n_waves, 1.0f);
                float p_r = wp * (76.0f + dec_k * 34.0f);
                fb_ring(fb, vx, vy, p_r, 1.8f + (1.0f - wp) * 1.2f, w == 0 ? C_WHITE : c2, (1.0f - wp) * 0.80f * glow_v);
            }
            aj_draw_spike_star(fb, vx, vy, (12.0f + pk * 9.0f) * halo_k, C_WHITE, 0.90f);
            break;
        }
        case 12: { /* CRYSTAL BLOOM: counter-rotating diagonal prism trigger beams slicing crystal clusters */
            vis_starfield(fb, 0, 18, SF_W, 180, 56 + (int)(k_vs * 64.0f), t, 0xBAE6FDu);
            float diag_a = st_t * 0.58f;
            float diag_b = -st_t * 0.42f + 1.5708f;
            float ax = cosf(diag_a) * 235.0f, ay = sinf(diag_a) * 145.0f;
            float bx_d = cosf(diag_b) * 235.0f, by_d = sinf(diag_b) * 145.0f;
            fb_line(fb, cx - ax, cy - ay, cx + ax, cy + ay, 3.0f, c1, 0.18f * halo_k);
            fb_line(fb, cx - ax, cy - ay, cx + ax, cy + ay, 1.1f, 0xE0F2FEu, 0.72f * glow_v);
            fb_line(fb, cx - bx_d, cy - by_d, cx + bx_d, cy + by_d, 3.0f, c2, 0.18f * halo_k);
            fb_line(fb, cx - bx_d, cy - by_d, cx + bx_d, cy + by_d, 1.1f, 0xFCE7F3u, 0.72f * glow_v);
            int nc = 6 + (int)(k_den * 5.0f);
            for (int c_i = 0; c_i < nc; c_i++) {
                float a = c_i * 6.2831853f / (float)nc + st_t * 0.16f;
                float ha = clamp01(1.0f - fabsf(sinf(a - diag_a)) * (6.8f - k_gl * 2.6f));
                float hb = clamp01(1.0f - fabsf(sinf(a - diag_b)) * (6.8f - k_gl * 2.6f));
                float hit = fmaxf(ha, hb);
                float dist = 48.0f + sinf(st_t * 0.45f + c_i) * (14.0f + k_mov * 18.0f);
                float hx = cx + cosf(a) * dist * 1.48f, hy = cy + sinf(a) * dist * 0.84f;
                float rad = 10.0f + 10.0f * k_ev + pk * 4.0f + hit * 6.0f;
                uint32_t hc = lerp_col(lerp_col(c1, c2, (float)c_i / (float)nc), C_WHITE, hit * 0.56f);
                for (int s = 0; s < 6; s++) {
                    float a0 = a + s * 1.0472f, a1 = a + (s + 1) * 1.0472f;
                    fb_tri(fb, hx, hy, hx + cosf(a0) * rad, hy + sinf(a0) * rad, hx + cosf(a1) * rad, hy + sinf(a1) * rad, dim_c(hc, ((s & 1) ? 0.68f : 0.30f) * glow_v), 0.90f);
                    fb_line(fb, hx + cosf(a0) * rad, hy + sinf(a0) * rad, hx + cosf(a1) * rad, hy + sinf(a1) * rad, 1.3f + hit * 0.9f, C_WHITE, 0.78f + hit * 0.22f);
                    fb_line(fb, hx, hy, hx + cosf(a0) * rad, hy + sinf(a0) * rad, 0.8f, C_WHITE, 0.32f);
                }
                if (hit > 0.18f) {
                    fb_ring(fb, hx, hy, rad + (1.0f - hit) * (14.0f + dec_k * 10.0f), 1.2f, C_WHITE, hit * 0.78f);
                    aj_draw_spike_star(fb, hx, hy, rad * (0.9f + halo_k * 0.45f), C_WHITE, hit * 0.88f);
                }
            }
            aj_draw_spike_star(fb, cx, cy, (10.0f + pk * 7.0f) * halo_k, 0xE0F2FEu, 0.84f);
            break;
        }
        case 13: { /* SUBMERGED: abyssal volumetric sunbeams + glassy specular bubbles + sonar pulse */
            fb_vgrad(fb, 0, 0, SF_W, SF_H, lerp_col(0x032033u, 0x061E3Au, k_hm), 0x010912u);
            int nrays = 4 + (int)(k_sp * 4.0f);
            for (int r = 0; r < nrays; r++) {
                float rx = 44.0f + r * ((SF_W - 88.0f) / (float)nrays) + sinf(st_t * 0.38f + r) * (16.0f + k_ev * 18.0f);
                fb_tri(fb, rx - 16.0f, 0.0f, rx + 16.0f, 0.0f, rx + 62.0f, 214.0f, lerp_col(0x38BDF8u, c2, k_hm * 0.5f), (0.06f + k_sp * 0.08f) * glow_v);
            }
            float son_p = fmodf(st_t * (0.45f + k_gl * 0.35f), 1.0f);
            float son_r = son_p * (104.0f + dec_k * 32.0f);
            fb_ring(fb, cx, cy + 8.0f, son_r, 1.8f, c2, (1.0f - son_p) * 0.72f * glow_v);
            fb_ring(fb, cx, cy + 8.0f, son_r * 0.72f, 1.0f, c1, (1.0f - son_p) * 0.42f * halo_k);
            int nb = 10 + (int)(k_den * 18.0f);
            for (int i = 0; i < nb; i++) {
                float p = fmodf(st_t * (0.28f + (i % 5) * 0.08f) + i * 0.17f, 1.0f);
                float bx = 24.0f + fmodf(i * 63.7f, (float)(SF_W - 48)) + sinf(st_t * 1.4f + i) * (6.0f + k_mov * 16.0f);
                float by = 192.0f - p * 170.0f;
                float br = 3.2f + (i % 4) * 2.0f;
                float pop = (p > 0.88f) ? clamp01((p - 0.88f) / 0.12f) : 0.0f;
                fb_ring(fb, bx, by, br + pop * (5.0f + dec_k * 5.0f), 1.3f + pop, pop > 0.2f ? C_WHITE : ((i & 1) ? c1 : c2), 0.84f * (1.0f - p * 0.25f) * glow_v);
                fb_circle(fb, bx - br * 0.34f, by - br * 0.34f, fmaxf(0.9f, br * 0.24f), C_WHITE, 0.78f * (1.0f - pop));
                if (pop > 0.2f) fb_glow(fb, bx, by, 12.0f * halo_k, c2, pop * 0.72f);
            }
            break;
        }
        case 14: { /* PHASE CHIMES: twilight starfield + metallic glowing chime tubes + harmonic ripples */
            vis_starfield(fb, 0, 18, SF_W, 170, 48 + (int)(k_vs * 54.0f), t, 0xA7F3D0u);
            int nt = 8 + (int)(k_den * 8.0f);
            fb_vgrad(fb, 34, 33, SF_W - 68, 5, 0xE2E8F0u, 0x475569u);
            for (int i = 0; i < nt; i++) {
                float x0_t = 48.0f + i * ((SF_W - 96.0f) / (float)(nt - 1));
                float len = 48.0f + (1.0f - (float)i / (float)nt) * (80.0f + k_ev * 22.0f);
                float sv = sinf(st_t * (0.95f + i * (0.10f + k_hm * 0.09f)));
                float sway = sv * (0.08f + k_mov * 0.24f);
                float bx = x0_t + sinf(sway) * len, by = 38.0f + cosf(sway) * len;
                float hit = clamp01(1.0f - fabsf(sv) * (6.2f - k_gl * 2.5f));
                uint32_t tc = lerp_col(c1, C_WHITE, hit * 0.78f);
                fb_line(fb, x0_t, 38.0f, x0_t, 38.0f + len, 0.8f, c2, 0.18f + k_sp * 0.22f);
                fb_line(fb, x0_t, 38.0f, bx, by, 6.2f, dim_c(tc, 0.35f * halo_k), 0.55f);
                fb_line(fb, x0_t, 38.0f, bx, by, 3.6f, tc, 0.96f * glow_v);
                fb_line(fb, x0_t - 0.8f, 38.0f, bx - 0.8f, by, 1.0f, C_WHITE, 0.58f);
                if (hit > 0.16f) {
                    fb_glow(fb, bx, by, (14.0f * hit + pk * 8.0f) * halo_k, c2, hit * 0.88f);
                    fb_ring(fb, bx, by, 5.0f + (1.0f - hit) * (18.0f + dec_k * 12.0f), 1.4f, C_WHITE, hit * 0.84f);
                }
            }
            break;
        }
        default: { /* 15: STARLIGHT PULSE: twin moving diagonal constellation scanlines on pitch-black space */
            vis_starfield(fb, 0, 18, SF_W, 182, 72 + (int)(k_vs * 88.0f), t, 0xBFDBFEu);
            float scan1 = st_t * 0.62f + 0.7854f;
            float scan2 = -st_t * 0.39f + 2.3562f + k_ev * 1.4f;
            float s1x = cosf(scan1) * 235.0f, s1y = sinf(scan1) * 140.0f;
            float s2x = cosf(scan2) * 235.0f, s2y = sinf(scan2) * 140.0f;
            fb_line(fb, cx - s1x, cy - s1y, cx + s1x, cy + s1y, 2.4f + k_sp * 2.2f, c1, 0.22f * halo_k);
            fb_line(fb, cx - s1x, cy - s1y, cx + s1x, cy + s1y, 1.1f, 0xFFFFFFu, 0.70f * glow_v);
            fb_line(fb, cx - s2x, cy - s2y, cx + s2x, cy + s2y, 2.4f + k_sp * 2.2f, c2, 0.22f * halo_k);
            fb_line(fb, cx - s2x, cy - s2y, cx + s2x, cy + s2y, 1.1f, 0xFDE68Au, 0.65f * glow_v);
            int ns = 8 + (int)(k_den * 8.0f);
            float sx[16], sy[16], sh[16];
            for (int i = 0; i < ns; i++) {
                float a = i * 6.2831853f / (float)ns + st_t * 0.12f;
                float r = 46.0f + (i % 3) * 24.0f + sinf(st_t * 0.9f + i * 1.3f) * (8.0f + k_mov * 20.0f);
                sx[i] = cx + cosf(a) * r * 1.55f;
                sy[i] = cy + sinf(a) * r * 0.72f;
                float h1 = clamp01(1.0f - fabsf(sinf(a - scan1)) * (7.2f - k_gl * 3.0f));
                float h2 = clamp01(1.0f - fabsf(sinf(a - scan2)) * (7.2f - k_gl * 3.0f));
                sh[i] = fmaxf(h1, h2);
            }
            for (int i = 0; i < ns; i++) {
                int j = (i + 2 + (int)(k_hm * 3.0f)) % ns;
                float hit = fmaxf(sh[i], sh[j]);
                float beam = (0.16f + hit * 0.56f) * glow_v;
                uint32_t bc = lerp_col(lerp_col(c1, c2, (float)i / (float)ns), C_WHITE, hit * 0.68f);
                fb_line(fb, sx[i], sy[i], sx[j], sy[j], 3.0f, bc, clamp01(beam * 0.28f * halo_k));
                fb_line(fb, sx[i], sy[i], sx[j], sy[j], 1.1f + hit * 0.9f, bc, clamp01(beam));
            }
            for (int i = 0; i < ns; i++) {
                float hit = sh[i];
                if (hit > 0.22f) fb_ring(fb, sx[i], sy[i], 6.0f + (1.0f - hit) * (14.0f + dec_k * 10.0f), 1.2f, C_WHITE, hit * 0.76f);
                aj_draw_spike_star(fb, sx[i], sy[i], (5.5f + hit * 9.0f + pk * 4.0f) * halo_k, (i & 1) ? c1 : c2, 0.80f + hit * 0.20f);
            }
            aj_draw_spike_star(fb, cx, cy, (12.0f + pk * 10.0f) * halo_k, C_WHITE, 0.82f * glow_v);
            break;
        }
        }
    }

    char hdr[48];
    snprintf(hdr, sizeof(hdr), "%02d/16  %s", sc + 1, SCENES[sc]);
    fb_rrect(fb, 6, 4, SF_W - 12, 18, 3.0f, 0x050914u, 0.84f);
    fb_text(fb, 12, 9, hdr, C_WHITE, 1);
    char syn[48];
    snprintf(syn, sizeof(syn), "4D:%.22s", st->preset_name[0] ? st->preset_name : "SYNTH");
    fb_text_right(fb, SF_W - 12, 9, syn, c1, 1);
    draw_kstrip(fb, st, 0, 1, c1);
}

/* ==================== ANATOMICAL KOI + 30 VISUAL KITS (SCREEN 2) ==================== */

static void draw_koi_fish(uint32_t *fb, float cx, float cy, float ang, float scale, float phase,
                          uint32_t body_c, uint32_t spot1, uint32_t spot2, uint32_t fin_c) {
    /* True Nishikigoi anatomy: cast shadow, curved 10-segment spine, rowing pectoral/pelvic fins,
       forked fan tail, tapered body, calico spots, eyes, and twin barbels */
    float ca = cosf(ang), sa = sinf(ang);
    float px = -sa, py = ca; /* perpendicular normal */
    float spine_x[10], spine_y[10], width_r[10];
    static const float WR[10] = { 4.2f, 6.2f, 7.2f, 7.0f, 6.0f, 4.8f, 3.6f, 2.5f, 1.7f, 1.2f };
    for (int i = 0; i < 10; i++) {
        float back = (i - 2.0f) * 5.2f * scale;
        float sway = sinf(phase - i * 0.58f) * (0.4f + i * 0.65f) * scale;
        spine_x[i] = cx - ca * back + px * sway;
        spine_y[i] = cy - sa * back + py * sway;
        width_r[i] = WR[i] * scale;
    }

    /* Soft pond-floor shadow */
    for (int i = 0; i < 10; i += 2) {
        fb_circle(fb, spine_x[i] + 6.0f, spine_y[i] + 8.0f, width_r[i] * 1.15f, 0x010D10u, 0.34f);
    }

    /* Pectoral fins (sweeping fan wings behind head) */
    float row_l = sinf(phase * 0.9f) * 0.28f;
    float row_r = -row_l;
    float pfx = spine_x[2], pfy = spine_y[2];
    fb_ell_rot(fb, pfx + px * 8.5f * scale, pfy + py * 8.5f * scale, 9.0f * scale, 4.0f * scale, ang + 0.95f + row_l, fin_c, 0.72f);
    fb_ell_rot(fb, pfx - px * 8.5f * scale, pfy - py * 8.5f * scale, 9.0f * scale, 4.0f * scale, ang - 0.95f + row_r, fin_c, 0.72f);

    /* Pelvic fins (smaller rear stabilizers) */
    float vfx = spine_x[5], vfy = spine_y[5];
    fb_ell_rot(fb, vfx + px * 5.2f * scale, vfy + py * 5.2f * scale, 5.2f * scale, 2.5f * scale, ang + 1.05f - row_l * 0.5f, fin_c, 0.62f);
    fb_ell_rot(fb, vfx - px * 5.2f * scale, vfy - py * 5.2f * scale, 5.2f * scale, 2.5f * scale, ang - 1.05f - row_r * 0.5f, fin_c, 0.62f);

    /* Flowing forked fan tail */
    float tx0 = spine_x[9], ty0 = spine_y[9];
    float tang = ang + sinf(phase - 5.4f) * 0.42f;
    float tca = cosf(tang), tsa = sinf(tang);
    float tpx = -tsa, tpy = tca;
    fb_tri(fb, tx0, ty0,
           tx0 - tca * 14.0f * scale + tpx * 8.5f * scale, ty0 - tsa * 14.0f * scale + tpy * 8.5f * scale,
           tx0 - tca * 8.0f * scale, ty0 - tsa * 8.0f * scale, fin_c, 0.80f);
    fb_tri(fb, tx0, ty0,
           tx0 - tca * 14.0f * scale - tpx * 8.5f * scale, ty0 - tsa * 14.0f * scale - tpy * 8.5f * scale,
           tx0 - tca * 8.0f * scale, ty0 - tsa * 8.0f * scale, fin_c, 0.80f);

    /* Smooth tapered body contour with interpolated midpoints so tail never breaks into dots */
    for (int i = 9; i >= 0; i--) {
        if (i < 9) {
            float mx = 0.5f * (spine_x[i] + spine_x[i + 1]);
            float my = 0.5f * (spine_y[i] + spine_y[i + 1]);
            float mr = 0.5f * (width_r[i] + width_r[i + 1]);
            fb_circle(fb, mx, my, mr, body_c, 0.98f);
        }
        fb_circle(fb, spine_x[i], spine_y[i], width_r[i], body_c, 0.98f);
    }
    /* Dorsal fin ridge along upper spine */
    for (int i = 3; i <= 7; i++) {
        float sw = sinf(phase - i * 0.6f) * 1.6f * scale;
        fb_circle(fb, spine_x[i] + px * sw, spine_y[i] + py * sw, 1.4f * scale, fin_c, 0.85f);
    }
    /* Calico / Kohaku dorsal markings */
    fb_ell_rot(fb, spine_x[1], spine_y[1], 4.2f * scale, 3.6f * scale, ang, spot1, 0.92f);
    fb_ell_rot(fb, spine_x[3] + px * 0.8f * scale, spine_y[3] + py * 0.8f * scale, 5.2f * scale, 4.0f * scale, ang + 0.2f, spot1, 0.92f);
    fb_ell_rot(fb, spine_x[6] - px * 0.7f * scale, spine_y[6] - py * 0.7f * scale, 3.8f * scale, 2.8f * scale, ang - 0.1f, spot2, 0.90f);

    /* Twin whiskers (barbels) & dark eyes on head */
    float hx = spine_x[0], hy = spine_y[0];
    fb_line(fb, hx + ca * 3.0f * scale + px * 2.5f * scale, hy + sa * 3.0f * scale + py * 2.5f * scale,
                hx + ca * 7.5f * scale + px * 6.0f * scale, hy + sa * 7.5f * scale + py * 6.0f * scale, 1.0f, fin_c, 0.8f);
    fb_line(fb, hx + ca * 3.0f * scale - px * 2.5f * scale, hy + sa * 3.0f * scale - py * 2.5f * scale,
                hx + ca * 7.5f * scale - px * 6.0f * scale, hy + sa * 7.5f * scale - py * 6.0f * scale, 1.0f, fin_c, 0.8f);
    fb_circle(fb, spine_x[1] + px * 3.6f * scale, spine_y[1] + py * 3.6f * scale, 1.25f * scale, 0x05080Au, 1.0f);
    fb_circle(fb, spine_x[1] - px * 3.6f * scale, spine_y[1] - py * 3.6f * scale, 1.25f * scale, 0x05080Au, 1.0f);
}

/* ==================== AURORA-GRADE ATMOSPHERIC HELPERS (SCREEN 2) ==================== */

static void vis_starfield(uint32_t *fb, int sx, int sy, int sw, int max_h, int count, float t, uint32_t col) {
    if (max_h < 8) return;
    for (int i = 0; i < count; i++) {
        int px = sx + ((i * 73 + (i * i * 17)) % sw);
        int py = sy + 2 + ((i * 41 + (i % 7) * 19) % max_h);
        float tw = 0.35f + 0.65f * (0.5f + 0.5f * sinf(t * (1.1f + (i & 7) * 0.31f) + i * 2.13f));
        if ((i & 15) == 0) {
            px_add(fb, px, py, 0xFFFFFFu, 0.92f * tw);
            px_add(fb, px - 1, py, col, 0.42f * tw);
            px_add(fb, px + 1, py, col, 0.42f * tw);
            px_add(fb, px, py - 1, col, 0.42f * tw);
            px_add(fb, px, py + 1, col, 0.42f * tw);
        } else if ((i & 3) == 0) {
            px_add(fb, px, py, 0xF8FAFCu, 0.78f * tw);
            px_add(fb, px + 1, py, col, 0.25f * tw);
        } else {
            px_add(fb, px, py, col, 0.52f * tw);
        }
    }
}

static void vis_pine_shore(uint32_t *fb, int sx, int sw, int base_y, int gap_half, int seed) {
    int mid = sx + sw / 2;
    for (int x = sx; x < sx + sw; x += 4) {
        int d = abs(x - mid);
        if (gap_half > 0 && d < gap_half - 10) continue;
        float edge = (gap_half > 0) ? clamp01((float)(d - (gap_half - 10)) / 30.0f) : 1.0f;
        int h_hash = ((x * 37 + seed * 97) ^ (x >> 2)) & 31;
        if (h_hash < 5 && edge > 0.7f) continue;
        int th = (int)((11.0f + (float)(h_hash % 22)) * (0.45f + 0.55f * edge));
        int tw = 5 + (h_hash & 3);
        int tx = x + ((h_hash & 1) ? 1 : -1);
        fb_tri(fb, (float)(tx - tw), (float)(base_y + 2), (float)tx, (float)(base_y - th), (float)(tx + tw), (float)(base_y + 2), 0x010409u, 0.96f);
    }
    if (gap_half > 0) {
        fb_rect(fb, sx, base_y, mid - gap_half + 12, 3, 0x010409u);
        fb_rect(fb, mid + gap_half - 12, base_y, (sx + sw) - (mid + gap_half - 12), 3, 0x010409u);
    } else {
        fb_rect(fb, sx, base_y, sw, 4, 0x010409u);
    }
}

static void vis_water_reflect(uint32_t *fb, int sx, int sy, int sw, int sh, int horiz_y, float t, uint32_t tint, float tint_mix) {
    int x_end = sx + sw, y_end = sy + sh;
    if (x_end > SF_W) x_end = SF_W;
    if (y_end > SF_H) y_end = SF_H;
    int water_h = y_end - horiz_y;
    if (water_h <= 2 || horiz_y <= sy + 4) return;
    /* Subtle dark horizon shoreline sheen */
    fb_rect_blend(fb, sx, horiz_y, sw, 2, 0x020810u, 0.65f);
    for (int y = horiz_y + 1; y < y_end; y++) {
        int dy = y - horiz_y;
        float v = (float)dy / (float)water_h;
        int src_y = horiz_y - 1 - (int)(dy * 1.48f);
        if (src_y < sy) src_y = sy + ((sy - src_y) % 24);
        if (src_y >= horiz_y) src_y = horiz_y - 1;
        float wave_amp = 1.6f + v * 9.0f;
        float wave_off = sinf(dy * 0.48f + t * 2.3f) * wave_amp
                       + sinf(dy * 1.15f - t * 3.1f) * (1.2f + v * 2.4f);
        float atten = 0.72f - v * 0.30f;
        float shim = 0.04f + 0.06f * (0.5f + 0.5f * sinf(dy * 0.92f + t * 3.8f));
        uint32_t *dst = fb + y * SF_W;
        const uint32_t *src = fb + src_y * SF_W;
        int ioff = (int)wave_off;
        for (int x = sx; x < x_end; x++) {
            int src_x = x + ioff + (int)(sinf(x * 0.045f + dy * 0.32f + t * 1.7f) * (1.5f + v * 3.0f));
            if (src_x < sx) src_x = sx;
            if (src_x >= x_end) src_x = x_end - 1;
            uint32_t sc = src[src_x];
            int sr = (int)(((sc >> 16) & 0xFF) * atten);
            int sg = (int)(((sc >> 8) & 0xFF) * atten);
            int sb = (int)((sc & 0xFF) * atten);
            if (tint_mix > 0.005f) {
                sr = (int)(sr * (1.0f - tint_mix) + ((tint >> 16) & 0xFF) * shim);
                sg = (int)(sg * (1.0f - tint_mix) + ((tint >> 8) & 0xFF) * shim);
                sb = (int)(sb * (1.0f - tint_mix) + (tint & 0xFF) * shim);
            }
            dst[x] = pack_rgb(sr, sg, sb);
        }
    }
}

static void vis_aurora_curtains(uint32_t *fb, int sx, int sy, int sw, int max_y, float t, float pk, float glow,
                                uint32_t c_base, uint32_t c_mid, uint32_t c_top, float intensity) {
    int y_end = max_y;
    if (y_end > SF_H) y_end = SF_H;
    int h_span = y_end - sy;
    if (h_span < 16) return;
    /* Two flowing silky curtains with fine vertical ray striations */
    for (int layer = 0; layer < 2; layer++) {
        float l_spd = (layer == 0) ? 0.42f : -0.28f;
        float l_gain = intensity * ((layer == 0) ? 0.92f : 0.62f) * (0.72f + 0.42f * glow + 0.25f * pk);
        for (int x = sx; x < sx + sw; x++) {
            float u = (float)(x - sx) / (float)sw;
            float env = sinf(u * 3.14159f);
            float fold = sinf(u * (layer == 0 ? 7.4f : 10.6f) + t * l_spd + layer * 2.1f)
                       + 0.48f * cosf(u * 17.5f - t * (l_spd * 1.4f) + layer);
            float ray = 0.38f + 0.62f * powf(0.5f + 0.5f * sinf(x * (layer == 0 ? 0.34f : 0.52f) + t * (1.3f - layer * 0.5f) + fold * 2.4f), 2.2f);
            float col_env = (layer == 0) ? (0.35f + 0.65f * expf(-(u - 0.44f) * (u - 0.44f) * 9.5f))
                                         : (0.28f + 0.72f * (0.5f + 0.5f * sinf(u * 6.2f + t * 0.22f)));
            float strength = ray * col_env * (0.35f + 0.65f * env) * l_gain;
            if (strength < 0.04f) continue;

            float crest = sy + (float)h_span * ((layer == 0 ? 0.74f : 0.56f) + 0.14f * sinf(u * 5.2f + t * 0.36f + layer));
            float ray_h = (float)h_span * ((layer == 0 ? 0.72f : 0.58f) + 0.16f * sinf(u * 8.4f - t * 0.52f + layer * 1.4f));
            int y0 = (int)(crest - ray_h);
            int y1 = (int)crest;
            if (y0 < sy) y0 = sy;
            if (y1 > y_end) y1 = y_end;
            float inv = 1.0f / fmaxf(1.0f, (float)(y1 - y0));
            for (int y = y0; y < y1; y++) {
                float p = (float)(y - y0) * inv; /* 0=top fade -> 1=bright lower crest */
                /* Silky aurora profile: sharp bright emerald lower edge, tall feathered teal/violet tail */
                float vert = powf(p, 1.85f) * (1.0f - powf(fmaxf(0.0f, p - 0.86f) / 0.14f, 1.8f));
                float a = strength * vert;
                if (a < 0.015f) continue;
                uint32_t col = (p > 0.64f) ? lerp_col(c_mid, c_base, (p - 0.64f) / 0.36f)
                                           : lerp_col(c_top, c_mid, p / 0.64f);
                px_add(fb, x, y, col, a);
            }
        }
    }
}

static void draw_visual_kit(uint32_t *fb, const StarfishGfxState *st, int sx, int sy, int sw, int sh) {
    /* Smooth accumulated phase + gentle 3-band music reactivity (NO strobing flashes!) */
    float b_low = clamp01(st->band_low);
    float b_mid = clamp01(st->band_mid);
    float b_hi  = clamp01(st->band_high);
    float np    = clamp01(st->note_pulse);
    float dp    = clamp01(st->drum_pulse);
    float music = fminf(1.0f, b_low * 0.55f + b_mid * 0.35f + b_hi * 0.25f + np * 0.18f + dp * 0.18f);
    float t = st->vis_phase;
    float glow = clamp01(st->vis_chaos / 100.0f);     /* K4: GLOW (0=crisp minimal, 1=lush bloom) */
    float chaos = glow;                               /* Particle/detail richness follows GLOW */
    float pk = (b_low * 0.52f + b_mid * 0.24f + dp * 0.22f) * (0.45f + 0.55f * glow); /* Smooth musical pulse */
    int kit = st->vis_kit;
    if (kit >= 30) kit = ((int)(st->t / 12.0f)) % 30; /* AUTO cycles all 30 kits every 12s */
    if (kit < 0) kit = 0;
    float energy = 0.28f + (st->vis_intens / 100.0f) * 0.62f + music * 0.34f;
    uint32_t c0 = st->vis_col[0], c1 = st->vis_col[1], c2 = st->vis_col[2], c3 = st->vis_col[3];
    float cx = sx + sw * 0.5f, cy = sy + sh * 0.5f;

    switch (kit) {
        case 0: { /* SAND DUNES (velvet twilight sky + stars + luminous sun halo + rim-lit rolling dunes) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x050614u, lerp_col(0x1E1228u, c0, 0.24f));
            vis_starfield(fb, sx, sy, sw, sh / 2, 34, t, 0xFDE68Au);
            float r = 22.0f + pk * 12.0f + sinf(t * 1.4f) * 2.5f;
            fb_glow(fb, cx, sy + 50.0f, r + 62.0f, c0, 0.42f + glow * 0.20f);
            fb_glow(fb, cx, sy + 50.0f, r + 24.0f, c3, 0.45f);
            fb_circle(fb, cx, sy + 50.0f, r, lerp_col(c0, c3, 0.68f), 0.96f);
            for (int l = 0; l < 4; l++) {
                float base = sy + 72.0f + l * 20.0f;
                float spd = (l & 1 ? -0.65f : 0.48f + l * 0.22f);
                uint32_t dcol = lerp_col(lerp_col(c1, c2, 0.25f + l * 0.22f), 0x06040Cu, l * 0.22f);
                for (int px = sx; px < sx + sw; px += 2) {
                    int si = ((px - sx) / 2) & 127;
                    float wy = base + sinf(px * (0.012f + l * 0.005f) + t * spd + l * 1.4f) * (11.0f + l * 2.5f) * fminf(1.4f, energy) - fabsf(st->scope[si]) * 12.0f;
                    int iy = (int)fmaxf((float)(sy + 42), fminf((float)(sy + sh - 2), wy));
                    fb_rect(fb, px, iy, 2, sy + sh - iy, dcol);
                    px_add(fb, px, iy, l == 3 ? c3 : c0, 0.48f - l * 0.06f);
                    px_add(fb, px + 1, iy, l == 3 ? c3 : c0, 0.48f - l * 0.06f);
                }
            }
            for (int i = 0; i < 14 + (int)(chaos * 16); i++) {
                float px = sx + fmodf(i * 41.0f + t * (22.0f + chaos * 34.0f), (float)(sw - 4));
                float py = sy + 16.0f + fmodf(i * 29.0f + sinf(t + i) * 14.0f + 200.0f, (float)(sh - 24));
                fb_glow(fb, px, py, 3.8f, c3, 0.35f);
                px_add(fb, (int)px, (int)py, c3, 0.90f);
            }
            break;
        }
        case 1: { /* KOI POND: anatomical Nishikigoi + notched lily pads + lotus bloom + silky caustics */
            fb_vgrad(fb, sx, sy, sw, sh, 0x011116u, 0x032A30u);
            for (int c = 0; c < 6; c++) {
                float bx = sx + 48.0f + c * 82.0f + sinf(t * 0.55f + c * 1.1f) * 24.0f;
                float by = sy + 36.0f + cosf(t * 0.48f + c * 1.4f) * 24.0f;
                fb_glow(fb, bx, by, 44.0f, 0x2DD4BFu, 0.11f + glow * 0.08f);
            }
            for (int r = 0; r < 6; r++) {
                float phs = fmodf(t * 0.30f + r * 0.166f, 1.0f);
                float rx = sx + 68.0f + ((r * 137) % (sw - 136));
                float ry = sy + 28.0f + ((r * 73) % (sh - 56));
                fb_ring(fb, rx, ry, 5.0f + phs * 46.0f, 1.1f, c0, (1.0f - phs) * 0.55f);
            }
            for (int f = 0; f < 3; f++) {
                float sp = 0.42f + f * 0.11f;
                float a = t * sp + f * 2.094f;
                float rx = 128.0f + f * 26.0f, ry = 40.0f + (f % 2) * 14.0f;
                float fx = cx + cosf(a) * rx;
                float fy = cy + sinf(a * 1.25f) * ry;
                float vx = -sinf(a) * rx * sp;
                float vy = cosf(a * 1.25f) * ry * 1.25f * sp;
                float heading = atan2f(vy, vx);
                if (f == 0) draw_koi_fish(fb, fx, fy, heading, 1.18f, t * 7.2f, 0xF8FAFCu, 0xEF4444u, 0xF97316u, 0xE2E8F0u);
                else if (f == 1) draw_koi_fish(fb, fx, fy, heading, 0.98f, t * 8.1f + 1.4f, 0xFEF3C7u, 0xF97316u, 0x1E293Bu, 0xFDE68Au);
                else draw_koi_fish(fb, fx, fy, heading, 0.88f, t * 8.8f + 2.8f, 0xFBBF24u, 0xF59E0Bu, 0xFEF3C7u, 0xFEF08Au);
            }
            static const float LX[3] = { 62.0f, 408.0f, 344.0f };
            static const float LY[3] = { 34.0f, 118.0f, 28.0f };
            static const float LR[3] = { 21.0f, 24.0f, 17.0f };
            for (int p = 0; p < 3; p++) {
                float px = sx + LX[p] + sinf(t * 0.45f + p) * 3.5f;
                float py = sy + LY[p] + cosf(t * 0.35f + p) * 2.0f;
                float r = LR[p];
                fb_circle(fb, px + 3, py + 4, r, 0x01090Cu, 0.48f);
                fb_circle(fb, px, py, r, 0x0F766Eu, 0.95f);
                fb_circle(fb, px, py, r * 0.78f, 0x10B981u, 0.48f);
                float na = p * 2.1f + 0.5f;
                fb_tri(fb, px, py,
                       px + cosf(na - 0.25f) * (r + 2), py + sinf(na - 0.25f) * (r + 2),
                       px + cosf(na + 0.25f) * (r + 2), py + sinf(na + 0.25f) * (r + 2), 0x022126u, 1.0f);
                for (int v = 0; v < 5; v++) {
                    float va = na + 1.0f + v * 0.9f;
                    fb_line(fb, px, py, px + cosf(va) * r * 0.85f, py + sinf(va) * r * 0.85f, 1.0f, 0x6EE7B7u, 0.45f);
                }
                if (p == 0) {
                    fb_glow(fb, px, py, 16.0f, 0xFB7185u, 0.32f);
                    for (int k = 0; k < 6; k++) {
                        float ka = t * 0.25f + k * 1.0472f;
                        fb_ell_rot(fb, px + cosf(ka) * 6.5f, py + sinf(ka) * 6.5f, 6.0f, 3.0f, ka, 0xFB7185u, 0.92f);
                    }
                    fb_circle(fb, px, py, 3.5f, 0xFDE047u, 1.0f);
                }
            }
            break;
        }
        case 2: { /* BLADE RUNNER (velvet neon sky + skyline haze + glowing rain + rippling street reflection) */
            int hz = sy + (int)(sh * 0.64f);
            fb_vgrad(fb, sx, sy, sw, sh, 0x040210u, 0x220836u);
            vis_starfield(fb, sx, sy, sw, hz - sy - 16, 36, t, 0xE879F9u);
            fb_glow(fb, cx, (float)(hz - 16), 88.0f + pk * 22.0f, c1, 0.44f);
            fb_glow(fb, cx, (float)(hz - 16), 46.0f, c2, 0.45f);
            fb_circle(fb, cx, (float)(hz - 16), 30.0f, c2, 0.95f);
            for (int s = 0; s < 5; s++) fb_rect(fb, (int)(cx - 34), hz - 20 + s * 6, 68, 2, 0x16052Eu);
            for (int b = 0; b < 20; b++) {
                int bw = 18 + (b * 13) % 18, bh = 18 + (b * 29 + (b % 3) * 19) % 48, bx = sx + b * 24;
                fb_rect(fb, bx, hz - bh, bw, bh, 0x04020Du);
                if (b % 2 == 0) fb_rect(fb, bx + 4, hz - bh + 5, 4, 2, c0);
                if (b % 3 == 0) fb_rect(fb, bx + bw - 8, hz - bh + 11, 5, 2, c1);
                if (b % 4 == 1) fb_rect(fb, bx + 5, hz - bh + 18, 3, 2, c3);
            }
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t * 1.1f, c1, 0.22f);
            float off = fmodf(t * (2.0f + energy * 0.8f), 1.0f);
            for (int g = 0; g < 6; g++) {
                float u = (g + off) / 6.0f, yy = hz + u * u * (sy + sh - hz);
                fb_rect_blend(fb, sx, (int)yy, sw, 1, lerp_col(c1, c0, u), 0.35f + u * 0.45f);
            }
            for (int lx = -6; lx <= 6; lx++) fb_line(fb, cx + lx * 14.0f, (float)hz, cx + lx * 82.0f, (float)(sy + sh), 1.0f, c0, 0.45f);
            for (int r = 0; r < 18 + (int)(chaos * 14); r++) {
                float rx = sx + fmodf(r * 37.0f + t * 40.0f, (float)sw);
                float ry = sy + fmodf(r * 53.0f + t * 220.0f, (float)(sh - 12));
                if (rx > sx + 4 && ry < sy + sh - 12)
                    fb_line(fb, rx, ry, rx - 3.0f, ry + 10.0f, 1.0f, c3, 0.42f);
            }
            break;
        }
        case 3: { /* VOLCANO (ashy night sky + glowing magma cone + additive lava bloom + calm lake reflection) */
            int hz = sy + (int)(sh * 0.74f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x0A0206u, 0x3D0B08u);
            vis_starfield(fb, sx, sy, sw, (hz - sy) / 2, 24, t, 0xFED7AAu);
            fb_glow(fb, cx, sy + 52.0f, 88.0f + pk * 34.0f, c0, 0.52f);
            for (int yy = sy + 48; yy < hz; yy++) {
                float u = (float)(yy - (sy + 48)) / (float)fmaxf(1.0f, (float)(hz - (sy + 48)));
                int hw = (int)(22 + u * 168);
                fb_rect(fb, (int)cx - hw, yy, hw * 2, 1, 0x100506u);
                if (u > 0.04f) {
                    int lw = 3 + (int)(sinf(yy * 0.16f - t * 4.0f) * 2.5f);
                    uint32_t lc1 = lerp_col(c3, c1, u);
                    px_add(fb, (int)cx - (int)(u * 28), yy, lc1, 0.90f);
                    fb_rect(fb, (int)cx - (int)(u * 28) - lw / 2, yy, lw, 1, lc1);
                    fb_rect(fb, (int)cx + (int)(u * 40) - lw / 2, yy, lw, 1, lerp_col(c0, c1, u));
                }
            }
            fb_ellipse(fb, cx, sy + 48.0f, 24.0f, 6.0f, c3, 0.96f);
            for (int e = 0; e < 22 + (int)(chaos * 18); e++) {
                float phs = fmodf(t * (0.42f + (e % 7) * 0.08f) + e * 0.19f, 1.0f);
                float ex = cx + sinf(t * 2.2f + e * 1.7f) * (16.0f + phs * 96.0f);
                float ey = sy + 48.0f - phs * 54.0f;
                if (ey > sy + 2) {
                    fb_glow(fb, ex, ey, 5.0f, c0, (1.0f - phs) * 0.38f);
                    fb_circle(fb, ex, ey, 1.8f * (1.0f - phs) + 0.7f, e % 2 ? c3 : c0, 1.0f - phs * 0.55f);
                }
            }
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t, c0, 0.25f);
            break;
        }
        case 4: { /* SPACE TRIP (deep velvet nebula + crisp stars + ringed planet + luminous warp trails) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010108u, 0x0E062Cu);
            vis_starfield(fb, sx, sy, sw, sh - 6, 48, t, 0xC7D2FEu);
            fb_glow(fb, cx, cy, 110.0f + pk * 24.0f, c1, 0.16f + glow * 0.12f);
            fb_glow(fb, cx + 92.0f, sy + 48.0f, 56.0f, c0, 0.42f);
            fb_circle(fb, cx + 92.0f, sy + 48.0f, 20.0f, lerp_col(c0, c3, 0.35f), 0.96f);
            fb_ell_rot(fb, cx + 92.0f, sy + 48.0f, 40.0f, 6.0f, -0.25f, c3, 0.68f);
            for (int i = 0; i < 36 + (int)(chaos * 22); i++) {
                float ang = i * 2.39996f;
                float z = fmodf(i * 0.09f + t * (0.38f + energy * 0.32f), 1.0f);
                float d = z * z * 235.0f, d0 = fmaxf(0.0f, z - 0.07f) * fmaxf(0.0f, z - 0.07f) * 235.0f;
                float x0 = cx + cosf(ang) * d0, y0 = cy + sinf(ang) * d0 * 0.55f;
                float x1 = cx + cosf(ang) * d,  y1 = cy + sinf(ang) * d * 0.55f;
                if (x1 > sx + 2 && x1 < sx + sw - 2 && y1 > sy + 2 && y1 < sy + sh - 2)
                    fb_line(fb, x0, y0, x1, y1, 0.9f + z * 1.3f, (i % 3 == 0) ? c2 : c3, 0.30f + z * 0.68f);
            }
            break;
        }
        case 5: { /* AURORA SKY (faithful reference quality: velvet sky + pinpoint stars + volumetric curtains + mountains + pine shore + rippling water reflection) */
            int hz = sy + (int)(sh * 0.72f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x010309u, 0x041322u);
            vis_starfield(fb, sx, sy, sw, (int)(sh * 0.56f), 62, t, 0xE2E8F0u);
            /* Soft volumetric emerald / mint / indigo northern lights curtains */
            vis_aurora_curtains(fb, sx, sy, sw, hz - 2, t, pk, glow,
                                0x6EE7B7u, 0x2DD4BFu, 0x312E81u, 1.0f);
            /* Dual layered velvety mountain silhouettes matching Aurora reference */
            for (int l = 0; l < 2; l++) {
                uint32_t mcol = (l == 0) ? 0x050C16u : 0x02060Cu;
                for (int px = sx; px < sx + sw; px++) {
                    float u = (float)(px - sx) / (float)sw;
                    float mh = (l == 0)
                        ? (22.0f + 22.0f * expf(-(u - 0.64f) * (u - 0.64f) * 18.0f) + 18.0f * expf(-(u - 0.24f) * (u - 0.24f) * 16.0f))
                        : (18.0f + 34.0f * expf(-(u - 0.43f) * (u - 0.43f) * 32.0f) + 20.0f * expf(-(u - 0.85f) * (u - 0.85f) * 12.0f));
                    int my = hz - (int)mh;
                    if (my < sy + 18) my = sy + 18;
                    fb_rect(fb, px, my, 1, hz - my, mcol);
                }
            }
            /* Crisp dark pine tree skyline leaving a central mirror opening */
            vis_pine_shore(fb, sx, sw, hz, 34, 5);
            /* Real rippling sinusoidal water reflection mirroring the sky aurora curtains */
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t, 0x34D399u, 0.30f);
            break;
        }
        case 6: { /* BIOLUM DEEP (volumetric underwater light shafts + glowing jellyfish + rising pearl bubbles) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010612u, 0x032234u);
            for (int r = 0; r < 5; r++) {
                float rx0 = sx + 52.0f + r * 92.0f + sinf(t * 0.25f + r) * 18.0f;
                for (int dy = 0; dy < sh; dy += 2) {
                    float w = 8.0f + (float)dy * 0.16f;
                    float a = (1.0f - (float)dy / (float)sh) * (0.045f + glow * 0.035f);
                    fb_rect_blend(fb, (int)(rx0 + dy * 0.18f - w * 0.5f), sy + dy, (int)w, 2, 0x38BDF8u, a);
                }
            }
            for (int j = 0; j < 3; j++) {
                float jx = sx + 100.0f + j * 135.0f + sinf(t * (0.55f + j * 0.15f) + j) * 26.0f;
                float jy = sy + 54.0f + sinf(t * (1.1f + j * 0.2f) + j * 1.8f) * 18.0f;
                uint32_t jc = j == 0 ? c0 : (j == 1 ? c1 : c2);
                float bell = 17.0f + (j == 1 ? 6.0f : 0.0f) + pk * 6.0f;
                fb_glow(fb, jx, jy, bell * 2.5f, jc, 0.36f + glow * 0.16f);
                fb_ellipse(fb, jx, jy, bell, bell * 0.72f, jc, 0.86f);
                fb_ellipse(fb, jx, jy - 2.0f, bell * 0.62f, bell * 0.35f, C_WHITE, 0.34f);
                for (int tn = -2; tn <= 2; tn++) {
                    float tx0 = jx + tn * (bell * 0.3f), ty0 = jy + bell * 0.4f;
                    for (int sg = 1; sg <= 6; sg++) {
                        float tx1 = tx0 + sinf(t * 2.6f + sg * 0.9f + tn + j) * 5.5f, ty1 = ty0 + 9.0f;
                        fb_line(fb, tx0, ty0, tx1, ty1, 1.2f, jc, 0.78f - sg * 0.11f);
                        tx0 = tx1; ty0 = ty1;
                    }
                }
            }
            for (int b = 0; b < 18; b++) {
                fb_ring(fb, sx + ((b * 61) % sw), sy + sh - fmodf(t * (16.0f + (b % 5) * 6.0f) + b * 23.0f, (float)sh), 1.6f + (b % 3), 1.0f, c3, 0.56f);
            }
            break;
        }
        case 7: { /* ZEN LOTUS (velvet twilight reflection + luminous mandala petals) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x090414u, 0x061E24u);
            vis_starfield(fb, sx, sy, sw, sh / 2, 26, t, c3);
            int petals = 8 + (int)(chaos * 4);
            fb_glow(fb, cx, cy, 88.0f + pk * 26.0f, c0, 0.38f + glow * 0.16f);
            for (int layer = 2; layer >= 0; layer--) {
                uint32_t pc = layer == 2 ? c2 : (layer == 1 ? c0 : c1);
                float r = 22.0f + layer * 17.0f + pk * 10.0f;
                float rot = t * (layer % 2 ? -0.42f : 0.32f);
                for (int p = 0; p < petals; p++) {
                    float a = rot + p * (6.28318f / petals);
                    fb_ell_rot(fb, cx + cosf(a) * r, cy + sinf(a) * r * 0.76f, 12.0f - layer * 1.5f, 5.5f, a, pc, 0.85f);
                }
            }
            fb_circle(fb, cx, cy, 10.0f + pk * 5.0f, c3, 1.0f);
            break;
        }
        case 8: { /* NEON STORM (velvet stormclouds + volumetric lightning glow + rippling rain puddle reflection) */
            int hz = sy + (int)(sh * 0.74f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x030612u, 0x161230u);
            for (int c = 0; c < 6; c++) {
                float clx = sx + 48.0f + c * 78.0f + sinf(t * 0.4f + c) * 12.0f;
                fb_ellipse(fb, clx, sy + 18.0f, 56.0f, 19.0f, 0x141C2Eu, 0.92f);
                fb_glow(fb, clx, sy + 32.0f, 38.0f + glow * 26.0f, c % 2 ? c0 : c2, 0.14f + glow * 0.18f);
            }
            float bx = cx + sinf(t * 0.38f) * 85.0f, by = sy + 20.0f;
            fb_glow(fb, bx, sy + 64.0f, 58.0f + glow * 28.0f, c0, 0.22f + glow * 0.24f);
            for (int sg = 0; sg < 7; sg++) {
                float nx = bx + sinf(t * 1.3f + sg * 1.9f) * 14.0f, ny = by + 13.0f;
                fb_line(fb, bx, by, nx, ny, 2.8f, c2, 0.32f + glow * 0.32f);
                fb_line(fb, bx, by, nx, ny, 1.1f, c3, 0.55f + glow * 0.35f);
                bx = nx; by = ny;
            }
            for (int r = 0; r < 24; r++) {
                float rx = sx + fmodf(r * 23.0f + t * 48.0f, (float)sw), ry = sy + fmodf(r * 41.0f + t * 210.0f, (float)(hz - sy));
                fb_line(fb, rx, ry, rx - 4.0f, ry + 12.0f, 1.0f, c0, 0.45f);
            }
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t * 1.2f, c0, 0.20f);
            break;
        }
        case 9: { /* SUMI-E INK (ink-wash mountains + moonlit mist + calm river reflection) */
            int hz = sy + (int)(sh * 0.74f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x0B0F18u, 0x242C3Au);
            vis_starfield(fb, sx, sy, sw, (hz - sy) / 2, 22, t, 0xE2E8F0u);
            fb_glow(fb, sx + sw * 0.72f, sy + 38.0f, 56.0f, c1, 0.42f);
            fb_circle(fb, sx + sw * 0.72f, sy + 38.0f, 20.0f, lerp_col(c1, C_WHITE, 0.4f), 0.94f);
            for (int l = 0; l < 3; l++) {
                float by = sy + 64.0f + l * 18.0f;
                uint32_t mcol = l == 0 ? 0x2C3748u : (l == 1 ? 0x1A2332u : 0x0B1018u);
                for (int px = sx; px < sx + sw; px += 2) {
                    int iy = (int)(by + sinf(px * (0.011f + l * 0.005f) + l * 1.9f + t * 0.12f) * 18.0f);
                    if (iy < hz) fb_rect(fb, px, iy, 2, hz - iy, mcol);
                }
            }
            vis_pine_shore(fb, sx, sw, hz, 64, 9);
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t * 0.7f, c1, 0.16f);
            for (int p = 0; p < 12; p++) {
                fb_ell_rot(fb, sx + fmodf(p * 47.0f + t * 24.0f, (float)sw), sy + fmodf(p * 31.0f + t * 14.0f + sinf(t * 2.0f + p) * 10.0f, (float)sh), 3.4f, 1.7f, t + p, p % 3 == 0 ? c1 : c0, 0.85f);
            }
            break;
        }
        case 10: { /* BLACK HOLE (deep starfield + volumetric accretion disk + bright photon ring) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010105u, 0x120604u);
            vis_starfield(fb, sx, sy, sw, sh - 8, 52, t, 0xFED7AAu);
            fb_glow(fb, cx, cy, 94.0f + pk * 24.0f, c0, 0.44f + glow * 0.18f);
            for (int i = 0; i < 7; i++) {
                fb_ell_rot(fb, cx, cy, 48.0f + i * 16.0f, 10.0f + i * 2.8f, -0.18f + sinf(t * 0.45f) * 0.05f, lerp_col(c3, c2, i / 6.0f), 0.72f - i * 0.08f);
            }
            fb_glow(fb, cx, cy, 38.0f, c3, 0.45f);
            fb_ring(fb, cx, cy, 32.0f, 2.8f, c3, 0.94f);
            fb_circle(fb, cx, cy, 29.5f, 0x010102u, 1.0f);
            for (int i = 0; i < 24; i++) {
                float a = t * (0.85f + (i % 4) * 0.25f) + i * 0.9f;
                float r = 40.0f + fmodf(i * 17.0f - t * 24.0f + 200.0f, 96.0f);
                px_add(fb, (int)(cx + cosf(a) * r), (int)(cy + sinf(a) * r * 0.28f), c3, 0.95f);
                fb_circle(fb, cx + cosf(a) * r, cy + sinf(a) * r * 0.28f, 1.5f, c0, 0.80f);
            }
            break;
        }
        case 11: { /* DIGITAL RAIN (velvet matrix haze + additive glowing trails) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010402u, 0x03140Au);
            for (int col = 0; col < 32; col++) {
                float cx0 = sx + 8.0f + col * 14.5f;
                float spd = 50.0f + (col * 29) % 85;
                float head = sy + fmodf(t * spd + col * 37.0f, (float)(sh + 90)) - 20.0f;
                for (int k = 0; k < 12; k++) {
                    float py = head - k * 7.5f;
                    if (py >= sy && py < sy + sh - 4) {
                        uint32_t mc = k == 0 ? c3 : lerp_col(c0, c1, k / 11.0f);
                        if (k == 0) fb_glow(fb, cx0 + 3.0f, py + 2.5f, 8.0f, c0, 0.45f);
                        fb_rrect(fb, (int)cx0, (int)py, 6, 4, 1.0f, mc, 1.0f - k * 0.08f);
                    }
                }
            }
            break;
        }
        case 12: { /* SAKURA WIND (twilight plum sky + stars + luminous moon + mountain silhouette + calm water reflection) */
            int hz = sy + (int)(sh * 0.75f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x100516u, 0x3D122Eu);
            vis_starfield(fb, sx, sy, sw, (hz - sy) / 2, 34, t, 0xFBCFE8u);
            fb_glow(fb, sx + sw * 0.76f, sy + 40.0f, 58.0f, c3, 0.48f);
            fb_circle(fb, sx + sw * 0.76f, sy + 40.0f, 22.0f, c3, 0.96f);
            fb_line(fb, sx, sy + 18.0f, sx + 170.0f, sy + 52.0f, 5.0f, 0x180912u, 1.0f);
            fb_line(fb, sx + 92.0f, sy + 36.0f, sx + 210.0f, sy + 18.0f, 3.0f, 0x180912u, 1.0f);
            vis_pine_shore(fb, sx, sw, hz, 80, 12);
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t * 0.8f, c0, 0.22f);
            for (int p = 0; p < 24; p++) {
                float px = sx + fmodf(p * 39.0f + t * (32.0f + (p % 4) * 9.0f), (float)sw);
                float py = sy + fmodf(p * 27.0f + t * (15.0f + (p % 3) * 6.0f) + sinf(t * 2.2f + p) * 14.0f, (float)sh);
                fb_ell_rot(fb, px, py, 4.4f, 2.3f, t * 2.0f + p, p % 3 == 0 ? c3 : c0, 0.90f);
            }
            break;
        }
        case 13: { /* GIZA LASER (starry velvet desert sky + moon + shaded pyramids + volumetric laser beams + mirror floor sheen) */
            int hz = sy + (int)(sh * 0.70f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x050210u, 0x22083Cu);
            vis_starfield(fb, sx, sy, sw, (hz - sy) - 18, 46, t, 0xE9D5FFu);
            fb_glow(fb, cx, sy + 42.0f, 62.0f, c3, 0.42f);
            fb_circle(fb, cx, sy + 42.0f, 20.0f, c3, 0.92f);
            fb_tri(fb, cx - 90, (float)hz, cx - 15, sy + 24.0f, cx + 60, (float)hz, 0x1A0B30u, 1.0f);
            fb_tri(fb, cx - 15, sy + 24.0f, cx + 60, (float)hz, cx + 10, (float)hz, 0x0A0418u, 0.92f);
            fb_tri(fb, cx + 18, (float)hz, cx + 98, sy + 36.0f, cx + 178, (float)hz, 0x1A0B30u, 1.0f);
            float lx = cx + sinf(t * 1.6f) * 165.0f;
            fb_line(fb, cx - 15, sy + 24.0f, lx, (float)hz, 4.2f, c1, 0.25f);
            fb_line(fb, cx - 15, sy + 24.0f, lx, (float)hz, 1.5f, c3, 0.92f);
            fb_line(fb, cx + 98, sy + 36.0f, cx - (lx - cx), (float)hz, 4.0f, c0, 0.25f);
            fb_line(fb, cx + 98, sy + 36.0f, cx - (lx - cx), (float)hz, 1.4f, c3, 0.90f);
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t * 0.9f, c1, 0.22f);
            for (int g = 0; g < 5; g++) {
                float u = (g + fmodf(t * 1.6f, 1.0f)) / 5.0f;
                fb_rect_blend(fb, sx, (int)(hz + u * u * (sy + sh - hz)), sw, 1, c0, 0.35f);
            }
            break;
        }
        case 14: { /* MIDNIGHT TIDE (Aurora-grade starry midnight ocean + moon pillar + rippling real reflection) */
            int hz = sy + (int)(sh * 0.56f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x01040Cu, 0x061E3Eu);
            vis_starfield(fb, sx, sy, sw, hz - sy - 8, 56, t, 0xBAE6FDu);
            vis_aurora_curtains(fb, sx, sy, sw, hz, t * 0.8f, pk, glow * 0.7f,
                                0x38BDF8u, 0x0EA5E9u, 0x1E1B4Bu, 0.50f);
            fb_glow(fb, cx, sy + 34.0f, 54.0f, c3, 0.45f);
            fb_circle(fb, cx, sy + 34.0f, 17.0f, c3, 0.96f);
            fb_glow(fb, cx, (float)hz, 60.0f, 0x38BDF8u, 0.26f);
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t, 0x38BDF8u, 0.28f);
            for (int w = 0; w < 4; w++) {
                float by = hz + 10.0f + w * 14.0f;
                for (int px = sx; px < sx + sw; px += 4) {
                    if (fabsf((float)px - cx) < 28.0f + w * 14.0f) {
                        float yy = by + sinf(px * 0.04f + t * (1.8f + w * 0.35f)) * 2.5f;
                        px_add(fb, px, (int)yy, 0xE0F2FEu, 0.45f - w * 0.08f);
                        px_add(fb, px + 1, (int)yy, 0xE0F2FEu, 0.45f - w * 0.08f);
                    }
                }
            }
            break;
        }
        case 15: { /* CLUB LASERS (smoky velvet stage haze + multi-pass additive volumetric beams + floor glow) */
            int hz = sy + (int)(sh * 0.76f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x020108u, 0x180528u);
            for (int i = 0; i < 8; i++) {
                float ox = sx + 30.0f + i * 60.0f;
                float a = 1.57f + sinf(t * (1.5f + i * 0.22f) + i) * 0.92f;
                uint32_t lc = i % 3 == 0 ? c0 : (i % 3 == 1 ? c1 : c2);
                float ex = ox + cosf(a) * 260.0f, ey = (float)hz;
                fb_line(fb, ox, (float)sy, ex, ey, 6.0f + pk * 3.0f, lc, 0.16f + glow * 0.12f);
                fb_line(fb, ox, (float)sy, ex, ey, 2.2f, lc, 0.65f);
                fb_line(fb, ox, (float)sy, ex, ey, 0.9f, c3, 0.92f);
            }
            fb_glow(fb, cx, sy + 64.0f, 44.0f + pk * 38.0f, c3, 0.30f + pk * 0.30f);
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t * 1.4f, c1, 0.18f);
            break;
        }
        case 16: { /* HYPNO TUNNEL */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010108u, 0x0A041Cu);
            fb_glow(fb, cx, cy, 84.0f + pk * 24.0f, c0, 0.22f + glow * 0.14f);
            for (int r = 0; r < 11; r++) {
                float z = fmodf(r / 11.0f + t * (0.42f + energy * 0.25f), 1.0f);
                float rad = 10.0f + z * z * 224.0f;
                float rot = t * 0.55f + r * 0.2f;
                uint32_t rc = lerp_col(c0, c2, z);
                float px0 = 0, py0 = 0;
                for (int k = 0; k <= 8; k++) {
                    float a = rot + k * (6.28318f / 8.0f);
                    float xx = cx + cosf(a) * rad, yy = cy + sinf(a) * rad * 0.65f;
                    if (k > 0) fb_line(fb, px0, py0, xx, yy, 1.3f + z * 2.0f, rc, 0.30f + z * 0.68f);
                    px0 = xx; py0 = yy;
                }
            }
            break;
        }
        case 17: { /* FIREFLY GROVE (velvet forest sky + stars + real pine shoreline + glowing fireflies + rippling lake reflection) */
            int hz = sy + (int)(sh * 0.72f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x010608u, 0x061E16u);
            vis_starfield(fb, sx, sy, sw, (int)((hz - sy) * 0.65f), 42, t, 0xD1FAE5u);
            fb_glow(fb, cx, (float)(hz - 18), 96.0f, 0x10B981u, 0.14f + glow * 0.10f);
            vis_pine_shore(fb, sx, sw, hz, 44, 17);
            for (int f = 0; f < 24; f++) {
                float fx = sx + fmodf(f * 43.0f + sinf(t * (0.7f + (f % 4) * 0.2f) + f) * 32.0f + 480.0f, (float)sw);
                float fy = sy + 14.0f + fmodf(f * 29.0f + cosf(t * 0.8f + f * 1.3f) * 20.0f + 240.0f, (float)(hz - sy - 20));
                float pulse = 0.40f + 0.60f * (0.5f + 0.5f * sinf(t * (2.6f + (f % 5) * 0.6f) + f));
                fb_glow(fb, fx, fy, 13.0f + pulse * 6.0f, c0, 0.48f * pulse);
                fb_circle(fb, fx, fy, 1.9f, c3, 0.96f);
            }
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t, 0x34D399u, 0.22f);
            break;
        }
        case 18: { /* HELIX LAB (3D rotating perspective DNA with energy particles & pulsing rungs!) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010912u, 0x06242Du);
            float tilt = sinf(t * 0.55f) * 0.22f;
            float amp = 36.0f + pk * 9.0f + b_low * 7.0f;
            float twist_spd = 2.6f + chaos * 1.8f + b_mid * 1.2f;
            fb_glow(fb, cx, cy, 98.0f + pk * 22.0f, c0, 0.20f + pk * 0.12f);
            for (int p = 0; p < 22; p++) {
                float pxf = sx + fmodf((float)(p * 47) + t * (10.0f + (p % 4) * 5.0f), (float)sw);
                float pyf = sy + fmodf((float)(p * 31) - t * (12.0f + (p % 3) * 7.0f) + 400.0f, (float)sh);
                fb_circle(fb, pxf, pyf, 1.2f + (p % 2) * 0.8f, (p & 1) ? c0 : c1, 0.45f + b_hi * 0.35f);
            }
            float px1 = 0, py1 = 0, px2 = 0, py2 = 0;
            for (int i = 0; i < 28; i++) {
                float nf = (float)i / 27.0f;
                float xx = sx + 14.0f + nf * (sw - 28.0f);
                float a = i * 0.44f + t * twist_spd;
                float z = cosf(a);
                float persp = 1.0f + z * 0.18f;
                float yc = cy + (nf - 0.5f) * tilt * 56.0f;
                float y1 = fmaxf(sy + 9.0f, fminf(sy + sh - 11.0f, yc + sinf(a) * amp * persp));
                float y2 = fmaxf(sy + 9.0f, fminf(sy + sh - 11.0f, yc - sinf(a) * amp * (2.0f - persp)));
                uint32_t rung_c = lerp_col(c0, c1, 0.5f + 0.5f * sinf(a + t));
                fb_line(fb, xx, y1, xx, y2, 1.6f + b_mid * 1.4f, rung_c, 0.45f + 0.42f * fabsf(z));
                if (i > 0) {
                    fb_line(fb, px1, py1, xx, y1, 2.2f, c0, 0.85f);
                    fb_line(fb, px2, py2, xx, y2, 2.2f, c1, 0.85f);
                }
                px1 = xx; py1 = y1; px2 = xx; py2 = y2;
                float r1 = (4.0f + z * 2.2f) * (1.0f + pk * 0.28f);
                float r2 = (4.0f - z * 2.2f) * (1.0f + pk * 0.28f);
                if (z < 0.0f) {
                    fb_glow(fb, xx, y1, r1 * 2.1f, c0, 0.35f + pk * 0.2f);
                    fb_circle(fb, xx, y1, r1, c0, 0.9f);
                    fb_glow(fb, xx, y2, r2 * 2.6f, c1, 0.55f + pk * 0.2f);
                    fb_circle(fb, xx, y2, r2, C_WHITE, 0.98f);
                } else {
                    fb_glow(fb, xx, y2, r2 * 2.1f, c1, 0.35f + pk * 0.2f);
                    fb_circle(fb, xx, y2, r2, c1, 0.9f);
                    fb_glow(fb, xx, y1, r1 * 2.6f, c0, 0.55f + pk * 0.2f);
                    fb_circle(fb, xx, y1, r1, C_WHITE, 0.98f);
                }
            }
            break;
        }
        case 19: { /* SPIRAL GALAXY (deep pinpoint starfield + nebula bloom + luminous spiral arms) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010106u, 0x10082Au);
            vis_starfield(fb, sx, sy, sw, sh - 8, 60, t, 0xE0E7FFu);
            fb_glow(fb, cx, cy, 78.0f + pk * 22.0f, c1, 0.22f + glow * 0.14f);
            fb_glow(fb, cx, cy, 42.0f + pk * 16.0f, c3, 0.55f);
            for (int arm = 0; arm < 3; arm++) {
                uint32_t ac = arm == 0 ? c0 : (arm == 1 ? c1 : c2);
                for (int i = 0; i < 34; i++) {
                    float d = i * 4.7f;
                    float a = arm * 2.094f + i * 0.21f + t * 0.42f;
                    float sxp = cx + cosf(a) * d, syp = cy + sinf(a) * d * 0.48f;
                    if ((i & 3) == 0) fb_glow(fb, sxp, syp, 9.0f, ac, 0.24f);
                    fb_circle(fb, sxp, syp, 1.3f + (i % 3) * 0.65f, ac, 0.92f - i * 0.021f);
                }
            }
            break;
        }
        case 20: { /* SOLAR FLARE (starfield + hot volumetric corona + glowing loops) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x090204u, 0x320C04u);
            vis_starfield(fb, sx, sy, sw, sh - 8, 34, t, 0xFEF3C7u);
            fb_glow(fb, cx, cy, 98.0f + pk * 28.0f, c0, 0.55f);
            for (int l = 0; l < 6; l++) {
                float a = t * 0.36f + l * 1.047f;
                float r = 46.0f + sinf(t * 2.0f + l) * 10.0f + pk * 14.0f;
                fb_arc(fb, cx + cosf(a) * 32.0f, cy + sinf(a) * 32.0f, r * 0.48f, 2.2f, a * 57.3f - 80.0f, 160.0f, c2, 0.78f, NULL, NULL);
            }
            fb_circle(fb, cx, cy, 40.0f + pk * 5.0f, c0, 1.0f);
            fb_circle(fb, cx, cy, 31.0f, c3, 0.52f);
            break;
        }
        case 21: { /* PCB PULSE */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010906u, 0x031A10u);
            for (int i = 0; i < 8; i++) {
                int y = sy + 16 + i * 18;
                fb_rect(fb, sx, y, sw, 1, 0x064E3Bu);
                float px = sx + fmodf(t * (66.0f + (i % 4) * 30.0f) + i * 71.0f, (float)sw);
                fb_glow(fb, px, (float)y, 12.0f, c0, 0.65f);
                fb_rrect(fb, (int)px - 10, y - 2, 20, 5, 2.0f, c3, 0.96f);
                fb_circle(fb, sx + 40 + ((i * 83) % (sw - 80)), (float)y, 4.0f, c1, 0.92f);
            }
            break;
        }
        case 22: { /* ARCTIC PRISM (velvet polar sky + faint aurora curtains + glowing ice peaks + glacial lake reflection) */
            int hz = sy + (int)(sh * 0.72f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x020816u, 0x0A2A4Cu);
            vis_starfield(fb, sx, sy, sw, (int)((hz - sy) * 0.65f), 46, t, 0xE0F2FEu);
            vis_aurora_curtains(fb, sx, sy, sw, hz - 4, t * 0.75f, pk, glow * 0.85f,
                                0x7DD3FCu, 0x2DD4BFu, 0x3730A3u, 0.62f);
            fb_tri(fb, sx + 40, (float)hz, sx + 120, sy + 36.0f, sx + 210, (float)hz, c0, 0.42f);
            fb_tri(fb, sx + 140, (float)hz, sx + 240, sy + 20.0f, sx + 340, (float)hz, c1, 0.48f);
            fb_tri(fb, sx + 260, (float)hz, sx + 365, sy + 46.0f, sx + 440, (float)hz, c3, 0.36f);
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t * 0.85f, 0x7DD3FCu, 0.24f);
            for (int s = 0; s < 22; s++) {
                float sxp = sx + fmodf(s * 37.0f + sinf(t + s) * 18.0f + 480.0f, (float)sw);
                float syp = sy + fmodf(s * 23.0f + t * (22.0f + (s % 4) * 8.0f), (float)sh);
                px_add(fb, (int)sxp, (int)syp, c3, 0.90f);
            }
            break;
        }
        case 23: { /* VHS SUNSET (twilight sky + stars + retro striped sun + rippling ocean reflection) */
            int hz = sy + (int)(sh * 0.66f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x0D041Cu, 0x6D2348u);
            vis_starfield(fb, sx, sy, sw, (hz - sy) / 2, 32, t, 0xFBCFE8u);
            fb_glow(fb, cx, (float)(hz - 18), 86.0f, c0, 0.46f);
            fb_circle(fb, cx, (float)(hz - 18), 38.0f, c1, 0.96f);
            for (int k = 0; k < 6; k++) fb_rect(fb, (int)(cx - 42), hz - 22 + k * 6, 84, 2 + k / 2, 0x2E0B38u);
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t, c1, 0.22f);
            float gl = fmodf(t * 48.0f, (float)sh);
            fb_rect_blend(fb, sx, sy + (int)gl, sw, 4, c3, 0.16f);
            break;
        }
        case 24: { /* ZEN RAINDROPS (midnight pond + soft ambient moonlight + concentric silky additive ripples) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x01040Cu, 0x061A32u);
            fb_glow(fb, cx, sy + 28.0f, 88.0f, 0x38BDF8u, 0.14f + glow * 0.08f);
            for (int r = 0; r < 10; r++) {
                float phs = fmodf(t * (0.38f + (r % 3) * 0.11f) + r * 0.13f, 1.0f);
                float rx = sx + 48.0f + ((r * 119) % (sw - 96));
                float ry = sy + 22.0f + ((r * 67) % (sh - 44));
                fb_ring(fb, rx, ry, 4.0f + phs * 64.0f, 1.5f, r % 2 ? c0 : c1, (1.0f - phs) * 0.85f);
                fb_ring(fb, rx, ry, 4.0f + phs * 36.0f, 1.0f, c3, (1.0f - phs) * 0.50f);
            }
            break;
        }
        case 25: { /* SONAR SWEEP */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010905u, 0x021A0Cu);
            for (int k = 1; k <= 4; k++) fb_ring(fb, cx, cy, k * 17.5f, 1.1f, c1, 0.48f);
            fb_rect(fb, sx, (int)cy, sw, 1, dim_c(c1, 0.45f));
            fb_rect(fb, (int)cx, sy, 1, sh, dim_c(c1, 0.45f));
            float a = t * 1.7f;
            for (int s = 1; s <= 5; s++) {
                float ta = a - s * 0.10f;
                fb_line(fb, cx, cy, cx + cosf(ta) * 76.0f, cy + sinf(ta) * 76.0f, 2.0f, c0, 0.24f / s);
            }
            fb_line(fb, cx, cy, cx + cosf(a) * 76.0f, cy + sinf(a) * 76.0f, 2.4f, c0, 0.96f);
            for (int b = 0; b < 5; b++) {
                float ba = b * 1.25f + 0.4f, br = 24.0f + b * 11.0f;
                float bx = cx + cosf(ba) * br, by = cy + sinf(ba) * br;
                float d = fmodf(a - ba + 6.28318f * 10.0f, 6.28318f);
                if (d < 2.2f) {
                    fb_glow(fb, bx, by, 12.0f, c0, 1.0f - d / 2.2f);
                    fb_circle(fb, bx, by, 2.6f, c3, 1.0f - d / 2.2f);
                }
            }
            break;
        }
        case 26: { /* NEON EQ (24-bar spectrum analyzer + glossy stage floor reflection) */
            int hz = sy + (int)(sh * 0.78f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x02040Du, 0x0B0820u);
            int bw = (sw - 24) / 24;
            for (int i = 0; i < 24; i++) {
                int si = (i * 5) & 127;
                float h = 10.0f + fabsf(st->scope[si]) * 78.0f + (0.5f + 0.5f * sinf(t * (3.2f + i * 0.36f) + i)) * (36.0f + pk * 42.0f);
                float max_h = (float)(hz - sy - 10);
                if (h > max_h) h = max_h;
                int bx = sx + 12 + i * bw, by = hz - (int)h;
                uint32_t bc = lerp_col(c0, i > 16 ? c2 : c1, i / 23.0f);
                fb_rrect(fb, bx, by, bw - 3, (int)h, 2.0f, bc, 0.96f);
                fb_rect(fb, bx, by - 4, bw - 3, 2, c3);
            }
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t * 0.5f, c0, 0.16f);
            break;
        }
        case 27: { /* SKY LANTERNS (velvet night sky + pinpoint stars + warm lanterns + pine shoreline + golden water reflection) */
            int hz = sy + (int)(sh * 0.74f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x04030Bu, 0x220E18u);
            vis_starfield(fb, sx, sy, sw, (int)((hz - sy) * 0.7f), 46, t, 0xFDE68Au);
            for (int l = 0; l < 13; l++) {
                float lx = sx + 28.0f + fmodf(l * 39.0f + sinf(t * 0.45f + l) * 16.0f + 480.0f, (float)(sw - 56));
                float ly = hz - 6.0f - fmodf(t * (11.0f + (l % 4) * 4.0f) + l * 29.0f, (float)(hz - sy - 16));
                float s = 5.5f + (l % 3) * 2.5f;
                if (ly - s * 0.9f < sy + 4.0f || ly > hz + 2.0f) continue;
                float edge_fade = clamp01((ly - (sy + 4.0f)) / 18.0f);
                fb_glow(fb, lx, ly, s * 3.0f, c0, 0.42f * edge_fade);
                fb_rrect(fb, (int)(lx - s * 0.55f), (int)(ly - s * 0.75f), (int)(s * 1.1f), (int)(s * 1.5f), 2.5f, c1, 0.95f * edge_fade);
                fb_circle(fb, lx, ly + s * 0.35f, s * 0.32f, c3, edge_fade);
            }
            vis_pine_shore(fb, sx, sw, hz, 62, 27);
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t, 0xFBBF24u, 0.24f);
            break;
        }
        case 28: { /* METEOR SHOWER (velvet sky + pinpoint stars + faint aurora glow + tapering meteors + mountain + lake reflection) */
            int hz = sy + (int)(sh * 0.74f);
            fb_vgrad(fb, sx, sy, sw, hz - sy, 0x01030Cu, 0x081534u);
            vis_starfield(fb, sx, sy, sw, hz - sy - 10, 62, t, 0xE2E8F0u);
            vis_aurora_curtains(fb, sx, sy, sw, hz - 6, t * 0.6f, pk, glow * 0.5f,
                                0x38BDF8u, 0x6366F1u, 0x1E1B4Bu, 0.35f);
            for (int m = 0; m < 6; m++) {
                float phs = fmodf(t * (0.42f + (m % 3) * 0.14f) + m * 0.21f, 1.0f);
                float hx = sx + 30.0f + m * 72.0f + phs * 145.0f, hy = sy - 8.0f + phs * (hz - sy + 10.0f);
                if (hy < hz) {
                    fb_line(fb, hx - 48.0f, hy - 30.0f, hx, hy, 4.0f, m % 2 ? c0 : c1, 0.24f);
                    fb_line(fb, hx - 38.0f, hy - 24.0f, hx, hy, 1.8f, m % 2 ? c0 : c1, 0.85f);
                    fb_glow(fb, hx, hy, 11.0f, c3, 0.72f);
                    fb_circle(fb, hx, hy, 2.4f, c3, 1.0f);
                }
            }
            vis_pine_shore(fb, sx, sw, hz, 54, 28);
            vis_water_reflect(fb, sx, sy, sw, sh, hz, t, 0x60A5FAu, 0.20f);
            break;
        }
        default: { /* LIGHT PRISM (kit 29: volumetric additive beams + crystalline glass prism + soft ambient stars) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x020309u, 0x070B1Cu);
            vis_starfield(fb, sx, sy, sw, sh - 8, 28, t, 0xE2E8F0u);
            fb_line(fb, sx, cy + 8.0f, cx - 26.0f, cy - 2.0f, 6.0f, c0, 0.20f);
            fb_line(fb, sx, cy + 8.0f, cx - 26.0f, cy - 2.0f, 2.6f, C_WHITE, 0.96f);
            static const uint32_t RCOL[6] = { 0xEF4444u, 0xF97316u, 0xFACC15u, 0x22C55Eu, 0x38BDF8u, 0xA855F7u };
            for (int r = 0; r < 6; r++) {
                float spread_y = -48.0f + r * 19.0f + sinf(t * 1.3f + r) * 4.0f;
                fb_line(fb, cx + 18.0f, cy - 2.0f + (r - 2.5f) * 3.0f, (float)(sx + sw), cy + spread_y, 7.0f, RCOL[r], 0.22f);
                fb_line(fb, cx + 18.0f, cy - 2.0f + (r - 2.5f) * 3.0f, (float)(sx + sw), cy + spread_y, 2.8f, RCOL[r], 0.90f);
            }
            fb_glow(fb, cx, cy, 48.0f + pk * 18.0f, C_WHITE, 0.16f + glow * 0.12f);
            fb_tri(fb, cx - 42, cy + 40, cx, cy - 44, cx + 42, cy + 40, 0x0C1524u, 0.80f);
            fb_line(fb, cx - 42, cy + 40, cx, cy - 44, 2.2f, c0, 0.95f);
            fb_line(fb, cx, cy - 44, cx + 42, cy + 40, 2.2f, c0, 0.95f);
            fb_line(fb, cx - 42, cy + 40, cx + 42, cy + 40, 2.2f, c0, 0.95f);
            break;
        }
    }
    /* Smooth music-reactive glow halos + subtle 3-band EQ edge aura (ZERO strobing!) */
    float g_lvl = glow * 0.16f + b_low * 0.14f + b_mid * 0.10f;
    if (g_lvl > 0.03f) {
        fb_glow(fb, cx, cy, 80.0f + glow * 90.0f + b_low * 46.0f, c0, fminf(0.32f, g_lvl));
        fb_glow(fb, cx, sy + sh - 12.0f, 90.0f + glow * 70.0f + b_mid * 36.0f, c1, fminf(0.24f, g_lvl * 0.72f));
    }
    /* Delicate musical ribbon across bottom edge representing live low/mid/high audio balance */
    if (music > 0.03f) {
        int bw_m = (sw - 20) / 3;
        int ly = sy + sh - 4;
        fb_rect(fb, sx + 10, ly, (int)(bw_m * clamp01(b_low * 1.15f)), 2, c0);
        fb_rect(fb, sx + 10 + bw_m, ly, (int)(bw_m * clamp01(b_mid * 1.25f)), 2, c2);
        fb_rect(fb, sx + 10 + bw_m * 2, ly, (int)(bw_m * clamp01(b_hi * 1.35f)), 2, c3);
    }
    fb_rrect_border(fb, sx, sy, sw, sh, 3.0f, 1.0f + glow * 0.7f + b_hi * 0.4f, lerp_col(c0, c3, clamp01(glow * 0.35f + b_hi * 0.45f)), 0.58f + glow * 0.25f + music * 0.14f);
}

/* ==================== v16 STANDALONE IDEAS SONGWRITING MODE ==================== */

static const char *const IDEAS_TYPE_NM[8] = {
    "INTRO", "VERSE", "PRE", "CHORUS", "BRIDGE", "DROP", "BREAK", "OUTRO"
};
static const uint32_t IDEAS_TYPE_COL[8] = {
    0x38BDF8u, 0x34D399u, 0x2DD4BFu, 0xFBBF24u,
    0xC084FCu, 0xFB7185u, 0x22D3EEu, 0x818CF8u
};
static const char *const IDEAS_LANE_NM[8] = {
    "BASS", "SUB", "CHORD", "PAD", "ARP", "MEL", "LEAD", "FX"
};
static const uint32_t IDEAS_LANE_COL[8] = {
    0x22D3EEu, 0x3B82F6u, 0xA855F7u, 0xC084FCu,
    0x10B981u, 0xFBBF24u, 0xFB923Cu, 0xFB7185u
};

static void draw_midi_leds(uint32_t *fb, int x, int y, const StarfishGfxState *st) {
    /* Compact 36x12 pill with emerald-green MIDI IN (I) and amber/orange MIDI OUT (O) LEDs */
    float pin = clamp01(st->midi_in_pulse);
    float pout = clamp01(st->midi_out_pulse);
    fb_rrect(fb, x, y, 36, 12, 3.0f, 0x070E1Cu, 0.96f);
    fb_rrect_border(fb, x, y, 36, 12, 3.0f, 0.8f, 0x1E293Bu, 0.95f);
    /* MIDI IN: emerald green */
    if (pin > 0.05f) fb_glow(fb, (float)(x + 6), (float)(y + 6), 7.5f, 0x10B981u, 0.55f * pin);
    uint32_t ci = pin > 0.05f ? lerp_col(0x064E3Bu, 0x6EE7B7u, pin) : 0x0B2B22u;
    fb_circle(fb, (float)(x + 6), (float)(y + 6), 2.6f, ci, 1.0f);
    fb_text(fb, x + 11, y + 3, "I", pin > 0.05f ? 0xA7F3D0u : 0x475569u, 1);
    /* MIDI OUT: amber / orange */
    if (pout > 0.05f) fb_glow(fb, (float)(x + 22), (float)(y + 6), 7.5f, 0xF59E0Bu, 0.55f * pout);
    uint32_t co = pout > 0.05f ? lerp_col(0x78350Fu, 0xFDE68Au, pout) : 0x2B1A09u;
    fb_circle(fb, (float)(x + 22), (float)(y + 6), 2.6f, co, 1.0f);
    fb_text(fb, x + 27, y + 3, "O", pout > 0.05f ? 0xFDE68Au : 0x475569u, 1);
}

static void draw_ideas_left(uint32_t *fb, const StarfishGfxState *st) {
    /* Screen 1: Live songwriting timeline, 4-lane overdub bar, color-coded piano-roll & song chain */
    fb_clear(fb, 0x020408u);
    int sp = st->ideas_sel_part & 31;
    int pp = st->ideas_play_part & 31;
    int sp_type = st->ideas_part_type[sp] & 7;
    int pp_type = st->ideas_part_type[pp] & 7;
    uint32_t ac = IDEAS_TYPE_COL[sp_type];
    uint32_t pac = IDEAS_TYPE_COL[pp_type];
    int pbars = st->ideas_part_bars[sp];
    if (pbars < 1) pbars = 1;
    int play_bars = st->ideas_part_bars[pp];
    if (play_bars < 1) play_bars = 1;
    float prog = clamp01(st->ideas_prog);
    float sprog = clamp01(st->ideas_song_prog);
    float bpm = st->bpm_exact > 1.0f ? st->bpm_exact : (float)st->bpm;
    int rec_on = (st->recording != 0);
    int play_on = (st->playing != 0);
    int armed = (st->ideas_rec_armed != 0) && !play_on;
    int alane = st->ideas_active_lane & 7;
    uint32_t lac = IDEAS_LANE_COL[alane];
    int ovd_on = (st->ideas_overdub != 0);

    int edit_on = (st->ideas_edit_mode != 0);

    fb_glow(fb, SF_W * 0.5f, 118.0f, 185.0f, (rec_on || armed) ? 0xEF4444u : (edit_on ? C_AMBER : ac), rec_on ? 0.14f : (armed ? 0.10f : 0.08f));

    /* Top studio header bar */
    fb_rrect(fb, 6, 4, SF_W - 12, 24, 3.5f, 0x080E1Bu, 0.96f);
    fb_rrect_border(fb, 6, 4, SF_W - 12, 24, 3.5f, 1.0f, (rec_on || armed) ? 0xEF4444u : (edit_on ? C_AMBER : dim_c(ac, 0.65f)), 0.95f);
    fb_text(fb, 13, 12, "IDEAS", C_AMBER, 1);
    const char *sp_lbl = st->ideas_part_names[sp][0] ? st->ideas_part_names[sp] : IDEAS_TYPE_NM[sp_type];
    char pbadge[40];
    snprintf(pbadge, sizeof(pbadge), "P%02d %.7s %dB", sp + 1, sp_lbl, pbars);
    fb_rrect(fb, 50, 8, 92, 16, 2.5f, dim_c(ac, 0.28f), 1.0f);
    fb_rrect_border(fb, 50, 8, 92, 16, 2.5f, 1.0f, ac, 0.9f);
    fb_text_center(fb, 96, 12, pbadge, C_WHITE, 1);

    /* Mode pill: highlights LOOP brightly when ideas_loop_on==1, muted ONCE when 0, purple CHAIN */
    int chain_mode = (st->ideas_play_mode == 1);
    int loop_on = (st->ideas_loop_on != 0);
    if (chain_mode) {
        fb_rrect(fb, 146, 8, 46, 16, 2.5f, 0x581C87u, 1.0f);
        fb_rrect_border(fb, 146, 8, 46, 16, 2.5f, 1.2f, C_PURPLE, 1.0f);
        fb_text_center(fb, 169, 12, "CHAIN", C_WHITE, 1);
    } else if (loop_on) {
        fb_rrect(fb, 146, 8, 46, 16, 2.5f, 0x0E7490u, 1.0f);
        fb_rrect_border(fb, 146, 8, 46, 16, 2.5f, 1.2f, C_CYAN, 1.0f);
        fb_text_center(fb, 169, 12, "LOOP", C_WHITE, 1);
    } else {
        fb_rrect(fb, 146, 8, 46, 16, 2.5f, 0x0F172Au, 1.0f);
        fb_rrect_border(fb, 146, 8, 46, 16, 2.5f, 0.9f, 0x475569u, 0.9f);
        fb_text_center(fb, 169, 12, "ONCE", 0x94A3B8u, 1);
    }

    fb_rrect(fb, 196, 8, 32, 16, 2.5f, ovd_on ? 0x064E3Bu : 0x78350Fu, 1.0f);
    fb_text_center(fb, 212, 12, ovd_on ? "OVD" : "RPL", ovd_on ? C_GREEN : C_AMBER, 1);

    /* Drums pill */
    fb_rrect(fb, 232, 8, 32, 16, 2.5f, st->ideas_drums_on ? 0x064E3Bu : 0x1E293Bu, 1.0f);
    fb_text_center(fb, 248, 12, st->ideas_drums_on ? "DRM" : "MUTE", st->ideas_drums_on ? C_GREEN : C_SEC, 1);

    /* EDIT mode pill (SHIFT+IDEAS) */
    fb_rrect(fb, 268, 8, 38, 16, 2.5f, edit_on ? 0x78350Fu : 0x0F172Au, 1.0f);
    fb_rrect_border(fb, 268, 8, 38, 16, 2.5f, 1.0f, edit_on ? C_AMBER : 0x334155u, 0.95f);
    fb_text_center(fb, 287, 12, "EDIT", edit_on ? 0xFDE68Au : 0x64748Bu, 1);

    /* Tiny MIDI IN / OUT indicator lights */
    draw_midi_leds(fb, 310, 10, st);

    /* Live ARM / REC / PLAY / STOP status */
    if (rec_on) {
        float rp = 0.55f + 0.45f * sinf(st->t * 9.0f);
        fb_rrect(fb, 352, 8, 44, 16, 2.5f, 0x7F1D1Du, rp);
        fb_circle(fb, 360.0f, 16.0f, 2.8f, 0xFCA5A5u, rp);
        fb_text(fb, 366, 12, "REC", C_WHITE, 1);
    } else if (armed) {
        float ap = 0.45f + 0.55f * (0.5f + 0.5f * sinf(st->t * 8.0f));
        fb_rrect(fb, 352, 8, 44, 16, 2.5f, 0x7F1D1Du, ap);
        fb_rrect_border(fb, 352, 8, 44, 16, 2.5f, 1.2f, 0xFCA5A5u, ap);
        fb_text_center(fb, 374, 12, "ARM", C_WHITE, 1);
    } else if (play_on) {
        fb_rrect(fb, 352, 8, 44, 16, 2.5f, 0x14532Du, 1.0f);
        fb_text_center(fb, 374, 12, "PLAY", C_GREEN, 1);
    } else {
        fb_rrect(fb, 352, 8, 44, 16, 2.5f, 0x0F172Au, 1.0f);
        fb_text_center(fb, 374, 12, "STOP", C_SEC, 1);
    }
    char bpm_s[16];
    snprintf(bpm_s, sizeof(bpm_s), "%d BPM", (int)(bpm + 0.5f));
    fb_text_right(fb, SF_W - 13, 12, bpm_s, C_WHITE, 1);

    /* Active Part Progress Bar + Bar/Beat Counter */
    int bx = 10, bw = SF_W - 20;
    fb_rrect(fb, bx, 32, bw, 32, 4.0f, 0x070C17u, 0.96f);
    fb_rrect_border(fb, bx, 32, bw, 32, 4.0f, 1.0f, armed ? 0xDC2626u : C_BORDER, 0.9f);
    char pprog_lbl[64];
    snprintf(pprog_lbl, sizeof(pprog_lbl), "PLAYING P%02d %s  |  BAR %d/%d  BEAT %d/4",
             pp + 1, IDEAS_TYPE_NM[pp_type], st->ideas_cur_bar, play_bars, st->ideas_cur_beat);
    fb_text(fb, bx + 8, 37, pprog_lbl, pac, 1);
    char ev_s[40];
    snprintf(ev_s, sizeof(ev_s), "%d:%s | %dN", alane + 1, IDEAS_LANE_NM[alane], st->ideas_inst_counts[alane]);
    fb_text_right(fb, bx + bw - 8, 37, ev_s, lac, 1);

    int pb_x = bx + 8, pb_y = 49, pb_w = bw - 16, pb_h = 10;
    fb_rrect(fb, pb_x, pb_y, pb_w, pb_h, 3.0f, 0x0F172Au, 1.0f);
    int fw = (int)(pb_w * prog);
    if (fw > 2) {
        fb_rrect(fb, pb_x, pb_y, fw, pb_h, 3.0f, rec_on ? 0xDC2626u : pac, 0.95f);
        fb_glow(fb, (float)(pb_x + fw), (float)(pb_y + pb_h * 0.5f), 10.0f, C_WHITE, play_on ? 0.55f : 0.15f);
    }
    for (int b = 1; b < play_bars; b++) {
        int tx = pb_x + (b * pb_w) / play_bars;
        fb_rect(fb, tx, pb_y, 1, pb_h, 0xE2E8F0u);
    }
    if (play_bars <= 4) {
        for (int b = 0; b < play_bars * 4; b++) {
            int tx = pb_x + (b * pb_w) / (play_bars * 4);
            fb_rect(fb, tx, pb_y + pb_h - 3, 1, 3, 0x64748Bu);
        }
    }
    if (play_on || prog > 0.001f) {
        int phx = pb_x + (int)(pb_w * prog);
        fb_rect(fb, phx - 1, pb_y - 2, 2, pb_h + 4, play_on ? C_WHITE : dim_c(C_CYAN, 0.8f));
    }

    /* Compact 8-Instrument Overdub Pill Strip: 1:BASS .. 8:FX */
    int lx0 = 10, ly0 = 68, lw_tot = SF_W - 20, lgap = 3;
    int lw_seg = (lw_tot - lgap * 7) / 8;
    for (int li = 0; li < 8; li++) {
        int sx = lx0 + li * (lw_seg + lgap);
        int is_act = (li == alane);
        int is_mut = (st->ideas_inst_mute & (1 << li)) != 0;
        uint32_t lc = IDEAS_LANE_COL[li];
        int lcnt = st->ideas_inst_counts[li];
        uint32_t bg = is_act ? dim_c(lc, 0.42f) : (is_mut ? 0x1A0A10u : (lcnt > 0 ? dim_c(lc, 0.16f) : 0x070C17u));
        uint32_t bd = is_act ? ((rec_on || armed) ? 0xEF4444u : lc) : (is_mut ? 0x7F1D1Du : (lcnt > 0 ? dim_c(lc, 0.62f) : 0x1E293Bu));
        fb_rrect(fb, sx, ly0, lw_seg, 16, 2.5f, bg, 1.0f);
        fb_rrect_border(fb, sx, ly0, lw_seg, 16, 2.5f, is_act ? 1.4f : 0.8f, bd, 0.95f);
        char ltxt[16];
        if (is_mut) snprintf(ltxt, sizeof(ltxt), "%dM", li + 1);
        else if (lcnt > 0) snprintf(ltxt, sizeof(ltxt), "%d:%d", li + 1, lcnt);
        else snprintf(ltxt, sizeof(ltxt), "%d:%c%c", li + 1, IDEAS_LANE_NM[li][0], IDEAS_LANE_NM[li][1]);
        fb_text_center(fb, sx + lw_seg / 2, ly0 + 4, ltxt, is_act ? C_WHITE : (is_mut ? 0xFB7185u : (lcnt > 0 ? lc : 0x475569u)), 1);
    }

    /* Live Piano-Roll preview of selected part (color-coded by lane!) */
    int rx = 10, ry = 88, rw = SF_W - 20, rh = 102;
    fb_rrect(fb, rx, ry, rw, rh, 4.0f, 0x04070Fu, 0.98f);
    fb_rrect_border(fb, rx, ry, rw, rh, 4.0f, 1.0f, (rec_on || armed) ? 0x991B1Bu : dim_c(lac, 0.50f), 0.92f);
    for (int g = 1; g < 4; g++) {
        int gy = ry + (g * rh) / 4;
        fb_rect(fb, rx + 2, gy, rw - 4, 1, 0x0F172Au);
    }
    for (int b = 1; b < pbars; b++) {
        int gx = rx + 6 + (b * (rw - 12)) / pbars;
        fb_rect(fb, gx, ry + 2, 1, rh - 4, 0x1E293Bu);
    }
    int rcnt = st->ideas_roll_cnt;
    if (rcnt > 48) rcnt = 48;
    int active_cnt_roll = st->ideas_inst_counts[alane];
    int hide_others = (st->ideas_others_mute != 0);
    if (rcnt == 0 || (hide_others && active_cnt_roll == 0)) {
        const char *empty_msg = rec_on ? "PLAY KEYS / PADS TO RECORD THIS TRACK..."
            : (armed ? "REC ARMED  -  PLAY ANY NOTE TO START" : "EMPTY TRACK  -  PRESS REC TO RECORD");
        fb_text_center(fb, rx + rw / 2, ry + rh / 2 - 4, empty_msg, (rec_on || armed) ? 0xFCA5A5u : 0x475569u, 1);
    } else {
        /* Draw background tracks softly (hidden when K3 OTHERS = MUTE), active track crisply on top */
        for (int pass = 0; pass < 2; pass++) {
            for (int i = 0; i < rcnt; i++) {
                int ln = st->ideas_roll_lane[i] & 7;
                if (hide_others && ln != alane) continue;
                if ((pass == 0 && ln == alane) || (pass == 1 && ln != alane)) continue;
                int is_mut = (st->ideas_inst_mute & (1 << ln)) != 0;
                float nx = (float)st->ideas_roll_x[i] / 100.0f;
                float ny = (float)st->ideas_roll_y[i] / 100.0f;
                int px = rx + 6 + (int)(nx * (rw - 18));
                int py = ry + rh - 10 - (int)(ny * (rh - 20));
                float len_steps = (float)(st->ideas_roll_len10[i] > 0 ? st->ideas_roll_len10[i] : 10) / 10.0f;
                float tot_steps = (float)(pbars * 16);
                int nw = (int)roundf((len_steps / fmaxf(16.0f, tot_steps)) * (float)(rw - 18));
                if (nw < 5) nw = 5;
                if (px + nw > rx + rw - 4) nw = (rx + rw - 4) - px;
                if (nw < 3) nw = 3;
                int is_sel = (edit_on && st->ideas_roll_sel[i] != 0);
                uint32_t nc = IDEAS_LANE_COL[ln];
                if (ln == alane) {
                    if (is_sel) {
                        fb_glow(fb, (float)(px + nw / 2), (float)(py + 3), 9.0f, C_AMBER, 0.36f);
                        fb_rrect(fb, px, py, nw, 7, 1.5f, 0xF59E0Bu, 1.0f);
                        fb_rrect_border(fb, px - 1, py - 1, nw + 2, 9, 2.0f, 1.3f, 0xFEF08Au, 1.0f);
                        if (nw > 4) fb_rect(fb, px + 1, py + 1, nw - 2, 2, 0xFFFFFFu);
                    } else {
                        fb_rrect(fb, px, py, nw, 6, 1.5f, is_mut ? dim_c(nc, 0.35f) : nc, 0.96f);
                        if (!is_mut && nw > 3) fb_rect(fb, px + 1, py + 1, nw - 2, 2, 0xFFFFFFu);
                    }
                } else {
                    fb_rrect(fb, px, py, nw, 5, 1.5f, is_mut ? 0x1E293Bu : dim_c(nc, 0.32f), is_mut ? 0.38f : 0.62f);
                }
            }
        }
    }
    /* Highlight hint banner in EDIT mode (Shift+4D multi-select + ALL supported) */
    if (edit_on) {
        fb_rrect(fb, rx + 6, ry + 3, rw - 12, 13, 2.0f, 0x261604u, 0.90f);
        fb_text_center(fb, rx + rw / 2, ry + 6, "4D TURN:SEL  SHFT+TURN:MULTI  L/R:MOVE  U/D:XPOSE", 0xFDE68Au, 1);
    }
    if (play_on && pp == sp) {
        int plx = rx + 6 + (int)(prog * (rw - 12));
        fb_line(fb, (float)plx, (float)(ry + 2), (float)plx, (float)(ry + rh - 2), 2.5f, rec_on ? 0xEF4444u : C_WHITE, 0.25f);
        fb_rect(fb, plx, ry + 2, 1, rh - 4, rec_on ? 0xFCA5A5u : C_WHITE);
    }

    /* Song Chain Arrangement Timeline Strip */
    int cx = 10, cy = 194, cw = SF_W - 20, ch = 48;
    fb_rrect(fb, cx, cy, cw, ch, 4.0f, 0x070C17u, 0.96f);
    fb_rrect_border(fb, cx, cy, cw, ch, 4.0f, 1.0f, C_BORDER, 0.9f);
    int clen = st->ideas_chain_len;
    if (clen > 32) clen = 32;
    char chdr[48];
    snprintf(chdr, sizeof(chdr), "SONG CHAIN  (%d SEC | %d BARS)", clen, st->ideas_total_bars);
    fb_text(fb, cx + 8, cy + 5, chdr, C_WHITE, 1);
    char sps[16];
    snprintf(sps, sizeof(sps), "%d%%", (int)(sprog * 100.0f + 0.5f));
    fb_text_right(fb, cx + cw - 8, cy + 5, sps, C_CYAN, 1);

    int tx0 = cx + 8, ty0 = cy + 18, tw0 = cw - 16, th0 = 24;
    if (clen == 0) {
        fb_rrect(fb, tx0, ty0, tw0, th0, 3.0f, 0x0B1322u, 1.0f);
        fb_text_center(fb, tx0 + tw0 / 2, ty0 + 8, "NO SECTIONS CHAINED  |  USE SCREEN 2 'CHAIN' TO BUILD SONG", 0x64748Bu, 1);
    } else {
        int totb = st->ideas_total_bars > 0 ? st->ideas_total_bars : clen;
        int curx = tx0;
        for (int i = 0; i < clen; i++) {
            int p_id = st->ideas_chain[i] & 31;
            int pb = st->ideas_part_bars[p_id];
            if (pb < 1) pb = 1;
            int bw_seg = (i == clen - 1) ? (tx0 + tw0 - curx) : (tw0 * pb) / totb;
            if (bw_seg < 8) bw_seg = 8;
            if (curx + bw_seg > tx0 + tw0) bw_seg = tx0 + tw0 - curx;
            if (bw_seg < 3) break;
            uint32_t tc = IDEAS_TYPE_COL[st->ideas_part_type[p_id] & 7];
            int is_cur = (chain_mode && i == st->ideas_chain_pos);
            fb_rrect(fb, curx + 1, ty0, bw_seg - 2, th0, 2.5f, is_cur ? tc : dim_c(tc, 0.34f), 1.0f);
            fb_rrect_border(fb, curx + 1, ty0, bw_seg - 2, th0, 2.5f, is_cur ? 1.6f : 1.0f, is_cur ? C_WHITE : tc, 0.92f);
            if (bw_seg >= 22) {
                char seg_lbl[12];
                snprintf(seg_lbl, sizeof(seg_lbl), "P%d", p_id + 1);
                fb_text_center(fb, curx + bw_seg / 2, ty0 + 8, seg_lbl, is_cur ? 0x040812u : C_WHITE, 1);
            }
            curx += bw_seg;
        }
        if (play_on && chain_mode) {
            int spx = tx0 + (int)(tw0 * sprog);
            fb_rect(fb, spx - 1, ty0 - 2, 2, th0 + 4, C_WHITE);
        }
    }

    /* Bottom 4-knob strip (K1..K4): Song Mode vs SHIFT+IDEAS Edit Mode */
    static const char *const Q_NM5[5] = { "FREE", "1/16", "1/8", "1/8T", "1/4" };
    int ky = SF_H - 25, kh = 21, kgap = 4, kw = (SF_W - 20 - kgap * 3) / 4;
    const char *k14_lbl[4];
    char k14_val[4][20];
    uint32_t k14_col[4];
    int slot_cnt = st->ideas_inst_counts[alane];
    if (edit_on) {
        k14_lbl[0] = "K1 TRACK"; snprintf(k14_val[0], 20, "%d:%s", alane + 1, IDEAS_LANE_NM[alane]); k14_col[0] = lac;
        k14_lbl[1] = "K2 SELECT";
        if (st->ideas_edit_note == -1) snprintf(k14_val[1], 20, "ALL (%d)", slot_cnt);
        else if (st->ideas_edit_note == -2) snprintf(k14_val[1], 20, "#%d-%d/%d", (int)st->ideas_edit_sel_a + 1, (int)st->ideas_edit_sel_b + 1, slot_cnt > 0 ? slot_cnt : 1);
        else snprintf(k14_val[1], 20, "#%d/%d", (int)st->ideas_edit_note + 1, slot_cnt > 0 ? slot_cnt : 1);
        k14_col[1] = C_AMBER;
        k14_lbl[2] = "K3 LEN"; snprintf(k14_val[2], 20, "%.1f STP", (float)st->ideas_edit_len10 / 10.0f); k14_col[2] = C_GREEN;
        k14_lbl[3] = "K4 VEL"; snprintf(k14_val[3], 20, "%d", (int)st->ideas_edit_vel); k14_col[3] = C_CYAN;
    } else {
        k14_lbl[0] = "K1 TRACK"; snprintf(k14_val[0], 20, "%d:%s", alane + 1, IDEAS_LANE_NM[alane]); k14_col[0] = lac;
        k14_lbl[1] = "K2 RECLEN"; snprintf(k14_val[1], 20, "%d BAR", pbars); k14_col[1] = C_WHITE;
        k14_lbl[2] = "K3 OTHERS"; snprintf(k14_val[2], 20, "%s", st->ideas_others_mute ? "MUTED" : "PLAY"); k14_col[2] = st->ideas_others_mute ? 0xFB7185u : C_GREEN;
        k14_lbl[3] = "K4 QUANT"; snprintf(k14_val[3], 20, "%s", Q_NM5[st->ideas_quant % 5]); k14_col[3] = C_CYAN;
    }
    for (int k = 0; k < 4; k++) {
        int kx = 10 + k * (kw + kgap);
        fb_rrect(fb, kx, ky, kw, kh, 3.0f, edit_on ? 0x181006u : 0x07101Fu, 1.0f);
        fb_rrect_border(fb, kx, ky, kw, kh, 3.0f, 0.9f, edit_on ? dim_c(C_AMBER, 0.65f) : 0x1E293Bu, 0.95f);
        fb_text_center(fb, kx + kw / 2, ky + 2, k14_lbl[k], edit_on ? C_AMBER : C_SEC, 1);
        fb_text_center(fb, kx + kw / 2, ky + 11, k14_val[k], k14_col[k], 1);
    }

    /* KEEP / DISCARD Take Confirmation Modal */
    if (st->ideas_take_confirm) {
        int mx = 68, my = 72, mw = SF_W - 136, mh = 114;
        fb_glow(fb, SF_W * 0.5f, my + mh * 0.5f, 96.0f, C_GREEN, 0.22f);
        fb_rrect(fb, mx, my, mw, mh, 6.0f, 0x050A14u, 0.98f);
        fb_rrect_border(fb, mx, my, mw, mh, 6.0f, 2.0f, C_GREEN, 1.0f);
        char title[48];
        snprintf(title, sizeof(title), "TRACK %d TAKE COMPLETE", alane + 1);
        fb_text_center(fb, SF_W / 2, my + 13, title, C_WHITE, 2);
        char sub[48];
        snprintf(sub, sizeof(sub), "%s  |  +%d NEW NOTES", IDEAS_LANE_NM[alane], (int)st->ideas_take_notes);
        fb_text_center(fb, SF_W / 2, my + 38, sub, lac, 1);

        int sel_disc = (st->ideas_take_sel != 0);
        int bw_m = 136, bh_m = 30, by_m = my + 56, gap_m = 18;
        int bx0 = SF_W / 2 - bw_m - gap_m / 2;
        int bx1 = SF_W / 2 + gap_m / 2;

        fb_rrect(fb, bx0, by_m, bw_m, bh_m, 4.0f, !sel_disc ? 0x064E3Bu : 0x0F172Au, 1.0f);
        fb_rrect_border(fb, bx0, by_m, bw_m, bh_m, 4.0f, !sel_disc ? 2.0f : 1.0f, !sel_disc ? C_GREEN : 0x475569u, 1.0f);
        fb_text_center(fb, bx0 + bw_m / 2, by_m + 11, "KEEP TAKE", !sel_disc ? C_WHITE : C_SEC, 1);

        fb_rrect(fb, bx1, by_m, bw_m, bh_m, 4.0f, sel_disc ? 0x7F1D1Du : 0x0F172Au, 1.0f);
        fb_rrect_border(fb, bx1, by_m, bw_m, bh_m, 4.0f, sel_disc ? 2.0f : 1.0f, sel_disc ? 0xFCA5A5u : 0x475569u, 1.0f);
        fb_text_center(fb, bx1 + bw_m / 2, by_m + 11, "DISCARD", sel_disc ? C_WHITE : C_SEC, 1);

        fb_text_center(fb, SF_W / 2, my + mh - 15, "4D L/R:PICK  PUSH/REC:KEEP  ERASE/STOP:DISCARD", C_SEC, 1);
    }

    if (st->ideas_erase_confirm) {
        int mx = 42, my = 72, mw = SF_W - 84, mh = 114;
        fb_glow(fb, SF_W * 0.5f, my + mh * 0.5f, 108.0f, 0xEF4444u, 0.24f);
        fb_rrect(fb, mx, my, mw, mh, 6.0f, 0x050A14u, 0.98f);
        fb_rrect_border(fb, mx, my, mw, mh, 6.0f, 2.0f, 0xEF4444u, 1.0f);
        char title[48];
        snprintf(title, sizeof(title), "ERASE P%02d RECORDING?", sp + 1);
        fb_text_center(fb, SF_W / 2, my + 13, title, 0xFCA5A5u, 2);
        char sub[64];
        snprintf(sub, sizeof(sub), "T%d:%s (%dN)  |  ALL P%02d (%dN)", alane + 1, IDEAS_LANE_NM[alane], st->ideas_inst_counts[alane], sp + 1, st->ideas_evt_count);
        fb_text_center(fb, SF_W / 2, my + 38, sub, C_SEC, 1);

        int sel_e = st->ideas_erase_sel;
        if (sel_e < 0) sel_e = 0;
        if (sel_e > 2) sel_e = 2;
        int bw_m = 112, bh_m = 30, by_m = my + 56, gap_m = 10;
        int start_x = SF_W / 2 - (3 * bw_m + 2 * gap_m) / 2;
        static const char *const E_LBL[3] = { "SEL TRK", "ALL TRKS", "CANCEL" };
        const uint32_t E_BG[3] = { 0x78350Fu, 0x7F1D1Du, 0x083344u };
        const uint32_t E_BD[3] = { C_AMBER, 0xFCA5A5u, C_CYAN };
        for (int bi = 0; bi < 3; bi++) {
            int bx = start_x + bi * (bw_m + gap_m);
            int is_on = (sel_e == bi);
            fb_rrect(fb, bx, by_m, bw_m, bh_m, 4.0f, is_on ? E_BG[bi] : 0x0F172Au, 1.0f);
            fb_rrect_border(fb, bx, by_m, bw_m, bh_m, 4.0f, is_on ? 2.0f : 1.0f, is_on ? E_BD[bi] : 0x475569u, 1.0f);
            fb_text_center(fb, bx + bw_m / 2, by_m + 11, E_LBL[bi], is_on ? C_WHITE : C_SEC, 1);
        }

        fb_text_center(fb, SF_W / 2, my + mh - 15, "4D L/R:PICK  PUSH/ERASE:OK  STOP:CANCEL", C_SEC, 1);
    }

    if (st->ideas_browser_open) {
        int mx = 48, my = 66, mw = SF_W - 96, mh = 122;
        fb_glow(fb, SF_W * 0.5f, my + mh * 0.5f, 105.0f, lac, 0.24f);
        fb_rrect(fb, mx, my, mw, mh, 6.0f, 0x050B16u, 0.98f);
        fb_rrect_border(fb, mx, my, mw, mh, 6.0f, 2.0f, lac, 1.0f);
        char bhdr[48];
        snprintf(bhdr, sizeof(bhdr), "T%d:%s  PRESET BROWSER", alane + 1, IDEAS_LANE_NM[alane]);
        fb_text_center(fb, SF_W / 2, my + 12, bhdr, lac, 1);
        fb_rrect(fb, mx + 20, my + 32, mw - 40, 44, 4.0f, 0x0B1528u, 1.0f);
        fb_rrect_border(fb, mx + 20, my + 32, mw - 40, 44, 4.0f, 1.4f, C_WHITE, 0.95f);
        const char *pnm = st->ideas_part_preset[0] ? st->ideas_part_preset : (st->ideas_inst_names[alane][0] ? st->ideas_inst_names[alane] : "SYNTH");
        fb_text_center(fb, SF_W / 2, my + 46, pnm, C_WHITE, 2);
        fb_text_center(fb, SF_W / 2, my + 88, "4D TURN: PRESET   L/R/U/D: BANK", C_CYAN, 1);
        fb_text_center(fb, SF_W / 2, my + 104, "4D PUSH: SELECT & CLOSE   STOP: DONE", C_SEC, 1);
    }

    if (st->ideas_kb_open) {
        /* OG Maschine+ On-Screen Keyboard Overlay (ENTER + CANCEL guaranteed) */
        static const char *const KB_KEYS[40] = {
            "1","2","3","4","5","6","7","8","9","0",
            "Q","W","E","R","T","Y","U","I","O","P",
            "A","S","D","F","G","H","J","K","L","-",
            "Z","X","C","V","B","N","M","_","SP","DL"
        };
        int ox = 16, oy = 22, ow = SF_W - 32, oh = 230;
        fb_rrect(fb, ox, oy, ow, oh, 6.0f, 0x050912u, 0.99f);
        fb_rrect_border(fb, ox, oy, ow, oh, 6.0f, 2.0f, C_CYAN, 1.0f);
        char ktitle[48];
        snprintf(ktitle, sizeof(ktitle), "NAME PART P%02d  (MAX 11 CHARS)", sp + 1);
        fb_text(fb, ox + 14, oy + 10, ktitle, C_CYAN, 1);
        fb_text_right(fb, ox + ow - 14, oy + 10, "4D:MOVE  PUSH:KEY", 0x64748Bu, 1);

        /* Input text box */
        int ix = ox + 14, iy = oy + 26, iw = ow - 28, ih = 28;
        fb_rrect(fb, ix, iy, iw, ih, 4.0f, 0x0B1528u, 1.0f);
        fb_rrect_border(fb, ix, iy, iw, ih, 4.0f, 1.3f, C_AMBER, 0.96f);
        char show_buf[24];
        int blink = ((int)(st->t * 2.5f) & 1) == 0;
        snprintf(show_buf, sizeof(show_buf), "%.11s%s", st->ideas_kb_buf, blink ? "_" : "");
        fb_text(fb, ix + 12, iy + 8, show_buf, C_WHITE, 2);

        /* 4x10 key grid (indices 0..39) */
        int ksel = (int)st->ideas_kb_idx;
        if (ksel < 0) ksel = 0;
        if (ksel > 41) ksel = 41;
        int gx0 = ox + 14, gy0 = oy + 62, gap = 3;
        int kw0 = (iw - gap * 9) / 10, kh0 = 28;
        for (int r = 0; r < 4; r++) {
            for (int c = 0; c < 10; c++) {
                int idx = r * 10 + c;
                int kx = gx0 + c * (kw0 + gap);
                int ky = gy0 + r * (kh0 + gap);
                int is_s = (ksel == idx);
                int is_fn = (idx == 38 || idx == 39);
                uint32_t bg = is_s ? (is_fn ? C_AMBER : C_CYAN) : (is_fn ? 0x1A2235u : 0x0D1626u);
                uint32_t bd = is_s ? C_WHITE : (is_fn ? dim_c(C_AMBER, 0.65f) : 0x26354Du);
                fb_rrect(fb, kx, ky, kw0, kh0, 3.0f, bg, 1.0f);
                fb_rrect_border(fb, kx, ky, kw0, kh0, 3.0f, is_s ? 1.6f : 0.8f, bd, 1.0f);
                fb_text_center(fb, kx + kw0 / 2, ky + 10, KB_KEYS[idx], is_s ? 0x040812u : (is_fn ? C_AMBER : C_WHITE), 1);
            }
        }

        /* Bottom wide action buttons: CANCEL (40) & ENTER (41) */
        int by_a = gy0 + 4 * (kh0 + gap) + 5;
        int bw_a = (iw - 14) / 2, bh_a = 30;
        int c_sel = (ksel == 40), e_sel = (ksel == 41);
        fb_rrect(fb, gx0, by_a, bw_a, bh_a, 4.0f, c_sel ? 0xDC2626u : 0x2B0F14u, 1.0f);
        fb_rrect_border(fb, gx0, by_a, bw_a, bh_a, 4.0f, c_sel ? 2.0f : 1.0f, c_sel ? C_WHITE : 0xEF4444u, 1.0f);
        fb_text_center(fb, gx0 + bw_a / 2, by_a + 11, "CANCEL", C_WHITE, 1);

        int ex_a = gx0 + bw_a + 14;
        fb_rrect(fb, ex_a, by_a, bw_a, bh_a, 4.0f, e_sel ? 0x10B981u : 0x063B2Cu, 1.0f);
        fb_rrect_border(fb, ex_a, by_a, bw_a, bh_a, 4.0f, e_sel ? 2.0f : 1.0f, e_sel ? C_WHITE : C_GREEN, 1.0f);
        fb_text_center(fb, ex_a + bw_a / 2, by_a + 11, "ENTER / SAVE", e_sel ? 0x04120Au : C_WHITE, 1);
    }
}

static void draw_ideas_right(uint32_t *fb, const StarfishGfxState *st) {
    /* Screen 2 (v19 Redesign): 8-Instrument Overdub Rack + Compact Part Config + 32-Part Bank A/B Matrix */
    fb_clear(fb, 0x020408u);
    int sp = st->ideas_sel_part & 31;
    int pp = st->ideas_play_part & 31;
    int row_sel = st->ideas_cfg_row;
    if (row_sel < 0) row_sel = 0;
    if (row_sel > 13) row_sel = row_sel % 14;
    int sp_type = st->ideas_part_type[sp] & 7;
    uint32_t ac = IDEAS_TYPE_COL[sp_type];
    int alane = st->ideas_active_lane & 7;
    int bank = (st->ideas_part_bank != 0) ? 1 : 0;
    int pbars = st->ideas_part_bars[sp] > 0 ? st->ideas_part_bars[sp] : 1;
    int ovd_on = (st->ideas_overdub != 0);
    int rec_on = (st->recording != 0);
    int armed = (st->ideas_rec_armed != 0) && !st->playing;
    float bpm = st->bpm_exact > 1.0f ? st->bpm_exact : (float)st->bpm;
    int secs = (int)((float)st->ideas_total_bars * 4.0f * 60.0f / fmaxf(40.0f, bpm));
    int mm = secs / 60, ss = secs % 60;

    int edit_on = (st->ideas_edit_mode != 0);

    /* Header bar */
    fb_rrect(fb, 6, 4, SF_W - 12, 24, 3.5f, 0x080E1Bu, 0.96f);
    fb_rrect_border(fb, 6, 4, SF_W - 12, 24, 3.5f, 1.0f, (rec_on || armed) ? 0xEF4444u : (edit_on ? C_AMBER : C_BORDER), 0.95f);
    const char *sp_lbl_r = st->ideas_part_names[sp][0] ? st->ideas_part_names[sp] : IDEAS_TYPE_NM[sp_type];
    char hdr_l[44];
    snprintf(hdr_l, sizeof(hdr_l), "8-TRK MULTI-DSP | P%02d %.7s %dB", sp + 1, sp_lbl_r, pbars);
    fb_text(fb, 13, 12, hdr_l, ac, 1);

    /* Others solo/all status pill */
    fb_rrect(fb, 250, 8, 62, 16, 2.5f, st->ideas_others_mute ? 0x7F1D1Du : (ovd_on ? 0x064E3Bu : 0x78350Fu), 1.0f);
    fb_rrect_border(fb, 250, 8, 62, 16, 2.5f, 1.0f, st->ideas_others_mute ? 0xFCA5A5u : (ovd_on ? C_GREEN : C_AMBER), 0.9f);
    fb_text_center(fb, 281, 12, st->ideas_others_mute ? "SOLO" : (ovd_on ? "OVD: ON" : "REPLACE"), st->ideas_others_mute ? 0xFCA5A5u : (ovd_on ? 0xA7F3D0u : 0xFDE68Au), 1);

    /* EDIT mode toggle pill (SHIFT + IDEAS) */
    fb_rrect(fb, 316, 8, 56, 16, 2.5f, edit_on ? 0x78350Fu : 0x0F172Au, 1.0f);
    fb_rrect_border(fb, 316, 8, 56, 16, 2.5f, 1.0f, edit_on ? C_AMBER : 0x334155u, 0.95f);
    fb_text_center(fb, 344, 12, edit_on ? "EDIT ON" : "EDIT", edit_on ? 0xFDE68Au : 0x64748Bu, 1);

    char len_s[32];
    snprintf(len_s, sizeof(len_s), "%dB %d:%02d", st->ideas_total_bars, mm, ss);
    fb_text_right(fb, SF_W - 13, 12, len_s, C_WHITE, 1);

    /* LEFT COLUMN: 8 Stacked Horizontal Mini-Lanes (active lane expanded, muted lanes dimmed) */
    int lx = 8, ly = 32, lw = 266, lh = 212;
    fb_rrect(fb, lx, ly, lw, lh, 4.0f, 0x060B15u, 0.96f);
    fb_rrect_border(fb, lx, ly, lw, lh, 4.0f, 1.0f, C_BORDER, 0.9f);

    float ph_prog = (st->playing && pp == sp) ? clamp01(st->ideas_prog) : -1.0f;
    int sy = ly + 3;
    for (int i = 0; i < 8; i++) {
        int is_arm_tgt = (alane == i);
        int is_cur = (row_sel == i) || is_arm_tgt;
        int is_mut = (st->ideas_inst_mute & (1 << i)) != 0;
        int ncnt = st->ideas_inst_counts[i];
        int sh = is_arm_tgt ? 36 : 23;
        uint32_t ic = IDEAS_LANE_COL[i];
        uint32_t bg = is_arm_tgt ? dim_c(ic, 0.24f)
            : (is_mut ? 0x080A10u : 0x0B1322u);
        uint32_t bd = is_arm_tgt ? ((rec_on || armed) ? 0xEF4444u : ic)
            : (is_cur ? dim_c(ic, 0.65f) : (is_mut ? 0x22161Bu : 0x18253Au));
        fb_rrect(fb, lx + 4, sy, lw - 8, sh, 3.0f, bg, 1.0f);
        fb_rrect_border(fb, lx + 4, sy, lw - 8, sh, 3.0f, is_arm_tgt ? 1.4f : 0.8f, bd, 0.95f);

        /* Number badge (1..8) */
        int badge_y = sy + (is_arm_tgt ? 3 : 4);
        fb_rrect(fb, lx + 8, badge_y, 16, 15, 2.5f, is_mut ? 0x1D1418u : (is_arm_tgt ? ic : dim_c(ic, 0.30f)), 1.0f);
        char num_s[4];
        snprintf(num_s, sizeof(num_s), "%d", i + 1);
        fb_text_center(fb, lx + 16, badge_y + 4, num_s, is_mut ? 0x94A3B8u : (is_arm_tgt ? 0x040812u : C_WHITE), 1);

        /* Role label */
        fb_text(fb, lx + 28, badge_y + 4, IDEAS_LANE_NM[i], is_mut ? 0x475569u : (is_arm_tgt ? C_WHITE : ic), 1);

        if (is_arm_tgt) {
            /* Active expanded lane: top row preset name + count + ON/M/OFF, bottom row wide 16-slice density bar! */
            const char *pnm = st->ideas_inst_names[i][0] ? st->ideas_inst_names[i] : "SYNTH";
            char pshort[16];
            snprintf(pshort, sizeof(pshort), "%.11s", pnm);
            fb_text(fb, lx + 72, badge_y + 4, pshort, is_mut ? 0x64748Bu : 0xE2E8F0u, 1);

            char cnt_s[12];
            if (ncnt > 0) snprintf(cnt_s, sizeof(cnt_s), "%dN", ncnt);
            else snprintf(cnt_s, sizeof(cnt_s), "--");
            fb_text_right(fb, lx + lw - 40, badge_y + 4, cnt_s, ncnt > 0 ? (is_mut ? 0x64748Bu : C_WHITE) : 0x475569u, 1);

            int ml_x = lx + 8, ml_y = sy + 21, ml_w = lw - 16, ml_h = 11;
            fb_rrect(fb, ml_x, ml_y, ml_w, ml_h, 2.0f, 0x040810u, 1.0f);
            int sw = (ml_w - 4) / 16;
            for (int s = 0; s < 16; s++) {
                uint8_t d = st->ideas_inst_lane_dots[i][s];
                int sx = ml_x + 2 + s * sw;
                if (d > 0) {
                    int bh = (d >= 3) ? (ml_h - 2) : ((d == 2) ? (ml_h - 4) : (ml_h - 6));
                    if (bh < 3) bh = 3;
                    uint32_t dc = is_mut ? dim_c(ic, 0.30f) : ic;
                    fb_rect(fb, sx + 1, ml_y + ml_h - 1 - bh, sw - 2, bh, dc);
                } else {
                    fb_rect(fb, sx + 1, ml_y + ml_h - 2, sw - 2, 1, (s & 3) == 0 ? 0x26354Du : 0x101828u);
                }
            }
            if (ph_prog >= 0.0f) {
                int px = ml_x + 2 + (int)(ph_prog * (ml_w - 4));
                fb_rect(fb, px, ml_y, 2, ml_h, C_WHITE);
            }
        } else {
            /* Compact inactive lane: inline 16-slice horizontal mini-lane right between name and ON/OFF badge! */
            int ml_x = lx + 68, ml_y = sy + 6, ml_w = 136, ml_h = 11;
            fb_rrect(fb, ml_x, ml_y, ml_w, ml_h, 2.0f, 0x04070Eu, 1.0f);
            int sw = (ml_w - 4) / 16;
            for (int s = 0; s < 16; s++) {
                uint8_t d = st->ideas_inst_lane_dots[i][s];
                int sx = ml_x + 2 + s * sw;
                if (d > 0) {
                    int bh = (d >= 3) ? (ml_h - 2) : ((d == 2) ? (ml_h - 4) : 4);
                    uint32_t dc = is_mut ? 0x2C3545u : dim_c(ic, 0.85f);
                    fb_rect(fb, sx + 1, ml_y + ml_h - 1 - bh, sw - 2, bh, dc);
                } else {
                    fb_rect(fb, sx + 1, ml_y + ml_h - 2, sw - 2, 1, (s & 3) == 0 ? 0x1D283Au : 0x0D1420u);
                }
            }
            if (ph_prog >= 0.0f) {
                int px = ml_x + 2 + (int)(ph_prog * (ml_w - 4));
                fb_rect(fb, px, ml_y, 1, ml_h, is_mut ? 0x475569u : C_WHITE);
            }
            char cnt_s[16];
            if (ncnt > 0) snprintf(cnt_s, sizeof(cnt_s), "%d", ncnt);
            else snprintf(cnt_s, sizeof(cnt_s), "-");
            fb_text_right(fb, lx + lw - 38, badge_y + 4, cnt_s, ncnt > 0 ? (is_mut ? 0x475569u : 0xCBD5E1u) : 0x334155u, 1);
        }

        /* Mute / Live / OFF indicator badge */
        int mx = lx + lw - 34, my = badge_y, mw = 25, mh = 15;
        if (is_mut && ncnt == 0) {
            fb_rrect(fb, mx, my, mw, mh, 2.5f, 0x151D2Bu, 1.0f);
            fb_text_center(fb, mx + mw / 2, my + 4, "OFF", 0x64748Bu, 1);
        } else {
            fb_rrect(fb, mx, my, mw, mh, 2.5f, is_mut ? 0x5A1818u : (ncnt > 0 ? 0x064E3Bu : 0x1E293Bu), 1.0f);
            fb_text_center(fb, mx + mw / 2, my + 4, is_mut ? "M" : "ON", is_mut ? 0xFCA5A5u : (ncnt > 0 ? 0x6EE7B7u : 0x94A3B8u), 1);
        }
        sy += sh + 1;
    }

    /* RIGHT TOP: Compact 6-row Part / Overdub / Song Controls (rows 8..13) */
    int rx = 282, ry = 32, rw = SF_W - 290, rh_box = 102;
    fb_rrect(fb, rx, ry, rw, rh_box, 4.0f, 0x060B15u, 0.96f);
    fb_rrect_border(fb, rx, ry, rw, rh_box, 4.0f, 1.0f, C_BORDER, 0.9f);

    static const char *const cfg_lbl[6] = { "PART", "BARS", "OVDB", "DRM", "MODE", "CHAIN" };
    char cfg_val[6][20];
    snprintf(cfg_val[0], sizeof(cfg_val[0]), "P%02d/32", sp + 1);
    snprintf(cfg_val[1], sizeof(cfg_val[1]), "%dB %s", pbars, IDEAS_TYPE_NM[sp_type]);
    snprintf(cfg_val[2], sizeof(cfg_val[2]), "%s", ovd_on ? "ON LAYER" : "REPLACE");
    snprintf(cfg_val[3], sizeof(cfg_val[3]), "%s", st->ideas_drums_on ? "GRP D ON" : "MUTED");
    snprintf(cfg_val[4], sizeof(cfg_val[4]), "%s", st->ideas_play_mode == 1 ? "CHAIN" : (st->ideas_loop_on ? "LOOP ON" : "ONCE"));
    snprintf(cfg_val[5], sizeof(cfg_val[5]), "+P%02d %d/32", sp + 1, st->ideas_chain_len);

    int crh = 16;
    for (int r = 0; r < 6; r++) {
        int r_idx = 8 + r;
        int cy = ry + 3 + r * crh;
        int is_sel = (row_sel == r_idx);
        uint32_t vc = (r == 2) ? (ovd_on ? C_GREEN : C_AMBER)
            : (r == 3 ? (st->ideas_drums_on ? C_GREEN : 0xFB7185u)
            : (r == 4 ? (st->ideas_play_mode == 1 ? C_PURPLE : (st->ideas_loop_on ? C_CYAN : 0x94A3B8u)) : C_WHITE));
        fb_rrect(fb, rx + 5, cy, rw - 10, crh - 1, 2.0f, is_sel ? 0x0E3A54u : 0x0B1322u, 1.0f);
        if (is_sel) fb_rrect_border(fb, rx + 5, cy, rw - 10, crh - 1, 2.0f, 1.1f, C_CYAN, 0.95f);
        fb_text(fb, rx + 10, cy + 4, cfg_lbl[r], is_sel ? C_WHITE : C_SEC, 1);
        fb_text_right(fb, rx + rw - 10, cy + 4, cfg_val[r], is_sel ? vc : dim_c(vc, 0.85f), 1);
    }

    /* RIGHT BOTTOM: 4x4 Bank A/B Matrix with 8 tiny instrument-layer dots per part! */
    int gx = 282, gy = 138, gw = SF_W - 290, gh = 105;
    fb_rrect(fb, gx, gy, gw, gh, 4.0f, 0x060B15u, 0.96f);
    fb_rrect_border(fb, gx, gy, gw, gh, 4.0f, 1.0f, C_BORDER, 0.9f);
    fb_text(fb, gx + 8, gy + 5, bank == 0 ? "BANK A  1-16" : "BANK B  17-32", bank == 0 ? C_CYAN : C_AMBER, 1);
    fb_text_right(fb, gx + gw - 8, gy + 5, "SHFT+PAD", 0x64748Bu, 1);

    int cw = (gw - 22) / 4, ch = 20;
    int base = bank * 16;
    for (int slot = 0; slot < 16; slot++) {
        int i = base + slot;
        int col = slot & 3, row = 3 - (slot >> 2);
        int sx = gx + 6 + col * (cw + 3);
        int sy = gy + 18 + row * (ch + 2);
        int used = st->ideas_part_used[i] != 0;
        int is_s = (i == sp);
        int is_p = (st->playing && i == pp);
        uint32_t tc = IDEAS_TYPE_COL[st->ideas_part_type[i] & 7];
        uint32_t bg = used ? dim_c(tc, is_s ? 0.42f : 0.22f) : (is_s ? 0x162238u : 0x0A111Eu);
        uint32_t bd = is_p ? C_GREEN : (is_s ? C_WHITE : (used ? tc : 0x1E293Bu));
        fb_rrect(fb, sx, sy, cw, ch - 1, 2.0f, bg, 1.0f);
        fb_rrect_border(fb, sx, sy, cw, ch - 1, 2.0f, (is_s || is_p) ? 1.3f : 0.8f, bd, 0.96f);
        char pnm[8];
        snprintf(pnm, sizeof(pnm), "P%d", i + 1);
        fb_text_center(fb, sx + cw / 2, sy + 2, pnm, is_s ? C_WHITE : (used ? C_WHITE : 0x475569u), 1);

        /* 8 micro dots showing which instruments are recorded in this part! */
        uint8_t pmask = st->ideas_part_inst_mask[i];
        int dw = 3, dgap = 1;
        int dx0 = sx + (cw - (8 * dw + 7 * dgap)) / 2;
        for (int bi = 0; bi < 8; bi++) {
            uint32_t dc = (pmask & (1 << bi)) ? IDEAS_LANE_COL[bi] : 0x1E293Bu;
            fb_rect(fb, dx0 + bi * (dw + dgap), sy + ch - 5, dw, 2, dc);
        }
    }

    /* Bottom 4-knob strip (K5..K8): Song Mode vs SHIFT+IDEAS Edit Mode */
    int ky = SF_H - 25, kh = 21, kgap = 4, kw = (SF_W - 20 - kgap * 3) / 4;
    const char *k58_lbl[4];
    char k58_val[4][20];
    uint32_t k58_col[4];
    if (edit_on) {
        int fc = (int)st->ideas_track_cut;
        k58_lbl[0] = "K5 CUTOFF";
        if (fc >= 1000) snprintf(k58_val[0], 20, "%.1fk Hz", (float)fc / 1000.0f);
        else snprintf(k58_val[0], 20, "%d Hz", fc);
        k58_col[0] = C_CYAN;
        k58_lbl[1] = "K6 RES"; snprintf(k58_val[1], 20, "%d%%", (int)st->ideas_track_res); k58_col[1] = C_PURPLE;
        k58_lbl[2] = "K7 SC DUCK"; snprintf(k58_val[2], 20, "%d%%", (int)st->ideas_track_sc); k58_col[2] = C_PURPLE;
        int pv = (int)st->ideas_track_pan - 50;
        k58_lbl[3] = "K8 PAN";
        if (pv == 0) snprintf(k58_val[3], 20, "CENTER");
        else snprintf(k58_val[3], 20, "%c%d", pv < 0 ? 'L' : 'R', pv < 0 ? -pv * 2 : pv * 2);
        k58_col[3] = C_AMBER;
    } else {
        k58_lbl[0] = "K5 LOOP"; snprintf(k58_val[0], 20, "%s", st->ideas_loop_on ? "ON" : "OFF"); k58_col[0] = st->ideas_loop_on ? C_GREEN : C_SEC;
        k58_lbl[1] = "K6 METRO"; snprintf(k58_val[1], 20, "%s", st->ideas_metro_on ? "ON" : "OFF"); k58_col[1] = st->ideas_metro_on ? C_AMBER : C_SEC;
        k58_lbl[2] = "K7 VOL"; snprintf(k58_val[2], 20, "%d%%", (int)st->ideas_track_vol); k58_col[2] = C_GREEN;
        int xp = (int)st->ideas_xpose;
        k58_lbl[3] = "K8 XPOSE"; snprintf(k58_val[3], 20, "%+d ST", xp); k58_col[3] = xp == 0 ? C_WHITE : C_PURPLE;
    }
    for (int k = 0; k < 4; k++) {
        int kx = 10 + k * (kw + kgap);
        fb_rrect(fb, kx, ky, kw, kh, 3.0f, edit_on ? 0x181006u : 0x07101Fu, 1.0f);
        fb_rrect_border(fb, kx, ky, kw, kh, 3.0f, 0.9f, edit_on ? dim_c(C_AMBER, 0.65f) : 0x1E293Bu, 0.95f);
        fb_text_center(fb, kx + kw / 2, ky + 2, k58_lbl[k], edit_on ? C_AMBER : C_SEC, 1);
        fb_text_center(fb, kx + kw / 2, ky + 11, k58_val[k], k58_col[k], 1);
    }

    if (st->ideas_part_edit_open) {
        /* SHIFT + 4D PUSH: Part Summary Editor overlay on Screen 2 */
        int mx = 30, my = 38, mw = SF_W - 60, mh = 196;
        fb_rrect(fb, mx, my, mw, mh, 6.0f, 0x050B16u, 0.98f);
        fb_rrect_border(fb, mx, my, mw, mh, 6.0f, 2.0f, ac, 1.0f);
        char title[48];
        snprintf(title, sizeof(title), "PART P%02d SUMMARY EDITOR", sp + 1);
        fb_text_center(fb, SF_W / 2, my + 12, title, C_WHITE, 2);

        int f_sel = st->ideas_part_edit_field % 3;
        const char *flbl[3] = { "TYPE", "NAME", "LENGTH" };
        char fval[3][24];
        snprintf(fval[0], sizeof(fval[0]), "<  %s  >", IDEAS_TYPE_NM[sp_type]);
        snprintf(fval[1], sizeof(fval[1]), "%s", st->ideas_part_names[sp][0] ? st->ideas_part_names[sp] : "(DEFAULT)");
        snprintf(fval[2], sizeof(fval[2]), "<  %d BARS  >", pbars);
        for (int f = 0; f < 3; f++) {
            int fy = my + 40 + f * 36;
            int is_on = (f == f_sel);
            fb_rrect(fb, mx + 18, fy, mw - 36, 28, 4.0f, is_on ? 0x0E3A54u : 0x0B1322u, 1.0f);
            fb_rrect_border(fb, mx + 18, fy, mw - 36, 28, 4.0f, is_on ? 1.5f : 0.9f, is_on ? C_CYAN : 0x1E293Bu, 1.0f);
            fb_text(fb, mx + 30, fy + 10, flbl[f], is_on ? C_CYAN : C_SEC, 1);
            fb_text_right(fb, mx + mw - 30, fy + 10, fval[f], is_on ? C_WHITE : 0xCBD5E1u, 1);
        }

        /* Active tracks summary line */
        int act_trks = 0;
        for (int bi = 0; bi < 8; bi++) if (st->ideas_inst_counts[bi] > 0) act_trks++;
        char sum_s[48];
        snprintf(sum_s, sizeof(sum_s), "%d/8 TRACKS  |  %d TOTAL NOTES  |  DRUMS: %s",
                 act_trks, st->ideas_evt_count, st->ideas_drums_on ? "ON" : "OFF");
        fb_text_center(fb, SF_W / 2, my + 154, sum_s, C_AMBER, 1);
        fb_text_center(fb, SF_W / 2, my + 172, "4D U/D:FIELD  L/R:EDIT  PUSH:KEYBOARD  SHFT+4D:EXIT", C_SEC, 1);
    }
}

/* ==================== STANDALONE SAMPLE MODE (SAMPLING / GROUP G) ==================== */

static void draw_sample_left(uint32_t *fb, const StarfishGfxState *st) {
    float t = st->t;
    int sub = st->sample_sub & 3;
    int drm_on = (st->sample_drums_on != 0);
    static const char *const SUB_TABS[4] = { "1:PLUGIN", "2:GRANUL", "3:RESAMP", "4:SAMPLE" };
    const uint32_t SUB_COL[4] = { C_AMBER, C_PURPLE, C_CYAN, C_MINT };
    uint32_t ac = SUB_COL[sub];
    fb_clear(fb, 0x020509u);

    /* Top 4 exclusive sub-mode tabs matching top physical buttons 1..4 */
    int tw = (SF_W - 24) / 4;
    for (int i = 0; i < 4; i++) {
        int tx = 6 + i * (tw + 4);
        int is_on = (i == sub);
        fb_rrect(fb, tx, 4, tw, 22, 3.0f, is_on ? dim_c(SUB_COL[i], 0.34f) : 0x080F1Au, 1.0f);
        fb_rrect_border(fb, tx, 4, tw, 22, 3.0f, is_on ? 1.4f : 0.8f, is_on ? SUB_COL[i] : 0x263348u, 0.95f);
        fb_text_center(fb, tx + tw / 2, 11, SUB_TABS[i], is_on ? C_WHITE : 0x64748Bu, 1);
    }

    if (sub == 0) {
        /* 1. NI Native Plugin SD Scanner mapped across 16 pads */
        int pcnt = st->sample_plugin_cnt;
        if (pcnt > 16) pcnt = 16;
        int psel = st->sample_plugin_sel & 15;
        fb_rrect(fb, 10, 32, SF_W - 20, 22, 3.5f, 0x07121Bu, 0.96f);
        fb_rrect_border(fb, 10, 32, SF_W - 20, 22, 3.5f, 1.0f, dim_c(C_AMBER, 0.65f), 0.92f);
        char hdr[48];
        snprintf(hdr, sizeof(hdr), "NI NATIVE PLUGINS (SD)  |  %d/16 FOUND", pcnt);
        fb_text(fb, 18, 39, hdr, C_AMBER, 1);
        fb_text_right(fb, SF_W - 18, 39, drm_on ? "DRM ON" : "DRM OFF", drm_on ? C_GREEN : 0x64748Bu, 1);

        int gx = 10, gy = 60, gw = SF_W - 20, gh = 176;
        int pw = (gw - 18) / 4, ph = (gh - 18) / 4;
        for (int row = 0; row < 4; row++) {
            for (int col = 0; col < 4; col++) {
                int pnum = (3 - row) * 4 + col; /* Pad 1 bottom-left .. Pad 16 top-right */
                int px = gx + 3 + col * (pw + 4);
                int py = gy + 3 + row * (ph + 4);
                int has_p = (pnum < pcnt);
                int is_s = (pnum == psel && has_p);
                uint32_t bg = is_s ? 0x452A08u : (has_p ? 0x161E2Eu : 0x070B12u);
                uint32_t bd = is_s ? C_AMBER : (has_p ? dim_c(C_AMBER, 0.55f) : 0x182234u);
                fb_rrect(fb, px, py, pw, ph, 3.5f, bg, 1.0f);
                fb_rrect_border(fb, px, py, pw, ph, 3.5f, is_s ? 1.5f : 0.9f, bd, 0.96f);
                char pbadge[8];
                snprintf(pbadge, sizeof(pbadge), "P%d", pnum + 1);
                fb_text(fb, px + 5, py + 4, pbadge, is_s ? C_AMBER : (has_p ? 0x94A3B8u : 0x334155u), 1);
                if (has_p) {
                    char nm[16];
                    snprintf(nm, sizeof(nm), "%.12s", st->sample_plugin_names[pnum]);
                    fb_text_center(fb, px + pw / 2, py + ph / 2 + 4, nm, C_WHITE, 1);
                } else {
                    fb_text_center(fb, px + pw / 2, py + ph / 2 + 4, "--", 0x263348u, 1);
                }
            }
        }
        if (pcnt == 0) {
            fb_rrect(fb, 56, 114, SF_W - 112, 62, 5.0f, 0x050A14u, 0.96f);
            fb_rrect_border(fb, 56, 114, SF_W - 112, 62, 5.0f, 1.4f, C_AMBER, 0.95f);
            fb_text_center(fb, SF_W / 2, 128, "NO NI PLUGINS DETECTED ON SD", C_AMBER, 1);
            fb_text_center(fb, SF_W / 2, 146, st->sample_scan_path[0] ? st->sample_scan_path : "/sdcard/Native Instruments", C_SEC, 1);
            fb_text_center(fb, SF_W / 2, 160, "PRESS 4D PUSH TO RESCAN", 0x64748Bu, 1);
        }
    } else if (sub == 3) {
        /* v25 4:SAMPLE — Screen 1: Top bar + Left half 16 sample slots (or Samples/ browser) + Right half 4 rotary virtual knobs */
        int lane = st->sample_step_lane & 15;
        int kbank = st->sample_knob_bank & 1;
        int lstep = (int)st->sample_lock_step;
        int bopen = (st->sample_browser_open != 0);
        int tsel = st->sample_top_sel % 5;

        /* Top bar: TEMPO, AUTO-FILL, RATCHET, SWING, LEN + KNOB BANK / P-LOCK pill */
        int tb_y = 30, tb_h = 21;
        fb_rrect(fb, 6, tb_y, SF_W - 12, tb_h, 3.0f, 0x06101Au, 0.98f);
        fb_rrect_border(fb, 6, tb_y, SF_W - 12, tb_h, 3.0f, 0.9f, lstep >= 0 ? C_AMBER : dim_c(C_MINT, 0.60f), 0.95f);
        char tb_vals[5][14];
        snprintf(tb_vals[0], sizeof(tb_vals[0]), "%.0fBPM", st->bpm > 20.0f ? st->bpm : 120.0f);
        static const char *const FILL_NM[4] = { "OFF", "1/4", "1/2", "ALL" };
        snprintf(tb_vals[1], sizeof(tb_vals[1]), "FIL:%s", FILL_NM[st->sample_autofill & 3]);
        snprintf(tb_vals[2], sizeof(tb_vals[2]), "RAT:x%d", (st->sample_ratchet < 1) ? 1 : (st->sample_ratchet > 4 ? 4 : st->sample_ratchet));
        snprintf(tb_vals[3], sizeof(tb_vals[3]), "SW:%d%%", (st->sample_swing < 50) ? 50 : (st->sample_swing > 75 ? 75 : st->sample_swing));
        snprintf(tb_vals[4], sizeof(tb_vals[4]), "LEN:%d", (st->sample_len < 1) ? 1 : (st->sample_len > 16 ? 16 : st->sample_len));
        int tbx = 10;
        for (int ti = 0; ti < 5; ti++) {
            int cw = (ti == 0) ? 68 : (ti == 1 ? 66 : (ti == 2 ? 64 : (ti == 3 ? 64 : 58)));
            int act = (ti == tsel);
            if (act) {
                fb_rrect(fb, tbx - 2, tb_y + 2, cw, tb_h - 4, 2.0f, dim_c(C_MINT, 0.25f), 1.0f);
                fb_rrect_border(fb, tbx - 2, tb_y + 2, cw, tb_h - 4, 2.0f, 0.9f, C_MINT, 0.95f);
            }
            fb_text_center(fb, tbx - 2 + cw / 2, tb_y + 6, tb_vals[ti], act ? C_WHITE : 0xCBD5E1u, 1);
            tbx += cw + 4;
        }
        /* Bank / P-lock status pill */
        int px_pill = SF_W - 104;
        uint32_t pill_c = (lstep >= 0) ? C_AMBER : (kbank ? C_AMBER : C_MINT);
        char pill_txt[16];
        if (lstep >= 0) snprintf(pill_txt, sizeof(pill_txt), "LOCK S%02d", lstep + 1);
        else snprintf(pill_txt, sizeof(pill_txt), kbank ? "KNOBS 9-16" : "KNOBS 1-8");
        fb_rrect(fb, px_pill, tb_y + 2, 94, tb_h - 4, 2.5f, dim_c(pill_c, 0.28f), 1.0f);
        fb_rrect_border(fb, px_pill, tb_y + 2, 94, tb_h - 4, 2.5f, 1.0f, pill_c, 0.98f);
        fb_text_center(fb, px_pill + 47, tb_y + 6, pill_txt, C_WHITE, 1);

        /* Left half: 16 Sample Slots (4x4) OR Samples/ Folder Browser */
        int lx = 6, ly = 55, lw = 232, lh = 183;
        fb_rrect(fb, lx, ly, lw, lh, 4.0f, 0x050A12u, 0.98f);
        fb_rrect_border(fb, lx, ly, lw, lh, 4.0f, 1.0f, bopen ? C_CYAN : dim_c(C_MINT, 0.65f), 0.95f);
        if (!bopen) {
            fb_text(fb, lx + 8, ly + 5, "16 SAMPLE SLOTS", C_MINT, 1);
            fb_text_right(fb, lx + lw - 8, ly + 5, st->playing ? "LIVE" : "STOP", st->playing ? C_GREEN : 0x64748Bu, 1);
            int gx = lx + 4, gy = ly + 19, gw = lw - 8, gh = lh - 23;
            int pw = (gw - 18) / 4, ph = (gh - 18) / 4;
            for (int row = 0; row < 4; row++) {
                for (int col = 0; col < 4; col++) {
                    int snum = (3 - row) * 4 + col; /* match physical pads 13..16 top, 1..4 bottom */
                    int sx = gx + 3 + col * (pw + 4);
                    int sy = gy + 3 + row * (ph + 4);
                    int is_sel = (snum == lane);
                    int is_ld = (st->sample_slot_loaded[snum] != 0);
                    int has_steps = (st->sample_step_bits[snum] != 0);
                    uint32_t bg = is_sel ? 0x0E3B33u : (is_ld ? 0x0A1624u : 0x070B12u);
                    uint32_t bd = is_sel ? C_MINT : (is_ld ? 0x2F5266u : 0x182234u);
                    fb_rrect(fb, sx, sy, pw, ph, 3.0f, bg, 1.0f);
                    fb_rrect_border(fb, sx, sy, pw, ph, 3.0f, is_sel ? 1.5f : 0.9f, bd, 0.96f);
                    char slb[6];
                    snprintf(slb, sizeof(slb), "%02d", snum + 1);
                    fb_text(fb, sx + 4, sy + 3, slb, is_sel ? C_MINT : (is_ld ? 0x94A3B8u : 0x334155u), 1);
                    if (is_ld) fb_circle(fb, sx + pw - 7, sy + 7, 2.5f, has_steps ? C_GREEN : C_CYAN, 1.0f);
                    char nm[8];
                    if (is_ld && st->sample_dir_entries[snum][0]) {
                        snprintf(nm, sizeof(nm), "%.7s", st->sample_dir_entries[snum]);
                        fb_text_center(fb, sx + pw / 2, sy + ph - 14, nm, is_sel ? C_WHITE : 0xCBD5E1u, 1);
                    } else {
                        fb_text_center(fb, sx + pw / 2, sy + ph - 14, "--", 0x2A3950u, 1);
                    }
                }
            }
        } else {
            /* Nested Samples/ browser overlay inside left half */
            char bhdr[40];
            snprintf(bhdr, sizeof(bhdr), "%.22s", st->sample_cur_dir[0] ? st->sample_cur_dir : "Samples/");
            fb_text(fb, lx + 8, ly + 5, bhdr, C_CYAN, 1);
            fb_text_right(fb, lx + lw - 8, ly + 5, "STOP:BACK", 0x94A3B8u, 1);
            int cur_i = st->sample_browser_cur & 15;
            int start_i = 0;
            if (cur_i >= 9) start_i = cur_i - 8;
            for (int ri = 0; ri < 9; ri++) {
                int idx = start_i + ri;
                if (idx >= 16) break;
                const char *en = st->sample_dir_entries[idx];
                if (!en[0]) continue;
                int ry = ly + 21 + ri * 17;
                int is_c = (idx == cur_i);
                int is_d = (st->sample_is_dir[idx] != 0);
                if (is_c) {
                    fb_rrect(fb, lx + 5, ry, lw - 10, 16, 2.5f, 0x0B3345u, 1.0f);
                    fb_rrect_border(fb, lx + 5, ry, lw - 10, 16, 2.5f, 1.0f, C_CYAN, 0.96f);
                }
                if (is_d) {
                    fb_rrect(fb, lx + 9, ry + 5, 8, 6, 1.0f, C_AMBER, 0.95f);
                    fb_rect(fb, lx + 9, ry + 4, 4, 2, C_AMBER);
                    fb_text(fb, lx + 21, ry + 4, en, is_c ? C_WHITE : C_AMBER, 1);
                } else {
                    fb_text(fb, lx + 12, ry + 4, en, is_c ? C_WHITE : 0xCBD5E1u, 1);
                }
            }
        }

        /* Right half: 4 animated rotary virtual knobs (K1-K4 or K9-K12) */
        int rx = 242, ry = 55, rw = 232, rh = 183;
        fb_rrect(fb, rx, ry, rw, rh, 4.0f, 0x050A12u, 0.98f);
        fb_rrect_border(fb, rx, ry, rw, rh, 4.0f, 1.0f, lstep >= 0 ? C_AMBER : (kbank ? dim_c(C_AMBER, 0.72f) : dim_c(C_MINT, 0.65f)), 0.95f);
        int kw1 = (rw - 16) / 2, kh1 = (rh - 16) / 2;
        for (int i = 0; i < 4; i++) {
            int col = i & 1, row = i >> 1;
            int bx = rx + 6 + col * (kw1 + 4);
            int by = ry + 6 + row * (kh1 + 4);
            float val = clamp01(st->sample_knob_disp[i]);
            uint32_t kc = kbank ? C_AMBER : ((i == 0) ? C_MINT : (i == 1 ? C_CYAN : (i == 2 ? C_GREEN : C_PINK)));
            if (lstep >= 0) kc = C_AMBER;
            fb_rrect(fb, bx, by, kw1, kh1, 3.5f, 0x08111Du, 1.0f);
            fb_rrect_border(fb, bx, by, kw1, kh1, 3.5f, 0.9f, dim_c(kc, 0.55f), 0.95f);
            float kcx = bx + kw1 * 0.5f, kcy = by + kh1 * 0.50f, kr = 19.0f;
            fb_ring(fb, kcx, kcy, kr, 3.2f, 0x162235u, 1.0f);
            for (int sg = 0; sg < 16; sg++) {
                float u = (float)sg / 15.0f;
                if (u > val + 0.01f) break;
                float a0 = 2.356f + u * 4.712f;
                float a1 = 2.356f + fminf(1.0f, u + 0.07f) * 4.712f;
                fb_line(fb, kcx + cosf(a0) * kr, kcy + sinf(a0) * kr, kcx + cosf(a1) * kr, kcy + sinf(a1) * kr, 3.2f, kc, 0.95f);
            }
            float pa = 2.356f + val * 4.712f;
            fb_glow(fb, kcx + cosf(pa) * kr, kcy + sinf(pa) * kr, 6.0f, kc, 0.65f);
            fb_line(fb, kcx, kcy, kcx + cosf(pa) * (kr - 2.0f), kcy + sinf(pa) * (kr - 2.0f), 2.0f, C_WHITE, 0.98f);
            fb_circle(fb, kcx, kcy, 3.2f, kc, 1.0f);
            char kl[18];
            snprintf(kl, sizeof(kl), "K%d %s", (kbank ? 9 : 1) + i, st->sample_knob_lbl[i][0] ? st->sample_knob_lbl[i] : "PAR");
            fb_text_center(fb, bx + kw1 / 2, by + 5, kl, 0xCBD5E1u, 1);
            fb_text_center(fb, bx + kw1 / 2, by + kh1 - 14, st->sample_knob_val[i][0] ? st->sample_knob_val[i] : "0%", kc, 1);
        }

        /* Replace / Cancel Confirmation Toast when overwriting an occupied slot */
        if (st->sample_replace_open) {
            int tx0 = 58, ty0 = 96, tw0 = SF_W - 116, th0 = 86;
            fb_rrect(fb, tx0, ty0, tw0, th0, 6.0f, 0x070B14u, 1.0f);
            fb_rrect_border(fb, tx0, ty0, tw0, th0, 6.0f, 2.0f, C_AMBER, 1.0f);
            char tmsg[44];
            snprintf(tmsg, sizeof(tmsg), "REPLACE SLOT %02d?", lane + 1);
            fb_text_center(fb, SF_W / 2, ty0 + 12, tmsg, C_AMBER, 2);
            char twav[40];
            snprintf(twav, sizeof(twav), "NEW: %.15s", st->sample_pending_wav[0] ? st->sample_pending_wav : "sample.wav");
            fb_text_center(fb, SF_W / 2, ty0 + 40, twav, C_WHITE, 1);
            fb_rrect(fb, tx0 + 30, ty0 + 57, 130, 20, 3.0f, dim_c(C_GREEN, 0.25f), 1.0f);
            fb_rrect_border(fb, tx0 + 30, ty0 + 57, 130, 20, 3.0f, 1.0f, C_GREEN, 0.95f);
            fb_text_center(fb, tx0 + 95, ty0 + 63, "4D PUSH: REPLACE", C_WHITE, 1);
            fb_rrect(fb, tx0 + tw0 - 160, ty0 + 57, 130, 20, 3.0f, dim_c(C_PINK, 0.22f), 1.0f);
            fb_rrect_border(fb, tx0 + tw0 - 160, ty0 + 57, 130, 20, 3.0f, 1.0f, C_PINK, 0.95f);
            fb_text_center(fb, tx0 + tw0 - 95, ty0 + 63, "STOP: CANCEL", C_WHITE, 1);
        }
    } else {
        /* Sub-modes 2..3 clean standby shells */
        static const char *const S_TIT[4] = { "PLUGIN", "GRANULAR CLOUD", "INTERNAL RESAMPLE", "SAMPLE SEQUENCER" };
        static const char *const S_DSC[4] = {
            "",
            "Freeze buffer, grain size, density & pitch scatter",
            "Capture live Starfish A/B/C/D mix internally (48 kHz)",
            "Elektron 16-step pad sequencer for Samples/ WAV kits"
        };
        int wx = 10, wy = 34, ww = SF_W - 20, wh = 198;
        fb_rrect(fb, wx, wy, ww, wh, 5.0f, 0x040912u, 0.98f);
        fb_rrect_border(fb, wx, wy, ww, wh, 5.0f, 1.2f, dim_c(ac, 0.65f), 0.95f);
        for (int g = 1; g < 4; g++) fb_rect(fb, wx + 4, wy + (wh * g) / 4, ww - 8, 1, 0x0F1C2Eu);
        int mid_y = wy + wh / 2;
        float amp = 5.0f + clamp01(st->peak) * 38.0f;
        for (int x = 0; x < ww - 16; x += 2) {
            float u = (float)x / (float)(ww - 16);
            float wv = sinf(u * 18.0f + t * 2.4f) * sinf(u * 3.14159f) * amp;
            fb_rect(fb, wx + 8 + x, mid_y + (int)wv, 2, 2, st->peak > 0.04f ? ac : dim_c(ac, 0.35f));
        }
        fb_text_center(fb, wx + ww / 2, wy + 20, S_TIT[sub], ac, 2);
        fb_text_center(fb, wx + ww / 2, wy + wh - 42, S_DSC[sub], C_WHITE, 1);
        fb_text_center(fb, wx + ww / 2, wy + wh - 22, "STANDBY SHELL  -  READY FOR NEXT BUILD", 0x64748Bu, 1);
    }

    fb_rrect(fb, 10, SF_H - 28, SF_W - 20, 22, 3.0f, 0x060D18u, 0.95f);
    fb_rrect_border(fb, 10, SF_H - 28, SF_W - 20, 22, 3.0f, 0.9f, 0x1E293Bu, 0.95f);
    fb_text_center(fb, SF_W / 2, SF_H - 20, sub == 3 ? "4D:SLOT/BROWSE  SHFT+LOCK:K9-16  GRP G:EXIT" : "TOP 1-4: SUBMODE (LOCKED)  |  GRP G/SAMPLING: EXIT", C_SEC, 1);
}

static void draw_sample_right(uint32_t *fb, const StarfishGfxState *st) {
    int sub = st->sample_sub & 3;
    const uint32_t SUB_COL[4] = { C_AMBER, C_PURPLE, C_CYAN, C_MINT };
    uint32_t ac = SUB_COL[sub];
    fb_clear(fb, 0x020509u);
    fb_rrect(fb, 6, 4, SF_W - 12, 24, 3.5f, 0x07121Bu, 0.96f);
    fb_rrect_border(fb, 6, 4, SF_W - 12, 24, 3.5f, 1.0f, ac, 0.92f);
    fb_text(fb, 14, 11, "SAMPLE RACK  |  STANDALONE HOST", ac, 1);
    fb_text_right(fb, SF_W - 14, 11, st->playing ? (sub == 3 ? "SEQ PLAY" : "DRUMS LIVE") : "IDLE", st->playing ? C_GREEN : C_SEC, 1);

    /* Live L/R monitor bar */
    fb_rrect(fb, 10, 34, SF_W - 20, 26, 4.0f, 0x060D18u, 0.96f);
    fb_rrect_border(fb, 10, 34, SF_W - 20, 26, 4.0f, 1.0f, C_BORDER, 0.9f);
    fb_text(fb, 18, 43, "MON L/R", C_SEC, 1);
    draw_vu_meter(fb, 78, 41, SF_W - 150, 12, st->peak_l, st->peak_r, st->lim_gr);
    fb_text_right(fb, SF_W - 18, 43, st->sample_drums_on ? "DRM ON" : "DRM OFF", st->sample_drums_on ? C_GREEN : 0x64748Bu, 1);

    if (sub == 0) {
        int pcnt = st->sample_plugin_cnt;
        if (pcnt > 16) pcnt = 16;
        int psel = st->sample_plugin_sel & 15;
        fb_rrect(fb, 10, 68, SF_W - 20, 92, 4.0f, 0x060C16u, 0.96f);
        fb_rrect_border(fb, 10, 68, SF_W - 20, 92, 4.0f, 1.2f, dim_c(C_AMBER, 0.65f), 0.95f);
        if (pcnt > 0 && psel < pcnt) {
            char ptitle[40];
            snprintf(ptitle, sizeof(ptitle), "PAD %d: %.15s", psel + 1, st->sample_plugin_names[psel]);
            fb_text(fb, 20, 80, ptitle, C_AMBER, 2);
            fb_text(fb, 20, 110, "DISCOVERED ON SD CARD (NATIVE M+ BROWSER)", C_WHITE, 1);
            fb_text(fb, 20, 128, "NOTE: HOSTING NI BINARIES REQUIRES MASCHINE OS", 0x94A3B8u, 1);
            fb_text(fb, 20, 142, "4D PUSH: RESCAN SD   PADS 1-16: INSPECT", 0x64748Bu, 1);
        } else {
            fb_text(fb, 20, 82, "NI PLUGIN SCANNER READY", C_AMBER, 2);
            fb_text(fb, 20, 112, "SCANNED: /sdcard/Native Instruments, /mnt/sdcard,", C_SEC, 1);
            fb_text(fb, 20, 126, "/media/sdcard, /data/ni", C_SEC, 1);
            fb_text(fb, 20, 142, "NO .NKSF / .VST3 / .SO / .ENS FILES FOUND", 0x94A3B8u, 1);
        }
        fb_rrect(fb, 10, 168, SF_W - 20, 66, 4.0f, 0x060C16u, 0.96f);
        fb_rrect_border(fb, 10, 168, SF_W - 20, 66, 4.0f, 1.0f, C_BORDER, 0.9f);
        fb_text(fb, 20, 178, "SCAN STATUS", C_WHITE, 1);
        fb_text(fb, 20, 196, st->sample_scan_path[0] ? st->sample_scan_path : "WAIT FOR SD SCAN", C_MINT, 1);
        fb_text_center(fb, SF_W / 2, 212, "GRP D + PLAY: SYNC DRUMS   TOP 1-4: SWITCH TAB", 0x64748Bu, 1);
    } else if (sub == 3) {
        /* v25 4:SAMPLE — Screen 2: Top half = 4 virtual knobs (K5-K8 / K13-K16), Bottom half = 16-step Elektron matrix mirroring pads */
        int lane = st->sample_step_lane & 15;
        int kbank = st->sample_knob_bank & 1;
        int lstep = (int)st->sample_lock_step;
        uint16_t sbits = st->sample_step_bits[lane];
        int scur = st->sample_step_cur & 15;

        /* Top half: 4 animated rotary virtual knobs (K5..K8 or K13..K16) */
        int tx = 6, ty = 32, tw = SF_W - 12, th = 86;
        fb_rrect(fb, tx, ty, tw, th, 4.0f, 0x050A12u, 0.98f);
        fb_rrect_border(fb, tx, ty, tw, th, 4.0f, 1.0f, lstep >= 0 ? C_AMBER : (kbank ? dim_c(C_AMBER, 0.72f) : dim_c(C_MINT, 0.65f)), 0.95f);
        int kw3 = (tw - 24) / 4;
        for (int i = 0; i < 4; i++) {
            int bi = i + 4;
            int bx = tx + 6 + i * (kw3 + 4), by = ty + 6;
            float val = clamp01(st->sample_knob_disp[bi]);
            uint32_t kc = kbank ? C_AMBER : ((i == 0) ? C_MINT : (i == 1 ? C_CYAN : (i == 2 ? C_GREEN : C_PINK)));
            if (lstep >= 0) kc = C_AMBER;
            fb_rrect(fb, bx, by, kw3, th - 12, 3.5f, 0x08111Du, 1.0f);
            fb_rrect_border(fb, bx, by, kw3, th - 12, 3.5f, 0.9f, dim_c(kc, 0.55f), 0.95f);
            float kcx = bx + kw3 * 0.5f, kcy = by + 36.0f, kr = 17.0f;
            fb_ring(fb, kcx, kcy, kr, 3.0f, 0x162235u, 1.0f);
            for (int sg = 0; sg < 16; sg++) {
                float u = (float)sg / 15.0f;
                if (u > val + 0.01f) break;
                float a0 = 2.356f + u * 4.712f;
                float a1 = 2.356f + fminf(1.0f, u + 0.07f) * 4.712f;
                fb_line(fb, kcx + cosf(a0) * kr, kcy + sinf(a0) * kr, kcx + cosf(a1) * kr, kcy + sinf(a1) * kr, 3.0f, kc, 0.95f);
            }
            float pa = 2.356f + val * 4.712f;
            fb_glow(fb, kcx + cosf(pa) * kr, kcy + sinf(pa) * kr, 5.5f, kc, 0.65f);
            fb_line(fb, kcx, kcy, kcx + cosf(pa) * (kr - 2.0f), kcy + sinf(pa) * (kr - 2.0f), 1.9f, C_WHITE, 0.98f);
            fb_circle(fb, kcx, kcy, 3.0f, kc, 1.0f);
            char kl[16];
            snprintf(kl, sizeof(kl), "K%d %s", (kbank ? 13 : 5) + i, st->sample_knob_lbl[bi][0] ? st->sample_knob_lbl[bi] : "PAR");
            fb_text_center(fb, bx + kw3 / 2, by + 3, kl, 0xCBD5E1u, 1);
            fb_text_center(fb, bx + kw3 / 2, by + th - 24, st->sample_knob_val[bi][0] ? st->sample_knob_val[bi] : "0%", kc, 1);
        }

        /* Bottom half: 16-step Elektron matrix mirroring real physical pads (NO yellow quarter-note markers!) */
        int gx = 6, gy = 123, gw = SF_W - 12, gh = 115;
        fb_rrect(fb, gx, gy, gw, gh, 4.0f, 0x050A12u, 0.98f);
        fb_rrect_border(fb, gx, gy, gw, gh, 4.0f, 1.0f, lstep >= 0 ? C_AMBER : dim_c(C_MINT, 0.65f), 0.95f);
        int pw = (gw - 20) / 4, ph = (gh - 20) / 4;
        for (int row = 0; row < 4; row++) {
            for (int col = 0; col < 4; col++) {
                int snum = (3 - row) * 4 + col; /* 13..16 top -> 1..4 bottom */
                int px = gx + 4 + col * (pw + 4);
                int py = gy + 4 + row * (ph + 4);
                int on = (sbits >> snum) & 1;
                int plock = (st->sample_plock_mask[snum] != 0);
                int is_cur = st->playing && (snum == scur);
                int is_hold = (lstep == snum);
                uint32_t bg = is_hold ? 0x452A05u : (on ? (is_cur ? C_WHITE : 0x0B4F3Eu) : (is_cur ? 0x1E293Bu : 0x070D18u));
                uint32_t bd = is_hold ? C_AMBER : (is_cur ? C_WHITE : (on ? (plock ? C_AMBER : C_MINT) : 0x1A263Bu));
                fb_rrect(fb, px, py, pw, ph, 3.0f, bg, 1.0f);
                fb_rrect_border(fb, px, py, pw, ph, 3.0f, (is_cur || is_hold) ? 1.6f : (on ? 1.2f : 0.8f), bd, 0.96f);
                char sl[6];
                snprintf(sl, sizeof(sl), "%02d", snum + 1);
                fb_text(fb, px + 6, py + 5, sl, is_hold ? C_AMBER : (on ? (is_cur ? 0x04120Du : C_WHITE) : 0x475569u), 1);
                if (plock) {
                    fb_circle(fb, px + pw - 9.0f, py + ph * 0.5f, 3.2f, C_AMBER, 1.0f);
                    fb_text_right(fb, px + pw - 16, py + 5, "P", C_AMBER, 1);
                } else if (on) {
                    fb_rect(fb, px + pw - 18, py + ph / 2 - 2, 12, 4, is_cur ? 0x04120Du : C_MINT);
                }
            }
        }
    } else {
        static const char *const MOD_T[4] = {
            "1. NATIVE M+ PLUGINS (SD CARD)",
            "2. GRANULAR CLOUD / FREEZE ENGINE",
            "3. INTERNAL RESAMPLE (48 KHZ)",
            "4. ELEKTRON WAV PAD SEQUENCER"
        };
        static const char *const MOD_D[4] = {
            "Scan SD for NI plugins & map across pads 1-16",
            "Stretch, grain size, pitch scatter & ambient cloud",
            "Capture live Starfish mix to stereo pad buffer",
            "Nested Samples/ browser + Pads 1-16 step seq"
        };
        for (int i = 0; i < 4; i++) {
            int my = 68 + i * 42;
            int is_on = (i == sub);
            fb_rrect(fb, 10, my, SF_W - 20, 36, 4.0f, is_on ? dim_c(SUB_COL[i], 0.22f) : 0x060C16u, 0.96f);
            fb_rrect_border(fb, 10, my, SF_W - 20, 36, 4.0f, is_on ? 1.4f : 0.9f, is_on ? SUB_COL[i] : dim_c(SUB_COL[i], 0.45f), 0.92f);
            fb_rect(fb, 14, my + 6, 4, 24, SUB_COL[i]);
            fb_text(fb, 26, my + 8, MOD_T[i], C_WHITE, 1);
            fb_text(fb, 26, my + 21, MOD_D[i], C_SEC, 1);
            fb_rrect(fb, SF_W - 76, my + 10, 58, 16, 2.5f, 0x0F172Au, 1.0f);
            fb_text_center(fb, SF_W - 47, my + 14, is_on ? "ACTIVE" : "READY", SUB_COL[i], 1);
        }
    }

    fb_rrect(fb, 10, SF_H - 28, SF_W - 20, 22, 3.0f, 0x060D18u, 0.95f);
    fb_rrect_border(fb, 10, SF_H - 28, SF_W - 20, 22, 3.0f, 0.9f, 0x1E293Bu, 0.95f);
    fb_text_center(fb, SF_W / 2, SF_H - 20, sub == 3 ? "TAP:STEP  HOLD+KNOB:P-LOCK  SHFT+LOCK:K9-16" : "EXCLUSIVE MODE: A/B/C MUTED  |  GRP D+PLAY: DRUMS", 0x64748Bu, 1);
}

/* ==================== v25: WONDROUS NEBULA SCREENSAVER (30s PALETTE CYCLE + 10 CURVING FLYERS) ==================== */

static void draw_galaxy_screensaver(uint32_t *fb, const StarfishGfxState *st, int side) {
    float t = st->screensaver_t > 0.0f ? st->screensaver_t : st->t;
    int ox = side * SF_W;

    /* 5 rich palettes (multicolor + monochrome) smoothly crossfaded every 30 seconds */
    static const uint32_t SKY_B[5]  = { 0x09041Eu, 0x031922u, 0x1E0819u, 0x0E121Au, 0x090B24u };
    static const uint32_t NEB_A[5]  = { 0x7C3AEDu, 0x06B6D4u, 0xEC4899u, 0x94A3B8u, 0x4F46E5u };
    static const uint32_t NEB_B[5]  = { 0xEC4899u, 0x10B981u, 0xF59E0Bu, 0xCBD5E1u, 0xA855F7u };
    static const uint32_t NEB_C[5]  = { 0x0EA5E9u, 0x3B82F6u, 0xFB7185u, 0xE2E8F0u, 0x22D3EEu };
    static const uint32_t STAR_A[5] = { 0xFEF3C7u, 0xCFFAFEu, 0xFDE68Au, 0xF8FAFCu, 0xE0E7FFu };
    float pf = fmodf(t / 30.0f, 5.0f);
    int p0 = ((int)pf + st->ss_color_mode) % 5;
    int p1 = (p0 + 1) % 5;
    float frac = pf - floorf(pf);
    float blend = frac > 0.80f ? (frac - 0.80f) / 0.20f : 0.0f; /* silky 6s crossfade at end of each 30s */
    uint32_t sky_bot = lerp_col(SKY_B[p0], SKY_B[p1], blend);
    uint32_t neb_a   = lerp_col(NEB_A[p0], NEB_A[p1], blend);
    uint32_t neb_b   = lerp_col(NEB_B[p0], NEB_B[p1], blend);
    uint32_t neb_c   = lerp_col(NEB_C[p0], NEB_C[p1], blend);
    uint32_t star_c  = lerp_col(STAR_A[p0], STAR_A[p1], blend);

    /* 1. Deep panoramic sky gradient */
    for (int y = 0; y < SF_H; y++) {
        float fy = (float)y / (float)(SF_H - 1);
        uint32_t row_c = lerp_col(0x010208u, sky_bot, fy * fy);
        uint32_t *row = fb + y * SF_W;
        for (int x = 0; x < SF_W; x++) row[x] = row_c;
    }

    /* 2. Sweeping colorful volumetric nebula ribbons & gas clouds across BOTH screens */
    for (int i = 0; i < 24; i++) {
        float u = (float)i / 23.0f;
        float ncx = u * 1020.0f - 30.0f - (float)ox + sinf(t * 0.09f + i * 0.7f) * 18.0f;
        if (ncx < -140.0f || ncx > SF_W + 140.0f) continue;
        float band_y = 148.0f + sinf(u * 6.28318f + t * 0.04f) * 58.0f + cosf(u * 12.56f + i) * 20.0f;
        float nr = 64.0f + (i % 5) * 18.0f;
        uint32_t nc = (i % 3 == 0) ? neb_a : (i % 3 == 1 ? neb_b : neb_c);
        fb_glow(fb, ncx, band_y, nr * 1.15f, nc, 0.22f);
        fb_glow(fb, ncx + 22.0f, band_y - 26.0f, nr * 0.65f, lerp_col(nc, star_c, 0.35f), 0.14f);
    }

    /* 3. Dense twinkling starfield + glowing 4-point cross flares */
    for (int i = 0; i < 220; i++) {
        uint32_t h = (uint32_t)(i * 2654435761u) ^ 0x9E3779B9u;
        int sx = (int)(h % 960u) - ox;
        int sy = (int)((h >> 12) % 268u);
        if (sx < -8 || sx >= SF_W + 8) continue;
        float tw = 0.40f + 0.60f * sinf(t * (1.1f + (i % 7) * 0.34f) + (float)i * 1.7f);
        uint32_t sc = (i % 4 == 0) ? star_c : (i % 4 == 1 ? neb_c : (i % 4 == 2 ? neb_b : 0xFFFFFFu));
        if (i % 14 == 0) {
            int fl = 4 + (int)(tw * 7.0f);
            fb_glow(fb, (float)sx, (float)sy, 8.0f + tw * 6.0f, sc, 0.42f * tw);
            fb_line(fb, (float)(sx - fl), (float)sy, (float)(sx + fl), (float)sy, 1.0f, sc, 0.78f * tw);
            fb_line(fb, (float)sx, (float)(sy - fl), (float)sx, (float)(sy + fl), 1.0f, sc, 0.78f * tw);
            fb_circle(fb, (float)sx, (float)sy, 1.6f, 0xFFFFFFu, 0.96f * tw);
        } else {
            fb_circle(fb, (float)sx, (float)sy, (i % 5 == 0) ? 1.45f : 0.9f, sc, 0.35f + 0.60f * tw);
        }
    }

    /* 4. Dual luminous spiral galaxies tinted by the active 30s palette */
    for (int g = 0; g < 2; g++) {
        float gcx = (g == 0 ? 190.0f : 770.0f) - (float)ox;
        float gcy = (g == 0 ? 96.0f : 122.0f);
        float max_r = (g == 0 ? 108.0f : 78.0f);
        if (gcx < -160.0f || gcx > SF_W + 160.0f) continue;
        fb_glow(fb, gcx, gcy, max_r * 1.1f, neb_c, 0.20f);
        fb_glow(fb, gcx, gcy, max_r * 0.65f, neb_b, 0.26f);
        fb_glow(fb, gcx, gcy, max_r * 0.25f, star_c, 0.62f);
        float spin = t * (g == 0 ? 0.055f : -0.072f);
        int arms = g == 0 ? 3 : 2;
        for (int arm = 0; arm < arms; arm++) {
            float a0 = arm * (6.28318f / arms) + spin;
            for (int k = 1; k <= 44; k++) {
                float u = (float)k / 44.0f;
                float ang = a0 + u * 5.1f;
                float rad = u * max_r;
                float lx = cosf(ang) * rad, ly = sinf(ang) * rad * 0.46f;
                float px = gcx + lx * 0.92f - ly * 0.36f;
                float py = gcy + lx * 0.36f + ly * 0.92f;
                if (px < -16.0f || px > SF_W + 16.0f) continue;
                uint32_t ac = (u < 0.32f) ? star_c : (u < 0.65f ? neb_b : neb_c);
                fb_glow(fb, px, py, 7.5f, ac, 0.16f * (1.0f - u * 0.45f));
                fb_circle(fb, px, py, 1.0f + (1.0f - u) * 1.4f, ac, 0.78f * (1.0f - u * 0.35f));
            }
        }
    }

    /* 5. Ten (10) cute space objects traversing BOTH screens along varied curved paths (S-curves, circles, loops, figure-8s) */
    for (int i = 0; i < 10; i++) {
        float spd = 0.055f + (float)(i % 4) * 0.014f;
        float ph = fmodf(t * spd + (float)i * 0.173f, 1.0f);
        int dir = (i & 1) ? -1 : 1;
        float u = (dir > 0) ? ph : (1.0f - ph);
        float wx = -50.0f + u * 1060.0f;
        float base_y = 42.0f + (float)((i * 53) % 188);
        float wy = base_y;
        int path_mode = i % 4;
        if (path_mode == 0) {
            /* Smooth S-curve wave */
            wy = base_y + sinf(ph * 6.28318f * 1.5f + i) * 38.0f;
        } else if (path_mode == 1) {
            /* Loop-the-loop cycloid */
            wx += cosf(ph * 6.28318f * 3.0f) * 34.0f;
            wy = base_y + sinf(ph * 6.28318f * 3.0f) * 32.0f;
        } else if (path_mode == 2) {
            /* Figure-8 drift */
            wx += sinf(ph * 6.28318f * 2.0f) * 28.0f;
            wy = 136.0f + sinf(ph * 6.28318f * 1.0f + i) * 72.0f;
        } else {
            /* Big graceful orbit arc */
            wx = 480.0f + cosf(ph * 6.28318f * dir + i * 0.6f) * (360.0f + (i % 3) * 45.0f);
            wy = 136.0f + sinf(ph * 6.28318f * dir + i * 0.6f) * (78.0f + (i % 2) * 18.0f);
        }
        float fx = wx - (float)ox, fy = wy;
        if (fx < -56.0f || fx > SF_W + 56.0f) continue;

        switch (i) {
        case 0: /* Cute Mini UFO */
            fb_glow(fb, fx, fy + 6.0f, 18.0f, neb_c, 0.32f);
            fb_circle(fb, fx, fy - 4.0f, 7.0f, 0xA5F3FCu, 0.94f);
            fb_circle(fb, fx - 2.0f, fy - 6.0f, 2.0f, C_WHITE, 0.85f);
            fb_rrect(fb, (int)(fx - 15.0f), (int)(fy - 1.0f), 30, 8, 4.0f, 0xCBD5E1u, 1.0f);
            for (int li = -1; li <= 1; li++)
                fb_circle(fb, fx + li * 8.0f, fy + 3.0f, 1.7f, ((int)(t * 6.0f + li) & 1) ? star_c : neb_b, 1.0f);
            break;
        case 1: /* Smiling Crescent Moon */
            fb_glow(fb, fx, fy, 17.0f, star_c, 0.42f);
            fb_circle(fb, fx, fy, 10.5f, 0xFCD34Du, 1.0f);
            fb_circle(fb, fx + 4.5f, fy - 2.0f, 8.8f, lerp_col(0x040716u, sky_bot, 0.5f), 1.0f);
            fb_circle(fb, fx - 5.2f, fy - 1.2f, 1.2f, 0x1E293Bu, 1.0f);
            fb_circle(fb, fx - 3.0f, fy + 2.5f, 1.0f, 0xF472B6u, 0.9f);
            break;
        case 2: /* Rainbow Comet */
            fb_line(fb, fx - 34.0f * dir, fy + 5.0f, fx, fy, 4.0f, neb_b, 0.38f);
            fb_line(fb, fx - 26.0f * dir, fy + 2.0f, fx, fy, 2.2f, neb_c, 0.65f);
            fb_glow(fb, fx, fy, 14.0f, star_c, 0.55f);
            fb_circle(fb, fx, fy, 6.8f, star_c, 1.0f);
            break;
        case 3: /* Ringed Pastel Planet */
            fb_glow(fb, fx, fy, 18.0f, neb_b, 0.32f);
            fb_line(fb, fx - 18.0f, fy + 4.0f, fx + 18.0f, fy - 4.0f, 2.6f, neb_c, 0.88f);
            fb_circle(fb, fx, fy, 9.0f, lerp_col(neb_b, C_WHITE, 0.25f), 1.0f);
            fb_circle(fb, fx - 2.5f, fy - 1.0f, 1.1f, 0x1E293Bu, 1.0f);
            fb_circle(fb, fx + 2.5f, fy - 1.0f, 1.1f, 0x1E293Bu, 1.0f);
            break;
        case 4: /* Tiny Cute Rocket Ship */
            fb_glow(fb, fx - 12.0f * dir, fy, 12.0f, C_AMBER, 0.45f);
            fb_circle(fb, fx - 10.0f * dir, fy, 4.2f, C_ORANGE, 0.9f);
            fb_rrect(fb, (int)(fx - 8.0f), (int)(fy - 4.5f), 16, 9, 4.0f, C_WHITE, 1.0f);
            fb_circle(fb, fx + 2.0f * dir, fy, 2.2f, neb_c, 1.0f);
            fb_circle(fb, fx + 9.0f * dir, fy, 3.0f, neb_b, 1.0f);
            break;
        case 5: /* Tiny Astronaut Drifter */
            fb_glow(fb, fx, fy, 14.0f, star_c, 0.25f);
            fb_circle(fb, fx, fy - 5.0f, 6.0f, C_WHITE, 1.0f);
            fb_circle(fb, fx + 1.5f * dir, fy - 5.0f, 3.8f, 0x0F172Au, 1.0f);
            fb_rrect(fb, (int)(fx - 4.5f), (int)(fy + 1.0f), 9, 9, 3.0f, 0xE2E8F0u, 1.0f);
            fb_circle(fb, fx + 5.0f * dir, fy + 3.0f, 2.0f, neb_b, 0.95f);
            break;
        case 6: /* Twin Sparkle Star */
            fb_glow(fb, fx, fy, 15.0f, star_c, 0.55f);
            fb_line(fb, fx - 10.0f, fy, fx + 10.0f, fy, 1.6f, C_WHITE, 0.95f);
            fb_line(fb, fx, fy - 10.0f, fx, fy + 10.0f, 1.6f, C_WHITE, 0.95f);
            fb_circle(fb, fx, fy, 3.0f, star_c, 1.0f);
            break;
        case 7: /* Cute Heart-Nebula Orb */
            fb_glow(fb, fx, fy, 14.0f, neb_b, 0.38f);
            fb_circle(fb, fx - 3.6f, fy - 2.0f, 4.4f, 0xF472B6u, 1.0f);
            fb_circle(fb, fx + 3.6f, fy - 2.0f, 4.4f, 0xF472B6u, 1.0f);
            fb_circle(fb, fx, fy + 2.5f, 4.2f, 0xF472B6u, 1.0f);
            break;
        case 8: /* Paper-Plane Star */
            fb_glow(fb, fx, fy, 11.0f, neb_c, 0.34f);
            fb_line(fb, fx - 9.0f * dir, fy - 5.0f, fx + 9.0f * dir, fy, 2.0f, C_WHITE, 0.95f);
            fb_line(fb, fx - 9.0f * dir, fy + 5.0f, fx + 9.0f * dir, fy, 2.0f, neb_c, 0.95f);
            fb_line(fb, fx - 9.0f * dir, fy - 5.0f, fx - 5.0f * dir, fy, 1.4f, neb_b, 0.85f);
            break;
        default: /* Crystal Meteor */
            fb_line(fb, fx - 22.0f * dir, fy - 8.0f, fx, fy, 2.8f, neb_a, 0.55f);
            fb_glow(fb, fx, fy, 13.0f, neb_c, 0.45f);
            fb_circle(fb, fx, fy, 5.2f, neb_c, 1.0f);
            fb_circle(fb, fx - 1.0f, fy - 1.0f, 2.2f, C_WHITE, 0.95f);
            break;
        }
    }
}

/* ==================== PUBLIC C ABI ==================== */

int mp_gfx_version(void) { return 25; }

void mp_gfx_clear(uint8_t *dst, uint32_t stride, int dst_x, int dst_y, int buf_len) {
    fb_clear(g_fb_a, 0x000000u);
    blit_buf(g_fb_a, dst, stride, dst_x, dst_y, buf_len);
}

void mp_gfx_render_left(uint8_t *dst, uint32_t stride, int dst_x, int dst_y, int buf_len, const StarfishGfxState *st) {
    uint32_t *fb = g_fb_a;
    if (st->boot_pct >= 0.0f) {
        draw_boot_left(fb, st);
        blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
        return;
    }
    if (st->screensaver_on) {
        draw_galaxy_screensaver(fb, st, 0);
        blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
        return;
    }
    if (st->autojam_mode || st->ideas_mode || st->sample_mode) {
        if (st->sample_mode) draw_sample_left(fb, st);
        else if (st->ideas_mode) draw_ideas_left(fb, st);
        else draw_autojam_pano(fb, st, 0);
        if (st->vol_overlay) {
            draw_vol_overlay(fb, st);
        } else if (st->tempo_overlay) {
            draw_tempo_overlay(fb, st);
        } else if (st->swing_overlay) {
            draw_swing_overlay(fb, st);
        }
        if (st->file_active == 2) {
            fb_rrect(fb, 18, 66, SF_W - 36, 118, 6.0f, 0x050C18u, 0.98f);
            fb_rrect_border(fb, 18, 66, SF_W - 36, 118, 6.0f, 2.0f, C_AMBER, 1.0f);
            fb_text_center(fb, SF_W / 2, 79, "SYSTEM MENU", C_AMBER, 2);
            fb_text_center(fb, SF_W / 2, 106, "USE TOP 4 BUTTONS ABOVE SCREEN 1", C_WHITE, 1);
            static const char *const SOPT[4] = { "1: CANCEL", "2: RESTART", "3: EXIT APP", "4: SHUTDOWN" };
            static const uint32_t SCOL[4] = { C_CYAN, C_GREEN, C_AMBER, 0xEF4444u };
            int sbw = (SF_W - 76) / 4;
            for (int i = 0; i < 4; i++) {
                int sbx = 28 + i * (sbw + 6);
                fb_rrect(fb, sbx, 128, sbw, 42, 4.0f, dim_c(SCOL[i], 0.24f), 1.0f);
                fb_rrect_border(fb, sbx, 128, sbw, 42, 4.0f, 1.5f, SCOL[i], 1.0f);
                fb_text_center(fb, sbx + sbw / 2, 145, SOPT[i], C_WHITE, 1);
            }
        } else if (st->file_active == 1) {
            fb_rrect(fb, 24, 96, SF_W - 48, 48, 5.0f, 0x1A0F04u, 0.96f);
            fb_rrect_border(fb, 24, 96, SF_W - 48, 48, 5.0f, 2.0f, 0xF59E0Bu, 1.0f);
            char msg[44]; snprintf(msg, sizeof(msg), "HOLD FILE: MENU IN %.1fS", st->file_rem);
            fb_text_center(fb, SF_W / 2, 108, msg, 0xFDE68Au, 1);
            fb_rrect(fb, 40, 126, SF_W - 80, 8, 3.0f, 0x451A03u, 1.0f);
            fb_rrect(fb, 40, 126, (int)((SF_W - 80) * clamp01(st->file_pct)), 8, 3.0f, 0xF59E0Bu, 1.0f);
        } else if (st->hud_active && st->hud_text[0] && !st->ideas_kb_open && !st->sample_replace_open) {
            fb_rrect(fb, 110, 104, SF_W - 220, 32, 5.0f, 0x040914u, 0.94f);
            fb_rrect_border(fb, 110, 104, SF_W - 220, 32, 5.0f, 1.5f, C_CYAN, 1.0f);
            fb_text_center(fb, SF_W / 2, 116, st->hud_text, C_WHITE, 1);
        }
        if (st->browser_open && st->preset_count > 0) {
            fb_rrect(fb, 4, 2, SF_W - 8, 22, 3.0f, 0x050C1Au, 0.99f);
            fb_rrect_border(fb, 4, 2, SF_W - 8, 22, 3.0f, 1.2f, C_CYAN, 0.96f);
            char bmsg[64];
            snprintf(bmsg, sizeof(bmsg), "VOICE BROWSER: %.24s  (4D PUSH: LOAD)", st->preset_name[0] ? st->preset_name : "PRESET");
            fb_text_center(fb, SF_W / 2, 10, bmsg, C_CYAN, 1);
        }
        blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
        return;
    }

    uint32_t th_ac = theme_accent_col(st);
    uint32_t th_bg = theme_bg_tint(st);
    uint32_t th_bd = theme_border_col(st);
    fb_clear(fb, th_bg);
    /* v22: ALL Screen 1 pages respect the active GLO 2/4 theme (REC stays semantic red when recording) */
    uint32_t accent = (st->page == PG_REC && st->recording) ? 0xEF4444u : th_ac;
    draw_top_tabs(fb, 0, st->page, th_ac, th_bd);

    char hdr[48], bpm[16];
    static const char *PG_NM[12] = { "INSTRUMENT", "FX", "SEL", "ENV", "LFO", "EDIT", "GLO", "ARP", "SEQ", "SAVE", "LOCK", "REC" };
    if (st->mixer_open) {
        static const char *const MX_HDR[3] = { "MIXER 1/3", "BUS 2/3", "DUCK 3/3" };
        snprintf(hdr, sizeof(hdr), "%s", MX_HDR[st->mixer_sub % 3]);
    } else if (st->kb_mode) {
        snprintf(hdr, sizeof(hdr), "KB");
    } else if (st->chord_mode) {
        snprintf(hdr, sizeof(hdr), "CHORD");
    } else {
        const char *pn = PG_NM[st->page >= 0 && st->page < 12 ? st->page : 0];
        if (st->sub_count > 1) snprintf(hdr, sizeof(hdr), "%s %d/%d", pn, st->sub_idx + 1, st->sub_count);
        else snprintf(hdr, sizeof(hdr), "%s", pn);
    }
    float bex = st->bpm_exact > 1.0f ? st->bpm_exact : (float)st->bpm;
    if (fabsf(bex - floorf(bex + 0.5f)) >= 0.05f) snprintf(bpm, sizeof(bpm), "%.1f", bex);
    else snprintf(bpm, sizeof(bpm), "%d BPM", (int)(bex + 0.5f));
    fb_text(fb, 8, 31, hdr, accent, 1);

    /* v17: Centered bold patch name + tiny PB/MW meters + emerald/amber MIDI I/O LEDs */
    char short_nm[20];
    snprintf(short_nm, sizeof(short_nm), "%.16s", st->preset_name[0] ? st->preset_name : "STARFISH");
    int name_cx = SF_W / 2 - 52;
    fb_text_center(fb, name_cx, 31, short_nm, C_WHITE, 1);
    int pbx = name_cx + (int)strlen(short_nm) * 3 + 6;
    if (pbx < SF_W - 228) {
        /* Tiny PB center-zero bar (18x5) */
        fb_rrect(fb, pbx, 33, 18, 5, 1.5f, 0x0B1526u, 1.0f);
        fb_rect(fb, pbx + 9, 32, 1, 7, 0x475569u);
        int pbt = pbx + 9 + (int)(fmaxf(-1.0f, fminf(1.0f, st->pitch_bend)) * 8.0f);
        fb_rect(fb, pbt - 1, 32, 2, 7, fabsf(st->pitch_bend) > 0.04f ? C_CYAN : C_SEC);
        /* Tiny MW vertical fill (4x9) */
        int mwx = pbx + 22;
        fb_rrect(fb, mwx, 31, 4, 9, 1.0f, 0x0B1526u, 1.0f);
        int mwh = (int)(clamp01(st->mod_wheel) * 9.0f);
        if (mwh > 0) fb_rect(fb, mwx, 40 - mwh, 4, mwh, C_AMBER);
    }

    /* Tiny MIDI IN (emerald green) & MIDI OUT (amber) activity lights */
    draw_midi_leds(fb, SF_W - 199, 29, st);

    /* Compact live stereo L/R VU meter in top bar */
    draw_vu_meter(fb, SF_W - 128, 30, 44, 10, st->peak_l, st->peak_r, st->lim_gr);
    if (st->fixed_vel) {
        fb_rrect(fb, SF_W - 160, 29, 26, 13, 3.0f, 0x78350Fu, 0.95f);
        fb_text_center(fb, SF_W - 147, 31, "FIX", 0xFDE68Au, 1);
    }
    if (st->recording) {
        float rp = 0.6f + 0.4f * sinf(st->t * 7.5f);
        fb_rrect(fb, SF_W - 81, 29, 26, 13, 3.0f, 0x7F1D1Du, rp);
        fb_text_center(fb, SF_W - 68, 31, "REC", 0xFCA5A5u, 1);
    }
    fb_text_right(fb, SF_W - 8, 31, bpm, st->playing ? C_GREEN : th_ac, 1);
    fb_rect(fb, 8, 46, SF_W - 16, 1, th_bd);

    int x0 = 8, y0 = 52, pw = SF_W - 16, ph = (st->page == PG_SAVE && !st->mixer_open) ? 212 : 144;
    fb_rrect(fb, x0, y0, pw, ph, 4.0f, C_CARD, 1.0f);
    fb_rrect_border(fb, x0, y0, pw, ph, 4.0f, 1.0f, th_bd, 0.92f);

    if (st->mixer_open) {
        draw_home_mix(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_REC) {
        draw_rec_panel(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_SEQ) {
        draw_starfish_band(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_SAVE) {
        draw_save_panel(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_LOCK) {
        draw_lock_panel(fb, st, x0, y0, pw, ph);
    } else if (st->kb_mode || st->chord_mode) {
        /* v17: Screen 1 takes over with live piano/pad note visualiser! */
        draw_piano_ribbon(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_FX && st->sub_idx == 0) {
        draw_fx_rack(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_FX && st->sub_idx == 1) {
        draw_delay_sat(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_FX && st->sub_idx == 2) {
        draw_fx_tone(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_FX && st->sub_idx == 3) {
        draw_trance_gate(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_ENV) {
        draw_env_curves(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_LFO) {
        draw_lfo_panel(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_EDIT) {
        draw_edit_panel(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_ARP) {
        draw_arp_panel(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_GLO) {
        draw_glo_panel(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_HOME && st->sub_idx == 0) {
        draw_dual_filter(fb, st, x0, y0, pw, ph, 0);
    } else if (st->page == PG_HOME && st->sub_idx == 1) {
        draw_home_stage(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_SEL) {
        draw_sel_panel(fb, st, x0, y0, pw, ph, st->sub_idx);
    } else {
        draw_dual_filter(fb, st, x0, y0, pw, ph, 0);
    }

    if (st->vol_overlay) {
        draw_vol_overlay(fb, st);
    } else if (st->tempo_overlay) {
        draw_tempo_overlay(fb, st);
    } else if (st->swing_overlay) {
        draw_swing_overlay(fb, st);
    } else if (st->perform_mode && st->page == PG_HOME) {
        static const char *const PFX[16] = {
            "PUMP 1/4",  "KILL SUB",  "LPF 1/16",  "HPF 1/16",
            "RPT 1/4",   "RPT 1/8",   "RPT 1/16",  "REV 1/16",
            "DLY 1/16",  "DLY 3/16",  "ROLL 1/16", "TAPE BRK",
            "CHOP 1/16", "OFFBT 16",  "ACID 16",   "TRIP 16"
        };
        static const uint32_t PFC[16] = {
            0x22D3EEu, 0x22D3EEu, 0x34D399u, 0x34D399u,
            0xA78BFAu, 0xA78BFAu, 0xA78BFAu, 0xA78BFAu,
            0x38BDF8u, 0x38BDF8u, 0xFB923Cu, 0xF59E0Bu,
            0xFB7185u, 0xFB7185u, 0xFB7185u, 0xFB7185u
        };
        fb_rrect(fb, x0 + 6, y0 + 6, pw - 12, ph - 12, 4.0f, 0x04060Cu, 0.99f);
        fb_rrect_border(fb, x0 + 6, y0 + 6, pw - 12, ph - 12, 4.0f, 1.5f, C_ORANGE, 0.95f);
        fb_text(fb, x0 + 14, y0 + 10, "4x4 PERFORM FX  (1/16 SYNC HOLD)", C_ORANGE, 1);
        int cw = (pw - 40) / 4, ch = (ph - 44) / 4;
        for (int r = 0; r < 4; r++) {
            for (int c = 0; c < 4; c++) {
                int p = (3 - r) * 4 + c;
                int sx = x0 + 12 + c * (cw + 5), sy = y0 + 26 + r * (ch + 2);
                int act = (st->perform_fx == (p + 1));
                uint32_t pc = PFC[p];
                fb_rrect(fb, sx, sy, cw, ch - 2, 3.0f, act ? pc : 0x0B1526u, 1.0f);
                fb_rrect_border(fb, sx, sy, cw, ch - 2, 3.0f, 1.0f, act ? C_WHITE : dim_c(pc, 0.72f), 1.0f);
                fb_text_center(fb, sx + cw / 2, sy + ((ch - 2) / 2) - 3, PFX[p], act ? 0x040812u : C_WHITE, 1);
            }
        }
    } else if (st->notes_mode && st->page == PG_HOME) {
        /* v22: Live dynamic NOTES 4x4 pad visualizer showing pressed pads, real note names (bass C2..C4), & chord/riff/strum label */
        static const char *const NT_NM[12] = { "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B" };
        static const char *const NVAR[8] = { "ROW1 SNGL", "ROW2 ALT", "OCTAVE", "SOFT 5TH", "STRUM", "CHORD", "RIFF", "OCT BASS" };
        static const int SC_TBL[12][7] = {
            {0,2,4,5,7,9,11}, {0,2,4,5,7,9,11}, {0,2,3,5,7,8,10}, {0,2,3,5,7,8,11},
            {0,2,3,5,7,9,11}, {0,2,3,5,7,9,10}, {0,1,3,5,7,8,10}, {0,2,4,6,7,9,11},
            {0,2,4,5,7,9,10}, {0,1,3,5,6,8,10}, {0,2,4,7,9,12,14}, {0,3,5,7,10,12,15}
        };
        static const int SC_LEN[12] = { 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 5, 5 };
        int sc_i = ((st->scale % 12) + 12) % 12;
        int slen = SC_LEN[sc_i];
        int rt = ((st->root % 12) + 12) % 12;
        int nvar = st->autojam_scene & 7;
        int alt = (nvar == 1);
        int pmask = st->autojam_drums_pct;
        /* Bass mixed harmoniously inside audible C2..C4 (MIDI 36..60) */
        static const int BASS_DEG_A[4] = { 0, 3, 4, 0 };
        static const int BASS_DEG_B[4] = { 2, 4, 5, 6 };

        fb_rrect(fb, x0, y0, pw, ph, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, x0, y0, pw, ph, 4.0f, 1.5f, th_ac, 0.94f);
        char nhdr[48];
        snprintf(nhdr, sizeof(nhdr), "NOTES  %s  |  %s", NVAR[nvar], st->root_name[0] ? st->root_name : NT_NM[rt]);
        fb_text(fb, x0 + 12, y0 + 8, nhdr, th_ac, 1);
        fb_text_right(fb, x0 + pw - 12, y0 + 8, st->autojam_key_info[0] ? st->autojam_key_info : "TAP A PAD", C_WHITE, 1);

        int cw = (pw - 36) / 4, ch = (ph - 36) / 4;
        for (int r = 0; r < 4; r++) {
            for (int c = 0; c < 4; c++) {
                int pnum = (3 - r) * 4 + c;
                int pr = pnum / 4, pc = pnum % 4;
                int sx = x0 + 10 + c * (cw + 5), sy = y0 + 24 + r * (ch + 2);
                int is_bass = (pc == 0);
                int active = (pmask & (1 << pnum)) != 0;
                int midi;
                if (is_bass) {
                    int di = (alt ? BASS_DEG_B[pr] : BASS_DEG_A[pr]) % slen;
                    int oct_b = (pr == 0 || pr == 3) ? (pr == 3 ? 48 : 36) : 48;
                    midi = oct_b + rt + SC_TBL[sc_i][di];
                    while (midi < 36) midi += 12;
                    while (midi > 60) midi -= 12;
                } else {
                    int midx = pr * 3 + (pc - 1) + (alt ? 2 : 0);
                    int oi = midx / slen, di = midx % slen;
                    midi = 60 + rt + SC_TBL[sc_i][di] + oi * 12;
                    while (midi > 96) midi -= 12;
                }
                uint32_t bc = active ? C_GREEN : (is_bass ? C_AMBER : C_CYAN);
                fb_rrect(fb, sx, sy, cw, ch - 2, 3.0f, active ? bc : dim_c(bc, 0.22f), 1.0f);
                if (active) fb_glow(fb, sx + cw * 0.5f, sy + ch * 0.5f, 20.0f, C_WHITE, 0.35f);
                fb_rrect_border(fb, sx, sy, cw, ch - 2, 3.0f, active ? 1.8f : 1.0f, active ? C_WHITE : bc, 0.94f);
                char nl[16];
                snprintf(nl, sizeof(nl), "%s%s%d", is_bass ? "B:" : "", NT_NM[midi % 12], (midi / 12) - 1);
                fb_text_center(fb, sx + cw / 2, sy + ((ch - 2) / 2) - 3, nl, active ? 0x040812u : C_WHITE, 1);
            }
        }
    }
    /* v19: Bottom horizontal PB/MW strip overlay removed; compact top-bar wheel readout + physical 25-LED strip remain active */

    if (st->file_active == 2) {
        /* v20: Real dual-screen SYSTEM / SHUTDOWN menu so FILE hold never blacks out screens */
        fb_rrect(fb, 18, 66, SF_W - 36, 118, 6.0f, 0x050C18u, 0.98f);
        fb_rrect_border(fb, 18, 66, SF_W - 36, 118, 6.0f, 2.0f, C_AMBER, 1.0f);
        fb_text_center(fb, SF_W / 2, 79, "SYSTEM MENU", C_AMBER, 2);
        fb_text_center(fb, SF_W / 2, 106, "USE TOP 4 BUTTONS ABOVE SCREEN 1", C_WHITE, 1);
        static const char *const SOPT[4] = { "1: CANCEL", "2: RESTART", "3: EXIT APP", "4: SHUTDOWN" };
        static const uint32_t SCOL[4] = { C_CYAN, C_GREEN, C_AMBER, 0xEF4444u };
        int bw = (SF_W - 76) / 4;
        for (int i = 0; i < 4; i++) {
            int bx = 28 + i * (bw + 6);
            fb_rrect(fb, bx, 128, bw, 42, 4.0f, dim_c(SCOL[i], 0.24f), 1.0f);
            fb_rrect_border(fb, bx, 128, bw, 42, 4.0f, 1.5f, SCOL[i], 1.0f);
            fb_text_center(fb, bx + bw / 2, 145, SOPT[i], C_WHITE, 1);
        }
    } else if (st->file_active == 1) {
        fb_rrect(fb, 24, 96, SF_W - 48, 48, 5.0f, 0x1A0F04u, 0.96f);
        fb_rrect_border(fb, 24, 96, SF_W - 48, 48, 5.0f, 2.0f, 0xF59E0Bu, 1.0f);
        char msg[44];
        snprintf(msg, sizeof(msg), "HOLD FILE: MENU IN %.1fS", st->file_rem);
        fb_text_center(fb, SF_W / 2, 108, msg, 0xFDE68Au, 1);
        fb_rrect(fb, 40, 126, SF_W - 80, 8, 3.0f, 0x451A03u, 1.0f);
        fb_rrect(fb, 40, 126, (int)((SF_W - 80) * clamp01(st->file_pct)), 8, 3.0f, 0xF59E0Bu, 1.0f);
    } else if (st->hud_active && st->hud_text[0]) {
        /* Bold, unmistakable centered momentary notification toast */
        int len = (int)strlen(st->hud_text);
        int sc = (len * 12 + 40 <= SF_W - 24) ? 2 : 1;
        int wbox = len * (6 * sc) + (sc == 2 ? 40 : 32);
        if (wbox < 168) wbox = 168;
        if (wbox > SF_W - 20) wbox = SF_W - 20;
        int hbox = (sc == 2) ? 46 : 36;
        int bx = (SF_W - wbox) / 2;
        int by = 100;
        fb_glow(fb, SF_W * 0.5f, by + hbox * 0.5f, (float)hbox * 1.4f, accent, 0.25f);
        fb_rrect(fb, bx, by, wbox, hbox, 6.0f, 0x040914u, 0.96f);
        fb_rrect_border(fb, bx, by, wbox, hbox, 6.0f, 2.0f, accent, 1.0f);
        fb_rrect_border(fb, bx + 3, by + 3, wbox - 6, hbox - 6, 4.0f, 1.0f, C_WHITE, 0.22f);
        int ty = by + (hbox - 7 * sc) / 2;
        fb_text_center(fb, SF_W / 2, ty, st->hud_text, C_WHITE, sc);
    }

    if (!(st->page == PG_SAVE && !st->mixer_open)) {
        draw_kstrip(fb, st, 0, 1, accent);
    }
    blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
}

static void draw_mixer_right(uint32_t *fb, const StarfishGfxState *st) {
    float t = st->t, pk = clamp01(st->peak), np = clamp01(st->note_pulse);
    float pl = clamp01(st->peak_l), pr = clamp01(st->peak_r);
    uint32_t th_ac = theme_accent_col(st);

    if (st->mixer_sub == 1) {
        /* MIXER 2/3 Screen 2: K5 PAN MODE | K6 LIM MODE | K7 ARP PRST | K8 PROG PRST */
        fb_text(fb, 8, 31, "MIXER 2/3  PAN / LIM / VOICES", th_ac, 1);
        fb_text_right(fb, SF_W - 8, 31, st->playing ? "LIVE" : "IDLE", st->playing ? C_GREEN : C_SEC, 1);
        fb_rect(fb, 8, 45, SF_W - 16, 1, C_BORDER);

        int cw = 228, ch = 72, gx = 8, gy = 50;
        int c1x = gx, c2x = gx + cw + 8, r1y = gy, r2y = gy + ch + 6;

        /* Card 1 (K5): PAN MODE Stereo Field Arc */
        int pm = 0; /* 0=STEREO, 1=WIDE, 2=MONO */
        if (strncmp(st->k_val[4], "WIDE", 4) == 0) pm = 1;
        else if (strncmp(st->k_val[4], "MONO", 4) == 0) pm = 2;
        uint32_t pc = pm == 1 ? C_MINT : (pm == 2 ? C_AMBER : C_CYAN);
        fb_rrect(fb, c1x, r1y, cw, ch, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, c1x, r1y, cw, ch, 4.0f, 1.0f, dim_c(pc, 0.8f), 0.9f);
        fb_text(fb, c1x + 8, r1y + 5, "K5  PAN MODE", pc, 1);
        fb_text_right(fb, c1x + cw - 8, r1y + 5, st->k_val[4][0] ? st->k_val[4] : "STEREO", C_WHITE, 1);
        float pcx = c1x + cw * 0.5f, pcy = r1y + 56.0f;
        fb_arc(fb, pcx, pcy, 36.0f, 2.0f, 200.0f, 140.0f, 0x1E3A5Fu, 0.9f, NULL, NULL);
        fb_text(fb, (int)pcx - 49, (int)pcy - 3, "L", C_SEC, 1);
        fb_text_center(fb, (int)pcx, (int)pcy - 44, "C", C_SEC, 1);
        fb_text(fb, (int)pcx + 43, (int)pcy - 3, "R", C_SEC, 1);
        float spread = (pm == 2) ? 0.0f : (pm == 1 ? 1.0f : 0.62f);
        float pan_sw = sinf(t * (pm == 1 ? 2.8f : 1.7f)) * spread * (0.55f + pk * 0.45f);
        float lx = pcx - fabsf(spread) * 32.0f + sinf(t * 2.1f) * (pm == 2 ? 0.0f : 6.0f);
        float rx = pcx + fabsf(spread) * 32.0f - sinf(t * 2.1f) * (pm == 2 ? 0.0f : 6.0f);
        float ly = pcy - (16.0f + pl * 18.0f);
        float ry = pcy - (16.0f + pr * 18.0f);
        if (pm == 2) {
            fb_glow(fb, pcx, pcy - 22.0f - pk * 10.0f, 14.0f, pc, 0.42f);
            fb_line(fb, pcx, pcy, pcx, pcy - 24.0f - pk * 14.0f, 3.0f, pc, 0.95f);
            fb_circle(fb, pcx, pcy - 24.0f - pk * 14.0f, 5.0f, C_WHITE, 0.95f);
        } else {
            fb_line(fb, pcx, pcy, lx, ly, 2.0f, pc, 0.72f);
            fb_line(fb, pcx, pcy, rx, ry, 2.0f, C_CYAN, 0.72f);
            fb_glow(fb, lx, ly, 12.0f, pc, 0.35f + pl * 0.35f);
            fb_glow(fb, rx, ry, 12.0f, C_CYAN, 0.35f + pr * 0.35f);
            fb_circle(fb, lx, ly, 4.5f, pc, 0.95f);
            fb_circle(fb, rx, ry, 4.5f, C_WHITE, 0.95f);
            float bx = pcx + pan_sw * 34.0f;
            float by = pcy - sqrtf(fmaxf(0.0f, 34.0f * 34.0f - (bx - pcx) * (bx - pcx)));
            fb_circle(fb, bx, by, 3.2f, C_AMBER, 0.9f);
        }

        /* Card 2 (K6): LIMITER MODE Transfer Curve + GR Flash */
        int lm = 0; /* 0=GENTLE, 1=TIGHT, 2=LOUD */
        if (strncmp(st->k_val[5], "TIGHT", 5) == 0) lm = 1;
        else if (strncmp(st->k_val[5], "LOUD", 4) == 0) lm = 2;
        uint32_t lc = lm == 2 ? 0xEF4444u : (lm == 1 ? C_AMBER : C_GREEN);
        fb_rrect(fb, c2x, r1y, cw, ch, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, c2x, r1y, cw, ch, 4.0f, 1.0f, dim_c(lc, 0.8f), 0.9f);
        fb_text(fb, c2x + 8, r1y + 5, "K6  LIM MODE", lc, 1);
        fb_text_right(fb, c2x + cw - 8, r1y + 5, st->k_val[5][0] ? st->k_val[5] : "GENTLE", C_WHITE, 1);
        int gx0 = c2x + 16, gy0 = r1y + 20, gw0 = cw - 32, gh0 = 44;
        fb_rect(fb, gx0, gy0 + 8, gw0, 1, 0x334155u);
        fb_line(fb, (float)gx0, (float)(gy0 + gh0), (float)(gx0 + gw0), (float)gy0, 1.0f, 0x1E293Bu, 0.7f);
        float px_l = 0.0f, py_l = 0.0f;
        for (int i = 0; i <= 28; i++) {
            float x_in = (float)i / 28.0f;
            float y_out;
            if (lm == 0)      y_out = tanhf(x_in * 1.45f) / tanhf(1.45f) * 0.86f;
            else if (lm == 1) y_out = x_in < 0.72f ? x_in * 1.12f : (0.806f + (x_in - 0.72f) * 0.14f);
            else              y_out = tanhf(x_in * 2.9f) * 0.94f;
            float xx = gx0 + x_in * gw0;
            float yy = gy0 + gh0 - clamp01(y_out) * gh0;
            if (i > 0) fb_line(fb, px_l, py_l, xx, yy, 2.2f, lc, 0.95f);
            px_l = xx; py_l = yy;
        }
        float sig = clamp01(0.28f + pk * 0.65f + fabsf(sinf(t * 2.6f)) * 0.25f);
        float sout = (lm == 0) ? (tanhf(sig * 1.45f) / tanhf(1.45f) * 0.86f)
                   : (lm == 1 ? (sig < 0.72f ? sig * 1.12f : (0.806f + (sig - 0.72f) * 0.14f))
                              : (tanhf(sig * 2.9f) * 0.94f));
        float dx = gx0 + sig * gw0, dy = gy0 + gh0 - clamp01(sout) * gh0;
        fb_glow(fb, dx, dy, 10.0f, st->lim_gr > 0.05f ? 0xEF4444u : lc, 0.55f);
        fb_circle(fb, dx, dy, 3.8f, C_WHITE, 1.0f);
        if (st->lim_gr > 0.05f) {
            fb_text(fb, c2x + 18, r1y + 22, "GR", 0xFCA5A5u, 1);
        }

        /* Card 3 (K7): ARP PRESET animated cascade */
        fb_rrect(fb, c1x, r2y, cw, ch, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, c1x, r2y, cw, ch, 4.0f, 1.0f, dim_c(C_ORANGE, 0.8f), 0.9f);
        fb_text(fb, c1x + 8, r2y + 5, "K7  ARP PRESET", C_ORANGE, 1);
        const char *apn = st->arp_preset_name[0] ? st->arp_preset_name : (st->k_val[6][0] ? st->k_val[6] : "SAME");
        fb_text(fb, c1x + 8, r2y + 18, apn, C_WHITE, 1);
        int ast = ((int)(t * 5.0f)) & 7;
        for (int b = 0; b < 8; b++) {
            float wave = 0.25f + 0.55f * (0.5f + 0.5f * sinf(t * 4.0f + b * 0.72f));
            float lvl = clamp01((b == ast ? 0.92f : wave * 0.65f) * (0.45f + st->arp_lvl * 0.55f + np * 0.35f));
            int bh = (int)(lvl * 30.0f) + 3;
            int bx = c1x + 10 + b * 26;
            int by = r2y + ch - 7 - bh;
            fb_rrect(fb, bx, by, 20, bh, 2.0f, b == ast ? C_WHITE : C_ORANGE, b == ast ? 0.95f : 0.72f);
        }

        /* Card 4 (K8): PROG PRESET animated chord pillars */
        fb_rrect(fb, c2x, r2y, cw, ch, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, c2x, r2y, cw, ch, 4.0f, 1.0f, dim_c(C_MINT, 0.8f), 0.9f);
        fb_text(fb, c2x + 8, r2y + 5, "K8  PROG PRESET", C_MINT, 1);
        const char *ppn = st->prog_preset_name[0] ? st->prog_preset_name : (st->k_val[7][0] ? st->k_val[7] : "SAME");
        fb_text(fb, c2x + 8, r2y + 18, ppn, C_WHITE, 1);
        for (int v = 0; v < 4; v++) {
            float swell = 0.32f + 0.48f * (0.5f + 0.5f * sinf(t * 1.4f + v * 1.1f));
            float lvl = clamp01(swell * (0.45f + st->prog_lvl * 0.55f + st->band_low * 0.4f));
            int bh = (int)(lvl * 28.0f) + 4;
            int bx = c2x + 12 + v * 52;
            int by = r2y + ch - 7 - bh;
            fb_rrect(fb, bx, by, 42, bh, 3.0f, dim_c(C_MINT, 0.65f + v * 0.08f), 0.85f);
            fb_rect(fb, bx, by, 42, 2, C_WHITE);
        }
        draw_kstrip(fb, st, 4, 5, th_ac);
        return;
    }

    /* MIXER 3/3 Screen 2: K5 ARP CUT | K6 ARP DEC | K7 PROG CUT | K8 PROG DEC */
    fb_text(fb, 8, 31, "MIXER 3/3  ARP / PROG TONE", th_ac, 1);
    fb_text_right(fb, SF_W - 8, 31, "LIVE FILTER + ENV", C_SEC, 1);
    fb_rect(fb, 8, 45, SF_W - 16, 1, C_BORDER);

    int hw = (SF_W - 24) / 2;
    for (int c = 0; c < 2; c++) {
        int cx = 8 + c * (hw + 8), cy = 50, ch = 148;
        uint32_t col = c == 0 ? C_ORANGE : C_MINT;
        float cut_n = clamp01(st->k_pct[4 + c * 2]);
        float dec_n = clamp01(st->k_pct[5 + c * 2]);
        const char *title = c == 0 ? "ARP TONE" : "PROG TONE";
        const char *prst = c == 0 ? st->arp_preset_name : st->prog_preset_name;
        fb_rrect(fb, cx, cy, hw, ch, 5.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, cx, cy, hw, ch, 5.0f, 1.1f, dim_c(col, 0.85f), 0.92f);
        fb_text(fb, cx + 10, cy + 6, title, col, 1);
        if (prst && prst[0]) fb_text_right(fb, cx + hw - 10, cy + 6, prst, C_SEC, 1);

        /* Top half: Live animated low-pass filter frequency response curve */
        int fx0 = cx + 10, fy0 = cy + 22, fw = hw - 20, fh = 50;
        fb_rrect(fb, fx0, fy0, fw, fh, 3.0f, 0x030712u, 1.0f);
        fb_rect(fb, fx0 + 2, fy0 + fh / 2, fw - 4, 1, 0x132033u);
        float px_f = 0.0f, py_f = 0.0f;
        float cutoff_x = 0.12f + cut_n * 0.80f;
        for (int i = 0; i <= 32; i++) {
            float u = (float)i / 32.0f;
            float diff = (u - cutoff_x) * 8.5f;
            float mag = 1.0f / (1.0f + expf(diff));
            float res_bump = expf(-diff * diff * 0.85f) * (0.14f + pk * 0.12f);
            float breathe = sinf(t * 3.8f + u * 6.0f + c * 1.4f) * (0.02f + pk * 0.04f);
            float yv = clamp01(mag * 0.72f + res_bump + breathe);
            float xx = fx0 + 3.0f + u * (fw - 6.0f);
            float yy = fy0 + fh - 4.0f - yv * (fh - 10.0f);
            if ((i & 1) == 0) fb_rect_blend(fb, (int)xx, (int)yy, 2, (int)(fy0 + fh - 3 - yy), col, 0.24f);
            if (i > 0) fb_line(fb, px_f, py_f, xx, yy, 2.2f, lerp_col(col, C_WHITE, res_bump * 1.8f), 0.95f);
            px_f = xx; py_f = yy;
        }
        float kx = fx0 + 3.0f + cutoff_x * (fw - 6.0f);
        fb_line(fb, kx, (float)(fy0 + 4), kx, (float)(fy0 + fh - 4), 1.0f, C_WHITE, 0.35f);
        char cbuf[24];
        snprintf(cbuf, sizeof(cbuf), "CUT %s", st->k_val[4 + c * 2]);
        fb_text(fb, fx0 + 6, fy0 + 5, cbuf, C_WHITE, 1);

        /* Bottom half: Live animated exponential decay envelope + running phase dot */
        int ex0 = cx + 10, ey0 = cy + 80, ew = hw - 20, eh = 56;
        fb_rrect(fb, ex0, ey0, ew, eh, 3.0f, 0x030712u, 1.0f);
        float k_rate = 5.2f - dec_n * 3.9f;
        float px_e = 0.0f, py_e = 0.0f;
        for (int i = 0; i <= 32; i++) {
            float u = (float)i / 32.0f;
            float env = expf(-u * k_rate);
            float xx = ex0 + 4.0f + u * (ew - 8.0f);
            float yy = ey0 + eh - 5.0f - env * (eh - 18.0f);
            if ((i & 1) == 0) fb_rect_blend(fb, (int)xx, (int)yy, 2, (int)(ey0 + eh - 4 - yy), col, 0.20f);
            if (i > 0) fb_line(fb, px_e, py_e, xx, yy, 2.2f, col, 0.95f);
            px_e = xx; py_e = yy;
        }
        float phase_u = fmodf(t * (c == 0 ? 1.55f : 0.72f), 1.0f);
        float penv = expf(-phase_u * k_rate);
        float pxx = ex0 + 4.0f + phase_u * (ew - 8.0f);
        float pyy = ey0 + eh - 5.0f - penv * (eh - 18.0f);
        fb_glow(fb, pxx, pyy, 11.0f, col, 0.45f + penv * 0.4f);
        fb_circle(fb, pxx, pyy, 3.6f, C_WHITE, 1.0f);
        char dbuf[24];
        snprintf(dbuf, sizeof(dbuf), "DEC %s", st->k_val[5 + c * 2]);
        fb_text(fb, ex0 + 6, ey0 + 5, dbuf, C_WHITE, 1);
    }
    draw_kstrip(fb, st, 4, 5, th_ac);
}

void mp_gfx_render_right(uint8_t *dst, uint32_t stride, int dst_x, int dst_y, int buf_len, const StarfishGfxState *st) {
    uint32_t *fb = g_fb_b;
    if (st->boot_pct >= 0.0f) {
        draw_boot_right(fb, st);
        blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
        return;
    }
    if (st->screensaver_on) {
        draw_galaxy_screensaver(fb, st, 1);
        blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
        return;
    }
    if (st->autojam_mode || st->ideas_mode || st->sample_mode) {
        if (!(st->browser_open && st->preset_count > 0)) {
            if (st->sample_mode) draw_sample_right(fb, st);
            else if (st->ideas_mode) draw_ideas_right(fb, st);
            else draw_autojam_pano(fb, st, 1);
            if (st->file_active == 2) {
                fb_rrect(fb, 24, 72, SF_W - 48, 124, 6.0f, 0x140808u, 0.98f);
                fb_rrect_border(fb, 24, 72, SF_W - 48, 124, 6.0f, 2.0f, 0xEF4444u, 1.0f);
                fb_text_center(fb, SF_W / 2, 92, "POWER OFF MASCHINE+?", 0xFCA5A5u, 2);
                fb_text_center(fb, SF_W / 2, 128, "PRESS TOP BUTTON 4 TO SHUT DOWN SAFELY", C_WHITE, 1);
                fb_text_center(fb, SF_W / 2, 150, "TOP 1: CANCEL  |  TOP 2: RESTART  |  TOP 3: EXIT", C_SEC, 1);
                fb_text_center(fb, SF_W / 2, 174, "OR RELEASE/RE-PRESS FILE TO RETURN", 0x94A3B8u, 1);
            }
            blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
            return;
        }
        /* v24: When 4D encoder opens preset browser in Pad/IDEAS Mode, render full crisp browser */
        fb_clear(fb, C_BG);
    } else {
        fb_clear(fb, C_BG);
        draw_top_tabs(fb, 4, st->page, 0, 0);
    }

    if (st->file_active == 2) {
        fb_rrect(fb, 24, 72, SF_W - 48, 124, 6.0f, 0x140808u, 0.98f);
        fb_rrect_border(fb, 24, 72, SF_W - 48, 124, 6.0f, 2.0f, 0xEF4444u, 1.0f);
        fb_text_center(fb, SF_W / 2, 92, "POWER OFF MASCHINE+?", 0xFCA5A5u, 2);
        fb_text_center(fb, SF_W / 2, 128, "PRESS TOP BUTTON 4 TO SHUT DOWN SAFELY", C_WHITE, 1);
        fb_text_center(fb, SF_W / 2, 150, "TOP 1: CANCEL  |  TOP 2: RESTART  |  TOP 3: EXIT", C_SEC, 1);
        fb_text_center(fb, SF_W / 2, 174, "OR RELEASE/RE-PRESS FILE TO RETURN", 0x94A3B8u, 1);
        blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
        return;
    }

    if (st->browser_open && st->preset_count > 0) {
        char hdr[56], cnt[24];
        if (st->bank_hdr[0]) snprintf(hdr, sizeof(hdr), "%s", st->bank_hdr);
        else snprintf(hdr, sizeof(hdr), "PRESET BROWSER");
        snprintf(cnt, sizeof(cnt), "%d/%d", st->preset_idx + 1, st->preset_count);
        fb_text(fb, 8, 31, hdr, C_CYAN, 1);
        fb_text_right(fb, SF_W - 8, 31, cnt, C_AMBER, 1);
        fb_rect(fb, 8, 45, SF_W - 16, 1, C_BORDER);
        static const uint32_t BNK_COLS[10] = {
            0x22D3EEu, 0xF472B6u, 0xFB923Cu, 0xA78BFAu, 0x34D399u,
            0x60A5FAu, 0xFACC15u, 0xFB7185u, 0x2DD4BFu, 0x4ADE80u
        };
        for (int r = 0; r < 8; r++) {
            int sel = (r == st->browser_sel);
            int ry = 52 + r * 26;
            const char *bk = st->browser_banks[r];
            char bch = bk[0];
            int bidx = (bch >= 'A' && bch <= 'I') ? (bch - 'A') : (bch == 'X' ? 9 : 0);
            uint32_t bcol = BNK_COLS[bidx];
            if (r > 0 && bk[0] && st->browser_banks[r - 1][0] && bk[0] != st->browser_banks[r - 1][0]) {
                fb_rect(fb, 10, ry - 2, SF_W - 20, 1, lerp_col(C_BORDER, bcol, 0.55f));
            }
            fb_rrect(fb, 8, ry, SF_W - 16, 23, 3.0f, sel ? 0x0E7490u : C_CARD, 1.0f);
            fb_rrect_border(fb, 8, ry, SF_W - 16, 23, 3.0f, 1.0f, sel ? C_WHITE : C_BORDER, sel ? 1.0f : 0.7f);
            int tx = 14;
            if (bk[0]) {
                fb_rrect(fb, 12, ry + 4, 22, 15, 2.5f, dim_c(bcol, sel ? 0.65f : 0.30f), 1.0f);
                fb_rrect_border(fb, 12, ry + 4, 22, 15, 2.5f, 1.0f, bcol, 0.9f);
                fb_text_center(fb, 23, ry + 7, bk, sel ? C_WHITE : bcol, 1);
                tx = 40;
            }
            fb_text(fb, tx, ry + 8, st->browser_names[r], sel ? C_WHITE : C_SEC, 1);
        }
        fb_text_center(fb, SF_W / 2, SF_H - 11, "4D LEFT/RIGHT: BANK  |  TURN: SCROLL  |  PUSH: LOAD", C_SEC, 1);
        blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
        return;
    }

    if (st->page == PG_SEQ) {
        int vb = st->view_bar & 3;
        int pb = st->play_bar & 3;
        int dloop = st->drm_loop;
        if (dloop < 1 || dloop > 4) dloop = 4;
        char hdr[56];
        snprintf(hdr, sizeof(hdr), "K%02d %s", st->drum_kit + 1, st->drum_kit_name[0] ? st->drum_kit_name : "DRUMS");
        fb_text(fb, 8, 31, hdr, 0xF59E0Bu, 1);
        /* BAR 1..4 pills + FLW/PIN + FILL indicators */
        int bx0 = 238;
        for (int b = 0; b < 4; b++) {
            int bx = bx0 + b * 24;
            int in_l = (b < dloop);
            int is_v = (b == vb);
            int is_p = (st->playing && b == pb);
            uint32_t bg = is_v ? 0xF59E0Bu : (is_p ? 0x15803Du : (in_l ? 0x102032u : 0x070C15u));
            fb_rrect(fb, bx, 29, 21, 13, 2.5f, bg, 1.0f);
            if (is_p || is_v) fb_rrect_border(fb, bx, 29, 21, 13, 2.5f, 1.0f, is_p ? C_GREEN : C_WHITE, 0.95f);
            char bt[4];
            snprintf(bt, sizeof(bt), "%d", b + 1);
            fb_text_center(fb, bx + 10, 31, bt, is_v ? 0x040812u : (in_l ? C_WHITE : 0x475569u), 1);
        }
        fb_rrect(fb, 340, 29, 28, 13, 2.5f, st->bar_view ? 0x3B0764u : 0x083344u, 1.0f);
        fb_text_center(fb, 354, 31, st->bar_view ? "PIN" : "FLW", st->bar_view ? C_PURPLE : C_CYAN, 1);
        if (st->fill_active) {
            fb_rrect(fb, 372, 29, 34, 13, 2.5f, 0x991B1Bu, 1.0f);
            fb_text_center(fb, 389, 31, "FILL", C_AMBER, 1);
        }
        fb_rect(fb, 8, 45, SF_W - 16, 1, C_BORDER);
        int sw = (SF_W - 44) / 16;
        for (int v = 0; v < 8; v++) {
            int ry = 49 + v * 19;
            uint32_t vc = DRUM_COLS[v];
            int sel = (v == (st->sel_drum & 7));
            fb_rrect(fb, 8, ry, 24, 16, 2.0f, sel ? vc : C_CARD_ALT, 1.0f);
            fb_text(fb, 14, ry + 5, st->drum_names[v], sel ? 0x040812u : vc, 1);
            for (int s = 0; s < 16; s++) {
                int sx = 36 + s * sw;
                int on = st->drum_grid[v * 16 + s];
                int hd = st->playing && (pb == vb) && (s == st->cur_step);
                fb_rrect(fb, sx, ry, sw - 2, 16, 2.0f, on ? vc : ((s % 4 == 0) ? 0x102032u : C_CARD), 1.0f);
                if (hd) fb_rrect_border(fb, sx, ry, sw - 2, 16, 2.0f, 1.2f, C_WHITE, 1.0f);
            }
        }
        /* K5-K8 shows next SEQ sub-page in drum grid mode (exact Starfish behavior!) */
        draw_kstrip(fb, st, 4, 5, 0xF59E0Bu);
        blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
        return;
    }

    if (st->mixer_open && (st->mixer_sub == 1 || st->mixer_sub == 2)) {
        draw_mixer_right(fb, st);
        blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
        return;
    }

    char vhdr[48];
    snprintf(vhdr, sizeof(vhdr), "%s  %s", st->vis_kit >= 30 ? "AUTO" : st->vis_title, st->vis_kit >= 30 ? "CYCLE" : "");
    fb_text(fb, 8, 31, vhdr, st->vis_col[0], 1);
    char meta[32];
    snprintf(meta, sizeof(meta), "S%d H%d G%d", st->vis_intens, st->vis_hue, st->vis_chaos);
    fb_text_right(fb, SF_W - 8, 31, meta, C_SEC, 1);

    draw_visual_kit(fb, st, 8, 46, SF_W - 16, 152);
    draw_kstrip(fb, st, 4, 5, st->vis_col[0]);
    blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
}
