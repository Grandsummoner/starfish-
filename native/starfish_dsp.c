/*
 * starfish_dsp.c — Real-time polyphonic synth + 8-track drum engine for Maschine+
 * Target: x86_64 Linux (Intel Atom E3940 / NativeOS), ALSA 48 kHz stereo -> plug 4ch/32-bit
 *
 * Build on Maschine+ or Ubuntu x86_64:
 *   gcc -O3 -Wall -fPIC -shared -o libstarfish_dsp.so starfish_dsp.c -lasound -lpthread -lm
 * Optional syntax check without ALSA headers:
 *   gcc -O2 -Wall -DNO_ALSA -fPIC -shared -o /tmp/libstarfish_dsp_test.so starfish_dsp.c -lpthread -lm
 */

#define _POSIX_C_SOURCE 200809L
#include <math.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#ifndef NO_ALSA
#include <alsa/asoundlib.h>
#endif

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

#define SAMPLE_RATE 48000.0f
#define BLOCK_FRAMES 128
#define MAX_VOICES 8
#define DRUM_VOICES 8
#define DRUM_STEPS 16
#define DELAY_MAX_SAMPLES 48000  /* 1.0 s max stereo delay */

/* Engine IDs matching STARFISH_ENGINES = [HYPERSAW, SAW, PWM, TRIANGLE, SYNC, WAVETABL] */
enum {
    ENG_HYPERSAW = 0,
    ENG_SAW      = 1,
    ENG_PWM      = 2,
    ENG_TRIANGLE = 3,
    ENG_SYNC     = 4,
    ENG_WAVETABL = 5
};

/* Parameter indices for mp_set_param() */
enum {
    P_OSC_WAVE    = 0,  /* 0..5 */
    P_UNISON      = 1,  /* 1..7 */
    P_DETUNE      = 2,  /* 0..100 */
    P_PW          = 3,  /* 5..95 */
    P_SUB_LVL     = 4,  /* 0..100 */
    P_NOISE_LVL   = 5,  /* 0..100 */
    P_F1_CUTOFF   = 6,  /* Hz 40..12500 */
    P_F1_RES      = 7,  /* 0..100 */
    P_F1_TYPE     = 8,  /* 0=LP 1=BP 2=HP 3=NOTCH */
    P_F2_CUTOFF   = 9,  /* Hz 40..12500 */
    P_F2_RES      = 10, /* 0..100 */
    P_F2_TYPE     = 11, /* 0=LP 1=BP 2=HP 3=NOTCH */
    P_F_ROUTE     = 12, /* 0=PAR 1=SER 2=DUAL */
    P_F_ENV_AMT   = 13, /* -100..100 */
    P_ATK         = 14, /* 0..100 */
    P_DEC         = 15, /* 0..100 */
    P_SUS         = 16, /* 0..100 */
    P_REL         = 17, /* 0..100 */
    P_F_ATK       = 18, /* 0..100 */
    P_F_DEC       = 19, /* 0..100 */
    P_F_SUS       = 20, /* 0..100 */
    P_F_REL       = 21, /* 0..100 */
    P_LFO_RATE    = 22, /* 0..100 */
    P_LFO_DEPTH   = 23, /* 0..100 */
    P_DELAY_MIX   = 24, /* 0..100 */
    P_DELAY_TIME  = 25, /* 0..100 */
    P_REVERB      = 26, /* 0..100 */
    P_DRIVE       = 27, /* 0..100 */
    P_SYNTH_LVL   = 28, /* 0..100 */
    P_DRUM_LVL    = 29, /* 0..100 */
    P_DRUM_KIT    = 30, /* 0..11 */
    P_BPM         = 31, /* 60..200 */
    P_VOICE_MODE  = 32, /* 0=POLY 1=MONO 2=LEGATO */
    P_GLIDE       = 33, /* 0..85 */
    P_AT_DEST     = 34, /* 0=CUTOFF 1=VIBRATO 2=RESO 3=DRIVE 4=AMP 5=OFF */
    P_POLY_MAX    = 35, /* 1..8 */
    P_PROG_LVL    = 36, /* 0..100 */
    P_ARP_LVL     = 37, /* 0..100 */
    P_OSC_BAL     = 38, /* 0..100 (0=OSC1, 100=OSC2) */
    P_OSC2_SEMI   = 39, /* -24..24 */
    P_SPREAD      = 40, /* 0..100 */
    P_COUNT       = 41
};

typedef struct {
    int active;
    int held;
    int midi;
    int track;       /* 0=SYNTH 1=ARP 2=PROG */
    float cur_midi;  /* smoothed pitch for glide */
    float vel;
    float phase[5];
    float phase2[5];
    float sync_phase;
    float sub_phase;
    float env;
    int env_stage;   /* 0=idle 1=A 2=D 3=S 4=R */
    float fenv;
    int fenv_stage;
    float f1_lp, f1_bp;
    float f2_lp, f2_bp;
    uint32_t age;
} Voice;

typedef struct {
    int active;
    int voice_idx;
    float phase;
    float env;
    float pitch_env;
    float tone;
    float decay;
    float level;
} DrumHit;

/* Authentic Starfish boot chime notes (MIDI) matching J_NOTES[6][5] */
static const uint8_t BOOT_JINGLES[6][5] = {
    {60, 64, 67, 71, 74}, /* CORAL MAJ9 */
    {57, 60, 64, 67, 71}, /* TIDE MIN9 */
    {62, 66, 69, 73, 76}, /* REEF LYDIAN */
    {55, 62, 67, 71, 74}, /* KELP FIFTH */
    {65, 69, 72, 76, 79}, /* PEARL ARP */
    {60, 67, 72, 74, 79}  /* DRIFT SHELL */
};

