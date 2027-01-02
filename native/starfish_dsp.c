/*
 * starfish_dsp.c — Real-time 8-voice 12-engine polysynth + 8-track drum & full FX DSP for Maschine+
 * Target: x86_64 Linux (Intel Atom E3940 / NativeOS), ALSA 48 kHz stereo
 *
 * Build on Maschine+ or Ubuntu x86_64:
 *   gcc -O3 -Wall -fPIC -shared -o libstarfish_dsp.so starfish_dsp.c starfish_gfx.c -lasound -lpthread -lm
 * Optional syntax check without ALSA headers:
 *   gcc -O3 -Wall -Wextra -Werror -DNO_ALSA -fPIC -shared -o /tmp/libstarfish_test.so starfish_dsp.c starfish_gfx.c -lpthread -lm
 */

#define _POSIX_C_SOURCE 200809L
#include <math.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#if defined(__x86_64__) || defined(__SSE__)
#include <xmmintrin.h>
#endif

#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <arpa/inet.h>
#include <unistd.h>

#ifndef NO_ALSA
#include <alsa/asoundlib.h>
#include <sched.h>
#endif

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

#define SAMPLE_RATE       48000.0f
#define BLOCK_FRAMES      128
#define MAX_VOICES        8
#define NUM_ENGINES       12
#define NUM_LFOS          4
#define NUM_LFO_TARGETS   24
#define NUM_LFO_SHAPES    6
#define DRUM_VOICES       8
#define DRUM_STEPS        64
#define DELAY_MAX_SAMPLES 48000  /* 1.0 s max stereo delay */
#define KS_MAX_LEN        640    /* lowest pluck ~75 Hz+ */
#define SHIM_BUF_LEN      8192

/* Engine IDs: 0..5 match original Starfish presets; 6..11 add new synthesis engines */
enum {
    ENG_HYPERSAW = 0,
    ENG_SAW      = 1,
    ENG_PWM      = 2,
    ENG_TRIANGLE = 3,
    ENG_SYNC     = 4,
    ENG_WAVETABL = 5,
    ENG_FM2OP    = 6,
    ENG_WAVEFOLD = 7,
    ENG_SUPERSQR = 8,
    ENG_FORMANT  = 9,
    ENG_CHORD    = 10,
    ENG_PLUCK    = 11
};

/* Parameter indices for mp_set_param() (0..40 unchanged for backward compatibility) */
enum {
    P_OSC_WAVE    = 0,  /* 0..11 */
    P_UNISON      = 1,  /* 1..5 */
    P_DETUNE      = 2,  /* 0..100 */
    P_PW          = 3,  /* 0..100 (contextual engine param: PW / WT / FM IDX / FOLD / VOWEL / CHORD / DAMP) */
    P_SUB_LVL     = 4,  /* 0..100 */
    P_NOISE_LVL   = 5,  /* 0..100 */
    P_F1_CUTOFF   = 6,  /* Hz 40..12500 */
    P_F1_RES      = 7,  /* 0..100 */
    P_F1_TYPE     = 8,  /* 0=LP 1=BP 2=HP 3=NOTCH */
    P_F2_CUTOFF   = 9,  /* Hz 40..12500 */
    P_F2_RES      = 10, /* 0..100 */
    P_F2_TYPE     = 11, /* 0=LP 1=BP 2=HP 3=NOTCH */
    P_F_ROUTE     = 12, /* 0=SER 1=PAR 2=SPLIT */
    P_F_ENV_AMT   = 13, /* -100..100 */
    P_ATK         = 14, /* 0..100 */
    P_DEC         = 15, /* 0..100 */
    P_SUS         = 16, /* 0..100 */
    P_REL         = 17, /* 0..100 */
    P_F_ATK       = 18, /* 0..100 */
    P_F_DEC       = 19, /* 0..100 */
    P_F_SUS       = 20, /* 0..100 */
    P_F_REL       = 21, /* 0..100 */
    P_LFO_RATE    = 22, /* 0..100 mapped from 0.1..20 Hz */
    P_LFO_DEPTH   = 23, /* 0..100 */
    P_DELAY_MIX   = 24, /* 0..100 */
    P_DELAY_TIME  = 25, /* 5..100 */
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
    P_OSC_BAL     = 38, /* 0..100 */
    P_OSC2_SEMI   = 39, /* -24..24 */
    P_SPREAD      = 40, /* 0..100 */
    /* v9 FX & Master Stage */
    P_SHIMMER     = 41, /* 0..100 */
    P_CLOUD       = 42, /* 0..100 */
    P_FEEDBACK    = 43, /* 0..95 */
    P_SPACE_ERA   = 44, /* 0=PLATE 1=HALL 2=COSMOS 3=ARENA 4=FREEZE */
    P_SAT_MODE    = 45, /* 0=SOFT 1=TUBE 2=HARD 3=OFF */
    P_GATE_SHAPE  = 46, /* 0..19 */
    P_GATE_DEPTH  = 47, /* 0..100 */
    P_GATE_SMOOTH = 48, /* 0..90 */
    P_GATE_RATE   = 49, /* 0=1/2 1=1/4 2=3/16D 3=1/8 4=1/8T 5=1/16 6=1/16T 7=1/32 */
    P_TILT        = 50, /* -7..7 */
    P_WIDTH       = 51, /* 0..200 */
    P_PUNCH       = 52, /* 0..100 */
    /* v9 Synth & Filter Extensions */
    P_SUB_WAVE    = 53, /* 0=SQR 1=SIN 2=TRI */
    P_RING_MOD    = 54, /* 0..100 */
    P_OSC_SYNC    = 55, /* 0/1 */
    P_FM_AMT      = 56, /* 0..100 */
    P_UNI_PAN     = 57, /* 0..100 */
    P_F_BALANCE   = 58, /* 0..100 */
    P_F_KEYFOLLOW = 59, /* 0..100 */
    P_F2_ENV      = 60, /* -100..100 */
    P_VEL_SENS    = 61, /* 0..100 */
    /* v9 4-LFO Matrix & Swarm */
    P_LFO1_WAVE   = 62, /* 0..5 */
    P_LFO1_TARGET = 63, /* 0..23 */
    P_LFO2_RATE   = 64, /* 0.1..20 Hz */
    P_LFO2_DEPTH  = 65, /* 0..100 */
    P_LFO2_WAVE   = 66, /* 0..5 */
    P_LFO2_TARGET = 67, /* 0..23 */
    P_LFO3_RATE   = 68, /* 0.1..20 Hz */
    P_LFO3_DEPTH  = 69, /* 0..100 */
    P_LFO3_WAVE   = 70, /* 0..5 */
    P_LFO3_TARGET = 71, /* 0..23 */
    P_LFO4_RATE   = 72, /* 0.1..20 Hz */
    P_LFO4_DEPTH  = 73, /* 0..100 */
    P_LFO4_WAVE   = 74, /* 0..5 */
    P_LFO4_TARGET = 75, /* 0..23 */
    P_SWARM_DEPTH = 76, /* 0..100 */
    P_SWARM_RATE  = 77, /* 1..80 */
    /* v9 Groove, Sidechain & Drum Bus */
    P_SWING       = 78, /* 50..75 */
    P_DUCK_AMT    = 79, /* 0..100 */
    P_DUCK_SRC    = 80, /* 0=BD 1=SD 2=CH 3=ALL */
    P_DUCK_REL    = 81, /* 60..480 ms */
    P_DRM_BUS     = 82, /* 0=CLEAN 1=WARM CON 2=PUNCH 3=CRUSH */
    P_DRM_LOOP    = 83, /* 0..3 => 1..4 bars (16..64 steps) */
    P_AUTO_FILL   = 84, /* 0=OFF 1=4B 2=8B 3=16B */
    /* v12: Global GLO 1/4 + GLO 4/4 + SEQ 2/4 Humanize + PITCH/MOD buttons */
    P_PAN_MODE    = 85, /* 0=STEREO 1=WIDE 2=MONO */
    P_LIM_MODE    = 86, /* 0=GENTLE 1=TIGHT 2=LOUD */
    P_HUMANIZE    = 87, /* 0..100% drum humanize */
    P_MASTER_TUNE = 88, /* -12..+12 ST */
    P_PITCH_BEND  = 89, /* -1..+1 (+/-2 ST) */
    P_MOD_WHEEL   = 90, /* 0..1 */
    /* v13: Mod wheel destination & live Perform punch-in FX */
    P_MOD_DEST    = 91, /* 0=CUTOFF 1=VIBRATO 2=RESO 3=DRIVE 4=CHORUS 5=PW/WT 6=PITCH 7=TREMOLO */
    P_PERF_FX     = 92, /* 0=OFF 1..16 punch-in FX */
    /* v17: Independent per-track FX sends & lightweight Arp/Prog voice overrides */
    P_SYNTH_FX_SEND = 93, /* 0..100 */
    P_ARP_FX_SEND   = 94, /* 0..100 */
    P_PROG_FX_SEND  = 95, /* 0..100 */
    P_ARP_VOICE     = 96, /* -1=SAME AS SYNTH, 0..11 engine */
    P_ARP_CUTOFF    = 97, /* 0..100 (cutoff multiplier) */
    P_ARP_DECAY     = 98, /* 0..100 (decay/release multiplier) */
    P_PROG_VOICE    = 99, /* -1=SAME AS SYNTH, 0..11 engine */
    P_PROG_CUTOFF   = 100,/* 0..100 (cutoff multiplier) */
    P_PROG_DECAY    = 101,/* 0..100 (decay/release multiplier) */
    /* v18: Independent per-track Delay, Reverb & Drive sends (zero extra CPU tanks!) */
    P_SYNTH_DLY_SEND = 102, /* 0..100 */
    P_ARP_DLY_SEND   = 103, /* 0..100 */
    P_PROG_DLY_SEND  = 104, /* 0..100 */
    P_SYNTH_REV_SEND = 105, /* 0..100 */
    P_ARP_REV_SEND   = 106, /* 0..100 */
    P_PROG_REV_SEND  = 107, /* 0..100 */
    P_SYNTH_DRIVE    = 108, /* 0..100 */
    P_ARP_DRIVE      = 109, /* 0..100 */
    P_PROG_DRIVE     = 110, /* 0..100 */
    P_COUNT          = 111
};

typedef struct {
    int active;
    int held;
    int midi;
    int track;       /* 0=SYNTH 1=ARP 2=PROG */
    float cur_midi;
    float vel;
    float phase[5];
    float phase2[5];
    float chord_ph[4];
    float sub_phase;
    float mod_phase;
    float form_p1, form_p2;
    float drift_seed;
    float env;
    int env_stage;   /* 0=idle 1=A 2=D 3=S 4=R */
    float fenv;
    int fenv_stage;
    /* Stereo dual SVF states */
    float f1_lp_l, f1_bp_l, f1_lp_r, f1_bp_r;
    float f2_lp_l, f2_bp_l, f2_lp_r, f2_bp_r;
    /* Karplus-Strong physical string buffer (PLUCK engine) */
    float ks_buf[KS_MAX_LEN];
    int ks_pos;
    int ks_len;
    float ks_prev;
    float last_l, last_r;
    uint32_t age;
} Voice;

typedef struct {
    int active;
    int voice_idx;
    float phase;
    float phase2;
    float metal_ph[6];
    float env;
    float body_env;
    float snap_env;
    float pitch_env;
    float click_env;
    float age_s;
    float tone;
    float decay;
    float env_mul;
    float body_mul;
    float snap_mul;
    float level;
    float bp_s1, bp_s2;
    float bp_l, bp_b;
    float hp_s1, hp_s2;
} DrumHit;

/* Trance Gate 16-step patterns matching Python GATE_SHAPES[20] (v19: +8 IDM/Euclid/Poly shapes) */
static const float GATE_PATS[20][16] = {
    {1,1,1,1, 1,1,1,1, 1,1,1,1, 1,1,1,1}, /* 0 OFF */
    {0,0.35f,0.85f,1, 0,0.35f,0.85f,1, 0,0.35f,0.85f,1, 0,0.35f,0.85f,1}, /* 1 1/16 PMP */
    {1,0,1,1, 0,1,1,0, 1,0,1,1, 0,1,0,1}, /* 2 TRANCE 1 */
    {1,1,0,1, 0,1,0,1, 1,0,1,1, 0,1,1,0}, /* 3 TRANCE 2 */
    {0.05f,0.4f,0.85f,1, 0.05f,0.4f,0.85f,1, 0.05f,0.4f,0.85f,1, 0.05f,0.4f,0.85f,1}, /* 4 SIDECHN */
    {1,0,0,0, 1,0,1,0, 1,0,0,0, 1,1,0,1}, /* 5 STUTTER */
    {1,0,1,0, 1,1,0,1, 1,0,1,0, 1,1,0,0}, /* 6 EURO */
    {1,0,0,1, 0,0,1,0, 0,1,0,0, 1,0,1,0}, /* 7 TRIPLET */
    {0,0,1,1, 0,0,1,1, 0,0,1,1, 0,0,1,1}, /* 8 OFFBEAT */
    {1,0,1,0, 1,0,0,1, 1,0,1,0, 1,0,0,1}, /* 9 GALLOP */
    {0,1,0,1, 1,0,1,0, 0,1,1,0, 1,0,1,1}, /* 10 SYNCOP */
    {1,1,1,0, 1,0,1,1, 1,1,0,1, 1,0,0,0}, /* 11 HLD CHOP */
    {1,0,1,0.3f, 0,1,1,0, 0.4f,0,1,0, 1,1,0.2f,1}, /* 12 IDM GLIT */
    {1,0,0,1, 0,0,1,0, 0,1,0,0, 1,0,0,0}, /* 13 EUC 5/16 */
    {1,0,1,0, 1,0,0,1, 0,1,0,1, 0,1,0,0}, /* 14 EUC 7/16 */
    {0.06f,0.18f,0.42f,0.95f, 0,0.20f,0.52f,1, 0.08f,0.25f,0.60f,1, 0,0.30f,0.72f,1}, /* 15 REV SWEL */
    {1,0,0,0, 0.7f,0,1,0, 0,0.45f,0,1, 0,0,0.85f,0}, /* 16 SCATTER */
    {0,0,1,0, 0.55f,0,0.25f,0, 0,0,1,0, 0.65f,0,0.35f,0.15f}, /* 17 DUB CHOP */
    {1,0.2f,1,0, 0.85f,0,1,0.4f, 1,0,0.7f,1, 0,1,0.25f,0.9f}, /* 18 ACID SQ */
    {1,0,0,0.8f, 0,1,0.65f,0, 0,1,0,0.9f, 1,0,0.6f,0}  /* 19 POLY 3:4 */
};

/* Chord interval tables (semitones above root) for ENG_CHORD */
/* Precomputed chord semitone frequency ratios (eliminates 4x powf per sample!) */
static const float CHORD_RATIO[8][4] = {
    {1.0f, 2.0f, 4.0f, 8.0f},
    {1.0f, 1.49830708f, 2.0f, 2.99661415f},
    {1.0f, 1.18920712f, 1.49830708f, 2.0f},
    {1.0f, 1.25992105f, 1.49830708f, 2.0f},
    {1.0f, 1.18920712f, 1.49830708f, 1.78179744f},
    {1.0f, 1.25992105f, 1.49830708f, 1.88774863f},
    {1.0f, 1.12246205f, 1.49830708f, 2.0f},
    {1.0f, 1.33483985f, 1.49830708f, 2.0f}
};

/* Authentic Starfish boot chime notes (MIDI) */
static const uint8_t BOOT_JINGLES[6][5] = {
    {60, 64, 67, 71, 74},
    {57, 60, 64, 67, 71},
    {62, 66, 69, 73, 76},
    {55, 62, 67, 71, 74},
    {65, 69, 72, 76, 79},
    {60, 67, 72, 74, 79}
};

static pthread_t g_audio_thread;
static volatile int g_running = 0;
static volatile int g_audio_err = 0;
static volatile float g_gain = 1.6f;

static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static float g_params[P_COUNT];
static Voice g_voices[MAX_VOICES];
static uint32_t g_voice_age = 1;

/* IDEAS Mode: True 8-track independent multi-timbral synth (1 dedicated voice + full params per track!) */
#define MT_TRACKS 8
static volatile int g_mt_mode = 0;
static volatile int g_mt_mute = 0;
static Voice g_mt_voices[MT_TRACKS];
static float g_mt_params[MT_TRACKS][P_COUNT];
static int   g_mt_inited[MT_TRACKS];
static float g_mt_vol[MT_TRACKS] = { 0.85f, 0.85f, 0.85f, 0.85f, 0.85f, 0.85f, 0.85f, 0.85f };
static float g_mt_pan[MT_TRACKS] = { 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f };
static float g_mt_sc[MT_TRACKS] = { 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f };
static float g_mt_mute_sm[MT_TRACKS] = { 1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f, 1.0f };

/* Independent full preset parameter banks for Track 1 (ARP) & Track 2 (PROG) */
static float g_trk_params[2][P_COUNT];
static int   g_trk_inited[2];
static int   g_trk_preset_active[2]; /* 0=follow global g_params (SAME), 1=own full preset */

static uint8_t g_drum_steps[DRUM_VOICES][DRUM_STEPS];
static uint8_t g_drum_mute[DRUM_VOICES];
static float g_drum_tune[DRUM_VOICES];   /* semitones -12..12 */
static float g_drum_decay[DRUM_VOICES];  /* pct 25..200 */
static float g_drum_tone[DRUM_VOICES];   /* pct 0..100 */
static float g_drum_vol[DRUM_VOICES];    /* linear 0..1 */
/* v13: Elektron-esque per-voice probability, ratchet retrig, micro-timing nudge & trig condition */
static uint8_t g_drum_prob[DRUM_VOICES];   /* 0..100 */
static uint8_t g_drum_retrig[DRUM_VOICES]; /* 1..4 */
static int8_t  g_drum_nudge[DRUM_VOICES];  /* -50..+50 % of step */
static uint8_t g_drum_cond[DRUM_VOICES];   /* 0=ALL 1=1:2 2=2:2 3=1:4 4=2:4 5=3:4 6=4:4 7=FILL 8=!FILL */
/* v14: Elektron per-step parameter locks (hold pad + turn PROB/RETRIG/NUDGE/COND) */
static uint8_t g_drum_plock_mask[DRUM_VOICES][DRUM_STEPS]; /* bit0=prob bit1=retrig bit2=nudge bit3=cond */
static uint8_t g_drum_s_prob[DRUM_VOICES][DRUM_STEPS];
static uint8_t g_drum_s_retrig[DRUM_VOICES][DRUM_STEPS];
static int8_t  g_drum_s_nudge[DRUM_VOICES][DRUM_STEPS];
static uint8_t g_drum_s_cond[DRUM_VOICES][DRUM_STEPS];
typedef struct { int active, voice, samples_left; float vel; } DrumSched;
#define DRUM_SCHED_MAX 48
static DrumSched g_drum_sched[DRUM_SCHED_MAX];
static DrumHit g_drum_hits[DRUM_VOICES];

static volatile int g_playing = 0;
static volatile int g_cur_step = 0;
static volatile int g_bar_counter = 0;
static volatile int g_fill_active = 0;
static float g_step_accum = 0.0f;
static float g_lfo_phase[NUM_LFOS];
static float g_lfo_sh[NUM_LFOS];
static float g_vib_phase = 0.0f;
static float g_swarm_phase = 0.0f;
static float g_gate_phase = 0.0f;
static float g_gate_env = 1.0f;
static float g_duck_env = 0.0f;
static float g_aftertouch = 0.0f;
static float g_at_smooth = 0.0f;
static float g_last_midi = 60.0f;
static int g_mono_stack[16];
static int g_mono_top = 0;
static uint32_t g_rng = 0x51A7F15Bu;

/* Stereo ping-pong Magneto/TimeLine tape delay + HP/LP tone damper + wow/flutter */
static float g_delay_l[DELAY_MAX_SAMPLES];
static float g_delay_r[DELAY_MAX_SAMPLES];
static int g_delay_pos = 0;
static float g_dly_lp_l = 0.0f, g_dly_lp_r = 0.0f;
static float g_dly_hp_l = 0.0f, g_dly_hp_r = 0.0f;
static float g_dly_wow_ph = 0.0f;

/* BigSky-class stereo pre-delay + 2x2 input diffusers + 8-line modulated Hadamard FDN tank */
#define REV_PD_LEN 4096
#define AP_IN1_L   211
#define AP_IN1_R   227
#define AP_IN2_L   337
#define AP_IN2_R   353
#define FDN_MAX    2704
static const int FDN_LENS[8] = { 1423, 1559, 1747, 1933, 2111, 2287, 2473, 2683 };
static float g_rev_pd_l[REV_PD_LEN], g_rev_pd_r[REV_PD_LEN];
static int g_rev_pd_w = 0;
static float g_ap_in1_l[AP_IN1_L], g_ap_in1_r[AP_IN1_R];
static float g_ap_in2_l[AP_IN2_L], g_ap_in2_r[AP_IN2_R];
static int g_ap_in1_lp = 0, g_ap_in1_rp = 0, g_ap_in2_lp = 0, g_ap_in2_rp = 0;
static float g_fdn[8][FDN_MAX];
static int g_fdn_w[8] = {0};
static float g_fdn_lp[8] = {0};
static float g_fdn_hp[8] = {0};
static float g_rev_mod_ph = 0.0f;
/* Click-free dual-grain stereo Shimmer (+12 st octave + +7 st fifth) */
static float g_shim_buf_l[SHIM_BUF_LEN], g_shim_buf_r[SHIM_BUF_LEN];
static int g_shim_w = 0;
static float g_shim_ph = 0.0f;
static float g_shim5_ph = 0.0f;
static float g_shim_hp_l = 0.0f, g_shim_hp_r = 0.0f;
static float g_shim_lp_l = 0.0f, g_shim_lp_r = 0.0f;
/* Per-sample FX parameter smoothers (eliminates knob stepping / zipper / stutter!) */
static float g_dly_mix_sm = 0.24f, g_dly_fb_sm = 0.36f;
static float g_rev_mix_sm = 0.34f, g_rev_fb_sm = 0.72f, g_rev_damp_sm = 0.34f;
static float g_shim_sm = 0.34f, g_cloud_sm = 0.40f;
static float g_rev_pd_sm = 1080.0f;

/* Master Tilt EQ & Drum Crush state */
static float g_tilt_lp_l = 0.0f, g_tilt_lp_r = 0.0f;
static float g_crush_hold = 0.0f;
static int g_crush_cnt = 0;

/* v13: Stereo BBD Chorus replacing Cloud (unity-gain additive modulation, zero volume drop!) */
#define CHOR_BUF_LEN 2048
static float g_chor_l[CHOR_BUF_LEN];
static float g_chor_r[CHOR_BUF_LEN];
static int g_chor_w = 0;
static float g_chor_ph = 0.0f;

/* v26: OXI Meta Eurorack + Tape + 4-Gate Perform Punch-In FX buffer */
#define PERF_BUF_LEN 65536
static float g_perf_l[PERF_BUF_LEN];
static float g_perf_r[PERF_BUF_LEN];
static float g_perf_dly_l[PERF_BUF_LEN];
static float g_perf_dly_r[PERF_BUF_LEN];
static int g_perf_w = 0;
static int g_perf_loop_start = 0;
static int g_perf_loop_pos = 0;
static int g_perf_loop_len = 0;
static float g_perf_rpos = 0.0f;
static int g_perf_prev = 0;
static float g_perf_tape_spd = 1.0f;
static float g_perf_sub_ph = 0.0f;
static float g_perf_sub_env = 0.0f;
static float g_perf_gate_ph = 0.0f;
static float g_perf_lp_l = 0.0f, g_perf_lp_r = 0.0f;
static float g_perf_hp_l = 0.0f, g_perf_hp_r = 0.0f;
static float g_perf_dly_hp_l = 0.0f, g_perf_dly_hp_r = 0.0f;
static float g_perf_dly_lp_l = 0.0f, g_perf_dly_lp_r = 0.0f;
static float g_perf_res_lp_l = 0.0f, g_perf_res_bp_l = 0.0f;
static float g_perf_res_lp_r = 0.0f, g_perf_res_bp_r = 0.0f;
static float g_perf_crush_l = 0.0f, g_perf_crush_r = 0.0f;
static int g_perf_crush_cnt = 0;
static float g_perf_mix = 0.0f;
static float g_perf_gate_sm = 1.0f;
static int g_perf_last_fx = 0;
static float g_perf_prog = 0.0f;
static float g_perf_tone_ph = 0.0f;
static float g_perf_shep_ph = 0.0f;
static float g_perf_shep_vph[5] = {0.0f, 0.0f, 0.0f, 0.0f, 0.0f};
static float g_perf_roll_ph = 0.0f;
static float g_perf_roll_env = 0.0f;
static float g_perf_bp_lp = 0.0f, g_perf_bp_bp = 0.0f;
static float g_perf_dry_rms = 0.0f, g_perf_wet_rms = 0.0f, g_perf_gain_sm = 1.0f;
static float g_prog_hp_x_l = 0.0f, g_prog_hp_y_l = 0.0f;
static float g_prog_hp_x_r = 0.0f, g_prog_hp_y_r = 0.0f;
static float g_prog_hp2_x_l = 0.0f, g_prog_hp2_y_l = 0.0f;
static float g_prog_hp2_x_r = 0.0f, g_prog_hp2_y_r = 0.0f;

/* v10: Hi-fi safety, LFO destination crossfade, DC blocker, bus comp, limiter, mutes, metronome */
static float g_mod_smooth[NUM_LFO_TARGETS];
static float g_gain_smooth = 1.0f;
static float g_f1_cut_sm = 3400.0f, g_f2_cut_sm = 7800.0f;
static float g_f1_res_sm = 28.0f, g_f2_res_sm = 14.0f;
static float g_dc_x_l = 0.0f, g_dc_y_l = 0.0f, g_dc_x_r = 0.0f, g_dc_y_r = 0.0f;
/* v15: Ear-safe 2-pole silk low-pass (~10.5 kHz) + 4-track auto-balance headroom */
static float g_air_lp1_l = 0.0f, g_air_lp2_l = 0.0f;
static float g_air_lp1_r = 0.0f, g_air_lp2_r = 0.0f;
static float g_auto_gain_sm = 1.0f;
static float g_comp_env = 0.0f;
static float g_lim_env = 1.0f;
static volatile float g_lim_gr = 0.0f;
static int   g_mute_mask = 0; /* bit0=SYNTH, bit1=ARP, bit2=PROG, bit3=DRUMS */
static float g_mute_sm[4] = {1.0f, 1.0f, 1.0f, 1.0f};
static float g_metro_phase = 0.0f, g_metro_env = 0.0f, g_metro_hz = 1200.0f;
static float g_band_lp = 0.0f, g_band_hp = 0.0f;
static volatile float g_band_low = 0.0f, g_band_mid = 0.0f, g_band_high = 0.0f;
static volatile float g_peak_l = 0.0f, g_peak_r = 0.0f;
/* v11/v12: Smooth delay time, voice-steal declicker, pitch/mod wheel smoothers */
static float g_dly_time_sm = 0.38f;
static float g_declick_l = 0.0f, g_declick_r = 0.0f;
static float g_pb_sm = 0.0f, g_mw_sm = 0.0f;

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
static volatile uint32_t g_active_notes_mask[4] = {0, 0, 0, 0}; /* lock-free 128-bit MIDI note LED bitmask */
static volatile uint32_t g_xruns = 0;
static volatile uint32_t g_load_pct = 0;
static volatile uint32_t g_worst_us = 0;

static inline float frand(void) {
    g_rng = g_rng * 1664525u + 1013904223u;
    return ((float)((g_rng >> 8) & 0xFFFFFF) / 8388608.0f) - 1.0f;
}

static inline float clampf(float x, float lo, float hi) {
    return x < lo ? lo : (x > hi ? hi : x);
}

static inline float sanitize(float x) {
    if (!isfinite(x)) return 0.0f;
    if (fabsf(x) < 1e-20f) return 0.0f;
    return x;
}

static inline float midi_to_hz(float m) {
    return 440.0f * exp2f((m - 69.0f) * (1.0f / 12.0f));
}

/* Fast Padé [3/2] tanh approximation (~8x faster than libm tanhf on Atom CPUs!) */
static inline float fast_tanh(float x) {
    if (x > 2.95f) return 0.995f;
    if (x < -2.95f) return -0.995f;
    float x2 = x * x;
    return x * (27.0f + x2) / (27.0f + 9.0f * x2);
}

/* Fast sine from normalized phase p in [0..1) (<0.0008 error, ~8x faster than sinf!) */
static inline float fast_sin01(float p) {
    int pi = (int)p;
    p -= (float)pi;
    if (p < 0.0f) p += 1.0f;
    float x = (p - 0.5f) * 2.0f; /* -1..1 */
    float y = 4.0f * x * (1.0f - fabsf(x));
    return -(y * (0.775f + 0.225f * fabsf(y)));
}

static inline float soft_clip(float x) {
    return fast_tanh(x);
}

/* Transparent soft-knee headroom limiter for clean FX tanks (linear up to +/-0.88) */
static inline float soft_knee_hifi(float x) {
    x = sanitize(x);
    float ax = fabsf(x);
    if (ax <= 0.88f) return x;
    float s = (x >= 0.0f) ? 1.0f : -1.0f;
    float excess = ax - 0.88f;
    return s * (0.88f + 0.32f * fast_tanh(excess * 2.5f));
}

/* PolyBLEP residual for anti-aliased saw/pulse/sync oscillators */
static inline float poly_blep(float t, float dt) {
    if (t < dt) {
        t /= dt;
        return t + t - t * t - 1.0f;
    } else if (t > 1.0f - dt) {
        t = (t - 1.0f) / dt;
        return t * t + t + t + 1.0f;
    }
    return 0.0f;
}

static inline float blep_saw(float p, float dt) {
    float s = 2.0f * p - 1.0f;
    return s - poly_blep(p, dt);
}

static inline float blep_sqr(float p, float pw, float dt) {
    /* Clamp pulse width away from 2*dt edges so PolyBLEP residuals never overlap & alias */
    float min_pw = fmaxf(0.08f, dt * 2.1f);
    if (min_pw > 0.48f) min_pw = 0.48f;
    float pwc = clampf(pw, min_pw, 1.0f - min_pw);
    float s = (p < pwc) ? 1.0f : -1.0f;
    s += poly_blep(p, dt);
    float p2 = p - pwc;
    if (p2 < 0.0f) p2 += 1.0f;
    s -= poly_blep(p2, dt);
    s *= 0.85f;
    /* Near Nyquist, smoothly blend toward pure sine for crystal-clean high bells/leads */
    if (dt > 0.12f) {
        float mix = clampf((dt - 0.12f) / 0.16f, 0.0f, 0.88f);
        s = s * (1.0f - mix) + sinf(p * 2.0f * (float)M_PI) * mix;
    }
    return s;
}

