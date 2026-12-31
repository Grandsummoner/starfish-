# STARFISH for Native Instruments Maschine+

Real native Linux (`x86_64`) dual-display synthesizer & 8-track drum sequencer bundle.
No browser, no Node.js, no React — runs straight on the Maschine+ hardware framebuffers, HID controls, LEDs, and ALSA audio.

## What's Inside
- `native/starfish_dsp.c` + `Makefile` + `CMakeLists.txt` — C99 real-time polyphonic synth (6 engines, dual resonant SVF filters, ADSR envelopes, stereo delay/reverb, 8-track drum machine, boot chimes, soft limiter) using ALSA (`plughw:0,0`).
- `starfish_mplus.py` — Native dual **480×272** framebuffer runner reusing `/usr/bin/ni-maschine-plus-demo` HID/LED/display APIs.
- `starfish_presets.json` — All **288 ROM presets**, 10 banks, 12 drum kits, 12 `PAT_MASK` patterns, and visual stage palettes exported directly from the emulator.
- `run.sh` — Safe launcher (auto-builds `libstarfish_dsp.so` if missing, stops/restores Maschine+ services cleanly).
- `.github/workflows/build.yml` — Compiles `libstarfish_dsp.so` on Ubuntu `x86_64` GitHub Actions and packages `starfish-mplus-kit`.

## Deploy Over Wi-Fi (Developer Image)
From Windows PowerShell inside the unzipped `starfish-mplus-kit` folder:

```powershell
ssh root@maschine-plus.local "mkdir -p /data/starfish-mplus-kit"
scp -r * root@maschine-plus.local:/data/starfish-mplus-kit/
ssh root@maschine-plus.local "chmod +x /data/starfish-mplus-kit/run.sh && bash /data/starfish-mplus-kit/run.sh"
```

## Deploy From SD Card
Copy `starfish-mplus-kit/` to your SD card, then run on the Maschine+:

```bash
bash /run/media/mmcblk0p1/starfish-mplus-kit/run.sh
```

## Deploy On Release Image (Persistent Across Updates)
```powershell
ssh root@maschine-plus.local "mkdir -p /ni/starfish-mplus-kit"
scp -r * root@maschine-plus.local:/ni/starfish-mplus-kit/
ssh root@maschine-plus.local "chmod +x /ni/starfish-mplus-kit/run.sh && bash /ni/starfish-mplus-kit/run.sh"
```

## Controls
- **16 Pads**: White keys (`C–D`), or 4×4 step grid in `SEQ` mode
- **Top 8 Buttons**: `FX SEL ENV LFO | EDIT GLO ARP SEQ`
- **Pad Mode**: `HOME` | **PLAY**: Start/stop drum sequencer | **LEFT/RIGHT**: `OCT-` / `OCT+`
- **Knobs 1–4**: Active page parameters
- **Knobs 5–8**: Visual Stage (`ART KIT`, `INTENS`, `HUE`, `CHAOS`)
- **4D Encoder**: Tilt Up/Down = cycle engine (`STARFISH_OSC_ORDER`), Tilt Left/Right = preset prev/next, Click = Preset Browser (288 ROM presets)
- **Quit Safely**: Hold **FILE** for 2 seconds (or press `Ctrl-C`). Maschine+ services restore automatically.

## Audio Safety
Start with Headphone & Line Out knobs turned low. Adjust gain with `bash run.sh --gain 1.0`.
Override ALSA device with `STARFISH_ALSA_DEV=hw:CARD=Plus,DEV=0 bash run.sh`.

## Live PC Mirror & Demo Recorder (Full Deck + Screen + Audio)
Starfish includes a built-in TCP streamer on port `47100` (zero CPU overhead while disconnected; disable with `STARFISH_STREAM_PORT=0`). **No USB audio cable needed** — it streams lossless 48 kHz stereo PCM audio straight from the DSP alongside both screens and live LED/control state (`~9 KB/s`).
On your PC (Windows / macOS / Linux), run:

```powershell
python starfish_mirror.py maschine-plus.local
```

- Displays the **full Maschine+ hardware deck** (16 RGB pads, top 8 buttons, 8 rotary knobs, Smart Strip, Group A–F, vertical buttons, play modes, transport) with both live `480×272` screens. Toggle **`Show M+ Deck`** (or pass `--no-deck`) for dual screens only.
- **`REC DEMO`** is color-coded: **green** = ready/standby, **pulsing red** = ON AIR recording, **amber** = encoding compact shareable `.mp4` (`libx264 -crf 27 -tune animation -movflags +faststart`), **slate** = offline.
- **`DISCARD TAKE`** cancels a live take immediately or deletes the just-saved `.mp4`/`.wav` and returns to standby.
- Install `ffmpeg` for automatic compact `.mp4` export (auto-cleans temp `.wav` and frames), and optionally `pip install sounddevice numpy` for live PC speaker monitoring.