static pthread_t g_audio_thread;
static volatile int g_running = 0;
static volatile int g_audio_err = 0;
static volatile float g_gain = 1.6f;

static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static float g_params[P_COUNT];
static Voice g_voices[MAX_VOICES];
static uint32_t g_voice_age = 1;

static uint8_t g_drum_steps[DRUM_VOICES][DRUM_STEPS];
static uint8_t g_drum_mute[DRUM_VOICES];
static float g_drum_vol[DRUM_VOICES];
static DrumHit g_drum_hits[DRUM_VOICES];
static volatile int g_playing = 0;
static volatile int g_cur_step = 0;
static float g_step_accum = 0.0f;
static float g_lfo_phase = 0.0f;
static float g_vib_phase = 0.0f;
static float g_aftertouch = 0.0f;
static float g_at_smooth = 0.0f;
static float g_last_midi = 60.0f;
static int g_mono_stack[16];
static int g_mono_top = 0;
static uint32_t g_rng = 0x51A7F15Bu;

static float g_delay_l[DELAY_MAX_SAMPLES];
static float g_delay_r[DELAY_MAX_SAMPLES];
static int g_delay_pos = 0;
static float g_rev_l[4800];
static float g_rev_r[5300];
static int g_rev_pos_l = 0, g_rev_pos_r = 0;

/* Boot chime state */
static int g_chime_idx = 0;
static int g_chime_pos = -1;
static int g_chime_note = 0;
static float g_chime_phase[5];
static float g_chime_env[5];

/* Telemetry & scope ring buffer */
static float g_scope[128];
static volatile uint32_t g_scope_pos = 0;
static volatile float g_peak_lvl = 0.0f;
static volatile float g_peak_env = 0.0f;
static volatile float g_note_pulse = 0.0f;
static volatile float g_drum_pulse = 0.0f;
static volatile float g_drum_levels[DRUM_VOICES];
static volatile int   g_last_note_midi = 60;
static volatile uint32_t g_xruns = 0;
static volatile uint32_t g_load_pct = 0;
static volatile uint32_t g_worst_us = 0;

static inline float frand(void) {
    g_rng = g_rng * 1664525u + 1013904223u;
    return ((float)((g_rng >> 8) & 0xFFFFFF) / 8388608.0f) - 1.0f;
}

static inline float midi_to_hz(float m) {
    return 440.0f * powf(2.0f, (m - 69.0f) / 12.0f);
}

static inline float clampf(float x, float lo, float hi) {
    return x < lo ? lo : (x > hi ? hi : x);
}

static inline float soft_clip(float x) {
    if (x > 1.5f) return 0.96f;
    if (x < -1.5f) return -0.96f;
    return tanhf(x);
}

static inline float env_rate(float pct, float min_sec, float max_sec) {
    float t = clampf(pct / 100.0f, 0.0f, 1.0f);
    float sec = min_sec + t * t * (max_sec - min_sec);
    return 1.0f / (sec * SAMPLE_RATE);
}

static float svf_step(float in, float cutoff_hz, float res_pct, int ftype, float *lp, float *bp) {
    float fc = clampf(cutoff_hz, 40.0f, 14000.0f);
    float f = 2.0f * sinf((float)M_PI * fc / SAMPLE_RATE);
    f = clampf(f, 0.002f, 0.85f);
    float q = 1.0f - clampf(res_pct / 100.0f, 0.0f, 0.96f) * 0.92f;
    q = clampf(q, 0.06f, 1.0f);
    float hp = in - *lp - q * *bp;
    *bp += f * hp;
    *lp += f * *bp;
    /* Guard denormals/NaNs */
    if (!isfinite(*lp)) *lp = 0.0f;
    if (!isfinite(*bp)) *bp = 0.0f;
    switch (ftype & 3) {
        case 1: return *bp;          /* BP */
        case 2: return hp;           /* HP */
        case 3: return *lp + hp;     /* NOTCH */
        default: return *lp;         /* LP */
    }
}

static void init_default_params(void) {
    g_params[P_OSC_WAVE]   = 0.0f;
    g_params[P_UNISON]     = 3.0f;
    g_params[P_DETUNE]     = 28.0f;
    g_params[P_PW]         = 50.0f;
    g_params[P_SUB_LVL]    = 28.0f;
    g_params[P_NOISE_LVL]  = 8.0f;
    g_params[P_F1_CUTOFF]  = 1800.0f;
    g_params[P_F1_RES]     = 24.0f;
    g_params[P_F1_TYPE]    = 0.0f;
    g_params[P_F2_CUTOFF]  = 4200.0f;
    g_params[P_F2_RES]     = 14.0f;
    g_params[P_F2_TYPE]    = 0.0f;
    g_params[P_F_ROUTE]    = 0.0f;
    g_params[P_F_ENV_AMT]  = 48.0f;
    g_params[P_ATK]        = 12.0f;
    g_params[P_DEC]        = 35.0f;
    g_params[P_SUS]        = 72.0f;
    g_params[P_REL]        = 40.0f;
    g_params[P_F_ATK]      = 10.0f;
    g_params[P_F_DEC]      = 32.0f;
    g_params[P_F_SUS]      = 42.0f;
    g_params[P_F_REL]      = 38.0f;
    g_params[P_LFO_RATE]   = 28.0f;
    g_params[P_LFO_DEPTH]  = 18.0f;
    g_params[P_DELAY_MIX]  = 24.0f;
    g_params[P_DELAY_TIME] = 42.0f;
    g_params[P_REVERB]     = 34.0f;
    g_params[P_DRIVE]      = 12.0f;
    g_params[P_SYNTH_LVL]  = 82.0f;
    g_params[P_DRUM_LVL]   = 78.0f;
    g_params[P_DRUM_KIT]   = 0.0f;
    g_params[P_BPM]        = 120.0f;
    g_params[P_VOICE_MODE] = 0.0f;
    g_params[P_GLIDE]      = 0.0f;
    g_params[P_AT_DEST]    = 0.0f;
    g_params[P_POLY_MAX]   = 8.0f;
    g_params[P_PROG_LVL]   = 72.0f;
    g_params[P_ARP_LVL]    = 80.0f;
    g_params[P_OSC_BAL]    = 35.0f;
    g_params[P_OSC2_SEMI]  = 0.0f;
    g_params[P_SPREAD]     = 45.0f;

    memset(g_drum_steps, 0, sizeof(g_drum_steps));
    memset(g_drum_mute, 0, sizeof(g_drum_mute));
    for (int i = 0; i < DRUM_VOICES; i++) g_drum_vol[i] = 0.85f;
    /* Starter four-on-the-floor house groove (BD, SD, CH, OH) */
    g_drum_steps[0][0] = g_drum_steps[0][4] = g_drum_steps[0][8] = g_drum_steps[0][12] = 1;
    g_drum_steps[1][4] = g_drum_steps[1][12] = 1;
    for (int s = 0; s < 16; s += 2) g_drum_steps[2][s] = 1;
    g_drum_steps[3][2] = g_drum_steps[3][10] = 1;
    g_drum_steps[6][6] = g_drum_steps[6][14] = 1;
}