/* Distinct saturation waveshaper matching SAT_NAMES = [SOFT, TUBE, HARD, OFF] */
static inline float apply_sat(float x, int mode, float drive) {
    if (mode == 3 || drive <= 1.01f) return x;
    float xd = x * drive;
    if (mode == 0) return fast_tanh(xd) / (0.65f + 0.35f * fminf(drive, 3.0f) * 0.45f);
    if (mode == 1) {
        /* Warm asymmetric tube curve */
        float y = (xd >= 0.0f) ? fast_tanh(xd * 1.18f) : fast_tanh(xd * 0.82f);
        return y * 0.92f;
    }
    /* HARD diode crunch */
    float c = clampf(xd * 1.35f, -0.92f, 0.92f);
    return c * 0.95f;
}

static inline float eval_lfo(int shape, float ph, float sh_val) {
    switch (shape % NUM_LFO_SHAPES) {
        case 1:  return 1.0f - 4.0f * fabsf(ph - 0.5f);         /* TRI */
        case 2:  return ph * 2.0f - 1.0f;                        /* SAW UP */
        case 3:  return (ph < 0.5f) ? 1.0f : -1.0f;              /* SQUARE */
        case 4:  return 1.0f - ph * 2.0f;                        /* RMP DN */
        case 5:  return sh_val;                                  /* S&H */
        default: return sinf(ph * 2.0f * (float)M_PI);           /* SINE */
    }
}

static inline float env_rate(float pct, float min_sec, float max_sec) {
    float t = clampf(pct / 100.0f, 0.0f, 1.0f);
    float sec = min_sec + t * t * (max_sec - min_sec);
    return 1.0f / (sec * SAMPLE_RATE);
}

static inline float svf_f_from_hz(float cutoff_hz) {
    float fc = clampf(cutoff_hz, 40.0f, 11500.0f);
    return clampf(2.0f * fast_sin01(fc * (0.5f / SAMPLE_RATE)), 0.002f, 0.72f);
}

static inline float svf_q_from_res(float res_pct) {
    float q = 1.0f - clampf(res_pct / 100.0f, 0.0f, 0.90f) * 0.80f;
    return clampf(q, 0.19f, 1.0f);
}

static inline float svf_step_fq(float in, float f, float q, int ftype, float *lp, float *bp) {
    float hp = in - *lp - q * *bp;
    *bp += f * hp;
    if (fabsf(*bp) > 0.65f) *bp = fast_tanh(*bp * 0.55f) * 1.818f;
    *lp += f * *bp;
    *lp = sanitize(*lp);
    *bp = sanitize(*bp);
    if (*lp > 4.0f) *lp = 4.0f;
    else if (*lp < -4.0f) *lp = -4.0f;
    switch (ftype & 3) {
        case 1:  return *bp;
        case 2:  return hp;
        case 3:  return *lp + hp;
        default: return *lp;
    }
}

static float svf_step(float in, float cutoff_hz, float res_pct, int ftype, float *lp, float *bp) {
    return svf_step_fq(in, svf_f_from_hz(cutoff_hz), svf_q_from_res(res_pct), ftype, lp, bp);
}

static void init_default_params(void) {
    g_params[P_OSC_WAVE]    = 0.0f;
    g_params[P_UNISON]      = 3.0f;
    g_params[P_DETUNE]      = 28.0f;
    g_params[P_PW]          = 50.0f;
    g_params[P_SUB_LVL]     = 28.0f;
    g_params[P_NOISE_LVL]   = 8.0f;
    g_params[P_F1_CUTOFF]   = 1800.0f;
    g_params[P_F1_RES]      = 24.0f;
    g_params[P_F1_TYPE]     = 0.0f;
    g_params[P_F2_CUTOFF]   = 4200.0f;
    g_params[P_F2_RES]      = 14.0f;
    g_params[P_F2_TYPE]     = 0.0f;
    g_params[P_F_ROUTE]     = 0.0f;
    g_params[P_F_ENV_AMT]   = 48.0f;
    g_params[P_ATK]         = 12.0f;
    g_params[P_DEC]         = 35.0f;
    g_params[P_SUS]         = 72.0f;
    g_params[P_REL]         = 40.0f;
    g_params[P_F_ATK]       = 10.0f;
    g_params[P_F_DEC]       = 32.0f;
    g_params[P_F_SUS]       = 42.0f;
    g_params[P_F_REL]       = 38.0f;
    g_params[P_LFO_RATE]    = 11.0f;
    g_params[P_LFO_DEPTH]   = 12.0f;
    g_params[P_DELAY_MIX]   = 24.0f;
    g_params[P_DELAY_TIME]  = 42.0f;
    g_params[P_REVERB]      = 34.0f;
    g_params[P_DRIVE]       = 12.0f;
    g_params[P_SYNTH_LVL]   = 82.0f;
    g_params[P_DRUM_LVL]    = 78.0f;
    g_params[P_DRUM_KIT]    = 0.0f;
    g_params[P_BPM]         = 120.0f;
    g_params[P_VOICE_MODE]  = 0.0f;
    g_params[P_GLIDE]       = 0.0f;
    g_params[P_AT_DEST]     = 0.0f;
    g_params[P_POLY_MAX]    = 8.0f;
    g_params[P_PROG_LVL]    = 46.0f;
    g_params[P_ARP_LVL]     = 80.0f;
    g_params[P_OSC_BAL]     = 35.0f;
    g_params[P_OSC2_SEMI]   = 0.0f;
    g_params[P_SPREAD]      = 45.0f;
    g_params[P_SHIMMER]     = 34.0f;
    g_params[P_CLOUD]       = 40.0f;
    g_params[P_FEEDBACK]    = 36.0f;
    g_params[P_SPACE_ERA]   = 0.0f;
    g_params[P_SAT_MODE]    = 3.0f;
    g_params[P_GATE_SHAPE]  = 0.0f;
    g_params[P_GATE_DEPTH]  = 80.0f;
    g_params[P_GATE_SMOOTH] = 25.0f;
    g_params[P_GATE_RATE]   = 5.0f;
    g_params[P_TILT]        = 0.0f;
    g_params[P_WIDTH]       = 100.0f;
    g_params[P_PUNCH]       = 20.0f;
    g_params[P_SUB_WAVE]    = 0.0f;
    g_params[P_RING_MOD]    = 0.0f;
    g_params[P_OSC_SYNC]    = 0.0f;
    g_params[P_FM_AMT]      = 0.0f;
    g_params[P_UNI_PAN]     = 65.0f;
    g_params[P_F_BALANCE]   = 50.0f;
    g_params[P_F_KEYFOLLOW] = 50.0f;
    g_params[P_F2_ENV]      = 0.0f;
    g_params[P_VEL_SENS]    = 50.0f;
    g_params[P_LFO1_WAVE]   = 0.0f;
    g_params[P_LFO1_TARGET] = 0.0f;
    g_params[P_LFO2_RATE]   = 1.8f;
    g_params[P_LFO2_DEPTH]  = 0.0f;
    g_params[P_LFO2_WAVE]   = 0.0f;
    g_params[P_LFO2_TARGET] = 4.0f;
    g_params[P_LFO3_RATE]   = 0.6f;
    g_params[P_LFO3_DEPTH]  = 0.0f;
    g_params[P_LFO3_WAVE]   = 1.0f;
    g_params[P_LFO3_TARGET] = 6.0f;
    g_params[P_LFO4_RATE]   = 4.2f;
    g_params[P_LFO4_DEPTH]  = 0.0f;
    g_params[P_LFO4_WAVE]   = 5.0f;
    g_params[P_LFO4_TARGET] = 1.0f;
    g_params[P_SWARM_DEPTH] = 20.0f;
    g_params[P_SWARM_RATE]  = 16.0f;
    g_params[P_SWING]       = 50.0f;
    g_params[P_DUCK_AMT]    = 45.0f;
    g_params[P_DUCK_SRC]    = 0.0f;
    g_params[P_DUCK_REL]    = 280.0f;
    g_params[P_DRM_BUS]     = 1.0f;
    g_params[P_DRM_LOOP]    = 3.0f; /* 4 bars (64 steps) default loop */
    g_params[P_AUTO_FILL]   = 0.0f;
    g_params[P_MOD_DEST]    = 0.0f; /* 0=CUTOFF */
    g_params[P_PERF_FX]     = 0.0f; /* 0=OFF */
    /* v17: independent FX sends & lightweight Arp/Prog voice profiles */
    g_params[P_SYNTH_FX_SEND] = 100.0f;
    g_params[P_ARP_FX_SEND]   = 60.0f;
    g_params[P_PROG_FX_SEND]  = 40.0f;
    g_params[P_ARP_VOICE]     = -1.0f;
    g_params[P_ARP_CUTOFF]    = 75.0f;
    g_params[P_ARP_DECAY]     = 45.0f;
    g_params[P_PROG_VOICE]    = 3.0f; /* v24: Clean warm TRIANGLE pad (never copies heavy bass/hypersaw!) */
    g_params[P_PROG_CUTOFF]   = 48.0f;
    g_params[P_PROG_DECAY]    = 45.0f;
    /* v18/v24: independent per-track Delay/Reverb/Drive sends (PROG de-muddied!) */
    g_params[P_SYNTH_DLY_SEND] = 80.0f;
    g_params[P_ARP_DLY_SEND]   = 100.0f;
    g_params[P_PROG_DLY_SEND]  = 15.0f;
    g_params[P_SYNTH_REV_SEND] = 75.0f;
    g_params[P_ARP_REV_SEND]   = 45.0f;
    g_params[P_PROG_REV_SEND]  = 45.0f;
    g_params[P_SYNTH_DRIVE]    = 0.0f;
    g_params[P_ARP_DRIVE]      = 0.0f;
    g_params[P_PROG_DRIVE]     = 0.0f;

    memset(g_drum_steps, 0, sizeof(g_drum_steps));
    memset(g_drum_mute, 0, sizeof(g_drum_mute));
    memset(g_drum_sched, 0, sizeof(g_drum_sched));
    memset(g_chor_l, 0, sizeof(g_chor_l));
    memset(g_chor_r, 0, sizeof(g_chor_r));
    memset(g_perf_l, 0, sizeof(g_perf_l));
    memset(g_perf_r, 0, sizeof(g_perf_r));
    memset(g_perf_dly_l, 0, sizeof(g_perf_dly_l));
    memset(g_perf_dly_r, 0, sizeof(g_perf_dly_r));
    for (int i = 0; i < DRUM_VOICES; i++) {
        g_drum_tune[i] = 0.0f;
        g_drum_decay[i] = 100.0f;
        g_drum_tone[i] = 60.0f;
        g_drum_vol[i] = 0.92f;
        g_drum_prob[i] = 100;
        g_drum_retrig[i] = 1;
        g_drum_nudge[i] = 0;
        g_drum_cond[i] = 0;
    }
    for (int b = 0; b < 4; b++) {
        int off = b * 16;
        g_drum_steps[0][off + 0] = g_drum_steps[0][off + 4] = g_drum_steps[0][off + 8] = g_drum_steps[0][off + 12] = 1;
        g_drum_steps[1][off + 4] = g_drum_steps[1][off + 12] = 1;
        for (int s = 0; s < 16; s += 2) g_drum_steps[2][off + s] = 1;
        g_drum_steps[3][off + 2] = g_drum_steps[3][off + 10] = 1;
        g_drum_steps[6][off + 6] = g_drum_steps[6][off + 14] = 1;
    }
}

static void ks_excite(Voice *v, int midi) {
    float hz = clampf(midi_to_hz((float)midi), 80.0f, 3200.0f);
    int len = (int)(SAMPLE_RATE / hz);
    if (len < 16) len = 16;
    if (len >= KS_MAX_LEN) len = KS_MAX_LEN - 1;
    v->ks_len = len;
    v->ks_pos = 0;
    v->ks_prev = 0.0f;
    for (int i = 0; i < len; i++) {
        v->ks_buf[i] = frand() * 0.82f;
    }
}

/* v15: 20 Authentic Iconic Drum Machine Kits
 * 0:TR-808 1:TR-909 2:TR-707 3:TR-626 4:TR-606 5:TR-1000 6:LINNDRUM 7:LM-1 8:OBERHEIM DMX 9:ROLAND R-100
 * 10:CR-78 11:EDM PUNCH 12:IDM GLITCH 13:AMBIENT AIR 14:EDM+AMBI 15:SOFT FELT 16:LO-FI DUST 17:ELECTRO 18:DNB JUNGLE 19:INDUSTRIAL */
static const float KIT_BASE[20] = {
    0.96f, 1.04f, 1.08f, 1.04f, 1.12f, 0.98f, 0.94f, 0.96f, 0.88f, 1.10f,
    1.16f, 0.95f, 1.28f, 0.84f, 0.92f, 0.80f, 0.88f, 0.84f, 1.18f, 0.76f
};
static const float KIT_DEC[20] = {
    1.62f, 0.94f, 0.72f, 0.78f, 0.70f, 1.02f, 0.88f, 0.84f, 1.08f, 0.74f,
    0.82f, 1.06f, 0.52f, 1.38f, 1.18f, 1.25f, 0.86f, 1.28f, 0.62f, 0.95f
};
static const float KIT_GAIN[20] = {
    1.08f, 1.10f, 0.98f, 0.98f, 0.96f, 1.08f, 1.04f, 1.00f, 1.04f, 0.96f,
    0.84f, 1.10f, 0.92f, 0.56f, 0.88f, 0.52f, 0.90f, 1.04f, 1.06f, 1.02f
};
/* Click / transient punch strength */
static const float KIT_SOFT[20] = {
    0.32f, 1.22f, 1.00f, 0.96f, 0.85f, 1.18f, 1.05f, 0.92f, 1.08f, 1.10f,
    0.55f, 1.25f, 1.20f, 0.24f, 0.68f, 0.20f, 0.54f, 0.95f, 1.15f, 1.22f
};
/* Noise low-pass smoothing coefficient (lower = warmer / darker, higher = crisper — ALWAYS ear-safe!) */
static const float KIT_HLC[20] = {
    0.38f, 0.50f, 0.48f, 0.42f, 0.46f, 0.48f, 0.40f, 0.36f, 0.42f, 0.46f,
    0.28f, 0.48f, 0.52f, 0.20f, 0.26f, 0.16f, 0.24f, 0.44f, 0.50f, 0.42f
};

static void trigger_drum(int v, float vel) {
    if (v < 0 || v >= DRUM_VOICES || g_drum_mute[v]) return;
    int kit = ((int)g_params[P_DRUM_KIT]) % 20;
    if (kit < 0) kit += 20;
    float kp = KIT_BASE[kit] * powf(2.0f, g_drum_tune[v] / 12.0f);
    float kd = KIT_DEC[kit] * clampf(g_drum_decay[v] / 100.0f, 0.25f, 2.2f);
    float kt = clampf((g_drum_tone[v] / 100.0f) * KIT_SOFT[kit], 0.04f, 1.0f);

    /* Authentic hi-hat choke: closed hat quickly chokes open hat */
    if (v == 2 && g_drum_hits[3].active) {
        g_drum_hits[3].env_mul = expf(-1.0f / (0.014f * SAMPLE_RATE));
    }

    DrumHit *h = &g_drum_hits[v];
    h->active = 1;
    h->voice_idx = v;
    h->phase = 0.0f;
    h->phase2 = 0.0f;
    for (int m = 0; m < 6; m++) h->metal_ph[m] = (float)m * 0.137f;
    h->env = 1.0f;
    h->body_env = 1.0f;
    h->snap_env = 1.0f;
    h->pitch_env = 1.0f;
    h->click_env = 1.0f;
    h->age_s = 0.0f;
    h->tone = kt;
    h->level = vel * g_drum_vol[v] * KIT_GAIN[kit];
    h->bp_s1 = 0.0f;
    h->bp_s2 = 0.0f;
    h->bp_l = 0.0f;
    h->bp_b = 0.0f;
    h->hp_s1 = 0.0f;
    h->hp_s2 = 0.0f;

    if (vel > 0.05f) {
        float dp = clampf(vel * (0.4f + 0.6f * KIT_GAIN[kit]), 0.15f, 1.0f);
        if (dp > g_drum_pulse) g_drum_pulse = dp;
        if (dp > g_drum_levels[v]) g_drum_levels[v] = dp;
        if (dp * 0.6f > g_peak_env) g_peak_env = dp * 0.6f;
        /* Sidechain ducking trigger */
        int dsrc = ((int)g_params[P_DUCK_SRC]) & 3;
        if ((dsrc == 0 && v == 0) || (dsrc == 1 && v == 1) || (dsrc == 2 && v == 2) || dsrc == 3) {
            if (dp > g_duck_env) g_duck_env = dp;
        }
    }

    float body_dec = 0.11f;
    float snap_dec = 0.14f;
    switch (v) {
        case 0:
            if (kit == 0) { h->tone = 52.0f * (kp / 0.96f); h->decay = 0.34f * kd; }      /* TR-808 deep long sub boom */
            else if (kit == 1) { h->tone = 51.0f * kp; h->decay = 0.25f * kd; }           /* TR-909 punchy club kick */
            else { h->tone = 50.0f * kp; h->decay = 0.26f * kd; }
            break;
        case 1:
            if (kit == 0) { h->tone = 180.0f * (kp / 0.96f); h->decay = 0.21f * kd; body_dec = 0.095f * kd; snap_dec = 0.19f * kd; } /* TR-808 dual-T + snappy */
            else if (kit == 1) { h->tone = 186.0f * kp; h->decay = 0.20f * kd; body_dec = 0.082f * kd; snap_dec = 0.175f * kd; }     /* TR-909 fat punch + crisp wires */
            else { h->tone = 190.0f * kp; h->decay = 0.19f * kd; body_dec = 0.088f * kd; snap_dec = 0.165f * kd; }
            break;
        case 2: h->tone = 440.0f * kp; h->decay = (kit == 0 ? 0.042f : kit == 1 ? 0.046f : 0.048f) * kd; break; /* CH */
        case 3: h->tone = 390.0f * kp; h->decay = (kit == 0 ? 0.28f  : kit == 1 ? 0.26f  : 0.24f)  * kd; break; /* OH */
        case 4: h->tone = (kit == 0 ? 96.0f : kit == 1 ? 108.0f : 112.0f) * kp; h->decay = 0.24f * kd; break;   /* LT */
        case 5: h->tone = (kit == 0 ? 162.0f : kit == 1 ? 174.0f : 180.0f) * kp; h->decay = 0.18f * kd; break;  /* HT */
        case 6: h->tone = 340.0f * kp; h->decay = (kit == 0 ? 0.21f : kit == 1 ? 0.17f : 0.16f) * kd; break;    /* CP */
        default: h->tone = (kit == 0 ? 1640.0f : kit == 1 ? 920.0f : 780.0f) * kp; h->decay = (kit == 0 ? 0.036f : 0.055f) * kd; break; /* RS */
    }
    h->env_mul  = expf(-1.0f / (fmaxf(0.014f, h->decay) * SAMPLE_RATE));
    h->body_mul = expf(-1.0f / (fmaxf(0.025f, body_dec) * SAMPLE_RATE));
    h->snap_mul = expf(-1.0f / (fmaxf(0.030f, snap_dec) * SAMPLE_RATE));
}

/* ==================== v25: 16-SLOT RAM-PRELOADED WAV SAMPLER (ELEKTRON-STYLE) ==================== */
#define SMP_SLOTS      16
#define SMP_VOICES     16
#define SMP_MAX_FRAMES (48000 * 8) /* max 8s per slot (~1.5 MB mono float max) */
#define SMP_DLY_LEN    24000       /* 0.5s stereo slap/echo buffer */
#define SMP_REV_LEN    4096        /* velvet room comb buffer */

typedef struct {
    float   *pcm;        /* mono/interleaved normalized float PCM (NULL = empty) */
    int      frames;
    int      ch;         /* 1=mono, 2=stereo */
    uint32_t sample_rate;
} SmpSlot;

typedef struct {
    int   active;
    int   slot;
    double pos;
    double end_pos;
    double rate;
    float vel;
    float env;
    float atk_inc;
    float dec_mul;
    int   atk_phase;
    int   fade_out_rem;  /* click-free steal fade */
    float drive;
    float crush_bits;
    float crush_hold;
    int   crush_cnt;
    float cut_k;
    float res_k;
    float lp1, lp2, bp;
    float pan_l, pan_r;
    float vol;
    float cho_mix;
    float rev_send;
    float dly_send;
    float cho_ph;
} SmpVoice;

static SmpSlot   g_smp_slots[SMP_SLOTS];
static SmpVoice  g_smp_voices[SMP_VOICES];
static float     g_smp_dly_l[SMP_DLY_LEN];
static float     g_smp_dly_r[SMP_DLY_LEN];
static int       g_smp_dly_w = 0;
static float     g_smp_rev_l[SMP_REV_LEN];
static float     g_smp_rev_r[SMP_REV_LEN];
static int       g_smp_rev_w = 0;

static void smp_render_sample(float *out_l, float *out_r) {
    float mix_l = 0.0f, mix_r = 0.0f;
    float rev_in_l = 0.0f, rev_in_r = 0.0f;
    float dly_in_l = 0.0f, dly_in_r = 0.0f;
    for (int vi = 0; vi < SMP_VOICES; vi++) {
        SmpVoice *v = &g_smp_voices[vi];
        if (!v->active) continue;
        SmpSlot *sl = &g_smp_slots[v->slot];
        if (!sl->pcm || sl->frames < 2 || v->pos >= v->end_pos) {
            v->active = 0;
            continue;
        }
        int i0 = (int)v->pos;
        float fr = (float)(v->pos - (double)i0);
        int i1 = (i0 + 1 < sl->frames) ? (i0 + 1) : i0;
        float s_l, s_r;
        if (sl->ch == 2) {
            s_l = sl->pcm[i0 * 2]     + (sl->pcm[i1 * 2]     - sl->pcm[i0 * 2])     * fr;
            s_r = sl->pcm[i0 * 2 + 1] + (sl->pcm[i1 * 2 + 1] - sl->pcm[i0 * 2 + 1]) * fr;
        } else {
            float m = sl->pcm[i0] + (sl->pcm[i1] - sl->pcm[i0]) * fr;
            s_l = s_r = m;
        }
        v->pos += v->rate;

        /* Attack / Decay envelope + click-free voice-steal fade-out */
        if (v->atk_phase) {
            v->env += v->atk_inc;
            if (v->env >= 1.0f) { v->env = 1.0f; v->atk_phase = 0; }
        } else {
            v->env *= v->dec_mul;
        }
        float fg = 1.0f;
        if (v->fade_out_rem > 0) {
            fg = (float)v->fade_out_rem / 128.0f;
            v->fade_out_rem--;
            if (v->fade_out_rem == 0) v->active = 0;
        }
        /* Gentle 3 ms end-of-sample fade to avoid pops */
        double rem = v->end_pos - v->pos;
        if (rem < 144.0) fg *= clampf((float)(rem / 144.0), 0.0f, 1.0f);
        if (v->env < 0.0004f) { v->active = 0; continue; }

        float mono = 0.5f * (s_l + s_r);
        /* Bitcrush when enabled */
        if (v->crush_bits > 0.02f) {
            int hold_n = 1 + (int)(v->crush_bits * 10.0f);
            if (++v->crush_cnt >= hold_n) {
                v->crush_cnt = 0;
                float q = 256.0f - v->crush_bits * 236.0f;
                if (q < 8.0f) q = 8.0f;
                v->crush_hold = floorf(mono * q) / q;
            }
            mono = v->crush_hold;
            s_l = s_r = mono;
        }
        /* Soft drive saturation */
        if (v->drive > 1.01f) {
            float drv = v->drive;
            s_l = fast_tanh(s_l * drv) / fast_tanh(drv);
            s_r = fast_tanh(s_r * drv) / fast_tanh(drv);
        }
        /* 2-pole State Variable Low-Pass Filter with resonance */
        float f_in = 0.5f * (s_l + s_r);
        float hp = f_in - v->lp1 - v->res_k * v->bp;
        v->bp = sanitize(v->bp + v->cut_k * hp);
        v->lp1 = sanitize(v->lp1 + v->cut_k * v->bp);
        if (fabsf(v->bp) > 1.2f) v->bp = fast_tanh(v->bp * 0.7f) * 1.4f;
        float diff = (s_l - s_r) * 0.5f;
        float fl = v->lp1 + diff * 0.5f;
        float fr_s = v->lp1 - diff * 0.5f;

        /* Subtle stereo chorus spread */
        if (v->cho_mix > 0.01f) {
            v->cho_ph += 0.00018f;
            if (v->cho_ph >= 1.0f) v->cho_ph -= 1.0f;
            float w = fast_sin01(v->cho_ph) * v->cho_mix * 0.28f;
            float tl = fl * (1.0f + w) + fr_s * w * 0.3f;
            float tr = fr_s * (1.0f - w) + fl * w * 0.3f;
            fl = tl; fr_s = tr;
        }

        float amp = v->env * fg * v->vel * v->vol;
        float ol = fl * v->pan_l * amp;
        float or_s = fr_s * v->pan_r * amp;
        mix_l += ol;
        mix_r += or_s;
        rev_in_l += ol * v->rev_send;
        rev_in_r += or_s * v->rev_send;
        dly_in_l += ol * v->dly_send;
        dly_in_r += or_s * v->dly_send;
    }

    /* Warm stereo delay return (ping-pong 180 ms / 270 ms feel) */
    int d_rd_l = (g_smp_dly_w + SMP_DLY_LEN - 14400) % SMP_DLY_LEN;
    int d_rd_r = (g_smp_dly_w + SMP_DLY_LEN - 18000) % SMP_DLY_LEN;
    float dl = g_smp_dly_l[d_rd_l];
    float dr = g_smp_dly_r[d_rd_r];
    g_smp_dly_l[g_smp_dly_w] = sanitize(dly_in_l + dr * 0.42f);
    g_smp_dly_r[g_smp_dly_w] = sanitize(dly_in_r + dl * 0.42f);
    if (++g_smp_dly_w >= SMP_DLY_LEN) g_smp_dly_w = 0;

    /* Silky velvet room reverb return */
    int r_rd_l = (g_smp_rev_w + SMP_REV_LEN - 3313) & (SMP_REV_LEN - 1);
    int r_rd_r = (g_smp_rev_w + SMP_REV_LEN - 3917) & (SMP_REV_LEN - 1);
    float rl = g_smp_rev_l[r_rd_l];
    float rr = g_smp_rev_r[r_rd_r];
    g_smp_rev_l[g_smp_rev_w] = sanitize(rev_in_l * 0.6f + rl * 0.68f);
    g_smp_rev_r[g_smp_rev_w] = sanitize(rev_in_r * 0.6f + rr * 0.68f);
    g_smp_rev_w = (g_smp_rev_w + 1) & (SMP_REV_LEN - 1);

    *out_l += mix_l + dl * 0.45f + rl * 0.48f;
    *out_r += mix_r + dr * 0.45f + rr * 0.48f;
}

static void stream_push_audio(const float *out_lr, int frames);

