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
} StarfishGfxState;

/* Deep obsidian high-contrast palette for Maschine+ IPS LCD */
#define C_BG        0x010308u
#define C_CARD      0x060C16u
#define C_CARD_ALT  0x0B1322u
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
    "HOME", "SEL", "ENV", "FX", "LFO", "EDIT", "GLO", "SEQ"
};
static const uint32_t DRUM_COLS[8] = {
    0xF43F5Eu, 0xFB923Cu, 0xFACC15u, 0xA3E635u,
    0x34D399u, 0x38BDF8u, 0x818CF8u, 0xE879F9u
};
static const char *FILTER_SHORT[4] = { "LP", "BP", "HP", "NCH" };
static const char *ROUTE_SHORT[3]  = { "PAR", "SER", "DUAL" };
static const char *SPACE_SHORT[5]  = { "PLT", "HAL", "CSM", "ARN", "FRZ" };
static const char *SAT_SHORT[4]    = { "SFT", "TUB", "HRD", "OFF" };
static const char *GATE_SHORT[12]  = {
    "OFF", "1/16 PMP", "TRANCE 1", "TRANCE 2", "SIDECHN", "STUTTER",
    "EURO", "TRIPLET", "OFFBEAT", "GALLOP", "SYNCOP", "HLD CHOP"
};
/* Exact 12x16 trance gate shapes from Grandsummoner/starfish app/app.c */
static const uint8_t GATE_SHAPE_BARS[12][16] = {
    {100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100},
    {100,  0,100,  0,100,  0,100,  0,100,  0,100,  0,100,  0,100,  0},
    {100,  0,100,100,  0,100,  0,100,100,  0,100,100,  0,100,  0,100},
    {100,100,  0,100,  0,100,100,  0,100,  0,100,  0,100,100,  0,100},
    {  4, 28, 68,100,  4, 28, 68,100,  4, 28, 68,100,  4, 28, 68,100},
    {100,  0,100,  0,100,100,100,  0,100,  0,100,  0,100,100,100,100},
    {100,  0, 70,100,  0,100,  0, 85,100,  0, 70,100,  0,100, 80,  0},
    {100,  0,  0,100,  0,  0,100,  0,100,  0,  0,100,  0,  0,100,  0},
    {  0,  0,100,100,  0,  0,100,100,  0,  0,100,100,  0,  0,100,100},
    {100,  0,100,100,100,  0,100,100,100,  0,100,100,100,  0,100,100},
    {100,  0,  0,100,  0,  0,100,  0,  0,100,100,  0,100,  0,  0,100},
    {100,100,100,  0,  0,100,100,  0,100,100,100,  0,  0,100,  0,100}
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

static void blit_buf(const uint32_t *src, uint8_t *dst, uint32_t stride, int dst_x, int dst_y, int buf_len) {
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

static void draw_top_tabs(uint32_t *fb, int start_idx, int active_page) {
    int bw = (SF_W - 22) / 4;
    for (int i = 0; i < 4; i++) {
        int pg_i = start_idx + i; /* 0..7 -> HOME, SEL, ENV, FX, LFO, EDIT, GLO, SEQ */
        int pg_id = TOP_TAB_PG[pg_i];
        int act = (active_page == pg_id);
        uint32_t pc = PAGE_COLS[pg_id];
        int bx = 8 + i * (bw + 2);
        fb_rrect(fb, bx, 6, bw, 18, 3.0f, act ? pc : C_CARD, 1.0f);
        fb_rrect_border(fb, bx, 6, bw, 18, 3.0f, 1.0f, act ? C_WHITE : C_BORDER, act ? 0.95f : 0.7f);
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
    static const uint32_t SKY_T[6] = { 0x361208u, 0x040616u, 0x020C1Cu, 0x0C0816u, 0x100626u, 0x120A08u };
    static const uint32_t SKY_M[6] = { 0xBE4A10u, 0x121030u, 0x062440u, 0x2A121Cu, 0x601452u, 0x3E2010u };
    static const uint32_t GND[6]   = { 0x083A4Eu, 0x0A101Cu, 0x020A16u, 0x100A0Eu, 0x080A20u, 0x0E0806u };
    int act = st->boot_act % 6; if (act < 0) act = 0;
    float t = st->t;
    int sh = 204;
    fb_vgrad(fb, 0, 0, SF_W, 134, SKY_T[act], SKY_M[act]);
    fb_vgrad(fb, 0, 134, SF_W, sh - 134, SKY_M[act], GND[act]);

    for (int i = 0; i < 40; i++) {
        int sx = 14 + (i * 97 + 23) % (SF_W - 28);
        int sy = 18 + (i * 53 + 11) % 162;
        float tw = 0.5f + 0.5f * sinf(t * 2.8f + i * 1.1f);
        if (act == 2) {
            float by = fmodf(sy - t * (16.0f + (i % 5) * 4.0f) + 1800.0f, (float)(sh - 20)) + 10.0f;
            fb_ring(fb, (float)sx, by, 1.5f + (i % 3), 1.0f, 0x7DD3FCu, 0.35f + tw * 0.45f);
        } else if (tw > 0.28f) {
            fb_circle(fb, (float)sx, (float)sy, (i % 4 == 0) ? 1.5f : 1.0f, act == 0 ? 0xFFE4A0u : 0xE0F2FEu, tw);
        }
    }

    float cx = SF_W * 0.5f, cy = 112.0f;
    if (act == 2) {
        fb_ellipse(fb, cx, cy + 4, 118, 56, 0xCA8A04u, 1.0f);
        fb_ellipse(fb, cx, cy - 2, 110, 44, 0xFACC15u, 1.0f);
        fb_rrect(fb, (int)cx - 26, (int)cy - 64, 52, 22, 4.0f, 0xA16207u, 1.0f);
        fb_circle(fb, cx, cy + 2, 42, 0xFEF08Au, 1.0f);
        fb_circle(fb, cx, cy + 2, 34, 0x06101Eu, 1.0f);
        fb_circle(fb, cx - 88, cy + 4, 3, 0x713F12u, 1.0f);
        fb_circle(fb, cx + 88, cy + 4, 3, 0x713F12u, 1.0f);
    } else if (act == 0) {
        fb_glow(fb, cx, 128, 86, 0xF59E0Bu, 0.55f);
        fb_circle(fb, cx, 128, 46, 0xFDE047u, 1.0f);
        for (int i = 0; i < 8; i++) {
            float ry = 140.0f + i * 8.0f;
            float rw = 152.0f - i * 14.0f + sinf(t * 3.0f + i) * 14.0f;
            fb_rrect(fb, (int)(cx - rw * 0.5f), (int)ry, (int)rw, 2, 1.0f, 0xFDE68Au, 0.85f - i * 0.08f);
        }
    } else if (act == 1) {
        fb_glow(fb, 386, 56, 42, 0x38BDF8u, 0.45f);
        fb_circle(fb, 386, 56, 22, 0x2563EBu, 1.0f);
        fb_circle(fb, 382, 52, 11, 0x34D399u, 0.9f);
        fb_ellipse(fb, cx, 206, 240, 62, 0x475569u, 1.0f);
        fb_ellipse(fb, cx, 212, 232, 52, 0x64748Bu, 1.0f);
    } else if (act == 4) {
        fb_glow(fb, cx, 108, 76, 0xF43F5Eu, 0.5f);
        fb_circle(fb, cx, 108, 44, 0xF43F5Eu, 1.0f);
        fb_circle(fb, cx, 102, 34, 0xFBBF24u, 1.0f);
        for (int yy = 138; yy < sh; yy += 11) fb_rect(fb, 0, yy, SF_W, 1, 0xE879F9u);
        for (int lx = -5; lx <= 5; lx++) fb_line(fb, cx + lx * 16, 134, cx + lx * 82, (float)sh, 1.1f, C_CYAN, 0.85f);
    } else {
        fb_glow(fb, cx, cy + 6, 86, 0xF59E0Bu, 0.5f);
        fb_circle(fb, cx, cy + 6, 40, 0xFDE68Au, 0.95f);
    }

    float my = cy + 2.0f + sinf(t * 3.8f) * 4.5f;
    for (int i = 0; i < 5; i++) {
        float ang = -(float)M_PI * 0.5f + i * (2.0f * (float)M_PI / 5.0f) + sinf(t * 2.1f) * 0.06f;
        float ax = cx + cosf(ang) * 21.0f, ay = my + sinf(ang) * 21.0f;
        fb_circle(fb, ax, ay, 11.5f, 0xD97706u, 1.0f);
        fb_circle(fb, ax, ay, 9.2f, 0xFBBF24u, 1.0f);
    }
    fb_circle(fb, cx, my, 17.5f, 0xFCD34Du, 1.0f);
    fb_circle(fb, cx - 6, my - 3, 2.2f, 0x0F172Au, 1.0f);
    fb_circle(fb, cx + 6, my - 3, 2.2f, 0x0F172Au, 1.0f);
    fb_circle(fb, cx - 10, my + 2, 2.3f, 0xEA580Cu, 0.7f);
    fb_circle(fb, cx + 10, my + 2, 2.3f, 0xEA580Cu, 0.7f);
    fb_arc(fb, cx, my + 1, 5.5f, 1.8f, 20.0f, 140.0f, 0x0F172Au, 1.0f, NULL, NULL);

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
    draw_top_tabs(fb, 4, st->page);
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

/* ==================== LEFT SCREEN PAGES ==================== */

static void draw_fx_cards_og(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph, int sub) {
    /* Exact 4 horizontal animated FX icon boxes from Grandsummoner/starfish app/app.c,
       upscaled to high-res SDF AA with true glow halos on 480x272. */
    static const char *const LBL_1[4] = { "SHM", "CHO", "DLY", "REV" };
    static const char *const LBL_2[4] = { "DMX", "DFB", "SPC", "SAT" };
    float t = st->t, pk = st->peak;
    int sat = st->sat_mode & 3;
    int sp = st->space_era % 5;
    float dly_tm = st->dly_time;
    float dly_mx = st->dly_mix;
    float del_sec = dly_tm * 0.01f;
    if (del_sec < 0.12f) del_sec = 0.12f;
    if (del_sec > 0.85f) del_sec = 0.85f;
    int cw = (pw - 30) / 4;

    for (int i = 0; i < 4; i++) {
        int bx = x0 + 6 + i * (cw + 6);
        int by = y0 + 10;
        int ch = ph - 18;
        float cx = bx + cw * 0.5f;
        float cy = by + 46.0f;
        uint32_t col = (i == 0) ? C_CYAN : (i == 1) ? (sub ? C_AMBER : C_GREEN)
                     : (i == 2) ? (sub ? C_GREEN : C_AMBER) : C_ORANGE;
        float norm = 0.0f;
        const char *lbl = sub ? LBL_2[i] : LBL_1[i];
        char val_txt[16];
        if (sub == 0) {
            if (i == 0) { norm = clamp01(st->shimmer * 0.01f); snprintf(val_txt, sizeof(val_txt), "%d%%", (int)(st->shimmer + 0.5f)); }
            else if (i == 1) { norm = clamp01(st->cloud * 0.01f); snprintf(val_txt, sizeof(val_txt), "%d%%", (int)(st->cloud + 0.5f)); }
            else if (i == 2) { norm = clamp01(dly_tm * 0.008f); snprintf(val_txt, sizeof(val_txt), "%d%%", (int)(dly_tm + 0.5f)); }
            else { norm = clamp01(st->reverb * 0.01f); snprintf(val_txt, sizeof(val_txt), "%d%%", (int)(st->reverb + 0.5f)); }
        } else {
            if (i == 0) { norm = clamp01(dly_mx * 0.01f); snprintf(val_txt, sizeof(val_txt), "%d%%", (int)(dly_mx + 0.5f)); }
            else if (i == 1) { norm = clamp01(st->feedback / 95.0f); snprintf(val_txt, sizeof(val_txt), "%d%%", (int)(st->feedback + 0.5f)); }
            else if (i == 2) { norm = 0.2f + sp * 0.2f; lbl = SPACE_SHORT[sp]; snprintf(val_txt, sizeof(val_txt), "SPACE"); }
            else {
                norm = (sat == 3) ? 0.0f : (sat == 0) ? 0.35f : (sat == 1) ? 0.70f : 1.0f;
                lbl = SAT_SHORT[sat];
                snprintf(val_txt, sizeof(val_txt), "DRV %d%%", (int)(st->drive + 0.5f));
            }
        }
        int active = (norm > 0.03f);
        uint32_t ink = active ? col : 0x475569u;
        uint32_t dim_ink = active ? dim_c(col, 0.48f) : 0x1E293Bu;

        fb_rrect(fb, bx, by, cw, ch, 5.0f, 0x070E1Bu, 1.0f);
        fb_rrect_border(fb, bx, by, cw, ch, 5.0f, 1.2f, active ? dim_c(col, 0.72f) : C_BORDER, 1.0f);

        if (active) fb_glow(fb, cx, cy, 24.0f + pk * 8.0f, col, 0.16f + norm * 0.18f);

        if (sub == 0) {
            if (i == 0) {
                /* SHM: +12st Harmonic crystal rays + rising octave diamond */
                float ly = active ? fmodf(t * 7.5f, 11.0f) * (0.4f + norm * 0.6f) : 0.0f;
                fb_line(fb, cx - 22, cy + 10, cx + 22, cy + 10, 1.6f, dim_ink, 1.0f);
                fb_line(fb, cx, cy + 14, cx, cy - 20, 1.6f, dim_ink, 1.0f);
                float dy = cy + 4.0f - ly;
                fb_line(fb, cx, dy - 10, cx + 9, dy, 2.2f, ink, 1.0f);
                fb_line(fb, cx + 9, dy, cx, dy + 10, 2.2f, ink, 1.0f);
                fb_line(fb, cx, dy + 10, cx - 9, dy, 2.2f, ink, 1.0f);
                fb_line(fb, cx - 9, dy, cx, dy - 10, 2.2f, ink, 1.0f);
                if (active) {
                    fb_circle(fb, cx - 15, cy - 8 - fmodf(ly + 4.0f, 11.0f), 2.0f, C_WHITE, 0.95f);
                    fb_circle(fb, cx + 14, cy - 5 - fmodf(ly + 8.0f, 11.0f), 1.8f, C_WHITE, 0.95f);
                }
            } else if (i == 1) {
                /* CHO: Lush Stereo BBD Chorus twin quadrature phase arcs */
                float ph1 = active ? sinf(t * 2.1f) * (3.0f + norm * 7.0f) : 0.0f;
                float ph2 = active ? cosf(t * 2.1f) * (3.0f + norm * 7.0f) : 0.0f;
                fb_ring(fb, cx - 10.0f + ph1 * 0.6f, cy, 12.0f, 2.0f, ink, 0.92f);
                fb_ring(fb, cx + 10.0f + ph2 * 0.6f, cy, 12.0f, 2.0f, dim_ink, 0.92f);
                fb_circle(fb, cx, cy, 3.0f + norm * 2.5f, active ? C_WHITE : dim_ink, 0.95f);
                if (active) {
                    fb_circle(fb, cx - 10.0f + ph1 * 0.6f, cy - 12.0f, 2.2f, C_WHITE, 0.95f);
                    fb_circle(fb, cx + 10.0f + ph2 * 0.6f, cy + 12.0f, 2.2f, ink, 0.95f);
                }
            } else if (i == 2) {
                /* DLY: Staggered comet echo trail diamonds synced to delay time */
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
            } else {
                /* REV: Magic aura orb + calm rising ember wisps */
                float b = active ? (1.0f + sinf(t * 1.1f)) * 2.2f : 0.0f;
                fb_ring(fb, cx, cy, 19.0f + b, 1.6f, dim_ink, 1.0f);
                fb_ring(fb, cx, cy, 10.5f, 2.2f, ink, 1.0f);
                if (active) {
                    float rise = fmodf(t * 10.0f, 16.0f);
                    float rise2 = fmodf(t * 10.0f + 8.0f, 16.0f);
                    fb_circle(fb, cx - 11, cy - 5 - rise * 1.1f, 2.2f, C_AMBER, 1.0f);
                    fb_circle(fb, cx + 9, cy - 2 - rise2 * 1.1f, 2.2f, C_CYAN, 1.0f);
                    fb_circle(fb, cx, cy, 3.0f + pk * 3.0f, C_WHITE, 1.0f);
                }
            }
        } else {
            if (i == 0) {
                /* DMX: Twin energy beam splitter */
                float wet_len = 8.0f + norm * 36.0f;
                float px = (active && wet_len > 6.0f) ? fmodf(t * 32.0f, wet_len) : 0.0f;
                fb_line(fb, cx - 22, cy - 9, cx + 12, cy - 9, 2.0f, 0x334155u, 1.0f);
                fb_rrect(fb, (int)(cx - 22), (int)(cy + 2), 44, 7, 3.0f, dim_ink, 1.0f);
                fb_rrect(fb, (int)(cx - 22), (int)(cy + 2), (int)wet_len, 7, 3.0f, ink, 1.0f);
                if (active) {
                    fb_glow(fb, cx - 22 + px, cy + 5.5f, 8.0f, C_WHITE, 0.7f);
                    fb_rrect(fb, (int)(cx - 22 + px), (int)(cy - 1), 4, 11, 1.5f, C_WHITE, 1.0f);
                }
            } else if (i == 1) {
                /* DFB: Spiral portal vortex arcs with orbiting spark motes */
                int pips = active ? (1 + (int)(norm * 2.5f)) : 0;
                fb_arc(fb, cx, cy - 1, 19.0f, 2.0f, 18.0f, 168.0f, dim_ink, 1.0f, NULL, NULL);
                fb_arc(fb, cx, cy - 1, 19.0f, 2.2f, 198.0f, 168.0f, ink, 1.0f, NULL, NULL);
                fb_arc(fb, cx, cy - 1, 9.5f, 2.0f, 46.0f, 290.0f, ink, 1.0f, NULL, NULL);
                for (int k = 0; k < pips; k++) {
                    float ang = t * 1.7f - k * 1.2f;
                    float sx = cx + cosf(ang) * 19.0f;
                    float sy = (cy - 1) + sinf(ang) * 19.0f;
                    if (k == 0) fb_glow(fb, sx, sy, 8.0f, C_WHITE, 0.6f);
                    fb_circle(fb, sx, sy, k == 0 ? 3.2f : 2.2f, k == 0 ? C_WHITE : ink, 1.0f);
                }
            } else if (i == 2) {
                /* SPC: 5 Space Era emblems (PLT, HAL, CSM, ARN, FRZ) */
                if (sp == 0) {
                    float r = 3.2f * sinf(t * 2.2f);
                    fb_rrect_border(fb, (int)(cx - 21), (int)(cy - 12), 42, 23, 3.0f, 1.6f, dim_ink, 1.0f);
                    fb_line(fb, cx - 15, cy - 1 + r, cx + 15, cy - 1 - r, 2.4f, ink, 1.0f);
                } else if (sp == 1) {
                    fb_arc(fb, cx, cy + 1, 20.0f, 2.0f, 180.0f, 180.0f, dim_ink, 1.0f, NULL, NULL);
                    fb_line(fb, cx - 20, cy + 1, cx - 20, cy + 15, 2.0f, dim_ink, 1.0f);
                    fb_line(fb, cx + 20, cy + 1, cx + 20, cy + 15, 2.0f, dim_ink, 1.0f);
                    fb_arc(fb, cx, cy + 3, 10.5f, 2.2f, 180.0f, 180.0f, ink, 1.0f, NULL, NULL);
                } else if (sp == 2) {
                    float rot = t * 1.1f;
                    fb_ring(fb, cx, cy, 19.0f, 1.8f, dim_ink, 1.0f);
                    fb_ring(fb, cx, cy, 8.5f, 2.2f, ink, 1.0f);
                    float ox = cx + cosf(rot) * 20.0f, oy = cy + sinf(rot) * 8.5f;
                    fb_glow(fb, ox, oy, 7.0f, C_WHITE, 0.7f);
                    fb_circle(fb, ox, oy, 2.8f, C_WHITE, 1.0f);
                } else if (sp == 3) {
                    fb_arc(fb, cx - 12, cy, 22.0f, 2.0f, -45.0f, 90.0f, dim_ink, 1.0f, NULL, NULL);
                    fb_arc(fb, cx - 12, cy, 13.0f, 2.2f, -45.0f, 90.0f, ink, 1.0f, NULL, NULL);
                    fb_circle(fb, cx - 12, cy, 3.6f, C_WHITE, 1.0f);
                } else {
                    fb_line(fb, cx - 18, cy, cx + 18, cy, 2.0f, ink, 1.0f);
                    fb_line(fb, cx, cy - 18, cx, cy + 18, 2.0f, ink, 1.0f);
                    fb_line(fb, cx - 13, cy - 13, cx + 13, cy + 13, 1.8f, ink, 1.0f);
                    fb_line(fb, cx - 13, cy + 13, cx + 13, cy - 13, 1.8f, ink, 1.0f);
                    fb_circle(fb, cx, cy, 3.4f, C_WHITE, 1.0f);
                }
            } else {
                /* SAT: Stylized animated flame / ember core (SOFT, TUBE, HARD, OFF) */
                float sway = (sat != 3 && active) ? sinf(t * 2.6f) * 2.4f : 0.0f;
                if (sat == 3) {
                    fb_ring(fb, cx, cy, 11.0f, 1.8f, 0x334155u, 1.0f);
                    fb_circle(fb, cx, cy, 2.5f, 0x475569u, 1.0f);
                } else {
                    float h = (sat == 0) ? 23.0f : (sat == 1) ? 29.0f : 34.0f;
                    fb_quad(fb, cx, cy + 16, cx - 17, cy + 8, cx + sway, cy + 16 - h, 14, 2.4f, ink, 1.0f);
                    fb_quad(fb, cx, cy + 16, cx + 17, cy + 8, cx + sway, cy + 16 - h, 14, 2.4f, ink, 1.0f);
                    if (sat == 1 || sat == 2) {
                        fb_glow(fb, cx + sway * 0.5f, cy + 6, 10.0f, C_AMBER, 0.7f);
                        fb_circle(fb, cx + sway * 0.5f, cy + 6, 3.6f, C_WHITE, 1.0f);
                    }
                    if (sat == 2) {
                        fb_circle(fb, cx - 13, cy - 5, 2.2f, C_AMBER, 1.0f);
                        fb_circle(fb, cx + 13, cy - 9, 2.2f, C_WHITE, 1.0f);
                    }
                }
            }
        }

        fb_text_center(fb, bx + cw / 2, by + 82, lbl, active ? C_WHITE : C_SEC, 1);
        fb_text_center(fb, bx + cw / 2, by + 95, val_txt, active ? col : 0x475569u, 1);
        int bw = cw - 16;
        fb_rrect(fb, bx + 8, by + ch - 12, bw, 5, 2.0f, C_TRACK, 1.0f);
        if ((int)(bw * norm) > 1) fb_rrect(fb, bx + 8, by + ch - 12, (int)(bw * norm), 5, 2.0f, ink, 1.0f);
    }
}

static void draw_fx_rack(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    draw_fx_cards_og(fb, st, x0, y0, pw, ph, 0);
}

static void draw_delay_sat(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    draw_fx_cards_og(fb, st, x0, y0, pw, ph, 1);
}

static void draw_trance_gate(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    /* Exact 16-bar GATE_SHAPE_BARS[12][16] + color coding from Grandsummoner/starfish app/app.c */
    int gs = st->gate_shape % 12;
    if (gs < 0) gs = 0;
    int is_on = (gs > 0);
    int gd_pct = (int)(st->gate_depth + 0.5f);
    int sm_pct = (int)(st->gate_smooth + 0.5f);
    float gd = clamp01(st->gate_depth * 0.01f);
    float sm = clamp01(st->gate_smooth * 0.01f);
    int gr = st->gate_rate & 3;
    float steps_per_beat = (gr == 0) ? 2.0f : (gr == 1) ? 4.0f : (gr == 2) ? 6.0f : 8.0f;
    float play_f = fmodf(st->t * (st->bpm / 60.0f) * steps_per_beat, 16.0f);
    int play_s = ((int)play_f) & 15;

    char glbl[40], grinfo[40];
    snprintf(glbl, sizeof(glbl), "GATE: %s", GATE_SHORT[gs]);
    snprintf(grinfo, sizeof(grinfo), "%s  D%d  S%d", st->gate_rate_name, gd_pct, sm_pct);
    fb_rrect(fb, x0 + 8, y0 + 5, 168, 17, 3.0f, is_on ? 0x2E1038u : C_CARD_ALT, 1.0f);
    fb_text(fb, x0 + 14, y0 + 10, glbl, is_on ? 0xF5D0FEu : C_SEC, 1);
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
    /* Full-canvas dual filter curve spanning entire plot width & height (40 Hz -> 12.5 kHz) */
    int top = y0 + 20;
    int bot = y0 + ph - 6;
    int span = bot - top;
    for (int gx = x0 + 54; gx < x0 + pw - 20; gx += 66) fb_rect(fb, gx, top, 1, span, 0x0F1D2Eu);
    for (int gy = 1; gy <= 3; gy++) fb_rect(fb, x0 + 6, top + (span * gy) / 4, pw - 12, 1, 0x0C1A2Au);

    float np = clamp01(st->note_pulse);
    float pk = clamp01(st->peak);
    float env_breathe = np * (fabsf(st->f_env_amt) * 0.012f + 0.18f);
    float cut1_eff = fmaxf(40.0f, fminf(12500.0f, st->f1_cut * powf(2.0f, env_breathe * 1.6f)));
    float pk_pulse = 0.80f + 0.20f * sinf(st->t * 2.8f) + np * 0.50f + pk * 0.40f;
    float px = 0, py = 0, pkx = x0 + 6, pky = (float)bot;
    int n = 128;
    for (int i = 0; i < n; i++) {
        float xx = x0 + 6 + (pw - 12) * ((float)i / (float)(n - 1));
        float hz = 40.0f * powf(12500.0f / 40.0f, (float)i / (float)(n - 1));
        float resp = svf_resp(hz, cut1_eff, st->f1_res + np * 10.0f, st->f1_type & 3);
        float yy = bot - clamp01(resp / 1.25f) * (float)(span - 2);
        if (yy < pky) { pkx = xx; pky = yy; }
        int top_y = (int)yy;
        if (top_y < bot) {
            fb_rect_blend(fb, (int)xx, top_y, 4, bot - top_y, 0x064E63u, 0.34f + pk * 0.26f);
        }
        if (i > 0) fb_line(fb, px, py, xx, yy, 2.3f + pk * 0.8f, C_CYAN, 1.0f);
        px = xx; py = yy;
    }
    /* F2 dashed smooth curve across full canvas */
    for (int i = 0; i < n; i++) {
        float xx = x0 + 6 + (pw - 12) * ((float)i / (float)(n - 1));
        float hz = 40.0f * powf(12500.0f / 40.0f, (float)i / (float)(n - 1));
        float resp = svf_resp(hz, st->f2_cut, st->f2_res, st->f2_type & 3);
        float yy = bot - clamp01(resp / 1.25f) * (float)(span - 2);
        if (i > 0 && (i % 3 != 2)) fb_line(fb, px, py, xx, yy, 1.6f, show_mod ? C_AMBER : 0x7DD3FCu, 0.90f);
        px = xx; py = yy;
    }
    /* Live full-height oscilloscope trace blended over filter plot */
    float sc_gain = (float)span * (0.34f + pk * 0.14f);
    float sc_mid = top + span * 0.52f;
    for (int i = 0; i < 127; i++) {
        float sx0 = x0 + 6 + (pw - 12) * (i / 127.0f);
        float sx1 = x0 + 6 + (pw - 12) * ((i + 1) / 127.0f);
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
        float mx = x0 + 6 + (pw - 12) * mx_n;
        float my = y0 + ph * 0.44f + sinf(st->t * 3.1f) * 3.0f;
        fb_rect_blend(fb, (int)mx - 1, y0 + 22, 3, ph - 36, C_AMBER, 0.55f + 0.2f * pk_pulse);
        fb_glow(fb, mx, my, 12.0f * pk_pulse, C_AMBER, 0.6f);
        fb_circle(fb, mx, my, 2.8f, C_WHITE, 1.0f);
        char mtxt[48];
        snprintf(mtxt, sizeof(mtxt), "E1:%+d  KF:%d  VEL:%d", (int)st->f_env_amt, (int)st->f_keyfollow, (int)st->vel_sens);
        fb_text(fb, x0 + 10, y0 + ph - 18, mtxt, C_AMBER, 1);
    }

    char lhdr[32], rhdr[32];
    snprintf(lhdr, sizeof(lhdr), "F1 %s %dHZ  R%d", FILTER_SHORT[st->f1_type & 3], (int)st->f1_cut, (int)st->f1_res);
    snprintf(rhdr, sizeof(rhdr), "F2 %s %dHZ  %s", FILTER_SHORT[st->f2_type & 3], (int)st->f2_cut, ROUTE_SHORT[st->f_route % 3]);
    fb_text(fb, x0 + 8, y0 + 6, lhdr, C_CYAN, 1);
    fb_text_right(fb, x0 + pw - 8, y0 + 6, rhdr, show_mod ? C_AMBER : 0x7DD3FCu, 1);
}

static void draw_sel_panel(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph, int is_mod) {
    /* Dedicated SEL Filter Bank & Routing view (distinct from HOME 1/3 OG filter curve) */
    float pk = clamp01(st->peak), np = clamp01(st->note_pulse);
    if (!is_mod) {
        int cw = (pw - 52) / 2, ch = ph - 40;
        int lx = x0 + 12, rx = x0 + pw - 12 - cw, by = y0 + 24;
        /* F1 Card */
        fb_rrect(fb, lx, by, cw, ch, 5.0f, 0x061322u, 1.0f);
        fb_rrect_border(fb, lx, by, cw, ch, 5.0f, 1.4f, C_CYAN, 0.75f + pk * 0.25f);
        char f1t[32]; snprintf(f1t, sizeof(f1t), "FILTER 1: %s", FILTER_SHORT[st->f1_type & 3]);
        fb_text_center(fb, lx + cw / 2, by + 10, f1t, C_CYAN, 1);
        float c1n = clamp01(logf(fmaxf(40.0f, st->f1_cut) / 40.0f) / logf(12500.0f / 40.0f));
        float r1n = clamp01(st->f1_res / 100.0f);
        float gcx1 = lx + cw * 0.5f, gcy = by + ch * 0.52f;
        fb_ring(fb, gcx1, gcy, 24.0f, 3.0f, C_TRACK, 1.0f);
        fb_ring(fb, gcx1, gcy, 24.0f, 3.0f, C_CYAN, 0.45f + np * 0.55f);
        float a1 = 2.356f + c1n * 4.712f;
        fb_line(fb, gcx1, gcy, gcx1 + cosf(a1) * 20.0f, gcy + sinf(a1) * 20.0f, 2.5f, C_WHITE, 1.0f);
        fb_circle(fb, gcx1, gcy, 4.0f + np * 2.0f, C_CYAN, 1.0f);
        char f1v[32]; snprintf(f1v, sizeof(f1v), "%dHZ | RES %d%%", (int)st->f1_cut, (int)(r1n * 100));
        fb_text_center(fb, lx + cw / 2, by + ch - 16, f1v, C_WHITE, 1);

        /* F2 Card */
        fb_rrect(fb, rx, by, cw, ch, 5.0f, 0x0A1024u, 1.0f);
        fb_rrect_border(fb, rx, by, cw, ch, 5.0f, 1.4f, C_AMBER, 0.75f + pk * 0.25f);
        char f2t[32]; snprintf(f2t, sizeof(f2t), "FILTER 2: %s", FILTER_SHORT[st->f2_type & 3]);
        fb_text_center(fb, rx + cw / 2, by + 10, f2t, C_AMBER, 1);
        float c2n = clamp01(logf(fmaxf(40.0f, st->f2_cut) / 40.0f) / logf(12500.0f / 40.0f));
        float r2n = clamp01(st->f2_res / 100.0f);
        float gcx2 = rx + cw * 0.5f;
        fb_ring(fb, gcx2, gcy, 24.0f, 3.0f, C_TRACK, 1.0f);
        fb_ring(fb, gcx2, gcy, 24.0f, 3.0f, C_AMBER, 0.45f + np * 0.55f);
        float a2 = 2.356f + c2n * 4.712f;
        fb_line(fb, gcx2, gcy, gcx2 + cosf(a2) * 20.0f, gcy + sinf(a2) * 20.0f, 2.5f, C_WHITE, 1.0f);
        fb_circle(fb, gcx2, gcy, 4.0f + np * 2.0f, C_AMBER, 1.0f);
        char f2v[32]; snprintf(f2v, sizeof(f2v), "%dHZ | RES %d%%", (int)st->f2_cut, (int)(r2n * 100));
        fb_text_center(fb, rx + cw / 2, by + ch - 16, f2v, C_WHITE, 1);

        /* Center Routing Badge + Animated Signal Flow Dot */
        int rmx = x0 + pw / 2;
        fb_line(fb, (float)(lx + cw), gcy, (float)rx, gcy, 2.0f, C_SKY, 0.7f);
        float flow = fmodf(st->t * (1.2f + pk * 2.4f), 1.0f);
        float fx = (lx + cw) + (rx - (lx + cw)) * flow;
        fb_glow(fb, fx, gcy, 6.0f + pk * 6.0f, C_WHITE, 0.7f);
        fb_circle(fb, fx, gcy, 2.5f, C_WHITE, 1.0f);
        fb_rrect(fb, rmx - 22, by + 3, 44, 15, 3.0f, 0x102A43u, 1.0f);
        fb_text_center(fb, rmx, by + 7, ROUTE_SHORT[st->f_route % 3], C_SKY, 1);
        fb_text_center(fb, x0 + pw / 2, y0 + 8, "DUAL FILTER ROUTING & TOPOLOGY", C_SKY, 1);
    } else {
        /* SEL 2/2: Modulation Matrix bars + reactive sweep indicator */
        fb_text(fb, x0 + 12, y0 + 8, "FILTER MODULATION MATRIX", C_AMBER, 1);
        fb_text_right(fb, x0 + pw - 12, y0 + 8, ROUTE_SHORT[st->f_route % 3], C_CYAN, 1);
        const char *ml[4] = { "ENV -> F1", "ENV -> F2", "KEY FOLLOW", "VELOCITY" };
        float mv[4] = {
            clamp01((st->f_env_amt + 100.0f) / 200.0f),
            clamp01((st->f2_env + 100.0f) / 200.0f),
            clamp01(st->f_keyfollow / 100.0f),
            clamp01(st->vel_sens / 100.0f)
        };
        float raw_v[4] = { st->f_env_amt, st->f2_env, st->f_keyfollow, st->vel_sens };
        uint32_t mc[4] = { C_CYAN, C_AMBER, C_GREEN, C_PINK };
        for (int i = 0; i < 4; i++) {
            int ry = y0 + 30 + i * 26;
            fb_text(fb, x0 + 14, ry + 3, ml[i], C_SEC, 1);
            int bx = x0 + 96, bw = pw - 166;
            fb_rrect(fb, bx, ry + 2, bw, 12, 3.0f, C_TRACK, 1.0f);
            float live = clamp01(mv[i] + (i < 2 ? np * 0.14f : pk * 0.08f));
            if ((int)(bw * live) > 2) fb_rrect(fb, bx, ry + 2, (int)(bw * live), 12, 3.0f, mc[i], 0.94f);
            char txt[16]; snprintf(txt, sizeof(txt), i < 2 ? "%+d%%" : "%d%%", (int)raw_v[i]);
            fb_text_right(fb, x0 + pw - 14, ry + 3, txt, C_WHITE, 1);
        }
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
    /* v9: 4 independent LFOs (sub 0..3) with 6 shapes & target readout + sub 4 SWARM & GLIDE */
    float t = st->t;
    int sub = st->sub_idx;
    if (sub < 0) sub = 0;
    if (sub > 4) sub = 4;
    static const char *LFO_SH_NAMES[6] = { "SINE", "TRI", "SAW", "SQR", "RMP", "S&H" };
    int is_swarm = (sub == 4);
    int sh = 0;
    float dp = st->lfo_depth, rt = st->lfo_rate;
    uint32_t col = C_GREEN;
    if (sub == 0) { sh = st->lfo_wave;  dp = st->lfo_depth;  rt = st->lfo_rate;  col = C_GREEN; }
    else if (sub == 1) { sh = st->lfo2_wave; dp = st->lfo2_depth; rt = st->lfo2_rate; col = C_PURPLE; }
    else if (sub == 2) { sh = st->lfo3_wave; dp = st->lfo3_depth; rt = st->lfo3_rate; col = C_SKY; }
    else if (sub == 3) { sh = st->lfo4_wave; dp = st->lfo4_depth; rt = st->lfo4_rate; col = C_ORANGE; }
    else { sh = 0; dp = st->swarm; rt = st->swarm_rate; col = C_CYAN; }
    sh = sh % 6;
    if (sh < 0) sh += 6;

    char hdr[72];
    if (!is_swarm) {
        const char *tgt = st->lfo_tgt_name[0] ? st->lfo_tgt_name : "FLT1 CUT";
        snprintf(hdr, sizeof(hdr), "LFO %d  %s  %.1fHZ  %d%%  > %s", sub + 1, LFO_SH_NAMES[sh], rt, (int)(dp + 0.5f), tgt);
    } else {
        snprintf(hdr, sizeof(hdr), "SWARM %d%%  RATE %.1fHZ  GLIDE %d", (int)(st->swarm + 0.5f), st->swarm_rate * 0.05f, (int)(st->glide + 0.5f));
    }
    fb_text(fb, x0 + 8, y0 + 6, hdr, col, 1);

    int plot_w = is_swarm ? (int)(pw * 0.65f) : (int)(pw * 0.70f);
    float mid_y = y0 + ph * 0.56f;
    fb_rect(fb, x0 + 8, (int)mid_y, plot_w, 1, C_BORDER);

    float amp = 44.0f * (0.20f + 0.80f * clamp01(dp * 0.01f));
    float freq = is_swarm ? (1.0f + rt * 0.03f) : (1.0f + rt * 0.06f);
    float phase_spd = is_swarm ? (0.45f + rt * 0.045f) : (0.5f + freq * 0.35f);
    int voices = is_swarm ? 3 : 1;
    int n = 120;

    for (int vi = voices - 1; vi >= 0; vi--) {
        uint32_t vc = (vi == 0) ? col : (vi == 1 ? C_SKY : C_AMBER);
        float px = 0.0f, py = 0.0f;
        float vfreq = freq * (1.0f + vi * 0.14f);
        float vspd = phase_spd * (1.0f + vi * 0.22f);
        float vamp = amp * (1.0f - vi * 0.18f);
        for (int i = 0; i < n; i++) {
            float nx = (float)i / (float)(n - 1);
            float xx = x0 + 8 + nx * plot_w;
            float wv = eval_lfo_wave(sh, nx * 2.0f * vfreq + t * vspd + vi * 0.31f);
            float yy = mid_y - wv * vamp;
            if (vi == 0 && (i % 2 == 0)) {
                int y_top = (int)fminf(yy, mid_y), h_fill = (int)fabsf(yy - mid_y);
                if (h_fill > 0) fb_rect_blend(fb, (int)xx, y_top, 2, h_fill, col, 0.18f);
            }
            if (i > 0) fb_line(fb, px, py, xx, yy, vi == 0 ? 2.4f : 1.4f, vc, vi == 0 ? 1.0f : 0.62f);
            px = xx; py = yy;
        }
    }
    float u = fmodf(t * (0.28f + phase_spd * 0.15f), 1.0f);
    float dx = x0 + 8 + plot_w * u;
    float w_now = eval_lfo_wave(sh, u * 2.0f * freq + t * phase_spd);
    float dy = mid_y - w_now * amp;
    fb_glow(fb, dx, dy, 10.0f, col, 0.8f);
    fb_circle(fb, dx, dy, 3.2f, C_WHITE, 1.0f);

    if (!is_swarm) {
        /* Dedicated live animated Destination mini-visualizer! */
        int vx = x0 + plot_w + 18, vw = pw - (vx - x0) - 10;
        int vy = y0 + 24, vh = ph - 34;
        float vcx = vx + vw * 0.5f, vcy = vy + vh * 0.52f;
        float mod_v = w_now * clamp01(dp * 0.01f);
        int tgt_id = st->lfo_tgt_idx % 24;
        if (tgt_id < 0) tgt_id += 24;
        fb_rrect(fb, vx, vy, vw, vh, 4.0f, 0x050C18u, 1.0f);
        fb_rrect_border(fb, vx, vy, vw, vh, 4.0f, 1.0f, dim_c(col, 0.7f), 1.0f);
        fb_text_center(fb, (int)vcx, vy + 6, st->lfo_tgt_name[0] ? st->lfo_tgt_name : "DEST", col, 1);
        if (tgt_id == 0 || tgt_id == 1 || tgt_id == 7 || tgt_id == 19) {
            /* Filter cutoff / resonance sweep */
            float fx = vcx + mod_v * (vw * 0.28f);
            fb_line(fb, vx + 10, vcy + 20, fx - 6, vcy - 14 - fabsf(mod_v) * 8.0f, 2.0f, col, 1.0f);
            fb_line(fb, fx - 6, vcy - 14 - fabsf(mod_v) * 8.0f, vx + vw - 10, vcy + 20, 2.0f, col, 1.0f);
            fb_glow(fb, fx - 6, vcy - 14 - fabsf(mod_v) * 8.0f, 8.0f, col, 0.7f);
        } else if (tgt_id == 2 || tgt_id == 6 || tgt_id == 17) {
            /* Pitch / Detune / OSC2 wave wobble */
            for (int k = 0; k < 24; k++) {
                float kn = k / 23.0f;
                float py0 = vcy + sinf(kn * 6.283f * (1.8f + mod_v * 0.9f)) * 18.0f;
                float py1 = vcy + sinf(((k + 1) / 23.0f) * 6.283f * (1.8f + mod_v * 0.9f)) * 18.0f;
                fb_line(fb, vx + 10 + kn * (vw - 20), py0, vx + 10 + ((k + 1) / 23.0f) * (vw - 20), py1, 2.0f, col, 1.0f);
            }
        } else if (tgt_id == 4 || tgt_id == 15 || tgt_id == 23) {
            /* Pan / Spread / Width stereo orbit */
            float ox = vcx + mod_v * (vw * 0.34f);
            fb_line(fb, vx + 12, vcy, vx + vw - 12, vcy, 1.2f, C_BORDER, 1.0f);
            fb_glow(fb, ox, vcy, 12.0f, col, 0.75f);
            fb_circle(fb, ox, vcy, 5.0f, C_WHITE, 1.0f);
            fb_text(fb, vx + 8, vcy + 14, "L", C_SEC, 1);
            fb_text_right(fb, vx + vw - 8, vcy + 14, "R", C_SEC, 1);
        } else if (tgt_id == 5) {
            /* PW / WT morph bar */
            float pw_x = 0.5f + mod_v * 0.38f;
            int split = (int)((vx + 12) + pw_x * (vw - 24));
            fb_line(fb, vx + 12, vcy + 16, vx + 12, vcy - 16, 2.0f, col, 1.0f);
            fb_line(fb, vx + 12, vcy - 16, split, vcy - 16, 2.0f, col, 1.0f);
            fb_line(fb, split, vcy - 16, split, vcy + 16, 2.0f, C_WHITE, 1.0f);
            fb_line(fb, split, vcy + 16, vx + vw - 12, vcy + 16, 2.0f, col, 1.0f);
        } else if (tgt_id == 3 || tgt_id == 12 || tgt_id == 13) {
            /* Amp / Sub / Noise level meter */
            float bh = (0.5f + mod_v * 0.48f) * (vh - 34);
            fb_rrect(fb, (int)vcx - 14, (int)(vy + vh - 8 - bh), 28, (int)bh, 3.0f, col, 0.9f);
        } else {
            /* FX / Drive / Shimmer / Ring / FM pulsing rings */
            float rr = 10.0f + (0.5f + mod_v * 0.5f) * 20.0f;
            fb_glow(fb, vcx, vcy, rr + 8.0f, col, 0.5f);
            fb_ring(fb, vcx, vcy, rr, 2.2f, col, 0.95f);
            fb_ring(fb, vcx, vcy, rr * 0.55f, 1.5f, C_WHITE, 0.85f);
        }
    }

    if (is_swarm) {
        /* Dedicated live GLIDE (portamento) lane: shows instant step vs smooth slew */
        int gx0 = x0 + plot_w + 18;
        int gw = pw - (gx0 - x0) - 10;
        int gtop = y0 + 28, gbot = y0 + ph - 14;
        float gn = clamp01(st->glide / 85.0f);
        fb_rect(fb, gx0 - 6, y0 + 22, 1, ph - 30, C_BORDER);
        fb_text(fb, gx0, y0 + 23, "GLIDE", C_AMBER, 1);

        float hi_y = (float)(gtop + 20), lo_y = (float)(gbot - 8);
        float target_y = lo_y, px = 0.0f, py = 0.0f;
        float tau = 0.015f + gn * 0.42f;
        float cur_y = lo_y;
        int gn_pts = 48;
        for (int i = 0; i <= gn_pts; i++) {
            float nx = (float)i / (float)gn_pts;
            target_y = (nx < 0.25f || nx > 0.72f) ? lo_y : hi_y;
            float alpha = 1.0f - expf(-(1.0f / (float)gn_pts) / tau);
            cur_y += (target_y - cur_y) * alpha;
            float xx = gx0 + nx * gw;
            if (i > 0) fb_line(fb, px, py, xx, cur_y, 2.2f, C_AMBER, 0.96f);
            px = xx; py = cur_y;
        }
        float gu = fmodf(t * (0.95f - gn * 0.5f), 1.0f);
        float cy_dot = lo_y;
        for (int i = 0; i <= (int)(gu * gn_pts); i++) {
            float nx = (float)i / (float)gn_pts;
            float ty = (nx < 0.25f || nx > 0.72f) ? lo_y : hi_y;
            float alpha = 1.0f - expf(-(1.0f / (float)gn_pts) / tau);
            cy_dot += (ty - cy_dot) * alpha;
        }
        float dgx = gx0 + gu * gw;
        fb_glow(fb, dgx, cy_dot, 9.0f, C_AMBER, 0.8f);
        fb_circle(fb, dgx, cy_dot, 3.0f, C_WHITE, 1.0f);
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
        float bal = clamp01(st->osc_bal * 0.01f);
        float pwf = fmaxf(0.08f, fminf(0.92f, st->pw * 0.01f));
        float ratio2 = powf(2.0f, st->osc2_semi / 12.0f);
        float spr = clamp01(st->spread * 0.01f);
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
        if (sub == 1) {
            static const char *L2[4] = { "SUB", "WAVE", "NOISE", "RING" };
            static const char *SWN[3] = { "SQR", "SIN", "TRI" };
            lbl = L2[i];
            if (i == 0) { norm = clamp01(st->sub_lvl * 0.01f); snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->sub_lvl); }
            else if (i == 1) { norm = (st->sub_wave % 3 + 1) / 3.0f; snprintf(vtxt, sizeof(vtxt), "%s", SWN[st->sub_wave % 3]); }
            else if (i == 2) { norm = clamp01(st->noise_lvl * 0.01f); snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->noise_lvl); }
            else { norm = clamp01(st->ring_mod * 0.01f); snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->ring_mod); }
        } else {
            static const char *L3[4] = { "SYNC", "FM", "PAN", "DRIVE" };
            lbl = L3[i];
            if (i == 0) { norm = st->osc_sync ? 1.0f : 0.0f; col = st->osc_sync ? C_GREEN : 0x64748Bu; snprintf(vtxt, sizeof(vtxt), "%s", st->osc_sync ? "ON" : "OFF"); }
            else if (i == 1) { norm = clamp01(st->fm_amt * 0.01f); snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->fm_amt); }
            else if (i == 2) { norm = clamp01(st->uni_pan * 0.01f); snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->uni_pan); }
            else { norm = clamp01(st->drive * 0.01f); snprintf(vtxt, sizeof(vtxt), "%d%%", (int)st->drive); }
        }
        int active = norm > 0.02f;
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
        if ((int)(bw * norm) > 1) fb_rrect(fb, bx + 8, by + ch - 12, (int)(bw * norm), 5, 2.0f, ink, 1.0f);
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
        fb_text(fb, x0 + 10, y0 + 6, hdr, ac, 1);
        fb_text_right(fb, x0 + pw - 10, y0 + 6, SECTS[sec], scol, 1);

        /* Left Hero Chord Card */
        int hw = (int)(pw * 0.56f);
        fb_rrect(fb, x0 + 8, y0 + 24, hw, 84, 5.0f, 0x0A1322u, 1.0f);
        fb_rrect_border(fb, x0 + 8, y0 + 24, hw, 84, 5.0f, 1.4f, st->prog_style ? scol : C_BORDER, 1.0f);
        if (st->prog_style == 0) {
            fb_text(fb, x0 + 18, y0 + 44, "PROG OFF", C_SEC, 2);
            fb_text(fb, x0 + 18, y0 + 72, "CHOOSE STYLE FOR AUTO CHORDS", C_SKY, 1);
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

        /* Right Rolling 4-Bar Strip */
        int rx = x0 + hw + 14, rw = pw - hw - 22;
        fb_rrect(fb, rx, y0 + 24, rw, 84, 5.0f, 0x0A1322u, 1.0f);
        fb_rrect_border(fb, rx, y0 + 24, rw, 84, 5.0f, 1.0f, C_BORDER, 1.0f);
        int tot = st->prog_bars < 4 ? 4 : (st->prog_bars > 16 ? 16 : st->prog_bars);
        for (int i = 0; i < 4; i++) {
            int ry = y0 + 28 + i * 19;
            if (i == 0) fb_rrect(fb, rx + 2, ry, rw - 4, 17, 3.0f, dim_c(scol, 0.45f), 1.0f);
            char bnum[8];
            snprintf(bnum, sizeof(bnum), "%02d", ((st->prog_bar_idx + i) % tot) + 1);
            fb_text(fb, rx + 8, ry + 5, bnum, i == 0 ? C_WHITE : C_SEC, 1);
            fb_text(fb, rx + 28, ry + 5, st->prog_next_chords[i], i == 0 ? scol : C_SEC, 1);
        }

        /* Bottom 4..16 Pip Bar Progression Map with moving sub-step cursor */
        int gap = 3;
        int pip_w = (pw - 16 - (tot - 1) * gap) / tot;
        if (pip_w < 6) pip_w = 6;
        float bar_phase = fmodf(t * bpm_hz * 0.25f, 1.0f);
        for (int b = 0; b < tot; b++) {
            int px = x0 + 8 + b * (pip_w + gap);
            int cur = (b == (st->prog_bar_idx % tot));
            fb_rrect(fb, px, y0 + 116, pip_w, 16, 2.5f, cur ? scol : 0x162436u, 1.0f);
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
    } else {
        /* GLO 4/4: Live MIDI channel lanes + PAN MODE & LIM MODE cards */
        fb_text(fb, x0 + 12, y0 + 10, "MIDI ROUTING & MASTER BUS", ac, 1);
        for (int l = 0; l < 2; l++) {
            int ly = y0 + 44 + l * 42;
            uint32_t lc = l == 0 ? ac : C_AMBER;
            fb_text(fb, x0 + 12, ly - 10, l == 0 ? "SYNTH MIDI CH" : "DRUM MIDI CH", lc, 1);
            fb_text_right(fb, x0 + 12 + (int)(pw * 0.50f), ly - 10, st->k_val[l], C_WHITE, 1);
            fb_rrect(fb, x0 + 12, ly + 2, (int)(pw * 0.50f), 8, 3.0f, C_TRACK, 1.0f);
            float p = fmodf(t * (1.2f + l * 0.5f), 1.0f);
            float px = x0 + 16 + p * (pw * 0.46f);
            fb_glow(fb, px, ly + 6.0f, 10.0f, lc, 0.7f);
            fb_rrect(fb, (int)px - 8, ly + 2, 16, 8, 3.0f, C_WHITE, 1.0f);
        }
        int rx = x0 + (int)(pw * 0.58f), rw = (int)(pw * 0.39f);
        fb_rrect(fb, rx, y0 + 28, rw, 46, 5.0f, 0x070E1Bu, 1.0f);
        fb_rrect_border(fb, rx, y0 + 28, rw, 46, 5.0f, 1.2f, dim_c(C_PURPLE, 0.85f), 1.0f);
        fb_text_center(fb, rx + rw / 2, y0 + 35, "PAN MODE", C_PURPLE, 1);
        fb_text_center(fb, rx + rw / 2, y0 + 52, st->k_val[2], C_WHITE, 2);

        fb_rrect(fb, rx, y0 + 82, rw, 46, 5.0f, 0x070E1Bu, 1.0f);
        fb_rrect_border(fb, rx, y0 + 82, rw, 46, 5.0f, 1.2f, dim_c(C_GREEN, 0.85f), 1.0f);
        fb_text_center(fb, rx + rw / 2, y0 + 89, "LIMITER MODE", C_GREEN, 1);
        fb_text_center(fb, rx + rw / 2, y0 + 106, st->k_val[3], C_WHITE, 2);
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
        float norm = st->k_pct[i];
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
        if ((int)(bw * norm) > 1) fb_rrect(fb, bx + 8, by + ch - 12, (int)(bw * norm), 5, 2.0f, col, 1.0f);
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
    /* Dedicated 4-track Mixer matching hardware GROUP A-D order: SYNTH, ARP, PROG, DRUMS */
    const char *lbls[4] = { "SYNTH", "ARP", "PROG", "DRUMS" };
    const char *grps[4] = { "A", "B", "C", "D" };
    float vals[4] = { st->synth_lvl, st->arp_lvl, st->prog_lvl, st->drum_lvl };
    uint32_t cols[4] = { C_CYAN, C_ORANGE, C_PURPLE, C_GREEN };
    float pk = clamp01(st->peak);
    float np = clamp01(st->note_pulse);
    float dp = clamp01(st->drum_pulse);
    float react[4] = { np * 0.08f, np * 0.07f, pk * 0.06f, dp * 0.10f };

    fb_text(fb, x0 + 14, y0 + 9, "4-TRACK MIXER  (K5-8: DUCK)", C_CYAN, 1);
    draw_vu_meter(fb, x0 + pw - 146, y0 + 8, 92, 10, st->peak_l, st->peak_r, st->lim_gr);
    fb_text_right(fb, x0 + pw - 14, y0 + 9, st->playing ? "PLAY" : "IDLE", st->playing ? C_GREEN : C_SEC, 1);

    int row_h = (ph - 38) / 4;
    int bx = x0 + 98;
    int bw = pw - 156;
    for (int i = 0; i < 4; i++) {
        int ry = y0 + 30 + i * row_h;
        int by = ry + (row_h - 14) / 2;
        int muted = (st->mute_mask & (1 << i)) != 0;
        float lvl = clamp01(vals[i] / 100.0f);
        float live = muted ? 0.0f : clamp01(lvl * (0.94f + react[i]));
        fb_rrect(fb, x0 + 12, by, 18, 14, 3.0f, muted ? 0x7F1D1Du : dim_c(cols[i], 0.35f), 1.0f);
        fb_rrect_border(fb, x0 + 12, by, 18, 14, 3.0f, 1.0f, muted ? 0xEF4444u : cols[i], 0.95f);
        fb_text_center(fb, x0 + 21, by + 3, grps[i], muted ? 0xFCA5A5u : C_WHITE, 1);
        fb_text(fb, x0 + 36, by + 3, lbls[i], muted ? C_SEC : C_WHITE, 1);
        fb_rrect(fb, bx, by, bw, 14, 3.0f, C_TRACK, 1.0f);
        int fw = (int)(live * bw);
        if (fw > 2) {
            fb_rrect(fb, bx + 1, by + 1, fw - 2, 12, 2.5f, cols[i], 0.85f);
        }
        int cap_x = bx + (int)(lvl * (bw - 3));
        fb_rect(fb, cap_x, by + 1, 2, 12, muted ? 0x64748Bu : C_WHITE);
        char pct[16];
        if (muted) snprintf(pct, sizeof(pct), "MUTE");
        else snprintf(pct, sizeof(pct), "%d%%", (int)(vals[i] + 0.5f));
        fb_text_right(fb, x0 + pw - 14, by + 3, pct, muted ? 0xF87171u : C_WHITE, 1);
    }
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
    /* Simple OG 128-slot Bank X selector (X000..X127) — NO Save/Revert clutter! */
    float t = st->t;
    int slot = ((st->save_slot % 128) + 128) % 128;
    int used = st->bank_x_used[slot];
    char hdr[56];
    snprintf(hdr, sizeof(hdr), "SAVE TO BANK X%03d  %s", slot, used ? "[OVERWRITES]" : "[EMPTY]");
    fb_text(fb, x0 + 12, y0 + 8, hdr, used ? C_AMBER : C_GREEN, 1);
    fb_text_right(fb, x0 + pw - 12, y0 + 8, "PRESS SAVE / PUSH", C_SEC, 1);

    /* Compact 16x8 = 128-slot Bank X overview matrix */
    int cols = 16, rows = 8;
    int cell_w = (pw - 24 - (cols - 1) * 3) / cols;
    int cell_h = (ph - 48 - (rows - 1) * 2) / rows;
    int ox = x0 + 12, oy = y0 + 26;
    float pulse = 0.65f + 0.35f * sinf(t * 5.2f);
    for (int i = 0; i < 128; i++) {
        int c = i % cols, r = i / cols;
        int sx = ox + c * (cell_w + 3), sy = oy + r * (cell_h + 2);
        int sel = (i == slot);
        int u = st->bank_x_used[i];
        uint32_t bg = sel ? C_AMBER : (u ? 0x15803Du : 0x0A1322u);
        fb_rrect(fb, sx, sy, cell_w, cell_h, 2.0f, bg, sel ? (0.8f + 0.2f * pulse) : 1.0f);
        if (sel) fb_rrect_border(fb, sx - 1, sy - 1, cell_w + 2, cell_h + 2, 2.0f, 1.2f, C_WHITE, 1.0f);
    }
    fb_text_center(fb, x0 + pw / 2, y0 + ph - 14, "288 ROM PRESETS  |  128 BANK X USER SLOTS", C_SEC, 1);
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
            uint32_t scol = LOCK_COLS[idx];
            /* Empty slots stay completely UNFILLED (hollow border only)! */
            if (used) {
                uint32_t bg = dim_c(scol, mode == 2 ? 0.25f : (in_cur_ch ? 0.65f : 0.42f));
                fb_rrect(fb, sx, sy, cw, ch - 3, 3.0f, bg, 1.0f);
            }
            uint32_t brd = in_cur_ch ? C_CYAN : (is_sel ? C_WHITE : (used ? scol : 0x1E293Bu));
            fb_rrect_border(fb, sx, sy, cw, ch - 3, 3.0f, (is_sel || in_cur_ch) ? 1.8f : 1.0f, brd, 1.0f);
            char lbl[16];
            snprintf(lbl, sizeof(lbl), "L%02d", idx + 1);
            fb_text_center(fb, sx + cw / 2, sy + ((ch - 3) / 2) - 3, lbl, used ? C_WHITE : 0x334155u, 1);
        }
    }
    char ftr[64];
    if (st->chain_active) snprintf(ftr, sizeof(ftr), "CHAIN RUNNING  |  STOP: CANCEL  |  LOCK: EXIT");
    else if (mode == 3) snprintf(ftr, sizeof(ftr), "TAP PADS TO CHAIN  |  STOP: CANCEL  |  LOCK: EXIT");
    else snprintf(ftr, sizeof(ftr), "MODE: %s  |  4:CHAIN  |  LOCK: EXIT", MODE_NM[mode]);
    fb_text_center(fb, x0 + pw / 2, y0 + ph - 12, ftr, mcol, 1);
}

/* ==================== CUTE ANIMATED STARFISH DRUMMER & SIDEKICK (SEQ) ==================== */

static void draw_drumstick(uint32_t *fb, float x0, float y0, float x1, float y1, float hit) {
    /* Clean tilted wooden drumstick with crisp cream tip & soft hit arc */
    if (hit > 0.14f) {
        fb_line(fb, x1 - 4.0f, y1 - 12.0f, x1, y1, 2.2f, 0xFEF08Au, hit * 0.42f);
        fb_ring(fb, x1, y1 + 1.0f, 3.5f + (1.0f - hit) * 9.0f, 1.2f, 0xFEF9C3u, hit * 0.72f);
    }
    fb_line(fb, x0, y0, x1, y1, 3.0f, 0x78350Fu, 0.92f);
    fb_line(fb, x0, y0, x1, y1, 2.0f, 0xFDE68Au, 1.0f);
    fb_circle(fb, x1, y1, 2.7f, 0xFEF9C3u, 1.0f);
}

static void draw_starfish_band(uint32_t *fb, const StarfishGfxState *st, int x0, int y0, int pw, int ph) {
    float t = st->t;
    float d_bd = clamp01(st->drum_hits[0]); /* Kick */
    float d_sd = clamp01(st->drum_hits[1]); /* Snare */
    float d_ch = clamp01(st->drum_hits[2]); /* Closed Hat */
    float d_oh = clamp01(st->drum_hits[3]); /* Open Hat / Crash */
    float d_lt = clamp01(st->drum_hits[4]); /* Low Tom */
    float d_ht = clamp01(st->drum_hits[5]); /* High Tom */
    float d_cp = clamp01(st->drum_hits[6]); /* Clap / Bongo */
    float d_rs = clamp01(st->drum_hits[7]); /* Rimshot / Cowbell */

    int floor_y = y0 + ph - 24;
    /* Cozy underwater reef stage backdrop */
    fb_vgrad(fb, x0 + 2, y0 + 2, pw - 4, floor_y - y0 - 2, 0x051026u, 0x09243Cu);
    /* Warm overhead spotlights (gently brighten with Kick / Snare, zero harsh strobe) */
    float spot_l = 0.14f + d_bd * 0.14f + d_sd * 0.10f;
    float spot_r = 0.12f + d_cp * 0.14f + d_ch * 0.08f;
    fb_tri(fb, x0 + 148, y0 + 2, x0 + 52, floor_y, x0 + 260, floor_y, 0xFBBF24u, spot_l);
    fb_tri(fb, x0 + 345, y0 + 2, x0 + 276, floor_y, x0 + 428, floor_y, 0x22D3EEu, spot_r);
    /* Subtle rising reef bubbles */
    for (int i = 0; i < 8; i++) {
        float bx = x0 + 24.0f + ((i * 59) % (pw - 48)) + sinf(t * 1.1f + i) * 5.0f;
        float by = floor_y - 8.0f - fmodf(t * (10.0f + (i % 3) * 4.0f) + i * 19.0f, (float)(ph - 44));
        fb_ring(fb, bx, by, 2.0f + (i % 3), 0.9f, 0x7DD3FCu, 0.25f);
    }
    /* Stage wooden plank floor */
    fb_vgrad(fb, x0 + 2, floor_y, pw - 4, (y0 + ph - 2) - floor_y, 0x2A1A14u, 0x160D0Au);
    fb_rect(fb, x0 + 2, floor_y, pw - 4, 2, 0x5C3A24u);

    /* Drumkit target coordinates */
    float kdx = x0 + 150.0f, kdy = floor_y - 25.0f;
    float snx = x0 + 90.0f,  sny = floor_y - 25.0f + d_sd * 3.0f;
    float htx = x0 + 122.0f, hty = y0 + 79.0f + d_ht * 3.0f;
    float ltx_d = x0 + 178.0f, lty_d = y0 + 80.0f + d_lt * 3.0f;
    float cyx = x0 + 220.0f, cyy = y0 + 49.0f + d_oh * 3.5f;
    float hhx = x0 + 266.0f, hhy = y0 + 76.0f;
    float bgx = x0 + 344.0f, bgy = floor_y - 19.0f + d_cp * 2.5f;
    float rbx = x0 + 414.0f, rby = y0 + 75.0f + d_rs * 3.0f;

    /* Floating joyful music notes when playing */
    if (st->playing || d_bd > 0.15f || d_sd > 0.15f || d_cp > 0.15f) {
        float ny1 = y0 + 26.0f - fmodf(t * 14.0f, 18.0f);
        float nx1 = x0 + 190.0f + sinf(t * 3.0f) * 6.0f;
        fb_circle(fb, nx1, ny1, 2.3f, 0xFDE68Au, 0.72f);
        fb_line(fb, nx1 + 2.0f, ny1, nx1 + 2.0f, ny1 - 9.0f, 1.4f, 0xFDE68Au, 0.72f);
        fb_line(fb, nx1 + 2.0f, ny1 - 9.0f, nx1 + 6.5f, ny1 - 7.0f, 1.4f, 0xFDE68Au, 0.72f);

        float ny2 = y0 + 34.0f - fmodf(t * 11.0f + 9.0f, 18.0f);
        float nx2 = x0 + 382.0f + cosf(t * 2.8f) * 5.0f;
        fb_circle(fb, nx2, ny2, 2.1f, 0x67E8F9u, 0.70f);
        fb_line(fb, nx2 + 1.8f, ny2, nx2 + 1.8f, ny2 - 8.0f, 1.3f, 0x67E8F9u, 0.70f);
    }

    /* ===== STARFISH DRUMMER (LEFT-CENTER, behind the kit) ===== */
    float bob = st->playing ? sinf(t * 6.4f) * 2.2f : sinf(t * 2.2f) * 1.2f;
    float sf_tilt = st->playing ? sinf(t * 3.2f) * 0.08f : 0.0f;
    float sq_x = 1.0f + d_bd * 0.10f - d_oh * 0.04f;
    float sq_y = 1.0f - d_bd * 0.08f + d_oh * 0.05f;
    float sfx = x0 + 150.0f;
    float sfy = y0 + 49.0f + bob - d_bd * 3.2f + d_sd * 1.4f;

    /* Starfish cozy rounded back legs, top plush crown & cute side flipper stubs */
    fb_ell_rot(fb, sfx - 13.0f, sfy + 21.0f, 10.0f, 5.2f, 0.95f, 0xC2410Cu, 1.0f);
    fb_ell_rot(fb, sfx + 13.0f, sfy + 21.0f, 10.0f, 5.2f, -0.95f, 0xC2410Cu, 1.0f);
    fb_ell_rot(fb, sfx, sfy - 20.0f, 10.0f * sq_x, 15.0f * sq_y, sf_tilt, 0xC2410Cu, 1.0f);
    fb_ell_rot(fb, sfx, sfy - 19.0f, 7.8f * sq_x, 12.5f * sq_y, sf_tilt, 0xFB923Cu, 1.0f);

    float l_flap = -0.35f + d_sd * 0.55f + d_ht * 0.42f + (st->playing ? sinf(t * 10.0f) * 0.10f : 0.0f);
    float r_flap = 0.35f - d_oh * 0.58f - d_lt * 0.42f - (st->playing ? sinf(t * 10.0f + 1.1f) * 0.10f : 0.0f);
    fb_ell_rot(fb, sfx - 21.0f, sfy + 2.0f + d_sd * 3.0f, 10.5f, 6.2f, l_flap, 0xC2410Cu, 1.0f);
    fb_ell_rot(fb, sfx - 20.0f, sfy + 2.0f + d_sd * 3.0f, 8.6f, 4.6f, l_flap, 0xFB923Cu, 1.0f);
    fb_ell_rot(fb, sfx + 21.0f, sfy + 2.0f + d_lt * 3.0f - d_oh * 2.5f, 10.5f, 6.2f, r_flap, 0xC2410Cu, 1.0f);
    fb_ell_rot(fb, sfx + 20.0f, sfy + 2.0f + d_lt * 3.0f - d_oh * 2.5f, 8.6f, 4.6f, r_flap, 0xFB923Cu, 1.0f);

    /* Starfish torso + rosy shading (with subtle squash-and-stretch!) */
    fb_ellipse(fb, sfx, sfy + 1.0f, 21.0f * sq_x, 20.0f * sq_y, 0xC2410Cu, 1.0f);
    fb_ellipse(fb, sfx, sfy, 18.6f * sq_x, 17.8f * sq_y, 0xFB923Cu, 1.0f);
    fb_circle(fb, sfx - 4.0f, sfy - 5.5f, 8.5f, 0xFDBA74u, 0.55f);
    /* Rocker headband */
    fb_rrect(fb, (int)sfx - 16, (int)sfy - 16, 32, 6, 3.0f, 0xEF4444u, 1.0f);
    fb_rrect(fb, (int)sfx - 14, (int)sfy - 15, 28, 2, 1.0f, 0xFCA5A5u, 0.9f);
    /* Eyes (happy squint on big kick/crash!), cheeks & open smile */
    if (d_bd > 0.65f || d_oh > 0.60f) {
        fb_arc(fb, sfx - 6.8f, sfy - 2.5f, 3.2f, 1.5f, -150.0f, 120.0f, 0x0F172Au, 1.0f, NULL, NULL);
        fb_arc(fb, sfx + 6.8f, sfy - 2.5f, 3.2f, 1.5f, -150.0f, 120.0f, 0x0F172Au, 1.0f, NULL, NULL);
    } else {
        fb_circle(fb, sfx - 6.8f, sfy - 3.5f, 3.5f, 0x0F172Au, 1.0f);
        fb_circle(fb, sfx + 6.8f, sfy - 3.5f, 3.5f, 0x0F172Au, 1.0f);
        fb_circle(fb, sfx - 5.8f, sfy - 4.7f, 1.2f, C_WHITE, 1.0f);
        fb_circle(fb, sfx + 7.8f, sfy - 4.7f, 1.2f, C_WHITE, 1.0f);
    }
    fb_circle(fb, sfx - 11.5f, sfy + 2.0f, 2.8f, 0xF43F5Eu, 0.55f);
    fb_circle(fb, sfx + 11.5f, sfy + 2.0f, 2.8f, 0xF43F5Eu, 0.55f);
    fb_arc(fb, sfx, sfy + 1.8f, 6.0f, 2.0f, 18.0f, 144.0f, 0x450A0Au, 1.0f, NULL, NULL);

    /* ===== CUTE SIDEKICK PERCUSSIONIST (RIGHT-CENTER, behind Bongos) ===== */
    float sbob = st->playing ? sinf(t * 6.4f + 1.4f) * 2.2f : sinf(t * 2.6f + 1.0f) * 1.2f;
    float s_sqx = 1.0f + d_cp * 0.09f;
    float s_sqy = 1.0f - d_cp * 0.07f;
    float bx = x0 + 344.0f;
    float by = y0 + 57.0f + sbob - d_cp * 3.0f - d_ch * 1.8f;
    /* Headphones arc + earcups */
    fb_arc(fb, bx, by - 4.0f, 20.0f, 3.0f, -180.0f, 180.0f, 0xFB923Cu, 1.0f, NULL, NULL);
    fb_rrect(fb, (int)bx - 24, (int)by - 7, 7, 13, 3.0f, 0xF97316u, 1.0f);
    fb_rrect(fb, (int)bx + 17, (int)by - 7, 7, 13, 3.0f, 0xF97316u, 1.0f);
    /* Cute round teal buddy body + simple side flipper stubs */
    float sl_f = -0.30f + d_ch * 0.50f + d_cp * 0.45f;
    float sr_f = 0.30f - d_rs * 0.55f - d_cp * 0.45f;
    fb_ell_rot(fb, bx - 19.0f, by + 3.0f + d_cp * 2.8f, 9.0f, 5.4f, sl_f, 0x0F766Eu, 1.0f);
    fb_ell_rot(fb, bx - 18.0f, by + 3.0f + d_cp * 2.8f, 7.2f, 4.0f, sl_f, 0x2DD4BFu, 1.0f);
    fb_ell_rot(fb, bx + 19.0f, by + 3.0f + d_cp * 2.8f, 9.0f, 5.4f, sr_f, 0x0F766Eu, 1.0f);
    fb_ell_rot(fb, bx + 18.0f, by + 3.0f + d_cp * 2.8f, 7.2f, 4.0f, sr_f, 0x2DD4BFu, 1.0f);
    fb_ell_rot(fb, bx - 11.0f, by + 19.0f, 8.5f, 4.8f, 0.2f, 0x0F766Eu, 1.0f);
    fb_ell_rot(fb, bx + 11.0f, by + 19.0f, 8.5f, 4.8f, -0.2f, 0x0F766Eu, 1.0f);
    fb_ellipse(fb, bx, by + 2.0f, 18.5f * s_sqx, 17.8f * s_sqy, 0x0F766Eu, 1.0f);
    fb_ellipse(fb, bx, by + 1.0f, 16.5f * s_sqx, 15.8f * s_sqy, 0x2DD4BFu, 1.0f);
    fb_circle(fb, bx - 4.0f, by - 4.8f, 7.2f, 0x99F6E4u, 0.50f);
    /* Sidekick sparkly eyes, cheeks & grin */
    if (d_cp > 0.65f) {
        fb_arc(fb, bx - 5.8f, by - 2.0f, 2.8f, 1.4f, -150.0f, 120.0f, 0x0F172Au, 1.0f, NULL, NULL);
        fb_arc(fb, bx + 5.8f, by - 2.0f, 2.8f, 1.4f, -150.0f, 120.0f, 0x0F172Au, 1.0f, NULL, NULL);
    } else {
        fb_circle(fb, bx - 5.8f, by - 2.8f, 3.1f, 0x0F172Au, 1.0f);
        fb_circle(fb, bx + 5.8f, by - 2.8f, 3.1f, 0x0F172Au, 1.0f);
        fb_circle(fb, bx - 4.8f, by - 4.0f, 1.1f, C_WHITE, 1.0f);
        fb_circle(fb, bx + 6.8f, by - 4.0f, 1.1f, C_WHITE, 1.0f);
    }
    fb_circle(fb, bx - 10.0f, by + 2.0f, 2.4f, 0xFB7185u, 0.58f);
    fb_circle(fb, bx + 10.0f, by + 2.0f, 2.4f, 0xFB7185u, 0.58f);
    fb_arc(fb, bx, by + 1.5f, 5.0f, 1.8f, 20.0f, 140.0f, 0x064E3Bu, 1.0f, NULL, NULL);

    /* ===== DRUMSET IN FRONT OF STARFISH ===== */
    /* Crash / Open Hat Cymbal (OH = d[3]) */
    fb_line(fb, cyx, cyy, cyx, (float)floor_y + 2.0f, 2.0f, 0xCBD5E1u, 0.9f);
    fb_line(fb, cyx, floor_y + 2.0f, cyx - 9.0f, floor_y + 9.0f, 1.8f, 0x94A3B8u, 0.9f);
    fb_line(fb, cyx, floor_y + 2.0f, cyx + 9.0f, floor_y + 9.0f, 1.8f, 0x94A3B8u, 0.9f);
    if (d_oh > 0.08f) fb_glow(fb, cyx, cyy, 26.0f, 0xFACC15u, d_oh * 0.45f);
    fb_ell_rot(fb, cyx, cyy, 24.0f, 5.2f, -0.14f + sinf(t * 28.0f) * d_oh * 0.18f, lerp_col(0xCA8A04u, 0xFEF08Au, d_oh), 1.0f);
    fb_circle(fb, cyx, cyy - 1.5f, 3.0f, 0xFEF9C3u, 1.0f);

    /* High Tom (HT = d[5]) & Low Tom (LT = d[4]) mounted above kick */
    fb_rrect(fb, (int)htx - 16, (int)hty - 6, 32, 17, 4.0f, lerp_col(0x7C3AEDu, 0xC4B5FDu, d_ht * 0.5f), 1.0f);
    fb_ellipse(fb, htx, hty - 5.0f, 16.0f, 5.0f, lerp_col(0xE2E8F0u, 0xFEF08Au, d_ht), 1.0f);
    if (d_ht > 0.12f) fb_ring(fb, htx, hty - 5.0f, 8.0f + (1.0f - d_ht) * 14.0f, 1.3f, 0xC4B5FDu, d_ht * 0.85f);
    fb_rrect(fb, (int)ltx_d - 17, (int)lty_d - 6, 34, 18, 4.0f, lerp_col(0x0284C7u, 0x7DD3FCu, d_lt * 0.5f), 1.0f);
    fb_ellipse(fb, ltx_d, lty_d - 5.0f, 17.0f, 5.2f, lerp_col(0xE2E8F0u, 0xA5F3FCu, d_lt), 1.0f);
    if (d_lt > 0.12f) fb_ring(fb, ltx_d, lty_d - 5.0f, 8.0f + (1.0f - d_lt) * 14.0f, 1.3f, 0x7DD3FCu, d_lt * 0.85f);

    /* Big Kick Drum (BD = d[0]) */
    float kr = 22.0f + d_bd * 3.8f;
    if (d_bd > 0.08f) fb_glow(fb, kdx, kdy, kr + 16.0f, 0xFB923Cu, d_bd * 0.42f);
    fb_circle(fb, kdx, kdy, kr + 3.0f, 0xB91C1Cu, 1.0f);
    fb_circle(fb, kdx, kdy, kr, lerp_col(0xF8FAFCu, 0xFEF3C7u, d_bd * 0.7f), 1.0f);
    fb_ring(fb, kdx, kdy, kr - 3.2f, 1.5f, 0xCBD5E1u, 0.85f);
    for (int i = 0; i < 5; i++) {
        float ang = -1.57f + i * 1.2566f;
        fb_ell_rot(fb, kdx + cosf(ang) * 5.2f, kdy + sinf(ang) * 5.2f, 4.8f, 2.2f, ang, lerp_col(0xEA580Cu, 0xFACC15u, d_bd), 0.92f);
    }
    fb_circle(fb, kdx, kdy, 3.6f, 0xFBBF24u, 1.0f);
    fb_line(fb, kdx - 19.0f, kdy + 13.0f, kdx - 27.0f, floor_y + 1.0f, 2.2f, 0x94A3B8u, 1.0f);
    fb_line(fb, kdx + 19.0f, kdy + 13.0f, kdx + 27.0f, floor_y + 1.0f, 2.2f, 0x94A3B8u, 1.0f);

    /* Snare Drum (SD = d[1]) on left silver stand */
    fb_line(fb, snx, sny + 10.0f, snx, floor_y + 1.0f, 2.0f, 0xCBD5E1u, 0.9f);
    fb_line(fb, snx, floor_y - 1.0f, snx - 9.0f, floor_y + 2.0f, 1.8f, 0x94A3B8u, 0.9f);
    fb_line(fb, snx, floor_y - 1.0f, snx + 9.0f, floor_y + 2.0f, 1.8f, 0x94A3B8u, 0.9f);
    if (d_sd > 0.08f) fb_glow(fb, snx, sny, 22.0f, 0xF8FAFCu, d_sd * 0.42f);
    fb_rrect(fb, (int)snx - 20, (int)sny - 4, 40, 14, 3.0f, 0x64748Bu, 1.0f);
    fb_rrect(fb, (int)snx - 18, (int)sny - 2, 36, 10, 2.0f, 0xE2E8F0u, 0.35f);
    fb_ellipse(fb, snx, sny - 4.0f, 20.0f, 5.5f, lerp_col(0xF8FAFCu, 0xFDE047u, d_sd * 0.8f), 1.0f);
    if (d_sd > 0.12f) fb_ring(fb, snx, sny - 4.0f, 10.0f + (1.0f - d_sd) * 18.0f, 1.4f, 0xFEF08Au, d_sd * 0.85f);

    /* Shared Closed Hi-Hat (CH = d[2]) */
    fb_line(fb, hhx, hhy - 6.0f, hhx, floor_y + 8.0f, 2.0f, 0xCBD5E1u, 0.9f);
    fb_line(fb, hhx, floor_y + 5.0f, hhx - 8.0f, floor_y + 12.0f, 1.7f, 0x94A3B8u, 0.9f);
    fb_line(fb, hhx, floor_y + 5.0f, hhx + 8.0f, floor_y + 12.0f, 1.7f, 0x94A3B8u, 0.9f);
    float lift = d_ch * 4.5f;
    if (d_ch > 0.08f) fb_glow(fb, hhx, hhy, 18.0f, 0x38BDF8u, d_ch * 0.38f);
    fb_ellipse(fb, hhx, hhy + 2.5f, 16.0f, 4.0f, 0xA16207u, 1.0f);
    fb_ellipse(fb, hhx, hhy - 1.5f - lift, 16.0f, 4.0f, lerp_col(0xEAB308u, 0xFEF9C3u, d_ch), 1.0f);

    /* Mini Bongo/Clap Stand in front of Sidekick (CP = d[6]) */
    fb_line(fb, bgx, bgy + 8.0f, bgx, floor_y + 8.0f, 2.0f, 0xCBD5E1u, 0.9f);
    fb_rrect(fb, (int)bgx - 24, (int)bgy - 4, 21, 14, 4.0f, 0x9D174Du, 1.0f);
    fb_rrect(fb, (int)bgx + 3, (int)bgy - 5, 22, 16, 4.0f, 0xBE185Du, 1.0f);
    fb_ellipse(fb, bgx - 13.5f, bgy - 4.0f, 10.5f, 3.6f, lerp_col(0xFDE68Au, 0xF472B6u, d_cp), 1.0f);
    fb_ellipse(fb, bgx + 14.0f, bgy - 5.0f, 11.0f, 3.8f, lerp_col(0xFDE68Au, 0xF472B6u, d_cp), 1.0f);
    if (d_cp > 0.12f) {
        fb_ring(fb, bgx - 13.5f, bgy - 4.0f, 6.0f + (1.0f - d_cp) * 12.0f, 1.3f, 0xF472B6u, d_cp * 0.85f);
        fb_ring(fb, bgx + 14.0f, bgy - 5.0f, 6.0f + (1.0f - d_cp) * 12.0f, 1.3f, 0xF472B6u, d_cp * 0.85f);
    }

    /* Rimshot / Cowbell on right stand (RS = d[7]) */
    fb_line(fb, rbx, rby + 8.0f, rbx, floor_y + 8.0f, 2.0f, 0xCBD5E1u, 0.9f);
    fb_line(fb, rbx, floor_y + 5.0f, rbx - 8.0f, floor_y + 12.0f, 1.7f, 0x94A3B8u, 0.9f);
    fb_line(fb, rbx, floor_y + 5.0f, rbx + 8.0f, floor_y + 12.0f, 1.7f, 0x94A3B8u, 0.9f);
    if (d_rs > 0.10f) fb_glow(fb, rbx, rby, 18.0f, 0x22D3EEu, d_rs * 0.45f);
    fb_tri(fb, rbx - 10.0f, rby + 10.0f, rbx - 5.0f, rby - 9.0f, rbx + 5.0f, rby - 9.0f, lerp_col(0x0E7490u, 0x67E8F9u, d_rs), 1.0f);
    fb_tri(fb, rbx - 10.0f, rby + 10.0f, rbx + 5.0f, rby - 9.0f, rbx + 10.0f, rby + 10.0f, lerp_col(0x0891B2u, 0xA5F3FCu, d_rs), 1.0f);
    if (d_rs > 0.12f) fb_ring(fb, rbx, rby, 10.0f + (1.0f - d_rs) * 14.0f, 1.4f, 0xA5F3FCu, d_rs * 0.85f);

    /* ===== CRISP FLICKING DRUMSTICKS (NO UGLY 2-BONE ELBOWS!) ===== */
    float idle_w = st->playing ? sinf(t * 12.8f) * 3.5f : sinf(t * 3.0f) * 1.5f;

    /* Starfish LEFT stick -> Snare / High Tom */
    if (d_ht > d_sd && d_ht > 0.08f) {
        draw_drumstick(fb, sfx - 26.0f, sfy + 3.0f, htx - 1.0f, (hty - 16.0f) + d_ht * 12.0f, d_ht);
    } else {
        draw_drumstick(fb, sfx - 26.0f, sfy + 3.0f, snx + 2.0f, (sny - 18.0f + idle_w) + d_sd * 14.0f, d_sd);
    }
    /* Starfish RIGHT stick -> Low Tom / Crash */
    if (d_oh > d_lt && d_oh > 0.08f) {
        draw_drumstick(fb, sfx + 26.0f, sfy + 1.0f, cyx - 4.0f, (cyy - 16.0f) + d_oh * 15.0f, d_oh);
    } else {
        draw_drumstick(fb, sfx + 26.0f, sfy + 3.0f, ltx_d + 1.0f, (lty_d - 16.0f - idle_w) + d_lt * 12.0f, d_lt);
    }
    /* Sidekick LEFT stick -> Closed Hat / Left Bongo */
    if (d_ch > 0.08f && d_ch >= d_cp) {
        draw_drumstick(fb, bx - 22.0f, by + 3.0f, hhx + 4.0f, (hhy - 13.0f) + d_ch * 12.0f, d_ch);
    } else {
        draw_drumstick(fb, bx - 22.0f, by + 3.0f, bgx - 13.0f, (bgy - 16.0f + idle_w * 0.6f) + d_cp * 12.0f, d_cp);
    }
    /* Sidekick RIGHT stick -> Cowbell / Right Bongo */
    if (d_rs > 0.08f && d_rs >= d_cp) {
        draw_drumstick(fb, bx + 22.0f, by + 3.0f, rbx - 4.0f, (rby - 12.0f) + d_rs * 11.0f, d_rs);
    } else {
        draw_drumstick(fb, bx + 22.0f, by + 3.0f, bgx + 14.0f, (bgy - 16.0f - idle_w * 0.6f) + d_cp * 12.0f, d_cp);
    }

    /* ===== BIG, UNMISTAKABLE SELECTED DRUM VOICE BADGE (TOP-LEFT) ===== */
    int sv = st->sel_drum & 7;
    uint32_t sel_c = DRUM_COLS[sv];
    char big_lbl[16];
    snprintf(big_lbl, sizeof(big_lbl), "%d %s", sv + 1, st->drum_names[sv]);
    fb_glow(fb, x0 + 58.0f, y0 + 21.0f, 34.0f, sel_c, 0.35f);
    fb_rrect(fb, x0 + 7, y0 + 6, 102, 28, 5.0f, dim_c(sel_c, 0.42f), 0.96f);
    fb_rrect_border(fb, x0 + 7, y0 + 6, 102, 28, 5.0f, 2.0f, sel_c, 1.0f);
    fb_rrect_border(fb, x0 + 9, y0 + 8, 98, 24, 4.0f, 1.0f, C_WHITE, 0.35f);
    fb_text_center(fb, x0 + 58, y0 + 13, big_lbl, C_WHITE, 2);
    fb_text_right(fb, x0 + pw - 10, y0 + 10, "HOLD REC: CLR ALL", 0x94A3B8u, 1);

    /* Drum activity indicator pills along bottom plank (BD..RS) */
    static const char *const DN[8] = { "BD", "SD", "CH", "OH", "LT", "HT", "CP", "RS" };
    for (int v = 0; v < 8; v++) {
        float lv = clamp01(st->drum_hits[v]);
        int dx = x0 + 24 + v * 54;
        uint32_t vc = DRUM_COLS[v];
        int is_sel = (v == sv);
        fb_rrect(fb, dx, y0 + ph - 19, 44, 13, 3.0f, lv > 0.12f ? lerp_col(dim_c(vc, 0.35f), vc, lv) : (is_sel ? dim_c(vc, 0.45f) : 0x091322u), 1.0f);
        fb_rrect_border(fb, dx, y0 + ph - 19, 44, 13, 3.0f, is_sel ? 1.8f : 1.0f, is_sel ? C_WHITE : dim_c(vc, 0.6f), 0.95f);
        fb_text_center(fb, dx + 22, y0 + ph - 16, DN[v], lv > 0.45f ? 0x040812u : C_WHITE, 1);
    }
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
        case 0: { /* SAND DUNES */
            fb_vgrad(fb, sx, sy, sw, sh, dim_c(c2, 0.35f), lerp_col(c1, c0, 0.35f));
            float r = 24.0f + pk * 16.0f + sinf(t * 1.6f) * 3.0f;
            fb_glow(fb, cx, sy + 52.0f, r + 42.0f, c0, 0.55f);
            fb_circle(fb, cx, sy + 52.0f, r, c3, 0.95f);
            for (int l = 0; l < 3; l++) {
                float base = sy + 82.0f + l * 24.0f;
                float spd = (l == 1 ? -1.1f : 0.7f + l * 0.5f);
                uint32_t dcol = lerp_col(c1, c2, 0.25f + l * 0.32f);
                for (int px = sx; px < sx + sw; px += 2) {
                    int si = ((px - sx) / 2) & 127;
                    float wy = base + sinf(px * (0.014f + l * 0.007f) + t * spd) * (14.0f + l * 3.0f) * fminf(1.6f, energy) - fabsf(st->scope[si]) * 18.0f;
                    int iy = (int)fmaxf((float)(sy + 40), fminf((float)(sy + sh - 2), wy));
                    fb_rect(fb, px, iy, 2, sy + sh - iy, dcol);
                    fb_rect(fb, px, iy, 2, 2, l == 2 ? c3 : c0);
                }
            }
            for (int i = 0; i < 12 + (int)(chaos * 18); i++) {
                float px = sx + fmodf(i * 41.0f + t * (28.0f + chaos * 40.0f), (float)(sw - 4));
                float py = sy + 14.0f + fmodf(i * 29.0f + sinf(t + i) * 14.0f + 200.0f, (float)(sh - 24));
                fb_circle(fb, px, py, 1.4f, c3, 0.75f);
            }
            break;
        }
        case 1: { /* KOI POND: anatomical Nishikigoi + notched lily pads + lotus bloom + caustics */
            fb_vgrad(fb, sx, sy, sw, sh, 0x021A1Eu, 0x04353Au);
            /* Subtle shimmering water caustics */
            for (int c = 0; c < 4; c++) {
                float bx = sx + 60.0f + c * 110.0f + sinf(t * 0.7f + c) * 24.0f;
                float by = sy + 42.0f + cosf(t * 0.6f + c * 1.3f) * 24.0f;
                fb_glow(fb, bx, by, 38.0f, 0x14B8A6u, 0.14f);
            }
            for (int r = 0; r < 5; r++) {
                float phs = fmodf(t * 0.34f + r * 0.2f, 1.0f);
                float rx = sx + 68.0f + ((r * 137) % (sw - 136));
                float ry = sy + 28.0f + ((r * 73) % (sh - 56));
                fb_ring(fb, rx, ry, 5.0f + phs * 42.0f, 1.1f, c0, (1.0f - phs) * 0.55f);
            }
            /* 3 anatomical swimming koi fish */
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
            /* Foreground notched lily pads with veins + blooming pink lotus */
            static const float LX[3] = { 62.0f, 408.0f, 344.0f };
            static const float LY[3] = { 34.0f, 118.0f, 28.0f };
            static const float LR[3] = { 21.0f, 24.0f, 17.0f };
            for (int p = 0; p < 3; p++) {
                float px = sx + LX[p] + sinf(t * 0.45f + p) * 3.5f;
                float py = sy + LY[p] + cosf(t * 0.35f + p) * 2.0f;
                float r = LR[p];
                fb_circle(fb, px + 3, py + 4, r, 0x010D10u, 0.45f);
                fb_circle(fb, px, py, r, 0x0F766Eu, 0.95f);
                fb_circle(fb, px, py, r * 0.78f, 0x10B981u, 0.48f);
                /* V-notch cutout */
                float na = p * 2.1f + 0.5f;
                fb_tri(fb, px, py,
                       px + cosf(na - 0.25f) * (r + 2), py + sinf(na - 0.25f) * (r + 2),
                       px + cosf(na + 0.25f) * (r + 2), py + sinf(na + 0.25f) * (r + 2), 0x032A2Eu, 1.0f);
                for (int v = 0; v < 5; v++) {
                    float va = na + 1.0f + v * 0.9f;
                    fb_line(fb, px, py, px + cosf(va) * r * 0.85f, py + sinf(va) * r * 0.85f, 1.0f, 0x6EE7B7u, 0.45f);
                }
                if (p == 0) {
                    /* Blooming pink lotus flower */
                    for (int k = 0; k < 6; k++) {
                        float ka = t * 0.25f + k * 1.0472f;
                        fb_ell_rot(fb, px + cosf(ka) * 6.5f, py + sinf(ka) * 6.5f, 6.0f, 3.0f, ka, 0xFB7185u, 0.92f);
                    }
                    fb_circle(fb, px, py, 3.5f, 0xFDE047u, 1.0f);
                }
            }
            break;
        }
        case 2: { /* BLADE RUNNER */
            fb_vgrad(fb, sx, sy, sw, sh, 0x0B041Fu, 0x2A0A3Eu);
            float hz = sy + 86.0f;
            fb_glow(fb, cx, hz - 12.0f, 64.0f, c1, 0.55f);
            fb_circle(fb, cx, hz - 12.0f, 34.0f, c2, 0.95f);
            for (int s = 0; s < 5; s++) fb_rect(fb, (int)(cx - 38), (int)(hz - 16 + s * 6), 76, 2, 0x16052Eu);
            for (int b = 0; b < 18; b++) {
                int bw = 22 + (b * 13) % 18, bh = 22 + (b * 29 + (b % 3) * 19) % 52, bx = sx + b * 26;
                fb_rect(fb, bx, (int)hz - bh, bw, bh, 0x050210u);
                if (b % 2 == 0) fb_rect(fb, bx + 4, (int)hz - bh + 6, 4, 2, c0);
                if (b % 3 == 0) fb_rect(fb, bx + bw - 8, (int)hz - bh + 12, 5, 2, c1);
            }
            float off = fmodf(t * (2.4f + energy), 1.0f);
            for (int g = 0; g < 8; g++) {
                float u = (g + off) / 8.0f, yy = hz + u * u * (sy + sh - hz);
                fb_rect(fb, sx, (int)yy, sw, 1, lerp_col(c1, c0, u));
            }
            for (int lx = -6; lx <= 6; lx++) fb_line(fb, cx + lx * 14.0f, hz, cx + lx * 82.0f, (float)(sy + sh), 1.2f, c0, 0.85f);
            for (int r = 0; r < 14 + (int)(chaos * 14); r++) {
                float rx = sx + fmodf(r * 37.0f + t * 40.0f, (float)sw);
                float ry = sy + fmodf(r * 53.0f + t * 240.0f, (float)sh);
                fb_line(fb, rx, ry, rx - 3.0f, ry + 11.0f, 1.0f, c3, 0.55f);
            }
            break;
        }
        case 3: { /* VOLCANO */
            fb_vgrad(fb, sx, sy, sw, sh, 0x160303u, 0x4A0C08u);
            fb_glow(fb, cx, sy + 72.0f, 74.0f + pk * 34.0f, c0, 0.65f);
            for (int yy = sy + 64; yy < sy + sh; yy++) {
                float u = (float)(yy - (sy + 64)) / (float)(sh - 64);
                int hw = (int)(26 + u * 195);
                fb_rect(fb, (int)cx - hw, yy, hw * 2, 1, 0x180808u);
                if (u > 0.05f) {
                    int lw = 3 + (int)(sinf(yy * 0.14f - t * 4.5f) * 3.0f);
                    fb_rect(fb, (int)cx - (int)(u * 32) - lw / 2, yy, lw, 1, lerp_col(c3, c1, u));
                    fb_rect(fb, (int)cx + (int)(u * 46) - lw / 2, yy, lw, 1, lerp_col(c0, c1, u));
                }
            }
            fb_ellipse(fb, cx, sy + 64.0f, 28.0f, 7.0f, c3, 0.95f);
            for (int e = 0; e < 20 + (int)(chaos * 18); e++) {
                float phs = fmodf(t * (0.45f + (e % 7) * 0.08f) + e * 0.19f, 1.0f);
                float ex = cx + sinf(t * 2.5f + e * 1.7f) * (20.0f + phs * 95.0f);
                float ey = sy + 64.0f - phs * 68.0f;
                if (ey > sy + 2) fb_circle(fb, ex, ey, 2.2f * (1.0f - phs) + 0.8f, e % 2 ? c3 : c0, 1.0f - phs * 0.6f);
            }
            break;
        }
        case 4: { /* SPACE TRIP */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010108u, 0x0C0728u);
            fb_glow(fb, cx + 88.0f, sy + 52.0f, 48.0f, c1, 0.42f);
            fb_circle(fb, cx + 88.0f, sy + 52.0f, 22.0f, c0, 0.95f);
            fb_line(fb, cx + 48.0f, sy + 62.0f, cx + 128.0f, sy + 42.0f, 3.0f, c3, 0.8f);
            for (int i = 0; i < 32 + (int)(chaos * 20); i++) {
                float ang = i * 2.39996f;
                float z = fmodf(i * 0.09f + t * (0.4f + energy * 0.35f), 1.0f);
                float d = z * z * 230.0f, d0 = fmaxf(0.0f, z - 0.06f) * fmaxf(0.0f, z - 0.06f) * 230.0f;
                float x0 = cx + cosf(ang) * d0, y0 = cy + sinf(ang) * d0 * 0.55f;
                float x1 = cx + cosf(ang) * d,  y1 = cy + sinf(ang) * d * 0.55f;
                if (x1 > sx + 2 && x1 < sx + sw - 2 && y1 > sy + 2 && y1 < sy + sh - 2)
                    fb_line(fb, x0, y0, x1, y1, 1.0f + z * 1.4f, (i % 3 == 0) ? c2 : c3, 0.35f + z * 0.65f);
            }
            break;
        }
        case 5: { /* AURORA SKY */
            fb_vgrad(fb, sx, sy, sw, sh, 0x020814u, 0x06202Bu);
            for (int s = 0; s < 24; s++) {
                fb_circle(fb, (float)(sx + (s * 71) % sw), (float)(sy + 6 + (s * 37) % 68), 1.1f, c3, 0.5f + 0.5f * sinf(t * 2.0f + s));
            }
            for (int px = sx; px < sx + sw; px += 4) {
                float u = (float)(px - sx) / (float)sw;
                float w1 = sinf(u * 9.0f + t * 0.9f) * 18.0f + cosf(u * 15.0f - t * 0.6f) * 9.0f;
                float top = sy + 18.0f + w1 * 0.6f;
                float ht = 52.0f + sinf(u * 12.0f + t * 1.3f) * 18.0f + pk * 24.0f;
                fb_rect_blend(fb, px, (int)fmaxf((float)sy, top), 3, (int)ht, lerp_col(c0, c2, 0.5f + 0.5f * sinf(u * 6.0f + t * 0.5f)), 0.42f);
            }
            for (int px = sx; px < sx + sw; px += 2) {
                float h = 28.0f + fabsf(sinf(px * 0.015f)) * 28.0f + fabsf(cosf(px * 0.032f)) * 12.0f;
                fb_rect(fb, px, sy + sh - (int)h, 2, (int)h, 0x040A16u);
            }
            break;
        }
        case 6: { /* BIOLUM DEEP */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010918u, 0x032236u);
            for (int j = 0; j < 3; j++) {
                float jx = sx + 100.0f + j * 130.0f + sinf(t * (0.6f + j * 0.15f) + j) * 26.0f;
                float jy = sy + 56.0f + sinf(t * (1.2f + j * 0.2f) + j * 1.8f) * 18.0f;
                uint32_t jc = j == 0 ? c0 : (j == 1 ? c1 : c2);
                float bell = 18.0f + (j == 1 ? 6.0f : 0.0f) + pk * 6.0f;
                fb_glow(fb, jx, jy, bell * 2.1f, jc, 0.42f);
                fb_ellipse(fb, jx, jy, bell, bell * 0.72f, jc, 0.85f);
                for (int tn = -2; tn <= 2; tn++) {
                    float tx0 = jx + tn * (bell * 0.3f), ty0 = jy + bell * 0.4f;
                    for (int sg = 1; sg <= 5; sg++) {
                        float tx1 = tx0 + sinf(t * 3.0f + sg * 0.9f + tn + j) * 6.0f, ty1 = ty0 + 10.0f;
                        fb_line(fb, tx0, ty0, tx1, ty1, 1.3f, jc, 0.78f - sg * 0.12f);
                        tx0 = tx1; ty0 = ty1;
                    }
                }
            }
            for (int b = 0; b < 14; b++) {
                fb_ring(fb, sx + ((b * 61) % sw), sy + sh - fmodf(t * (18.0f + (b % 5) * 6.0f) + b * 23.0f, (float)sh), 1.8f + (b % 3), 1.0f, c3, 0.6f);
            }
            break;
        }
        case 7: { /* ZEN LOTUS */
            fb_vgrad(fb, sx, sy, sw, sh, 0x160918u, 0x071F26u);
            int petals = 8 + (int)(chaos * 4);
            fb_glow(fb, cx, cy, 72.0f + pk * 26.0f, c0, 0.45f);
            for (int layer = 2; layer >= 0; layer--) {
                uint32_t pc = layer == 2 ? c2 : (layer == 1 ? c0 : c1);
                float r = 24.0f + layer * 18.0f + pk * 12.0f;
                float rot = t * (layer % 2 ? -0.45f : 0.35f);
                for (int p = 0; p < petals; p++) {
                    float a = rot + p * (6.28318f / petals);
                    fb_ell_rot(fb, cx + cosf(a) * r, cy + sinf(a) * r * 0.85f, 12.0f - layer * 1.5f, 6.0f, a, pc, 0.84f);
                }
            }
            fb_circle(fb, cx, cy, 11.0f + pk * 6.0f, c3, 1.0f);
            break;
        }
        case 8: { /* NEON STORM (smooth glowing stormclouds & drifting rain, zero harsh strobe) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x05091Au, 0x181434u);
            for (int c = 0; c < 6; c++) {
                float clx = sx + 48.0f + c * 78.0f + sinf(t * 0.4f + c) * 12.0f;
                fb_ellipse(fb, clx, sy + 20.0f, 52.0f, 18.0f, 0x1E293Bu, 0.9f);
                fb_glow(fb, clx, sy + 36.0f, 34.0f + glow * 26.0f, c % 2 ? c0 : c2, 0.12f + glow * 0.18f);
            }
            float bx = cx + sinf(t * 0.38f) * 85.0f, by = sy + 22.0f;
            fb_glow(fb, bx, sy + 72.0f, 48.0f + glow * 28.0f, c0, 0.18f + glow * 0.25f);
            for (int sg = 0; sg < 8; sg++) {
                float nx = bx + sinf(t * 1.4f + sg * 1.9f) * 14.0f, ny = by + 16.0f;
                fb_line(fb, bx, by, nx, ny, 2.4f, c2, 0.35f + glow * 0.35f);
                fb_line(fb, bx, by, nx, ny, 1.0f, c3, 0.45f + glow * 0.35f);
                bx = nx; by = ny;
            }
            for (int r = 0; r < 24; r++) {
                float rx = sx + fmodf(r * 23.0f + t * 52.0f, (float)sw), ry = sy + fmodf(r * 41.0f + t * 220.0f, (float)sh);
                fb_line(fb, rx, ry, rx - 4.0f, ry + 13.0f, 1.1f, c0, 0.55f);
            }
            break;
        }
        case 9: { /* SUMI-E INK */
            fb_vgrad(fb, sx, sy, sw, sh, 0x14171Eu, 0x262B36u);
            fb_glow(fb, sx + sw * 0.72f, sy + 44.0f, 44.0f, c1, 0.48f);
            fb_circle(fb, sx + sw * 0.72f, sy + 44.0f, 22.0f, c1, 0.92f);
            for (int l = 0; l < 3; l++) {
                float by = sy + 88.0f + l * 22.0f;
                uint32_t mcol = l == 0 ? 0x334155u : (l == 1 ? 0x1E293Bu : 0x0B0F17u);
                for (int px = sx; px < sx + sw; px += 2) {
                    int iy = (int)(by + sinf(px * (0.011f + l * 0.005f) + l * 1.9f + t * 0.12f) * 20.0f);
                    fb_rect(fb, px, iy, 2, sy + sh - iy, mcol);
                }
            }
            for (int p = 0; p < 12; p++) {
                fb_ell_rot(fb, sx + fmodf(p * 47.0f + t * 26.0f, (float)sw), sy + fmodf(p * 31.0f + t * 14.0f + sinf(t * 2.0f + p) * 10.0f, (float)sh), 3.6f, 1.8f, t + p, p % 3 == 0 ? c1 : c0, 0.85f);
            }
            break;
        }
        case 10: { /* BLACK HOLE */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010104u, 0x140602u);
            fb_glow(fb, cx, cy, 78.0f + pk * 26.0f, c0, 0.55f);
            for (int i = 0; i < 6; i++) {
                fb_ell_rot(fb, cx, cy, 52.0f + i * 16.0f, 11.0f + i * 3.0f, -0.18f + sinf(t * 0.5f) * 0.06f, lerp_col(c3, c2, i / 5.0f), 0.72f - i * 0.09f);
            }
            fb_ring(fb, cx, cy, 34.0f, 3.0f, c3, 0.9f);
            fb_circle(fb, cx, cy, 31.0f, 0x010102u, 1.0f);
            for (int i = 0; i < 20; i++) {
                float a = t * (0.9f + (i % 4) * 0.25f) + i * 0.9f;
                float r = 42.0f + fmodf(i * 17.0f - t * 24.0f + 200.0f, 95.0f);
                fb_circle(fb, cx + cosf(a) * r, cy + sinf(a) * r * 0.28f, 1.8f, c3, 0.9f);
            }
            break;
        }
        case 11: { /* DIGITAL RAIN */
            fb_clear(fb, 0x010703u);
            for (int col = 0; col < 32; col++) {
                float cx0 = sx + 8.0f + col * 14.5f;
                float spd = 55.0f + (col * 29) % 85;
                float head = sy + fmodf(t * spd + col * 37.0f, (float)(sh + 90)) - 20.0f;
                for (int k = 0; k < 10; k++) {
                    float py = head - k * 8.0f;
                    if (py >= sy && py < sy + sh - 4) {
                        uint32_t mc = k == 0 ? c3 : lerp_col(c0, c1, k / 10.0f);
                        fb_rrect(fb, (int)cx0, (int)py, 6, 5, 1.0f, mc, 1.0f - k * 0.09f);
                    }
                }
            }
            break;
        }
        case 12: { /* SAKURA WIND */
            fb_vgrad(fb, sx, sy, sw, sh, 0x1A081Au, 0x4A1332u);
            fb_glow(fb, sx + sw * 0.76f, sy + 46.0f, 46.0f, c3, 0.55f);
            fb_circle(fb, sx + sw * 0.76f, sy + 46.0f, 24.0f, c3, 0.95f);
            fb_line(fb, sx, sy + 18.0f, sx + 170.0f, sy + 52.0f, 5.0f, 0x1F0C18u, 1.0f);
            fb_line(fb, sx + 92.0f, sy + 36.0f, sx + 210.0f, sy + 18.0f, 3.0f, 0x1F0C18u, 1.0f);
            for (int p = 0; p < 24; p++) {
                float px = sx + fmodf(p * 39.0f + t * (34.0f + (p % 4) * 10.0f), (float)sw);
                float py = sy + fmodf(p * 27.0f + t * (16.0f + (p % 3) * 6.0f) + sinf(t * 2.5f + p) * 14.0f, (float)sh);
                fb_ell_rot(fb, px, py, 4.6f, 2.5f, t * 2.2f + p, p % 3 == 0 ? c3 : c0, 0.9f);
            }
            break;
        }
        case 13: { /* GIZA LASER */
            fb_vgrad(fb, sx, sy, sw, sh, 0x0A0418u, 0x2E0A48u);
            float hz = sy + 96.0f;
            fb_glow(fb, cx, sy + 52.0f, 52.0f, c3, 0.45f);
            fb_circle(fb, cx, sy + 52.0f, 22.0f, c3, 0.9f);
            fb_tri(fb, cx - 90, hz, cx - 15, sy + 28, cx + 60, hz, 0x1E0D36u, 1.0f);
            fb_tri(fb, cx - 15, sy + 28, cx + 60, hz, cx + 10, hz, 0x0E051Eu, 0.9f);
            fb_tri(fb, cx + 18, hz, cx + 98, sy + 42, cx + 178, hz, 0x1E0D36u, 1.0f);
            float lx = cx + sinf(t * 1.9f) * 170.0f;
            fb_line(fb, cx - 15, sy + 28, lx, (float)(sy + sh), 2.2f, c1, 0.9f);
            fb_line(fb, cx + 98, sy + 42, cx - (lx - cx), (float)(sy + sh), 2.0f, c0, 0.85f);
            for (int g = 0; g < 6; g++) {
                float u = (g + fmodf(t * 2.0f, 1.0f)) / 6.0f;
                fb_rect(fb, sx, (int)(hz + u * u * (sy + sh - hz)), sw, 1, c0);
            }
            break;
        }
        case 14: { /* MIDNIGHT TIDE */
            fb_vgrad(fb, sx, sy, sw, sh, 0x020818u, 0x072448u);
            fb_glow(fb, cx, sy + 36.0f, 44.0f, c3, 0.55f);
            fb_circle(fb, cx, sy + 36.0f, 18.0f, c3, 0.95f);
            for (int w = 0; w < 5; w++) {
                float by = sy + 64.0f + w * 18.0f;
                uint32_t wc = lerp_col(c1, c2, w / 4.0f);
                for (int px = sx; px < sx + sw; px += 3) {
                    float yy = by + sinf(px * (0.018f + w * 0.004f) + t * (1.2f + w * 0.45f)) * (6.0f + w * 2.5f + pk * 8.0f);
                    fb_rect(fb, px, (int)yy, 3, sy + sh - (int)yy, wc);
                    if (fabsf((float)px - cx) < 28.0f + w * 10.0f) fb_rect(fb, px, (int)yy, 3, 2, c3);
                }
            }
            break;
        }
        case 15: { /* CLUB LASERS */
            fb_vgrad(fb, sx, sy, sw, sh, 0x03020Au, 0x160524u);
            for (int i = 0; i < 8; i++) {
                float ox = sx + 30.0f + i * 60.0f;
                float a = 1.57f + sinf(t * (1.6f + i * 0.25f) + i) * 0.95f;
                uint32_t lc = i % 3 == 0 ? c0 : (i % 3 == 1 ? c1 : c2);
                fb_line(fb, ox, (float)sy, ox + cosf(a) * 260.0f, (float)(sy + sh), 2.8f + pk * 3.0f, lc, 0.72f);
                fb_line(fb, ox, (float)sy, ox + cosf(a) * 260.0f, (float)(sy + sh), 1.0f, c3, 0.9f);
            }
            fb_glow(fb, cx, sy + 72.0f, 36.0f + pk * 48.0f, c3, 0.42f + pk * 0.4f);
            break;
        }
        case 16: { /* HYPNO TUNNEL */
            fb_clear(fb, 0x02010Au);
            for (int r = 0; r < 10; r++) {
                float z = fmodf(r / 10.0f + t * (0.45f + energy * 0.25f), 1.0f);
                float rad = 10.0f + z * z * 220.0f;
                float rot = t * 0.6f + r * 0.2f;
                uint32_t rc = lerp_col(c0, c2, z);
                float px0 = 0, py0 = 0;
                for (int k = 0; k <= 8; k++) {
                    float a = rot + k * (6.28318f / 8.0f);
                    float xx = cx + cosf(a) * rad, yy = cy + sinf(a) * rad * 0.65f;
                    if (k > 0) fb_line(fb, px0, py0, xx, yy, 1.4f + z * 2.0f, rc, 0.35f + z * 0.65f);
                    px0 = xx; py0 = yy;
                }
            }
            break;
        }
        case 17: { /* FIREFLY GROVE */
            fb_vgrad(fb, sx, sy, sw, sh, 0x020A06u, 0x0A2414u);
            for (int tr = 0; tr < 9; tr++) {
                int tx = sx + 22 + tr * 54;
                fb_tri(fb, tx - 22, sy + sh, tx, sy + 32 + (tr % 3) * 18, tx + 22, sy + sh, 0x031109u, 1.0f);
            }
            for (int f = 0; f < 22; f++) {
                float fx = sx + fmodf(f * 43.0f + sinf(t * (0.8f + (f % 4) * 0.2f) + f) * 32.0f + 480.0f, (float)sw);
                float fy = sy + 18.0f + fmodf(f * 29.0f + cosf(t * 0.9f + f * 1.3f) * 24.0f + 240.0f, (float)(sh - 30));
                float pulse = 0.45f + 0.55f * sinf(t * (3.0f + (f % 5) * 0.7f) + f);
                fb_glow(fb, fx, fy, 11.0f + pulse * 6.0f, c0, 0.55f * pulse);
                fb_circle(fb, fx, fy, 2.0f, c3, 0.95f);
            }
            break;
        }
        case 18: { /* HELIX LAB (3D rotating perspective DNA with energy particles & pulsing rungs!) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010912u, 0x06242Du);
            float tilt = sinf(t * 0.55f) * 0.22f;
            float amp = 36.0f + pk * 9.0f + b_low * 7.0f;
            float twist_spd = 2.6f + chaos * 1.8f + b_mid * 1.2f;
            /* Soft glowing atmospheric nebula behind helix */
            fb_glow(fb, cx, cy, 88.0f + pk * 20.0f, c0, 0.18f + pk * 0.12f);
            /* Ambient rising bio-particles */
            for (int p = 0; p < 18; p++) {
                float pxf = sx + fmodf((float)(p * 47) + t * (10.0f + (p % 4) * 5.0f), (float)sw);
                float pyf = sy + fmodf((float)(p * 31) - t * (12.0f + (p % 3) * 7.0f) + 400.0f, (float)sh);
                fb_circle(fb, pxf, pyf, 1.3f + (p % 2) * 0.9f, (p & 1) ? c0 : c1, 0.45f + b_hi * 0.35f);
            }
            /* Back strand pass first for true 3D depth sorting, then front */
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
                /* Connecting base-pair rung pulsing with mids */
                uint32_t rung_c = lerp_col(c0, c1, 0.5f + 0.5f * sinf(a + t));
                fb_line(fb, xx, y1, xx, y2, 1.6f + b_mid * 1.4f, rung_c, 0.45f + 0.42f * fabsf(z));
                /* Connecting glowing ribbon backbone */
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
        case 19: { /* SPIRAL GALAXY */
            fb_vgrad(fb, sx, sy, sw, sh, 0x010106u, 0x10082Au);
            fb_glow(fb, cx, cy, 48.0f + pk * 20.0f, c3, 0.55f);
            for (int arm = 0; arm < 3; arm++) {
                for (int i = 0; i < 28; i++) {
                    float d = i * 5.6f;
                    float a = arm * 2.094f + i * 0.21f + t * 0.45f;
                    float sxp = cx + cosf(a) * d, syp = cy + sinf(a) * d * 0.48f;
                    fb_circle(fb, sxp, syp, 1.4f + (i % 3) * 0.7f, arm == 0 ? c0 : (arm == 1 ? c1 : c2), 0.9f - i * 0.025f);
                }
            }
            break;
        }
        case 20: { /* SOLAR FLARE */
            fb_vgrad(fb, sx, sy, sw, sh, 0x140402u, 0x3A0E04u);
            fb_glow(fb, cx, cy, 88.0f + pk * 28.0f, c0, 0.65f);
            for (int l = 0; l < 6; l++) {
                float a = t * 0.4f + l * 1.047f;
                float r = 46.0f + sinf(t * 2.2f + l) * 10.0f + pk * 14.0f;
                fb_arc(fb, cx + cosf(a) * 34.0f, cy + sinf(a) * 34.0f, r * 0.48f, 2.2f, a * 57.3f - 80.0f, 160.0f, c2, 0.75f, NULL, NULL);
            }
            fb_circle(fb, cx, cy, 42.0f + pk * 6.0f, c0, 1.0f);
            fb_circle(fb, cx, cy, 34.0f, c2, 0.5f);
            break;
        }
        case 21: { /* PCB PULSE */
            fb_clear(fb, 0x02120Bu);
            for (int i = 0; i < 8; i++) {
                int y = sy + 16 + i * 18;
                fb_rect(fb, sx, y, sw, 1, 0x064E3Bu);
                float px = sx + fmodf(t * (70.0f + (i % 4) * 32.0f) + i * 71.0f, (float)sw);
                fb_glow(fb, px, (float)y, 9.0f, c0, 0.75f);
                fb_rrect(fb, (int)px - 8, y - 2, 16, 5, 2.0f, c3, 1.0f);
                fb_circle(fb, sx + 40 + ((i * 83) % (sw - 80)), (float)y, 4.0f, c1, 0.9f);
            }
            break;
        }
        case 22: { /* ARCTIC PRISM */
            fb_vgrad(fb, sx, sy, sw, sh, 0x04122Au, 0x0E3A64u);
            fb_tri(fb, sx + 40, sy + sh, sx + 120, sy + 42, sx + 210, sy + sh, c0, 0.45f);
            fb_tri(fb, sx + 140, sy + sh, sx + 240, sy + 24, sx + 340, sy + sh, c1, 0.55f);
            fb_tri(fb, sx + 260, sy + sh, sx + 365, sy + 54, sx + 440, sy + sh, c3, 0.42f);
            for (int s = 0; s < 24; s++) {
                float sxp = sx + fmodf(s * 37.0f + sinf(t + s) * 18.0f + 480.0f, (float)sw);
                float syp = sy + fmodf(s * 23.0f + t * (28.0f + (s % 4) * 9.0f), (float)sh);
                fb_circle(fb, sxp, syp, 1.6f, c3, 0.9f);
            }
            break;
        }
        case 23: { /* VHS SUNSET */
            fb_vgrad(fb, sx, sy, sw, sh, 0x200836u, 0x7C2D52u);
            fb_glow(fb, cx, cy, 74.0f, c0, 0.55f);
            fb_circle(fb, cx, cy, 46.0f, c1, 0.98f);
            for (int k = 0; k < 7; k++) fb_rect(fb, (int)(cx - 50), (int)(cy + k * 7), 100, 2 + k / 2, 0x2E0B38u);
            float gl = fmodf(t * 58.0f, (float)sh);
            fb_rect_blend(fb, sx, sy + (int)gl, sw, 6, c3, 0.25f);
            break;
        }
        case 24: { /* ZEN RAINDROPS */
            fb_vgrad(fb, sx, sy, sw, sh, 0x020612u, 0x081A32u);
            for (int r = 0; r < 9; r++) {
                float phs = fmodf(t * (0.45f + (r % 3) * 0.12f) + r * 0.14f, 1.0f);
                float rx = sx + 48.0f + ((r * 119) % (sw - 96));
                float ry = sy + 24.0f + ((r * 67) % (sh - 48));
                fb_ring(fb, rx, ry, 4.0f + phs * 62.0f, 1.6f, r % 2 ? c0 : c1, (1.0f - phs) * 0.85f);
                fb_ring(fb, rx, ry, 4.0f + phs * 36.0f, 1.0f, c3, (1.0f - phs) * 0.55f);
            }
            break;
        }
        case 25: { /* SONAR SWEEP */
            fb_clear(fb, 0x011007u);
            for (int k = 1; k <= 4; k++) fb_ring(fb, cx, cy, k * 17.5f, 1.1f, c1, 0.5f);
            fb_rect(fb, sx, (int)cy, sw, 1, dim_c(c1, 0.5f));
            fb_rect(fb, (int)cx, sy, 1, sh, dim_c(c1, 0.5f));
            float a = t * 1.9f;
            fb_line(fb, cx, cy, cx + cosf(a) * 76.0f, cy + sinf(a) * 76.0f, 2.4f, c0, 0.96f);
            for (int b = 0; b < 5; b++) {
                float ba = b * 1.25f + 0.4f, br = 24.0f + b * 11.0f;
                float bx = cx + cosf(ba) * br, by = cy + sinf(ba) * br;
                float d = fmodf(a - ba + 6.28318f * 10.0f, 6.28318f);
                if (d < 2.2f) {
                    fb_glow(fb, bx, by, 10.0f, c0, 1.0f - d / 2.2f);
                    fb_circle(fb, bx, by, 2.6f, c3, 1.0f - d / 2.2f);
                }
            }
            break;
        }
        case 26: { /* NEON EQ (24-bar spectrum analyzer) */
            fb_vgrad(fb, sx, sy, sw, sh, 0x030510u, 0x0D0A24u);
            int bw = (sw - 24) / 24;
            for (int i = 0; i < 24; i++) {
                int si = (i * 5) & 127;
                float h = 14.0f + fabsf(st->scope[si]) * 95.0f + (0.5f + 0.5f * sinf(t * (3.5f + i * 0.4f) + i)) * (48.0f + pk * 55.0f);
                if (h > sh - 20) h = (float)(sh - 20);
                int bx = sx + 12 + i * bw, by = sy + sh - 8 - (int)h;
                uint32_t bc = lerp_col(c0, i > 16 ? c2 : c1, i / 23.0f);
                fb_rrect(fb, bx, by, bw - 3, (int)h, 2.0f, bc, 0.96f);
                fb_rect(fb, bx, by - 4, bw - 3, 2, c3);
            }
            break;
        }
        case 27: { /* SKY LANTERNS */
            fb_vgrad(fb, sx, sy, sw, sh, 0x0B0614u, 0x2B1018u);
            for (int l = 0; l < 14; l++) {
                float lx = sx + 26.0f + fmodf(l * 39.0f + sinf(t * 0.5f + l) * 18.0f + 480.0f, (float)(sw - 52));
                float ly = sy + sh - fmodf(t * (14.0f + (l % 4) * 5.0f) + l * 29.0f, (float)(sh + 24));
                float s = 6.0f + (l % 3) * 3.0f;
                fb_glow(fb, lx, ly, s * 2.8f, c0, 0.48f);
                fb_rrect(fb, (int)(lx - s * 0.6f), (int)(ly - s * 0.8f), (int)(s * 1.2f), (int)(s * 1.6f), 2.5f, c1, 0.95f);
                fb_circle(fb, lx, ly + s * 0.4f, s * 0.35f, c3, 1.0f);
            }
            break;
        }
        case 28: { /* METEOR SHOWER */
            fb_vgrad(fb, sx, sy, sw, sh, 0x020412u, 0x0B1538u);
            for (int s = 0; s < 28; s++) fb_circle(fb, (float)(sx + (s * 59) % sw), (float)(sy + (s * 31) % sh), 1.0f, c3, 0.55f);
            for (int m = 0; m < 6; m++) {
                float phs = fmodf(t * (0.45f + (m % 3) * 0.16f) + m * 0.21f, 1.0f);
                float hx = sx + 40.0f + m * 74.0f + phs * 160.0f, hy = sy - 10.0f + phs * (sh + 20.0f);
                fb_line(fb, hx - 44.0f, hy - 28.0f, hx, hy, 2.6f, m % 2 ? c0 : c1, 0.85f);
                fb_glow(fb, hx, hy, 10.0f, c3, 0.8f);
                fb_circle(fb, hx, hy, 2.8f, c3, 1.0f);
            }
            break;
        }
        default: { /* LIGHT PRISM (kit 29) */
            fb_clear(fb, 0x03050Bu);
            fb_line(fb, sx, cy + 8.0f, cx - 26.0f, cy - 2.0f, 3.0f, c0, 0.95f);
            static const uint32_t RCOL[6] = { 0xEF4444u, 0xF97316u, 0xFACC15u, 0x22C55Eu, 0x38BDF8u, 0xA855F7u };
            for (int r = 0; r < 6; r++) {
                float spread_y = -48.0f + r * 19.0f + sinf(t * 1.4f + r) * 4.0f;
                fb_line(fb, cx + 18.0f, cy - 2.0f + (r - 2.5f) * 3.0f, (float)(sx + sw), cy + spread_y, 3.4f, RCOL[r], 0.88f);
            }
            fb_tri(fb, cx - 42, cy + 40, cx, cy - 44, cx + 42, cy + 40, 0x0C1524u, 0.85f);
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

/* ==================== PUBLIC C ABI ==================== */

int mp_gfx_version(void) { return 13; }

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

    uint32_t th_ac = theme_accent_col(st);
    uint32_t th_bg = theme_bg_tint(st);
    uint32_t th_bd = theme_border_col(st);
    fb_clear(fb, th_bg);
    uint32_t accent = st->mixer_open ? C_CYAN : ((st->page == PG_HOME || st->page == PG_GLO) ? th_ac : PAGE_COLS[st->page >= 0 && st->page < 12 ? st->page : 0]);
    draw_top_tabs(fb, 0, st->page);

    char hdr[32], bpm[16];
    static const char *PG_NM[12] = { "HOME", "FX", "SEL", "ENV", "LFO", "EDIT", "GLO", "ARP", "SEQ", "SAVE", "LOCK", "REC" };
    if (st->mixer_open) {
        snprintf(hdr, sizeof(hdr), "MIXER");
    } else {
        const char *pn = PG_NM[st->page >= 0 && st->page < 12 ? st->page : 0];
        if (st->sub_count > 1) snprintf(hdr, sizeof(hdr), "%s %d/%d", pn, st->sub_idx + 1, st->sub_count);
        else snprintf(hdr, sizeof(hdr), "%s", pn);
    }
    float bex = st->bpm_exact > 1.0f ? st->bpm_exact : (float)st->bpm;
    if (fabsf(bex - floorf(bex + 0.5f)) >= 0.05f) snprintf(bpm, sizeof(bpm), "%.1f", bex);
    else snprintf(bpm, sizeof(bpm), "%d BPM", (int)(bex + 0.5f));
    fb_text(fb, 8, 31, hdr, accent, 1);
    fb_text(fb, 88, 31, st->preset_name, C_WHITE, 1);
    /* Compact live stereo L/R VU meter in top bar */
    draw_vu_meter(fb, SF_W - 148, 30, 44, 10, st->peak_l, st->peak_r, st->lim_gr);
    if (st->chord_mode) {
        fb_rrect(fb, SF_W - 224, 29, 40, 13, 3.0f, 0x312E81u, 0.96f);
        fb_rrect_border(fb, SF_W - 224, 29, 40, 13, 3.0f, 1.0f, C_PURPLE, 0.95f);
        fb_text_center(fb, SF_W - 204, 31, st->chord_last_name[0] ? st->chord_last_name : "CHRD", C_WHITE, 1);
    } else if (fabsf(st->pitch_bend) > 0.05f || st->mod_wheel > 0.05f) {
        char pm[12];
        if (fabsf(st->pitch_bend) > 0.05f) snprintf(pm, sizeof(pm), "PB%+d", (int)(st->pitch_bend * 2.0f + (st->pitch_bend > 0 ? 0.5f : -0.5f)));
        else snprintf(pm, sizeof(pm), "MW%d", (int)(st->mod_wheel * 99.0f));
        fb_rrect(fb, SF_W - 220, 29, 36, 13, 3.0f, 0x0C4A6Eu, 0.95f);
        fb_rrect_border(fb, SF_W - 220, 29, 36, 13, 3.0f, 1.0f, C_CYAN, 0.95f);
        fb_text_center(fb, SF_W - 202, 31, pm, C_WHITE, 1);
    }
    if (st->fixed_vel) {
        fb_rrect(fb, SF_W - 180, 29, 26, 13, 3.0f, 0x78350Fu, 0.95f);
        fb_rrect_border(fb, SF_W - 180, 29, 26, 13, 3.0f, 1.0f, C_AMBER, 0.9f);
        fb_text_center(fb, SF_W - 167, 31, "FIX", 0xFDE68Au, 1);
    }
    if (st->recording) {
        float rp = 0.6f + 0.4f * sinf(st->t * 7.5f);
        fb_rrect(fb, SF_W - 99, 29, 30, 13, 3.0f, 0x7F1D1Du, rp);
        fb_text_center(fb, SF_W - 84, 31, "REC", 0xFCA5A5u, 1);
    }
    fb_text_right(fb, SF_W - 8, 31, bpm, st->playing ? C_GREEN : th_ac, 1);
    fb_rect(fb, 8, 46, SF_W - 16, 1, th_bd);

    int x0 = 8, y0 = 52, pw = SF_W - 16, ph = 144;
    fb_rrect(fb, x0, y0, pw, ph, 4.0f, C_CARD, 1.0f);
    fb_rrect_border(fb, x0, y0, pw, ph, 4.0f, 1.0f, th_bd, 0.92f);

    if (st->mixer_open) {
        /* Dedicated M+ MIXER button overlay takes over Screen 1 */
        draw_home_mix(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_REC) {
        draw_rec_panel(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_SEQ) {
        /* Cute animated Starfish Drummer & Sidekick band */
        draw_starfish_band(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_FX && st->sub_idx == 0) {
        draw_fx_rack(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_FX && st->sub_idx == 1) {
        draw_delay_sat(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_FX && st->sub_idx == 2) {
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
    } else if (st->page == PG_SAVE) {
        draw_save_panel(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_LOCK) {
        draw_lock_panel(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_HOME && st->sub_idx == 0) {
        /* OG HOME 1/2: animated dual filter cutoff & resonance controls */
        draw_dual_filter(fb, st, x0, y0, pw, ph, 0);
    } else if (st->page == PG_HOME && st->sub_idx == 1) {
        draw_home_stage(fb, st, x0, y0, pw, ph);
    } else if (st->page == PG_SEL) {
        draw_sel_panel(fb, st, x0, y0, pw, ph, st->sub_idx == 1);
    } else {
        draw_dual_filter(fb, st, x0, y0, pw, ph, 0);
    }

    if (st->vol_overlay) {
        draw_vol_overlay(fb, st);
    } else if (st->tempo_overlay) {
        draw_tempo_overlay(fb, st);
    } else if (st->swing_overlay) {
        draw_swing_overlay(fb, st);
    } else if (st->perform_mode) {
        static const char *const PFX[16] = {
            "ROLL 1/8", "ROLL 1/16", "ROLL 1/32", "TAPE STOP",
            "LP SWEEP", "HP SWEEP", "FREEZE", "SUB DROP",
            "BITCRUSH", "DLY THROW", "GATE CHOP", "FLANGER",
            "OCT +1", "OCT -1", "HALF SPD", "BRK MUTE"
        };
        fb_rrect(fb, x0 + 6, y0 + 6, pw - 12, ph - 12, 4.0f, 0x050912u, 0.94f);
        fb_rrect_border(fb, x0 + 6, y0 + 6, pw - 12, ph - 12, 4.0f, 1.5f, C_ORANGE, 0.95f);
        fb_text(fb, x0 + 14, y0 + 10, "PERFORM PUNCH-IN FX  (HOLD PADS)", C_ORANGE, 1);
        int strip_pad = (st->strip_mode == 1 || st->strip_mode == 2) ? 18 : 0;
        int cw = (pw - 40) / 4, ch = (ph - 44 - strip_pad) / 4;
        for (int r = 0; r < 4; r++) {
            for (int c = 0; c < 4; c++) {
                int p = (3 - r) * 4 + c;
                int sx = x0 + 12 + c * (cw + 5), sy = y0 + 26 + r * (ch + 2);
                int act = (st->perform_fx == (p + 1));
                fb_rrect(fb, sx, sy, cw, ch - 2, 3.0f, act ? C_ORANGE : 0x0B1526u, 1.0f);
                fb_rrect_border(fb, sx, sy, cw, ch - 2, 3.0f, 1.0f, act ? C_WHITE : dim_c(C_ORANGE, 0.65f), 1.0f);
                fb_text_center(fb, sx + cw / 2, sy + ((ch - 2) / 2) - 3, PFX[p], act ? 0x040812u : C_WHITE, 1);
            }
        }
    } else if (st->notes_mode) {
        fb_rrect(fb, x0 + 6, y0 + 6, pw - 12, ph - 12, 4.0f, 0x050C18u, 0.92f);
        fb_rrect_border(fb, x0 + 6, y0 + 6, pw - 12, ph - 12, 4.0f, 1.5f, C_GREEN, 0.92f);
        fb_text(fb, x0 + 14, y0 + 10, "NOTES MODE: 4 VERT BASS + 12 MELODY", C_GREEN, 1);
        int strip_pad = (st->strip_mode == 1 || st->strip_mode == 2) ? 18 : 0;
        int cw = (pw - 40) / 4, ch = (ph - 44 - strip_pad) / 4;
        for (int r = 0; r < 4; r++) {
            for (int c = 0; c < 4; c++) {
                int sx = x0 + 12 + c * (cw + 5), sy = y0 + 26 + r * (ch + 2);
                int is_bass = (c == 0);
                uint32_t bc = is_bass ? C_AMBER : C_CYAN;
                fb_rrect(fb, sx, sy, cw, ch - 2, 3.0f, dim_c(bc, 0.24f), 1.0f);
                fb_rrect_border(fb, sx, sy, cw, ch - 2, 3.0f, 1.0f, bc, 0.9f);
                char nl[16];
                if (is_bass) snprintf(nl, sizeof(nl), "BASS %d", 4 - r);
                else snprintf(nl, sizeof(nl), "MEL %d", (3 - r) * 3 + c);
                fb_text_center(fb, sx + cw / 2, sy + ((ch - 2) / 2) - 3, nl, C_WHITE, 1);
            }
        }
    }
    /* Smart Strip overlay badge along bottom of card when PITCH or MOD strip mode is selected */
    if (st->strip_mode == 1 || st->strip_mode == 2) {
        static const char *const MDEST[8] = { "CUTOFF", "VIBRATO", "RESO", "DRIVE", "CHORUS", "PW/WT", "PITCH", "TREMOLO" };
        int sy = y0 + ph - 20;
        fb_rrect(fb, x0 + 12, sy, pw - 24, 15, 3.0f, 0x06101Eu, 0.94f);
        fb_rrect_border(fb, x0 + 12, sy, pw - 24, 15, 3.0f, 1.0f, C_CYAN, 0.9f);
        if (st->strip_mode == 1) {
            fb_text(fb, x0 + 18, sy + 4, "STRIP: PITCH BEND", C_CYAN, 1);
            int midx = x0 + pw / 2 + 54;
            int barw = 136;
            fb_rect(fb, midx - barw / 2, sy + 5, barw, 5, C_TRACK);
            int px = midx + (int)(clamp01((st->pitch_bend + 1.0f) * 0.5f) * barw - barw * 0.5f);
            fb_rect(fb, px - 3, sy + 3, 6, 9, C_WHITE);
        } else {
            char ml[32];
            snprintf(ml, sizeof(ml), "STRIP MOD > %s", MDEST[st->mod_dest & 7]);
            fb_text(fb, x0 + 18, sy + 4, ml, C_PURPLE, 1);
            int bx = x0 + pw - 156, bw = 136;
            fb_rect(fb, bx, sy + 5, bw, 5, C_TRACK);
            fb_rect(fb, bx, sy + 5, (int)(clamp01(st->mod_wheel) * bw), 5, C_PURPLE);
        }
    }

    if (st->file_active) {
        fb_rrect(fb, 24, 96, SF_W - 48, 48, 5.0f, 0x1A0F04u, 0.96f);
        fb_rrect_border(fb, 24, 96, SF_W - 48, 48, 5.0f, 2.0f, 0xF59E0Bu, 1.0f);
        char msg[40];
        snprintf(msg, sizeof(msg), "HOLD FILE: EXIT IN %.1fS", st->file_rem);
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

    draw_kstrip(fb, st, 0, 1, accent);
    blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
}

void mp_gfx_render_right(uint8_t *dst, uint32_t stride, int dst_x, int dst_y, int buf_len, const StarfishGfxState *st) {
    uint32_t *fb = g_fb_b;
    if (st->boot_pct >= 0.0f) {
        draw_boot_right(fb, st);
        blit_buf(fb, dst, stride, dst_x, dst_y, buf_len);
        return;
    }

    fb_clear(fb, C_BG);
    draw_top_tabs(fb, 4, st->page);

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