static void trigger_drum(int v, float vel) {
    if (v < 0 || v >= DRUM_VOICES || g_drum_mute[v]) return;
    int kit = ((int)g_params[P_DRUM_KIT]) % 12;
    float kit_pitch = 0.85f + (float)(kit % 5) * 0.09f;
    DrumHit *h = &g_drum_hits[v];
    h->active = 1;
    h->voice_idx = v;
    h->phase = 0.0f;
    h->env = 1.0f;
    h->pitch_env = 1.0f;
    h->level = vel * g_drum_vol[v];
    if (vel > 0.05f) {
        float dp = clampf(vel, 0.2f, 1.0f);
        if (dp > g_drum_pulse) g_drum_pulse = dp;
        if (dp > g_drum_levels[v]) g_drum_levels[v] = dp;
        if (dp * 0.7f > g_peak_env) g_peak_env = dp * 0.7f;
    }
    switch (v) {
        case 0: h->tone = 52.0f * kit_pitch;  h->decay = 0.24f; break; /* BD */
        case 1: h->tone = 185.0f * kit_pitch; h->decay = 0.16f; break; /* SD */
        case 2: h->tone = 420.0f;             h->decay = 0.045f; break; /* CH */
        case 3: h->tone = 380.0f;             h->decay = 0.22f; break; /* OH */
        case 4: h->tone = 110.0f * kit_pitch; h->decay = 0.20f; break; /* LT */
        case 5: h->tone = 175.0f * kit_pitch; h->decay = 0.16f; break; /* HT */
        case 6: h->tone = 340.0f;             h->decay = 0.13f; break; /* CP */
        default: h->tone = 820.0f * kit_pitch; h->decay = 0.055f; break; /* RS */
    }
}