static void render_block(float *out_lr, int frames) {
    pthread_mutex_lock(&g_lock);

    int eng = ((int)g_params[P_OSC_WAVE]) % NUM_ENGINES;
    if (eng < 0) eng += NUM_ENGINES;
    /* Cap unison at 4 voices max for smooth real-time headroom on Maschine+ Atom CPU */
    int uni = (int)clampf(g_params[P_UNISON], 1.0f, 4.0f);
    int pan_mode = ((int)g_params[P_PAN_MODE]) % 3;
    int lim_mode = ((int)g_params[P_LIM_MODE]) % 3;
    float humanize = clampf(g_params[P_HUMANIZE] / 100.0f, 0.0f, 1.0f);
    float master_tune = clampf(g_params[P_MASTER_TUNE], -12.0f, 12.0f);
    float pb_tgt = clampf(g_params[P_PITCH_BEND], -1.0f, 1.0f);
    float mw_tgt = clampf(g_params[P_MOD_WHEEL], 0.0f, 1.0f);
    float det_base = g_params[P_DETUNE] / 100.0f;
    float pw_base = clampf(g_params[P_PW] / 100.0f, 0.04f, 0.96f);
    float sub_base = g_params[P_SUB_LVL] / 100.0f;
    float noi_base = g_params[P_NOISE_LVL] / 100.0f;
    int sub_wave = ((int)g_params[P_SUB_WAVE]) % 3;
    float ring_base = clampf(g_params[P_RING_MOD] / 100.0f, 0.0f, 1.0f);
    int osc_sync_on = (g_params[P_OSC_SYNC] > 0.5f) ? 1 : 0;
    float fm_base = clampf(g_params[P_FM_AMT] / 100.0f, 0.0f, 1.0f);
    float uni_pan = clampf(g_params[P_UNI_PAN] / 100.0f, 0.0f, 1.0f);

    float f1_cut = g_params[P_F1_CUTOFF];
    float f1_res_base = g_params[P_F1_RES];
    int f1_type = (int)g_params[P_F1_TYPE];
    float f2_cut = g_params[P_F2_CUTOFF];
    float f2_res_base = g_params[P_F2_RES];
    int f2_type = (int)g_params[P_F2_TYPE];
    int f_route = ((int)g_params[P_F_ROUTE]) % 3;
    float f_bal_base = clampf(g_params[P_F_BALANCE] / 100.0f, 0.0f, 1.0f);
    float f_kf = clampf(g_params[P_F_KEYFOLLOW] / 100.0f, 0.0f, 1.0f);
    float f_env_amt = g_params[P_F_ENV_AMT] / 100.0f;
    float f2_env_amt = g_params[P_F2_ENV] / 100.0f;
    float vel_sens = clampf(g_params[P_VEL_SENS] / 100.0f, 0.0f, 1.0f);

    float a_rate = env_rate(g_params[P_ATK], 0.003f, 2.2f);
    float d_rate = env_rate(g_params[P_DEC], 0.02f, 2.8f);
    float sus_lvl = clampf(g_params[P_SUS] / 100.0f, 0.0f, 1.0f);
    float r_rate = env_rate(g_params[P_REL], 0.015f, 3.5f);

    float fa_rate = env_rate(g_params[P_F_ATK], 0.003f, 1.8f);
    float fd_rate = env_rate(g_params[P_F_DEC], 0.02f, 2.2f);
    float fsus_lvl = clampf(g_params[P_F_SUS] / 100.0f, 0.0f, 1.0f);
    float fr_rate = env_rate(g_params[P_F_REL], 0.02f, 2.8f);

    /* 4 independent LFO configs */
    float lfo_hz[NUM_LFOS] = {
        clampf((g_params[P_LFO_RATE] / 100.0f) * 20.0f, 0.08f, 20.0f),
        clampf(g_params[P_LFO2_RATE], 0.08f, 20.0f),
        clampf(g_params[P_LFO3_RATE], 0.08f, 20.0f),
        clampf(g_params[P_LFO4_RATE], 0.08f, 20.0f),
    };
    float lfo_dep[NUM_LFOS] = {
        clampf(g_params[P_LFO_DEPTH] / 100.0f, 0.0f, 1.0f),
        clampf(g_params[P_LFO2_DEPTH] / 100.0f, 0.0f, 1.0f),
        clampf(g_params[P_LFO3_DEPTH] / 100.0f, 0.0f, 1.0f),
        clampf(g_params[P_LFO4_DEPTH] / 100.0f, 0.0f, 1.0f),
    };
    int lfo_wav[NUM_LFOS] = {
        ((int)g_params[P_LFO1_WAVE]) % NUM_LFO_SHAPES,
        ((int)g_params[P_LFO2_WAVE]) % NUM_LFO_SHAPES,
        ((int)g_params[P_LFO3_WAVE]) % NUM_LFO_SHAPES,
        ((int)g_params[P_LFO4_WAVE]) % NUM_LFO_SHAPES,
    };
    int lfo_tgt[NUM_LFOS] = {
        ((int)g_params[P_LFO1_TARGET]) % NUM_LFO_TARGETS,
        ((int)g_params[P_LFO2_TARGET]) % NUM_LFO_TARGETS,
        ((int)g_params[P_LFO3_TARGET]) % NUM_LFO_TARGETS,
        ((int)g_params[P_LFO4_TARGET]) % NUM_LFO_TARGETS,
    };
    float swarm_dep = clampf(g_params[P_SWARM_DEPTH] / 100.0f, 0.0f, 1.0f);
    float swarm_hz = clampf(g_params[P_SWARM_RATE] * 0.05f, 0.05f, 4.0f);

    float dly_mix_base = clampf(g_params[P_DELAY_MIX] / 100.0f, 0.0f, 0.88f);
    float dly_time_base = clampf(g_params[P_DELAY_TIME] / 100.0f, 0.05f, 0.95f);
    float dly_fb = clampf(g_params[P_FEEDBACK] / 100.0f, 0.0f, 0.93f);
    float rev_mix_base = clampf(g_params[P_REVERB] / 100.0f, 0.0f, 0.90f);
    float shim_base = clampf(g_params[P_SHIMMER] / 100.0f, 0.0f, 1.0f);
    float cloud_base = clampf(g_params[P_CLOUD] / 100.0f, 0.0f, 1.0f);
    int space_era = ((int)g_params[P_SPACE_ERA]) % 5;
    int sat_mode = ((int)g_params[P_SAT_MODE]) & 3;
    float drive_base = 1.0f + (g_params[P_DRIVE] / 100.0f) * 3.8f;

    int gate_shape = ((int)g_params[P_GATE_SHAPE]) % 20;
    if (gate_shape < 0) gate_shape += 20;
    float gate_dep_base = clampf(g_params[P_GATE_DEPTH] / 100.0f, 0.0f, 1.0f);
    float gate_smooth = clampf(g_params[P_GATE_SMOOTH] / 90.0f, 0.0f, 1.0f);
    int gate_rate = ((int)g_params[P_GATE_RATE]) & 7;

    float synth_lvl = clampf(g_params[P_SYNTH_LVL] / 100.0f, 0.0f, 1.0f);
    float prog_lvl  = clampf(g_params[P_PROG_LVL] / 100.0f, 0.0f, 1.0f);
    float arp_lvl   = clampf(g_params[P_ARP_LVL] / 100.0f, 0.0f, 1.0f);
    float drum_lvl  = clampf(g_params[P_DRUM_LVL] / 100.0f, 0.0f, 1.0f);
    /* v17: Independent FX sends + Arp/Prog voice overrides */
    float synth_send = clampf(g_params[P_SYNTH_FX_SEND] / 100.0f, 0.0f, 1.0f);
    float arp_send   = clampf(g_params[P_ARP_FX_SEND] / 100.0f, 0.0f, 1.0f);
    float prog_send  = clampf(g_params[P_PROG_FX_SEND] / 100.0f, 0.0f, 1.0f);
    float synth_dly_s = synth_send * clampf(g_params[P_SYNTH_DLY_SEND] / 100.0f, 0.0f, 1.0f);
    float arp_dly_s   = arp_send   * clampf(g_params[P_ARP_DLY_SEND] / 100.0f, 0.0f, 1.0f);
    float prog_dly_s  = prog_send  * clampf(g_params[P_PROG_DLY_SEND] / 100.0f, 0.0f, 1.0f);
    float synth_rev_s = synth_send * clampf(g_params[P_SYNTH_REV_SEND] / 100.0f, 0.0f, 1.0f);
    float arp_rev_s   = arp_send   * clampf(g_params[P_ARP_REV_SEND] / 100.0f, 0.0f, 1.0f);
    float prog_rev_s  = prog_send  * clampf(g_params[P_PROG_REV_SEND] / 100.0f, 0.0f, 1.0f);
    float synth_drv_k = clampf(g_params[P_SYNTH_DRIVE] / 100.0f, 0.0f, 1.0f);
    float arp_drv_k   = clampf(g_params[P_ARP_DRIVE] / 100.0f, 0.0f, 1.0f);
    float prog_drv_k  = clampf(g_params[P_PROG_DRIVE] / 100.0f, 0.0f, 1.0f);
    int arp_voice    = (g_params[P_ARP_VOICE] < -0.5f) ? -1 : (((int)g_params[P_ARP_VOICE]) % NUM_ENGINES);
    if (arp_voice < -1) arp_voice += NUM_ENGINES;
    int prog_voice   = (g_params[P_PROG_VOICE] < -0.5f) ? -1 : (((int)g_params[P_PROG_VOICE]) % NUM_ENGINES);
    if (prog_voice < -1) prog_voice += NUM_ENGINES;
    float arp_cut_mul  = g_trk_preset_active[0]
        ? (0.25f + clampf(g_params[P_ARP_CUTOFF] / 100.0f, 0.0f, 1.0f) * 1.50f)
        : (0.25f + clampf(g_params[P_ARP_CUTOFF] / 100.0f, 0.0f, 1.0f) * 1.75f);
    float prog_cut_mul = g_trk_preset_active[1]
        ? (0.25f + clampf(g_params[P_PROG_CUTOFF] / 100.0f, 0.0f, 1.0f) * 1.50f)
        : (0.25f + clampf(g_params[P_PROG_CUTOFF] / 100.0f, 0.0f, 1.0f) * 1.75f);
    float arp_dec_spd  = g_trk_preset_active[0]
        ? (1.80f - clampf(g_params[P_ARP_DECAY] / 100.0f, 0.0f, 1.0f) * 1.60f)
        : (2.6f - clampf(g_params[P_ARP_DECAY] / 100.0f, 0.0f, 1.0f) * 2.1f);   /* 50% = 1.0x preset decay */
    float prog_dec_spd = g_trk_preset_active[1]
        ? (1.80f - clampf(g_params[P_PROG_DECAY] / 100.0f, 0.0f, 1.0f) * 1.60f)
        : (2.6f - clampf(g_params[P_PROG_DECAY] / 100.0f, 0.0f, 1.0f) * 2.1f);
    int drm_bus     = ((int)g_params[P_DRM_BUS]) & 3;
    float duck_amt  = clampf(g_params[P_DUCK_AMT] / 100.0f, 0.0f, 1.0f);
    float duck_rel_s = clampf(g_params[P_DUCK_REL] / 1000.0f, 0.06f, 0.48f);
    float duck_coef = expf(-1.0f / (duck_rel_s * SAMPLE_RATE));

    float tilt_amt = clampf(g_params[P_TILT] / 7.0f, -1.0f, 1.0f);
    float width_base = clampf(g_params[P_WIDTH] / 100.0f, 0.0f, 2.0f);
    float punch_amt = clampf(g_params[P_PUNCH] / 100.0f, 0.0f, 1.0f);

    int at_dest     = ((int)g_params[P_AT_DEST]) % 6;
    float glide_val = clampf(g_params[P_GLIDE] / 85.0f, 0.0f, 1.0f);
    float glide_k   = (glide_val <= 0.01f) ? 1.0f : (1.0f - expf(-1.0f / ((0.004f + glide_val * glide_val * 0.42f) * SAMPLE_RATE)));
    float osc_bal_base = clampf(g_params[P_OSC_BAL] / 100.0f, 0.0f, 1.0f);
    float osc2_semi_base = clampf(g_params[P_OSC2_SEMI], -24.0f, 24.0f);
    float uni_spread_base = clampf(g_params[P_SPREAD] / 100.0f, 0.0f, 1.0f);
    float bpm = clampf(g_params[P_BPM], 60.0f, 200.0f);
    float swing = clampf(g_params[P_SWING] / 100.0f, 0.50f, 0.75f);
    float base_step_samples = (SAMPLE_RATE * 60.0f) / (bpm * 4.0f);

    int mod_dest    = ((int)g_params[P_MOD_DEST]) & 7;
    int perf_fx     = (int)clampf(g_params[P_PERF_FX], 0.0f, 16.0f);
    if (perf_fx != g_perf_prev) {
        if (perf_fx > 0) {
            g_perf_rpos = (float)g_perf_w;
            g_perf_loop_start = g_perf_w;
            g_perf_loop_pos = 0;
            g_perf_loop_len = 0;
            g_perf_tape_spd = 1.0f;
            g_perf_sub_env = 0.0f;
            g_perf_sub_ph = 0.0f;
            g_perf_tone_ph = 0.0f;
            g_perf_shep_ph = 0.0f;
            memset(g_perf_shep_vph, 0, sizeof(g_perf_shep_vph));
            g_perf_roll_ph = 0.0f;
            g_perf_roll_env = 0.0f;
            g_perf_gate_ph = 0.0f;
            g_perf_gate_sm = 1.0f;
            g_perf_lp_l = g_perf_lp_r = 0.0f;
            g_perf_hp_l = g_perf_hp_r = 0.0f;
            g_perf_dly_hp_l = g_perf_dly_hp_r = 0.0f;
            g_perf_dly_lp_l = g_perf_dly_lp_r = 0.0f;
            g_perf_res_lp_l = g_perf_res_bp_l = 0.0f;
            g_perf_res_lp_r = g_perf_res_bp_r = 0.0f;
            g_perf_bp_lp = g_perf_bp_bp = 0.0f;
            g_perf_crush_l = g_perf_crush_r = 0.0f;
            g_perf_crush_cnt = 0;
            g_perf_prog = 0.0f;
            g_perf_wet_rms = g_perf_dry_rms;
            g_perf_gain_sm = 1.0f;
            g_perf_last_fx = perf_fx;
        } else {
            g_perf_tape_spd = 1.0f;
        }
        g_perf_prev = perf_fx;
    }
    /* v29: 16 tight 1/16 & four-on-the-floor Performance FX durations (1 or 2 bars synced to BPM) */
    static const float PERF_BARS[17] = {
        1.0f,
        1.0f, 1.0f, 1.0f, 1.0f,  /* 1-4: PUMP 1/4, KILL SUB, LPF 1/16, HPF 1/16 */
        1.0f, 1.0f, 1.0f, 1.0f,  /* 5-8: RPT 1/4, RPT 1/8, RPT 1/16, REV 1/16 */
        1.0f, 2.0f, 1.0f, 1.0f,  /* 9-12: DLY 1/16, DLY 3/16, ROLL 1/16, TAPE BRK */
        1.0f, 1.0f, 1.0f, 1.0f   /* 13-16: CHOP 1/16, OFFBT 16, ACID 16, TRIP 16 */
    };
    float perf_bar_sec = (60.0f / bpm) * 4.0f * PERF_BARS[perf_fx > 0 ? perf_fx : (g_perf_last_fx > 0 ? g_perf_last_fx : 0)];
    float perf_inc = 1.0f / fmaxf(SAMPLE_RATE * 0.35f, perf_bar_sec * SAMPLE_RATE);

    /* Gate step frequency synced to BPM (1/2, 1/4, 3/16D, 1/8, 1/8T, 1/16, 1/16T, 1/32) */
    static const float GATE_MULT[8] = {0.125f, 0.25f, 0.333333f, 0.5f, 0.75f, 1.0f, 1.5f, 2.0f};
    float gate_step_hz = (bpm / 60.0f) * 4.0f * GATE_MULT[gate_rate];
    float gate_slew = 1.0f - expf(-1.0f / ((0.0015f + gate_smooth * 0.045f) * SAMPLE_RATE));

    /* BigSky SPACE_ERA reverb tank decay, damping & stereo pre-delay (ms @ 48 kHz) */
    float rev_fb, rev_damp, rev_pd_tgt;
    if (space_era == 4) { rev_fb = 0.978f; rev_damp = 0.08f; rev_pd_tgt = 1824.0f; }        /* FREEZE (38 ms) */
    else if (perf_fx == 9 || perf_fx == 10 || perf_fx == 11) { rev_fb = 0.86f; rev_damp = 0.19f; rev_pd_tgt = 1152.0f; } /* DLY/ROLL */
    else if (space_era == 3) { rev_fb = 0.92f; rev_damp = 0.18f; rev_pd_tgt = 2160.0f; }   /* ARENA (45 ms) */
    else if (space_era == 2) { rev_fb = 0.89f; rev_damp = 0.14f; rev_pd_tgt = 1680.0f; }   /* COSMOS (35 ms) */
    else if (space_era == 1) { rev_fb = 0.82f; rev_damp = 0.28f; rev_pd_tgt = 1248.0f; }   /* HALL (26 ms) */
    else { rev_fb = 0.72f; rev_damp = 0.36f; rev_pd_tgt = 864.0f; }                        /* PLATE (18 ms) */
    rev_fb = clampf(rev_fb, 0.25f, (space_era == 4) ? 0.985f : 0.945f);

    float peak_l = 0.0f, peak_r = 0.0f;
    float band_lo_acc = 0.0f, band_md_acc = 0.0f, band_hi_acc = 0.0f;
    /* Precomputed block constants (zero expf() per block!) */
    const float fm2op_mod_ratio = clampf(exp2f(roundf(osc2_semi_base / 12.0f)), 0.5f, 8.0f);
    const float mod_slew  = 0.023526f; /* 1 - exp(-16 / (0.014 * 48000)) */
    const float ctrl_slew = 0.040811f; /* 1 - exp(-16 / (0.008 * 48000)) */
    const float comp_att  = 0.998265f; /* exp(-1 / (0.012 * 48000)) */
    const float comp_rel  = 0.999851f; /* exp(-1 / (0.140 * 48000)) */
    const float lim_att   = 0.949249f; /* exp(-1 / (0.0004 * 48000)) */
    const float lim_rel   = 0.999769f; /* exp(-1 / (0.090 * 48000)) */
    /* Control-rate caches updated every 16 samples (3 kHz) for ~5x CPU speedup on M+ Atom! */
    float mod[NUM_LFO_TARGETS];
    float swarm_v = 0.0f, vib = 0.0f;
    float at_cut_oct = 0.0f, at_vib_st = 0.0f, at_res_add = 0.0f, at_drv_add = 0.0f, at_amp_mul = 1.0f;
    float det = det_base, pw = pw_base, sub_lvl = sub_base, noi_lvl = noi_base;
    float fm_amt = fm_base, ring_amt = ring_base, osc_bal = osc_bal_base;
    float osc2_ratio = 1.0f, uni_spread = uni_spread_base * uni_pan * 0.48f;
    float f_bal = f_bal_base, drv = drive_base, lfo_amp_mul = 1.0f, lfo_pan = 0.0f;
    float v_base_hz[MAX_VOICES], v_f1[MAX_VOICES], v_f2[MAX_VOICES], v_q1[MAX_VOICES], v_q2[MAX_VOICES];
    float v_det_mul[MAX_VOICES][4];
    float v_sub_dt[MAX_VOICES];
    for (int vi = 0; vi < MAX_VOICES; vi++) {
        v_base_hz[vi] = 261.63f; v_f1[vi] = 0.25f; v_f2[vi] = 0.45f;
        v_q1[vi] = 0.9f; v_q2[vi] = 0.9f; v_sub_dt[vi] = 130.8f / SAMPLE_RATE;
        for (int u = 0; u < 4; u++) v_det_mul[vi][u] = 1.0f;
    }
    memset(mod, 0, sizeof(mod));

    for (int i = 0; i < frames; i++) {
        /* Sequencer clock: 1..4 bars (16..64 steps) with true swing & musical AUTO FILL */
        if (g_playing) {
            int loop_bars = ((int)clampf(g_params[P_DRM_LOOP], 0.0f, 3.0f)) + 1;
            int loop_steps = loop_bars * 16;
            int af_mode = (int)clampf(g_params[P_AUTO_FILL], 0.0f, 3.0f);
            float cur_len = base_step_samples * ((g_cur_step & 1) ? (2.0f - 2.0f * swing) : (2.0f * swing));
            g_step_accum += 1.0f;
            if (g_step_accum >= cur_len) {
                int first_tick = (g_step_accum > 100000.0f);
                g_step_accum = first_tick ? 0.0f : (g_step_accum - cur_len);
                int s = first_tick ? 0 : ((g_cur_step + 1) % loop_steps);
                if (!first_tick && s == 0) {
                    g_bar_counter++;
                }
                g_cur_step = s;
                int bar_idx = (s / 16) + 1;
                int total_bar = g_bar_counter * loop_bars + bar_idx;
                int fill_int = (af_mode == 1) ? 4 : (af_mode == 2) ? 8 : (af_mode == 3) ? 16 : 0;
                int step_in_bar = s & 15;
                int in_fill = (fill_int > 0 && (total_bar % fill_int) == 0 && step_in_bar >= 12);
                g_fill_active = in_fill ? 1 : 0;
                if (in_fill) {
                    /* Musical end-of-phrase fill on beat 4 (steps 12..15) */
                    if (step_in_bar == 12) { trigger_drum(1, 0.72f); trigger_drum(4, 0.68f); }
                    else if (step_in_bar == 13) { trigger_drum(5, 0.70f); trigger_drum(2, 0.55f); }
                    else if (step_in_bar == 14) { trigger_drum(1, 0.86f); trigger_drum(6, 0.62f); }
                    else { trigger_drum(1, 0.94f); trigger_drum(3, 0.68f); }
                } else {
                    for (int dv = 0; dv < DRUM_VOICES; dv++) {
                        if (g_drum_steps[dv][s]) {
                            /* v14: Elektron per-step p-locks override voice defaults when mask bit is set */
                            uint8_t pm = g_drum_plock_mask[dv][s];
                            int cd = (pm & 8) ? g_drum_s_cond[dv][s] : g_drum_cond[dv];
                            int pass = 1;
                            if (cd == 1) pass = ((g_bar_counter & 1) == 0);
                            else if (cd == 2) pass = ((g_bar_counter & 1) == 1);
                            else if (cd >= 3 && cd <= 6) pass = ((g_bar_counter & 3) == (cd - 3));
                            else if (cd == 7) pass = g_fill_active;
                            else if (cd == 8) pass = !g_fill_active;
                            if (!pass) continue;
                            /* v14: Probability check (per-step override or voice default) */
                            int prb = (pm & 1) ? g_drum_s_prob[dv][s] : g_drum_prob[dv];
                            if (prb < 100 && (((frand() * 0.5f + 0.5f) * 100.0f) > (float)prb)) continue;
                            float hvel = 0.92f;
                            if (humanize > 0.01f) hvel = clampf(0.92f + frand() * humanize * 0.24f, 0.35f, 1.0f);
                            int ndg = (pm & 4) ? g_drum_s_nudge[dv][s] : g_drum_nudge[dv];
                            int ndg_samps = (ndg > 0) ? (int)((ndg / 100.0f) * base_step_samples * 0.45f) : 0;
                            int rt = (pm & 2) ? g_drum_s_retrig[dv][s] : g_drum_retrig[dv];
                            if (rt < 1) rt = 1;
                            if (rt > 4) rt = 4;
                            if (ndg_samps <= 0) {
                                trigger_drum(dv, hvel);
                            } else {
                                for (int qi = 0; qi < DRUM_SCHED_MAX; qi++) {
                                    if (!g_drum_sched[qi].active) {
                                        g_drum_sched[qi] = (DrumSched){1, dv, ndg_samps, hvel};
                                        break;
                                    }
                                }
                            }
                            if (rt > 1) {
                                int gap = (int)(base_step_samples / (float)rt);
                                for (int ri = 1; ri < rt; ri++) {
                                    for (int qi = 0; qi < DRUM_SCHED_MAX; qi++) {
                                        if (!g_drum_sched[qi].active) {
                                            float rvel = hvel * (1.0f - ri * 0.14f);
                                            g_drum_sched[qi] = (DrumSched){1, dv, ndg_samps + ri * gap, rvel < 0.25f ? 0.25f : rvel};
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            /* Drain scheduled nudge/retrig hits */
            for (int qi = 0; qi < DRUM_SCHED_MAX; qi++) {
                if (g_drum_sched[qi].active) {
                    if (--g_drum_sched[qi].samples_left <= 0) {
                        trigger_drum(g_drum_sched[qi].voice, g_drum_sched[qi].vel);
                        g_drum_sched[qi].active = 0;
                    }
                }
            }
        } else {
            g_fill_active = 0;
        }

        /* Control-rate update every 16 samples (3 kHz): huge speedup with silky smoothness! */
        if ((i & 15) == 0) {
            g_gain_smooth += (g_gain - g_gain_smooth) * ctrl_slew;
            g_f1_cut_sm += (f1_cut - g_f1_cut_sm) * ctrl_slew;
            g_f2_cut_sm += (f2_cut - g_f2_cut_sm) * ctrl_slew;
            g_f1_res_sm += (f1_res_base - g_f1_res_sm) * ctrl_slew;
            g_f2_res_sm += (f2_res_base - g_f2_res_sm) * ctrl_slew;
            g_pb_sm += (pb_tgt - g_pb_sm) * ctrl_slew;
            g_mw_sm += (mw_tgt - g_mw_sm) * ctrl_slew;
            for (int m = 0; m < 4; m++) {
                float target = (g_mute_mask & (1 << m)) ? 0.0f : 1.0f;
                g_mute_sm[m] += (target - g_mute_sm[m]) * ctrl_slew;
            }

            float mod_raw[NUM_LFO_TARGETS];
            memset(mod_raw, 0, sizeof(mod_raw));
            for (int li = 0; li < NUM_LFOS; li++) {
                g_lfo_phase[li] += (lfo_hz[li] * 16.0f) / SAMPLE_RATE;
                if (g_lfo_phase[li] >= 1.0f) {
                    g_lfo_phase[li] -= 1.0f;
                    g_lfo_sh[li] = frand();
                }
                if (lfo_dep[li] > 0.001f) {
                    mod_raw[lfo_tgt[li]] += eval_lfo(lfo_wav[li], g_lfo_phase[li], g_lfo_sh[li]) * lfo_dep[li];
                }
            }
            for (int ti = 0; ti < NUM_LFO_TARGETS; ti++) {
                g_mod_smooth[ti] += (clampf(mod_raw[ti], -1.2f, 1.2f) - g_mod_smooth[ti]) * mod_slew;
                mod[ti] = g_mod_smooth[ti];
            }

            g_swarm_phase += (swarm_hz * 16.0f) / SAMPLE_RATE;
            if (g_swarm_phase >= 1.0f) g_swarm_phase -= 1.0f;
            swarm_v = fast_sin01(g_swarm_phase) * swarm_dep;

            g_vib_phase += (5.4f * 16.0f) / SAMPLE_RATE;
            if (g_vib_phase >= 1.0f) g_vib_phase -= 1.0f;
            vib = fast_sin01(g_vib_phase);

            g_at_smooth += (g_aftertouch - g_at_smooth) * 0.12f;
            float at_v = g_at_smooth;
            float mw_v = g_mw_sm;
            at_cut_oct = ((at_dest == 0) ? at_v * 2.4f : 0.0f) + ((mod_dest == 0) ? mw_v * 2.4f : 0.0f);
            at_vib_st  = ((at_dest == 1) ? vib * at_v * 0.70f : 0.0f) + ((mod_dest == 1) ? vib * mw_v * 0.75f : 0.0f);
            at_res_add = ((at_dest == 2) ? at_v * 40.0f : 0.0f) + ((mod_dest == 2) ? mw_v * 42.0f : 0.0f);
            at_drv_add = ((at_dest == 3) ? at_v * 2.8f : 0.0f) + ((mod_dest == 3) ? mw_v * 2.8f : 0.0f);
            at_amp_mul = ((at_dest == 4) ? (0.45f + at_v * 0.75f) : 1.0f) * ((mod_dest == 7) ? (1.0f - mw_v * (0.45f - 0.45f * vib)) : 1.0f);
            float mw_pw_add = (mod_dest == 5) ? mw_v * 0.42f : 0.0f;
            float mw_pitch_st = (mod_dest == 6) ? mw_v * 12.0f : 0.0f;

            det = clampf(det_base + mod[6] * 0.40f, 0.0f, 1.0f);
            pw = clampf(pw_base + mod[5] * 0.28f + mw_pw_add, 0.05f, 0.95f);
            sub_lvl = clampf(sub_base + mod[12] * 0.45f, 0.0f, 1.0f);
            noi_lvl = clampf(noi_base + mod[13] * 0.45f, 0.0f, 1.0f);
            fm_amt = clampf(fm_base + mod[10] * 0.48f, 0.0f, 1.0f);
            ring_amt = clampf(ring_base + mod[11] * 0.48f, 0.0f, 1.0f);
            osc_bal = clampf(osc_bal_base + mod[16] * 0.45f, 0.0f, 1.0f);
            osc2_ratio = exp2f(clampf(osc2_semi_base + mod[17] * 12.0f, -24.0f, 24.0f) * (1.0f / 12.0f));
            uni_spread = clampf(uni_spread_base + mod[15] * 0.40f, 0.0f, 1.0f) * uni_pan * 0.48f;
            f_bal = clampf(f_bal_base + mod[18] * 0.45f, 0.0f, 1.0f);
            drv = clampf(drive_base + mod[9] * 2.2f + at_drv_add, 1.0f, 6.0f);
            lfo_amp_mul = clampf(1.0f + mod[3] * 0.45f, 0.0f, 1.35f);
            lfo_pan = clampf(mod[4] * 0.45f, -0.48f, 0.48f);

            for (int vi = 0; vi < MAX_VOICES; vi++) {
                Voice *vc = &g_voices[vi];
                if (!vc->active) continue;
                int v_trk_own = ((vc->track == 1 || vc->track == 2) && g_trk_preset_active[vc->track - 1] && g_trk_inited[vc->track - 1]);
                const float *vp = v_trk_own ? g_trk_params[vc->track - 1] : NULL;
                float perf_st = 0.0f; /* v26: OXI Meta FX stays harmonically locked (Shepard handles pitch rise) */
                float pitch_mod = master_tune + g_pb_sm * 2.0f + mw_pitch_st + perf_st + at_vib_st + mod[2] * 2.0f + swarm_v * vc->drift_seed * 0.22f;
                v_base_hz[vi] = midi_to_hz(vc->cur_midi + pitch_mod);
                v_sub_dt[vi] = (v_base_hz[vi] * 0.5f) / SAMPLE_RATE;
                float v_kf = vp ? clampf(vp[P_F_KEYFOLLOW] / 100.0f, 0.0f, 1.0f) : f_kf;
                float kf_oct = ((vc->cur_midi - 60.0f) / 12.0f) * v_kf;
                float trk_cut_mul = (vc->track == 1) ? arp_cut_mul : ((vc->track == 2) ? prog_cut_mul : 1.0f);
                float v_fenv_amt = vp ? clampf(vp[P_F_ENV_AMT] / 100.0f, -1.0f, 1.0f) : f_env_amt;
                float v_f2env_amt = vp ? clampf(vp[P_F2_ENV] / 100.0f, -1.0f, 1.0f) : f2_env_amt;
                float mod_oct1 = v_fenv_amt * vc->fenv * 3.0f + mod[0] * 2.0f + kf_oct + (v_trk_own ? 0.0f : at_cut_oct);
                float mod_oct2 = (v_f2env_amt != 0.0f ? v_f2env_amt : v_fenv_amt * 0.65f) * vc->fenv * 3.0f + mod[1] * 2.0f + kf_oct + (v_trk_own ? 0.0f : at_cut_oct * 0.7f);
                float base_c1 = vp ? clampf(vp[P_F1_CUTOFF], 40.0f, 14000.0f) : g_f1_cut_sm;
                float base_c2 = vp ? clampf(vp[P_F2_CUTOFF], 40.0f, 14000.0f) : g_f2_cut_sm;
                float base_r1 = vp ? clampf(vp[P_F1_RES], 0.0f, 92.0f) : g_f1_res_sm;
                float base_r2 = vp ? clampf(vp[P_F2_RES], 0.0f, 92.0f) : g_f2_res_sm;
                float c1_hz = clampf(base_c1 * trk_cut_mul * exp2f(mod_oct1), 40.0f, 13600.0f);
                float c2_hz = clampf(base_c2 * trk_cut_mul * exp2f(mod_oct2), 40.0f, 13600.0f);
                v_f1[vi] = svf_f_from_hz(c1_hz);
                v_f2[vi] = svf_f_from_hz(c2_hz);
                v_q1[vi] = svf_q_from_res(clampf(base_r1 + (v_trk_own ? 0.0f : mod[7] * 30.0f + at_res_add), 0.0f, 92.0f));
                v_q2[vi] = svf_q_from_res(clampf(base_r2 + (v_trk_own ? 0.0f : (mod[7] + mod[19]) * 30.0f + at_res_add * 0.6f), 0.0f, 92.0f));
                int v_eng_i = vp ? ((((int)vp[P_OSC_WAVE]) % NUM_ENGINES + NUM_ENGINES) % NUM_ENGINES)
                    : ((vc->track == 1 && arp_voice >= 0) ? arp_voice : ((vc->track == 2 && prog_voice >= 0) ? prog_voice : eng));
                int v_uni = vp ? (int)clampf(vp[P_UNISON], 1.0f, 4.0f) : uni;
                float v_det = vp ? clampf(vp[P_DETUNE] / 100.0f, 0.0f, 1.0f) : det;
                for (int u = 0; u < v_uni; u++) {
                    float off = (v_uni == 1) ? 0.0f : ((float)u / (float)(v_uni - 1) - 0.5f) * 2.0f;
                    float swarm_u = swarm_v * fast_sin01(g_swarm_phase + u * 0.27f) * 14.0f;
                    float analog_d = (v_eng_i == ENG_SAW) ? (vc->drift_seed * 4.2f) : 0.0f;
                    float cents = off * v_det * 28.0f + swarm_u + analog_d;
                    float dx = cents * 0.00057762265f; /* ln(2)/1200 */
                    v_det_mul[vi][u] = 1.0f + dx + 0.5f * dx * dx; /* <0.01% err, 25x faster than powf! */
                }
            }
        }

        float sl = 0.0f, sr = 0.0f;
        float fx_in_l = 0.0f, fx_in_r = 0.0f;
        float dly_bus_l = 0.0f, dly_bus_r = 0.0f;
        float rev_bus_l = 0.0f, rev_bus_r = 0.0f;
        float prog_l = 0.0f, prog_r = 0.0f;

        /* IDEAS Mode: TRUE 8-track independent multi-timbral synth (1 dedicated voice + full params per track) */
        if (g_mt_mode) {
            for (int t = 0; t < MT_TRACKS; t++) {
                float mt_tgt = (g_mt_mute & (1 << t)) ? 0.0f : 1.0f;
                g_mt_mute_sm[t] += (mt_tgt - g_mt_mute_sm[t]) * 0.004f;
                Voice *v = &g_mt_voices[t];
                if (!v->active) continue;
                const float *tp = g_mt_params[t];
                int t_eng = ((int)tp[P_OSC_WAVE]) % NUM_ENGINES;
                if (t_eng < 0) t_eng = 0;
                float t_pw = clampf(tp[P_PW] / 100.0f, 0.0f, 1.0f);
                float t_det = clampf(tp[P_DETUNE] / 100.0f, 0.0f, 1.0f);
                float t_sub = clampf(tp[P_SUB_LVL] / 100.0f, 0.0f, 1.0f);
                int t_sub_w = (int)clampf(tp[P_SUB_WAVE], 0.0f, 2.0f);
                float t_noi = clampf(tp[P_NOISE_LVL] / 100.0f, 0.0f, 1.0f);
                float t_fm = clampf(tp[P_FM_AMT] / 100.0f, 0.0f, 1.0f);
                float t_ring = clampf(tp[P_RING_MOD] / 100.0f, 0.0f, 1.0f);
                float t_obal = clampf(tp[P_OSC_BAL] / 100.0f, 0.0f, 1.0f);
                int t_sync = (tp[P_OSC_SYNC] > 0.5f) ? 1 : 0;
                float t_o2r = powf(2.0f, clampf(tp[P_OSC2_SEMI], -24.0f, 24.0f) / 12.0f);
                float t_f1c = clampf(tp[P_F1_CUTOFF], 40.0f, 14000.0f);
                float t_f1r = clampf(tp[P_F1_RES] / 100.0f, 0.0f, 0.96f);
                int t_f1t = ((int)tp[P_F1_TYPE]) & 3;
                float t_f2c = clampf(tp[P_F2_CUTOFF], 40.0f, 14000.0f);
                float t_f2r = clampf(tp[P_F2_RES] / 100.0f, 0.0f, 0.96f);
                int t_f2t = ((int)tp[P_F2_TYPE]) & 3;
                int t_froute = (int)clampf(tp[P_F_ROUTE], 0.0f, 2.0f);
                float t_fbal = clampf(tp[P_F_BALANCE] / 100.0f, 0.0f, 1.0f);
                float t_fenv_a = clampf(tp[P_F_ENV_AMT] / 100.0f, -1.0f, 1.0f);
                float t_f2e = clampf(tp[P_F2_ENV] / 100.0f, -1.0f, 1.0f);
                float t_kf = clampf(tp[P_F_KEYFOLLOW] / 100.0f, 0.0f, 1.0f);
                float t_vsens = clampf(tp[P_VEL_SENS] / 100.0f, 0.0f, 1.0f);
                float t_drv = clampf(tp[P_DRIVE] / 100.0f, 0.0f, 1.0f);
                int t_sat = ((int)tp[P_SAT_MODE]) & 3;
                float t_lvl = clampf(tp[P_SYNTH_LVL] / 100.0f, 0.0f, 1.2f);
                float t_dly = clampf(tp[P_SYNTH_DLY_SEND] / 100.0f, 0.0f, 1.0f);
                float t_rev = clampf(tp[P_SYNTH_REV_SEND] / 100.0f, 0.0f, 1.0f);
                float t_ar = 1.0f / (0.002f * SAMPLE_RATE + powf(clampf(tp[P_ATK] / 100.0f, 0.0f, 1.0f), 2.1f) * 2.4f * SAMPLE_RATE);
                float t_dr = 1.0f / (0.015f * SAMPLE_RATE + powf(clampf(tp[P_DEC] / 100.0f, 0.0f, 1.0f), 2.1f) * 3.0f * SAMPLE_RATE);
                float t_sus = clampf(tp[P_SUS] / 100.0f, 0.0f, 1.0f);
                float t_rr = 1.0f / (0.012f * SAMPLE_RATE + powf(clampf(tp[P_REL] / 100.0f, 0.0f, 1.0f), 2.1f) * 3.5f * SAMPLE_RATE);
                float t_far = 1.0f / (0.002f * SAMPLE_RATE + powf(clampf(tp[P_F_ATK] / 100.0f, 0.0f, 1.0f), 2.1f) * 2.0f * SAMPLE_RATE);
                float t_fdr = 1.0f / (0.015f * SAMPLE_RATE + powf(clampf(tp[P_F_DEC] / 100.0f, 0.0f, 1.0f), 2.1f) * 2.6f * SAMPLE_RATE);
                float t_fsus = clampf(tp[P_F_SUS] / 100.0f, 0.0f, 1.0f);
                float t_frr = 1.0f / (0.012f * SAMPLE_RATE + powf(clampf(tp[P_F_REL] / 100.0f, 0.0f, 1.0f), 2.1f) * 2.8f * SAMPLE_RATE);

                if (v->env_stage == 1) { v->env += t_ar; if (v->env >= 1.0f) { v->env = 1.0f; v->env_stage = 2; } }
                else if (v->env_stage == 2) { v->env -= t_dr * (1.0f - t_sus + 0.05f); if (v->env <= t_sus) { v->env = t_sus; v->env_stage = 3; } }
                else if (v->env_stage == 4) { v->env -= t_rr; if (v->env <= 0.0005f) { v->env = 0.0f; v->env_stage = 0; v->active = 0; continue; } }

                if (v->fenv_stage == 1) { v->fenv += t_far; if (v->fenv >= 1.0f) { v->fenv = 1.0f; v->fenv_stage = 2; } }
                else if (v->fenv_stage == 2) { v->fenv -= t_fdr * (1.0f - t_fsus + 0.05f); if (v->fenv <= t_fsus) { v->fenv = t_fsus; v->fenv_stage = 3; } }
                else if (v->fenv_stage == 4) { v->fenv -= t_frr; if (v->fenv < 0.0f) v->fenv = 0.0f; }

                float m_tune = g_params[P_MASTER_TUNE];
                float base_hz = 440.0f * powf(2.0f, (v->cur_midi + m_tune + g_pb_sm * 2.0f - 69.0f) / 12.0f);
                float dt = clampf(base_hz / SAMPLE_RATE, 0.0001f, 0.45f);
                float s = 0.0f;
                if (t_eng == ENG_PLUCK) {
                    int len = v->ks_len > 15 ? v->ks_len : 100;
                    int p_idx = v->ks_pos % len;
                    float cur_s = v->ks_buf[p_idx];
                    float damp = 0.42f + (1.0f - t_pw) * 0.45f;
                    float flt = cur_s * damp + v->ks_prev * (1.0f - damp);
                    v->ks_prev = flt;
                    v->ks_buf[p_idx] = flt * (0.986f + (1.0f - t_pw) * 0.011f);
                    v->ks_pos = (p_idx + 1) % len;
                    s = cur_s * 1.45f;
                } else {
                    v->phase[0] += dt;
                    if (v->phase[0] >= 1.0f) v->phase[0] -= 1.0f;
                    float p = v->phase[0];
                    switch (t_eng) {
                        case ENG_HYPERSAW: {
                            float p2 = p + 0.37f; if (p2 >= 1.0f) p2 -= 1.0f;
                            float p3 = p + 0.71f; if (p3 >= 1.0f) p3 -= 1.0f;
                            s = (blep_saw(p, dt) + 0.70f * blep_saw(p2, dt) + 0.48f * blep_saw(p3, dt)) * 0.46f;
                            break;
                        }
                        case ENG_SAW: s = blep_saw(p, dt); break;
                        case ENG_PWM: s = blep_sqr(p, clampf(t_pw, 0.08f, 0.92f), dt); break;
                        case ENG_TRIANGLE: s = (1.0f - 4.0f * fabsf(p - 0.5f)) * 0.92f + 0.08f * fast_sin01(p); break;
                        case ENG_SYNC: {
                            float ratio = 1.7f + t_det * 3.8f + v->fenv * 1.6f;
                            float sp = p * ratio; sp -= (float)(int)sp;
                            s = blep_saw(sp, clampf(dt * ratio, 0.0002f, 0.45f)) * 0.92f;
                            break;
                        }
                        case ENG_WAVETABL:
                            s = fast_sin01(p) * (1.0f - 0.45f * t_pw)
                              + fast_sin01(p * 2.0f) * (0.45f * (0.3f + 0.7f * fast_sin01(t_pw * 0.5f)))
                              + fast_sin01(p * 3.0f) * (0.34f * t_pw)
                              + fast_sin01(p * 4.0f) * (0.24f * t_pw * t_pw);
                            break;
                        case ENG_FM2OP: {
                            float idx = (t_pw * 4.2f + t_fm * 3.5f) * (0.35f + 0.65f * v->fenv);
                            float m = fast_sin01(p * 2.0f);
                            s = fast_sin01(p + m * (idx * (1.0f / 6.2831853f)));
                            break;
                        }
                        case ENG_WAVEFOLD: {
                            float fg = 1.0f + t_pw * 5.5f + v->fenv * 1.6f;
                            s = fast_sin01(fast_sin01(p) * fg * 0.25f);
                            break;
                        }
                        case ENG_SUPERSQR: {
                            float p2 = p + 0.27f; if (p2 >= 1.0f) p2 -= 1.0f;
                            s = (blep_sqr(p, 0.5f, dt) + 0.78f * blep_sqr(p2, 0.42f, dt)) * 0.55f;
                            break;
                        }
                        case ENG_FORMANT: {
                            float exc = blep_saw(p, dt) * 0.55f;
                            float f1m = 300.0f + t_pw * 520.0f;
                            s = svf_step(exc, f1m, 72.0f, 1, &v->form_p1, &v->form_p2) * 1.4f + fast_sin01(p) * 0.32f;
                            break;
                        }
                        case ENG_CHORD: {
                            int ct = ((int)(t_pw * 7.99f)) & 7;
                            float cs = 0.0f;
                            for (int ci = 0; ci < 4; ci++) {
                                float cdt = clampf((base_hz * CHORD_RATIO[ct][ci]) / SAMPLE_RATE, 0.0001f, 0.45f);
                                v->chord_ph[ci] += cdt; if (v->chord_ph[ci] >= 1.0f) v->chord_ph[ci] -= 1.0f;
                                cs += blep_saw(v->chord_ph[ci], cdt) * 0.28f;
                            }
                            s = cs;
                            break;
                        }
                        default: s = blep_saw(p, dt); break;
                    }
                    if (t_sync && t_eng != ENG_SYNC) {
                        float sp = p * (1.5f + t_obal * 3.0f); sp -= (float)(int)sp;
                        s = 0.55f * s + 0.45f * blep_saw(sp, clampf(dt * 2.2f, 0.0002f, 0.45f));
                    }
                    float dt2 = clampf((base_hz * t_o2r) / SAMPLE_RATE, 0.0001f, 0.45f);
                    v->phase2[0] += dt2; if (v->phase2[0] >= 1.0f) v->phase2[0] -= 1.0f;
                    float s2 = blep_saw(v->phase2[0], dt2);
                    if (t_fm > 0.01f && t_eng != ENG_FM2OP) s = fast_sin01(p + s2 * (t_fm * 0.5092958f)) * 0.65f + s * 0.35f;
                    if (t_ring > 0.01f) s = s * (1.0f - t_ring * 0.72f) + (s * s2) * (t_ring * 1.15f);
                    if (t_obal > 0.01f && t_eng != ENG_FM2OP) s = s * (1.0f - t_obal * 0.62f) + s2 * (t_obal * 0.68f);
                }

                v->sub_phase += clampf((base_hz * 0.5f) / SAMPLE_RATE, 0.00005f, 0.45f);
                if (v->sub_phase >= 1.0f) v->sub_phase -= 1.0f;
                float sub_s = (t_sub_w == 1) ? fast_sin01(v->sub_phase) : ((t_sub_w == 2) ? (1.0f - 4.0f * fabsf(v->sub_phase - 0.5f)) : (v->sub_phase < 0.5f ? 0.8f : -0.8f));
                float sig = apply_sat(s * 1.18f + sub_s * t_sub * 0.45f + frand() * t_noi * 0.22f, t_sat, t_drv);

                float kf_mul = powf(2.0f, t_kf * ((v->cur_midi - 60.0f) / 12.0f));
                float fc1 = clampf(t_f1c * kf_mul * powf(2.0f, v->fenv * t_fenv_a * 4.5f), 40.0f, 14500.0f);
                float fc2 = clampf(t_f2c * kf_mul * powf(2.0f, v->fenv * t_f2e * 4.5f), 40.0f, 14500.0f);
                float o1 = svf_step(sig, fc1, 10.0f + t_f1r * 88.0f, t_f1t, &v->f1_lp_l, &v->f1_bp_l);
                float o2;
                if (t_froute == 0) {
                    o2 = svf_step(o1, fc2, 10.0f + t_f2r * 88.0f, t_f2t, &v->f2_lp_l, &v->f2_bp_l);
                    sig = o1 * (1.0f - t_fbal * 0.8f) + o2 * (0.2f + t_fbal * 0.8f);
                } else {
                    o2 = svf_step(sig, fc2, 10.0f + t_f2r * 88.0f, t_f2t, &v->f2_lp_l, &v->f2_bp_l);
                    sig = o1 * (1.0f - t_fbal) + o2 * t_fbal;
                }
                float vel_m = (1.0f - t_vsens) + t_vsens * v->vel;
                float sc_mul = (g_duck_env > 0.001f && g_mt_sc[t] > 0.001f) ? (1.0f - g_mt_sc[t] * 0.85f * g_duck_env) : 1.0f;
                float amp = v->env * vel_m * 0.24f * t_lvl * g_mt_vol[t] * g_mt_mute_sm[t] * sc_mul;
                float pn = clampf(0.5f + g_mt_pan[t] * 0.5f, 0.0f, 1.0f);
                float vl = sig * amp * cosf(pn * 1.5707963f) * 1.38f;
                float vr = sig * amp * sinf(pn * 1.5707963f) * 1.38f;
                v->last_l = vl; v->last_r = vr;
                sl += vl; sr += vr;
                dly_bus_l += vl * t_dly; dly_bus_r += vr * t_dly;
                rev_bus_l += vl * t_rev; rev_bus_r += vr * t_rev;
            }
        }

        /* Polyphonic 8-voice synth engine (true stereo unison -> stereo dual SVF + per-track FX send bus!) */
        for (int vi = 0; vi < MAX_VOICES && !g_mt_mode; vi++) {
            Voice *v = &g_voices[vi];
            if (!v->active) continue;

            int v_trk_own = ((v->track == 1 || v->track == 2) && g_trk_preset_active[v->track - 1] && g_trk_inited[v->track - 1]);
            const float *vp = v_trk_own ? g_trk_params[v->track - 1] : NULL;
            int v_eng = vp ? ((((int)vp[P_OSC_WAVE]) % NUM_ENGINES + NUM_ENGINES) % NUM_ENGINES)
                : ((v->track == 1 && arp_voice >= 0) ? arp_voice : ((v->track == 2 && prog_voice >= 0) ? prog_voice : eng));
            float v_dmul = (v->track == 1) ? arp_dec_spd : ((v->track == 2) ? prog_dec_spd : 1.0f);
            int v_uni = vp ? (int)clampf(vp[P_UNISON], 1.0f, 4.0f) : uni;
            float v_det = vp ? clampf(vp[P_DETUNE] / 100.0f, 0.0f, 1.0f) : det;
            float v_pw = vp ? clampf(vp[P_PW] / 100.0f, 0.05f, 0.95f) : pw;
            float v_sub_lvl = vp ? clampf(vp[P_SUB_LVL] / 100.0f, 0.0f, 1.0f) : sub_lvl;
            int v_sub_wave = vp ? (int)clampf(vp[P_SUB_WAVE], 0.0f, 2.0f) : sub_wave;
            float v_noi_lvl = vp ? clampf(vp[P_NOISE_LVL] / 100.0f, 0.0f, 1.0f) : noi_lvl;
            float v_fm_amt = vp ? clampf(vp[P_FM_AMT] / 100.0f, 0.0f, 1.0f) : fm_amt;
            float v_ring_amt = vp ? clampf(vp[P_RING_MOD] / 100.0f, 0.0f, 1.0f) : ring_amt;
            float v_osc_bal = vp ? clampf(vp[P_OSC_BAL] / 100.0f, 0.0f, 1.0f) : osc_bal;
            int v_osc_sync = vp ? (vp[P_OSC_SYNC] > 0.5f ? 1 : 0) : osc_sync_on;
            float v_o2semi = vp ? clampf(vp[P_OSC2_SEMI], -24.0f, 24.0f) : osc2_semi_base;
            float v_osc2_ratio = vp ? exp2f(v_o2semi * (1.0f / 12.0f)) : osc2_ratio;
            float v_fm2op_mr = vp ? clampf(exp2f(roundf(v_o2semi / 12.0f)), 0.5f, 8.0f) : fm2op_mod_ratio;
            float v_uni_spread = vp ? (clampf(vp[P_SPREAD] / 100.0f, 0.0f, 1.0f) * clampf(vp[P_UNI_PAN] / 100.0f, 0.0f, 1.0f) * 0.48f) : uni_spread;
            int v_f1_type = vp ? (((int)vp[P_F1_TYPE]) & 3) : f1_type;
            int v_f2_type = vp ? (((int)vp[P_F2_TYPE]) & 3) : f2_type;
            int v_f_route = vp ? (int)clampf(vp[P_F_ROUTE], 0.0f, 2.0f) : f_route;
            float v_f_bal = vp ? clampf(vp[P_F_BALANCE] / 100.0f, 0.0f, 1.0f) : f_bal;
            int v_sat_mode = vp ? (((int)vp[P_SAT_MODE]) & 3) : sat_mode;
            float v_drv = vp ? clampf(1.0f + clampf(vp[P_DRIVE] / 100.0f, 0.0f, 1.0f) * 5.0f, 1.0f, 6.0f) : drv;
            float v_vel_sens = vp ? clampf(vp[P_VEL_SENS] / 100.0f, 0.0f, 1.0f) : vel_sens;
            float v_a_rate = vp ? (1.0f / (0.002f * SAMPLE_RATE + powf(clampf(vp[P_ATK] / 100.0f, 0.0f, 1.0f), 2.1f) * 2.4f * SAMPLE_RATE)) : a_rate;
            float v_d_rate = vp ? (1.0f / (0.015f * SAMPLE_RATE + powf(clampf(vp[P_DEC] / 100.0f, 0.0f, 1.0f), 2.1f) * 3.0f * SAMPLE_RATE)) : d_rate;
            float v_sus_lvl = vp ? clampf(vp[P_SUS] / 100.0f, 0.0f, 1.0f) : sus_lvl;
            float v_r_rate = vp ? (1.0f / (0.012f * SAMPLE_RATE + powf(clampf(vp[P_REL] / 100.0f, 0.0f, 1.0f), 2.1f) * 3.5f * SAMPLE_RATE)) : r_rate;
            float v_fa_rate = vp ? (1.0f / (0.002f * SAMPLE_RATE + powf(clampf(vp[P_F_ATK] / 100.0f, 0.0f, 1.0f), 2.1f) * 2.0f * SAMPLE_RATE)) : fa_rate;
            float v_fd_rate = vp ? (1.0f / (0.015f * SAMPLE_RATE + powf(clampf(vp[P_F_DEC] / 100.0f, 0.0f, 1.0f), 2.1f) * 2.6f * SAMPLE_RATE)) : fd_rate;
            float v_fsus_lvl = vp ? clampf(vp[P_F_SUS] / 100.0f, 0.0f, 1.0f) : fsus_lvl;
            float v_fr_rate = vp ? (1.0f / (0.012f * SAMPLE_RATE + powf(clampf(vp[P_F_REL] / 100.0f, 0.0f, 1.0f), 2.1f) * 2.8f * SAMPLE_RATE)) : fr_rate;

            if (v->env_stage == 1) {
                v->env += v_a_rate;
                if (v->env >= 1.0f) { v->env = 1.0f; v->env_stage = 2; }
            } else if (v->env_stage == 2) {
                v->env -= v_d_rate * v_dmul * (1.0f - v_sus_lvl + 0.05f);
                if (v->env <= v_sus_lvl) { v->env = v_sus_lvl; v->env_stage = 3; }
            } else if (v->env_stage == 4) {
                v->env -= v_r_rate * v_dmul;
                if (v->env <= 0.0005f) { v->env = 0.0f; v->env_stage = 0; v->active = 0; continue; }
            }

            if (v->fenv_stage == 1) {
                v->fenv += v_fa_rate;
                if (v->fenv >= 1.0f) { v->fenv = 1.0f; v->fenv_stage = 2; }
            } else if (v->fenv_stage == 2) {
                v->fenv -= v_fd_rate * v_dmul * (1.0f - v_fsus_lvl + 0.05f);
                if (v->fenv <= v_fsus_lvl) { v->fenv = v_fsus_lvl; v->fenv_stage = 3; }
            } else if (v->fenv_stage == 4) {
                v->fenv -= v_fr_rate * v_dmul;
                if (v->fenv < 0.0f) v->fenv = 0.0f;
            }

            if (glide_k >= 0.999f) v->cur_midi = (float)v->midi;
            else v->cur_midi += ((float)v->midi - v->cur_midi) * glide_k;

            float base_hz = v_base_hz[vi];
            float osc_l = 0.0f, osc_r = 0.0f;

            if (v_eng == ENG_PLUCK) {
                /* Karplus-Strong physical-modeling string */
                int len = v->ks_len > 15 ? v->ks_len : 100;
                int p_idx = v->ks_pos % len;
                float cur_s = v->ks_buf[p_idx];
                float damp = 0.42f + (1.0f - v_pw) * 0.45f; /* K3 DAMPING */
                float flt = cur_s * damp + v->ks_prev * (1.0f - damp);
                v->ks_prev = flt;
                v->ks_buf[p_idx] = flt * (0.986f + (1.0f - v_pw) * 0.011f);
                v->ks_pos = (p_idx + 1) % len;
                float pl = cur_s * 1.45f;
                osc_l = pl * (1.0f - v_uni_spread * 0.5f);
                osc_r = pl * (1.0f + v_uni_spread * 0.5f);
                /* Allow OSC2 blend for hybrid plucked synth layers */
                if (v_osc_bal > 0.02f) {
                    v->phase2[0] += (base_hz * v_osc2_ratio) / SAMPLE_RATE;
                    if (v->phase2[0] >= 1.0f) v->phase2[0] -= 1.0f;
                    float s2 = blep_saw(v->phase2[0], (base_hz * v_osc2_ratio) / SAMPLE_RATE);
                    osc_l = osc_l * (1.0f - v_osc_bal * 0.55f) + s2 * v_osc_bal * 0.65f;
                    osc_r = osc_r * (1.0f - v_osc_bal * 0.55f) + s2 * v_osc_bal * 0.65f;
                }
            } else {
                for (int u = 0; u < v_uni; u++) {
                    float off = (v_uni == 1) ? 0.0f : ((float)u / (float)(v_uni - 1) - 0.5f) * 2.0f;
                    float det_mul = v_det_mul[vi][u];
                    float u_hz = base_hz * det_mul;
                    float dt = clampf(u_hz / SAMPLE_RATE, 0.0001f, 0.45f);
                    v->phase[u] += dt;
                    if (v->phase[u] >= 1.0f) v->phase[u] -= 1.0f;
                    float p = v->phase[u];
                    float s = 0.0f;

                    switch (v_eng) {
                        case ENG_HYPERSAW: {
                            float p2 = p + 0.37f; if (p2 >= 1.0f) p2 -= 1.0f;
                            float p3 = p + 0.71f; if (p3 >= 1.0f) p3 -= 1.0f;
                            s = (blep_saw(p, dt) + 0.70f * blep_saw(p2, dt) + 0.48f * blep_saw(p3, dt)) * 0.46f;
                            break;
                        }
                        case ENG_SAW:
                            s = blep_saw(p, dt);
                            break;
                        case ENG_PWM:
                            s = blep_sqr(p, clampf(v_pw, 0.08f, 0.92f), dt);
                            break;
                        case ENG_TRIANGLE: {
                            float tr = 1.0f - 4.0f * fabsf(p - 0.5f);
                            s = tr * 0.92f + 0.08f * fast_sin01(p);
                            break;
                        }
                        case ENG_SYNC: {
                            float ratio = 1.7f + v_det * 3.8f + v->fenv * 1.6f;
                            float sp = p * ratio;
                            float s_dt = clampf(dt * ratio, 0.0002f, 0.45f);
                            sp -= (float)(int)sp;
                            s = blep_saw(sp, s_dt) * 0.92f;
                            break;
                        }
                        case ENG_WAVETABL: {
                            float wt = v_pw; /* K3 WT POS */
                            s = fast_sin01(p) * (1.0f - 0.45f * wt)
                              + fast_sin01(p * 2.0f) * (0.45f * (0.3f + 0.7f * fast_sin01(wt * 0.5f)))
                              + fast_sin01(p * 3.0f) * (0.34f * wt)
                              + fast_sin01(p * 4.0f) * (0.24f * wt * wt)
                              + fast_sin01(p * 5.0f) * (0.20f * wt);
                            break;
                        }
                        case ENG_FM2OP: {
                            float idx = (v_pw * 4.2f + v_fm_amt * 3.5f) * (0.35f + 0.65f * v->fenv);
                            float m = fast_sin01(p * v_fm2op_mr);
                            s = fast_sin01(p + m * (idx * (1.0f / 6.2831853f)));
                            break;
                        }
                        case ENG_WAVEFOLD: {
                            float fold_g = 1.0f + v_pw * 5.5f + v->fenv * 1.6f;
                            float raw = fast_sin01(p) * fold_g;
                            s = fast_sin01(raw * 0.25f);
                            break;
                        }
                        case ENG_SUPERSQR: {
                            float p2 = p + 0.27f; if (p2 >= 1.0f) p2 -= 1.0f;
                            s = (blep_sqr(p, 0.5f, dt) + 0.78f * blep_sqr(p2, 0.42f, dt)) * 0.55f;
                            break;
                        }
                        case ENG_FORMANT: {
                            static const float VF1[5] = {730.0f, 530.0f, 270.0f, 570.0f, 300.0f};
                            static const float VF2[5] = {1090.0f, 1840.0f, 2290.0f, 840.0f, 870.0f};
                            float vf = v_pw * 4.0f;
                            int v0 = (int)vf; if (v0 > 3) v0 = 3;
                            float frac = vf - (float)v0;
                            float f1m = VF1[v0] + (VF1[v0 + 1] - VF1[v0]) * frac;
                            float f2m = VF2[v0] + (VF2[v0 + 1] - VF2[v0]) * frac;
                            float exc = blep_saw(p, dt) * 0.55f;
                            s = svf_step(exc, f1m, 72.0f, 1, &v->form_p1, &v->form_p2) * 1.4f
                              + fast_sin01(p) * 0.32f
                              + fast_sin01(p * (f2m / fmaxf(50.0f, u_hz))) * 0.22f * (1.0f - p);
                            break;
                        }
                        case ENG_CHORD: {
                            if (u == 0) {
                                int ct = ((int)(v_pw * 7.99f)) & 7;
                                float cs = 0.0f;
                                for (int ci = 0; ci < 4; ci++) {
                                    float ch_hz = base_hz * CHORD_RATIO[ct][ci];
                                    float cdt = clampf(ch_hz / SAMPLE_RATE, 0.0001f, 0.45f);
                                    v->chord_ph[ci] += cdt;
                                    if (v->chord_ph[ci] >= 1.0f) v->chord_ph[ci] -= 1.0f;
                                    cs += blep_saw(v->chord_ph[ci], cdt) * 0.28f;
                                }
                                s = cs;
                            } else {
                                s = blep_saw(p, dt) * 0.32f;
                            }
                            break;
                        }
                        default:
                            s = blep_saw(p, dt);
                            break;
                    }

                    /* Hard SYNC toggle on EDIT 3/3 enhances any osc with aggressive slave reset */
                    if (v_osc_sync && v_eng != ENG_SYNC) {
                        float sp = p * (1.5f + v_osc_bal * 3.0f);
                        sp -= (float)(int)sp;
                        s = 0.55f * s + 0.45f * blep_saw(sp, clampf(dt * 2.2f, 0.0002f, 0.45f));
                    }

                    /* OSC 2 + FM AMT + RING MOD blend */
                    float dt2 = clampf((base_hz * v_osc2_ratio * det_mul) / SAMPLE_RATE, 0.0001f, 0.45f);
                    v->phase2[u] += dt2;
                    if (v->phase2[u] >= 1.0f) v->phase2[u] -= 1.0f;
                    float s2 = blep_saw(v->phase2[u], dt2);
                    if (v_fm_amt > 0.01f && v_eng != ENG_FM2OP) {
                        s = fast_sin01(p + s2 * (v_fm_amt * 0.5092958f)) * 0.65f + s * 0.35f;
                    }
                    if (v_ring_amt > 0.01f) {
                        s = s * (1.0f - v_ring_amt * 0.72f) + (s * s2) * (v_ring_amt * 1.15f);
                    }
                    if (v_osc_bal > 0.01f && v_eng != ENG_FM2OP) {
                        s = s * (1.0f - v_osc_bal * 0.62f) + s2 * (v_osc_bal * 0.68f);
                    }

                    /* TRUE stereo unison panning */
                    float pan = clampf(0.5f + off * v_uni_spread + (v_trk_own ? 0.0f : lfo_pan), 0.02f, 0.98f);
                    osc_l += s * (1.0f - pan);
                    osc_r += s * pan;
                }
                float norm = 1.0f / sqrtf((float)v_uni);
                osc_l *= norm * 1.35f;
                osc_r *= norm * 1.35f;
            }

            /* Sub (3 shapes: SQR / SIN / TRI) + Noise */
            v->sub_phase += v_sub_dt[vi];
            if (v->sub_phase >= 1.0f) v->sub_phase -= 1.0f;
            float sub_s;
            if (v_sub_wave == 1) sub_s = fast_sin01(v->sub_phase);
            else if (v_sub_wave == 2) sub_s = 1.0f - 4.0f * fabsf(v->sub_phase - 0.5f);
            else sub_s = (v->sub_phase < 0.5f ? 0.8f : -0.8f);
            float sub = sub_s * v_sub_lvl * 0.48f;
            float noi = frand() * v_noi_lvl * 0.24f;
            float xl = apply_sat(osc_l + sub + noi, v_sat_mode, v_drv);
            float xr = apply_sat(osc_r + sub + noi, v_sat_mode, v_drv);

            /* Dual Stereo SVF Filters using control-rate cached f/q coefficients */
            float f1 = v_f1[vi], q1 = v_q1[vi];
            float f2 = v_f2[vi], q2 = v_q2[vi];

            float o1l = svf_step_fq(xl, f1, q1, v_f1_type, &v->f1_lp_l, &v->f1_bp_l);
            float o1r = svf_step_fq(xr, f1, q1, v_f1_type, &v->f1_lp_r, &v->f1_bp_r);
            float o2l, o2r;
            if (v_f_route == 0) { /* SERIAL */
                o2l = svf_step_fq(o1l, f2, q2, v_f2_type, &v->f2_lp_l, &v->f2_bp_l);
                o2r = svf_step_fq(o1r, f2, q2, v_f2_type, &v->f2_lp_r, &v->f2_bp_r);
                xl = o1l * (1.0f - v_f_bal * 0.8f) + o2l * (0.2f + v_f_bal * 0.8f);
                xr = o1r * (1.0f - v_f_bal * 0.8f) + o2r * (0.2f + v_f_bal * 0.8f);
            } else if (v_f_route == 1) { /* PARALLEL */
                o2l = svf_step_fq(xl, f2, q2, v_f2_type, &v->f2_lp_l, &v->f2_bp_l);
                o2r = svf_step_fq(xr, f2, q2, v_f2_type, &v->f2_lp_r, &v->f2_bp_r);
                xl = o1l * (1.0f - v_f_bal) + o2l * v_f_bal;
                xr = o1r * (1.0f - v_f_bal) + o2r * v_f_bal;
            } else { /* SPLIT (L=F1, R=F2) */
                o2l = svf_step_fq(xl, f2, q2, v_f2_type, &v->f2_lp_l, &v->f2_bp_l);
                o2r = svf_step_fq(xr, f2, q2, v_f2_type, &v->f2_lp_r, &v->f2_bp_r);
                xl = o1l * (1.0f - v_f_bal * 0.35f) + o2l * (v_f_bal * 0.35f);
                xr = o2r * (0.65f + v_f_bal * 0.35f) + o1r * ((1.0f - v_f_bal) * 0.35f);
            }

            float vel_m = (1.0f - v_vel_sens) + v_vel_sens * v->vel;
            /* v13: GROUP A-D order = 0=SYNTH, 1=ARP, 2=PROG, 3=DRUMS + balanced headroom! */
            float trk_lvl, trk_send, trk_dly, trk_rev, trk_drv;
            if (v->track == 1) { trk_lvl = arp_lvl * g_mute_sm[1]; trk_send = arp_send; trk_dly = arp_dly_s; trk_rev = arp_rev_s; trk_drv = arp_drv_k; }
            else if (v->track == 2) { trk_lvl = prog_lvl * 0.56f * g_mute_sm[2]; trk_send = prog_send; trk_dly = prog_dly_s; trk_rev = prog_rev_s; trk_drv = prog_drv_k; }
            else { trk_lvl = synth_lvl * g_mute_sm[0]; trk_send = synth_send; trk_dly = synth_dly_s; trk_rev = synth_rev_s; trk_drv = synth_drv_k; }
            float amp = v->env * vel_m * 0.20f * trk_lvl * (v_trk_own ? 1.0f : lfo_amp_mul) * ((v->track == 0) ? at_amp_mul : 1.0f);
            if (trk_drv > 0.01f) {
                float dg = 1.0f + trk_drv * 3.8f;
                float norm = 1.0f / (1.0f + trk_drv * 0.9f);
                xl = fast_tanh(xl * dg) * norm;
                xr = fast_tanh(xr * dg) * norm;
            }
            float vl = xl * amp, vr = xr * amp;
            v->last_l = vl;
            v->last_r = vr;
            if (v->track == 2) {
                /* Accumulate Track 2 (PROG) separately for clean ~260 Hz high-pass anti-mud filtering */
                prog_l += vl;
                prog_r += vr;
            } else {
                sl += vl;
                sr += vr;
                fx_in_l += vl * trk_send;
                fx_in_r += vr * trk_send;
                dly_bus_l += vl * trk_dly;
                dly_bus_r += vr * trk_dly;
                rev_bus_l += vl * trk_rev;
                rev_bus_r += vr * trk_rev;
            }
        }
        /* v24: Clean 2-pole ~260 Hz high-pass (12 dB/oct) on PROG bus removes low-mid mud under Synth & Drums */
        if (fabsf(prog_l) > 1e-6f || fabsf(prog_r) > 1e-6f || fabsf(g_prog_hp_y_l) > 1e-6f || fabsf(g_prog_hp_y_r) > 1e-6f || fabsf(g_prog_hp2_y_l) > 1e-6f || fabsf(g_prog_hp2_y_r) > 1e-6f) {
            const float hp_r = 0.963f; /* ~260 Hz @ 44.1 kHz */
            float pl1 = prog_l - g_prog_hp_x_l + hp_r * g_prog_hp_y_l;
            g_prog_hp_x_l = prog_l; g_prog_hp_y_l = sanitize(pl1);
            float pl_hp = pl1 - g_prog_hp2_x_l + hp_r * g_prog_hp2_y_l;
            g_prog_hp2_x_l = pl1; g_prog_hp2_y_l = sanitize(pl_hp);
            float pr1 = prog_r - g_prog_hp_x_r + hp_r * g_prog_hp_y_r;
            g_prog_hp_x_r = prog_r; g_prog_hp_y_r = sanitize(pr1);
            float pr_hp = pr1 - g_prog_hp2_x_r + hp_r * g_prog_hp2_y_r;
            g_prog_hp2_x_r = pr1; g_prog_hp2_y_r = sanitize(pr_hp);
            sl += pl_hp; sr += pr_hp;
            fx_in_l += pl_hp * prog_send; fx_in_r += pr_hp * prog_send;
            dly_bus_l += pl_hp * prog_dly_s; dly_bus_r += pr_hp * prog_dly_s;
            rev_bus_l += pl_hp * prog_rev_s; rev_bus_r += pr_hp * prog_rev_s;
        }
        /* Smooth click-free voice-steal micro-fade tail (~0.6 ms) */
        if (fabsf(g_declick_l) > 1e-5f || fabsf(g_declick_r) > 1e-5f) {
            sl += g_declick_l;
            sr += g_declick_r;
            g_declick_l *= 0.935f;
            g_declick_r *= 0.935f;
        }

        /* BPM-synced 12-shape Trance Gate applied to synth/arp/prog bus & FX send */
        if (gate_shape > 0) {
            g_gate_phase += gate_step_hz / SAMPLE_RATE;
            if (g_gate_phase >= 16.0f) g_gate_phase -= 16.0f;
            float gt = GATE_PATS[gate_shape][(int)g_gate_phase & 15];
            g_gate_env += (gt - g_gate_env) * gate_slew;
            float eff_dep = clampf(gate_dep_base + mod[21] * 0.5f, 0.0f, 1.0f);
            float gmul = 1.0f - eff_dep * (1.0f - g_gate_env);
            sl *= gmul; sr *= gmul;
            fx_in_l *= gmul; fx_in_r *= gmul;
            dly_bus_l *= gmul; dly_bus_r *= gmul;
            rev_bus_l *= gmul; rev_bus_r *= gmul;
        }

        /* Real Sidechain Ducking on synth bus & FX send */
        if (g_duck_env > 0.001f) {
            float dm = 1.0f - duck_amt * 0.85f * g_duck_env;
            sl *= dm; sr *= dm;
            fx_in_l *= dm; fx_in_r *= dm;
            dly_bus_l *= dm; dly_bus_r *= dm;
            rev_bus_l *= dm; rev_bus_r *= dm;
            g_duck_env *= duck_coef;
        }

        /* v15: Authentic 20-kit drum engine — punchy transients + ear-safe damped noise (POST-FX dry!) */
        int cur_kit = ((int)g_params[P_DRUM_KIT]) % 20;
        if (cur_kit < 0) cur_kit += 20;
        float k_hlc = KIT_HLC[cur_kit];
        float dsum = 0.0f;
        for (int dv = 0; dv < DRUM_VOICES; dv++) {
            DrumHit *h = &g_drum_hits[dv];
            if (!h->active) continue;
            h->age_s += 1.0f / SAMPLE_RATE;
            h->env *= h->env_mul;
            h->body_env *= h->body_mul;
            h->snap_env *= h->snap_mul;
            /* Kit-authentic pitch & click envelope speeds */
            float p_dec = (cur_kit == 0) ? 0.9974f : (cur_kit == 1) ? 0.9956f : (cur_kit == 12 ? 0.9942f : 0.9966f);
            float c_dec = (cur_kit == 1 || cur_kit == 5 || cur_kit == 11) ? 0.985f : 0.980f;
            h->pitch_env *= p_dec;
            h->click_env *= c_dec;
            if (h->env < 0.0009f && h->snap_env < 0.0009f) { h->active = 0; continue; }

            float p_sweep = (dv == 0) ? ((cur_kit == 0) ? 2.1f : (cur_kit == 1) ? 4.4f : (cur_kit == 5 || cur_kit == 11) ? 5.0f : (cur_kit == 12) ? 6.8f : 3.9f)
                                      : ((dv == 4 || dv == 5) ? 1.65f : (dv == 1 ? ((cur_kit == 1) ? 0.95f : 0.55f) : 0.35f));
            float hz = h->tone * (1.0f + p_sweep * h->pitch_env);
            h->phase += hz / SAMPLE_RATE;
            if (h->phase >= 1.0f) h->phase -= 1.0f;

            float kt = clampf(g_drum_tone[dv] / 100.0f, 0.08f, 1.0f);
            float nraw = frand();
            float n_coef = clampf(k_hlc * (0.58f + 0.58f * kt), 0.12f, 0.68f);
            h->bp_s1 += (nraw - h->bp_s1) * n_coef;
            /* Two-stage HP tilt for crisp, ear-safe snare wire & hat snap */
            h->hp_s1 += (h->bp_s1 - h->hp_s1) * ((dv == 2 || dv == 3) ? 0.34f : 0.14f);
            float n_hp = h->bp_s1 - h->hp_s1;
            h->bp_s2 += (n_hp - h->bp_s2) * 0.48f;

            float s = 0.0f;
            float v_trim = 1.0f;
            float out_env = h->env;

            if (dv == 0) {
                /* KICK DRUM */
                float body = fast_sin01(h->phase);
                if (cur_kit == 0) {
                    float sat_b = body + 0.08f * fast_sin01(h->phase * 2.0f) * h->pitch_env;
                    float clk = (h->age_s < 0.0028f) ? (h->bp_s1 * (0.14f + 0.24f * kt) * (1.0f - h->age_s / 0.0028f)) : 0.0f;
                    s = fast_tanh((sat_b * (1.08f + 0.22f * h->pitch_env) + clk) * 1.18f);
                    v_trim = 1.32f;
                } else if (cur_kit == 1) {
                    float tri = 1.0f - 4.0f * fabsf(h->phase - 0.5f);
                    float b909 = body * 0.78f + tri * 0.28f;
                    float b_env = (h->age_s < 0.0045f) ? (1.0f - h->age_s / 0.0045f) : 0.0f;
                    float beater = (b_env * b_env) * (0.48f + 0.52f * kt) * (0.55f + 0.45f * n_hp);
                    float punch = fast_sin01(h->phase * 3.0f) * h->click_env * h->click_env * (0.28f + 0.22f * kt);
                    s = fast_tanh((b909 * (1.28f + 0.52f * h->pitch_env) + beater + punch) * 1.44f);
                    v_trim = 1.30f;
                } else if (cur_kit == 5 || cur_kit == 11 || cur_kit == 18) {
                    float click = (fast_sin01(h->phase * 3.0f) * 0.52f + n_hp * 0.58f) * h->click_env * (0.48f + 0.36f * kt);
                    s = fast_tanh((body * (1.18f + 0.46f * h->pitch_env) + click) * 1.38f);
                    v_trim = 1.26f;
                } else if (cur_kit == 6 || cur_kit == 7 || cur_kit == 8) {
                    s = fast_tanh((body * 1.15f + fast_sin01(h->phase * 2.0f) * 0.18f + h->bp_s1 * h->click_env * 0.45f) * 1.28f);
                    v_trim = 1.24f;
                } else if (cur_kit == 12) {
                    float fm = fast_sin01(h->phase + h->pitch_env * 0.716197f * fast_sin01(h->phase * 2.5f));
                    s = fast_tanh((body * 0.65f + fm * 0.55f + h->bp_s1 * h->click_env * 0.60f) * 1.30f);
                    v_trim = 1.22f;
                } else if (cur_kit == 13 || cur_kit == 15) {
                    s = body * 0.92f + h->bp_s1 * h->click_env * 0.14f;
                    v_trim = 1.18f;
                } else if (cur_kit == 19) {
                    s = fast_tanh((body * 1.85f + n_hp * h->click_env * 0.65f) * 2.1f);
                    v_trim = 1.20f;
                } else if (cur_kit == 16) {
                    s = fast_tanh((body * 1.2f + h->bp_s1 * h->click_env * 0.25f) * 1.25f) * 0.92f;
                    v_trim = 1.22f;
                } else {
                    float clk_amt = (cur_kit == 14) ? 0.24f : 0.46f;
                    s = fast_tanh((body * (1.08f + 0.36f * h->pitch_env) + n_hp * h->click_env * clk_amt) * 1.25f);
                    v_trim = 1.24f;
                }
            } else if (dv == 1) {
                /* SNARE DRUM — dual-tone resonant body + SVF bandpass snare wires + crisp stick transient */
                float ratio2 = (cur_kit == 0) ? 1.833f : (cur_kit == 1) ? 1.745f : 1.68f;
                h->phase2 += (hz * ratio2) / SAMPLE_RATE;
                if (h->phase2 >= 1.0f) h->phase2 -= 1.0f;
                float osc1 = fast_sin01(h->phase);
                float osc2 = fast_sin01(h->phase2);
                float body = (cur_kit == 0) ? (osc1 * 0.64f + osc2 * 0.48f)
                           : (cur_kit == 1) ? (osc1 * 0.70f + osc2 * 0.38f + (1.0f - 4.0f * fabsf(h->phase - 0.5f)) * 0.16f)
                           : (osc1 * 0.68f + osc2 * 0.32f);

                float bf = (cur_kit == 0) ? (0.28f + kt * 0.22f)
                         : (cur_kit == 1) ? (0.24f + kt * 0.24f)
                         : (0.20f + kt * 0.24f);
                h->bp_l = sanitize(h->bp_l + bf * h->bp_b);
                float b_hp = nraw - h->bp_l - 0.42f * h->bp_b;
                h->bp_b = sanitize(h->bp_b + bf * b_hp);
                float wires = h->bp_b * 0.72f + n_hp * (0.28f + 0.32f * kt);

                float crack = (h->age_s < 0.0032f) ? (nraw * (1.0f - h->age_s / 0.0032f) * (0.35f + 0.35f * kt)) : 0.0f;
                float b_gain = (cur_kit == 0) ? 0.62f : (cur_kit == 1) ? 0.76f : (cur_kit == 6 || cur_kit == 8 ? 0.72f : 0.58f);
                float w_gain = (cur_kit == 0) ? (0.68f + 0.78f * kt)
                             : (cur_kit == 1) ? (0.72f + 0.85f * kt)
                             : (cur_kit == 13 || cur_kit == 15) ? (0.28f + 0.32f * kt)
                             : (0.58f + 0.72f * kt);
                s = fast_tanh((body * b_gain * h->body_env + wires * w_gain * h->snap_env + crack) * 1.38f);
                out_env = 1.0f;
                v_trim = (cur_kit == 0 || cur_kit == 1) ? 1.18f : 1.08f;
            } else if (dv == 2 || dv == 3) {
                static const float METAL_HZ[6] = { 205.3f, 304.4f, 369.6f, 522.7f, 540.0f, 800.0f };
                float fscale = (hz / ((dv == 2) ? 440.0f : 390.0f)) * ((cur_kit == 1) ? 1.08f : (cur_kit == 12 ? 1.24f : 1.0f));
                float met_sum = 0.0f;
                for (int m = 0; m < 6; m++) {
                    h->metal_ph[m] += (METAL_HZ[m] * fscale) / SAMPLE_RATE;
                    if (h->metal_ph[m] >= 1.0f) h->metal_ph[m] -= 1.0f;
                    met_sum += (h->metal_ph[m] < 0.5f) ? 0.1667f : -0.1667f;
                }
                float hp_c = (cur_kit == 0) ? 0.42f : (cur_kit == 1) ? 0.48f : 0.40f;
                h->hp_s2 += (met_sum - h->hp_s2) * hp_c;
                float met_hp = met_sum - h->hp_s2;
                float bf = clampf(0.46f + kt * 0.24f, 0.30f, 0.72f);
                h->bp_l = sanitize(h->bp_l + bf * h->bp_b);
                float b_hp = met_hp - h->bp_l - 0.65f * h->bp_b;
                h->bp_b = sanitize(h->bp_b + bf * b_hp);
                float met_lvl = (cur_kit == 0) ? 2.40f : (cur_kit == 1) ? 2.15f : 1.55f;
                float air_lvl = (cur_kit == 0) ? (0.42f + 0.48f * kt) : (cur_kit == 1) ? (0.72f + 0.68f * kt) : (0.78f + 0.56f * kt);
                s = fast_tanh((h->bp_b * met_lvl + n_hp * air_lvl) * 1.45f);
                v_trim = (cur_kit == 13 || cur_kit == 14 || cur_kit == 15) ? 0.54f : (cur_kit == 0 || cur_kit == 1 ? 0.92f : 0.78f);
            } else if (dv == 4 || dv == 5) {
                float knock = (cur_kit == 1) ? 0.26f : 0.12f;
                s = fast_tanh(fast_sin01(h->phase) * (0.98f + 0.32f * h->pitch_env + knock * h->click_env * fast_sin01(h->phase * 2.0f)));
                v_trim = (cur_kit == 0 || cur_kit == 1) ? 0.96f : 0.88f;
            } else if (dv == 6) {
                float ag = h->age_s;
                float flam = 0.0f;
                if (ag < 0.011f)      flam = expf(-ag * 280.0f);
                else if (ag < 0.022f) flam = expf(-(ag - 0.011f) * 280.0f) * 0.95f;
                else if (ag < 0.033f) flam = expf(-(ag - 0.022f) * 260.0f) * 0.92f;
                else                  flam = expf(-(ag - 0.033f) * ((cur_kit == 0) ? 10.5f : 14.0f)) * 0.88f;
                float bf = (cur_kit == 0) ? (0.14f + kt * 0.12f) : (0.19f + kt * 0.16f);
                h->bp_l = sanitize(h->bp_l + bf * h->bp_b);
                float b_hp = nraw - h->bp_l - 0.32f * h->bp_b;
                h->bp_b = sanitize(h->bp_b + bf * b_hp);
                s = fast_tanh(h->bp_b * (0.95f + 0.45f * kt) * flam * 1.48f);
                out_env = 1.0f;
                if (ag > h->decay * 1.8f && flam < 0.002f) { h->active = 0; continue; }
                v_trim = (cur_kit == 0 || cur_kit == 1) ? 1.04f : 0.88f;
            } else {
                h->phase2 += (hz * ((cur_kit == 0) ? 0.292f : 1.504f)) / SAMPLE_RATE;
                if (h->phase2 >= 1.0f) h->phase2 -= 1.0f;
                if (cur_kit == 0) {
                    float r1 = 1.0f - 4.0f * fabsf(h->phase - 0.5f);
                    float r2 = 1.0f - 4.0f * fabsf(h->phase2 - 0.5f);
                    s = fast_tanh((r1 * 0.65f + r2 * 0.55f + n_hp * 0.12f * kt) * 1.45f);
                } else {
                    float rtone = (fast_sin01(h->phase) + 0.72f * fast_sin01(h->phase2)) * 0.45f;
                    s = fast_tanh((rtone + n_hp * 0.28f * kt) * 1.38f);
                }
                v_trim = 0.84f;
            }
            dsum += s * out_env * h->level * v_trim * 0.295f; /* v29: punchy studio-balanced drums */
        }
        if (drm_bus == 1) dsum = fast_tanh(dsum * 1.48f) * 0.92f;
        else if (drm_bus == 2) dsum = fast_tanh(dsum * 1.95f) * 0.95f;
        else if (drm_bus == 3) {
            if (++g_crush_cnt >= 3) { g_crush_cnt = 0; g_crush_hold = floorf(dsum * 14.0f) / 14.0f; }
            dsum = g_crush_hold * 0.92f;
        }
        float drum_out = dsum * drum_lvl * g_mute_sm[3];

        /* Startup boot chime (kept clean on synth/master bus) */
        float chime_out = 0.0f;
        if (g_chime_pos >= 0) {
            int step_len = (int)(0.115f * SAMPLE_RATE);
            int total_len = (int)(1.8f * SAMPLE_RATE);
            if (g_chime_note < 5 && g_chime_pos == g_chime_note * step_len) {
                g_chime_env[g_chime_note] = 0.22f;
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
            chime_out = cs * 0.32f;
            g_chime_pos++;
            if (g_chime_pos > total_len) g_chime_pos = -1;
        }

        /* Crisp woodblock Metronome (post-FX!) */
        float metro_out = 0.0f;
        if (g_metro_env > 0.001f) {
            g_metro_phase += g_metro_hz / SAMPLE_RATE;
            if (g_metro_phase >= 1.0f) g_metro_phase -= 1.0f;
            metro_out = (sinf(g_metro_phase * 2.0f * (float)M_PI) + 0.35f * sinf(g_metro_phase * 4.0f * (float)M_PI)) * g_metro_env * 0.16f;
            g_metro_env *= 0.9985f;
        }

        /* ---- INDEPENDENT PER-TRACK SEND FX TANK (BigSky FDN + Shimmer + Magneto/TimeLine Tape Delay) ---- */
        const float fx_sm_k = 0.0018f; /* ~11.5 ms one-pole smoothing — zero knob stepping/zipper! */
        g_dly_mix_sm += (clampf(dly_mix_base + mod[8] * 0.30f, 0.0f, 0.95f) - g_dly_mix_sm) * fx_sm_k;
        g_dly_fb_sm  += (clampf(dly_fb, 0.0f, 0.92f) - g_dly_fb_sm) * fx_sm_k;
        g_rev_mix_sm += (clampf(rev_mix_base + mod[8] * 0.28f + mod[22] * 0.22f, 0.0f, 1.0f) - g_rev_mix_sm) * fx_sm_k;
        g_rev_fb_sm  += (rev_fb - g_rev_fb_sm) * 0.0008f;
        g_rev_damp_sm += (rev_damp - g_rev_damp_sm) * 0.0012f;
        g_shim_sm    += (clampf(shim_base + mod[14] * 0.40f, 0.0f, 1.0f) - g_shim_sm) * fx_sm_k;
        g_cloud_sm   += (clampf(cloud_base + ((mod_dest == 4) ? g_mw_sm * 0.85f : 0.0f), 0.0f, 1.0f) - g_cloud_sm) * fx_sm_k;
        g_rev_pd_sm  += (rev_pd_tgt - g_rev_pd_sm) * 0.0006f;

        /* 1) Magneto / TimeLine Stereo Ping-Pong Tape Delay with subtle wow/flutter & HP/LP tone loop */
        g_dly_wow_ph += 0.55f / SAMPLE_RATE;
        if (g_dly_wow_ph >= 1.0f) g_dly_wow_ph -= 1.0f;
        float dly_wow = fast_sin01(g_dly_wow_ph) * 6.5f + fast_sin01(g_dly_wow_ph * 3.7f) * 1.8f;
        float dly_t = clampf(dly_time_base + mod[20] * 0.035f, 0.02f, 0.96f);
        g_dly_time_sm += (dly_t - g_dly_time_sm) * 0.0020f;
        float dly_f = g_dly_time_sm * (float)(DELAY_MAX_SAMPLES - 96) + dly_wow;
        if (dly_f < 48.0f) dly_f = 48.0f;
        if (dly_f > (float)(DELAY_MAX_SAMPLES - 8)) dly_f = (float)(DELAY_MAX_SAMPLES - 8);
        int dly_i = (int)dly_f;
        float dly_frac = dly_f - (float)dly_i;
        int rp0 = g_delay_pos - dly_i;
        if (rp0 < 0) rp0 += DELAY_MAX_SAMPLES;
        int rp1 = rp0 - 1;
        if (rp1 < 0) rp1 += DELAY_MAX_SAMPLES;
        float dl = g_delay_l[rp0] + (g_delay_l[rp1] - g_delay_l[rp0]) * dly_frac;
        float dr = g_delay_r[rp0] + (g_delay_r[rp1] - g_delay_r[rp0]) * dly_frac;
        /* Warm analog tape tone: ~3.8 kHz LP + ~130 Hz HP + gentle tape saturation knee */
        g_dly_lp_l = sanitize(g_dly_lp_l + (dl - g_dly_lp_l) * 0.36f);
        g_dly_lp_r = sanitize(g_dly_lp_r + (dr - g_dly_lp_r) * 0.36f);
        g_dly_hp_l = sanitize(g_dly_hp_l + (g_dly_lp_l - g_dly_hp_l) * 0.017f);
        g_dly_hp_r = sanitize(g_dly_hp_r + (g_dly_lp_r - g_dly_hp_r) * 0.017f);
        float dly_fb_l = g_dly_lp_l - g_dly_hp_l;
        float dly_fb_r = g_dly_lp_r - g_dly_hp_r;
        g_delay_l[g_delay_pos] = fast_tanh((dly_bus_l + dly_fb_r * g_dly_fb_sm) * 1.04f) * 0.96f;
        g_delay_r[g_delay_pos] = fast_tanh((dly_bus_r + dly_fb_l * g_dly_fb_sm) * 1.04f) * 0.96f;
        g_delay_pos++;
        if (g_delay_pos >= DELAY_MAX_SAMPLES) g_delay_pos = 0;
        float fx_dly_l = fx_in_l + dl * g_dly_mix_sm * 0.40f;
        float fx_dly_r = fx_in_r + dr * g_dly_mix_sm * 0.40f;

        /* 2) BigSky-Class Stereo Pre-Delay -> 2x2 Input Diffusers -> 8-Line Modulated Hadamard FDN Tank */
        float rev_in_gain = (space_era == 4) ? 0.28f : 0.58f;
        g_rev_pd_l[g_rev_pd_w] = sanitize((rev_bus_l + dl * g_dly_mix_sm * 0.18f) * rev_in_gain);
        g_rev_pd_r[g_rev_pd_w] = sanitize((rev_bus_r + dr * g_dly_mix_sm * 0.18f) * rev_in_gain);
        int pd_i = (int)clampf(g_rev_pd_sm, 64.0f, (float)(REV_PD_LEN - 4));
        int pd_r = (g_rev_pd_w - pd_i) & (REV_PD_LEN - 1);
        float p_l = g_rev_pd_l[pd_r];
        float p_r = g_rev_pd_r[pd_r];
        g_rev_pd_w = (g_rev_pd_w + 1) & (REV_PD_LEN - 1);

        /* Two cascaded diffusion allpasses per channel smear transients into silky air */
        float ap1lb = g_ap_in1_l[g_ap_in1_lp];
        float df_l = -0.58f * p_l + ap1lb;
        g_ap_in1_l[g_ap_in1_lp] = sanitize(p_l + 0.58f * ap1lb);
        if (++g_ap_in1_lp >= AP_IN1_L) g_ap_in1_lp = 0;
        float ap2lb = g_ap_in2_l[g_ap_in2_lp];
        float diff_l = -0.56f * df_l + ap2lb;
        g_ap_in2_l[g_ap_in2_lp] = sanitize(df_l + 0.56f * ap2lb);
        if (++g_ap_in2_lp >= AP_IN2_L) g_ap_in2_lp = 0;

        float ap1rb = g_ap_in1_r[g_ap_in1_rp];
        float df_r = -0.58f * p_r + ap1rb;
        g_ap_in1_r[g_ap_in1_rp] = sanitize(p_r + 0.58f * ap1rb);
        if (++g_ap_in1_rp >= AP_IN1_R) g_ap_in1_rp = 0;
        float ap2rb = g_ap_in2_r[g_ap_in2_rp];
        float diff_r = -0.56f * df_r + ap2rb;
        g_ap_in2_r[g_ap_in2_rp] = sanitize(df_r + 0.56f * ap2rb);
        if (++g_ap_in2_rp >= AP_IN2_R) g_ap_in2_rp = 0;

        /* Subtle quadrature tank LFO modulation kills metallic ringing */
        g_rev_mod_ph += 0.31f / SAMPLE_RATE;
        if (g_rev_mod_ph >= 1.0f) g_rev_mod_ph -= 1.0f;
        float rm_a = fast_sin01(g_rev_mod_ph) * 9.5f;
        float rm_b = fast_sin01(g_rev_mod_ph + 0.25f) * 9.5f;
        float rm_c = fast_sin01(g_rev_mod_ph * 1.37f + 0.12f) * 7.5f;
        float rm_d = fast_sin01(g_rev_mod_ph * 1.37f + 0.62f) * 7.5f;
        float fdn_mod[8] = { rm_a, -rm_b, rm_c, -rm_d, rm_b, -rm_a, rm_d, -rm_c };

        /* Read 8 prime-length modulated tank lines with per-line damping LP & DC-blocker HP */
        float t_out[8];
        float damp_k = 1.0f - clampf(g_rev_damp_sm, 0.04f, 0.85f);
        for (int k = 0; k < 8; k++) {
            int len = FDN_LENS[k];
            float d = (float)(len - 16) + fdn_mod[k];
            int di = (int)d;
            float frac = d - (float)di;
            int idx0 = g_fdn_w[k] - di;
            if (idx0 < 0) idx0 += len;
            int idx1 = idx0 - 1;
            if (idx1 < 0) idx1 += len;
            float raw = g_fdn[k][idx0] + (g_fdn[k][idx1] - g_fdn[k][idx0]) * frac;
            g_fdn_lp[k] = sanitize(g_fdn_lp[k] + (raw - g_fdn_lp[k]) * damp_k);
            g_fdn_hp[k] = sanitize(g_fdn_hp[k] + (g_fdn_lp[k] - g_fdn_hp[k]) * 0.009f); /* ~70 Hz */
            t_out[k] = g_fdn_lp[k] - g_fdn_hp[k];
        }
        /* Stereo tank taps (decorrelated odd/even polarity for lush wide field) */
        float rl = (t_out[0] - t_out[1] + t_out[2] + t_out[4] - t_out[6]) * 0.44f;
        float rr = (t_out[4] - t_out[5] + t_out[6] + t_out[0] - t_out[2]) * 0.44f;

        /* 3) Click-Free Dual-Grain Stereo Shimmer (+12 st Octave + +7 st Fifth) */
        const float GRAIN_LEN = 4096.0f; /* ~85 ms lush silky grain */
        g_shim_buf_l[g_shim_w] = sanitize(diff_l * 0.55f + rl * 0.85f);
        g_shim_buf_r[g_shim_w] = sanitize(diff_r * 0.55f + rr * 0.85f);
        g_shim_ph += 1.0f / GRAIN_LEN;
        if (g_shim_ph >= 1.0f) g_shim_ph -= 1.0f;
        g_shim5_ph += 0.5f / GRAIN_LEN;
        if (g_shim5_ph >= 1.0f) g_shim5_ph -= 1.0f;

        float p1 = g_shim_ph;
        float p2 = (p1 + 0.5f >= 1.0f) ? (p1 - 0.5f) : (p1 + 0.5f);
        float w1 = 0.5f - 0.5f * fast_sin01(p1 + 0.25f); /* exact Hanning zero at wrap! */
        float w2 = 1.0f - w1;
        float d1 = 64.0f + (1.0f - p1) * GRAIN_LEN;
        float d2 = 64.0f + (1.0f - p2) * GRAIN_LEN;
        float r1p = (float)g_shim_w - d1; if (r1p < 0.0f) r1p += (float)SHIM_BUF_LEN;
        float r2p = (float)g_shim_w - d2; if (r2p < 0.0f) r2p += (float)SHIM_BUF_LEN;
        int i1o = (int)r1p; float f1o = r1p - (float)i1o;
        int i2o = (int)r2p; float f2o = r2p - (float)i2o;
        float o1l = g_shim_buf_l[i1o & (SHIM_BUF_LEN - 1)] + (g_shim_buf_l[(i1o + 1) & (SHIM_BUF_LEN - 1)] - g_shim_buf_l[i1o & (SHIM_BUF_LEN - 1)]) * f1o;
        float o2l = g_shim_buf_l[i2o & (SHIM_BUF_LEN - 1)] + (g_shim_buf_l[(i2o + 1) & (SHIM_BUF_LEN - 1)] - g_shim_buf_l[i2o & (SHIM_BUF_LEN - 1)]) * f2o;
        float o1r = g_shim_buf_r[i1o & (SHIM_BUF_LEN - 1)] + (g_shim_buf_r[(i1o + 1) & (SHIM_BUF_LEN - 1)] - g_shim_buf_r[i1o & (SHIM_BUF_LEN - 1)]) * f1o;
        float o2r = g_shim_buf_r[i2o & (SHIM_BUF_LEN - 1)] + (g_shim_buf_r[(i2o + 1) & (SHIM_BUF_LEN - 1)] - g_shim_buf_r[i2o & (SHIM_BUF_LEN - 1)]) * f2o;
        float oct_l = o1l * w1 + o2l * w2;
        float oct_r = o1r * w1 + o2r * w2;

        /* Celestial +7 st fifth shimmer grain (1.5x playback ratio) */
        float q1 = g_shim5_ph;
        float q2 = (q1 + 0.5f >= 1.0f) ? (q1 - 0.5f) : (q1 + 0.5f);
        float qw1 = 0.5f - 0.5f * fast_sin01(q1 + 0.25f);
        float qw2 = 1.0f - qw1;
        float qd1 = 64.0f + (1.0f - q1) * GRAIN_LEN;
        float qd2 = 64.0f + (1.0f - q2) * GRAIN_LEN;
        float qr1p = (float)g_shim_w - qd1; if (qr1p < 0.0f) qr1p += (float)SHIM_BUF_LEN;
        float qr2p = (float)g_shim_w - qd2; if (qr2p < 0.0f) qr2p += (float)SHIM_BUF_LEN;
        int qi1 = (int)qr1p; float qf1 = qr1p - (float)qi1;
        int qi2 = (int)qr2p; float qf2 = qr2p - (float)qi2;
        float f1l = g_shim_buf_l[qi1 & (SHIM_BUF_LEN - 1)] + (g_shim_buf_l[(qi1 + 1) & (SHIM_BUF_LEN - 1)] - g_shim_buf_l[qi1 & (SHIM_BUF_LEN - 1)]) * qf1;
        float f2l = g_shim_buf_l[qi2 & (SHIM_BUF_LEN - 1)] + (g_shim_buf_l[(qi2 + 1) & (SHIM_BUF_LEN - 1)] - g_shim_buf_l[qi2 & (SHIM_BUF_LEN - 1)]) * qf2;
        float f1r = g_shim_buf_r[qi1 & (SHIM_BUF_LEN - 1)] + (g_shim_buf_r[(qi1 + 1) & (SHIM_BUF_LEN - 1)] - g_shim_buf_r[qi1 & (SHIM_BUF_LEN - 1)]) * qf1;
        float f2r = g_shim_buf_r[qi2 & (SHIM_BUF_LEN - 1)] + (g_shim_buf_r[(qi2 + 1) & (SHIM_BUF_LEN - 1)] - g_shim_buf_r[qi2 & (SHIM_BUF_LEN - 1)]) * qf2;
        float fth_l = f1l * qw1 + f2l * qw2;
        float fth_r = f1r * qw1 + f2r * qw2;
        g_shim_w = (g_shim_w + 1) & (SHIM_BUF_LEN - 1);

        /* Band-limit shimmer (~260 Hz HP, ~5.8 kHz LP) so angelic octave+fifth gleams without mud or fizz */
        float shim_raw_l = oct_l * 0.72f + fth_r * 0.28f;
        float shim_raw_r = oct_r * 0.72f + fth_l * 0.28f;
        g_shim_hp_l = sanitize(g_shim_hp_l + (shim_raw_l - g_shim_hp_l) * 0.034f);
        g_shim_hp_r = sanitize(g_shim_hp_r + (shim_raw_r - g_shim_hp_r) * 0.034f);
        float sh_hpl = shim_raw_l - g_shim_hp_l;
        float sh_hpr = shim_raw_r - g_shim_hp_r;
        g_shim_lp_l = sanitize(g_shim_lp_l + (sh_hpl - g_shim_lp_l) * 0.48f);
        g_shim_lp_r = sanitize(g_shim_lp_r + (sh_hpr - g_shim_lp_r) * 0.48f);
        float shim_fb_l = g_shim_lp_l * g_shim_sm * 0.56f;
        float shim_fb_r = g_shim_lp_r * g_shim_sm * 0.56f;
        float shim_out_l = g_shim_lp_l * g_shim_sm * 0.78f;
        float shim_out_r = g_shim_lp_r * g_shim_sm * 0.78f;

        /* Unitary 4x4 Hadamard feedback mixing on L (0..3) and R (4..7) + gentle stereo cross-feed */
        float ls0 = t_out[0] + t_out[1], ls1 = t_out[0] - t_out[1], ls2 = t_out[2] + t_out[3], ls3 = t_out[2] - t_out[3];
        float rs0 = t_out[4] + t_out[5], rs1 = t_out[4] - t_out[5], rs2 = t_out[6] + t_out[7], rs3 = t_out[6] - t_out[7];
        float m_l[4] = { (ls0 + ls2) * 0.5f, (ls1 + ls3) * 0.5f, (ls0 - ls2) * 0.5f, (ls1 - ls3) * 0.5f };
        float m_r[4] = { (rs0 + rs2) * 0.5f, (rs1 + rs3) * 0.5f, (rs0 - rs2) * 0.5f, (rs1 - rs3) * 0.5f };
        float in_l_tank = diff_l + shim_fb_l;
        float in_r_tank = diff_r + shim_fb_r;
        for (int k = 0; k < 4; k++) {
            float sgn = (k & 1) ? -1.0f : 1.0f;
            float fl = (m_l[k] * 0.86f + m_r[(k + 1) & 3] * 0.14f) * g_rev_fb_sm + sgn * in_l_tank * 0.42f;
            float fr = (m_r[k] * 0.86f + m_l[(k + 2) & 3] * 0.14f) * g_rev_fb_sm + sgn * in_r_tank * 0.42f;
            g_fdn[k][g_fdn_w[k]] = soft_knee_hifi(fl);
            g_fdn[k + 4][g_fdn_w[k + 4]] = soft_knee_hifi(fr);
            if (++g_fdn_w[k] >= FDN_LENS[k]) g_fdn_w[k] = 0;
            if (++g_fdn_w[k + 4] >= FDN_LENS[k + 4]) g_fdn_w[k + 4] = 0;
        }
        float rev_wet_l = rl + shim_out_l;
        float rev_wet_r = rr + shim_out_r;

        /* v17: Lush Unity-Gain Stereo BBD Chorus fed by fx_in + reverb return (send-only!) */
        float chor_amt = g_cloud_sm;
        float chor_in_l = sanitize(fx_dly_l + rev_wet_l * g_rev_mix_sm * 0.32f);
        float chor_in_r = sanitize(fx_dly_r + rev_wet_r * g_rev_mix_sm * 0.32f);
        g_chor_l[g_chor_w] = soft_knee_hifi(chor_in_l);
        g_chor_r[g_chor_w] = soft_knee_hifi(chor_in_r);
        float chor_ret_l = 0.0f, chor_ret_r = 0.0f;
        if (chor_amt > 0.01f) {
            g_chor_ph += 0.48f / SAMPLE_RATE;
            if (g_chor_ph >= 1.0f) g_chor_ph -= 1.0f;
            float lfo_c1 = fast_sin01(g_chor_ph);
            float lfo_c2 = fast_sin01(g_chor_ph + 0.25f);
            float dl1 = 440.0f + lfo_c1 * 180.0f;  /* ~9..13 ms */
            float dl2 = 560.0f + lfo_c2 * 200.0f;  /* ~12..16 ms */
            float r1 = (float)g_chor_w - dl1; if (r1 < 0.0f) r1 += (float)CHOR_BUF_LEN;
            float r2 = (float)g_chor_w - dl2; if (r2 < 0.0f) r2 += (float)CHOR_BUF_LEN;
            int i1 = (int)r1; float f1 = r1 - (float)i1;
            int i2 = (int)r2; float f2 = r2 - (float)i2;
            float cl = g_chor_l[i1 & (CHOR_BUF_LEN - 1)] * (1.0f - f1) + g_chor_l[(i1 + 1) & (CHOR_BUF_LEN - 1)] * f1;
            float cr = g_chor_r[i2 & (CHOR_BUF_LEN - 1)] * (1.0f - f2) + g_chor_r[(i2 + 1) & (CHOR_BUF_LEN - 1)] * f2;
            chor_ret_l = (cl * 0.40f + cr * 0.14f) * chor_amt;
            chor_ret_r = (cr * 0.40f + cl * 0.14f) * chor_amt;
        }
        g_chor_w = (g_chor_w + 1) & (CHOR_BUF_LEN - 1);

        /* Smooth constant-power parallel mix: dry NEVER collapses to zero even at 100% Reverb! */
        float dry_keep = 0.12f * g_dly_mix_sm + 0.16f * g_rev_mix_sm + 0.08f * chor_amt;
        float rev_wet_g = 1.46f * fast_sin01(g_rev_mix_sm * 0.25f); /* sin(mix * pi/2) */
        sl = sanitize(sl - fx_in_l * dry_keep + dl * g_dly_mix_sm * 0.92f + rev_wet_l * rev_wet_g + chor_ret_l);
        sr = sanitize(sr - fx_in_r * dry_keep + dr * g_dly_mix_sm * 0.92f + rev_wet_r * rev_wet_g + chor_ret_r);

        /* HOME 2/2 Synth Stage: TILT EQ + M/S WIDTH + PUNCH */
        if (fabsf(tilt_amt) > 0.01f) {
            g_tilt_lp_l = sanitize(g_tilt_lp_l + (sl - g_tilt_lp_l) * 0.085f);
            g_tilt_lp_r = sanitize(g_tilt_lp_r + (sr - g_tilt_lp_r) * 0.085f);
            float hi_l = sl - g_tilt_lp_l, hi_r = sr - g_tilt_lp_r;
            sl = g_tilt_lp_l * (1.0f - tilt_amt * 0.32f) + hi_l * (1.0f + tilt_amt * 0.40f);
            sr = g_tilt_lp_r * (1.0f - tilt_amt * 0.32f) + hi_r * (1.0f + tilt_amt * 0.40f);
        } else {
            g_tilt_lp_l *= 0.999f;
            g_tilt_lp_r *= 0.999f;
        }
        float w_eff = (pan_mode == 2) ? 0.0f : (pan_mode == 1) ? clampf(width_base * 1.45f + mod[23] * 0.60f, 0.0f, 2.2f) : clampf(width_base + mod[23] * 0.60f, 0.0f, 2.2f);
        float mid = 0.5f * (sl + sr);
        float side = 0.5f * (sl - sr) * w_eff;
        sl = mid + side;
        sr = mid - side;
        if (punch_amt > 0.01f) {
            float p_drv = 1.0f + punch_amt * 0.85f;
            sl = fast_tanh(sl * p_drv) * (1.0f / (0.80f + 0.20f * p_drv));
            sr = fast_tanh(sr * p_drv) * (1.0f / (0.80f + 0.20f * p_drv));
        }

        /* ---- POST-FX CLEAN SUMMING (Drums + Boot Chime + Metronome bypass FX!) ---- */
        sl += drum_out + chime_out + metro_out;
        sr += drum_out + chime_out + metro_out;

        /* v25: DJ-style smoothstep fade-in (~180 ms) / release tail (~280 ms) + live dry/wet RMS volume matching */
        sl = sanitize(sl);
        sr = sanitize(sr);
        float dry_l = sl, dry_r = sr;
        g_perf_l[g_perf_w] = sl;
        g_perf_r[g_perf_w] = sr;
        float dry_sq = 0.5f * (dry_l * dry_l + dry_r * dry_r);
        g_perf_dry_rms = sanitize(g_perf_dry_rms + (dry_sq - g_perf_dry_rms) * 0.00023f);
        if (perf_fx > 0) {
            g_perf_mix = clampf(g_perf_mix + (1.0f / (SAMPLE_RATE * 0.18f)), 0.0f, 1.0f);
        } else {
            g_perf_mix = clampf(g_perf_mix - (1.0f / (SAMPLE_RATE * 0.28f)), 0.0f, 1.0f);
        }
        float eff_mix = g_perf_mix * g_perf_mix * (3.0f - 2.0f * g_perf_mix);
        int active_pfx = (perf_fx > 0) ? perf_fx : g_perf_last_fx;
        if (eff_mix > 0.0001f && active_pfx > 0) {
            if (perf_fx > 0 && g_perf_prog < 1.0f) {
                g_perf_prog = clampf(g_perf_prog + perf_inc, 0.0f, 1.0f);
            }
            float p = g_perf_prog;
            float p2 = p * p;
            float wl = dry_l, wr = dry_r;
            if (active_pfx == 1) {
                /* 1=PUMP 1/4: Tight four-on-the-floor sidechain duck/pump synced to quarter beat */
                g_perf_gate_ph += (bpm / 60.0f) / SAMPLE_RATE;
                if (g_perf_gate_ph >= 1.0f) g_perf_gate_ph -= 1.0f;
                float shape = g_perf_gate_ph;
                float duck = 0.08f + 0.92f * sqrtf(shape);
                g_perf_gate_sm += (duck - g_perf_gate_sm) * 0.025f;
                wl = dry_l * g_perf_gate_sm;
                wr = dry_r * g_perf_gate_sm;
            } else if (active_pfx == 2) {
                /* 2=KILL SUB: Clean ~220 Hz resonant high-pass bass kill for four-on-the-floor drops */
                float fc = 0.028f;
                float q = 0.88f;
                float hp_l = dry_l - g_perf_res_lp_l - q * g_perf_res_bp_l;
                g_perf_res_bp_l = sanitize(g_perf_res_bp_l + fc * hp_l);
                g_perf_res_lp_l = sanitize(g_perf_res_lp_l + fc * g_perf_res_bp_l);
                float hp_r = dry_r - g_perf_res_lp_r - q * g_perf_res_bp_r;
                g_perf_res_bp_r = sanitize(g_perf_res_bp_r + fc * hp_r);
                g_perf_res_lp_r = sanitize(g_perf_res_lp_r + fc * g_perf_res_bp_r);
                wl = hp_l * 1.04f;
                wr = hp_r * 1.04f;
            } else if (active_pfx == 3) {
                /* 3=LPF 1/16: Rhythmic 1/16 resonant low-pass pulsing sweep */
                g_perf_gate_ph += ((bpm / 60.0f) * 4.0f) / SAMPLE_RATE;
                if (g_perf_gate_ph >= 1.0f) g_perf_gate_ph -= 1.0f;
                float env16 = 1.0f - g_perf_gate_ph;
                float fc = 0.032f + env16 * env16 * (0.42f + (1.0f - p) * 0.22f);
                float q = 0.68f;
                float hp_l = dry_l - g_perf_res_lp_l - q * g_perf_res_bp_l;
                g_perf_res_bp_l = sanitize(g_perf_res_bp_l + fc * hp_l);
                g_perf_res_lp_l = sanitize(g_perf_res_lp_l + fc * g_perf_res_bp_l);
                float hp_r = dry_r - g_perf_res_lp_r - q * g_perf_res_bp_r;
                g_perf_res_bp_r = sanitize(g_perf_res_bp_r + fc * hp_r);
                g_perf_res_lp_r = sanitize(g_perf_res_lp_r + fc * g_perf_res_bp_r);
                wl = g_perf_res_lp_l * 1.06f;
                wr = g_perf_res_lp_r * 1.06f;
            } else if (active_pfx == 4) {
                /* 4=HPF 1/16: Crisp 1/16 rising resonant high-pass chopper */
                g_perf_gate_ph += ((bpm / 60.0f) * 4.0f) / SAMPLE_RATE;
                if (g_perf_gate_ph >= 1.0f) g_perf_gate_ph -= 1.0f;
                float fc = 0.018f + p2 * 0.24f + g_perf_gate_ph * 0.14f;
                float q = 0.80f;
                float hp_l = dry_l - g_perf_res_lp_l - q * g_perf_res_bp_l;
                g_perf_res_bp_l = sanitize(g_perf_res_bp_l + fc * hp_l);
                g_perf_res_lp_l = sanitize(g_perf_res_lp_l + fc * g_perf_res_bp_l);
                float hp_r = dry_r - g_perf_res_lp_r - q * g_perf_res_bp_r;
                g_perf_res_bp_r = sanitize(g_perf_res_bp_r + fc * hp_r);
                g_perf_res_lp_r = sanitize(g_perf_res_lp_r + fc * g_perf_res_bp_r);
                wl = hp_l * 1.02f;
                wr = hp_r * 1.02f;
            } else if (active_pfx >= 5 && active_pfx <= 8) {
                /* 5=RPT 1/4, 6=RPT 1/8, 7=RPT 1/16, 8=REV 1/16: Exact clock-synced beat-repeat grabs */
                float div = (active_pfx == 5) ? 1.0f : (active_pfx == 6) ? 0.5f : 0.25f;
                int llen = (int)(SAMPLE_RATE * (60.0f / bpm) * div);
                if (llen < 1024) llen = 1024;
                if (llen > PERF_BUF_LEN - 256) llen = PERF_BUF_LEN - 256;
                if (g_perf_loop_len != llen) {
                    g_perf_loop_len = llen;
                    g_perf_loop_start = (g_perf_w - llen) & (PERF_BUF_LEN - 1);
                    g_perf_loop_pos = 0;
                }
                int ridx = (active_pfx == 8)
                    ? ((g_perf_loop_start + (llen - 1 - g_perf_loop_pos)) & (PERF_BUF_LEN - 1))
                    : ((g_perf_loop_start + g_perf_loop_pos) & (PERF_BUF_LEN - 1));
                float edge = 1.0f;
                if (g_perf_loop_pos < 64) edge = (float)g_perf_loop_pos / 64.0f;
                else if (g_perf_loop_pos > llen - 64) edge = (float)(llen - g_perf_loop_pos) / 64.0f;
                wl = g_perf_l[ridx] * (0.28f + 0.72f * edge);
                wr = g_perf_r[ridx] * (0.28f + 0.72f * edge);
                g_perf_loop_pos++;
                if (g_perf_loop_pos >= llen) g_perf_loop_pos = 0;
            } else if (active_pfx == 9 || active_pfx == 10) {
                /* 9=DLY 1/16 (tight slap dub), 10=DLY 3/16 (dotted house/techno ping-pong echo) */
                float beats = (active_pfx == 9) ? 0.25f : 0.75f;
                int dlen = (int)(SAMPLE_RATE * (60.0f / bpm) * beats);
                if (dlen < 1024) dlen = 1024;
                if (dlen > PERF_BUF_LEN - 64) dlen = PERF_BUF_LEN - 64;
                int ri = (g_perf_w - dlen) & (PERF_BUF_LEN - 1);
                float dl_in = g_perf_dly_l[ri];
                float dr_in = g_perf_dly_r[ri];
                float fb_k = (active_pfx == 9) ? (0.58f + p * 0.22f) : (0.54f + p * 0.26f);
                g_perf_dly_hp_l = sanitize(g_perf_dly_hp_l + (dl_in - g_perf_dly_hp_l) * 0.14f);
                g_perf_dly_hp_r = sanitize(g_perf_dly_hp_r + (dr_in - g_perf_dly_hp_r) * 0.14f);
                float fl_l = dl_in - g_perf_dly_hp_l;
                float fl_r = dr_in - g_perf_dly_hp_r;
                g_perf_dly_l[g_perf_w] = sanitize(dry_l + fl_r * fb_k);
                g_perf_dly_r[g_perf_w] = sanitize(dry_r + fl_l * fb_k);
                wl = dry_l * 0.86f + fl_l * (0.52f + p * 0.42f) + rl * 0.18f;
                wr = dry_r * 0.86f + fl_r * (0.52f + p * 0.42f) + rr * 0.18f;
            } else if (active_pfx == 11) {
                /* 11=ROLL 1/16: Four-on-the-floor snare roll locked to 1/16 -> 1/32 */
                float rmult = (p < 0.58f) ? 4.0f : 8.0f;
                g_perf_roll_ph += ((bpm / 60.0f) * rmult) / SAMPLE_RATE;
                if (g_perf_roll_ph >= 1.0f) {
                    g_perf_roll_ph -= 1.0f;
                    g_perf_roll_env = 1.0f;
                }
                g_perf_roll_env *= 0.9988f - p * 0.0004f;
                float hp_k = 0.02f + p2 * 0.24f;
                g_perf_hp_l = sanitize(g_perf_hp_l + (dry_l - g_perf_hp_l) * hp_k);
                g_perf_hp_r = sanitize(g_perf_hp_r + (dry_r - g_perf_hp_r) * hp_k);
                float ns = frand();
                float bf = 0.26f + p * 0.24f;
                g_perf_bp_lp = sanitize(g_perf_bp_lp + bf * g_perf_bp_bp);
                float bp_hp = ns - g_perf_bp_lp - 0.36f * g_perf_bp_bp;
                g_perf_bp_bp = sanitize(g_perf_bp_bp + bf * bp_hp);
                g_perf_tone_ph += (188.0f + g_perf_roll_env * 80.0f) / SAMPLE_RATE;
                if (g_perf_tone_ph >= 1.0f) g_perf_tone_ph -= 1.0f;
                float sn = (g_perf_bp_bp * 0.26f + fast_sin01(g_perf_tone_ph) * 0.12f) * g_perf_roll_env * g_perf_roll_env * (0.50f + p * 0.65f);
                float d_hp = 1.0f - p * 0.54f;
                wl = (dry_l * d_hp + (dry_l - g_perf_hp_l) * (1.0f - d_hp)) * (0.90f - p * 0.24f) + sn + rl * (p * 0.32f);
                wr = (dry_r * d_hp + (dry_r - g_perf_hp_r) * (1.0f - d_hp)) * (0.90f - p * 0.24f) + sn + rr * (p * 0.32f);
            } else if (active_pfx == 12) {
                /* 12=TAPE BRK: Tight turntable/tape pitch-down brake */
                float tgt = fmaxf(0.0f, 1.0f - p * 1.15f);
                g_perf_tape_spd += (tgt - g_perf_tape_spd) * 0.0028f;
                g_perf_rpos += g_perf_tape_spd;
                while (g_perf_rpos >= (float)PERF_BUF_LEN) g_perf_rpos -= (float)PERF_BUF_LEN;
                while (g_perf_rpos < 0.0f) g_perf_rpos += (float)PERF_BUF_LEN;
                int pi = (int)g_perf_rpos; float pf = g_perf_rpos - (float)pi;
                int p1 = pi & (PERF_BUF_LEN - 1), p2i = (pi + 1) & (PERF_BUF_LEN - 1);
                float tgain = clampf(g_perf_tape_spd * 2.4f, 0.0f, 1.0f);
                wl = (g_perf_l[p1] * (1.0f - pf) + g_perf_l[p2i] * pf) * tgain;
                wr = (g_perf_r[p1] * (1.0f - pf) + g_perf_r[p2i] * pf) * tgain;
            } else {
                /* 13=CHOP 1/16, 14=OFFBT 16, 15=ACID 16, 16=TRIP 16 */
                float gm_tgt = 1.0f;
                if (active_pfx == 13) {
                    g_perf_gate_ph += ((bpm / 60.0f) * 4.0f) / SAMPLE_RATE;
                    if (g_perf_gate_ph >= 1.0f) g_perf_gate_ph -= 1.0f;
                    gm_tgt = (g_perf_gate_ph < 0.45f) ? 1.0f : 0.08f;
                } else if (active_pfx == 14) {
                    static const uint8_t OFFBT[16] = { 0,0,1,1, 0,0,1,1, 0,0,1,1, 0,0,1,1 };
                    g_perf_gate_ph += ((bpm / 60.0f) * 4.0f) / SAMPLE_RATE;
                    if (g_perf_gate_ph >= 16.0f) g_perf_gate_ph -= 16.0f;
                    int st_i = ((int)g_perf_gate_ph) & 15;
                    gm_tgt = OFFBT[st_i] ? 1.0f : 0.08f;
                } else if (active_pfx == 15) {
                    static const uint8_t ACID_PAT[16] = { 1,0,1,1, 0,1,0,1, 1,0,1,0, 1,1,0,1 };
                    g_perf_gate_ph += ((bpm / 60.0f) * 4.0f) / SAMPLE_RATE;
                    if (g_perf_gate_ph >= 16.0f) g_perf_gate_ph -= 16.0f;
                    int st_i = ((int)g_perf_gate_ph) & 15;
                    float sub = g_perf_gate_ph - (float)st_i;
                    gm_tgt = (ACID_PAT[st_i] && sub < 0.72f) ? 1.0f : 0.10f;
                } else {
                    g_perf_gate_ph += ((bpm / 60.0f) * 6.0f) / SAMPLE_RATE; /* 1/16T triplet roll */
                    if (g_perf_gate_ph >= 1.0f) g_perf_gate_ph -= 1.0f;
                    gm_tgt = (g_perf_gate_ph < 0.50f) ? 1.0f : 0.10f;
                }
                g_perf_gate_sm += (gm_tgt - g_perf_gate_sm) * 0.022f;
                wl = dry_l * g_perf_gate_sm;
                wr = dry_r * g_perf_gate_sm;
            }
            if (active_pfx != 9 && active_pfx != 10) {
                g_perf_dly_l[g_perf_w] = dry_l * 0.25f;
                g_perf_dly_r[g_perf_w] = dry_r * 0.25f;
            }
            wl = sanitize(wl);
            wr = sanitize(wr);
            float wet_sq = 0.5f * (wl * wl + wr * wr);
            g_perf_wet_rms = sanitize(g_perf_wet_rms + (wet_sq - g_perf_wet_rms) * 0.00035f);
            float match_tgt = 1.0f;
            if (active_pfx != 12 && g_perf_dry_rms > 1e-6f && g_perf_wet_rms > 1e-6f) {
                float raw_g = sqrtf(g_perf_dry_rms / (g_perf_wet_rms + 1e-5f));
                match_tgt = (active_pfx >= 13) ? clampf(raw_g, 0.78f, 1.38f) : clampf(raw_g, 0.28f, 2.20f);
            }
            g_perf_gain_sm = sanitize(g_perf_gain_sm + (match_tgt - g_perf_gain_sm) * 0.0008f);
            wl = clampf(wl * g_perf_gain_sm, -1.25f, 1.25f);
            wr = clampf(wr * g_perf_gain_sm, -1.25f, 1.25f);
            sl = dry_l + (wl - dry_l) * eff_mix;
            sr = dry_r + (wr - dry_r) * eff_mix;
        }
        g_perf_w = (g_perf_w + 1) & (PERF_BUF_LEN - 1);

        /* Mix v25 RAM-preloaded WAV sampler cleanly into stereo bus */
        smp_render_sample(&sl, &sr);

        /* ---- v25 HI-FI MASTER BUS: DC Block -> Crisp 2-Pole Silk LP (~10.5kHz -3dB) -> 4-Track Auto-Balance -> Glue Comp -> Limiter ---- */
        sl = sanitize(sl);
        sr = sanitize(sr);
        float dc_l = sl - g_dc_x_l + 0.997f * g_dc_y_l; g_dc_x_l = sl; g_dc_y_l = sanitize(dc_l);
        float dc_r = sr - g_dc_x_r + 0.997f * g_dc_y_r; g_dc_x_r = sr; g_dc_y_r = sanitize(dc_r);
        /* Crisp 2-pole zero-resonance silk low-pass (air_k=0.85 => -3dB ~10.5kHz, open top end with zero ultrasonic harshness) */
        const float air_k = 0.85f;
        g_air_lp1_l = sanitize(g_air_lp1_l + (dc_l - g_air_lp1_l) * air_k);
        g_air_lp2_l = sanitize(g_air_lp2_l + (g_air_lp1_l - g_air_lp2_l) * air_k);
        g_air_lp1_r = sanitize(g_air_lp1_r + (dc_r - g_air_lp1_r) * air_k);
        g_air_lp2_r = sanitize(g_air_lp2_r + (g_air_lp1_r - g_air_lp2_r) * air_k);
        /* Smooth 4-track auto-balance headroom (1.0 solo -> 0.84 when all 4 unmuted tracks play together) */
        int active_trks = ((g_mute_mask & 1) ? 0 : 1) + ((g_mute_mask & 2) ? 0 : 1)
                        + ((g_mute_mask & 4) ? 0 : 1) + ((g_mute_mask & 8) ? 0 : 1);
        float auto_tgt = (active_trks >= 4) ? 0.84f : (active_trks == 3) ? 0.89f : (active_trks == 2) ? 0.94f : 1.0f;
        g_auto_gain_sm += (auto_tgt - g_auto_gain_sm) * 0.0012f;
        sl = g_air_lp2_l * g_gain_smooth * g_auto_gain_sm;
        sr = g_air_lp2_r * g_gain_smooth * g_auto_gain_sm;

        /* Studio bus glue compressor (soft knee + subtle makeup gain) */
        float comp_thr = (lim_mode == 1) ? 0.42f : (lim_mode == 2) ? 0.36f : 0.50f;
        float lim_ceil = (lim_mode == 1) ? 0.86f : (lim_mode == 2) ? 0.96f : 0.93f;
        float det_pk = fmaxf(fabsf(sl), fabsf(sr));
        float comp_c = (det_pk > g_comp_env) ? comp_att : comp_rel;
        g_comp_env = det_pk + comp_c * (g_comp_env - det_pk);
        float comp_gain = 1.0f;
        if (g_comp_env > comp_thr) {
            float over = g_comp_env / comp_thr;
            comp_gain = 1.0f / (1.0f + 0.68f * (over - 1.0f));
        }
        sl *= comp_gain * 1.06f;
        sr *= comp_gain * 1.06f;

        /* True transparent brickwall peak limiter */
        float post_pk = fmaxf(fabsf(sl), fabsf(sr));
        float want_lim = (post_pk > lim_ceil) ? (lim_ceil / post_pk) : 1.0f;
        float lim_c = (want_lim < g_lim_env) ? lim_att : lim_rel;
        g_lim_env = want_lim + lim_c * (g_lim_env - want_lim);
        sl *= g_lim_env;
        sr *= g_lim_env;

        /* Final soft-knee safety saturation + NaN/denormal guard */
        float ml = clampf(sanitize(soft_knee_hifi(sl)), -0.98f, 0.98f);
        float mr = clampf(sanitize(soft_knee_hifi(sr)), -0.98f, 0.98f);
        out_lr[i * 2]     = ml;
        out_lr[i * 2 + 1] = mr;

        /* Stereo VU + 3-band smooth audio energy for music-reactive visuals */
        float al = fabsf(ml), ar = fabsf(mr);
        if (al > peak_l) peak_l = al;
        if (ar > peak_r) peak_r = ar;
        float mono = 0.5f * (ml + mr);
        g_band_lp += (mono - g_band_lp) * 0.032f;  /* ~240 Hz low crossover */
        g_band_hp += (mono - g_band_hp) * 0.36f;   /* ~2.8 kHz high crossover */
        float b_lo = fabsf(g_band_lp);
        float b_hi = fabsf(mono - g_band_hp);
        float b_md = fabsf(mono - g_band_lp - (mono - g_band_hp));
        if (b_lo > band_lo_acc) band_lo_acc = b_lo;
        if (b_md > band_md_acc) band_md_acc = b_md;
        if (b_hi > band_hi_acc) band_hi_acc = b_hi;

        if ((i & 3) == 0) {
            uint32_t sp = g_scope_pos & 127;
            g_scope[sp] = mono;
            g_scope_pos = sp + 1;
        }
    }

    float peak = peak_l > peak_r ? peak_l : peak_r;
    g_peak_lvl = peak;
    g_peak_l = (peak_l > g_peak_l) ? peak_l : g_peak_l * 0.91f;
    g_peak_r = (peak_r > g_peak_r) ? peak_r : g_peak_r * 0.91f;
    g_lim_gr = clampf(1.0f - g_lim_env, 0.0f, 1.0f);
    if (peak > g_peak_env) g_peak_env = peak;
    else g_peak_env *= 0.94f;
    if (g_peak_env < 0.002f) g_peak_env = 0.0f;
    g_band_low  = g_band_low  * 0.80f + clampf(band_lo_acc * 1.45f, 0.0f, 1.0f) * 0.20f;
    g_band_mid  = g_band_mid  * 0.80f + clampf(band_md_acc * 1.55f, 0.0f, 1.0f) * 0.20f;
    g_band_high = g_band_high * 0.78f + clampf(band_hi_acc * 1.85f, 0.0f, 1.0f) * 0.22f;
    g_note_pulse *= 0.945f;
    if (g_note_pulse < 0.004f) g_note_pulse = 0.0f;
    g_drum_pulse *= 0.93f;
    if (g_drum_pulse < 0.004f) g_drum_pulse = 0.0f;
    for (int dv = 0; dv < DRUM_VOICES; dv++) {
        g_drum_levels[dv] *= 0.925f;
        if (g_drum_levels[dv] < 0.005f) g_drum_levels[dv] = 0.0f;
    }
    /* Publish lock-free 128-bit active sounding MIDI note mask for live playback pad LEDs */
    uint32_t amask[4] = {0, 0, 0, 0};
    for (int vi = 0; vi < MAX_VOICES; vi++) {
        if (g_voices[vi].active && g_voices[vi].env > 0.03f) {
            int mn = g_voices[vi].midi & 127;
            amask[mn >> 5] |= (1u << (mn & 31));
        }
    }
    for (int w = 0; w < 4; w++) g_active_notes_mask[w] = amask[w];
    pthread_mutex_unlock(&g_lock);
    stream_push_audio(out_lr, frames);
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
#if defined(__x86_64__) || defined(__SSE__)
    /* Hardware FTZ + DAZ prevents 10x-100x denormal CPU spikes on Intel Atom in reverb/SVF tails! */
    _MM_SET_FLUSH_ZERO_MODE(_MM_FLUSH_ZERO_ON);
    _mm_setcsr(_mm_getcsr() | 0x0040u); /* DAZ */
#endif
    /* Request realtime SCHED_FIFO priority (gracefully ignored if unprivileged) */
    {
        struct sched_param sp;
        sp.sched_priority = 60;
        (void)pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);
    }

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
    /* 6 periods (~16 ms) buffer eliminates XRUN crackles while keeping 2.67 ms pad trigger latency! */
    int n_periods = 6;
    const char *per_env = getenv("STARFISH_ALSA_PERIODS");
    if (per_env && per_env[0]) {
        int v = atoi(per_env);
        if (v >= 4 && v <= 16) n_periods = v;
    }
    snd_pcm_uframes_t bufsize = period * (snd_pcm_uframes_t)n_periods;
    snd_pcm_hw_params_set_buffer_size_near(pcm, hw, &bufsize);

    int hw_rc = snd_pcm_hw_params(pcm, hw);
    snd_pcm_hw_params_free(hw);
    if (hw_rc < 0) {
        snd_pcm_close(pcm);
        g_audio_err = 3;
        return NULL;
    }
    snd_pcm_sw_params_t *sw = NULL;
    if (snd_pcm_sw_params_malloc(&sw) == 0) {
        snd_pcm_sw_params_current(pcm, sw);
        snd_pcm_sw_params_set_start_threshold(pcm, sw, period * 2);
        snd_pcm_sw_params_set_avail_min(pcm, sw, period);
        (void)snd_pcm_sw_params(pcm, sw);
        snd_pcm_sw_params_free(sw);
    }
    snd_pcm_prepare(pcm);

    /* v20: Opt-in Nightjar-style UDP stereo PCM output (48kHz S16_LE) to DAW/PC over LAN.
       Set MP_NET_AUDIO_HOST=<ip> (optional MP_NET_AUDIO_PORT=4010). Zero CPU when unset. */
    int net_fd = -1;
    struct sockaddr_in net_addr;
    memset(&net_addr, 0, sizeof(net_addr));
    const char *net_host = getenv("MP_NET_AUDIO_HOST");
    if (net_host && net_host[0]) {
        const char *port_s = getenv("MP_NET_AUDIO_PORT");
        int net_port = (port_s && port_s[0]) ? atoi(port_s) : 4010;
        if (net_port < 1 || net_port > 65535) net_port = 4010;
        net_fd = socket(AF_INET, SOCK_DGRAM, 0);
        if (net_fd >= 0) {
            net_addr.sin_family = AF_INET;
            net_addr.sin_port = htons((uint16_t)net_port);
            if (inet_pton(AF_INET, net_host, &net_addr.sin_addr) != 1) {
                close(net_fd);
                net_fd = -1;
            }
        }
    }

    float fbuf[BLOCK_FRAMES * 2];
    int16_t sbuf[BLOCK_FRAMES * 2];
    while (g_running) {
        uint64_t t0 = now_us();
        render_block(fbuf, BLOCK_FRAMES);
        for (int i = 0; i < BLOCK_FRAMES * 2; i++) {
            sbuf[i] = (int16_t)clampf(fbuf[i] * 32767.0f, -32768.0f, 32767.0f);
        }
        if (net_fd >= 0) {
            (void)sendto(net_fd, sbuf, sizeof(sbuf), MSG_DONTWAIT,
                         (const struct sockaddr *)&net_addr, sizeof(net_addr));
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
    if (net_fd >= 0) close(net_fd);
    snd_pcm_drop(pcm);
    snd_pcm_close(pcm);
    return NULL;
#endif
}

/* ==================== BUILT-IN SCREEN + AUDIO TCP STREAMER ==================== */
/* Single TCP port (default 47100, override via STARFISH_STREAM_PORT, 0=disable)
 * Packet header (16B LE): "SFST" | u8 type | u8 flags | u16 res | u32 seq_ms | u32 len
 *   type 1: Screen 1 480x272 RGB565 (flags=1 RLE16, flags=0 raw)
 *   type 2: Screen 2 480x272 RGB565 (flags=1 RLE16, flags=0 raw)
 *   type 3: Stereo interleaved int16 LE PCM @ 48000 Hz
 *   type 4: Hello JSON metadata
 *   type 5: Compact JSON LED/control state (pads, buttons, knobs, strip, flags)
 */
#define SF_STREAM_W          480
#define SF_STREAM_H          272
#define SF_STREAM_PX         (SF_STREAM_W * SF_STREAM_H)
#define SF_STREAM_AUD_FRAMES 65536u /* power-of-2, ~1.36s @ 48 kHz */
#define SF_STREAM_AUD_MASK   (SF_STREAM_AUD_FRAMES - 1u)
#define SF_STREAM_CTRL_MAX   1024u

static volatile int      g_stream_active = 0;
static volatile int      g_stream_run    = 0;
static pthread_t         g_stream_thread;
static int               g_stream_started = 0;
static int16_t           g_stream_aud_buf[SF_STREAM_AUD_FRAMES * 2u];
static volatile uint32_t g_stream_aud_w  = 0;
static volatile uint32_t g_stream_aud_r  = 0;

static pthread_mutex_t   g_stream_fb_mu  = PTHREAD_MUTEX_INITIALIZER;
static uint16_t          g_stream_fb565[2][SF_STREAM_PX];
static uint8_t           g_stream_fb_dirty[2] = {0, 0};

static pthread_mutex_t   g_stream_ctrl_mu = PTHREAD_MUTEX_INITIALIZER;
static char              g_stream_ctrl_buf[SF_STREAM_CTRL_MAX];
static uint32_t          g_stream_ctrl_len = 0;
static uint8_t           g_stream_ctrl_dirty = 0;

static inline uint32_t stream_ms(void) {
    return (uint32_t)(now_us() / 1000ULL);
}

static void stream_push_audio(const float *out_lr, int frames) {
    if (!g_stream_active || !out_lr || frames <= 0) return;
    uint32_t w = g_stream_aud_w;
    uint32_t r = g_stream_aud_r;
    uint32_t avail = SF_STREAM_AUD_FRAMES - (w - r);
    if ((uint32_t)frames > avail) {
        /* Drop oldest instead of blocking realtime audio */
        r = w + (uint32_t)frames - SF_STREAM_AUD_FRAMES;
        g_stream_aud_r = r;
    }
    for (int i = 0; i < frames; i++) {
        uint32_t idx = (w & SF_STREAM_AUD_MASK) * 2u;
        float sl = out_lr[i * 2];
        float sr = out_lr[i * 2 + 1];
        if (!isfinite(sl)) sl = 0.0f;
        if (!isfinite(sr)) sr = 0.0f;
        g_stream_aud_buf[idx]     = (int16_t)clampf(sl * 32767.0f, -32768.0f, 32767.0f);
        g_stream_aud_buf[idx + 1] = (int16_t)clampf(sr * 32767.0f, -32768.0f, 32767.0f);
        w++;
    }
    __sync_synchronize();
    g_stream_aud_w = w;
}

void mp_stream_submit_frame(int screen_idx, const uint32_t *xrgb) {
    if (!g_stream_active || !xrgb || (screen_idx != 0 && screen_idx != 1)) return;
    if (pthread_mutex_trylock(&g_stream_fb_mu) != 0) return; /* never stall render */
    uint16_t *dst = g_stream_fb565[screen_idx];
    for (int i = 0; i < SF_STREAM_PX; i++) {
        uint32_t c = xrgb[i];
        uint16_t r5 = (uint16_t)((c >> 19) & 0x1Fu);
        uint16_t g6 = (uint16_t)((c >> 10) & 0x3Fu);
        uint16_t b5 = (uint16_t)((c >> 3)  & 0x1Fu);
        dst[i] = (uint16_t)((r5 << 11) | (g6 << 5) | b5);
    }
    g_stream_fb_dirty[screen_idx] = 1;
    pthread_mutex_unlock(&g_stream_fb_mu);
}

void mp_stream_submit_ctrl(const uint8_t *buf, int len) {
    if (!g_stream_active || !buf || len <= 0 || (uint32_t)len > SF_STREAM_CTRL_MAX) return;
    if (pthread_mutex_trylock(&g_stream_ctrl_mu) != 0) return; /* never stall Python loop */
    memcpy(g_stream_ctrl_buf, buf, (size_t)len);
    g_stream_ctrl_len = (uint32_t)len;
    g_stream_ctrl_dirty = 1;
    pthread_mutex_unlock(&g_stream_ctrl_mu);
}

int mp_stream_active(void) {
    return g_stream_active;
}

/* Packbits-style RLE16: c < 128 -> repeat next u16 (c+1) times; c >= 128 -> copy (c-127) literal u16s */
static size_t rle16_encode(const uint16_t *src, size_t count, uint8_t *dst, size_t dst_cap) {
    size_t i = 0, o = 0;
    while (i < count) {
        size_t run = 1;
        while (i + run < count && run < 128 && src[i + run] == src[i]) run++;
        if (run >= 2) {
            if (o + 3 > dst_cap) return 0;
            dst[o++] = (uint8_t)(run - 1);
            dst[o++] = (uint8_t)(src[i] & 0xFFu);
            dst[o++] = (uint8_t)(src[i] >> 8);
            i += run;
        } else {
            size_t lit = 1;
            while (i + lit < count && lit < 128) {
                if (i + lit + 1 < count && src[i + lit] == src[i + lit + 1]) break;
                lit++;
            }
            if (o + 1 + lit * 2 > dst_cap) return 0;
            dst[o++] = (uint8_t)(127 + lit);
            for (size_t k = 0; k < lit; k++) {
                uint16_t px = src[i + k];
                dst[o++] = (uint8_t)(px & 0xFFu);
                dst[o++] = (uint8_t)(px >> 8);
            }
            i += lit;
        }
    }
    return o;
}

static int send_all(int fd, const void *buf, size_t len) {
    const uint8_t *p = (const uint8_t *)buf;
    size_t sent = 0;
    while (sent < len && g_stream_run) {
        ssize_t n = send(fd, p + sent, len - sent, MSG_NOSIGNAL);
        if (n > 0) {
            sent += (size_t)n;
        } else if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) {
            struct pollfd pf;
            pf.fd = fd; pf.events = POLLOUT; pf.revents = 0;
            if (poll(&pf, 1, 250) <= 0) return -1;
        } else {
            return -1;
        }
    }
    return (sent == len) ? 0 : -1;
}

static int send_packet(int fd, uint8_t type, uint8_t flags, uint32_t seq_ms, const void *payload, uint32_t len) {
    uint8_t hdr[16];
    hdr[0] = 'S'; hdr[1] = 'F'; hdr[2] = 'S'; hdr[3] = 'T';
    hdr[4] = type; hdr[5] = flags; hdr[6] = 0; hdr[7] = 0;
    hdr[8]  = (uint8_t)(seq_ms & 0xFFu);
    hdr[9]  = (uint8_t)((seq_ms >> 8) & 0xFFu);
    hdr[10] = (uint8_t)((seq_ms >> 16) & 0xFFu);
    hdr[11] = (uint8_t)((seq_ms >> 24) & 0xFFu);
    hdr[12] = (uint8_t)(len & 0xFFu);
    hdr[13] = (uint8_t)((len >> 8) & 0xFFu);
    hdr[14] = (uint8_t)((len >> 16) & 0xFFu);
    hdr[15] = (uint8_t)((len >> 24) & 0xFFu);
    if (send_all(fd, hdr, sizeof(hdr)) != 0) return -1;
    if (len > 0 && send_all(fd, payload, len) != 0) return -1;
    return 0;
}

static void *stream_loop(void *arg) {
    (void)arg;
    int port = 47100;
    const char *env_p = getenv("STARFISH_STREAM_PORT");
    if (env_p && env_p[0]) {
        port = atoi(env_p);
        if (port <= 0 || port > 65535) return NULL;
    }

    int srv = socket(AF_INET, SOCK_STREAM, 0);
    if (srv < 0) return NULL;
    int one = 1;
    (void)setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_ANY);
    addr.sin_port = htons((uint16_t)port);
    if (bind(srv, (struct sockaddr *)&addr, sizeof(addr)) != 0 || listen(srv, 1) != 0) {
        close(srv);
        return NULL;
    }

    static uint16_t work_fb[SF_STREAM_PX];
    static uint8_t  rle_buf[SF_STREAM_PX * 2 + 4096];
    static int16_t  aud_chunk[2048 * 2];

    while (g_stream_run) {
        struct pollfd pf;
        pf.fd = srv; pf.events = POLLIN; pf.revents = 0;
        if (poll(&pf, 1, 200) <= 0) continue;
        int cli = accept(srv, NULL, NULL);
        if (cli < 0) continue;
        (void)setsockopt(cli, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
        int sndbuf = 262144;
        (void)setsockopt(cli, SOL_SOCKET, SO_SNDBUF, &sndbuf, sizeof(sndbuf));
        struct timeval tv; tv.tv_sec = 0; tv.tv_usec = 500000;
        (void)setsockopt(cli, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

        /* Reset audio read pointer and mark both screens dirty for instant frame */
        g_stream_aud_r = g_stream_aud_w;
        pthread_mutex_lock(&g_stream_fb_mu);
        g_stream_fb_dirty[0] = 1;
        g_stream_fb_dirty[1] = 1;
        pthread_mutex_unlock(&g_stream_fb_mu);
        pthread_mutex_lock(&g_stream_ctrl_mu);
        if (g_stream_ctrl_len > 0) g_stream_ctrl_dirty = 1;
        pthread_mutex_unlock(&g_stream_ctrl_mu);
        g_stream_active = 1;

        const char *hello = "{\"w\":480,\"h\":272,\"sr\":48000,\"ch\":2,\"fmt\":\"rgb565_rle\",\"ctrl\":1,\"ver\":18}";
        int ok = (send_packet(cli, 4, 0, stream_ms(), hello, (uint32_t)strlen(hello)) == 0);
        uint32_t last_fb_ms[2] = {0, 0};
        uint32_t last_ctrl_ms = 0;
        char ctrl_work[SF_STREAM_CTRL_MAX];

        while (ok && g_stream_run) {
            /* 1. Drain stereo PCM audio ring in tight chunks */
            uint32_t w = g_stream_aud_w;
            uint32_t r = g_stream_aud_r;
            uint32_t avail = w - r;
            if (avail > SF_STREAM_AUD_FRAMES) {
                r = w - 2048u;
                avail = 2048u;
            }
            while (avail >= 256u && ok) {
                uint32_t take = avail > 1024u ? 1024u : avail;
                for (uint32_t i = 0; i < take; i++) {
                    uint32_t idx = ((r + i) & SF_STREAM_AUD_MASK) * 2u;
                    aud_chunk[i * 2]     = g_stream_aud_buf[idx];
                    aud_chunk[i * 2 + 1] = g_stream_aud_buf[idx + 1];
                }
                r += take;
                g_stream_aud_r = r;
                avail -= take;
                ok = (send_packet(cli, 3, 0, stream_ms(), aud_chunk, take * 4u) == 0);
            }

            /* 2. Push updated screens at up to 25 fps (40 ms spacing per screen) */
            uint32_t now_m = stream_ms();
            for (int sc = 0; sc < 2 && ok; sc++) {
                if ((uint32_t)(now_m - last_fb_ms[sc]) < 40u) continue;
                int have = 0;
                pthread_mutex_lock(&g_stream_fb_mu);
                if (g_stream_fb_dirty[sc]) {
                    memcpy(work_fb, g_stream_fb565[sc], sizeof(work_fb));
                    g_stream_fb_dirty[sc] = 0;
                    have = 1;
                }
                pthread_mutex_unlock(&g_stream_fb_mu);
                if (have) {
                    size_t rlen = rle16_encode(work_fb, SF_STREAM_PX, rle_buf, sizeof(rle_buf));
                    if (rlen > 0 && rlen < sizeof(work_fb)) {
                        ok = (send_packet(cli, (uint8_t)(1 + sc), 1, now_m, rle_buf, (uint32_t)rlen) == 0);
                    } else {
                        ok = (send_packet(cli, (uint8_t)(1 + sc), 0, now_m, work_fb, (uint32_t)sizeof(work_fb)) == 0);
                    }
                    last_fb_ms[sc] = now_m;
                }
            }

            /* 3. Push compact LED/control snapshot (<= 1024 B) at up to ~33 Hz */
            if (ok && (uint32_t)(now_m - last_ctrl_ms) >= 30u) {
                uint32_t clen = 0;
                pthread_mutex_lock(&g_stream_ctrl_mu);
                if (g_stream_ctrl_dirty && g_stream_ctrl_len > 0 && g_stream_ctrl_len <= SF_STREAM_CTRL_MAX) {
                    memcpy(ctrl_work, g_stream_ctrl_buf, g_stream_ctrl_len);
                    clen = g_stream_ctrl_len;
                    g_stream_ctrl_dirty = 0;
                }
                pthread_mutex_unlock(&g_stream_ctrl_mu);
                if (clen > 0) {
                    ok = (send_packet(cli, 5, 0, now_m, ctrl_work, clen) == 0);
                    last_ctrl_ms = now_m;
                }
            }

            if (ok) {
                struct timespec ts = {0, 6000000}; /* 6 ms sleep = low CPU, tight A/V sync */
                nanosleep(&ts, NULL);
            }
        }
        g_stream_active = 0;
        close(cli);
    }
    close(srv);
    return NULL;
}

static void stream_start(void) {
    if (g_stream_started) return;
    g_stream_run = 1;
    if (pthread_create(&g_stream_thread, NULL, stream_loop, NULL) == 0) {
        g_stream_started = 1;
    } else {
        g_stream_run = 0;
    }
}

static void stream_stop(void) {
    if (!g_stream_started) return;
    g_stream_active = 0;
    g_stream_run = 0;
    pthread_join(g_stream_thread, NULL);
    g_stream_started = 0;
}

/* ==================== PUBLIC C ABI ==================== */

void mp_boot(void) {
    pthread_mutex_lock(&g_lock);
    init_default_params();
    memset(g_voices, 0, sizeof(g_voices));
    memset(g_drum_hits, 0, sizeof(g_drum_hits));
    memset(g_drum_sched, 0, sizeof(g_drum_sched));
    memset(g_drum_plock_mask, 0, sizeof(g_drum_plock_mask));
    memset(g_drum_s_prob, 0, sizeof(g_drum_s_prob));
    memset(g_drum_s_retrig, 0, sizeof(g_drum_s_retrig));
    memset(g_drum_s_nudge, 0, sizeof(g_drum_s_nudge));
    memset(g_drum_s_cond, 0, sizeof(g_drum_s_cond));
    memset(g_delay_l, 0, sizeof(g_delay_l));
    memset(g_delay_r, 0, sizeof(g_delay_r));
    memset(g_rev_pd_l, 0, sizeof(g_rev_pd_l));
    memset(g_rev_pd_r, 0, sizeof(g_rev_pd_r));
    memset(g_ap_in1_l, 0, sizeof(g_ap_in1_l));
    memset(g_ap_in1_r, 0, sizeof(g_ap_in1_r));
    memset(g_ap_in2_l, 0, sizeof(g_ap_in2_l));
    memset(g_ap_in2_r, 0, sizeof(g_ap_in2_r));
    memset(g_fdn, 0, sizeof(g_fdn));
    memset(g_fdn_w, 0, sizeof(g_fdn_w));
    memset(g_fdn_lp, 0, sizeof(g_fdn_lp));
    memset(g_fdn_hp, 0, sizeof(g_fdn_hp));
    memset(g_shim_buf_l, 0, sizeof(g_shim_buf_l));
    memset(g_shim_buf_r, 0, sizeof(g_shim_buf_r));
    memset(g_chor_l, 0, sizeof(g_chor_l));
    memset(g_chor_r, 0, sizeof(g_chor_r));
    memset(g_perf_l, 0, sizeof(g_perf_l));
    memset(g_perf_r, 0, sizeof(g_perf_r));
    memset(g_lfo_phase, 0, sizeof(g_lfo_phase));
    memset(g_lfo_sh, 0, sizeof(g_lfo_sh));
    memset(g_mod_smooth, 0, sizeof(g_mod_smooth));
    g_mono_top = 0;
    g_declick_l = g_declick_r = 0.0f;
    g_perf_prev = 0; g_perf_last_fx = 0; g_perf_mix = 0.0f; g_perf_gate_sm = 1.0f;
    g_perf_sub_env = 0.0f; g_perf_tape_spd = 1.0f; g_perf_prog = 0.0f;
    g_perf_dry_rms = 0.0f; g_perf_wet_rms = 0.0f; g_perf_gain_sm = 1.0f;
    g_perf_lp_l = g_perf_lp_r = g_perf_hp_l = g_perf_hp_r = 0.0f;
    g_perf_crush_l = g_perf_crush_r = 0.0f; g_perf_crush_cnt = 0;
    g_dly_lp_l = g_dly_lp_r = g_dly_hp_l = g_dly_hp_r = 0.0f;
    g_rev_pd_w = 0; g_ap_in1_lp = g_ap_in1_rp = g_ap_in2_lp = g_ap_in2_rp = 0;
    g_shim_w = 0; g_shim_ph = g_shim5_ph = 0.0f;
    g_shim_hp_l = g_shim_hp_r = g_shim_lp_l = g_shim_lp_r = 0.0f;
    g_dly_wow_ph = g_rev_mod_ph = 0.0f;
    g_dly_mix_sm = clampf(g_params[P_DELAY_MIX] / 100.0f, 0.0f, 0.95f);
    g_dly_fb_sm = clampf(g_params[P_FEEDBACK] / 100.0f, 0.0f, 0.92f);
    g_rev_mix_sm = clampf(g_params[P_REVERB] / 100.0f, 0.0f, 1.0f);
    g_shim_sm = clampf(g_params[P_SHIMMER] / 100.0f, 0.0f, 1.0f);
    g_cloud_sm = clampf(g_params[P_CLOUD] / 100.0f, 0.0f, 1.0f);
    g_rev_fb_sm = 0.72f; g_rev_damp_sm = 0.34f; g_rev_pd_sm = 1080.0f;
    g_tilt_lp_l = g_tilt_lp_r = 0.0f;
    g_dc_x_l = g_dc_y_l = g_dc_x_r = g_dc_y_r = 0.0f;
    g_air_lp1_l = g_air_lp2_l = g_air_lp1_r = g_air_lp2_r = 0.0f;
    g_auto_gain_sm = 1.0f;
    g_comp_env = 0.0f;
    g_lim_env = 1.0f;
    g_lim_gr = 0.0f;
    g_band_lp = g_band_hp = 0.0f;
    g_band_low = g_band_mid = g_band_high = 0.0f;
    g_peak_l = g_peak_r = 0.0f;
    g_gain_smooth = g_gain;
    g_f1_cut_sm = g_params[P_F1_CUTOFF];
    g_f2_cut_sm = g_params[P_F2_CUTOFF];
    g_f1_res_sm = g_params[P_F1_RES];
    g_f2_res_sm = g_params[P_F2_RES];
    g_gate_env = 1.0f;
    g_duck_env = 0.0f;
    g_metro_env = 0.0f;
    g_chime_idx = (int)(now_us() % 6);
    g_chime_pos = 0;
    g_chime_note = 0;
    memset(g_chime_env, 0, sizeof(g_chime_env));
    memset(g_chime_phase, 0, sizeof(g_chime_phase));
    pthread_mutex_unlock(&g_lock);
}

void mp_set_gain(float gain) {
    if (!isfinite(gain)) return;
    g_gain = clampf(gain, 0.0f, 4.0f);
}

int mp_audio_start(void) {
    if (g_running) return 0;
    g_audio_err = 0;
    g_running = 1;
    stream_start();
    return pthread_create(&g_audio_thread, NULL, audio_loop, NULL);
}

void mp_audio_stop(void) {
    stream_stop();
    if (!g_running) return;
    g_running = 0;
    pthread_join(g_audio_thread, NULL);
}

int mp_audio_error(void) {
    return g_audio_err;
}

void mp_set_param(int idx, float value) {
    if (idx < 0 || idx >= P_COUNT || !isfinite(value)) return;
    pthread_mutex_lock(&g_lock);
    if (idx == P_VOICE_MODE && (int)g_params[P_VOICE_MODE] != (int)value) {
        /* Prevent hung notes when switching between POLY / MONO / LEGATO */
        g_mono_top = 0;
        for (int i = 0; i < MAX_VOICES; i++) {
            if (g_voices[i].active && g_voices[i].track == 0) {
                g_voices[i].held = 0;
                g_voices[i].env_stage = 4;
                g_voices[i].fenv_stage = 4;
            }
        }
    }
    g_params[idx] = value;
    pthread_mutex_unlock(&g_lock);
}

float mp_get_param(int idx) {
    if (idx < 0 || idx >= P_COUNT) return 0.0f;
    return g_params[idx];
}

void mp_set_drum_voice_param(int voice, int kind, float value) {
    if (voice < 0 || voice >= DRUM_VOICES) return;
    pthread_mutex_lock(&g_lock);
    if (kind == 0) g_drum_tune[voice] = clampf(value, -12.0f, 12.0f);
    else if (kind == 1) g_drum_decay[voice] = clampf(value, 25.0f, 200.0f);
    else if (kind == 2) g_drum_tone[voice] = clampf(value, 0.0f, 100.0f);
    else if (kind == 3) g_drum_vol[voice] = clampf(value / 100.0f, 0.0f, 1.0f);
    pthread_mutex_unlock(&g_lock);
}

void mp_set_drum_fx(int voice, int prob, int retrig, int nudge, int cond) {
    if (voice < 0 || voice >= DRUM_VOICES) return;
    pthread_mutex_lock(&g_lock);
    g_drum_prob[voice]   = (uint8_t)clampf((float)prob, 0.0f, 100.0f);
    g_drum_retrig[voice] = (uint8_t)clampf((float)retrig, 1.0f, 4.0f);
    g_drum_nudge[voice]  = (int8_t)clampf((float)nudge, -50.0f, 50.0f);
    g_drum_cond[voice]   = (uint8_t)clampf((float)cond, 0.0f, 8.0f);
    pthread_mutex_unlock(&g_lock);
}

/* v14: Elektron per-step p-locks (field: 0=prob, 1=retrig, 2=nudge, 3=cond) */
void mp_set_drum_step_fx(int voice, int step, int field, int val) {
    if (voice < 0 || voice >= DRUM_VOICES || step < 0 || step >= DRUM_STEPS) return;
    pthread_mutex_lock(&g_lock);
    if (field == 0) {
        g_drum_s_prob[voice][step] = (uint8_t)clampf((float)val, 0.0f, 100.0f);
        g_drum_plock_mask[voice][step] |= 1;
    } else if (field == 1) {
        g_drum_s_retrig[voice][step] = (uint8_t)clampf((float)val, 1.0f, 4.0f);
        g_drum_plock_mask[voice][step] |= 2;
    } else if (field == 2) {
        g_drum_s_nudge[voice][step] = (int8_t)clampf((float)val, -50.0f, 50.0f);
        g_drum_plock_mask[voice][step] |= 4;
    } else if (field == 3) {
        g_drum_s_cond[voice][step] = (uint8_t)clampf((float)val, 0.0f, 8.0f);
        g_drum_plock_mask[voice][step] |= 8;
    }
    pthread_mutex_unlock(&g_lock);
}

void mp_clear_drum_step_fx(int voice, int step) {
    pthread_mutex_lock(&g_lock);
    if (voice < 0) {
        memset(g_drum_plock_mask, 0, sizeof(g_drum_plock_mask));
        memset(g_drum_s_prob, 0, sizeof(g_drum_s_prob));
        memset(g_drum_s_retrig, 0, sizeof(g_drum_s_retrig));
        memset(g_drum_s_nudge, 0, sizeof(g_drum_s_nudge));
        memset(g_drum_s_cond, 0, sizeof(g_drum_s_cond));
    } else if (voice < DRUM_VOICES) {
        if (step < 0) {
            memset(g_drum_plock_mask[voice], 0, DRUM_STEPS);
            memset(g_drum_s_prob[voice], 0, DRUM_STEPS);
            memset(g_drum_s_retrig[voice], 0, DRUM_STEPS);
            memset(g_drum_s_nudge[voice], 0, DRUM_STEPS);
            memset(g_drum_s_cond[voice], 0, DRUM_STEPS);
        } else if (step < DRUM_STEPS) {
            g_drum_plock_mask[voice][step] = 0;
            g_drum_s_prob[voice][step] = 0;
            g_drum_s_retrig[voice][step] = 0;
            g_drum_s_nudge[voice][step] = 0;
            g_drum_s_cond[voice][step] = 0;
        }
    }
    pthread_mutex_unlock(&g_lock);
}

int mp_get_drum_step_plock(int voice, int step) {
    if (voice < 0 || voice >= DRUM_VOICES || step < 0 || step >= DRUM_STEPS) return 0;
    return (int)g_drum_plock_mask[voice][step];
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
            /* Deduplicate note in mono stack before pushing to top */
            int w = 0;
            for (int r = 0; r < g_mono_top; r++) {
                if (g_mono_stack[r] != midi) g_mono_stack[w++] = g_mono_stack[r];
            }
            g_mono_top = w;
            if (g_mono_top < 16) g_mono_stack[g_mono_top++] = midi;
            Voice *v = &g_voices[0];
            int already = (v->active && v->track == 0 && v->held && v->env_stage != 4);
            if (!v->active || v->track != 0) {
                memset(v, 0, sizeof(*v));
                v->cur_midi = (g_params[P_GLIDE] > 0.5f) ? g_last_midi : (float)midi;
                v->drift_seed = frand();
            }
            v->active = 1;
            v->held = 1;
            v->track = 0;
            v->midi = midi;
            v->vel = clampf((float)vel / 127.0f, 0.05f, 1.0f);
            if (vmode == 1 || !already) {
                v->env_stage = 1;
                v->fenv_stage = 1;
                ks_excite(v, midi);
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
        /* Reuse existing slot for same (track, midi) to avoid stacked duplicates / hung notes */
        for (int i = 0; i < MAX_VOICES; i++) {
            if (g_voices[i].active && g_voices[i].track == track && g_voices[i].midi == midi) {
                slot = i;
                break;
            }
        }
        if (slot < 0) {
            for (int i = 0; i < MAX_VOICES; i++) {
                if (!g_voices[i].active) { slot = i; break; }
                if (i < limit || track != 0) {
                    if (g_voices[i].age < oldest) { oldest = g_voices[i].age; slot = i; }
                }
            }
        }
        if (slot < 0) slot = 0;
        Voice *v = &g_voices[slot];
        if (v->active) {
            g_declick_l = clampf(g_declick_l + v->last_l, -0.95f, 0.95f);
            g_declick_r = clampf(g_declick_r + v->last_r, -0.95f, 0.95f);
        }
        memset(v, 0, sizeof(*v));
        v->active = 1;
        v->held = 1;
        v->track = track;
        v->midi = midi;
        v->cur_midi = (g_params[P_GLIDE] > 0.5f && track == 0) ? g_last_midi : (float)midi;
        v->drift_seed = frand();
        v->vel = clampf((float)vel / 127.0f, 0.05f, 1.0f);
        v->env_stage = 1;
        v->fenv_stage = 1;
        v->age = g_voice_age++;
        ks_excite(v, midi);
        if (track == 0) g_last_midi = (float)midi;
        g_last_note_midi = midi;
        float np = clampf((float)vel / 127.0f, 0.25f, 1.0f);
        if (np > g_note_pulse) g_note_pulse = np;
    } else {
        if (track == 0 && (vmode == 1 || vmode == 2)) {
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
    if (playing) {
        int loop_bars = ((int)clampf(g_params[P_DRM_LOOP], 0.0f, 3.0f)) + 1;
        g_cur_step = loop_bars * 16 - 1;
        g_bar_counter = 0;
        g_fill_active = 0;
        g_step_accum = 999999.0f;
        g_gate_phase = 0.0f;
    } else {
        g_fill_active = 0;
        memset(g_drum_sched, 0, sizeof(g_drum_sched));
    }
    pthread_mutex_unlock(&g_lock);
}

int mp_get_fill_active(void) {
    return g_fill_active;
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

void mp_get_active_notes(uint32_t *out_4) {
    if (!out_4) return;
    out_4[0] = g_active_notes_mask[0];
    out_4[1] = g_active_notes_mask[1];
    out_4[2] = g_active_notes_mask[2];
    out_4[3] = g_active_notes_mask[3];
}

void mp_get_drum_levels(float *out_8) {
    if (!out_8) return;
    for (int i = 0; i < DRUM_VOICES; i++) out_8[i] = g_drum_levels[i];
}

void mp_get_meters(float *out_6) {
    if (!out_6) return;
    out_6[0] = g_peak_l;
    out_6[1] = g_peak_r;
    out_6[2] = g_lim_gr;
    out_6[3] = g_band_low;
    out_6[4] = g_band_mid;
    out_6[5] = g_band_high;
}

void mp_set_track_mute(int mask) {
    pthread_mutex_lock(&g_lock);
    g_mute_mask = mask & 0x0F;
    pthread_mutex_unlock(&g_lock);
}

void mp_set_drum_mute(int mask) {
    pthread_mutex_lock(&g_lock);
    for (int v = 0; v < DRUM_VOICES; v++) {
        g_drum_mute[v] = (mask & (1 << v)) ? 1 : 0;
    }
    pthread_mutex_unlock(&g_lock);
}

void mp_trigger_metronome(int accent) {
    pthread_mutex_lock(&g_lock);
    g_metro_hz = accent ? 1568.0f : 1046.5f;
    g_metro_phase = 0.0f;
    g_metro_env = accent ? 0.95f : 0.62f;
    pthread_mutex_unlock(&g_lock);
}

/* ==================== INDEPENDENT ARP (1) & PROG (2) PRESET VOICES ==================== */
void mp_set_track_preset_params(int track, const float *params, int count) {
    if ((track != 1 && track != 2) || !params || count <= 0) return;
    int slot = track - 1;
    int n = count < P_COUNT ? count : P_COUNT;
    pthread_mutex_lock(&g_lock);
    memcpy(g_trk_params[slot], g_params, sizeof(g_params));
    for (int i = 0; i < n; i++) {
        if (isfinite(params[i])) g_trk_params[slot][i] = params[i];
    }
    g_trk_inited[slot] = 1;
    g_trk_preset_active[slot] = 1;
    /* Release lingering voices on this track so old preset tails don't smear into the new preset */
    for (int vi = 0; vi < MAX_VOICES; vi++) {
        if (g_voices[vi].active && g_voices[vi].track == track && g_voices[vi].env_stage != 4) {
            g_voices[vi].held = 0;
            g_voices[vi].env_stage = 4;
            g_voices[vi].fenv_stage = 4;
        }
    }
    pthread_mutex_unlock(&g_lock);
}

void mp_clear_track_preset(int track) {
    if (track != 1 && track != 2) return;
    int slot = track - 1;
    pthread_mutex_lock(&g_lock);
    g_trk_preset_active[slot] = 0;
    for (int vi = 0; vi < MAX_VOICES; vi++) {
        if (g_voices[vi].active && g_voices[vi].track == track && g_voices[vi].env_stage != 4) {
            g_voices[vi].held = 0;
            g_voices[vi].env_stage = 4;
            g_voices[vi].fenv_stage = 4;
        }
    }
    pthread_mutex_unlock(&g_lock);
}

/* ==================== IDEAS 8-TRACK MULTI-TIMBRAL DSP API ==================== */
void mp_mt_set_mode(int enabled) {
    pthread_mutex_lock(&g_lock);
    int on = enabled ? 1 : 0;
    if (on && !g_mt_mode) {
        for (int t = 0; t < MT_TRACKS; t++) {
            if (!g_mt_inited[t]) {
                memcpy(g_mt_params[t], g_params, sizeof(g_params));
                g_mt_inited[t] = 1;
            }
            g_mt_voices[t].active = 0;
            g_mt_voices[t].held = 0;
            g_mt_voices[t].env = 0.0f;
            g_mt_voices[t].env_stage = 0;
            g_mt_mute_sm[t] = (g_mt_mute & (1 << t)) ? 0.0f : 1.0f;
        }
    }
    if (!on && g_mt_mode) {
        for (int t = 0; t < MT_TRACKS; t++) {
            g_mt_voices[t].active = 0;
            g_mt_voices[t].held = 0;
            g_mt_voices[t].env = 0.0f;
            g_mt_voices[t].env_stage = 0;
        }
    }
    g_mt_mode = on;
    pthread_mutex_unlock(&g_lock);
}

void mp_mt_load_track_params(int track, const float *params, int count) {
    if (track < 0 || track >= MT_TRACKS || !params || count <= 0) return;
    int n = count < P_COUNT ? count : P_COUNT;
    pthread_mutex_lock(&g_lock);
    if (!g_mt_inited[track]) {
        memcpy(g_mt_params[track], g_params, sizeof(g_params));
        g_mt_inited[track] = 1;
    }
    for (int i = 0; i < n; i++) {
        if (isfinite(params[i])) g_mt_params[track][i] = params[i];
    }
    pthread_mutex_unlock(&g_lock);
}

void mp_mt_set_track_param(int track, int param_id, float val) {
    if (track < 0 || track >= MT_TRACKS || param_id < 0 || param_id >= P_COUNT || !isfinite(val)) return;
    pthread_mutex_lock(&g_lock);
    if (!g_mt_inited[track]) {
        memcpy(g_mt_params[track], g_params, sizeof(g_params));
        g_mt_inited[track] = 1;
    }
    g_mt_params[track][param_id] = val;
    pthread_mutex_unlock(&g_lock);
}

void mp_mt_set_track_mix(int track, float vol, float pan) {
    if (track < 0 || track >= MT_TRACKS) return;
    pthread_mutex_lock(&g_lock);
    g_mt_vol[track] = clampf(vol, 0.0f, 1.5f);
    g_mt_pan[track] = clampf(pan, -1.0f, 1.0f);
    pthread_mutex_unlock(&g_lock);
}

void mp_mt_set_track_sc(int track, float sc_amt) {
    if (track < 0 || track >= MT_TRACKS) return;
    pthread_mutex_lock(&g_lock);
    g_mt_sc[track] = clampf(sc_amt, 0.0f, 1.0f);
    pthread_mutex_unlock(&g_lock);
}

void mp_mt_set_mute(int mask8) {
    pthread_mutex_lock(&g_lock);
    g_mt_mute = mask8 & 0xFF;
    pthread_mutex_unlock(&g_lock);
}

void mp_mt_note(int track, int midi, int vel) {
    if (track < 0 || track >= MT_TRACKS) return;
    pthread_mutex_lock(&g_lock);
    Voice *v = &g_mt_voices[track];
    if (vel > 0) {
        if (!g_mt_inited[track]) {
            memcpy(g_mt_params[track], g_params, sizeof(g_params));
            g_mt_inited[track] = 1;
        }
        if (v->active && v->env > 0.005f) {
            g_declick_l += v->last_l * 0.6f;
            g_declick_r += v->last_r * 0.6f;
        }
        memset(v, 0, sizeof(*v));
        v->active = 1;
        v->held = 1;
        v->track = track;
        v->midi = (int)clampf((float)midi, 12.0f, 114.0f);
        v->cur_midi = (float)v->midi;
        v->vel = clampf((float)vel / 127.0f, 0.05f, 1.0f);
        v->env = 0.0f;
        v->env_stage = 1;
        v->fenv = 0.0f;
        v->fenv_stage = 1;
        int t_eng = ((int)g_mt_params[track][P_OSC_WAVE]) % NUM_ENGINES;
        if (t_eng == ENG_PLUCK) {
            float hz = 440.0f * powf(2.0f, ((float)v->midi - 69.0f) / 12.0f);
            int klen = (int)(SAMPLE_RATE / fmaxf(40.0f, hz));
            if (klen < 16) klen = 16;
            if (klen > KS_MAX_LEN) klen = KS_MAX_LEN;
            v->ks_len = klen;
            for (int k = 0; k < klen; k++) v->ks_buf[k] = frand() * 0.85f;
        }
    } else {
        if (v->active && (midi < 0 || v->midi == midi)) {
            v->held = 0;
            v->env_stage = 4;
            v->fenv_stage = 4;
        }
    }
    pthread_mutex_unlock(&g_lock);
}

void mp_mt_panic(void) {
    pthread_mutex_lock(&g_lock);
    for (int t = 0; t < MT_TRACKS; t++) {
        g_mt_voices[t].active = 0;
        g_mt_voices[t].held = 0;
        g_mt_voices[t].env = 0.0f;
        g_mt_voices[t].env_stage = 0;
        g_mt_voices[t].last_l = 0.0f;
        g_mt_voices[t].last_r = 0.0f;
    }
    pthread_mutex_unlock(&g_lock);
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
    memset(g_drum_sched, 0, sizeof(g_drum_sched));
    g_aftertouch = 0.0f;
    pthread_mutex_unlock(&g_lock);
}

/* Instant panic cut for double-click STOP: silences voices, drums, FX tanks & chimes immediately! */
void mp_panic(void) {
    pthread_mutex_lock(&g_lock);
    g_playing = 0;
    g_fill_active = 0;
    g_mono_top = 0;
    g_aftertouch = 0.0f;
    g_declick_l = 0.0f;
    g_declick_r = 0.0f;
    g_metro_env = 0.0f;
    g_chime_pos = -1;
    g_chime_note = 0;
    memset(g_chime_env, 0, sizeof(g_chime_env));
    memset(g_chime_phase, 0, sizeof(g_chime_phase));
    g_duck_env = 0.0f;
    for (int i = 0; i < MAX_VOICES; i++) {
        g_voices[i].active = 0;
        g_voices[i].held = 0;
        g_voices[i].env = 0.0f;
        g_voices[i].env_stage = 0;
        g_voices[i].last_l = 0.0f;
        g_voices[i].last_r = 0.0f;
    }
    for (int t = 0; t < MT_TRACKS; t++) {
        g_mt_voices[t].active = 0;
        g_mt_voices[t].held = 0;
        g_mt_voices[t].env = 0.0f;
        g_mt_voices[t].env_stage = 0;
        g_mt_voices[t].last_l = 0.0f;
        g_mt_voices[t].last_r = 0.0f;
    }
    for (int i = 0; i < DRUM_VOICES; i++) {
        g_drum_hits[i].active = 0;
        g_drum_hits[i].env = 0.0f;
        g_drum_levels[i] = 0.0f;
    }
    memset(g_delay_l, 0, sizeof(g_delay_l));
    memset(g_delay_r, 0, sizeof(g_delay_r));
    memset(g_rev_pd_l, 0, sizeof(g_rev_pd_l));
    memset(g_rev_pd_r, 0, sizeof(g_rev_pd_r));
    memset(g_ap_in1_l, 0, sizeof(g_ap_in1_l));
    memset(g_ap_in1_r, 0, sizeof(g_ap_in1_r));
    memset(g_ap_in2_l, 0, sizeof(g_ap_in2_l));
    memset(g_ap_in2_r, 0, sizeof(g_ap_in2_r));
    memset(g_fdn, 0, sizeof(g_fdn));
    memset(g_fdn_w, 0, sizeof(g_fdn_w));
    memset(g_fdn_lp, 0, sizeof(g_fdn_lp));
    memset(g_fdn_hp, 0, sizeof(g_fdn_hp));
    memset(g_shim_buf_l, 0, sizeof(g_shim_buf_l));
    memset(g_shim_buf_r, 0, sizeof(g_shim_buf_r));
    memset(g_chor_l, 0, sizeof(g_chor_l));
    memset(g_chor_r, 0, sizeof(g_chor_r));
    memset(g_perf_l, 0, sizeof(g_perf_l));
    memset(g_perf_r, 0, sizeof(g_perf_r));
    memset(g_drum_sched, 0, sizeof(g_drum_sched));
    g_perf_prev = 0; g_perf_last_fx = 0; g_perf_mix = 0.0f; g_perf_gate_sm = 1.0f;
    g_perf_sub_env = 0.0f; g_perf_tape_spd = 1.0f; g_perf_prog = 0.0f;
    g_perf_dry_rms = 0.0f; g_perf_wet_rms = 0.0f; g_perf_gain_sm = 1.0f;
    g_perf_bp_lp = 0.0f; g_perf_bp_bp = 0.0f;
    g_perf_tone_ph = 0.0f;
    g_prog_hp_x_l = g_prog_hp_y_l = 0.0f; g_prog_hp_x_r = g_prog_hp_y_r = 0.0f;
    g_prog_hp2_x_l = g_prog_hp2_y_l = 0.0f; g_prog_hp2_x_r = g_prog_hp2_y_r = 0.0f;
    g_perf_lp_l = g_perf_lp_r = g_perf_hp_l = g_perf_hp_r = 0.0f;
    g_perf_crush_l = g_perf_crush_r = 0.0f; g_perf_crush_cnt = 0;
    g_dly_lp_l = g_dly_lp_r = g_dly_hp_l = g_dly_hp_r = 0.0f;
    g_rev_pd_w = 0; g_ap_in1_lp = g_ap_in1_rp = g_ap_in2_lp = g_ap_in2_rp = 0;
    g_shim_w = 0; g_shim_ph = g_shim5_ph = 0.0f;
    g_shim_hp_l = g_shim_hp_r = g_shim_lp_l = g_shim_lp_r = 0.0f;
    g_dly_wow_ph = g_rev_mod_ph = 0.0f;
    g_dly_mix_sm = clampf(g_params[P_DELAY_MIX] / 100.0f, 0.0f, 0.95f);
    g_dly_fb_sm = clampf(g_params[P_FEEDBACK] / 100.0f, 0.0f, 0.92f);
    g_rev_mix_sm = clampf(g_params[P_REVERB] / 100.0f, 0.0f, 1.0f);
    g_shim_sm = clampf(g_params[P_SHIMMER] / 100.0f, 0.0f, 1.0f);
    g_cloud_sm = clampf(g_params[P_CLOUD] / 100.0f, 0.0f, 1.0f);
    g_dly_time_sm = clampf(g_params[P_DELAY_TIME] / 100.0f, 0.05f, 0.95f);
    g_tilt_lp_l = g_tilt_lp_r = 0.0f;
    g_dc_x_l = g_dc_y_l = g_dc_x_r = g_dc_y_r = 0.0f;
    g_air_lp1_l = g_air_lp2_l = g_air_lp1_r = g_air_lp2_r = 0.0f;
    g_band_lp = g_band_hp = 0.0f;
    g_band_low = g_band_mid = g_band_high = 0.0f;
    g_peak_l = g_peak_r = g_peak_env = g_peak_lvl = g_lim_gr = 0.0f;
    g_crush_hold = 0.0f; g_crush_cnt = 0;
    g_pb_sm = g_mw_sm = g_at_smooth = 0.0f;
    g_gate_env = 1.0f;
    g_comp_env = 0.0f;
    g_lim_env = 1.0f;
    pthread_mutex_unlock(&g_lock);
}

void mp_get_scope(float *out_128) {
    if (!out_128) return;
    uint32_t head = g_scope_pos;
    for (int i = 0; i < 128; i++) out_128[i] = g_scope[(head + i) & 127];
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

/* ==================== v25: EXPORTED SAMPLER API ==================== */
int mp_smp_load_wav(int slot, const float *pcm, int frames, int ch, uint32_t sr) {
    if (slot < 0 || slot >= SMP_SLOTS || !pcm || frames < 2 || (ch != 1 && ch != 2)) return -1;
    if (frames > SMP_MAX_FRAMES) frames = SMP_MAX_FRAMES;
    float *buf = (float *)malloc((size_t)frames * (size_t)ch * sizeof(float));
    if (!buf) return -2;
    memcpy(buf, pcm, (size_t)frames * (size_t)ch * sizeof(float));

    pthread_mutex_lock(&g_lock);
    for (int vi = 0; vi < SMP_VOICES; vi++) {
        if (g_smp_voices[vi].slot == slot) g_smp_voices[vi].active = 0;
    }
    float *old = g_smp_slots[slot].pcm;
    g_smp_slots[slot].pcm = buf;
    g_smp_slots[slot].frames = frames;
    g_smp_slots[slot].ch = ch;
    g_smp_slots[slot].sample_rate = (sr >= 8000 && sr <= 192000) ? sr : 48000u;
    pthread_mutex_unlock(&g_lock);
    if (old) free(old);
    return frames;
}

void mp_smp_clear_slot(int slot) {
    if (slot < 0 || slot >= SMP_SLOTS) return;
    pthread_mutex_lock(&g_lock);
    for (int vi = 0; vi < SMP_VOICES; vi++) {
        if (g_smp_voices[vi].slot == slot) g_smp_voices[vi].active = 0;
    }
    float *old = g_smp_slots[slot].pcm;
    g_smp_slots[slot].pcm = NULL;
    g_smp_slots[slot].frames = 0;
    g_smp_slots[slot].ch = 1;
    g_smp_slots[slot].sample_rate = 48000u;
    pthread_mutex_unlock(&g_lock);
    if (old) free(old);
}

int mp_smp_slot_loaded(int slot) {
    if (slot < 0 || slot >= SMP_SLOTS) return 0;
    return g_smp_slots[slot].pcm != NULL && g_smp_slots[slot].frames > 1 ? 1 : 0;
}

void mp_smp_stop_all(void) {
    pthread_mutex_lock(&g_lock);
    for (int vi = 0; vi < SMP_VOICES; vi++) {
        g_smp_voices[vi].active = 0;
    }
    pthread_mutex_unlock(&g_lock);
}

/* params[16]: 0=pitch_st(-24..24), 1=len(0..1), 2=drive(0..1), 3=cut(0..1), 4=res(0..1),
               5=pan(0..1), 6=vol(0..1), 7=cond(unused DSP), 8=atk(0..1), 9=start(0..1),
               10=end(0..1), 11=crush(0..1), 12=chorus(0..1), 13=reverb(0..1), 14=delay(0..1), 15=ratchet */
void mp_smp_trigger(int slot, float vel, const float *p16) {
    if (slot < 0 || slot >= SMP_SLOTS) return;
    pthread_mutex_lock(&g_lock);
    SmpSlot *sl = &g_smp_slots[slot];
    if (!sl->pcm || sl->frames < 2) {
        pthread_mutex_unlock(&g_lock);
        return;
    }
    /* Prefer free voice, else gently fade-out same-slot or oldest active voice */
    int pick = -1;
    for (int vi = 0; vi < SMP_VOICES; vi++) {
        if (!g_smp_voices[vi].active) { pick = vi; break; }
    }
    if (pick < 0) {
        pick = 0;
        for (int vi = 0; vi < SMP_VOICES; vi++) {
            if (g_smp_voices[vi].slot == slot) { pick = vi; break; }
        }
    }
    SmpVoice *v = &g_smp_voices[pick];
    float pitch_st = p16 ? clampf(p16[0], -24.0f, 24.0f) : 0.0f;
    float len_n    = p16 ? clampf(p16[1], 0.02f, 1.0f)   : 0.90f;
    float drive_n  = p16 ? clampf(p16[2], 0.0f, 1.0f)    : 0.0f;
    float cut_n    = p16 ? clampf(p16[3], 0.0f, 1.0f)    : 1.0f;
    float res_n    = p16 ? clampf(p16[4], 0.0f, 1.0f)    : 0.08f;
    float pan_n    = p16 ? clampf(p16[5], 0.0f, 1.0f)    : 0.5f;
    float vol_n    = p16 ? clampf(p16[6], 0.0f, 1.0f)    : 0.85f;
    float atk_n    = p16 ? clampf(p16[8], 0.0f, 1.0f)    : 0.0f;
    float start_n  = p16 ? clampf(p16[9], 0.0f, 0.92f)   : 0.0f;
    float end_n    = p16 ? clampf(p16[10], 0.08f, 1.0f)  : 1.0f;
    if (end_n <= start_n + 0.04f) end_n = clampf(start_n + 0.04f, 0.08f, 1.0f);
    float crush_n  = p16 ? clampf(p16[11], 0.0f, 1.0f)   : 0.0f;
    float cho_n    = p16 ? clampf(p16[12], 0.0f, 1.0f)   : 0.0f;
    float rev_n    = p16 ? clampf(p16[13], 0.0f, 1.0f)   : 0.12f;
    float dly_n    = p16 ? clampf(p16[14], 0.0f, 1.0f)   : 0.0f;

    v->active = 1;
    v->slot = slot;
    v->pos = (double)(start_n * (float)(sl->frames - 1));
    v->end_pos = (double)(end_n * (float)(sl->frames - 1));
    double sr_ratio = (double)sl->sample_rate / (double)SAMPLE_RATE;
    v->rate = sr_ratio * pow(2.0, (double)pitch_st / 12.0);
    v->vel = clampf(vel, 0.05f, 1.0f);
    /* Always at least 2 ms attack fade-in to eliminate trigger clicks */
    float atk_sec = 0.002f + atk_n * atk_n * 0.48f;
    v->env = 0.0f;
    v->atk_inc = 1.0f / (atk_sec * SAMPLE_RATE);
    v->atk_phase = 1;
    float dec_sec = (len_n >= 0.96f) ? 8.0f : (0.04f + len_n * len_n * 3.2f);
    v->dec_mul = expf(-1.0f / (dec_sec * SAMPLE_RATE));
    v->fade_out_rem = 0;
    v->drive = 1.0f + drive_n * 4.5f;
    v->crush_bits = crush_n;
    v->crush_hold = 0.0f;
    v->crush_cnt = 0;
    float fc = 90.0f * powf(200.0f, cut_n);
    v->cut_k = clampf(2.0f * fast_sin01(fc * (0.5f / SAMPLE_RATE)), 0.01f, 0.78f);
    v->res_k = clampf(1.35f - res_n * 1.18f, 0.14f, 1.4f);
    v->lp1 = v->lp2 = v->bp = 0.0f;
    float ang = pan_n * 1.5707963f;
    v->pan_l = cosf(ang);
    v->pan_r = sinf(ang);
    v->vol = vol_n * 1.1f;
    v->cho_mix = cho_n;
    v->rev_send = rev_n * 0.65f;
    v->dly_send = dly_n * 0.65f;
    v->cho_ph = 0.0f;
    pthread_mutex_unlock(&g_lock);
}

#ifdef NO_ALSA
/* Test helper for automated offline audio verification */
void mp_test_render(float *out_lr, int frames) {
    render_block(out_lr, frames);
}
#endif
