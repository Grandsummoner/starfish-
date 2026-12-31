#!/usr/bin/env python3
"""
starfish_mirror.py — Zero-dependency PC live dual-screen viewer & demo recorder for Starfish on Maschine+

Connects directly to Starfish's built-in TCP stream server (default port 47100) and receives:
  - Screen 1 & Screen 2 (480x272 RGB565, RLE16 compressed)
  - Stereo 48 kHz 16-bit PCM audio

Usage (Windows / macOS / Linux):
  python starfish_mirror.py                           # connects to maschine-plus.local:47100
  python starfish_mirror.py 192.168.1.50              # connect by IP
  python starfish_mirror.py maschine-plus.local --record-secs 10 --out demo.mp4

Optional enhancements (automatically used if installed):
  pip install sounddevice numpy   -> live PC audio monitoring while viewing
  ffmpeg in PATH                  -> one-click MP4 video+audio export (otherwise saves lossless .wav + frames)
"""

import argparse
import datetime
import json
import os
import queue
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import wave

W, H = 480, 272
PX_COUNT = W * H
MAGIC = b"SFST"
TYPE_S1, TYPE_S2, TYPE_AUDIO, TYPE_HELLO = 1, 2, 3, 4


def decode_rle16(payload: bytes) -> bytes:
    """Decode packbits-style RLE16 into raw RGB565 LE bytes (W*H*2)."""
    out = bytearray(PX_COUNT * 2)
    o = 0
    i = 0
    n = len(payload)
    limit = PX_COUNT * 2
    while i < n and o < limit:
        c = payload[i]
        i += 1
        if c < 128:
            cnt = c + 1
            if i + 2 > n:
                break
            b0 = payload[i]
            b1 = payload[i + 1]
            i += 2
            end = min(limit, o + cnt * 2)
            out[o:end:2] = bytes([b0]) * ((end - o) // 2)
            out[o + 1:end:2] = bytes([b1]) * ((end - o) // 2)
            o = end
        else:
            cnt = c - 127
            blen = cnt * 2
            if i + blen > n:
                blen = n - i
            end = min(limit, o + blen)
            out[o:end] = payload[i:i + (end - o)]
            i += blen
            o = end
    return bytes(out)


def rgb565_to_rgb24(raw565: bytes) -> bytes:
    """Fast RGB565 LE -> packed RGB24 converter using a precomputed LUT."""
    if not hasattr(rgb565_to_rgb24, "_lut"):
        lut = [b""] * 65536
        for v in range(65536):
            r = ((v >> 11) & 0x1F) * 255 // 31
            g = ((v >> 5) & 0x3F) * 255 // 63
            b = (v & 0x1F) * 255 // 31
            lut[v] = bytes((r, g, b))
        rgb565_to_rgb24._lut = lut
    lut = rgb565_to_rgb24._lut
    vals = struct.unpack_from(f"<{PX_COUNT}H", raw565)
    return b"".join(map(lut.__getitem__, vals))


def rgb565_to_ppm(s1_565: bytes, s2_565: bytes, gap: int = 12) -> bytes:
    """Combine both 480x272 RGB565 frames side-by-side into a PPM P6 image (Tk PhotoImage native)."""
    tw = W * 2 + gap
    hdr = f"P6\n{tw} {H}\n255\n".encode("ascii")
    r1 = rgb565_to_rgb24(s1_565)
    r2 = rgb565_to_rgb24(s2_565)
    sep = b"\x08\x0c\x14" * gap
    row_bytes = W * 3
    rows = [hdr]
    for y in range(H):
        off = y * row_bytes
        rows.append(r1[off:off + row_bytes])
        rows.append(sep)
        rows.append(r2[off:off + row_bytes])
    return b"".join(rows)


def recv_exact(sock: socket.socket, n: int) -> bytes:
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("Stream closed")
        buf.extend(chunk)
    return bytes(buf)


class StreamClient:
    def __init__(self, host: str, port: int, monitor_audio: bool = True):
        self.host = host
        self.port = port
        self.monitor_audio = monitor_audio
        self.stop_evt = threading.Event()
        self.lock = threading.Lock()
        self.connected = False
        self.hello = {}
        self.s1 = bytes(PX_COUNT * 2)
        self.s2 = bytes(PX_COUNT * 2)
        self.dirty = False
        self.frames_rx = 0
        self.audio_bytes_rx = 0
        self.status = f"Connecting to {host}:{port}..."

        # Recording state
        self.recording = False
        self.rec_lock = threading.Lock()
        self.rec_wav = None
        self.rec_wav_path = None
        self.rec_out_path = None
        self.rec_frames_dir = None
        self.rec_fps = 25
        self.rec_start_t = 0.0
        self.rec_frame_idx = 0
        self.rec_audio_frames = 0
        self.rec_ffmpeg = None
        self.rec_video_raw = None
        self._last_vid_push = 0.0

        # Optional live audio monitor
        self._aud_q = queue.Queue(maxsize=48)
        self._sd_stream = None

        self.thread = threading.Thread(target=self._run, daemon=True)

    def start(self):
        if self.monitor_audio:
            self._init_audio_monitor()
        self.thread.start()

    def stop(self):
        self.stop_evt.set()
        if self.recording:
            self.stop_recording()
        if self._sd_stream is not None:
            try:
                self._sd_stream.stop()
                self._sd_stream.close()
            except Exception:
                pass
            self._sd_stream = None

    def _init_audio_monitor(self):
        try:
            import sounddevice as sd
            import numpy as np

            def cb(outdata, frames, _t, _status):
                need = frames * 4
                buf = bytearray()
                while len(buf) < need:
                    try:
                        buf.extend(self._aud_q.get_nowait())
                    except queue.Empty:
                        break
                if len(buf) < need:
                    buf.extend(b"\x00" * (need - len(buf)))
                arr = np.frombuffer(bytes(buf[:need]), dtype=np.int16).reshape(frames, 2)
                outdata[:] = arr.astype(np.float32) / 32768.0

            self._sd_stream = sd.OutputStream(samplerate=48000, channels=2, dtype="float32", blocksize=512, callback=cb)
            self._sd_stream.start()
        except Exception:
            self._sd_stream = None

    def start_recording(self, out_path: str = None) -> str:
        with self.rec_lock:
            if self.recording:
                return self.rec_out_path or ""
            ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
            if not out_path:
                out_path = f"starfish_demo_{ts}.mp4"
            base, _ext = os.path.splitext(out_path)
            self.rec_out_path = out_path
            self.rec_wav_path = base + ".wav"
            wf = wave.open(self.rec_wav_path, "wb")
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(48000)
            self.rec_wav = wf
            self.rec_start_t = time.monotonic()
            self.rec_frame_idx = 0
            self.rec_audio_frames = 0
            self._last_vid_push = 0.0
            self.rec_ffmpeg = shutil.which("ffmpeg")
            self.rec_frames_dir = tempfile.mkdtemp(prefix="sf_rec_")
            self.recording = True
            return self.rec_out_path

    def _capture_rec_frame(self):
        with self.rec_lock:
            if not self.recording or not self.rec_frames_dir:
                return
            now = time.monotonic()
            interval = 1.0 / float(self.rec_fps)
            if now - self._last_vid_push < interval:
                return
            self._last_vid_push = now
            with self.lock:
                s1, s2 = self.s1, self.s2
            ppm = rgb565_to_ppm(s1, s2, gap=12)
            fp = os.path.join(self.rec_frames_dir, f"f_{self.rec_frame_idx:06d}.ppm")
            with open(fp, "wb") as f:
                f.write(ppm)
            self.rec_frame_idx += 1

    def stop_recording(self) -> str:
        with self.rec_lock:
            if not self.recording:
                return ""
            self.recording = False
            wf = self.rec_wav
            self.rec_wav = None
            wav_path = self.rec_wav_path
            out_path = self.rec_out_path
            fdir = self.rec_frames_dir
            fcnt = self.rec_frame_idx
            dur = max(0.2, time.monotonic() - self.rec_start_t)
            self.rec_frames_dir = None
        if wf is not None:
            try:
                wf.close()
            except Exception:
                pass
        ffmpeg = shutil.which("ffmpeg")
        if ffmpeg and fdir and fcnt > 0:
            actual_fps = max(1.0, fcnt / dur)
            cmd = [
                ffmpeg, "-y", "-loglevel", "warning",
                "-framerate", f"{actual_fps:.2f}",
                "-i", os.path.join(fdir, "f_%06d.ppm"),
                "-i", wav_path,
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20",
                "-c:a", "aac", "-b:a", "192k", "-shortest",
                out_path,
            ]
            try:
                subprocess.run(cmd, check=True)
                shutil.rmtree(fdir, ignore_errors=True)
                self.status = f"Saved MP4: {out_path}"
                return out_path
            except Exception as exc:
                self.status = f"Saved WAV (ffmpeg err: {exc})"
                return wav_path or ""
        if fdir:
            shutil.rmtree(fdir, ignore_errors=True)
        self.status = f"Saved WAV: {wav_path} (install ffmpeg for MP4)"
        return wav_path or ""

    def _run(self):
        while not self.stop_evt.is_set():
            sock = None
            try:
                self.status = f"Connecting to {self.host}:{self.port}..."
                sock = socket.create_connection((self.host, self.port), timeout=3.0)
                sock.settimeout(3.0)
                sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                self.connected = True
                self.status = f"Connected: {self.host}:{self.port}"
                while not self.stop_evt.is_set():
                    hdr = recv_exact(sock, 16)
                    if hdr[:4] != MAGIC:
                        raise ConnectionError("Invalid stream header")
                    ptype, flags, _res, _seq_ms, plen = struct.unpack("<BBHII", hdr[4:16])
                    if plen > 2 * 1024 * 1024:
                        raise ConnectionError(f"Packet too large: {plen}")
                    payload = recv_exact(sock, plen) if plen > 0 else b""
                    if ptype == TYPE_HELLO:
                        try:
                            self.hello = json.loads(payload.decode("utf-8", "ignore"))
                        except Exception:
                            self.hello = {}
                    elif ptype in (TYPE_S1, TYPE_S2):
                        raw = decode_rle16(payload) if (flags & 1) else payload
                        if len(raw) == PX_COUNT * 2:
                            with self.lock:
                                if ptype == TYPE_S1:
                                    self.s1 = raw
                                else:
                                    self.s2 = raw
                                self.dirty = True
                                self.frames_rx += 1
                            if self.recording:
                                self._capture_rec_frame()
                    elif ptype == TYPE_AUDIO:
                        self.audio_bytes_rx += len(payload)
                        if self._sd_stream is not None:
                            # Split into 2048-byte (512-frame) chunks for smooth playback
                            for off in range(0, len(payload), 2048):
                                try:
                                    self._aud_q.put_nowait(payload[off:off + 2048])
                                except queue.Full:
                                    try:
                                        self._aud_q.get_nowait()
                                    except queue.Empty:
                                        pass
                        with self.rec_lock:
                            if self.recording and self.rec_wav is not None:
                                self.rec_wav.writeframesraw(payload)
                                self.rec_audio_frames += len(payload) // 4
                        if self.recording:
                            self._capture_rec_frame()
            except Exception as exc:
                self.connected = False
                if not self.stop_evt.is_set():
                    self.status = f"Reconnecting ({exc})..."
                    time.sleep(1.0)
            finally:
                if sock is not None:
                    try:
                        sock.close()
                    except Exception:
                        pass


def run_gui(client: StreamClient):
    import tkinter as tk

    root = tk.Tk()
    root.title("Starfish Maschine+ Live Mirror & Recorder")
    root.configure(bg="#060b14")

    canvas_w = W * 2 + 12
    lbl = tk.Label(root, bg="#000000", bd=0)
    lbl.pack(padx=10, pady=(10, 6))

    bar = tk.Frame(root, bg="#060b14")
    bar.pack(fill="x", padx=10, pady=(0, 10))

    status_var = tk.StringVar(value=client.status)
    status_lbl = tk.Label(bar, textvariable=status_var, fg="#94a3b8", bg="#060b14", font=("Consolas", 10))
    status_lbl.pack(side="left")

    rec_btn = tk.Button(bar, text="● REC DEMO", bg="#7f1d1d", fg="#ffffff", relief="flat", padx=14, pady=5, font=("Consolas", 10, "bold"))
    rec_btn.pack(side="right")

    def toggle_rec():
        if not client.recording:
            p = client.start_recording()
            rec_btn.configure(text="■ STOP REC", bg="#dc2626")
            status_var.set(f"Recording -> {os.path.basename(p)}")
        else:
            rec_btn.configure(text="● REC DEMO", bg="#7f1d1d")
            saved = client.stop_recording()
            status_var.set(client.status if client.status else f"Saved {saved}")

    rec_btn.configure(command=toggle_rec)
    photo_ref = {"img": None}

    def tick():
        with client.lock:
            is_dirty = client.dirty
            s1, s2 = client.s1, client.s2
            client.dirty = False
        if is_dirty or photo_ref["img"] is None:
            ppm = rgb565_to_ppm(s1, s2, gap=12)
            img = tk.PhotoImage(data=ppm, format="PPM")
            photo_ref["img"] = img
            lbl.configure(image=img)
        if client.recording:
            el = time.monotonic() - client.rec_start_t
            status_var.set(f"REC {el:05.1f}s | {client.rec_frame_idx} frames | {client.rec_audio_frames // 48000}s audio")
        else:
            status_var.set(f"{client.status} | {client.frames_rx} frames | {client.audio_bytes_rx // 1024} KB audio")
        if not client.stop_evt.is_set():
            root.after(33, tick)

    def on_close():
        client.stop()
        root.destroy()

    root.protocol("WM_DELETE_WINDOW", on_close)
    root.minsize(canvas_w + 20, H + 58)
    root.after(33, tick)
    root.mainloop()


def main():
    ap = argparse.ArgumentParser(description="Starfish Maschine+ Live Dual-Screen + Audio Mirror & Recorder")
    ap.add_argument("host", nargs="?", default="maschine-plus.local", help="Maschine+ hostname or IP")
    ap.add_argument("--port", type=int, default=47100, help="Starfish stream TCP port (default 47100)")
    ap.add_argument("--no-audio-monitor", action="store_true", help="Disable live PC audio playback")
    ap.add_argument("--record-secs", type=float, default=0.0, help="Headless capture mode for N seconds")
    ap.add_argument("--out", default="", help="Output MP4 path when using --record-secs")
    args = ap.parse_args()

    client = StreamClient(args.host, args.port, monitor_audio=not args.no_audio_monitor and args.record_secs <= 0)
    client.start()
    try:
        if args.record_secs > 0:
            t0 = time.monotonic()
            while not client.connected and time.monotonic() - t0 < 5.0:
                time.sleep(0.05)
            if not client.connected:
                print(f"ERROR: Could not connect to {args.host}:{args.port}")
                sys.exit(1)
            out_p = client.start_recording(args.out or None)
            print(f"Recording {args.record_secs:.1f}s -> {out_p} ...")
            time.sleep(args.record_secs)
            saved = client.stop_recording()
            print(f"DONE: {saved} | frames={client.frames_rx} | audio_bytes={client.audio_bytes_rx}")
        else:
            run_gui(client)
    finally:
        client.stop()


if __name__ == "__main__":
    main()