static void render_block(float *out_lr, int frames) {
    pthread_mutex_lock(&g_lock);

    int eng = ((int)g_params[P_OSC_WAVE]) % 6;
    int uni = (int)clampf(g_params[P_UNISON], 1.0f, 5.0f);
    float det = g_params[P_DETUNE] / 100.0f;
    float pw = clampf(g_params[P_PW] / 100.0f, 0.08f, 0.92f);
    float sub_lvl = g_params[P_SUB_LVL] / 100.0f;
    float noi_lvl = g_params[P_NOISE_LVL] / 100.0f;
    float f1_cut = g_params[P_F1_CUTOFF];
    float f1_res = g_params[P_F1_RES];
    int f1_type = (int)g_params[P_F1_TYPE];
    float f2_cut = g_params[P_F2_CUTOFF];
    float f2_res = g_params[P_F2_RES];
    int f2_type = (int)g_params[P_F2_TYPE];
    int f_route = ((int)g_params[P_F_ROUTE]) % 3;
    float f_env_amt = g_params[P_F_ENV_AMT] / 100.0f;

    float a_rate = env_rate(g_params[P_ATK], 0.003f, 2.2f);
    float d_rate = env_rate(g_params[P_DEC], 0.02f, 2.8f);
    float sus_lvl = clampf(g_params[P_SUS] / 100.0f, 0.0f, 1.0f);
    float r_rate = env_rate(g_params[P_REL], 0.015f, 3.5f);

    float fa_rate = env_rate(g_params[P_F_ATK], 0.003f, 1.8f);
    float fd_rate = env_rate(g_params[P_F_DEC], 0.02f, 2.2f);
    float fsus_lvl = clampf(g_params[P_F_SUS] / 100.0f, 0.0f, 1.0f);
    float fr_rate = env_rate(g_params[P_F_REL], 0.02f, 2.8f);

    float lfo_hz = 0.08f + (g_params[P_LFO_RATE] / 100.0f) * 9.0f;
    float lfo_dep = g_params[P_LFO_DEPTH] / 100.0f;
    float dly_mix = clampf(g_params[P_DELAY_MIX] / 100.0f, 0.0f, 0.85f);
    int dly_samp = (int)(clampf(g_params[P_DELAY_TIME] / 100.0f, 0.05f, 0.95f) * (DELAY_MAX_SAMPLES - 64));
    float rev_mix = clampf(g_params[P_REVERB] / 100.0f, 0.0f, 0.85f);
    float drive = 1.0f + (g_params[P_DRIVE] / 100.0f) * 3.8f;
    float synth_lvl = clampf(g_params[P_SYNTH_LVL] / 100.0f, 0.0f, 1.0f);
    float prog_lvl  = clampf(g_params[P_PROG_LVL] / 100.0f, 0.0f, 1.0f);
    float arp_lvl   = clampf(g_params[P_ARP_LVL] / 100.0f, 0.0f, 1.0f);
    float drum_lvl  = clampf(g_params[P_DRUM_LVL] / 100.0f, 0.0f, 1.0f);
    int at_dest     = ((int)g_params[P_AT_DEST]) % 6;
    float glide_val = clampf(g_params[P_GLIDE] / 85.0f, 0.0f, 1.0f);
    float glide_k   = (glide_val <= 0.01f) ? 1.0f : (1.0f - expf(-1.0f / ((0.004f + glide_val * glide_val * 0.42f) * SAMPLE_RATE)));
    float osc_bal   = clampf(g_params[P_OSC_BAL] / 100.0f, 0.0f, 1.0f);
    float osc2_ratio = powf(2.0f, clampf(g_params[P_OSC2_SEMI], -24.0f, 24.0f) / 12.0f);
    float uni_spread = clampf(g_params[P_SPREAD] / 100.0f, 0.0f, 1.0f) * 0.46f;
    float bpm = clampf(g_params[P_BPM], 60.0f, 200.0f);
    float samples_per_step = (SAMPLE_RATE * 60.0f) / (bpm * 4.0f);

    float peak = 0.0f;
    for (int i = 0; i < frames; i++) {
        /* Sequencer clock */
        if (g_playing) {
            g_step_accum += 1.0f;
            if (g_step_accum >= samples_per_step) {
                g_step_accum -= samples_per_step;
                int s = (g_cur_step + 1) & 15;
                g_cur_step = s;
                for (int dv = 0; dv < DRUM_VOICES; dv++) {
                    if (g_drum_steps[dv][s]) trigger_drum(dv, 0.92f);
                }
            }
        }

        /* LFO + Aftertouch Vibrato */
        g_lfo_phase += lfo_hz / SAMPLE_RATE;
        if (g_lfo_phase >= 1.0f) g_lfo_phase -= 1.0f;
        float lfo = sinf(g_lfo_phase * 2.0f * (float)M_PI);

        g_vib_phase += 5.4f / SAMPLE_RATE;
        if (g_vib_phase >= 1.0f) g_vib_phase -= 1.0f;
        float vib = sinf(g_vib_phase * 2.0f * (float)M_PI);

        g_at_smooth += (g_aftertouch - g_at_smooth) * 0.008f;
        float at_v = g_at_smooth;
        float at_cut_oct = (at_dest == 0) ? at_v * 2.8f : 0.0f;
        float at_vib_st  = (at_dest == 1) ? vib * at_v * 0.75f : 0.0f;
        float at_res_add = (at_dest == 2) ? at_v * 48.0f : 0.0f;
        float at_drv_add = (at_dest == 3) ? at_v * 3.5f : 0.0f;
        float at_amp_mul = (at_dest == 4) ? (0.45f + at_v * 0.9f) : 1.0f;

        float sl = 0.0f, sr = 0.0f;

        /* Polyphonic synth voices */
        for (int vi = 0; vi < MAX_VOICES; vi++) {
            Voice *v = &g_voices[vi];
            if (!v->active) continue;

            /* Amp envelope */
            if (v->env_stage == 1) {
                v->env += a_rate;
                if (v->env >= 1.0f) { v->env = 1.0f; v->env_stage = 2; }
            } else if (v->env_stage == 2) {
                v->env -= d_rate * (1.0f - sus_lvl + 0.05f);
                if (v->env <= sus_lvl) { v->env = sus_lvl; v->env_stage = 3; }
            } else if (v->env_stage == 4) {
                v->env -= r_rate;
                if (v->env <= 0.0005f) { v->env = 0.0f; v->env_stage = 0; v->active = 0; continue; }
            }

            /* Filter envelope */
            if (v->fenv_stage == 1) {
                v->fenv += fa_rate;
                if (v->fenv >= 1.0f) { v->fenv = 1.0f; v->fenv_stage = 2; }
            } else if (v->fenv_stage == 2) {
                v->fenv -= fd_rate * (1.0f - fsus_lvl + 0.05f);
                if (v->fenv <= fsus_lvl) { v->fenv = fsus_lvl; v->fenv_stage = 3; }
            } else if (v->fenv_stage == 4) {
                v->fenv -= fr_rate;
                if (v->fenv < 0.0f) v->fenv = 0.0f;
            }

            /* Exponential glide toward target MIDI pitch */
            if (glide_k >= 0.999f) v->cur_midi = (float)v->midi;
            else v->cur_midi += ((float)v->midi - v->cur_midi) * glide_k;

            float base_hz = midi_to_hz(v->cur_midi + at_vib_st);
            float osc_sum_l = 0.0f, osc_sum_r = 0.0f;

            for (int u = 0; u < uni; u++) {
                float off = (uni == 1) ? 0.0f : ((float)u / (float)(uni - 1) - 0.5f) * 2.0f;
                float cents = off * det * 26.0f;
                float det_mul = powf(2.0f, cents / 1200.0f);
                float u_hz = base_hz * det_mul;
                v->phase[u] += u_hz / SAMPLE_RATE;
                if (v->phase[u] >= 1.0f) v->phase[u] -= 1.0f;
                float p = v->phase[u];
                float s = 0.0f;

                switch (eng) {
                    case ENG_HYPERSAW: {
                        float saw1 = p * 2.0f - 1.0f;
                        float p2 = p + 0.37f; if (p2 >= 1.0f) p2 -= 1.0f;
                        float saw2 = p2 * 2.0f - 1.0f;
                        s = (saw1 + 0.72f * saw2) * 0.58f;
                        break;
                    }
                    case ENG_SAW:
                        s = p * 2.0f - 1.0f;
                        break;
                    case ENG_PWM: {
                        float pmod = clampf(pw + lfo * lfo_dep * 0.25f, 0.06f, 0.94f);
                        s = (p < pmod) ? 0.85f : -0.85f;
                        break;
                    }
                    case ENG_TRIANGLE:
                        s = 1.0f - 4.0f * fabsf(p - 0.5f);
                        break;
                    case ENG_SYNC: {
                        float slave = p * (1.8f + det * 3.8f + v->fenv * 1.4f);
                        slave -= floorf(slave);
                        s = (slave * 2.0f - 1.0f) * 0.9f;
                        break;
                    }
                    case ENG_WAVETABL: {
                        float wt = det + lfo * lfo_dep * 0.35f;
                        float a = p * 2.0f * (float)M_PI;
                        s = sinf(a) * (1.0f - 0.4f * wt)
                          + sinf(a * 2.0f) * 0.42f
                          + sinf(a * 3.0f) * (0.28f * (0.3f + wt))
                          + sinf(a * 5.0f) * (0.18f * wt);
                        break;
                    }
                }
                /* Mix in OSC 2 pitch-shifted saw/tri blend when osc_bal > 0 */
                if (osc_bal > 0.01f) {
                    v->phase2[u] += (base_hz * osc2_ratio * det_mul) / SAMPLE_RATE;
                    if (v->phase2[u] >= 1.0f) v->phase2[u] -= 1.0f;
                    float s2 = v->phase2[u] * 2.0f - 1.0f;
                    s = s * (1.0f - osc_bal * 0.65f) + s2 * (osc_bal * 0.72f);
                }
                float pan = 0.5f + off * uni_spread;
                osc_sum_l += s * (1.0f - pan);
                osc_sum_r += s * pan;
            }
            float norm = 1.0f / sqrtf((float)uni);
            float mono = (osc_sum_l + osc_sum_r) * norm;

            /* Sub + Noise */
            v->sub_phase += (base_hz * 0.5f) / SAMPLE_RATE;
            if (v->sub_phase >= 1.0f) v->sub_phase -= 1.0f;
            float sub = (v->sub_phase < 0.5f ? 0.7f : -0.7f) * sub_lvl * 0.55f;
            float noi = frand() * noi_lvl * 0.25f;
            mono = (mono + sub + noi) * (drive + at_drv_add);

            /* Dual Filter with envelope, LFO & Aftertouch modulation */
            float mod_oct = f_env_amt * v->fenv * 3.2f + lfo * lfo_dep * 0.9f + at_cut_oct;
            float c1 = clampf(f1_cut * powf(2.0f, mod_oct), 40.0f, 13000.0f);
            float c2 = clampf(f2_cut * powf(2.0f, mod_oct * 0.65f), 40.0f, 13000.0f);
            float o1 = svf_step(mono, c1, clampf(f1_res + at_res_add, 0.0f, 96.0f), f1_type, &v->f1_lp, &v->f1_bp);
            float o2;
            if (f_route == 1) {
                /* Serial */
                o2 = svf_step(o1, c2, clampf(f2_res + at_res_add * 0.6f, 0.0f, 96.0f), f2_type, &v->f2_lp, &v->f2_bp);
                mono = o2;
            } else if (f_route == 2) {
                /* Dual split */
                o2 = svf_step(mono, c2, clampf(f2_res + at_res_add * 0.6f, 0.0f, 96.0f), f2_type, &v->f2_lp, &v->f2_bp);
                mono = 0.5f * (o1 + o2);
            } else {
                /* Parallel */
                o2 = svf_step(mono, c2, clampf(f2_res + at_res_add * 0.6f, 0.0f, 96.0f), f2_type, &v->f2_lp, &v->f2_bp);
                mono = 0.55f * o1 + 0.45f * o2;
            }

            float trk_lvl = (v->track == 1) ? arp_lvl : ((v->track == 2) ? (prog_lvl * 0.62f) : synth_lvl);
            float amp = v->env * v->vel * 0.26f * trk_lvl * ((v->track == 0) ? at_amp_mul : 1.0f);
            float spread = (vi & 1) ? 0.14f : -0.14f;
            sl += mono * amp * (1.0f - spread);
            sr += mono * amp * (1.0f + spread);
        }

        /* Synthesized 8-track drum voices */
        float dsum = 0.0f;
        for (int dv = 0; dv < DRUM_VOICES; dv++) {
            DrumHit *h = &g_drum_hits[dv];
            if (!h->active) continue;
            h->env *= expf(-1.0f / (h->decay * SAMPLE_RATE));
            h->pitch_env *= 0.9985f;
            if (h->env < 0.002f) { h->active = 0; continue; }
            float hz = h->tone * (1.0f + (dv == 0 ? 3.2f : 1.0f) * h->pitch_env);
            h->phase += hz / SAMPLE_RATE;
            if (h->phase >= 1.0f) h->phase -= 1.0f;
            float s = 0.0f;
            if (dv == 0 || dv == 4 || dv == 5) {
                s = sinf(h->phase * 2.0f * (float)M_PI);
            } else if (dv == 1) {
                s = sinf(h->phase * 2.0f * (float)M_PI) * 0.45f + frand() * 0.65f;
            } else if (dv == 2 || dv == 3) {
                s = frand() * 0.65f;
            } else if (dv == 6) {
                s = frand() * 0.7f * (0.5f + 0.5f * sinf(h->phase * 18.0f));
            } else {
                s = sinf(h->phase * 2.0f * (float)M_PI) * 0.5f + frand() * 0.35f;
            }
            dsum += s * h->env * h->level * 0.34f;
        }
        sl += dsum * drum_lvl;
        sr += dsum * drum_lvl;

        /* Startup boot chime (plays 5 lush notes in chord) */
        if (g_chime_pos >= 0) {
            int step_len = (int)(0.115f * SAMPLE_RATE);
            int total_len = (int)(1.8f * SAMPLE_RATE);
            if (g_chime_note < 5 && g_chime_pos == g_chime_note * step_len) {
                g_chime_env[g_chime_note] = 0.24f;
                g_chime_note++;
            }
            float cs = 0.0f;
            for (int n = 0; n < 5; n++) {
                if (g_chime_env[n] > 0.0005f) {
                    float hz = midi_to_hz((float)BOOT_JINGLES[g_chime_idx][n]);
                    g_chime_phase[n] += hz / SAMPLE_RATE;
                    if (g_chime_phase[n] >= 1.0f) g_chime_phase[n] -= 1.0f;
                    cs += (sinf(g_chime_phase[n] * 2.0f * (float)M_PI) + 0.3f * sinf(g_chime_phase[n] * 4.0f * (float)M_PI)) * g_chime_env[n];
                    g_chime_env[n] *= 0.99993f;
                }
            }
            sl += cs * 0.35f;
            sr += cs * 0.35f;
            g_chime_pos++;
            if (g_chime_pos > total_len) g_chime_pos = -1;
        }

        /* Stereo ping-pong delay */
        int rp = g_delay_pos - dly_samp;
        if (rp < 0) rp += DELAY_MAX_SAMPLES;
        float dl = g_delay_l[rp];
        float dr = g_delay_r[rp];
        g_delay_l[g_delay_pos] = soft_clip(sl + dr * 0.42f);
        g_delay_r[g_delay_pos] = soft_clip(sr + dl * 0.42f);
        g_delay_pos++;
        if (g_delay_pos >= DELAY_MAX_SAMPLES) g_delay_pos = 0;
        sl = sl * (1.0f - dly_mix * 0.4f) + dl * dly_mix;
        sr = sr * (1.0f - dly_mix * 0.4f) + dr * dly_mix;

        /* Compact stereo shimmer tail */
        float rl = g_rev_l[g_rev_pos_l];
        float rr = g_rev_r[g_rev_pos_r];
        g_rev_l[g_rev_pos_l] = soft_clip(sl * 0.65f + rr * 0.52f);
        g_rev_r[g_rev_pos_r] = soft_clip(sr * 0.65f + rl * 0.52f);
        g_rev_pos_l++; if (g_rev_pos_l >= (int)(sizeof(g_rev_l) / sizeof(float))) g_rev_pos_l = 0;
        g_rev_pos_r++; if (g_rev_pos_r >= (int)(sizeof(g_rev_r) / sizeof(float))) g_rev_pos_r = 0;
        sl += rl * rev_mix * 0.55f;
        sr += rr * rev_mix * 0.55f;

        /* Master soft limiter */
        float ml = soft_clip(sl * g_gain);
        float mr = soft_clip(sr * g_gain);
        out_lr[i * 2]     = ml;
        out_lr[i * 2 + 1] = mr;

        float mag = fabsf(ml) > fabsf(mr) ? fabsf(ml) : fabsf(mr);
        if (mag > peak) peak = mag;
        if ((i & 3) == 0) {
            uint32_t sp = g_scope_pos & 127;
            g_scope[sp] = 0.5f * (ml + mr);
            g_scope_pos = sp + 1;
        }
    }
    g_peak_lvl = peak;
    /* Smooth envelope follower (~180 ms release) so 45 FPS visuals catch every transient */
    if (peak > g_peak_env) g_peak_env = peak;
    else g_peak_env *= 0.962f;
    if (g_peak_env < 0.002f) g_peak_env = 0.0f;
    g_note_pulse *= 0.955f;
    if (g_note_pulse < 0.004f) g_note_pulse = 0.0f;
    g_drum_pulse *= 0.942f;
    if (g_drum_pulse < 0.004f) g_drum_pulse = 0.0f;
    for (int dv = 0; dv < DRUM_VOICES; dv++) {
        g_drum_levels[dv] *= 0.935f;
        if (g_drum_levels[dv] < 0.005f) g_drum_levels[dv] = 0.0f;
    }
    pthread_mutex_unlock(&g_lock);
}

static uint64_t now_us(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000000ULL + (uint64_t)ts.tv_nsec / 1000ULL;
}

static void *audio_loop(void *arg) {
    (void)arg;
#ifdef NO_ALSA
    float buf[BLOCK_FRAMES * 2];
    while (g_running) {
        uint64_t t0 = now_us();
        render_block(buf, BLOCK_FRAMES);
        uint64_t dt = now_us() - t0;
        if (dt > g_worst_us) g_worst_us = (uint32_t)dt;
        g_load_pct = (uint32_t)clampf((float)dt / 2666.0f * 100.0f, 0.0f, 100.0f);
        struct timespec req = {0, 2600000};
        nanosleep(&req, NULL);
    }
    return NULL;
#else
    const char *dev = getenv("STARFISH_ALSA_DEV");
    if (!dev || !dev[0]) dev = "plughw:0,0";

    snd_pcm_t *pcm = NULL;
    if (snd_pcm_open(&pcm, dev, SND_PCM_STREAM_PLAYBACK, 0) < 0) {
        g_audio_err = 2;
        return NULL;
    }
    snd_pcm_hw_params_t *hw = NULL;
    if (snd_pcm_hw_params_malloc(&hw) < 0) {
        snd_pcm_close(pcm);
        g_audio_err = 3;
        return NULL;
    }
    snd_pcm_hw_params_any(pcm, hw);
    snd_pcm_hw_params_set_access(pcm, hw, SND_PCM_ACCESS_RW_INTERLEAVED);
    snd_pcm_hw_params_set_format(pcm, hw, SND_PCM_FORMAT_S16_LE);
    unsigned int rate = (unsigned int)SAMPLE_RATE;
    snd_pcm_hw_params_set_channels(pcm, hw, 2);
    snd_pcm_hw_params_set_rate_near(pcm, hw, &rate, 0);
    snd_pcm_uframes_t period = BLOCK_FRAMES;
    snd_pcm_hw_params_set_period_size_near(pcm, hw, &period, 0);
    snd_pcm_uframes_t bufsize = BLOCK_FRAMES * 4;
    snd_pcm_hw_params_set_buffer_size_near(pcm, hw, &bufsize);

    int hw_rc = snd_pcm_hw_params(pcm, hw);
    snd_pcm_hw_params_free(hw);
    if (hw_rc < 0) {
        snd_pcm_close(pcm);
        g_audio_err = 3;
        return NULL;
    }
    snd_pcm_prepare(pcm);

    float fbuf[BLOCK_FRAMES * 2];
    int16_t sbuf[BLOCK_FRAMES * 2];
    while (g_running) {
        uint64_t t0 = now_us();
        render_block(fbuf, BLOCK_FRAMES);
        for (int i = 0; i < BLOCK_FRAMES * 2; i++) {
            sbuf[i] = (int16_t)clampf(fbuf[i] * 32767.0f, -32768.0f, 32767.0f);
        }
        uint64_t dt = now_us() - t0;
        if (dt > g_worst_us) g_worst_us = (uint32_t)dt;
        g_load_pct = (uint32_t)clampf((float)dt / 2666.0f * 100.0f, 0.0f, 100.0f);

        snd_pcm_sframes_t wrote = snd_pcm_writei(pcm, sbuf, BLOCK_FRAMES);
        if (wrote < 0) {
            g_xruns++;
            snd_pcm_recover(pcm, (int)wrote, 1);
        }
    }
    snd_pcm_drop(pcm);
    snd_pcm_close(pcm);
    return NULL;
#endif
}

/* ==================== PUBLIC C ABI ==================== */

void mp_boot(void) {
    pthread_mutex_lock(&g_lock);
    init_default_params();
    memset(g_voices, 0, sizeof(g_voices));
    memset(g_drum_hits, 0, sizeof(g_drum_hits));
    memset(g_delay_l, 0, sizeof(g_delay_l));
    memset(g_delay_r, 0, sizeof(g_delay_r));
    memset(g_rev_l, 0, sizeof(g_rev_l));
    memset(g_rev_r, 0, sizeof(g_rev_r));
    g_chime_idx = (int)(now_us() % 6);
    g_chime_pos = 0;
    g_chime_note = 0;
    memset(g_chime_env, 0, sizeof(g_chime_env));
    memset(g_chime_phase, 0, sizeof(g_chime_phase));
    pthread_mutex_unlock(&g_lock);
}

void mp_set_gain(float gain) {
    g_gain = clampf(gain, 0.05f, 4.0f);
}

int mp_audio_start(void) {
    if (g_running) return 0;
    g_audio_err = 0;
    g_running = 1;
    return pthread_create(&g_audio_thread, NULL, audio_loop, NULL);
}

void mp_audio_stop(void) {
    if (!g_running) return;
    g_running = 0;
    pthread_join(g_audio_thread, NULL);
}

int mp_audio_error(void) {
    return g_audio_err;
}

void mp_set_param(int idx, float value) {
    if (idx < 0 || idx >= P_COUNT) return;
    pthread_mutex_lock(&g_lock);
    g_params[idx] = value;
    pthread_mutex_unlock(&g_lock);
}

float mp_get_param(int idx) {
    if (idx < 0 || idx >= P_COUNT) return 0.0f;
    return g_params[idx];
}

void mp_aftertouch(int pressure) {
    pthread_mutex_lock(&g_lock);
    g_aftertouch = clampf((float)pressure / 127.0f, 0.0f, 1.0f);
    pthread_mutex_unlock(&g_lock);
}

static void note_track_locked(int midi, int vel, int track) {
    int vmode = (track == 0) ? (((int)g_params[P_VOICE_MODE]) % 3) : 0;
    int max_poly = (int)clampf(g_params[P_POLY_MAX], 1.0f, (float)MAX_VOICES);

    if (vel > 0) {
        if (track == 0 && (vmode == 1 || vmode == 2)) {
            /* MONO / LEGATO on Synth track with note stack */
            if (g_mono_top < 16) g_mono_stack[g_mono_top++] = midi;
            Voice *v = &g_voices[0];
            int already = (v->active && v->track == 0 && v->held && v->env_stage != 4);
            if (!v->active || v->track != 0) {
                memset(v, 0, sizeof(*v));
                v->cur_midi = (g_params[P_GLIDE] > 0.5f) ? g_last_midi : (float)midi;
            }
            v->active = 1;
            v->held = 1;
            v->track = 0;
            v->midi = midi;
            v->vel = clampf((float)vel / 127.0f, 0.05f, 1.0f);
            if (vmode == 1 || !already) {
                v->env_stage = 1;
                v->fenv_stage = 1;
            }
            v->age = g_voice_age++;
            g_last_midi = (float)midi;
            g_last_note_midi = midi;
            float np = clampf((float)vel / 127.0f, 0.25f, 1.0f);
            if (np > g_note_pulse) g_note_pulse = np;
            return;
        }
        int slot = -1;
        uint32_t oldest = 0xFFFFFFFFu;
        int limit = (track == 0) ? max_poly : MAX_VOICES;
        if (limit < 1) limit = 1;
        if (limit > MAX_VOICES) limit = MAX_VOICES;
        for (int i = 0; i < MAX_VOICES; i++) {
            if (!g_voices[i].active) { slot = i; break; }
            if (i < limit || track != 0) {
                if (g_voices[i].age < oldest) { oldest = g_voices[i].age; slot = i; }
            }
        }
        if (slot < 0) slot = 0;
        Voice *v = &g_voices[slot];
        memset(v, 0, sizeof(*v));
        v->active = 1;
        v->held = 1;
        v->track = track;
        v->midi = midi;
        v->cur_midi = (g_params[P_GLIDE] > 0.5f && track == 0) ? g_last_midi : (float)midi;
        v->vel = clampf((float)vel / 127.0f, 0.05f, 1.0f);
        v->env_stage = 1;
        v->fenv_stage = 1;
        v->age = g_voice_age++;
        if (track == 0) g_last_midi = (float)midi;
        g_last_note_midi = midi;
        float np = clampf((float)vel / 127.0f, 0.25f, 1.0f);
        if (np > g_note_pulse) g_note_pulse = np;
    } else {
        if (track == 0 && (vmode == 1 || vmode == 2)) {
            /* Remove released note from mono stack */
            int w = 0;
            for (int r = 0; r < g_mono_top; r++) {
                if (g_mono_stack[r] != midi) g_mono_stack[w++] = g_mono_stack[r];
            }
            g_mono_top = w;
            Voice *v = &g_voices[0];
            if (g_mono_top > 0 && v->active && v->track == 0) {
                v->midi = g_mono_stack[g_mono_top - 1];
                if (vmode == 1) { v->env_stage = 1; v->fenv_stage = 1; }
            } else if (v->active && v->track == 0 && v->env_stage != 4) {
                v->held = 0;
                v->env_stage = 4;
                v->fenv_stage = 4;
            }
            return;
        }
        for (int i = 0; i < MAX_VOICES; i++) {
            if (g_voices[i].active && g_voices[i].track == track && g_voices[i].midi == midi && g_voices[i].env_stage != 4) {
                g_voices[i].held = 0;
                g_voices[i].env_stage = 4;
                g_voices[i].fenv_stage = 4;
            }
        }
    }
}

void mp_note_track(int midi, int vel, int track) {
    if (track < 0 || track > 2) track = 0;
    pthread_mutex_lock(&g_lock);
    note_track_locked(midi, vel, track);
    pthread_mutex_unlock(&g_lock);
}

void mp_note(int midi, int vel) {
    mp_note_track(midi, vel, 0);
}

void mp_set_playing(int playing) {
    pthread_mutex_lock(&g_lock);
    g_playing = playing ? 1 : 0;
    if (playing) { g_cur_step = 15; g_step_accum = 999999.0f; }
    pthread_mutex_unlock(&g_lock);
}

void mp_set_drum_step(int voice, int step, int on) {
    if (voice < 0 || voice >= DRUM_VOICES || step < 0 || step >= DRUM_STEPS) return;
    pthread_mutex_lock(&g_lock);
    g_drum_steps[voice][step] = on ? 1 : 0;
    pthread_mutex_unlock(&g_lock);
}

int mp_get_drum_step(int voice, int step) {
    if (voice < 0 || voice >= DRUM_VOICES || step < 0 || step >= DRUM_STEPS) return 0;
    return g_drum_steps[voice][step];
}

void mp_trigger_drum(int voice, int vel) {
    pthread_mutex_lock(&g_lock);
    trigger_drum(voice, clampf((float)vel / 127.0f, 0.1f, 1.0f));
    pthread_mutex_unlock(&g_lock);
}

int mp_get_cur_step(void) {
    return g_cur_step;
}

float mp_get_peak(void) {
    return g_peak_env > g_peak_lvl ? g_peak_env : g_peak_lvl;
}

void mp_get_reactive(float *out_4) {
    if (!out_4) return;
    out_4[0] = g_peak_env > g_peak_lvl ? g_peak_env : g_peak_lvl;
    out_4[1] = g_note_pulse;
    out_4[2] = g_drum_pulse;
    out_4[3] = (float)g_last_note_midi;
}

void mp_get_drum_levels(float *out_8) {
    if (!out_8) return;
    for (int i = 0; i < DRUM_VOICES; i++) {
        out_8[i] = g_drum_levels[i];
    }
}

void mp_all_notes_off(void) {
    pthread_mutex_lock(&g_lock);
    g_mono_top = 0;
    for (int i = 0; i < MAX_VOICES; i++) {
        g_voices[i].held = 0;
        if (g_voices[i].active) {
            g_voices[i].env_stage = 4;
            g_voices[i].fenv_stage = 4;
            if (g_voices[i].env < 0.05f) g_voices[i].active = 0;
        }
    }
    g_aftertouch = 0.0f;
    pthread_mutex_unlock(&g_lock);
}

void mp_get_scope(float *out_128) {
    if (!out_128) return;
    uint32_t head = g_scope_pos;
    for (int i = 0; i < 128; i++) {
        out_128[i] = g_scope[(head + i) & 127];
    }
}

void mp_stats(uint32_t *out_5) {
    if (!out_5) return;
    out_5[0] = g_xruns;
    out_5[1] = (uint32_t)g_cur_step;
    out_5[2] = g_load_pct;
    out_5[3] = g_worst_us;
    out_5[4] = (uint32_t)(g_peak_lvl * 100.0f);
    g_worst_us = 0;
}
