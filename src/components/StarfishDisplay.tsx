import React, { useEffect, useRef, useState } from 'react';
import { maschineEngine } from '../audio/maschineEngine';
import { StarfishVisualStage } from './StarfishVisualStage';
import {
  ARP_MODE_NAMES,
  ARP_RATE_NAMES,
  BT_MODE_NAMES,
  DRUM_KIT_NAMES,
  DRUM_VOICE_COLORS,
  DRUM_VOICE_NAMES,
  FILTER_ROUTE_NAMES,
  FILTER_TYPE_NAMES,
  GATE_RATE_NAMES,
  GATE_SHAPE_BARS,
  GATE_SHAPE_NAMES,
  getActiveSubPageIdx,
  getNextSubPageIdx,
  getPresetsForBank,
  getStarfishKnobSpecs,
  getStarfishVisualKnobSpecs,
  getWhiteKeyMidi,
  GLO_AT_DEST_NAMES,
  GLO_CHORD_NAMES,
  GLO_ROOT_NAMES,
  GLO_SCALE_NAMES,
  GLO_THEME_NAMES,
  GLO_VOICE_MODE_NAMES,
  HOME_PAGE_NAMES,
  LFO_TARGET_NAMES,
  LFO_WAVE_NAMES,
  midiToNoteName,
  OSC_WAVE_NAMES,
  OUT_MODE_NAMES,
  PROG_MODE_NAMES,
  PROG_STYLES,
  PROG_VOICING_NAMES,
  RAND_STYLE_NAMES,
  REC_BARS_OPTIONS,
  REC_COUNTIN_NAMES,
  REC_SYNC_NAMES,
  SAT_NAMES,
  SAVE_ACTION_NAMES,
  SPACE_ERA_NAMES,
  STARFISH_BANKS,
  STARFISH_BOOT_SPLASH_MS,
  STARFISH_DRUM_PATTERNS,
  STARFISH_ENGINES,
  STARFISH_JINGLE_NAMES,
  STARFISH_MASCOT_TITLES,
  STARFISH_PAGE_COLORS,
  STARFISH_PAGE_NAMES,
  STARFISH_PALS,
  STARFISH_THEME_PALS,
  STARFISH_TOP_BUTTONS,
  STARFISH_VIS_PALETTES,
  STARFISH_WEATHER_NAMES,
  SUB_WAVE_NAMES,
  StarfishKnobSpec,
  StarfishPage,
  StarfishState,
  VIS_AUTO_SCENE_IDX,
} from '../types/starfish';

interface StarfishDisplayProps {
  state: StarfishState;
  activeKeys?: Record<number, number>;
  masterVolumePct?: number;
}

function fmtHz(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${Math.round(hz)}`;
}

// Exact organic starfish Bezier contour from Grandsummoner/starfish app/app.c (STAR_BEZ[10][6])
const STAR_BEZ: readonly (readonly [number, number, number, number, number, number])[] = [
  [7, -50, 10, -30, 15, -25],
  [21, -19, 43, -24, 47, -17],
  [51, -10, 33, 2, 31, 9],
  [29, 17, 44, 34, 38, 40],
  [31, 47, 15, 34, 7, 33],
  [-1, 32, -11, 47, -19, 44],
  [-27, 40, -20, 20, -23, 12],
  [-26, 5, -47, -1, -46, -10],
  [-44, -18, -22, -17, -16, -23],
  [-10, -29, -7, -50, 0, -50],
];
const STAR_OPT_GLASSES = 1;
const STAR_OPT_HELMET = 2;
const STAR_OPT_CAPTAIN = 4;
const STAR_OPT_SKATE = 8;
const STAR_OPT_CHEF = 16;
const STAR_OPT_DRUMMER = 32;

function drawOrganicStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angleRad: number,
  sx: number,
  sy: number,
  pal: { body: string; belly: string; cheek: string },
  opts = 0,
  happy = false,
  blinking = false,
  drumHit = false,
  stickSide = 1,
  eyeMood = 0
) {
  const sc = radius / 50;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.scale(sx, sy);

  // Body
  ctx.beginPath();
  ctx.moveTo(0, -50 * sc);
  for (const [c1x, c1y, c2x, c2y, p3x, p3y] of STAR_BEZ) {
    ctx.bezierCurveTo(c1x * sc, c1y * sc, c2x * sc, c2y * sc, p3x * sc, p3y * sc);
  }
  ctx.closePath();
  ctx.fillStyle = pal.body;
  ctx.fill();
  ctx.lineWidth = Math.max(1, radius * 0.05);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.stroke();

  // Belly highlight
  ctx.beginPath();
  ctx.arc(0, 0.06 * radius, 0.38 * radius, 0, Math.PI * 2);
  ctx.fillStyle = pal.belly;
  ctx.globalAlpha = 0.45;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Rosy cheeks
  ctx.fillStyle = pal.cheek;
  ctx.beginPath();
  ctx.ellipse(-0.28 * radius, 0.14 * radius, 0.09 * radius + 0.8, 0.056 * radius + 0.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0.28 * radius, 0.14 * radius, 0.09 * radius + 0.8, 0.056 * radius + 0.6, 0, 0, Math.PI * 2);
  ctx.fill();

  const eyeColor = '#0F131C';
  const ex = 0.17 * radius;
  const ey = -0.05 * radius;
  if (opts & STAR_OPT_GLASSES) {
    const gw = radius * 0.24;
    const gh = radius * 0.16;
    ctx.fillStyle = '#0B111C';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(1, radius * 0.04);
    ctx.fillRect(-0.18 * radius - gw / 2, ey - gh / 2, gw, gh);
    ctx.strokeRect(-0.18 * radius - gw / 2, ey - gh / 2, gw, gh);
    ctx.fillRect(0.18 * radius - gw / 2, ey - gh / 2, gw, gh);
    ctx.strokeRect(0.18 * radius - gw / 2, ey - gh / 2, gw, gh);
    ctx.beginPath();
    ctx.moveTo(-0.18 * radius + gw / 2, ey);
    ctx.lineTo(0.18 * radius - gw / 2, ey);
    ctx.stroke();
  } else if (blinking) {
    const d = radius * 0.09 + 0.8;
    ctx.strokeStyle = eyeColor;
    ctx.lineWidth = Math.max(1.2, radius * 0.06);
    ctx.beginPath();
    ctx.moveTo(-ex - d, ey);
    ctx.lineTo(-ex + d, ey);
    ctx.moveTo(ex - d, ey);
    ctx.lineTo(ex + d, ey);
    ctx.stroke();
  } else if (eyeMood === 2) {
    const d = radius * 0.11 + 0.8;
    ctx.strokeStyle = eyeColor;
    ctx.lineWidth = Math.max(1.2, radius * 0.06);
    ctx.beginPath();
    ctx.moveTo(-ex - d, ey - 1);
    ctx.lineTo(-ex + d, ey + 1);
    ctx.moveTo(ex - d, ey + 1);
    ctx.lineTo(ex + d, ey - 1);
    ctx.stroke();
    ctx.fillStyle = '#FBBF24';
    ctx.fillRect(-ex - 0.8, ey - 0.8, 1.6, 1.6);
    ctx.fillRect(ex - 0.8, ey - 0.8, 1.6, 1.6);
  } else if (eyeMood === 1) {
    const wr = radius * 0.13 + 0.6;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-ex, ey, wr, 0, Math.PI * 2);
    ctx.arc(ex, ey, wr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = eyeColor;
    ctx.beginPath();
    ctx.arc(-ex, ey, wr * 0.62, 0, Math.PI * 2);
    ctx.arc(ex, ey, wr * 0.62, 0, Math.PI * 2);
    ctx.fill();
  } else if (happy) {
    const d = radius * 0.09 + 0.7;
    ctx.strokeStyle = eyeColor;
    ctx.lineWidth = Math.max(1.2, radius * 0.06);
    ctx.beginPath();
    ctx.moveTo(-ex - d, ey + 1);
    ctx.lineTo(-ex, ey - d * 0.6);
    ctx.lineTo(-ex + d, ey + 1);
    ctx.moveTo(ex - d, ey + 1);
    ctx.lineTo(ex, ey - d * 0.6);
    ctx.lineTo(ex + d, ey + 1);
    ctx.stroke();
  } else {
    const er = Math.max(1.3, radius * 0.088);
    ctx.fillStyle = eyeColor;
    ctx.beginPath();
    ctx.arc(-ex, ey, er, 0, Math.PI * 2);
    ctx.arc(ex, ey, er, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-ex + er * 0.35, ey - er * 0.35, er * 0.35, 0, Math.PI * 2);
    ctx.arc(ex + er * 0.35, ey - er * 0.35, er * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // Smile
  const my = 0.12 * radius;
  const mw = 0.12 * radius + 0.8;
  ctx.fillStyle = eyeColor;
  ctx.strokeStyle = eyeColor;
  ctx.lineWidth = Math.max(1, radius * 0.05);
  ctx.beginPath();
  if (happy || radius >= 18) {
    ctx.moveTo(-mw, my);
    ctx.lineTo(mw, my);
    ctx.lineTo(0, my + mw * 0.62);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.moveTo(-mw, my);
    ctx.lineTo(0, my + 1.2);
    ctx.lineTo(mw, my);
    ctx.stroke();
  }

  // Headgear matching app/app.c
  if (opts & STAR_OPT_HELMET) {
    ctx.strokeStyle = '#67E8F9';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.65, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.33, -radius * 0.33);
    ctx.lineTo(-radius * 0.16, -radius * 0.44);
    ctx.stroke();
  }
  if (opts & STAR_OPT_CAPTAIN) {
    const hy = -0.58 * radius;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-11, hy - 5, 22, 8);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-11, hy + 1, 22, 3);
    ctx.fillStyle = '#FBBF24';
    ctx.beginPath();
    ctx.arc(0, hy - 1, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (opts & STAR_OPT_SKATE) {
    const hy = -0.52 * radius;
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.ellipse(0, hy, 10, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0EA5E9';
    ctx.fillRect(-13, hy + 1, 14, 4);
  }
  if (opts & STAR_OPT_CHEF) {
    const hy = -0.62 * radius;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-6, hy - 4, 6, 0, Math.PI * 2);
    ctx.arc(0, hy - 7, 7, 0, Math.PI * 2);
    ctx.arc(6, hy - 4, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-9, hy - 2, 18, 6);
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(-9, hy + 2, 18, 2);
  }
  if (opts & STAR_OPT_DRUMMER) {
    const hy = -0.60 * radius;
    ctx.fillStyle = '#0EA5E9';
    ctx.beginPath();
    ctx.ellipse(0, hy, 5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FBBF24';
    ctx.fillRect(0, hy, 7, 2);
    const lDn = drumHit && stickSide >= 0;
    const rDn = drumHit && stickSide <= 0;
    ctx.strokeStyle = '#FDE68A';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.lineTo(lDn ? -3 : -8, lDn ? 11 : 6);
    ctx.moveTo(9, 0);
    ctx.lineTo(rDn ? 3 : 8, rDn ? 11 : 6);
    ctx.stroke();
  }

  ctx.restore();
}

// Keeps every canvas razor-sharp at native DPR with true 1:1 square pixels (zero stretching!)
function syncHiDpiCanvas(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; w: number; h: number } | null {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const tw = Math.round(w * dpr);
  const th = Math.round(h * dpr);
  if (canvas.width !== tw || canvas.height !== th) {
    canvas.width = tw;
    canvas.height = th;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

// Cinema-grade Hi-DPI 6-scene + 4-weather boot splash (true 1:1 aspect ratio, full widescreen!)
function StarfishBootSplashCanvas({
  bootStartMs,
  mascotIdx,
  weatherIdx,
  jingleIdx,
  presetName,
  accent,
}: {
  bootStartMs: number;
  mascotIdx: number;
  weatherIdx: number;
  jingleIdx: number;
  presetName: string;
  accent: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const s = syncHiDpiCanvas(canvas);
        if (s) {
          const { ctx, w, h } = s;
          const el = Math.max(0, Date.now() - bootStartMs);
          const t = el * 0.001;
          const act = Math.abs(mascotIdx) % 6;
          const wMode = Math.abs(weatherIdx) & 3;
          const jIdx = Math.abs(jingleIdx) % 6;
          const pal = STARFISH_PALS[act];
          const prog = Math.max(0, Math.min(1, el / STARFISH_BOOT_SPLASH_MS));

          const footerH = Math.max(54, Math.round(h * 0.22));
          const sceneH = h - footerH;
          const u = Math.min(w / 420, sceneH / 200); // Uniform scale unit: zero elongation!
          const cx = w * 0.5;
          const cy = sceneH * 0.52;

          ctx.clearRect(0, 0, w, h);

          // 1. Rich Widescreen 6-Scene Backdrop
          if (act === 0) {
            // BEACH CHILLIN'
            const sky = ctx.createLinearGradient(0, 0, 0, sceneH * 0.6);
            sky.addColorStop(0, '#0B132B');
            sky.addColorStop(0.55, '#1D3557');
            sky.addColorStop(1, '#F97316');
            ctx.fillStyle = sky;
            ctx.fillRect(0, 0, w, sceneH);
            // Glowing sunset sun with soft halo
            const sunX = w * 0.76;
            const sunY = sceneH * 0.44;
            const sunHalo = ctx.createRadialGradient(sunX, sunY, 8 * u, sunX, sunY, 72 * u);
            sunHalo.addColorStop(0, 'rgba(254,240,138,0.95)');
            sunHalo.addColorStop(0.32, 'rgba(251,146,60,0.65)');
            sunHalo.addColorStop(1, 'rgba(251,146,60,0)');
            ctx.fillStyle = sunHalo;
            ctx.beginPath();
            ctx.arc(sunX, sunY, 72 * u, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FDE047';
            ctx.beginPath();
            ctx.arc(sunX, sunY, 24 * u, 0, Math.PI * 2);
            ctx.fill();
            // Ocean with shimmer reflections
            const sea = ctx.createLinearGradient(0, sceneH * 0.48, 0, sceneH * 0.8);
            sea.addColorStop(0, '#0369A1');
            sea.addColorStop(1, '#082F49');
            ctx.fillStyle = sea;
            ctx.fillRect(0, sceneH * 0.48, w, sceneH * 0.34);
            for (let i = 0; i < 6; i++) {
              const rx = sunX - (26 - i * 4) * u + Math.sin(t * 2 + i) * 6 * u;
              const ry = sceneH * (0.52 + i * 0.04);
              ctx.fillStyle = `rgba(253,224,71,${0.55 - i * 0.07})`;
              ctx.fillRect(rx, ry, (52 - i * 6) * u, 2 * u);
            }
            // Curved warm sand beach
            const sand = ctx.createLinearGradient(0, sceneH * 0.72, 0, sceneH);
            sand.addColorStop(0, '#FDE68A');
            sand.addColorStop(1, '#D97706');
            ctx.fillStyle = sand;
            ctx.beginPath();
            ctx.ellipse(cx, sceneH * 1.12, w * 0.75, sceneH * 0.42, 0, 0, Math.PI * 2);
            ctx.fill();
            // Striped lounger
            ctx.strokeStyle = '#78350F';
            ctx.lineWidth = 3 * u;
            ctx.beginPath();
            ctx.moveTo(cx - 56 * u, cy + 28 * u);
            ctx.lineTo(cx - 66 * u, cy + 52 * u);
            ctx.moveTo(cx + 38 * u, cy + 28 * u);
            ctx.lineTo(cx + 48 * u, cy + 52 * u);
            ctx.stroke();
            ctx.fillStyle = '#F43F5E';
            ctx.beginPath();
            ctx.roundRect(cx - 60 * u, cy + 12 * u, 102 * u, 16 * u, 5 * u);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            for (let sIdx = 0; sIdx < 3; sIdx++) {
              ctx.fillRect(cx - 46 * u + sIdx * 28 * u, cy + 12 * u, 11 * u, 16 * u);
            }
            const bob = Math.sin(t * 3.0) * 3 * u;
            ctx.save();
            ctx.shadowColor = 'rgba(0,0,0,0.35)';
            ctx.shadowBlur = 12 * u;
            drawOrganicStar(ctx, cx - 10 * u, cy - 10 * u + bob, 34 * u, -0.22, 1, 1, pal, STAR_OPT_GLASSES, true);
            ctx.restore();
            // Tropical drink
            const dx = cx + 48 * u;
            const dy = cy - 4 * u;
            ctx.fillStyle = 'rgba(34,211,238,0.9)';
            ctx.beginPath();
            ctx.roundRect(dx, dy, 18 * u, 24 * u, 4 * u);
            ctx.fill();
            ctx.fillStyle = '#FBBF24';
            ctx.fillRect(dx + 1 * u, dy + 2 * u, 16 * u, 5 * u);
            ctx.strokeStyle = '#FEF08A';
            ctx.lineWidth = 2 * u;
            ctx.beginPath();
            ctx.moveTo(dx + 5 * u, dy + 2 * u);
            ctx.lineTo(dx, dy - 12 * u);
            ctx.lineTo(dx - 16 * u, dy - 12 * u + bob * 0.5);
            ctx.stroke();
            ctx.fillStyle = '#EC4899';
            ctx.beginPath();
            ctx.moveTo(dx + 9 * u, dy - 8 * u);
            ctx.lineTo(dx + 24 * u, dy - 4 * u);
            ctx.lineTo(dx + 15 * u, dy - 16 * u);
            ctx.closePath();
            ctx.fill();
          } else if (act === 1) {
            // MOON EXPLORER
            const space = ctx.createRadialGradient(w * 0.25, sceneH * 0.2, 10, cx, cy, w * 0.75);
            space.addColorStop(0, '#0F172A');
            space.addColorStop(0.55, '#070B18');
            space.addColorStop(1, '#02040A');
            ctx.fillStyle = space;
            ctx.fillRect(0, 0, w, sceneH);
            // Nebula mist
            const neb = ctx.createRadialGradient(w * 0.75, sceneH * 0.25, 0, w * 0.75, sceneH * 0.25, 130 * u);
            neb.addColorStop(0, 'rgba(56,189,248,0.16)');
            neb.addColorStop(0.5, 'rgba(139,92,246,0.08)');
            neb.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = neb;
            ctx.fillRect(0, 0, w, sceneH);
            // Twinkling stars
            for (let i = 0; i < 36; i++) {
              const sx = ((i * 73 + 17) % 1000) * 0.001 * w;
              const sy = ((i * 47 + 11) % 720) * 0.001 * sceneH;
              const tw = 0.45 + 0.55 * Math.sin(t * (1.8 + (i % 4) * 0.7) + i);
              ctx.fillStyle = `rgba(226,232,240,${tw.toFixed(2)})`;
              const r = (i % 5 === 0 ? 1.8 : 1.0) * u;
              ctx.beginPath();
              ctx.arc(sx, sy, r, 0, Math.PI * 2);
              ctx.fill();
            }
            // Earth in distance
            const ex = w * 0.2;
            const ey = sceneH * 0.28;
            const earthGlow = ctx.createRadialGradient(ex, ey, 16 * u, ex, ey, 40 * u);
            earthGlow.addColorStop(0, 'rgba(56,189,248,0.45)');
            earthGlow.addColorStop(1, 'rgba(56,189,248,0)');
            ctx.fillStyle = earthGlow;
            ctx.beginPath();
            ctx.arc(ex, ey, 40 * u, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#0EA5E9';
            ctx.beginPath();
            ctx.arc(ex, ey, 20 * u, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#34D399';
            ctx.beginPath();
            ctx.ellipse(ex - 6 * u, ey - 4 * u, 7 * u, 5 * u, 0.3, 0, Math.PI * 2);
            ctx.ellipse(ex + 7 * u, ey + 6 * u, 5 * u, 4 * u, -0.4, 0, Math.PI * 2);
            ctx.fill();
            // Lunar horizon
            const moon = ctx.createLinearGradient(0, sceneH * 0.65, 0, sceneH);
            moon.addColorStop(0, '#64748B');
            moon.addColorStop(1, '#334155');
            ctx.fillStyle = moon;
            ctx.beginPath();
            ctx.ellipse(cx, sceneH * 1.18, w * 0.72, sceneH * 0.52, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#475569';
            ctx.beginPath();
            ctx.ellipse(cx - 88 * u, sceneH * 0.84, 22 * u, 7 * u, 0, 0, Math.PI * 2);
            ctx.ellipse(cx + 96 * u, sceneH * 0.87, 16 * u, 5 * u, 0, 0, Math.PI * 2);
            ctx.fill();
            // FM-1 flag
            const fx = cx + 44 * u;
            const fy = sceneH * 0.78;
            const fw = Math.sin(t * 4.5) * 3 * u;
            ctx.strokeStyle = '#E2E8F0';
            ctx.lineWidth = 2.5 * u;
            ctx.beginPath();
            ctx.moveTo(fx, fy);
            ctx.lineTo(fx, fy - 76 * u);
            ctx.stroke();
            ctx.fillStyle = '#22D3EE';
            ctx.beginPath();
            ctx.roundRect(fx + 1 * u, fy - 74 * u + fw * 0.4, 52 * u, 25 * u, 2 * u);
            ctx.fill();
            ctx.fillStyle = '#04101B';
            ctx.font = `bold ${Math.round(11 * u)}px monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('FM-1', fx + 27 * u, fy - 61 * u + fw * 0.4);
            // Floating helmeted starfish
            drawOrganicStar(ctx, cx - 28 * u, cy - 2 * u + Math.sin(t * 2.2) * 5 * u, 36 * u, Math.sin(t * 1.5) * 0.14, 1, 1, pal, STAR_OPT_HELMET, true);
          } else if (act === 2) {
            // SUB CAPTAIN — deep glowing ocean + perfectly round submarine hull & porthole!
            const ocean = ctx.createLinearGradient(0, 0, 0, sceneH);
            ocean.addColorStop(0, '#021526');
            ocean.addColorStop(0.5, '#062C4A');
            ocean.addColorStop(1, '#083D63');
            ctx.fillStyle = ocean;
            ctx.fillRect(0, 0, w, sceneH);
            // Sunlit volumetric god rays
            for (let r = 0; r < 4; r++) {
              const rx = w * (0.18 + r * 0.22) + Math.sin(t * 0.6 + r) * 14 * u;
              const ray = ctx.createLinearGradient(rx, 0, rx + 24 * u, sceneH);
              ray.addColorStop(0, 'rgba(103,232,249,0.14)');
              ray.addColorStop(1, 'rgba(103,232,249,0)');
              ctx.fillStyle = ray;
              ctx.beginPath();
              ctx.moveTo(rx - 14 * u, 0);
              ctx.lineTo(rx + 26 * u, 0);
              ctx.lineTo(rx + 56 * u, sceneH);
              ctx.lineTo(rx - 6 * u, sceneH);
              ctx.closePath();
              ctx.fill();
            }
            // Rising bubbles
            for (let i = 0; i < 16; i++) {
              const bx = ((i * 61 + 29) % 1000) * 0.001 * w + Math.sin(t * 1.8 + i) * 6 * u;
              let by = sceneH - ((t * (28 + (i % 4) * 12) + i * 37) % (sceneH + 24));
              const br = (2.5 + (i % 4) * 1.5) * u;
              ctx.strokeStyle = 'rgba(165,243,252,0.65)';
              ctx.lineWidth = 1.2 * u;
              ctx.beginPath();
              ctx.arc(bx, by, br, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = 'rgba(255,255,255,0.6)';
              ctx.beginPath();
              ctx.arc(bx - br * 0.3, by - br * 0.3, br * 0.22, 0, Math.PI * 2);
              ctx.fill();
            }
            // Properly proportioned yellow submarine body (NOT squished!)
            const subBob = Math.sin(t * 2.2) * 3.5 * u;
            const subW = 196 * u;
            const subH = 104 * u;
            const subY = cy - subH * 0.5 + 8 * u + subBob;
            const hullGrad = ctx.createLinearGradient(0, subY, 0, subY + subH);
            hullGrad.addColorStop(0, '#FDE047');
            hullGrad.addColorStop(0.55, '#F59E0B');
            hullGrad.addColorStop(1, '#B45309');
            ctx.save();
            ctx.shadowColor = 'rgba(0,0,0,0.45)';
            ctx.shadowBlur = 18 * u;
            ctx.fillStyle = hullGrad;
            ctx.beginPath();
            ctx.roundRect(cx - subW * 0.5, subY, subW, subH, 52 * u);
            ctx.fill();
            ctx.restore();
            // Hull highlight stripe
            ctx.strokeStyle = 'rgba(255,255,255,0.45)';
            ctx.lineWidth = 2 * u;
            ctx.beginPath();
            ctx.roundRect(cx - subW * 0.5 + 5 * u, subY + 5 * u, subW - 10 * u, subH - 10 * u, 47 * u);
            ctx.stroke();
            // Rivets
            ctx.fillStyle = 'rgba(120,53,15,0.5)';
            for (const side of [-1, 1]) {
              for (let k = -1; k <= 1; k++) {
                ctx.beginPath();
                ctx.arc(cx + side * 72 * u, subY + subH * 0.5 + k * 14 * u, 2.2 * u, 0, Math.PI * 2);
                ctx.fill();
              }
            }
            // True circular porthole + glass sheen
            const pr = 40 * u;
            const pCy = subY + subH * 0.5;
            ctx.fillStyle = '#0F172A';
            ctx.beginPath();
            ctx.arc(cx, pCy, pr, 0, Math.PI * 2);
            ctx.fill();
            const glass = ctx.createRadialGradient(cx - 12 * u, pCy - 14 * u, 4 * u, cx, pCy, pr);
            glass.addColorStop(0, 'rgba(56,189,248,0.22)');
            glass.addColorStop(1, 'rgba(15,23,42,0.95)');
            ctx.fillStyle = glass;
            ctx.beginPath();
            ctx.arc(cx, pCy, pr, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#FEF08A';
            ctx.lineWidth = 6 * u;
            ctx.stroke();
            ctx.strokeStyle = '#B45309';
            ctx.lineWidth = 1.5 * u;
            ctx.beginPath();
            ctx.arc(cx, pCy, pr + 3 * u, 0, Math.PI * 2);
            ctx.stroke();
            drawOrganicStar(ctx, cx, pCy + 2 * u, 26 * u, Math.sin(t * 2.1) * 0.12, 1, 1, pal, STAR_OPT_CAPTAIN, true);
          } else if (act === 3) {
            // CAMPFIRE JAM
            const night = ctx.createLinearGradient(0, 0, 0, sceneH);
            night.addColorStop(0, '#040714');
            night.addColorStop(0.7, '#0F172A');
            night.addColorStop(1, '#1E293B');
            ctx.fillStyle = night;
            ctx.fillRect(0, 0, w, sceneH);
            for (let i = 0; i < 24; i++) {
              const sx = ((i * 71 + 19) % 1000) * 0.001 * w;
              const sy = ((i * 37 + 9) % 520) * 0.001 * sceneH;
              ctx.fillStyle = `rgba(226,232,240,${0.4 + 0.5 * Math.sin(t * 2.4 + i)})`;
              ctx.fillRect(sx, sy, 2 * u, 2 * u);
            }
            const fx = cx + 46 * u;
            const fy = sceneH * 0.84;
            // Warm fire glow pool
            const fireGlow = ctx.createRadialGradient(fx, fy - 18 * u, 4 * u, fx, fy - 18 * u, 110 * u);
            fireGlow.addColorStop(0, 'rgba(251,146,60,0.48)');
            fireGlow.addColorStop(0.45, 'rgba(234,88,12,0.16)');
            fireGlow.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = fireGlow;
            ctx.fillRect(0, 0, w, sceneH);
            ctx.fillStyle = '#1E293B';
            ctx.fillRect(0, sceneH * 0.8, w, sceneH * 0.2);
            // Logs & flame
            ctx.fillStyle = '#78350F';
            ctx.beginPath();
            ctx.roundRect(fx - 26 * u, fy - 4 * u, 52 * u, 8 * u, 3 * u);
            ctx.fill();
            const fl = Math.sin(t * 14) * 5 * u;
            ctx.fillStyle = '#F97316';
            ctx.beginPath();
            ctx.moveTo(fx - 18 * u, fy - 2 * u);
            ctx.quadraticCurveTo(fx - 12 * u, fy - 34 * u, fx, fy - 52 * u + fl);
            ctx.quadraticCurveTo(fx + 12 * u, fy - 34 * u, fx + 18 * u, fy - 2 * u);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#FDE047';
            ctx.beginPath();
            ctx.moveTo(fx - 9 * u, fy - 2 * u);
            ctx.quadraticCurveTo(fx, fy - 22 * u, fx, fy - 30 * u - fl * 0.6);
            ctx.quadraticCurveTo(fx, fy - 22 * u, fx + 9 * u, fy - 2 * u);
            ctx.closePath();
            ctx.fill();
            drawOrganicStar(ctx, cx - 42 * u, cy + 8 * u + Math.sin(t * 3.1) * 2.5 * u, 32 * u, Math.sin(t * 5) * 0.08, 1, 1, pal, 0, true);
            // Acoustic guitar
            ctx.fillStyle = '#D97706';
            ctx.beginPath();
            ctx.ellipse(cx - 28 * u, cy + 20 * u, 16 * u, 10 * u, -0.15, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#451A03';
            ctx.beginPath();
            ctx.arc(cx - 30 * u, cy + 20 * u, 4.5 * u, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#92400E';
            ctx.fillRect(cx - 14 * u, cy + 16 * u, 24 * u, 4.5 * u);
            const nr = (t * 28) % 44;
            ctx.font = `bold ${Math.round(14 * u)}px sans-serif`;
            ctx.fillStyle = '#22D3EE';
            ctx.fillText('♪', cx - 2 * u, cy - 18 * u - nr * u * 0.7);
            ctx.fillStyle = '#FBBF24';
            ctx.fillText('♫', cx + 18 * u, cy - 8 * u - ((nr + 22) % 44) * u * 0.7);
          } else if (act === 4) {
            // ROCKET SKATER — synthwave horizon + glowing grid
            const bg = ctx.createLinearGradient(0, 0, 0, sceneH);
            bg.addColorStop(0, '#090418');
            bg.addColorStop(0.58, '#2E1065');
            bg.addColorStop(1, '#0F172A');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, w, sceneH);
            const horY = sceneH * 0.66;
            const sun = ctx.createRadialGradient(cx, horY, 8 * u, cx, horY, 64 * u);
            sun.addColorStop(0, '#FDE047');
            sun.addColorStop(0.55, '#F43F5E');
            sun.addColorStop(1, 'rgba(244,63,94,0)');
            ctx.fillStyle = sun;
            ctx.beginPath();
            ctx.arc(cx, horY, 64 * u, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#09071A';
            ctx.fillRect(0, horY, w, sceneH - horY);
            ctx.strokeStyle = 'rgba(34,211,238,0.55)';
            ctx.lineWidth = 1.2 * u;
            const scroll = (t * 1.4) % 1;
            for (let row = 0; row < 6; row++) {
              const p = Math.pow((row + scroll) / 6, 1.8);
              const gy = horY + p * (sceneH - horY);
              ctx.beginPath();
              ctx.moveTo(0, gy);
              ctx.lineTo(w, gy);
              ctx.stroke();
            }
            for (let i = -6; i <= 6; i++) {
              ctx.beginPath();
              ctx.moveTo(cx + i * 16 * u, horY);
              ctx.lineTo(cx + i * 68 * u, sceneH);
              ctx.stroke();
            }
            const jp = Math.abs(Math.sin(t * 2.4));
            const syPos = cy - 4 * u - jp * 32 * u;
            ctx.save();
            ctx.shadowColor = '#22D3EE';
            ctx.shadowBlur = 14 * u;
            ctx.fillStyle = '#22D3EE';
            ctx.beginPath();
            ctx.roundRect(cx - 42 * u, syPos + 34 * u, 84 * u, 11 * u, 6 * u);
            ctx.fill();
            ctx.restore();
            ctx.fillStyle = '#F43F5E';
            ctx.fillRect(cx - 20 * u, syPos + 35 * u, 40 * u, 8 * u);
            drawOrganicStar(ctx, cx, syPos, 32 * u, Math.sin(t * 4.5) * 0.22, 1, 1, pal, STAR_OPT_SKATE, true);
          } else {
            // STARFISH CHEF
            const bg = ctx.createLinearGradient(0, 0, 0, sceneH);
            bg.addColorStop(0, '#0F172A');
            bg.addColorStop(1, '#1E293B');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, w, sceneH);
            const counter = ctx.createLinearGradient(0, sceneH * 0.78, 0, sceneH);
            counter.addColorStop(0, '#475569');
            counter.addColorStop(1, '#1E293B');
            ctx.fillStyle = counter;
            ctx.fillRect(0, sceneH * 0.78, w, sceneH * 0.22);
            drawOrganicStar(ctx, cx - 36 * u, cy + 6 * u + Math.sin(t * 3.8) * 2.5 * u, 32 * u, Math.sin(t * 2.8) * 0.08, 1, 1, pal, STAR_OPT_CHEF, true);
            const pt = Math.sin(t * 5.6) * 5 * u;
            ctx.fillStyle = '#94A3B8';
            ctx.fillRect(cx - 2 * u, cy + 20 * u + pt, 32 * u, 6 * u);
            ctx.fillStyle = '#1E293B';
            ctx.strokeStyle = '#E2E8F0';
            ctx.lineWidth = 1.6 * u;
            ctx.beginPath();
            ctx.roundRect(cx + 26 * u, cy + 16 * u + pt, 62 * u, 16 * u, 6 * u);
            ctx.fill();
            ctx.stroke();
            const h1 = Math.abs(Math.sin(t * 4.8)) * 46 * u;
            const h2 = Math.abs(Math.cos(t * 4.2)) * 38 * u;
            ctx.font = `bold ${Math.round(14 * u)}px sans-serif`;
            ctx.fillStyle = '#FBBF24';
            ctx.fillText('♪', cx + 44 * u, cy - h1);
            ctx.fillStyle = '#34D399';
            ctx.fillText('✦', cx + 68 * u, cy + 4 * u - h2);
          }

          // 2. Crisp 1:1 Weather Overlays (ZERO stretching!)
          if (wMode === 0) {
            ctx.fillStyle = 'rgba(241,245,249,0.92)';
            ctx.beginPath();
            ctx.arc(w - 58 * u, 28 * u, 10 * u, 0, Math.PI * 2);
            ctx.arc(w - 44 * u, 24 * u, 13 * u, 0, Math.PI * 2);
            ctx.arc(w - 30 * u, 28 * u, 9 * u, 0, Math.PI * 2);
            ctx.fill();
            for (let i = 0; i < 26; i++) {
              const fx = ((i * 53 + 13 + Math.sin(t * 1.6 + i) * 14) % 1000) * 0.001 * w;
              const fy = ((i * 37 + t * (26 + (i % 4) * 9)) % (sceneH - 6));
              const r = (1.5 + (i % 3) * 0.8) * u;
              ctx.fillStyle = i % 4 === 0 ? 'rgba(255,255,255,0.95)' : 'rgba(224,242,254,0.75)';
              ctx.beginPath();
              ctx.arc(fx, fy, r, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (wMode === 1) {
            ctx.fillStyle = '#94A3B8';
            ctx.beginPath();
            ctx.arc(w - 58 * u, 28 * u, 10 * u, 0, Math.PI * 2);
            ctx.arc(w - 44 * u, 24 * u, 13 * u, 0, Math.PI * 2);
            ctx.arc(w - 30 * u, 28 * u, 9 * u, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(103,232,249,0.7)';
            ctx.lineWidth = 1.3 * u;
            for (let i = 0; i < 26; i++) {
              const rx = (((i * 47 + 15) - t * 44) % 1000 + 1000) % 1000 * 0.001 * w;
              const ry = (i * 29 + t * 185) % (sceneH - 8);
              ctx.beginPath();
              ctx.moveTo(rx, ry);
              ctx.lineTo(rx - 4 * u, ry + 11 * u);
              ctx.stroke();
            }
          } else if (wMode === 2) {
            const sx = w - 42 * u;
            const sy = 28 * u;
            const sg = ctx.createRadialGradient(sx, sy, 6 * u, sx, sy, 32 * u);
            sg.addColorStop(0, '#FEF08A');
            sg.addColorStop(0.5, 'rgba(251,191,36,0.45)');
            sg.addColorStop(1, 'rgba(251,191,36,0)');
            ctx.fillStyle = sg;
            ctx.beginPath();
            ctx.arc(sx, sy, 32 * u, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FDE047';
            ctx.beginPath();
            ctx.arc(sx, sy, 10 * u, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.strokeStyle = 'rgba(165,243,252,0.7)';
            ctx.lineWidth = 1.5 * u;
            for (let i = 0; i < 4; i++) {
              const wx = ((t * (110 + i * 26) + i * 140) % (w + 90)) - 60;
              const wy = (26 + i * 38) * u;
              ctx.beginPath();
              ctx.moveTo(wx, wy);
              ctx.lineTo(wx + 34 * u, wy - 2 * u);
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(wx + 37 * u, wy - 6 * u, 4.5 * u, 0, Math.PI * 2);
              ctx.stroke();
            }
            for (let i = 0; i < 10; i++) {
              const lx = ((t * (88 + (i % 3) * 20) + i * 73) % (w + 20)) - 10;
              const ly = (24 + ((i * 31) % 130)) * u + Math.sin(t * 4.2 + i) * 7 * u;
              ctx.fillStyle = i & 1 ? 'rgba(52,211,153,0.9)' : 'rgba(251,146,60,0.9)';
              ctx.beginPath();
              ctx.ellipse(lx, ly, 4 * u, 2.2 * u, 0.35, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Subtle cinematic vignette on scene edges
          const vig = ctx.createRadialGradient(cx, cy, sceneH * 0.28, cx, cy, w * 0.65);
          vig.addColorStop(0, 'rgba(0,0,0,0)');
          vig.addColorStop(1, 'rgba(2,6,23,0.45)');
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, w, sceneH);

          // 3. Crisp Top Wordmark Badge
          ctx.fillStyle = 'rgba(6,11,22,0.78)';
          ctx.strokeStyle = 'rgba(34,211,238,0.65)';
          ctx.lineWidth = 1.2;
          const bw = 138 * u;
          const bh = 27 * u;
          ctx.beginPath();
          ctx.roundRect(cx - bw / 2, 9 * u, bw, bh, 6 * u);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#F8FAFC';
          ctx.font = `700 ${Math.max(13, Math.round(14 * u))}px ui-monospace, SFMono-Regular, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('STARFISH', cx, 9 * u + bh / 2 + 0.5);

          // 4. Clean Retina Footer Plate
          ctx.fillStyle = '#060B16';
          ctx.fillRect(0, sceneH, w, footerH);
          ctx.fillStyle = 'rgba(34,211,238,0.45)';
          ctx.fillRect(0, sceneH, w, 1);

          ctx.fillStyle = '#38BDF8';
          ctx.font = `700 ${Math.max(14, Math.round(15.5 * u))}px ui-monospace, SFMono-Regular, monospace`;
          ctx.fillText(`STARFISH  ·  ${STARFISH_MASCOT_TITLES[act]}`, cx, sceneH + footerH * 0.29);

          ctx.fillStyle = '#CBD5E1';
          ctx.font = `600 ${Math.max(11, Math.round(12 * u))}px ui-monospace, SFMono-Regular, monospace`;
          const foot2 = `${STARFISH_WEATHER_NAMES[wMode]}  ·  ${STARFISH_JINGLE_NAMES[jIdx]}  ·  ${presetName}`;
          ctx.fillText(foot2.slice(0, 44), cx, sceneH + footerH * 0.59);

          // Glowing Progress Bar
          const barW = Math.min(w - 48, 320 * u);
          const barX = cx - barW / 2;
          const barY = sceneH + footerH * 0.8;
          ctx.fillStyle = '#1E293B';
          ctx.beginPath();
          ctx.roundRect(barX, barY, barW, 4, 2);
          ctx.fill();
          if (prog > 0) {
            ctx.save();
            ctx.shadowColor = accent;
            ctx.shadowBlur = 10;
            const pg = ctx.createLinearGradient(barX, 0, barX + barW * prog, 0);
            pg.addColorStop(0, accent);
            pg.addColorStop(1, '#ECFEFF');
            ctx.fillStyle = pg;
            ctx.beginPath();
            ctx.roundRect(barX, barY, Math.max(4, barW * prog), 4, 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [bootStartMs, mascotIdx, weatherIdx, jingleIdx, presetName, accent]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
}

// Dancing mini starfish mascot (Hi-DPI crisp!)
function MiniStarfishCanvas({
  themeIdx,
  bpm,
  playing,
  isSeq,
  resPeak,
  drvPeak,
}: {
  themeIdx: number;
  bpm: number;
  playing: boolean;
  isSeq: boolean;
  resPeak: boolean;
  drvPeak: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const s = syncHiDpiCanvas(canvas);
        if (s) {
          const { ctx, w, h } = s;
          ctx.clearRect(0, 0, w, h);
          const bph = ((now / 1000) * (Math.max(40, bpm) / 60)) % 1;
          const beatIdx = Math.floor((now / 1000) * (Math.max(40, bpm) / 60));
          const idleBob = -Math.abs(Math.sin(bph * Math.PI)) * (playing ? 1.8 : 0.8);
          const idleSwivel = Math.sin(bph * Math.PI * 2) * (playing ? 0.14 : 0.06);
          const pulse = playing ? Math.exp(-bph * 5) * 0.09 : 0;
          const blinking = now % 3800 < 120;
          const eyeMood = drvPeak ? 2 : resPeak ? 1 : 0;
          const pal = STARFISH_THEME_PALS[Math.abs(themeIdx) % STARFISH_THEME_PALS.length];
          const rad = Math.min(w, h) * 0.39;
          if (isSeq) {
            ctx.fillStyle = '#0F172A';
            ctx.fillRect(w * 0.16, h * 0.78, w * 0.68, h * 0.18);
            ctx.fillStyle = bph < 0.2 ? '#FDE68A' : '#22D3EE';
            ctx.beginPath();
            ctx.ellipse(w * 0.5, h * 0.78, w * 0.3, h * 0.1, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          drawOrganicStar(
            ctx,
            w * 0.5,
            (isSeq ? h * 0.44 : h * 0.52) + idleBob,
            isSeq ? rad * 0.88 : rad,
            idleSwivel,
            1 + pulse,
            1 - pulse * 0.7,
            pal,
            isSeq ? STAR_OPT_DRUMMER : 0,
            playing && eyeMood === 0 && !blinking,
            blinking,
            isSeq && bph < 0.25,
            beatIdx & 1 ? 1 : -1,
            eyeMood
          );
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [themeIdx, bpm, playing, isSeq, resPeak, drvPeak]);

  return <canvas ref={canvasRef} className="w-[22px] h-[21px] shrink-0 block" />;
}

// 5x Upgraded Hi-DPI FX Icon Cards (FX 1/3 & FX 2/3) — luminous glass cards, zero stretch!
function FxIconCardsCanvas({
  subIdx,
  shimmer,
  cloud,
  delay,
  reverb,
  delayMix,
  feedback,
  spaceEra,
  satMode,
  fxEnabled,
  bpm,
}: {
  subIdx: number;
  shimmer: number;
  cloud: number;
  delay: number;
  reverb: number;
  delayMix: number;
  feedback: number;
  spaceEra: number;
  satMode: number;
  fxEnabled: boolean;
  bpm: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const s = syncHiDpiCanvas(canvas);
        if (s) {
          const { ctx, w, h } = s;
          ctx.clearRect(0, 0, w, h);
          const t = now * 0.001;
          const LBL_1 = ['SHIMMER', 'CLOUD', 'DELAY', 'REVERB'];
          const LBL_2 = ['DLY MIX', 'FEEDBACK', 'SPACE', 'DRIVE SAT'];
          const SPACE_SHORT = ['PLATE', 'HALL', 'COSMOS', 'ARENA', 'FREEZE'];
          const SAT_SHORT = ['SOFT', 'TUBE', 'HARD', 'OFF'];
          const sp = Math.abs(spaceEra) % 5;
          const sat = Math.abs(satMode) & 3;
          const delSec = Math.max(0.14, Math.min(0.85, (60 / Math.max(40, bpm)) * 0.5));

          const gap = 8;
          const pad = 2;
          const bw = (w - pad * 2 - gap * 3) / 4;
          const bh = h - 4;
          const by = 2;

          for (let i = 0; i < 4; i++) {
            const bx = pad + i * (bw + gap);
            const cx = bx + bw / 2;
            const cy = by + bh * 0.37;
            const col =
              i === 0 ? '#22D3EE' : i === 1 ? (subIdx ? '#FBBF24' : '#34D399') : i === 2 ? (subIdx ? '#34D399' : '#FBBF24') : '#FB923C';

            let norm = 0;
            let valTxt = '';
            let lbl = subIdx ? LBL_2[i] : LBL_1[i];
            if (subIdx === 0) {
              if (i === 0) {
                norm = shimmer / 100;
                valTxt = `${Math.round(shimmer)}%`;
              } else if (i === 1) {
                norm = cloud / 100;
                valTxt = `${Math.round(cloud)}%`;
              } else if (i === 2) {
                norm = Math.max(0, Math.min(1, delay / 100));
                valTxt = `${Math.round(delay)}%`;
              } else {
                norm = reverb / 100;
                valTxt = `${Math.round(reverb)}%`;
              }
            } else {
              if (i === 0) {
                norm = delayMix / 100;
                valTxt = `${Math.round(delayMix)}%`;
              } else if (i === 1) {
                norm = Math.max(0, Math.min(1, feedback / 95));
                valTxt = `${Math.round(feedback)}%`;
              } else if (i === 2) {
                norm = 0.2 + sp * 0.2;
                lbl = SPACE_SHORT[sp];
                valTxt = SPACE_ERA_NAMES[sp] || 'PLATE';
              } else {
                norm = sat === 3 ? 0 : sat === 0 ? 0.35 : sat === 1 ? 0.7 : 1;
                lbl = SAT_SHORT[sat];
                valTxt = SAT_NAMES[sat] || 'OFF';
              }
            }

            const active = fxEnabled && norm > 0.02;
            const ink = active ? col : '#475569';
            const dimInk = active ? `${col}55` : '#1E293B';

            // Layered dark glass card with ambient inner radial glow
            const cardGrad = ctx.createLinearGradient(0, by, 0, by + bh);
            cardGrad.addColorStop(0, '#0D1729');
            cardGrad.addColorStop(1, '#060C17');
            ctx.fillStyle = cardGrad;
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, bh, 5);
            ctx.fill();

            if (active) {
              const ig = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.min(bw, bh) * 0.55);
              ig.addColorStop(0, `${col}30`);
              ig.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = ig;
              ctx.beginPath();
              ctx.roundRect(bx, by, bw, bh, 5);
              ctx.fill();
            }

            ctx.strokeStyle = active ? `${col}77` : '#1E293B';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, bh, 5);
            ctx.stroke();

            // Glowing Vector Icon (true 1:1 uniform scale)
            const iconScale = Math.min(bw, bh * 0.62) / 34;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(iconScale, iconScale);
            ctx.lineWidth = 1.6;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            if (active) {
              ctx.shadowColor = col;
              ctx.shadowBlur = 10;
            }

            if (subIdx === 0) {
              if (i === 0) {
                const ly = active ? ((t * 4.5) % 6) * (0.4 + norm * 0.6) : 0;
                ctx.strokeStyle = dimInk;
                ctx.beginPath();
                ctx.moveTo(-11, 5);
                ctx.lineTo(11, 5);
                ctx.moveTo(0, 8);
                ctx.lineTo(0, -10);
                ctx.stroke();
                ctx.strokeStyle = ink;
                ctx.beginPath();
                ctx.moveTo(0, -3 - ly);
                ctx.lineTo(5, 2 - ly);
                ctx.lineTo(0, 7 - ly);
                ctx.lineTo(-5, 2 - ly);
                ctx.closePath();
                ctx.stroke();
                if (active) {
                  ctx.fillStyle = '#FFFFFF';
                  ctx.beginPath();
                  ctx.arc(-8, -5 - ((ly + 2) % 6), 1.3, 0, Math.PI * 2);
                  ctx.arc(7, -3 - ((ly + 4) % 6), 1.1, 0, Math.PI * 2);
                  ctx.fill();
                }
              } else if (i === 1) {
                const drift = active ? Math.sin(t * 1.4) * (1.4 + norm * 2.4) : 0;
                ctx.strokeStyle = dimInk;
                ctx.beginPath();
                ctx.arc(-6 + drift * 0.5, 2, 5.5, 0, Math.PI * 2);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(6 - drift * 0.5, 2, 5.5, 0, Math.PI * 2);
                ctx.stroke();
                ctx.strokeStyle = ink;
                ctx.beginPath();
                ctx.arc(0, -3, 7, Math.PI * 0.9, Math.PI * 2.1);
                ctx.stroke();
                if (active) {
                  ctx.fillStyle = '#FFFFFF';
                  ctx.beginPath();
                  ctx.arc(-8 + drift, -8, 1.2, 0, Math.PI * 2);
                  ctx.arc(8 - drift, -6, 1.2, 0, Math.PI * 2);
                  ctx.fill();
                }
              } else if (i === 2) {
                const ping = active ? 0.5 + 0.5 * Math.cos((t / delSec) * Math.PI) : 0;
                for (let k = 0; k < 3; k++) {
                  const ox = (k - 1) * 9;
                  const dr = k === 0 ? 5.5 : k === 1 ? 4.2 : 3;
                  ctx.strokeStyle = k === 0 ? ink : k === 1 ? (ping > 0.65 ? '#FFFFFF' : ink) : ping > 0.45 ? ink : dimInk;
                  ctx.beginPath();
                  ctx.moveTo(ox, -dr);
                  ctx.lineTo(ox + dr, 0);
                  ctx.lineTo(ox, dr);
                  ctx.lineTo(ox - dr, 0);
                  ctx.closePath();
                  ctx.stroke();
                }
              } else {
                const b = active ? 0.5 + 0.5 * Math.sin(t * 1.5) : 0;
                ctx.strokeStyle = dimInk;
                ctx.beginPath();
                ctx.arc(0, 0, 10 + b * 2, 0, Math.PI * 2);
                ctx.stroke();
                ctx.strokeStyle = ink;
                ctx.beginPath();
                ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
                ctx.stroke();
                if (active) {
                  const rise = (t * 5) % 8;
                  ctx.fillStyle = '#FBBF24';
                  ctx.beginPath();
                  ctx.arc(-6, -3 - (rise * 3) / 5, 1.2, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.fillStyle = '#22D3EE';
                  ctx.beginPath();
                  ctx.arc(5, -1 - (((rise + 4) % 8) * 3) / 5, 1.2, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.fillStyle = '#FFFFFF';
                  ctx.beginPath();
                  ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
                  ctx.fill();
                }
              }
            } else {
              if (i === 0) {
                const wetLen = 5 + norm * 17;
                const px = active && wetLen > 3 ? (t * 18) % wetLen : 0;
                ctx.strokeStyle = '#334155';
                ctx.beginPath();
                ctx.moveTo(-11, -5);
                ctx.lineTo(6, -5);
                ctx.stroke();
                ctx.fillStyle = dimInk;
                ctx.fillRect(-11, 1, 22, 3.5);
                ctx.fillStyle = ink;
                ctx.fillRect(-11, 1, wetLen, 3.5);
                if (active) {
                  ctx.fillStyle = '#FFFFFF';
                  ctx.fillRect(-11 + px, -0.5, 2.5, 6.5);
                }
              } else if (i === 1) {
                const pips = active ? 1 + Math.floor(norm * 2.6) : 0;
                ctx.strokeStyle = dimInk;
                ctx.beginPath();
                ctx.arc(0, 0, 9.5, 0.3, Math.PI + 0.1);
                ctx.stroke();
                ctx.strokeStyle = ink;
                ctx.beginPath();
                ctx.arc(0, 0, 9.5, Math.PI + 0.3, Math.PI * 2 + 0.1);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0, 0, 5, 0.8, Math.PI * 1.9);
                ctx.stroke();
                for (let k = 0; k < pips; k++) {
                  const ang = t * 1.8 - k * 1.3;
                  ctx.fillStyle = k === 0 ? '#FFFFFF' : ink;
                  ctx.beginPath();
                  ctx.arc(Math.cos(ang) * 9.5, Math.sin(ang) * 9.5, k === 0 ? 1.8 : 1.2, 0, Math.PI * 2);
                  ctx.fill();
                }
              } else if (i === 2) {
                if (sp === 0) {
                  const r = Math.sin(t * 2.2) * 2;
                  ctx.strokeStyle = dimInk;
                  ctx.strokeRect(-10, -6, 20, 12);
                  ctx.strokeStyle = ink;
                  ctx.beginPath();
                  ctx.moveTo(-7, r);
                  ctx.lineTo(7, -r);
                  ctx.stroke();
                } else if (sp === 1) {
                  ctx.strokeStyle = dimInk;
                  ctx.beginPath();
                  ctx.arc(0, 0, 10, Math.PI, Math.PI * 2);
                  ctx.moveTo(-10, 0);
                  ctx.lineTo(-10, 8);
                  ctx.moveTo(10, 0);
                  ctx.lineTo(10, 8);
                  ctx.stroke();
                  ctx.strokeStyle = ink;
                  ctx.beginPath();
                  ctx.arc(0, 1, 5.5, Math.PI, Math.PI * 2);
                  ctx.stroke();
                } else if (sp === 2) {
                  const rot = t * 1.2;
                  ctx.strokeStyle = dimInk;
                  ctx.beginPath();
                  ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
                  ctx.stroke();
                  ctx.strokeStyle = ink;
                  ctx.beginPath();
                  ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
                  ctx.stroke();
                  ctx.fillStyle = '#FFFFFF';
                  ctx.beginPath();
                  ctx.arc(Math.cos(rot) * 10, Math.sin(rot) * 4.5, 1.8, 0, Math.PI * 2);
                  ctx.fill();
                } else if (sp === 3) {
                  ctx.strokeStyle = dimInk;
                  ctx.beginPath();
                  ctx.arc(-5, 0, 10, -0.8, 0.8);
                  ctx.stroke();
                  ctx.strokeStyle = ink;
                  ctx.beginPath();
                  ctx.arc(-5, 0, 6, -0.8, 0.8);
                  ctx.stroke();
                  ctx.fillStyle = '#FFFFFF';
                  ctx.beginPath();
                  ctx.arc(-5, 0, 2, 0, Math.PI * 2);
                  ctx.fill();
                } else {
                  ctx.strokeStyle = ink;
                  ctx.beginPath();
                  ctx.moveTo(-9, 0);
                  ctx.lineTo(9, 0);
                  ctx.moveTo(0, -9);
                  ctx.lineTo(0, 9);
                  ctx.moveTo(-6.5, -6.5);
                  ctx.lineTo(6.5, 6.5);
                  ctx.moveTo(-6.5, 6.5);
                  ctx.lineTo(6.5, -6.5);
                  ctx.stroke();
                  ctx.fillStyle = '#FFFFFF';
                  ctx.beginPath();
                  ctx.arc(0, 0, 2, 0, Math.PI * 2);
                  ctx.fill();
                }
              } else {
                const sway = sat !== 3 && active ? Math.sin(t * 2.8) * 1.4 : 0;
                if (sat === 3) {
                  ctx.strokeStyle = '#334155';
                  ctx.beginPath();
                  ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
                  ctx.stroke();
                  ctx.fillStyle = '#64748B';
                  ctx.beginPath();
                  ctx.arc(0, 0, 1.6, 0, Math.PI * 2);
                  ctx.fill();
                } else {
                  const fh = sat === 0 ? 12 : sat === 1 ? 15 : 18;
                  ctx.strokeStyle = ink;
                  ctx.beginPath();
                  ctx.moveTo(0, 8);
                  ctx.quadraticCurveTo(-8.5, 4, sway, 8 - fh);
                  ctx.quadraticCurveTo(8.5, 4, 0, 8);
                  ctx.stroke();
                  if (sat === 1 || sat === 2) {
                    ctx.fillStyle = '#FFFFFF';
                    ctx.beginPath();
                    ctx.arc(sway * 0.5, 3, 2, 0, Math.PI * 2);
                    ctx.fill();
                  }
                  if (sat === 2) {
                    ctx.fillStyle = '#FBBF24';
                    ctx.beginPath();
                    ctx.arc(-6, -2, 1.4, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = '#FFFFFF';
                    ctx.beginPath();
                    ctx.arc(6, -4, 1.4, 0, Math.PI * 2);
                    ctx.fill();
                  }
                }
              }
            }
            ctx.restore();

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = `700 ${Math.max(10, Math.min(13, Math.round(bw * 0.12)))}px ui-monospace, SFMono-Regular, monospace`;
            ctx.fillStyle = active ? '#E2E8F0' : '#64748B';
            ctx.fillText(lbl, cx, by + bh * 0.70);

            ctx.font = `700 ${Math.max(11, Math.min(15, Math.round(bw * 0.145)))}px ui-monospace, SFMono-Regular, monospace`;
            ctx.fillStyle = active ? col : '#475569';
            ctx.fillText(valTxt, cx, by + bh * 0.84);

            // Gradient level bar
            const mx = bx + 10;
            const mw = bw - 20;
            const my = by + bh - 8;
            ctx.fillStyle = '#1E293B';
            ctx.beginPath();
            ctx.roundRect(mx, my, mw, 3.5, 2);
            ctx.fill();
            if (active && norm > 0.01) {
              ctx.save();
              ctx.shadowColor = col;
              ctx.shadowBlur = 6;
              ctx.fillStyle = col;
              ctx.beginPath();
              ctx.roundRect(mx, my, Math.max(3, mw * Math.min(1, norm)), 3.5, 2);
              ctx.fill();
              ctx.restore();
            }
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [subIdx, shimmer, cloud, delay, reverb, delayMix, feedback, spaceEra, satMode, fxEnabled, bpm]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
}

// 5x Upgraded Hi-DPI EDIT 1/3 (OSC & UNI): layered ghost unison traces + glowing oscilloscope + pan fan
function EditOscUniCanvas({
  oscWave,
  osc2Semi,
  oscBal,
  pulseWidth,
  spread,
  unison,
  accent,
}: {
  oscWave: number;
  osc2Semi: number;
  oscBal: number;
  pulseWidth: number;
  spread: number;
  unison: number;
  accent: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const s = syncHiDpiCanvas(canvas);
        if (s) {
          const { ctx, w, h } = s;
          ctx.clearRect(0, 0, w, h);
          const om = Math.abs(oscWave) % 6;
          const uni = Math.max(1, Math.min(5, Math.round(unison)));
          const bal = Math.max(0, Math.min(1, oscBal / 100));
          const pwF = Math.max(0.08, Math.min(0.92, pulseWidth / 100));
          const spr = Math.max(0, Math.min(1, spread / 100));
          const detRatio = Math.max(0.25, 1 + osc2Semi * 0.0416667);
          const tph = now * 0.0011;

          const waveW = Math.round(w * 0.65);
          const topY = 18;
          const boxH = h - topY - 4;
          const midY = topY + boxH * 0.5;
          const amp = boxH * 0.36;

          const evalOsc = (uRaw: number, extraDet: number) => {
            const u = uRaw * extraDet;
            const u1 = u - Math.floor(u);
            const u2s = u * detRatio;
            const u2 = u2s - Math.floor(u2s);
            let w1: number;
            if (om === 2) w1 = u1 < pwF ? 1 : -1;
            else if (om === 3) w1 = u1 < 0.25 ? u1 * 4 : u1 < 0.75 ? 2 - u1 * 4 : u1 * 4 - 4;
            else if (om === 5)
              w1 =
                Math.sin(u * Math.PI * 2) * (1 - pwF * 0.45) +
                Math.sin(u * Math.PI * 2 * (2 + pwF * 3)) * pwF * 0.65;
            else if (om === 4) {
              const syncU = (u1 * (1 + spr * 1.6)) % 1;
              w1 = 2 * syncU - 1;
            } else if (om === 0)
              w1 =
                (2 * u1 - 1) * 0.65 +
                (2 * (u * (1 + spr * 0.08) - Math.floor(u * (1 + spr * 0.08))) - 1) * 0.35;
            else w1 = 2 * u1 - 1;
            const w2 = 2 * u2 - 1;
            return Math.max(-1, Math.min(1, w1 * (1 - bal) + w2 * bal));
          };

          // Header row
          ctx.font = '700 12px ui-monospace, SFMono-Regular, monospace';
          ctx.fillStyle = accent;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${OSC_WAVE_NAMES[om]}  ·  OSC2 ${osc2Semi >= 0 ? '+' : ''}${osc2Semi}st`, 6, 9);

          // Graticule frame
          const bgGrad = ctx.createLinearGradient(0, topY, 0, topY + boxH);
          bgGrad.addColorStop(0, '#091426');
          bgGrad.addColorStop(1, '#040B16');
          ctx.fillStyle = bgGrad;
          ctx.beginPath();
          ctx.roundRect(4, topY, waveW, boxH, 4);
          ctx.fill();
          ctx.strokeStyle = 'rgba(244,114,182,0.22)';
          ctx.lineWidth = 1;
          ctx.stroke();

          // Subtle grid lines
          ctx.strokeStyle = 'rgba(148,163,184,0.1)';
          ctx.beginPath();
          for (let g = 1; g < 4; g++) {
            const gx = 4 + (waveW * g) / 4;
            ctx.moveTo(gx, topY);
            ctx.lineTo(gx, topY + boxH);
          }
          ctx.moveTo(4, midY);
          ctx.lineTo(4 + waveW, midY);
          ctx.stroke();

          const segs = 140;
          // Ghost unison harmonic layers behind the main waveform!
          if (uni > 1) {
            for (let v = 0; v < uni; v++) {
              const off = (v / (uni - 1) - 0.5) * 2;
              if (Math.abs(off) < 0.05) continue;
              ctx.strokeStyle = v % 2 === 0 ? 'rgba(56,189,248,0.28)' : 'rgba(251,191,36,0.26)';
              ctx.lineWidth = 1.1;
              ctx.beginPath();
              for (let i = 0; i <= segs; i++) {
                const u = (i / segs) * 2 + tph * 0.28 + off * spr * 0.09;
                const val = evalOsc(u, 1 + off * spr * 0.03);
                const x = 8 + (i / segs) * (waveW - 8);
                const y = midY - val * amp * (1 - Math.abs(off) * 0.14);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();
            }
          }

          // Area fill under main waveform
          const fillGrad = ctx.createLinearGradient(0, midY - amp, 0, midY + amp);
          fillGrad.addColorStop(0, `${accent}42`);
          fillGrad.addColorStop(0.5, `${accent}08`);
          fillGrad.addColorStop(1, 'rgba(34,211,238,0.28)');
          ctx.beginPath();
          for (let i = 0; i <= segs; i++) {
            const u = (i / segs) * 2 + tph * 0.28;
            const x = 8 + (i / segs) * (waveW - 8);
            const y = midY - evalOsc(u, 1) * amp;
            if (i === 0) ctx.moveTo(x, midY);
            ctx.lineTo(x, y);
          }
          ctx.lineTo(waveW, midY);
          ctx.closePath();
          ctx.fillStyle = fillGrad;
          ctx.fill();

          // Dual-pass phosphor main trace
          ctx.save();
          ctx.shadowColor = accent;
          ctx.shadowBlur = 10;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 2.4;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          for (let i = 0; i <= segs; i++) {
            const u = (i / segs) * 2 + tph * 0.28;
            const x = 8 + (i / segs) * (waveW - 8);
            const y = midY - evalOsc(u, 1) * amp;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.restore();

          // Thin hot white center filament
          ctx.strokeStyle = 'rgba(255,255,255,0.65)';
          ctx.lineWidth = 0.8;
          ctx.stroke();

          // Right panel: Sleek Unison Voice Fan
          const ux0 = waveW + 12;
          const uw = w - ux0 - 4;
          ctx.fillStyle = '#94A3B8';
          ctx.font = '700 12px ui-monospace, SFMono-Regular, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`UNISON ${uni}V`, ux0 + uw / 2, 9);

          ctx.fillStyle = bgGrad;
          ctx.beginPath();
          ctx.roundRect(ux0, topY, uw, boxH, 4);
          ctx.fill();
          ctx.strokeStyle = 'rgba(56,189,248,0.22)';
          ctx.lineWidth = 1;
          ctx.stroke();

          const midUx = ux0 + uw / 2;
          const maxBarH = boxH - 22;
          for (let i = 0; i < uni; i++) {
            const off = uni > 1 ? (i / (uni - 1) - 0.5) * 2 : 0;
            const isCenter = i === Math.floor(uni / 2);
            const vx = midUx + off * (8 + spr * (uw * 0.34));
            const pulse = 0.92 + 0.08 * Math.sin(tph * 3 + i * 1.4);
            const vh = maxBarH * (1 - Math.abs(off) * 0.36) * pulse;
            const bc = isCenter ? accent : '#38BDF8';
            ctx.save();
            ctx.shadowColor = bc;
            ctx.shadowBlur = isCenter ? 10 : 6;
            const bgV = ctx.createLinearGradient(0, topY + boxH - 8 - vh, 0, topY + boxH - 8);
            bgV.addColorStop(0, '#FFFFFF');
            bgV.addColorStop(0.25, bc);
            bgV.addColorStop(1, `${bc}30`);
            ctx.fillStyle = bgV;
            ctx.beginPath();
            ctx.roundRect(vx - 4, topY + boxH - 8 - vh, 8, vh, 3);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [oscWave, osc2Semi, oscBal, pulseWidth, spread, unison, accent]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
}

// 5x Upgraded Hi-DPI EDIT 2/3 (SUB & NOI): dual-layer glowing Sub + Ring + Noise oscilloscope
function EditSubNoiCanvas({
  subWave,
  subLevel,
  noiseLevel,
  ringMod,
  accent,
}: {
  subWave: number;
  subLevel: number;
  noiseLevel: number;
  ringMod: number;
  accent: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const s = syncHiDpiCanvas(canvas);
        if (s) {
          const { ctx, w, h } = s;
          ctx.clearRect(0, 0, w, h);
          const sw = Math.abs(subWave) % 3;
          const subA = Math.max(0, Math.min(1, subLevel / 100));
          const noiA = Math.max(0, Math.min(1, noiseLevel / 100));
          const rngA = Math.max(0, Math.min(1, ringMod / 100));
          const topY = 18;
          const boxH = h - topY - 4;
          const midY = topY + boxH * 0.5;
          const amp = boxH * 0.36;

          ctx.font = '700 12px ui-monospace, SFMono-Regular, monospace';
          ctx.fillStyle = accent;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(`SUB: ${SUB_WAVE_NAMES[sw]}  ·  NOI: ${Math.round(noiseLevel)}%  ·  RNG: ${Math.round(ringMod)}%`, 6, 9);

          const bgGrad = ctx.createLinearGradient(0, topY, 0, topY + boxH);
          bgGrad.addColorStop(0, '#091426');
          bgGrad.addColorStop(1, '#040B16');
          ctx.fillStyle = bgGrad;
          ctx.beginPath();
          ctx.roundRect(4, topY, w - 8, boxH, 4);
          ctx.fill();
          ctx.strokeStyle = 'rgba(244,114,182,0.22)';
          ctx.stroke();

          ctx.strokeStyle = 'rgba(148,163,184,0.1)';
          ctx.beginPath();
          ctx.moveTo(4, midY);
          ctx.lineTo(w - 4, midY);
          ctx.stroke();

          const segs = 140;
          const stepT = Math.floor(now / 36);
          const traceCol = noiA > 0.45 ? '#FBBF24' : accent;

          // Subtle pure sub layer
          ctx.strokeStyle = 'rgba(56,189,248,0.32)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          for (let i = 0; i <= segs; i++) {
            const ph = (i / segs) * 2 + now * 0.00025;
            const cyc = ph - Math.floor(ph);
            const subW = (sw === 0 ? (cyc < 0.5 ? 1 : -1) : sw === 1 ? Math.sin(ph * Math.PI * 2) : 2 * cyc - 1) * subA;
            const x = 8 + (i / segs) * (w - 16);
            const y = midY - subW * amp;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          // Glowing composite waveform
          ctx.save();
          ctx.shadowColor = traceCol;
          ctx.shadowBlur = 10;
          ctx.strokeStyle = traceCol;
          ctx.lineWidth = 2.3;
          ctx.beginPath();
          for (let i = 0; i <= segs; i++) {
            const ph = (i / segs) * 2 + now * 0.00025;
            const cyc = ph - Math.floor(ph);
            let wv = (sw === 0 ? (cyc < 0.5 ? 1 : -1) : sw === 1 ? Math.sin(ph * Math.PI * 2) : 2 * cyc - 1) * subA;
            if (rngA > 0.01) {
              wv = wv * (1 - 0.5 * rngA) + Math.sin(ph * 2.5 * Math.PI * 2) * Math.sin(ph * Math.PI * 2) * rngA;
            }
            if (noiA > 0.02) {
              const nz = (((i * 73 + stepT) & 31) - 16) / 16;
              wv += nz * noiA * 0.55;
            }
            wv = Math.max(-1, Math.min(1, wv));
            const x = 8 + (i / segs) * (w - 16);
            const y = midY - wv * amp;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [subWave, subLevel, noiseLevel, ringMod, accent]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
}

// Hi-DPI Live Audio Oscilloscope + subtle FFT spectrum shimmer behind filter curves!
function LiveScopeCanvas({ color = '#22D3EE' }: { color?: string; height?: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const freqBuf = new Uint8Array(64);
    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const s = syncHiDpiCanvas(canvas);
        if (s) {
          const { ctx, w, h } = s;
          ctx.clearRect(0, 0, w, h);

          const analyser = maschineEngine.getAnalyser();
          if (analyser) {
            // Soft vertical FFT spectrum shimmer
            analyser.getByteFrequencyData(freqBuf);
            const bars = 32;
            const bw = w / bars;
            for (let i = 0; i < bars; i++) {
              const v = freqBuf[i] / 255;
              if (v < 0.03) continue;
              const bh = v * h * 0.72;
              const bg = ctx.createLinearGradient(0, h - bh, 0, h);
              bg.addColorStop(0, 'rgba(34,211,238,0.28)');
              bg.addColorStop(1, 'rgba(34,211,238,0)');
              ctx.fillStyle = bg;
              ctx.fillRect(i * bw + 1, h - bh, bw - 2, bh);
            }

            // Glowing phosphor oscilloscope waveform
            const buf = new Uint8Array(analyser.fftSize);
            analyser.getByteTimeDomainData(buf);
            const slice = w / buf.length;
            ctx.save();
            ctx.shadowColor = color;
            ctx.shadowBlur = 8;
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            for (let i = 0; i < buf.length; i++) {
              const v = (buf[i] - 128) / 128;
              const y = h / 2 + Math.max(-0.46, Math.min(0.46, v)) * h * 0.92;
              if (i === 0) ctx.moveTo(0, y);
              else ctx.lineTo(i * slice, y);
            }
            ctx.stroke();
            ctx.restore();
          } else {
            ctx.strokeStyle = `${color}55`;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(0, h / 2);
            ctx.lineTo(w, h / 2);
            ctx.stroke();
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [color]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
}

// Universal live audio-reactive Visual Kaleidoscope (Display B, morphed & randomised by K5–K8)
function VisualKaleidoscopeCanvas({
  morph,
  paletteIdx,
  spin,
  seed,
  lfoRate,
  lfoDepth,
  shimmer,
  playing,
  activeNoteCount,
}: {
  morph: number;
  paletteIdx: number;
  spin: number;
  seed: number;
  lfoRate: number;
  lfoDepth: number;
  shimmer: number;
  playing: boolean;
  activeNoteCount: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const angleRef = useRef(0);
  const lastRef = useRef<number | null>(null);
  const smoothBassRef = useRef(0);
  const smoothMidRef = useRef(0);
  const smoothHighRef = useRef(0);

  useEffect(() => {
    let raf = 0;
    const freqBuf = new Uint8Array(128);
    const waveBuf = new Uint8Array(128);

    // Deterministic seeded helper so each seed produces a unique geometric signature
    const seeded = (n: number) => {
      const x = Math.sin(seed * 127.1 + n * 311.7) * 43758.5453;
      return x - Math.floor(x);
    };

    const draw = (now: number) => {
      const dt = lastRef.current === null ? 0.016 : Math.min(0.05, (now - lastRef.current) / 1000);
      lastRef.current = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          const cx = w / 2;
          const cy = h / 2;
          const minR = Math.min(w, h) * 0.44;

          const pal =
            STARFISH_VIS_PALETTES[Math.max(0, Math.min(STARFISH_VIS_PALETTES.length - 1, Math.round(paletteIdx)))] ||
            STARFISH_VIS_PALETTES[0];
          const [c0, c1, c2, c3] = pal.colors;

          // Audio FFT reactivity (plus gentle LFO breathe when silent)
          let bass = 0;
          let mid = 0;
          let high = 0;
          const analyser = maschineEngine.getAnalyser();
          if (analyser) {
            analyser.getByteFrequencyData(freqBuf);
            analyser.getByteTimeDomainData(waveBuf);
            for (let i = 0; i < 10; i++) bass += freqBuf[i];
            for (let i = 10; i < 42; i++) mid += freqBuf[i];
            for (let i = 42; i < 96; i++) high += freqBuf[i];
            bass = bass / (10 * 255);
            mid = mid / (32 * 255);
            high = high / (54 * 255);
          }

          const idlePulse =
            0.16 +
            Math.sin(now * 0.001 * Math.max(0.5, Math.min(5, lfoRate || 1))) *
              (0.06 + (lfoDepth / 100) * 0.1) +
            (playing ? 0.08 : 0) +
            Math.min(0.22, activeNoteCount * 0.07);

          smoothBassRef.current += (Math.max(bass, idlePulse * 0.75) - smoothBassRef.current) * 0.22;
          smoothMidRef.current += (Math.max(mid, idlePulse * 0.55) - smoothMidRef.current) * 0.18;
          smoothHighRef.current += (Math.max(high, (shimmer / 100) * 0.22) - smoothHighRef.current) * 0.2;

          const bE = smoothBassRef.current;
          const mE = smoothMidRef.current;
          const hE = smoothHighRef.current;

          const morphN = Math.max(0, Math.min(1, morph / 100));
          const spinN = Math.max(0, Math.min(1, spin / 100));

          // Trail persistence: low SPIN = crisp geometry, high SPIN = hypnotic liquid tunnel
          const trailAlpha = 0.34 - spinN * 0.24;
          ctx.fillStyle = `rgba(3, 8, 17, ${trailAlpha.toFixed(3)})`;
          ctx.fillRect(0, 0, w, h);

          // Advance rotation
          const rotSpeed = 0.12 + spinN * 2.15 + bE * 0.9;
          const dir = seeded(1) > 0.35 ? 1 : -1;
          angleRef.current += dt * rotSpeed * dir;
          const aBase = angleRef.current;

          // Symmetry folds & seeded geometric ratios
          const baseFolds = 4 + Math.floor(morphN * 6) + Math.floor(seeded(2) * 3) * 2;
          const folds = Math.max(4, Math.min(14, baseFolds));
          const layers = 3;
          const harmA = 2 + Math.floor(seeded(3) * 4) + morphN * 2.5;
          const harmB = 1 + Math.floor(seeded(4) * 3) + (1 - morphN) * 2.2;
          const ringBias = 0.35 + seeded(5) * 0.45;
          const twist = (spinN * 0.8 + seeded(6) * 0.4) * (seeded(7) > 0.5 ? 1 : -1);

          // Subtle radial ambient glow behind center core
          const glowR = minR * (0.52 + bE * 0.65);
          const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, glowR);
          grad.addColorStop(0, `${c3}55`);
          grad.addColorStop(0.42, `${c0}24`);
          grad.addColorStop(1, 'rgba(3,8,17,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
          ctx.fill();

          ctx.save();
          ctx.translate(cx, cy);
          ctx.globalCompositeOperation = 'lighter';

          for (let layer = 0; layer < layers; layer++) {
            const lNorm = (layer + 1) / layers;
            const col = layer === 0 ? c0 : layer === 1 ? c1 : c2;
            const layerRot = aBase * (layer % 2 === 0 ? 1 : -0.75) + layer * twist;
            const radiusScale = minR * (0.36 + lNorm * 0.58 + bE * 0.28);

            for (let f = 0; f < folds; f++) {
              const foldAngle = (f / folds) * Math.PI * 2 + layerRot;
              ctx.save();
              ctx.rotate(foldAngle);
              if (f % 2 === 1) ctx.scale(1, -1);

              // Primary symmetric harmonic petal curve
              ctx.beginPath();
              const segs = 28;
              for (let i = 0; i <= segs; i++) {
                const t = i / segs;
                const theta = t * (Math.PI / folds) * (1.85 + morphN * 1.15);
                const wave = Math.sin(theta * harmA + aBase * (1 + layer * 0.35));
                const wave2 = Math.cos(theta * harmB - aBase * 0.9);
                const r =
                  radiusScale *
                  (ringBias * 0.45 +
                    (1 - morphN * 0.35) * Math.abs(wave) * (0.55 + mE * 0.5) +
                    morphN * wave2 * 0.28 +
                    (i % 2 === 0 ? hE * 0.14 : 0));
                const x = Math.cos(theta) * Math.max(4, r);
                const y = Math.sin(theta) * Math.max(4, r);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.strokeStyle = col;
              ctx.globalAlpha = 0.28 + lNorm * 0.4 + hE * 0.25;
              ctx.lineWidth = 1.2 + (layer === 2 ? 0.8 : 0) + bE * 1.4;
              ctx.stroke();

              // Crisp starlight node on outer layer tips
              if (layer === 2 || seeded(8) > 0.45) {
                const tipR = radiusScale * (0.72 + Math.sin(aBase * 2 + f) * 0.18 + hE * 0.2);
                const tipA = (Math.PI / folds) * (0.7 + morphN * 0.6);
                ctx.beginPath();
                ctx.arc(Math.cos(tipA) * tipR, Math.sin(tipA) * tipR, 1.4 + bE * 2.8, 0, Math.PI * 2);
                ctx.fillStyle = c3;
                ctx.globalAlpha = 0.55 + hE * 0.4;
                ctx.fill();
              }
              ctx.restore();
            }
          }

          // Pulsing geometric core mandala
          const corePts = folds;
          const coreR = Math.max(6, minR * (0.11 + bE * 0.22));
          ctx.beginPath();
          for (let i = 0; i <= corePts; i++) {
            const ang = (i / corePts) * Math.PI * 2 - aBase * 1.6;
            const r = coreR * (i % 2 === 0 ? 1.15 + morphN * 0.3 : 0.65);
            const x = Math.cos(ang) * r;
            const y = Math.sin(ang) * r;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.strokeStyle = c3;
          ctx.globalAlpha = 0.85;
          ctx.lineWidth = 1.6;
          ctx.stroke();

          ctx.restore();
        }
      }
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [morph, paletteIdx, spin, seed, lfoRate, lfoDepth, shimmer, playing, activeNoteCount]);

  return <canvas ref={canvasRef} width={384} height={192} className="w-full h-full block bg-[#030811]" />;
}

// Smooth, unclipped, seamless LFO waveform with animated live phase dot
function SmoothLfoCanvas({
  wave,
  depth,
  rate,
  enabled,
  isSecondary = false,
}: {
  wave: number;
  depth: number;
  rate: number;
  enabled: boolean;
  isSecondary?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(0);
  const lastRef = useRef<number | null>(null);

  useEffect(() => {
    let raf = 0;
    const sampleWave = (p: number) => {
      const phase = ((p % 1) + 1) % 1;
      if (wave === 0) return Math.sin(phase * Math.PI * 2);
      if (wave === 1) return 1 - 4 * Math.abs(phase - 0.5);
      if (wave === 2) return phase < 0.5 ? 0.92 : -0.92;
      if (wave === 3) return 1 - 2 * phase;
      // Stepped S&H (deterministic per 8th bucket so no random jitter flicker)
      const step = Math.floor(phase * 8);
      return Math.sin(step * 2.17 + 0.5);
    };

    const draw = (now: number) => {
      const dt = lastRef.current === null ? 0 : Math.min(0.05, (now - lastRef.current) / 1000);
      lastRef.current = now;
      if (enabled) {
        // Clamp visual traversal speed so 20Hz still looks silky smooth instead of strobing
        const visualHz = Math.min(3.5, Math.max(0.15, rate * (isSecondary ? 0.42 : 0.32)));
        phaseRef.current = (phaseRef.current + dt * visualHz) % 1;
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const s = syncHiDpiCanvas(canvas);
        if (s) {
          const { ctx, w, h } = s;
          const bg = ctx.createLinearGradient(0, 0, 0, h);
          bg.addColorStop(0, '#091426');
          bg.addColorStop(1, '#040B16');
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, w, h);

          // Subtle graticule
          ctx.strokeStyle = 'rgba(148,163,184,0.12)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, h / 2);
          ctx.lineTo(w, h / 2);
          for (let g = 1; g < 4; g++) {
            ctx.moveTo((w * g) / 4, 0);
            ctx.lineTo((w * g) / 4, h);
          }
          ctx.stroke();

          const padY = Math.max(8, h * 0.14);
          const amp = (h / 2 - padY) * Math.max(0.12, Math.min(1, depth / 100));
          const cycles = 2;
          const strokeCol = isSecondary ? '#FBBF24' : '#22D3EE';
          const fillGrad = ctx.createLinearGradient(0, h / 2 - amp, 0, h / 2 + amp);
          fillGrad.addColorStop(0, isSecondary ? 'rgba(251,191,36,0.28)' : 'rgba(34,211,238,0.28)');
          fillGrad.addColorStop(1, 'rgba(0,0,0,0)');

          ctx.beginPath();
          for (let i = 0; i <= 240; i++) {
            const t = i / 240;
            const x = t * w;
            const y = h / 2 - sampleWave(t * cycles) * amp;
            if (i === 0) ctx.moveTo(x, h / 2);
            ctx.lineTo(x, y);
          }
          ctx.lineTo(w, h / 2);
          ctx.closePath();
          ctx.fillStyle = fillGrad;
          ctx.fill();

          ctx.save();
          if (enabled) {
            ctx.shadowColor = strokeCol;
            ctx.shadowBlur = 10;
          }
          ctx.beginPath();
          for (let i = 0; i <= 240; i++) {
            const t = i / 240;
            const x = t * w;
            const y = h / 2 - sampleWave(t * cycles) * amp;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = enabled ? strokeCol : '#475569';
          ctx.lineWidth = 2.4;
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();

          // Live traveling phase dot + luminous vertical cursor
          const dotX = phaseRef.current * w;
          const dotY = h / 2 - sampleWave(phaseRef.current * cycles) * amp;
          ctx.strokeStyle = enabled ? `${strokeCol}55` : 'rgba(100,116,139,0.2)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(dotX, 4);
          ctx.lineTo(dotX, h - 4);
          ctx.stroke();

          ctx.save();
          if (enabled) {
            ctx.shadowColor = strokeCol;
            ctx.shadowBlur = 10;
          }
          ctx.beginPath();
          ctx.arc(dotX, dotY, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = enabled ? '#FFFFFF' : '#64748B';
          ctx.fill();
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [wave, depth, rate, enabled, isSecondary]);

  return <canvas ref={canvasRef} className="w-full h-full block rounded-[4px]" />;
}

// Hi-DPI animated multi-tap delay echo decay comb for DLY & SAT
function DelayTapCanvas({
  delayPct,
  feedbackPct,
  satEnabled,
}: {
  delayPct: number;
  feedbackPct: number;
  satEnabled: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startRef = useRef(performance.now());

  useEffect(() => {
    let raf = 0;
    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const s = syncHiDpiCanvas(canvas);
        if (s) {
          const { ctx, w, h } = s;
          ctx.fillStyle = '#040C16';
          ctx.fillRect(0, 0, w, h);

          const baseLine = h - 10;
          ctx.strokeStyle = '#12304A';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(8, baseLine);
          ctx.lineTo(w - 8, baseLine);
          ctx.stroke();

          const fb = Math.max(0.08, Math.min(0.92, feedbackPct / 100));
          const mix = Math.max(0.1, delayPct / 100);
          const spacing = 18 + (delayPct / 100) * 34;
          const elapsed = (now - startRef.current) / 1000;
          const pulsePos = (elapsed * (1.2 - (delayPct / 100) * 0.5)) % 1;

          for (let tap = 0; tap < 10; tap++) {
            const x = 18 + tap * spacing;
            if (x > w - 12) break;
            const decay = tap === 0 ? 1 : Math.pow(fb, tap) * (0.4 + mix * 0.6);
            const barH = Math.max(4, decay * (h - 24));
            const pulseHit = Math.abs(pulsePos - tap / 8) < 0.09 ? 1.18 : 1;
            const finalH = Math.min(h - 14, barH * pulseHit);
            const c = tap === 0 ? '#ECFEFF' : satEnabled ? '#FB923C' : '#FBBF24';
            ctx.save();
            ctx.shadowColor = c;
            ctx.shadowBlur = pulseHit > 1 ? 10 : 4;
            ctx.fillStyle = c;
            ctx.globalAlpha = tap === 0 ? 1 : Math.max(0.28, decay);
            ctx.beginPath();
            ctx.roundRect(x - 3.5, baseLine - finalH, 7, finalH, 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [delayPct, feedbackPct, satEnabled]);

  return <canvas ref={canvasRef} className="w-full h-full block rounded-[4px]" />;
}

// 5x Upgraded Hi-DPI Dual Filter Response Curve (true log Hz grid, LP/BP/HP/NOTCH physics, phosphor glow, ZERO text stretching!)
function DualFilterCurve({
  f1Cutoff,
  f1Res,
  f2Cutoff,
  f2Res,
  route,
  envAmt = 0,
  showMod = false,
  f1Type = 0,
  f2Type = 0,
}: {
  f1Cutoff: number;
  f1Res: number;
  f2Cutoff: number;
  f2Res: number;
  route: number;
  envAmt?: number;
  showMod?: boolean;
  f1Type?: number;
  f2Type?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const render = () => {
      const s = syncHiDpiCanvas(canvas);
      if (!s) return;
      const { ctx, w, h } = s;
      ctx.clearRect(0, 0, w, h);

      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#091426');
      bg.addColorStop(1, '#040B16');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const padL = 8;
      const padR = 8;
      const padT = 26;
      const padB = 18;
      const plotW = Math.max(10, w - padL - padR);
      const plotH = Math.max(10, h - padT - padB);
      const baseZeroY = padT + plotH * 0.42;

      const hzToX = (hz: number) => {
        const norm = Math.log(Math.max(40, Math.min(12500, hz)) / 40) / Math.log(12500 / 40);
        return padL + norm * plotW;
      };
      const xToHz = (x: number) => {
        const norm = Math.max(0, Math.min(1, (x - padL) / plotW));
        return 40 * Math.pow(12500 / 40, norm);
      };

      // Log frequency grid lines & ticks
      const freqs = [100, 250, 500, 1000, 2500, 5000, 10000];
      ctx.strokeStyle = 'rgba(148,163,184,0.11)';
      ctx.lineWidth = 1;
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = 'rgba(148,163,184,0.55)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const f of freqs) {
        const fx = hzToX(f);
        ctx.beginPath();
        ctx.moveTo(fx, padT);
        ctx.lineTo(fx, padT + plotH);
        ctx.stroke();
        if (w >= 260) {
          ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, fx, padT + plotH + 2);
        }
      }
      // Horizontal dB hairlines
      ctx.strokeStyle = 'rgba(148,163,184,0.09)';
      ctx.beginPath();
      ctx.moveTo(padL, baseZeroY);
      ctx.lineTo(padL + plotW, baseZeroY);
      ctx.moveTo(padL, padT + plotH * 0.72);
      ctx.lineTo(padL + plotW, padT + plotH * 0.72);
      ctx.stroke();

      // Real analog-style biquad magnitude curve (in normalized dB -> Y)
      const fltGainDb = (freq: number, fc: number, res: number, fType: number) => {
        const r = Math.max(0.05, Math.min(20, freq / Math.max(40, fc)));
        const logR = Math.log2(r);
        const q = 0.7 + (res / 100) * 6.5;
        let db = 0;
        if (fType === 0) {
          // Lowpass
          const lp = 1 / Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(r / q, 2));
          db = 20 * Math.log10(Math.max(0.04, lp));
        } else if (fType === 2) {
          // Highpass
          const hp = (r * r) / Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(r / q, 2));
          db = 20 * Math.log10(Math.max(0.04, hp));
        } else if (fType === 1) {
          // Bandpass
          const bp = (r / q) / Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(r / q, 2));
          db = 20 * Math.log10(Math.max(0.04, bp)) + 2 + (res / 100) * 8;
        } else {
          // Notch
          const num = Math.abs(1 - r * r);
          const den = Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(r / q, 2));
          db = 20 * Math.log10(Math.max(0.08, num / den));
        }
        return Math.max(-28, Math.min(16, db + (Math.abs(logR) < 0.01 ? 0 : 0)));
      };

      const dbToY = (db: number) => {
        const norm = (16 - db) / 44; // +16dB at top, -28dB at bottom
        return padT + Math.max(0, Math.min(1, norm)) * plotH;
      };

      const drawCurve = (fc: number, res: number, fType: number, col: string, fillAlpha: string, dashed: boolean) => {
        const steps = 160;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const x = padL + (i / steps) * plotW;
          const y = dbToY(fltGainDb(xToHz(x), fc, res, fType));
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        if (fillAlpha) {
          ctx.save();
          ctx.lineTo(padL + plotW, padT + plotH);
          ctx.lineTo(padL, padT + plotH);
          ctx.closePath();
          const fg = ctx.createLinearGradient(0, padT, 0, padT + plotH);
          fg.addColorStop(0, fillAlpha);
          fg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = fg;
          ctx.fill();
          ctx.restore();
        }
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const x = padL + (i / steps) * plotW;
          const y = dbToY(fltGainDb(xToHz(x), fc, res, fType));
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        if (dashed) ctx.setLineDash([5, 3]);
        ctx.strokeStyle = col;
        ctx.lineWidth = dashed ? 1.8 : 2.5;
        ctx.shadowColor = col;
        ctx.shadowBlur = dashed ? 4 : 10;
        ctx.stroke();
        ctx.restore();

        // Glowing cutoff node
        const cx = hzToX(fc);
        const cy = dbToY(fltGainDb(fc, fc, res, fType));
        ctx.save();
        ctx.shadowColor = col;
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(cx, cy, dashed ? 3 : 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      };

      // Filter 2 (blue)
      drawCurve(f2Cutoff, f2Res, f2Type, '#38BDF8', 'rgba(56,189,248,0.16)', route === 1);

      // Optional envelope modulation ghost curve
      if (showMod && Math.abs(envAmt) > 2) {
        const modFc = Math.max(40, Math.min(12500, f1Cutoff * Math.pow(2, (envAmt / 100) * 3)));
        drawCurve(modFc, f1Res, f1Type, '#FBBF24', '', true);
      }

      // Filter 1 (vibrant cyan)
      drawCurve(f1Cutoff, f1Res, f1Type, '#22D3EE', 'rgba(34,211,238,0.28)', false);

      // Crisp top telemetry readout (ZERO overlap, ZERO stretch!)
      ctx.font = '700 11.5px ui-monospace, SFMono-Regular, monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#67E8F9';
      ctx.fillText(`F1 ${fmtHz(f1Cutoff)}Hz · Q${(0.5 + (f1Res / 100) * 11.5).toFixed(1)}`, padL + 2, 11);

      ctx.textAlign = 'right';
      ctx.fillStyle = showMod ? '#FDE68A' : '#7DD3FC';
      ctx.fillText(
        showMod
          ? `ENV ${envAmt >= 0 ? '+' : ''}${Math.round(envAmt)}%`
          : `F2 ${fmtHz(f2Cutoff)}Hz · ${FILTER_ROUTE_NAMES[route % 3]}`,
        w - padR - 2,
        11
      );
    };

    render();
    const ro = new ResizeObserver(render);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [f1Cutoff, f1Res, f2Cutoff, f2Res, route, envAmt, showMod, f1Type, f2Type]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
}

// 5x Upgraded Hi-DPI Dual Envelope Curve (smooth curved exponential ADSR + luminous stage nodes!)
function DualEnvCurve({
  attack,
  decay,
  sustain,
  release,
  fAttack,
  fDecay,
  fSustain,
  fRelease,
}: {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  fAttack: number;
  fDecay: number;
  fSustain: number;
  fRelease: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const render = () => {
      const s = syncHiDpiCanvas(canvas);
      if (!s) return;
      const { ctx, w, h } = s;
      ctx.clearRect(0, 0, w, h);

      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#091426');
      bg.addColorStop(1, '#040B16');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const padL = 10;
      const padR = 10;
      const padT = 24;
      const padB = 12;
      const plotW = Math.max(10, w - padL - padR);
      const plotH = Math.max(10, h - padT - padB);
      const botY = padT + plotH;

      // Subtle guide grid
      ctx.strokeStyle = 'rgba(148,163,184,0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, botY);
      ctx.lineTo(padL + plotW, botY);
      ctx.moveTo(padL, padT + plotH * 0.5);
      ctx.lineTo(padL + plotW, padT + plotH * 0.5);
      ctx.moveTo(padL, padT);
      ctx.lineTo(padL + plotW, padT);
      ctx.stroke();

      const drawEnv = (a: number, d: number, sus: number, r: number, col: string, fillAlpha: string, dashed: boolean) => {
        const aX = padL + 6 + (a / 100) * plotW * 0.22;
        const dX = aX + 8 + (d / 100) * plotW * 0.25;
        const sY = botY - (sus / 100) * plotH * 0.94;
        const sX = Math.max(dX + 18, padL + plotW * 0.72);
        const rX = Math.min(padL + plotW, sX + 8 + (r / 100) * plotW * 0.25);

        const trace = () => {
          ctx.moveTo(padL, botY);
          ctx.quadraticCurveTo(padL + (aX - padL) * 0.45, padT + plotH * 0.16, aX, padT);
          ctx.quadraticCurveTo(aX + (dX - aX) * 0.35, sY - (sY - padT) * 0.12, dX, sY);
          ctx.lineTo(sX, sY);
          ctx.quadraticCurveTo(sX + (rX - sX) * 0.35, botY - (botY - sY) * 0.25, rX, botY);
        };

        if (fillAlpha) {
          ctx.save();
          ctx.beginPath();
          trace();
          ctx.lineTo(padL, botY);
          ctx.closePath();
          const fg = ctx.createLinearGradient(0, padT, 0, botY);
          fg.addColorStop(0, fillAlpha);
          fg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = fg;
          ctx.fill();
          ctx.restore();
        }

        ctx.save();
        ctx.beginPath();
        trace();
        if (dashed) ctx.setLineDash([4, 3]);
        ctx.strokeStyle = col;
        ctx.lineWidth = dashed ? 1.8 : 2.5;
        ctx.shadowColor = col;
        ctx.shadowBlur = dashed ? 4 : 9;
        ctx.stroke();
        ctx.restore();

        if (!dashed) {
          for (const [nx, ny] of [[aX, padT], [dX, sY], [sX, sY]]) {
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(nx, ny, 2.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = col;
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }
        }
      };

      drawEnv(fAttack, fDecay, fSustain, fRelease, '#FBBF24', '', true);
      drawEnv(attack, decay, sustain, release, '#22D3EE', 'rgba(34,211,238,0.28)', false);

      ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#22D3EE';
      ctx.fillText('AMP ENV', padL, 11);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FBBF24';
      ctx.fillText('FILTER ENV', w - padR, 11);
    };

    render();
    const ro = new ResizeObserver(render);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [attack, decay, sustain, release, fAttack, fDecay, fSustain, fRelease]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
}

function ParamStrip({
  knobs,
  startNum,
  accent = '#22D3EE',
}: {
  knobs: StarfishKnobSpec[];
  startNum: number;
  accent?: string;
}) {
  return (
    <div
      className="grid grid-cols-2 grid-rows-2 grid-flow-col gap-1 border-t pt-1 shrink-0"
      style={{ borderColor: `${accent}55` }}
    >
      {knobs.map((k, idx) => {
        const pct =
          k.max > k.min ? Math.max(0, Math.min(100, ((k.value - k.min) / (k.max - k.min)) * 100)) : 0;
        return (
          <div
            key={`${startNum + idx}-${k.label}`}
            className="bg-[#061320] rounded-[2px] px-2 py-[4px] border"
            style={{ borderColor: `${accent}3A` }}
          >
            <div className="flex items-center justify-between gap-1.5 leading-none">
              <div className="flex items-center gap-1.5 min-w-0 text-[10.5px] font-mono">
                <span className="text-[#64748B] shrink-0 font-semibold">K{startNum + idx}</span>
                <span className="font-semibold truncate" style={{ color: accent }}>
                  {k.label}
                </span>
              </div>
              <span className="text-[13.5px] font-mono font-bold text-[#F8FAFC] shrink-0 tabular-nums">
                {k.valueText}
              </span>
            </div>
            <div className="h-[4px] bg-[#0F2740] rounded-full overflow-hidden mt-[4px]">
              <div
                className="h-full transition-all duration-75"
                style={{ width: `${pct}%`, backgroundColor: accent, boxShadow: `0 0 6px ${accent}AA` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TopButtonRow({
  buttons,
  activePage,
}: {
  buttons: StarfishPage[];
  activePage: StarfishPage;
}) {
  return (
    <div className="grid grid-cols-4 gap-1 shrink-0 mb-1">
      {buttons.map((b) => {
        const active = b === activePage;
        const c = STARFISH_PAGE_COLORS[b] || '#22D3EE';
        return (
          <div
            key={b}
            style={{
              backgroundColor: active ? c : '#071524',
              borderColor: active ? '#FFFFFF' : `${c}44`,
              color: active ? '#041016' : `${c}CC`,
              boxShadow: active ? `0 0 8px ${c}99` : undefined,
            }}
            className="text-center text-[10.5px] font-mono font-bold py-[4px] rounded-[2px] border leading-none transition-colors tracking-wide"
          >
            {b}
          </div>
        );
      })}
    </div>
  );
}

export const StarfishDisplay: React.FC<StarfishDisplayProps> = ({
  state,
  activeKeys = {},
  masterVolumePct = 15,
}) => {
  const [autoSceneIdx, setAutoSceneIdx] = useState(0);
  const allKnobs = getStarfishKnobSpecs(state);
  const leftKnobs = allKnobs.slice(0, 4);
  const showSeqGridOnRight = state.page === 'SEQ' && !state.browserOpen && state.drumAddonEnabled;
  const rightKnobs = showSeqGridOnRight ? allKnobs.slice(4, 8) : getStarfishVisualKnobSpecs(state);
  const { patch } = state;
  const activeBank = STARFISH_BANKS[state.bankIdx] || STARFISH_BANKS[0];
  const bankPresets = getPresetsForBank(activeBank.id, state.savedSlots);
  const activeEngine = STARFISH_ENGINES[patch.oscWave % 6] || STARFISH_ENGINES[0];

  const pageNames = STARFISH_PAGE_NAMES[state.page] || [state.page];
  const activeSubIdx = getActiveSubPageIdx(state);
  const hasMultipleSubPages = pageNames.length > 1;
  const nextSubIdx = getNextSubPageIdx(state.page, activeSubIdx);
  const rawVisPal = Math.max(0, Math.min(VIS_AUTO_SCENE_IDX, Math.round(state.visPalette ?? 0)));
  const isKitAuto = rawVisPal >= VIS_AUTO_SCENE_IDX;
  const visPalIdx = isKitAuto ? autoSceneIdx : rawVisPal;
  const visPalette = STARFISH_VIS_PALETTES[visPalIdx] || STARFISH_VIS_PALETTES[0];
  const visInt = Math.max(0, Math.min(100, Math.round(state.visMorph ?? 65)));
  const isIntAuto = visInt >= 100;
  const visHueNorm = Math.max(0, Math.min(100, Math.round(state.visSpin ?? 0)));
  const isHueAuto = visHueNorm >= 100;
  const visHueDeg = Math.round((Math.min(99, visHueNorm) / 99) * 360);
  const visChaos = Math.max(0, Math.min(100, Math.round(state.visSeed ?? 22)));
  const isChaosAuto = visChaos >= 100;
  const anyVisAuto = isKitAuto || isIntAuto || isHueAuto || isChaosAuto;

  const heldNotes = Object.keys(activeKeys)
    .filter((k) => activeKeys[Number(k)] > 0)
    .slice(0, 3)
    .map((k) => midiToNoteName(getWhiteKeyMidi(Number(k), state.octave)));

  const renderPageHeader = (pageKey: StarfishPage, subIdx: number, rightText?: React.ReactNode) => {
    const names = STARFISH_PAGE_NAMES[pageKey] || [pageKey];
    return (
      <div className="flex items-center justify-between text-[11.5px] font-mono text-[#7DD3FC] shrink-0 gap-1">
        <span className="font-bold text-[#ECFEFF] truncate">
          {names[subIdx] || pageKey} {names.length > 1 ? `(${subIdx + 1}/${names.length})` : ''}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {rightText}
          {names.length > 1 &&
            names.map((_, p) => (
              <span
                key={p}
                className={`px-1.5 py-[1.5px] rounded-[2px] text-[9.5px] font-bold ${
                  p === subIdx ? 'bg-[#22D3EE] text-[#04131A]' : 'bg-[#0C2236] text-[#64748B]'
                }`}
              >
                {p + 1}/{names.length}
              </span>
            ))}
        </div>
      </div>
    );
  };

  // Shared renderer for ANY (pageKey, subIdx) so Display A & Display B never drift
  const renderPageBody = (
    pageKey: StarfishPage,
    subIdx: number,
    _knobs: StarfishKnobSpec[],
    side: 'left' | 'right'
  ) => {
    switch (pageKey) {
      case 'BANK':
        if (side === 'right') {
          // Companion Patch Sound Card — never duplicate the bank grid!
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1">
              <div className="flex justify-between text-[11px] text-[#7DD3FC]">
                <span className="font-bold text-[#ECFEFF] truncate">{activeBank.id}:{state.presetIdx + 1} {patch.name}</span>
                <span className="text-[#FDE68A] shrink-0">{OSC_WAVE_NAMES[patch.oscWave]} · {patch.unison}V</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 flex-1 min-h-0">
                <div className="bg-[#06111C] border border-[#12304A] rounded-[2px] p-1">
                  <DualFilterCurve
                    f1Cutoff={patch.f1Cutoff}
                    f1Res={patch.f1Res}
                    f2Cutoff={patch.f2Cutoff}
                    f2Res={patch.f2Res}
                    route={patch.filterRoute}
                    envAmt={patch.filterEnvAmt}
                    f1Type={patch.f1Type ?? 0}
                    f2Type={patch.f2Type ?? 0}
                  />
                </div>
                <div className="bg-[#06111C] border border-[#12304A] rounded-[2px] p-1">
                  <DualEnvCurve
                    attack={patch.attack}
                    decay={patch.decay}
                    sustain={patch.sustain}
                    release={patch.release}
                    fAttack={patch.fAttack}
                    fDecay={patch.fDecay}
                    fSustain={patch.fSustain}
                    fRelease={patch.fRelease}
                  />
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1 text-[9.5px] text-center">
                <div className="bg-[#071422] border border-[#14304B] rounded-[1px] py-0.5 text-[#67E8F9]">SHM {Math.round(patch.shimmer)}%</div>
                <div className="bg-[#071422] border border-[#14304B] rounded-[1px] py-0.5 text-[#A5F3FC]">CLD {Math.round(patch.cloud)}%</div>
                <div className="bg-[#071422] border border-[#14304B] rounded-[1px] py-0.5 text-[#7DD3FC]">DLY {Math.round(patch.delay)}%</div>
                <div className="bg-[#071422] border border-[#14304B] rounded-[1px] py-0.5 text-[#BAE6FD]">REV {Math.round(patch.reverb)}%</div>
              </div>
            </div>
          );
        }
        return (
          <div className="h-full p-2 flex flex-col justify-between font-mono">
            <div className="flex justify-between text-[11.5px] text-[#7DD3FC]">
              <span>SELECT BANK (ROM A–I · USER X)</span>
              <span className="text-[#FDE68A]">4D CLICK · BROWSER</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5 flex-1 content-center py-1">
              {STARFISH_BANKS.map((bank, idx) => {
                const isCursor = idx === state.pendingBankIdx;
                const isLoaded = idx === state.bankIdx;
                return (
                  <div
                    key={bank.id}
                    className={`rounded-[2px] border p-1.5 flex flex-col justify-between ${
                      isCursor
                        ? 'bg-[#0E7490] border-white text-white shadow-[0_0_8px_rgba(34,211,238,0.45)]'
                        : isLoaded
                        ? 'bg-[#082F49] border-[#22D3EE] text-[#E0F2FE]'
                        : 'bg-[#07121E] border-[#152B42] text-[#94A3B8]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[13px] font-bold">
                      <span>{bank.id}</span>
                      {isLoaded && <span className="text-[9.5px] text-[#67E8F9]">●</span>}
                    </div>
                    <div className="text-[10.5px] truncate opacity-90">{bank.name}</div>
                  </div>
                );
              })}
            </div>
            <div className="text-[11px] text-[#94A3B8] flex justify-between">
              <span>ENGINE: {activeEngine}</span>
              <span className="text-[#67E8F9]">LOADED: {activeBank.id}</span>
            </div>
          </div>
        );

      case 'SEL':
        return (
          <div className="h-full p-2 flex flex-col">
            {renderPageHeader(
              'SEL',
              subIdx,
              <span className="text-[#FDE68A] mr-1">
                {subIdx === 1
                  ? `ENV ${Math.round(patch.filterEnvAmt)}%`
                  : `${FILTER_TYPE_NAMES[(patch.f1Type ?? 0) % 4]?.slice(0, 2)} · ${FILTER_ROUTE_NAMES[patch.filterRoute % 3]}`}
              </span>
            )}
            <div className="flex-1 min-h-0 mt-1">
              <DualFilterCurve
                f1Cutoff={patch.f1Cutoff}
                f1Res={patch.f1Res}
                f2Cutoff={patch.f2Cutoff}
                f2Res={patch.f2Res}
                route={patch.filterRoute}
                envAmt={patch.filterEnvAmt}
                f1Type={patch.f1Type ?? 0}
                f2Type={patch.f2Type ?? 0}
                showMod={subIdx === 1}
              />
            </div>
            <div className="flex justify-between text-[9.5px] font-mono text-[#94A3B8] pt-0.5">
              <span>
                F1 {FILTER_TYPE_NAMES[(patch.f1Type ?? 0) % 4]} · F2 {FILTER_TYPE_NAMES[(patch.f2Type ?? 0) % 4]}
              </span>
              <span className="text-[#67E8F9]">
                KF {Math.round(patch.fKeyfollow ?? 50)}% · VEL {Math.round(patch.velSens ?? 50)}%
              </span>
            </div>
          </div>
        );

      case 'PRESET': {
        if (side === 'right') {
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1">
              <div className="flex justify-between text-[11px] text-[#7DD3FC]">
                <span className="font-bold text-[#ECFEFF] truncate">{patch.name}</span>
                <span className="text-[#FDE68A] shrink-0">{FILTER_ROUTE_NAMES[patch.filterRoute % 3]}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 flex-1 min-h-0">
                <div className="bg-[#06111C] border border-[#12304A] rounded-[2px] p-1">
                  <DualFilterCurve
                    f1Cutoff={patch.f1Cutoff}
                    f1Res={patch.f1Res}
                    f2Cutoff={patch.f2Cutoff}
                    f2Res={patch.f2Res}
                    route={patch.filterRoute}
                    envAmt={patch.filterEnvAmt}
                    f1Type={patch.f1Type ?? 0}
                    f2Type={patch.f2Type ?? 0}
                    showMod
                  />
                </div>
                <div className="bg-[#06111C] border border-[#12304A] rounded-[2px] p-1">
                  <DualEnvCurve
                    attack={patch.attack}
                    decay={patch.decay}
                    sustain={patch.sustain}
                    release={patch.release}
                    fAttack={patch.fAttack}
                    fDecay={patch.fDecay}
                    fSustain={patch.fSustain}
                    fRelease={patch.fRelease}
                  />
                </div>
              </div>
              <div className="flex justify-between text-[9.5px] text-[#94A3B8]">
                <span>{OSC_WAVE_NAMES[patch.oscWave % 6]} · {patch.unison}V · DET {Math.round(patch.detune)}%</span>
                <span className="text-[#67E8F9]">CLICK 4D: BROWSE ALL</span>
              </div>
            </div>
          );
        }
        const winStart = Math.max(0, Math.min(Math.max(0, bankPresets.length - 4), state.presetIdx - 1));
        const visiblePresets = bankPresets.slice(winStart, winStart + 4);
        return (
          <div className="h-full p-2 flex flex-col justify-between font-mono">
            <div className="flex justify-between text-[11.5px] text-[#7DD3FC]">
              <span>
                BANK {activeBank.id} · {activeBank.name}
              </span>
              <span className="text-[#FDE68A]">{state.presetIdx + 1}/{bankPresets.length}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 flex-1 content-center py-1">
              {visiblePresets.map((p, i) => {
                const idx = winStart + i;
                const isLoaded = idx === state.presetIdx;
                return (
                  <div
                    key={`${activeBank.id}-${idx}-${p.name}`}
                    className={`rounded-[2px] border px-2 py-2 flex flex-col justify-between ${
                      isLoaded
                        ? 'bg-[#0E7490] border-white text-white shadow-[0_0_8px_rgba(34,211,238,0.4)]'
                        : 'bg-[#07121E] border-[#152B42] text-[#94A3B8]'
                    }`}
                  >
                    <div className="flex justify-between items-center text-[12px] font-bold">
                      <span className="truncate">
                        {activeBank.id}:{String(idx + 1).padStart(2, '0')} {p.name}
                      </span>
                      {isLoaded && <span className="text-[10.5px] text-[#ECFEFF] ml-1">ON</span>}
                    </div>
                    <div className="flex justify-between text-[10.5px] opacity-80 mt-0.5">
                      <span>{OSC_WAVE_NAMES[p.oscWave % 6]} · {p.unison}V</span>
                      <span>F1 {fmtHz(p.f1Cutoff)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="text-[11px] text-[#94A3B8] flex justify-between">
              <span>CLICK 4D: OPEN BROWSER ({bankPresets.length} PRESETS)</span>
              <span className="text-[#67E8F9]">&lt; LEFT: CANCEL</span>
            </div>
          </div>
        );
      }

      case 'FX': {
        if (subIdx === 2) {
          // FX 3/3: TRANCE GATE (exact 16-bar GATE_SHAPE_BARS from app/app.c)
          const gs = (patch.gateShape ?? 0) % 12;
          const gd = patch.gateDepth ?? 80;
          const sm = patch.gateSmooth ?? 25;
          const gr = (patch.gateRate ?? 1) & 3;
          const bars16 = GATE_SHAPE_BARS[gs] || GATE_SHAPE_BARS[0];
          const playCol = state.seqStepIdx % 16;
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1">
              {renderPageHeader(
                'FX',
                2,
                <span className={gs > 0 ? 'text-[#E879F9] font-bold mr-1' : 'text-[#64748B] mr-1'}>
                  {GATE_SHAPE_NAMES[gs]} · {GATE_RATE_NAMES[gr]}
                </span>
              )}
              <div className="flex-1 grid grid-cols-[repeat(16,minmax(0,1fr))] gap-[2px] items-end bg-[#06101B] border border-[#1E293B] rounded-[2px] p-1.5 min-h-0">
                {bars16.map((lv, i) => {
                  const effH = Math.max(4, Math.round(lv * (gd / 100) + 100 * (1 - gd / 100)));
                  const isPlay = state.seqPlaying && i === playCol;
                  return (
                    <div key={i} className="h-full flex flex-col justify-end">
                      <div
                        className="w-full rounded-[1px] transition-all duration-75"
                        style={{
                          height: `${gs === 0 ? 100 : effH}%`,
                          backgroundColor:
                            gs === 0
                              ? '#334155'
                              : isPlay
                              ? '#F8FAFC'
                              : lv > 50
                              ? '#E879F9'
                              : lv > 0
                              ? '#A855F7'
                              : '#1E293B',
                          opacity: gs === 0 ? 0.45 : isPlay ? 1 : 0.9,
                        }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[9.5px] text-[#94A3B8]">
                <span>DEPTH {Math.round(gd)}% · SMOOTH {Math.round(sm)}%</span>
                <span className="text-[#E879F9]">{gs === 0 ? 'GATE BYPASS' : `16-STEP ${GATE_RATE_NAMES[gr]}`}</span>
              </div>
            </div>
          );
        }
        // FX 1/3 (SHM / CLD / DLY / REV) & FX 2/3 (DMX / DFB / SPC / SAT): exact animated FX icon boxes from app/app.c
        return (
          <div className="h-full flex flex-col justify-between p-1.5 font-mono gap-1">
            {renderPageHeader(
              'FX',
              subIdx,
              <span className={patch.fxEnabled ? 'text-[#22C55E] mr-1' : 'text-[#EF4444] mr-1'}>
                {patch.fxEnabled ? (subIdx === 1 ? (SPACE_ERA_NAMES[patch.spaceEra ?? 0] || 'PLATE') : 'ACTIVE') : 'BYP'}
              </span>
            )}
            <div className="flex-1 min-h-0">
              <FxIconCardsCanvas
                subIdx={subIdx}
                shimmer={patch.shimmer}
                cloud={patch.cloud}
                delay={patch.delayTime ?? 38}
                reverb={patch.reverb}
                delayMix={patch.delay}
                feedback={patch.feedback}
                spaceEra={patch.spaceEra ?? 0}
                satMode={patch.satMode ?? 3}
                fxEnabled={patch.fxEnabled}
                bpm={state.seqBpm}
              />
            </div>
          </div>
        );
      }

      case 'EDIT':
        if (subIdx === 1) {
          // EDIT 2/3: SUB & NOI (live animated Sub + Ring Mod + Noise waveform matching app/app.c)
          return (
            <div className="h-full p-1.5 flex flex-col justify-between font-mono gap-1">
              {renderPageHeader('EDIT', 1, <span className="text-[#F472B6] mr-1">SUB: {SUB_WAVE_NAMES[(patch.subWave ?? 0) % 3]}</span>)}
              <div className="flex-1 min-h-0">
                <EditSubNoiCanvas
                  subWave={patch.subWave ?? 0}
                  subLevel={patch.subLevel}
                  noiseLevel={patch.noiseLevel ?? 0}
                  ringMod={patch.ringMod ?? 0}
                  accent={STARFISH_PAGE_COLORS.EDIT}
                />
              </div>
            </div>
          );
        }
        if (subIdx === 2) {
          // EDIT 3/3: SYNC & DRV (minimal exact readout matching app/app.c)
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1.5">
              {renderPageHeader(
                'EDIT',
                2,
                <span className={patch.oscSync ? 'text-[#22C55E] font-bold mr-1' : 'text-[#64748B] mr-1'}>
                  SYNC: {patch.oscSync ? 'ON' : 'OFF'}
                </span>
              )}
              <div className="flex-1 flex flex-col justify-center gap-2.5 px-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="px-3 py-2 rounded-[2px] bg-[#22160C] border border-[#3F2A16] text-[13.5px] font-bold">
                    <span className={patch.oscSync ? 'text-[#22C55E]' : 'text-[#64748B]'}>
                      {patch.oscSync ? 'SYNC: ON' : 'SYNC: OFF'}
                    </span>
                  </div>
                  <div className="flex-1 px-3 py-2 rounded-[2px] bg-[#071422] border border-[#14304B] text-[13.5px] font-bold text-[#FBBF24] text-right">
                    FM MOD: {Math.round(patch.fmAmt ?? 0)}%
                  </div>
                </div>
                <div className="px-3 py-2 rounded-[2px] bg-[#071422] border border-[#14304B] text-[13px] text-[#CBD5E1] flex justify-between">
                  <span>UNI PAN: <strong className="text-[#ECFEFF]">{Math.round(patch.uniPan ?? 65)}%</strong></span>
                  <span className="text-[#475569]">|</span>
                  <span>DRV: <strong className="text-[#FB7185]">{Math.round(patch.drive)}%</strong></span>
                </div>
              </div>
              <div className="text-[9.5px] text-[#64748B] flex justify-between">
                <span>ENGINE: {OSC_WAVE_NAMES[patch.oscWave % 6]}</span>
                <span className="text-[#F472B6]">4D TILT U/D: CHANGE ENGINE</span>
              </div>
            </div>
          );
        }
        // EDIT 1/3: OSC & UNI (exact live animated waveform + symmetric 1V–5V unison fan — NO 6-engine grid!)
        return (
          <div className="h-full p-1.5 flex flex-col justify-between font-mono gap-1">
            {renderPageHeader('EDIT', 0, <span className="text-[#FDE68A] mr-1">4D U/D: ENGINE</span>)}
            <div className="flex-1 min-h-0">
              <EditOscUniCanvas
                oscWave={patch.oscWave}
                osc2Semi={patch.osc2Semi ?? 0}
                oscBal={patch.oscBal ?? 50}
                pulseWidth={patch.pulseWidth ?? 50}
                spread={patch.spread ?? patch.detune}
                unison={patch.unison}
                accent={STARFISH_PAGE_COLORS.EDIT}
              />
            </div>
          </div>
        );

      case 'ENV':
        if (subIdx === 2) {
          const pAtk = patch.pAttack ?? 2;
          const pDec = patch.pDecay ?? 18;
          const pAmt = patch.pAmt ?? 0;
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono">
              {renderPageHeader('ENV', 2)}
              <div className="grid grid-cols-3 gap-2 flex-1 items-center py-2">
                <div className="bg-[#071422] border border-[#14304B] rounded-[2px] p-2 text-center">
                  <div className="text-[10.5px] text-[#64748B]">P.ATTACK</div>
                  <div className="text-[16px] text-[#ECFEFF] font-bold mt-1">{Math.round(pAtk)}%</div>
                </div>
                <div className="bg-[#071422] border border-[#14304B] rounded-[2px] p-2 text-center">
                  <div className="text-[10.5px] text-[#64748B]">P.DECAY</div>
                  <div className="text-[16px] text-[#ECFEFF] font-bold mt-1">{Math.round(pDec)}%</div>
                </div>
                <div className="bg-[#071422] border border-[#14304B] rounded-[2px] p-2 text-center">
                  <div className="text-[10.5px] text-[#64748B]">P.AMT</div>
                  <div className="text-[16px] text-[#22D3EE] font-bold mt-1">
                    {pAmt >= 0 ? '+' : ''}{Math.round(pAmt)} st
                  </div>
                </div>
              </div>
              <div className="text-[10.5px] text-[#64748B] flex justify-between">
                <span>PITCH TRANSIENT ENVELOPE</span>
                <span className="text-[#67E8F9]">F.REL: {Math.round(patch.fRelease)}%</span>
              </div>
            </div>
          );
        }
        return (
          <div className="h-full p-2 flex flex-col">
            {renderPageHeader(
              'ENV',
              subIdx,
              <span className="text-[#FBBF24] mr-1">→F1 {Math.round(patch.filterEnvAmt)}%</span>
            )}
            <div className="flex-1 min-h-0 mt-1">
              <DualEnvCurve
                attack={patch.attack}
                decay={patch.decay}
                sustain={patch.sustain}
                release={patch.release}
                fAttack={patch.fAttack}
                fDecay={patch.fDecay}
                fSustain={patch.fSustain}
                fRelease={patch.fRelease}
              />
            </div>
          </div>
        );

      case 'LFO': {
        if (subIdx === 2) {
          // LFO 3/3: SWARM & DET
          const swd = patch.swarmDepth ?? 20;
          const swr = patch.swarmRate ?? 16;
          const cents = Math.round((patch.detune / 100) * 78);
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1.5">
              {renderPageHeader('LFO', 2, <span className="text-[#22D3EE] mr-1">ANALOG DRIFT</span>)}
              <div className="grid grid-cols-4 gap-2 flex-1 items-center">
                {[
                  { label: 'SWARM', val: `${Math.round(swd)}%`, c: '#22D3EE' },
                  { label: 'SWM RATE', val: `${(swr * 0.05).toFixed(1)}Hz`, c: '#4ADE80' },
                  { label: 'GLIDE', val: `${Math.round(patch.glide)}`, c: '#FBBF24' },
                  { label: 'O2 DET', val: `+${cents}c`, c: '#E879F9' },
                ].map((it) => (
                  <div key={it.label} className="bg-[#071422] border border-[#14304B] rounded-[2px] p-2 text-center">
                    <div className="text-[9.5px] text-[#64748B]">{it.label}</div>
                    <div className="text-[15px] font-bold mt-1 tabular-nums" style={{ color: it.c }}>{it.val}</div>
                  </div>
                ))}
              </div>
              <div className="text-[9.5px] text-[#64748B] flex justify-between">
                <span>FREE-RUNNING OSCILLATOR DRIFT</span>
                <span className="text-[#67E8F9]">SPREAD: {Math.round(patch.spread ?? patch.detune)}%</span>
              </div>
            </div>
          );
        }
        const isLfo2 = subIdx === 1;
        const wIdx = (isLfo2 ? (patch.lfo2Wave ?? 0) : patch.lfoWave) % 4;
        const dIdx = (isLfo2 ? (patch.lfo2Target ?? 4) : patch.lfoTarget) % 16;
        const rate = isLfo2 ? (patch.lfo2Rate ?? 1.8) : patch.lfoRate;
        const depth = isLfo2 ? (patch.lfo2Depth ?? 0) : patch.lfoDepth;
        return (
          <div className="h-full p-2 flex flex-col gap-1">
            {renderPageHeader(
              'LFO',
              subIdx,
              <span className={depth > 0 ? (isLfo2 ? 'text-[#C084FC] mr-1' : 'text-[#4ADE80] mr-1') : 'text-[#94A3B8] mr-1'}>
                {depth > 0 ? `${LFO_WAVE_NAMES[wIdx]}→${LFO_TARGET_NAMES[dIdx]}` : 'OFF'}
              </span>
            )}
            <div className="flex-1 min-h-0">
              <SmoothLfoCanvas
                wave={wIdx}
                depth={depth}
                rate={rate}
                enabled={depth > 0}
                isSecondary={isLfo2}
              />
            </div>
          </div>
        );
      }

      case 'ARP': {
        const arpPool =
          state.arpHeldPads.length > 0
            ? state.arpHeldPads
            : state.arpLatch
            ? state.arpLatchedPads
            : [];
        const arpAccent = STARFISH_PAGE_COLORS.ARP;

        if (subIdx === 1) {
          // ARP 2/3: ARP GROOVE — vibrant neon pulsing block bars!
          const blocks = [
            { label: 'OCT', pct: (state.arpOctaves / 4) * 100, c1: '#4ADE80', c2: '#059669' },
            { label: 'DENS', pct: state.arpDensity, c1: '#22D3EE', c2: '#0284C7' },
            { label: 'GATE', pct: state.arpGate, c1: '#A78BFA', c2: '#7C3AED' },
            { label: 'ACC', pct: state.arpAccent, c1: '#FBBF24', c2: '#D97706' },
          ];
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1">
              {renderPageHeader(
                'ARP',
                1,
                <span className={state.arpEnabled ? 'text-[#4ADE80] font-bold mr-1' : 'text-[#64748B] mr-1'}>
                  {state.arpEnabled ? `${state.arpOctaves} OCT · ${arpPool.length} NOTE` : 'ARP OFF'}
                </span>
              )}
              <div className="grid grid-cols-4 gap-2 flex-1 items-end py-1">
                {blocks.map((b, i) => {
                  const beatPulse =
                    (state.seqPlaying || arpPool.length > 0) &&
                    state.arpEnabled &&
                    (state.arpStepCounter % 4) === i;
                  return (
                    <div key={b.label} className="h-full flex flex-col gap-0.5">
                      <div className="flex-1 bg-[#071422] border border-[#14304B] rounded-[2px] flex items-end overflow-hidden p-0.5">
                        <div
                          className="w-full rounded-[1px] transition-all duration-75"
                          style={{
                            height: `${Math.max(5, Math.min(100, b.pct))}%`,
                            background: state.arpEnabled
                              ? `linear-gradient(180deg, ${b.c1} 0%, ${b.c2} 100%)`
                              : '#334155',
                            boxShadow: state.arpEnabled && beatPulse ? `0 0 12px ${b.c1}` : undefined,
                            opacity: beatPulse ? 1 : state.arpEnabled ? 0.85 : 0.45,
                          }}
                        />
                      </div>
                      <span className="text-[9px] text-center text-[#94A3B8]">{b.label}</span>
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[9.5px] text-[#94A3B8]">
                <span style={{ color: arpAccent }}>
                  {ARP_MODE_NAMES[state.arpMode]} · {ARP_RATE_NAMES[state.arpRate]}
                </span>
                <span className={state.arpLatch ? 'text-[#FDE68A] font-bold' : ''}>
                  {state.arpLatch ? 'LATCH ON (K2 OFF = CLR)' : 'LATCH OFF'}
                </span>
              </div>
            </div>
          );
        }
        if (subIdx === 2) {
          // ARP 3/3: PROGRESSIONS (exact 16 EDM/Trance progressions from app/app.c)
          const ps = (state.progStyle ?? 0) % PROG_STYLES.length;
          const styleDef = PROG_STYLES[ps] || PROG_STYLES[0];
          const pv = (state.progVoicing ?? 0) & 3;
          const pm = (state.progMode ?? 0) % 3;
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1">
              {renderPageHeader(
                'ARP',
                2,
                <span className={ps > 0 ? 'text-[#22D3EE] font-bold mr-1' : 'text-[#64748B] mr-1'}>
                  {ps > 0 ? styleDef.tag : 'BYPASS'}
                </span>
              )}
              <div className="flex-1 bg-[#0C111D] border border-[#1E3A5F] rounded-[2px] p-2.5 flex flex-col justify-between min-h-0">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-[15px] font-bold text-[#F8FAFC]">{styleDef.name}</div>
                    <div className="text-[11px] text-[#67E8F9] mt-0.5">
                      {ps === 0 ? '16 EDM/TRANCE SETS · TURN K1' : `CHORD FLOW: ${styleDef.tag}`}
                    </div>
                  </div>
                  <span className="text-[10.5px] px-1.5 py-0.5 rounded-[1px] bg-[#0F2438] border border-[#1E4E73] text-[#7DD3FC]">
                    {state.progBars ?? 8} BAR
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                  <div className="bg-[#07121E] border border-[#152B42] rounded-[1px] px-2 py-1 flex justify-between">
                    <span className="text-[#64748B]">VOICING</span>
                    <span className="text-[#ECFEFF] font-bold">{PROG_VOICING_NAMES[pv]}</span>
                  </div>
                  <div className="bg-[#07121E] border border-[#152B42] rounded-[1px] px-2 py-1 flex justify-between">
                    <span className="text-[#64748B]">MODE</span>
                    <span className="text-[#4ADE80] font-bold">{PROG_MODE_NAMES[pm]}</span>
                  </div>
                </div>
              </div>
            </div>
          );
        }
        // ARP 1/3: LIVE NOTE POOL + ANIMATED PATTERN PITCH BARS
        return (
          <div className="h-full p-2 flex flex-col justify-between font-mono gap-1">
            {renderPageHeader(
              'ARP',
              0,
              <span
                className={`font-bold mr-1 px-1 rounded-[1px] ${
                  state.arpEnabled ? 'bg-[#4ADE80]/20 text-[#4ADE80]' : 'text-[#64748B]'
                }`}
              >
                {state.arpEnabled ? '● LIVE' : 'OFF (K1)'}
              </span>
            )}

            {/* Live Held / Latched Note Pool Chips */}
            <div className="flex items-center gap-1 bg-[#071422] border border-[#14304B] rounded-[2px] px-1.5 py-1 min-h-[22px] overflow-hidden">
              <span className="text-[9.5px] text-[#64748B] shrink-0 mr-0.5">
                {state.arpLatch ? 'LATCH' : 'HELD'}:
              </span>
              {arpPool.length === 0 ? (
                <span className="text-[10.5px] text-[#FBBF24] animate-pulse truncate">
                  {state.arpEnabled
                    ? 'TAP / HOLD PADS TO FEED ARP NOTES'
                    : 'TURN K1 ON, THEN PLAY PADS'}
                </span>
              ) : (
                arpPool.map((pId) => {
                  const firing = state.arpEnabled && state.arpLastPlayedPad === pId;
                  return (
                    <span
                      key={pId}
                      className="px-1 py-[1px] rounded-[2px] text-[10.5px] font-bold transition-all duration-75"
                      style={{
                        backgroundColor: firing ? '#4ADE80' : '#0E2D24',
                        color: firing ? '#041310' : '#86EFAC',
                        border: `1px solid ${firing ? '#FFFFFF' : '#4ADE8088'}`,
                        boxShadow: firing ? '0 0 8px #4ADE80' : undefined,
                      }}
                    >
                      {midiToNoteName(getWhiteKeyMidi(pId, state.octave))}
                    </span>
                  );
                })
              )}
            </div>

            {/* Animated 16-step pitch pattern visualizer */}
            <div className="grid grid-cols-16 gap-[2px] flex-1 items-end min-h-0 px-0.5 py-0.5 bg-[#06111C] border border-[#10273C] rounded-[2px]">
              {Array.from({ length: 16 }).map((_, i) => {
                const isHead =
                  (state.seqPlaying || arpPool.length > 0) &&
                  state.arpEnabled &&
                  (state.arpStepCounter % 16) === i;
                const filled = i < Math.round((state.arpDensity / 100) * 16);
                let shapeH = 30;
                if (state.arpMode === 0) shapeH = 22 + ((i % 8) / 7) * 72; // UP
                else if (state.arpMode === 1) shapeH = 94 - ((i % 8) / 7) * 72; // DOWN
                else if (state.arpMode === 2) {
                  const tri = i % 14;
                  shapeH = 22 + ((tri < 7 ? tri : 14 - tri) / 7) * 72; // UP/DN
                } else if (state.arpMode === 3) {
                  shapeH = 25 + (((i * 37 + 13) % 11) / 10) * 69; // RAND pseudo-shape
                } else {
                  shapeH = 28 + (((i * 5) % 6) / 5) * 66; // ORDER
                }
                return (
                  <div
                    key={i}
                    className="h-full flex items-end"
                  >
                    <div
                      className="w-full rounded-[1px] transition-all duration-75"
                      style={{
                        height: `${filled ? shapeH : 12}%`,
                        background: isHead
                          ? '#FFFFFF'
                          : filled && state.arpEnabled
                          ? `linear-gradient(180deg, #4ADE80 0%, #22D3EE 100%)`
                          : '#11263B',
                        boxShadow: isHead ? '0 0 8px #4ADE80' : undefined,
                        opacity: filled ? (isHead ? 1 : 0.78) : 0.35,
                      }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex justify-between text-[9.5px] text-[#94A3B8] shrink-0">
              <span className="text-[#4ADE80] font-bold">
                {ARP_MODE_NAMES[state.arpMode]} · {ARP_RATE_NAMES[state.arpRate]} · {state.arpOctaves} OCT
              </span>
              <span>
                {state.arpEnabled ? (state.arpLatch ? 'TAP PAD = TOGGLE CHORD' : 'HOLD PADS = ARP') : 'K1: ENABLE ARP'}
              </span>
            </div>
          </div>
        );
      }

      case 'SEQ': {
        const totalSteps = Math.max(16, state.seqBars * 16);
        const absStep = state.seqStepIdx % totalSteps;
        const activeBarIdx = Math.floor(absStep / 16);
        const activeStepInBar = absStep % 16;
        const barViewFollow = (state.seqBarViewMode ?? 0) === 0;
        const shownBarIdx = barViewFollow
          ? activeBarIdx
          : Math.max(0, Math.min(state.seqBars - 1, state.seqViewBar ?? 0));
        const showPlayhead = state.seqPlaying && shownBarIdx === activeBarIdx;
        const selVoice = state.drumVoices[state.seqDrumVoice] || state.drumVoices[0];
        const selColor = DRUM_VOICE_COLORS[state.seqDrumVoice % DRUM_VOICE_COLORS.length];

        // SCREEN 1 (LEFT): Authentic starfish.fwsc single-track SEQ (1/4–4/4)
        if (side === 'left') {
          const seqPageNames = STARFISH_PAGE_NAMES.SEQ;
          const activeSeqTitle = seqPageNames[subIdx] || 'DRUM VOICE';
          return (
            <div className="h-full px-2 py-1.5 flex flex-col justify-between font-mono gap-1">
              {/* Top Title + 4 page dots matching starfish.fwsc */}
              <div className="flex items-center justify-between shrink-0">
                <span className="text-[15px] font-extrabold tracking-wide text-[#F8FAFC] leading-none">
                  {activeSeqTitle} ({subIdx + 1}/4)
                </span>
                <div className="flex items-center gap-1">
                  {[0, 1, 2, 3].map((p) => (
                    <span
                      key={p}
                      className="w-1.5 h-1.5 rounded-full transition-colors"
                      style={{
                        backgroundColor: p === subIdx ? (p === 3 ? '#FBBF24' : '#4ADE80') : '#26384C',
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Drum voice tabs (BD..RS) + Bar indicator B1/4 */}
              <div className="flex items-center gap-[2px] shrink-0">
                <div className="grid grid-cols-8 gap-[2px] flex-1">
                  {DRUM_VOICE_NAMES.map((name, vIdx) => {
                    const isSel = vIdx === state.seqDrumVoice;
                    const vCol = DRUM_VOICE_COLORS[vIdx % DRUM_VOICE_COLORS.length];
                    return (
                      <div
                        key={name}
                        className="text-center text-[10.5px] font-bold py-[2px] rounded-[1px] border leading-none"
                        style={{
                          backgroundColor: isSel ? '#22D3EE' : '#091522',
                          borderColor: isSel ? '#FFFFFF' : `${vCol}35`,
                          color: isSel ? '#041016' : '#CBD5E1',
                        }}
                      >
                        {name}
                      </div>
                    );
                  })}
                </div>
                <div className="shrink-0 pl-1 flex flex-col items-center justify-center w-[44px]">
                  <span className="text-[10px] font-bold text-[#FBBF24] leading-none">
                    B{shownBarIdx + 1}/{state.seqBars}
                  </span>
                  <div className="flex gap-[1px] w-full mt-[2px]">
                    {Array.from({ length: Math.max(1, state.seqBars) }, (_, b) => (
                      <span
                        key={b}
                        className="h-[2.5px] flex-1 rounded-[0.5px]"
                        style={{
                          backgroundColor: b === shownBarIdx ? '#4ADE80' : '#1E293B',
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Single-track 4x4 step grid mirrored 1:1 to Maschine+ physical pads (13-16 top -> 1-4 bottom) */}
              <div className="grid grid-cols-4 grid-rows-4 gap-1 flex-1 min-h-0 py-0.5">
                {[12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3].map((sIdx) => {
                  const on = Boolean(selVoice.steps[sIdx]);
                  const isHead = showPlayhead && sIdx === activeStepInBar;
                  const isBeat = sIdx % 4 === 0;
                  return (
                    <div
                      key={sIdx}
                      className="rounded-[2px] border flex items-center justify-between px-1.5 text-[11.5px] font-bold transition-all duration-75"
                      style={{
                        backgroundColor: on
                          ? `${selColor}CC`
                          : isBeat
                          ? '#102032'
                          : '#08121D',
                        borderColor: isHead
                          ? '#FFFFFF'
                          : on
                          ? '#E2E8F0'
                          : isBeat
                          ? '#26415C'
                          : '#1A2D42',
                        borderWidth: isHead ? '1.5px' : '1px',
                        color: on ? '#040B10' : isBeat ? '#CBD5E1' : '#64748B',
                        boxShadow: isHead ? `0 0 8px ${on ? selColor : '#FFFFFF88'}` : undefined,
                      }}
                    >
                      <span>{sIdx + 1}</span>
                      {on && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#040B10]/70 shrink-0" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }

        // SCREEN 2 (RIGHT): Full-screen 8-track drum grid (NO bottom K5–K8 strip!)
        return (
          <div className="h-full px-1.5 py-1 flex flex-col justify-between font-mono gap-[2px]">
            <div className="flex-1 flex flex-col justify-between gap-[2.5px] min-h-0">
              {DRUM_VOICE_NAMES.map((voiceName, vIdx) => {
                const v = state.drumVoices[vIdx] || state.drumVoices[0];
                const vColor = DRUM_VOICE_COLORS[vIdx % DRUM_VOICE_COLORS.length];
                const isSelected = vIdx === state.seqDrumVoice;
                const isHittingNow = showPlayhead && !v.muted && Boolean(v.steps[activeStepInBar]);
                return (
                  <div
                    key={voiceName}
                    className="grid grid-cols-[34px_18px_1fr] gap-[3px] items-stretch flex-1 min-h-0 rounded-[1px] px-[1px]"
                    style={{
                      backgroundColor: isSelected ? `${vColor}1E` : 'transparent',
                    }}
                  >
                    <div
                      className="text-[11px] font-extrabold leading-none flex items-center justify-center rounded-[1px] transition-all duration-75"
                      style={{
                        backgroundColor: isSelected || isHittingNow ? vColor : `${vColor}26`,
                        color: isSelected || isHittingNow ? '#040B10' : vColor,
                        boxShadow: isHittingNow ? `0 0 8px ${vColor}` : undefined,
                      }}
                    >
                      {voiceName}
                    </div>
                    <div className="bg-[#071422] border border-[#12304A] rounded-[1px] overflow-hidden flex flex-col justify-end my-[1px]">
                      <div
                        className="w-full transition-all duration-75"
                        style={{
                          height: `${Math.max(6, Math.round(v.level))}%`,
                          backgroundColor: v.muted ? '#475569' : isHittingNow ? '#FFFFFF' : vColor,
                        }}
                      />
                    </div>
                    <div className="grid grid-cols-16 gap-[1.5px] items-stretch">
                      {Array.from({ length: 16 }, (_, sIdx) => {
                        const on = Boolean(v.steps[sIdx]);
                        const isHead = showPlayhead && sIdx === activeStepInBar;
                        const isBeat = sIdx % 4 === 0;
                        return (
                          <div
                            key={sIdx}
                            className="rounded-[1.5px] border transition-colors duration-75"
                            style={{
                              backgroundColor: isHead
                                ? on
                                  ? '#FFFFFF'
                                  : `${vColor}55`
                                : on
                                ? vColor
                                : isBeat
                                ? '#13263B'
                                : '#08121E',
                              borderColor: isHead
                                ? '#FFFFFF'
                                : on
                                ? 'rgba(255,255,255,0.3)'
                                : isBeat
                                ? '#1E3A54'
                                : '#0E1F31',
                              boxShadow: isHead && on ? `0 0 8px ${vColor}` : undefined,
                              opacity: v.muted ? 0.25 : on ? (isSelected ? 1 : 0.82) : 1,
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            {/* Step ruler 1..16 */}
            <div className="grid grid-cols-[34px_18px_1fr] gap-[3px] shrink-0 pt-[1px]">
              <span />
              <span />
              <div className="grid grid-cols-16 gap-[1.5px] text-center text-[9px] font-bold leading-none">
                {Array.from({ length: 16 }, (_, i) => (
                  <span
                    key={i}
                    style={{
                      color:
                        showPlayhead && i === activeStepInBar
                          ? '#FFFFFF'
                          : i % 4 === 0
                          ? '#94A3B8'
                          : '#475569',
                    }}
                  >
                    {i + 1}
                  </span>
                ))}
              </div>
            </div>
          </div>
        );
      }

      case 'REC': {
        const isCounting = state.recCountInLeft > 0;
        const recBars = REC_BARS_OPTIONS[state.recBarsIdx] ?? 2;
        const recTotalSteps = Math.max(16, recBars * 16);
        const recCurStep = state.seqStepIdx % recTotalSteps;
        const recCurBar = Math.floor(recCurStep / 16); // 0..recBars-1
        const recStepInBar = recCurStep % 16;
        const statusColor = isCounting
          ? 'text-[#FBBF24]'
          : state.seqRecording
          ? 'text-[#EF4444]'
          : state.recArmed
          ? 'text-[#F59E0B]'
          : 'text-[#94A3B8]';
        const statusText = isCounting
          ? `COUNT-IN: ${state.recCountInLeft}`
          : state.seqRecording
          ? `● REC BAR ${recCurBar + 1}/${recBars}`
          : state.recArmed
          ? 'ARMED · PRESS PLAY'
          : `BAR ${recCurBar + 1}/${recBars}`;
        return (
          <div className="h-full p-2 flex flex-col justify-between font-mono gap-1">
            {renderPageHeader('REC', 0, <span className={`font-bold ${statusColor}`}>{statusText}</span>)}
            {isCounting && side === 'left' ? (
              <div className="flex-1 flex flex-col items-center justify-center">
                <div className="text-[48px] font-bold leading-none text-[#FBBF24] drop-shadow-[0_0_16px_rgba(251,191,36,0.55)]">
                  {state.recCountInLeft}
                </div>
                <div className="text-[12px] text-[#FDE68A] tracking-widest mt-1">
                  AUTO COUNT-IN · {state.seqBpm} BPM
                </div>
              </div>
            ) : side === 'right' ? (
              /* Unique Right Display: Full Multi-Bar Synth Piano-Roll / Note Timeline */
              <>
                <div className="flex-1 min-h-0 flex flex-col gap-1 py-0.5">
                  <div className="flex-1 bg-[#06111C] border border-[#14304B] rounded-[2px] p-1 relative flex items-stretch gap-[2px] overflow-hidden">
                    {Array.from({ length: recBars }, (_, bIdx) => {
                      const barStart = bIdx * 16;
                      const isHere = state.seqPlaying && bIdx === recCurBar;
                      return (
                        <div
                          key={bIdx}
                          className="flex-1 relative border-r border-[#14304B] last:border-r-0 flex flex-col justify-between"
                          style={{
                            backgroundColor: isHere
                              ? state.seqRecording
                                ? 'rgba(239,68,68,0.08)'
                                : 'rgba(34,211,238,0.07)'
                              : 'transparent',
                          }}
                        >
                          <span className="text-[9px] font-bold px-0.5 text-[#64748B]">B{bIdx + 1}</span>
                          <div className="flex-1 relative">
                            {Array.from({ length: 16 }, (_, sIdx) => {
                              const notePad = state.seqSteps[barStart + sIdx];
                              const isHead = state.seqPlaying && bIdx === recCurBar && sIdx === recStepInBar;
                              const leftPct = (sIdx / 16) * 100;
                              return (
                                <React.Fragment key={sIdx}>
                                  {isHead && (
                                    <div
                                      className="absolute inset-y-0 w-[2px] z-20"
                                      style={{
                                        left: `${leftPct}%`,
                                        backgroundColor: state.seqRecording ? '#EF4444' : '#22D3EE',
                                        boxShadow: `0 0 6px ${state.seqRecording ? '#EF4444' : '#22D3EE'}`,
                                      }}
                                    />
                                  )}
                                  {notePad !== null && notePad !== undefined && (
                                    <div
                                      className="absolute rounded-[1px]"
                                      style={{
                                        left: `${leftPct}%`,
                                        width: `${Math.max(5, 100 / 16)}%`,
                                        bottom: `${Math.max(6, Math.min(86, (notePad / 15) * 80 + 6))}%`,
                                        height: '12%',
                                        backgroundColor: state.seqRecording ? '#F87171' : '#34D399',
                                        boxShadow: `0 0 4px ${state.seqRecording ? '#EF4444' : '#34D399'}`,
                                      }}
                                    />
                                  )}
                                </React.Fragment>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-[9.5px] text-center shrink-0">
                    <div className="bg-[#071422] border border-[#14304B] rounded-[1px] py-0.5 text-[#34D399]">
                      {state.seqSteps.slice(0, recTotalSteps).filter((n) => n !== null && n !== undefined).length} NOTES
                    </div>
                    <div className="bg-[#071422] border border-[#14304B] rounded-[1px] py-0.5 text-[#7DD3FC]">
                      {recBars} BAR · {recTotalSteps} ST
                    </div>
                    <div className="bg-[#071422] border border-[#14304B] rounded-[1px] py-0.5 text-[#FDE68A]">
                      {state.seqBpm} BPM
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-4 gap-1.5 flex-1 items-center py-0.5">
                  <div className="bg-[#071422] border border-[#14304B] rounded-[2px] p-1.5 text-center">
                    <div className="text-[9.5px] text-[#7DD3FC]">REC BARS</div>
                    <div className="text-[15px] font-bold text-[#ECFEFF] mt-0.5">
                      {recBars} BAR
                    </div>
                  </div>
                  <div className="bg-[#071422] border border-[#14304B] rounded-[2px] p-1.5 text-center">
                    <div className="text-[9.5px] text-[#7DD3FC]">REC SYNC</div>
                    <div className="text-[15px] font-bold text-[#22D3EE] mt-0.5">
                      {REC_SYNC_NAMES[state.recSync] || 'BAR'}
                    </div>
                  </div>
                  <div className="bg-[#071422] border border-[#14304B] rounded-[2px] p-1.5 text-center">
                    <div className="text-[9.5px] text-[#7DD3FC]">COUNT-IN</div>
                    <div className="text-[14px] font-bold text-[#FDE68A] mt-0.5">
                      {REC_COUNTIN_NAMES[state.recCountIn] || '1 BAR'}
                    </div>
                  </div>
                  <div
                    className={`rounded-[2px] border p-1.5 text-center ${
                      state.recMetro
                        ? 'bg-[#064E3B] border-[#22C55E] text-[#ECFDF5]'
                        : 'bg-[#071422] border-[#14304B] text-[#64748B]'
                    }`}
                  >
                    <div className="text-[9.5px]">METRO</div>
                    <div className="text-[15px] font-bold mt-0.5">{state.recMetro ? 'ON' : 'OFF'}</div>
                  </div>
                </div>

                {/* Auto-start hint banner when armed */}
                {state.recArmed && (
                  <div className="bg-[#451A03] border border-[#F59E0B] rounded-[2px] px-2 py-1 text-center text-[10.5px] font-bold text-[#FDE68A] animate-pulse shrink-0">
                    ● ARMED — PLAY ANY PAD TO AUTO-START REC (OR PRESS PLAY FOR COUNT-IN)
                  </div>
                )}

                {/* Multi-bar synth recording timeline (1 / 2 / 4 / 8 bars) */}
                <div
                  className="grid gap-1 shrink-0"
                  style={{ gridTemplateColumns: `repeat(${recBars}, minmax(0, 1fr))` }}
                >
                  {Array.from({ length: recBars }, (_, bIdx) => {
                    const barStart = bIdx * 16;
                    const barSlice = state.seqSteps.slice(barStart, barStart + 16);
                    const noteCount = barSlice.filter((n) => n !== null && n !== undefined).length;
                    const isHere = state.seqPlaying && bIdx === recCurBar;
                    const barPct = isHere ? ((recStepInBar + 1) / 16) * 100 : noteCount > 0 ? 100 : 0;
                    return (
                      <div
                        key={bIdx}
                        className="relative h-4 rounded-[2px] border overflow-hidden flex items-center justify-center text-[9.5px] font-bold"
                        style={{
                          borderColor: isHere
                            ? state.seqRecording
                              ? '#EF4444'
                              : '#22D3EE'
                            : noteCount > 0
                            ? '#22C55E88'
                            : '#14304B',
                          backgroundColor: '#07111D',
                        }}
                      >
                        <div
                          className="absolute inset-y-0 left-0 transition-all duration-75"
                          style={{
                            width: `${barPct}%`,
                            backgroundColor: isHere
                              ? state.seqRecording
                                ? 'rgba(239,68,68,0.45)'
                                : 'rgba(34,211,238,0.38)'
                              : noteCount > 0
                              ? 'rgba(34,197,94,0.22)'
                              : 'transparent',
                          }}
                        />
                        <span className="relative z-10 text-[#E2E8F0]">
                          B{bIdx + 1}{noteCount > 0 ? `·${noteCount}` : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            <div className="text-[9.5px] text-[#64748B] flex justify-between">
              <span>{side === 'right' ? 'LIVE MULTI-BAR NOTE ROLL' : 'TAP REC: ARM · HOLD 1s: CLEAR'}</span>
              <span className="text-[#67E8F9]">
                {state.seqRecording
                  ? `STEP ${recCurStep + 1}/${recTotalSteps}`
                  : state.recArmed
                  ? 'WAIT FOR FIRST NOTE'
                  : `${recTotalSteps} STEPS`}
              </span>
            </div>
          </div>
        );
      }

      case 'SAVE': {
        const targetSlot = state.savedSlots[state.saveSlot] || null;
        if (side === 'right') {
          // Companion Patch Compare & Inspector — never duplicate the X1..X8 grid!
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1">
              <div className="flex justify-between text-[11.5px] text-[#FDE68A]">
                <span className="font-bold">COMPARE · ACTIVE vs X{state.saveSlot + 1}</span>
                <span className="text-[#67E8F9]">{state.memoriseStatus === 'MEMORISED' ? 'SNAP MEM' : 'NO SNAP'}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 flex-1 text-[11px]">
                <div className="bg-[#061320] border border-[#22D3EE]/60 rounded-[2px] p-2 flex flex-col justify-between">
                  <div className="text-[#22D3EE] font-bold truncate">NOW: {patch.name}</div>
                  <div className="space-y-0.5 text-[#CBD5E1]">
                    <div>OSC: {OSC_WAVE_NAMES[patch.oscWave]} · {patch.unison}V</div>
                    <div>F1: {fmtHz(patch.f1Cutoff)}Hz · {Math.round(patch.f1Res)}%</div>
                    <div>REV: {Math.round(patch.reverb)}% · DLY: {Math.round(patch.delay)}%</div>
                    <div>GAIN: {(patch.patchGainDb ?? 0) >= 0 ? '+' : ''}{(patch.patchGainDb ?? 0).toFixed(1)}dB</div>
                  </div>
                </div>
                <div className="bg-[#061320] border border-[#F59E0B]/60 rounded-[2px] p-2 flex flex-col justify-between">
                  <div className="text-[#FDE68A] font-bold truncate">
                    X{state.saveSlot + 1}: {targetSlot ? targetSlot.name : 'EMPTY'}
                  </div>
                  {targetSlot ? (
                    <div className="space-y-0.5 text-[#CBD5E1]">
                      <div>OSC: {OSC_WAVE_NAMES[targetSlot.oscWave]} · {targetSlot.unison}V</div>
                      <div>F1: {fmtHz(targetSlot.f1Cutoff)}Hz · {Math.round(targetSlot.f1Res)}%</div>
                      <div>REV: {Math.round(targetSlot.reverb)}% · DLY: {Math.round(targetSlot.delay)}%</div>
                      <div>GAIN: {(targetSlot.patchGainDb ?? 0) >= 0 ? '+' : ''}{(targetSlot.patchGainDb ?? 0).toFixed(1)}dB</div>
                    </div>
                  ) : (
                    <div className="text-[#64748B] my-auto text-center">EMPTY SLOT</div>
                  )}
                </div>
              </div>
              <div className="text-[10px] text-[#94A3B8] text-center">
                4D PUSH: {SAVE_ACTION_NAMES[state.saveAction]} X{state.saveSlot + 1} · K8 ADJUSTS PATCH GAIN
              </div>
            </div>
          );
        }
        return (
          <div className="h-full p-2.5 flex flex-col justify-between font-mono">
            <div className="flex justify-between text-[12px] text-[#FDE68A]">
              <span>USER BANK X · PATCH MEMORY</span>
              <span>ACTION: {SAVE_ACTION_NAMES[state.saveAction]}</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 my-1">
              {state.savedSlots.map((slot, idx) => {
                const active = idx === state.saveSlot;
                return (
                  <div
                    key={idx}
                    className={`p-1.5 rounded-[2px] border text-[11.5px] ${
                      active
                        ? 'bg-[#78350F] border-[#FBBF24] text-[#FEF3C7] font-bold'
                        : 'bg-[#071320] border-[#17324A] text-[#94A3B8]'
                    }`}
                  >
                    <div>X{idx + 1}</div>
                    <div className="truncate opacity-85">
                      {slot ? slot.name.split(' ')[0] : 'EMPTY'}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="text-[11px] text-center text-[#94A3B8]">
              4D PUSH: {SAVE_ACTION_NAMES[state.saveAction]} X{state.saveSlot + 1} · LOCK: {state.memoriseStatus === 'MEMORISED' ? 'RECALL' : 'MEMORISE'} · SCENE: S1–S8
            </div>
          </div>
        );
      }

      case 'GLO':
        if (subIdx === 1) {
          // GLO 2/3: UI & VOICE (matches photo with real visual indicators)
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1.5">
              {renderPageHeader('GLO', 1)}
              <div className="grid grid-cols-2 gap-1.5 flex-1 content-center">
                <div className="bg-[#071524] border border-[#143554] rounded-[2px] p-2">
                  <div className="text-[9.5px] text-[#7DD3FC]">UI THEME</div>
                  <div className="text-[15px] font-bold text-[#ECFEFF] mt-0.5">{GLO_THEME_NAMES[state.gloTheme]}</div>
                </div>
                <div className="bg-[#071524] border border-[#143554] rounded-[2px] p-2">
                  <div className="text-[9.5px] text-[#7DD3FC]">VOICE MODE</div>
                  <div className="text-[15px] font-bold text-[#22D3EE] mt-0.5">
                    {GLO_VOICE_MODE_NAMES[state.gloVoiceMode]} · {state.gloPoly}V
                  </div>
                </div>
              </div>
              <div className="bg-[#071524] border border-[#143554] rounded-[2px] px-2 py-1 flex items-center justify-between text-[11px]">
                <span className="text-[#64748B]">AFTERTOUCH →</span>
                <span className="text-[#FDE68A] font-bold">{GLO_AT_DEST_NAMES[state.gloAtDest]}</span>
              </div>
            </div>
          );
        }
        if (subIdx === 2) {
          // GLO 3/4: RANDOM (exact Starfish patch randomizer!)
          const rs = (state.randStyle ?? 0) % RAND_STYLE_NAMES.length;
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1.5">
              {renderPageHeader('GLO', 2, <span className="text-[#FBBF24] mr-1">GEN #{state.randCount ?? 0}</span>)}
              <div className="grid grid-cols-3 gap-2 flex-1 items-center">
                <div className="bg-[#071524] border border-[#143554] rounded-[2px] p-2 text-center">
                  <div className="text-[9.5px] text-[#7DD3FC]">STYLE</div>
                  <div className="text-[15px] font-bold text-[#FDE68A] mt-0.5">{RAND_STYLE_NAMES[rs]}</div>
                </div>
                <div className="bg-[#071524] border border-[#143554] rounded-[2px] p-2 text-center">
                  <div className="text-[9.5px] text-[#7DD3FC]">CHAOS</div>
                  <div className="text-[15px] font-bold text-[#22D3EE] mt-0.5">{Math.round(state.randChaos ?? 60)}%</div>
                </div>
                <div className="bg-[#071524] border border-[#143554] rounded-[2px] p-2 text-center">
                  <div className="text-[9.5px] text-[#7DD3FC]">SAVE TO</div>
                  <div className="text-[15px] font-bold text-[#ECFEFF] mt-0.5">X{state.saveSlot + 1}</div>
                </div>
              </div>
              <div className="text-[9.5px] text-[#FBBF24] text-center">TURN K2 TO RANDOMIZE · {patch.name}</div>
            </div>
          );
        }
        if (subIdx === 3) {
          // GLO 4/4: MIDI & BT I/O
          return (
            <div className="h-full p-2 flex flex-col justify-between font-mono gap-1.5">
              {renderPageHeader('GLO', 3, <span className="text-[#22D3EE] mr-1">I/O &amp; AUDIO</span>)}
              <div className="grid grid-cols-2 gap-1.5 flex-1 content-center">
                <div className="bg-[#071524] border border-[#143554] rounded-[2px] p-2">
                  <div className="text-[9.5px] text-[#7DD3FC]">SYNTH / DRUM CH</div>
                  <div className="text-[14px] font-bold text-[#ECFEFF] mt-0.5">
                    {(state.midiSynthCh ?? 1) === 0 ? 'OMNI' : `CH ${state.midiSynthCh ?? 1}`} · {(state.midiDrumCh ?? 10) === 0 ? 'OFF' : `CH ${state.midiDrumCh ?? 10}`}
                  </div>
                </div>
                <div className="bg-[#071524] border border-[#143554] rounded-[2px] p-2">
                  <div className="text-[9.5px] text-[#7DD3FC]">BT MIDI ROLE</div>
                  <div className="text-[14px] font-bold text-[#22D3EE] mt-0.5">
                    {BT_MODE_NAMES[(state.btMode ?? 0) % BT_MODE_NAMES.length]}
                  </div>
                </div>
              </div>
              <div className="bg-[#071524] border border-[#143554] rounded-[2px] px-2 py-1 flex items-center justify-between text-[11px]">
                <span className="text-[#64748B]">AUDIO OUT LEVEL</span>
                <span className="text-[#4ADE80] font-bold">{OUT_MODE_NAMES[(state.audioOutMode ?? 0) % OUT_MODE_NAMES.length]}</span>
              </div>
            </div>
          );
        }
        // GLO 1/3: SCALE & TEMPO (12-note visual keyboard strip instead of dead flat line!)
        return (
          <div className="h-full p-2 flex flex-col justify-between gap-1 font-mono">
            {renderPageHeader('GLO', 0, <span className="text-[#22D3EE] mr-1">{state.seqBpm} BPM</span>)}
            <div className="grid grid-cols-12 gap-[2px] h-10 my-1">
              {GLO_ROOT_NAMES.map((note, idx) => {
                const isRoot = idx === state.gloRoot;
                const isSharp = note.includes('#');
                return (
                  <div
                    key={note}
                    className={`rounded-[1px] border flex items-end justify-center pb-0.5 text-[9.5px] font-bold ${
                      isRoot
                        ? 'bg-[#22D3EE] border-white text-[#04131A]'
                        : isSharp
                        ? 'bg-[#071320] border-[#112A42] text-[#64748B]'
                        : 'bg-[#0C2236] border-[#1A3D5C] text-[#CBD5E1]'
                    }`}
                  >
                    {note}
                  </div>
                );
              })}
            </div>
            <div className="flex justify-between text-[11px] text-[#94A3B8]">
              <span>SCALE: <strong className="text-[#ECFEFF]">{GLO_SCALE_NAMES[state.gloScale]}</strong></span>
              <span>CHORD: <strong className="text-[#67E8F9]">{GLO_CHORD_NAMES[state.gloChord]}</strong></span>
            </div>
          </div>
        );

      case 'HOME':
      default: {
        const homeHeader = (
          <div className="flex items-center justify-between text-[11.5px] font-mono text-[#7DD3FC] shrink-0">
            <span className="font-bold text-[#ECFEFF]">
              {HOME_PAGE_NAMES[subIdx] || 'PATCH PERF'} ({subIdx + 1}/3)
            </span>
            <div className="flex items-center gap-1.5">
              {[0, 1, 2].map((p) => (
                <span
                  key={p}
                  className={`px-1.5 py-[1.5px] rounded-[2px] text-[9.5px] font-bold ${
                    p === subIdx ? 'bg-[#22D3EE] text-[#04131A]' : 'bg-[#0C2236] text-[#64748B]'
                  }`}
                >
                  {p + 1}/3
                </span>
              ))}
            </div>
          </div>
        );

        if (subIdx === 1) {
          // PATCH STAGE (2/3) — Hybrid+ real Tilt EQ seesaw + M/S stereo field + Gain + Punch!
          const gainDb = patch.patchGainDb ?? 0;
          const tiltEq = patch.tiltEq ?? 0;
          const msWidth = patch.msWidth ?? 100;
          const punch = patch.punch ?? 20;
          const gainNorm = ((gainDb + 12) / 24) * 100;
          const tiltSlope = (tiltEq / 7) * 18;
          return (
            <div className="h-full p-2 flex flex-col justify-between gap-1 font-mono">
              {homeHeader}
              <div className="grid grid-cols-2 gap-1.5 flex-1 min-h-0">
                {/* Tilt EQ Seesaw Curve */}
                <div className="bg-[#061320] border border-[#143554] rounded-[2px] p-1.5 flex flex-col justify-between">
                  <div className="flex justify-between text-[9.5px]">
                    <span className="text-[#7DD3FC]">TILT EQ</span>
                    <span className="text-[#FDE68A] font-bold">
                      {tiltEq === 0 ? 'FLAT' : `${tiltEq > 0 ? '+' : ''}${Math.round(tiltEq)}`}
                    </span>
                  </div>
                  <svg viewBox="0 0 100 44" className="w-full flex-1">
                    <line x1="6" y1="22" x2="94" y2="22" stroke="#1E3A5F" strokeWidth="1" strokeDasharray="3 2" />
                    <line
                      x1="6"
                      y1={22 + tiltSlope}
                      x2="94"
                      y2={22 - tiltSlope}
                      stroke="#FBBF24"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                    />
                    <circle cx="50" cy="22" r="2.6" fill="#ECFEFF" />
                  </svg>
                </div>

                {/* M/S Stereo Width Field */}
                <div className="bg-[#061320] border border-[#143554] rounded-[2px] p-1.5 flex flex-col justify-between">
                  <div className="flex justify-between text-[9.5px]">
                    <span className="text-[#7DD3FC]">M/S WIDTH</span>
                    <span className="text-[#38BDF8] font-bold">{Math.round(msWidth)}%</span>
                  </div>
                  <div className="relative flex-1 flex items-center justify-center">
                    <div
                      className="h-5 rounded-full border border-[#38BDF8] bg-[#38BDF8]/20 transition-all"
                      style={{ width: `${Math.max(12, Math.min(96, (msWidth / 200) * 96))}%` }}
                    />
                    <div className="absolute inset-y-1 w-[1.5px] bg-[#ECFEFF]/80" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 shrink-0">
                <div className="bg-[#061320] border border-[#143554] rounded-[2px] px-1.5 py-1">
                  <div className="flex justify-between text-[9.5px]">
                    <span className="text-[#7DD3FC]">GAIN</span>
                    <span className="text-[#ECFEFF] font-bold">{gainDb >= 0 ? '+' : ''}{gainDb.toFixed(1)}dB</span>
                  </div>
                  <div className="relative h-1.5 bg-[#040C16] rounded-[1px] overflow-hidden mt-0.5">
                    <div className="absolute inset-y-0 left-1/2 w-[1px] bg-[#64748B]" />
                    <div
                      className="absolute inset-y-0 bg-[#22D3EE]"
                      style={{ left: `${Math.min(50, gainNorm)}%`, width: `${Math.abs(gainNorm - 50)}%` }}
                    />
                  </div>
                </div>
                <div className="bg-[#061320] border border-[#143554] rounded-[2px] px-1.5 py-1">
                  <div className="flex justify-between text-[9.5px]">
                    <span className="text-[#7DD3FC]">PUNCH</span>
                    <span className="text-[#A78BFA] font-bold">{Math.round(punch)}%</span>
                  </div>
                  <div className="h-1.5 bg-[#040C16] rounded-[1px] overflow-hidden mt-0.5">
                    <div className="h-full bg-[#A78BFA]" style={{ width: `${Math.max(0, Math.min(100, punch))}%` }} />
                  </div>
                </div>
              </div>
            </div>
          );
        }

        if (subIdx === 2) {
          const channels = [
            { name: 'SYNTH', val: state.synthLvl, muted: state.stemMutes.synth, color: '#22D3EE', grp: 'A' },
            { name: 'PROG', val: state.progLvl, muted: state.stemMutes.chord, color: '#A78BFA', grp: 'C' },
            { name: 'ARP', val: state.arpLvl, muted: state.stemMutes.arp, color: '#38BDF8', grp: 'B' },
            { name: 'DRUMS', val: state.drmLvl, muted: state.stemMutes.drums, color: '#F59E0B', grp: 'D' },
          ];
          return (
            <div className="h-full p-2 flex flex-col justify-between gap-1 font-mono">
              {homeHeader}
              <div className="grid grid-cols-4 gap-2.5 flex-1 items-end px-2 py-1">
                {channels.map((ch) => (
                  <div key={ch.name} className="flex flex-col items-center h-full justify-end gap-1">
                    <span className={`text-[13.5px] font-bold tabular-nums ${ch.muted ? 'text-[#F87171]' : 'text-[#ECFEFF]'}`}>
                      {ch.muted ? 'MUTE' : `${Math.round(ch.val)}%`}
                    </span>
                    <div className="w-full max-w-[46px] flex-1 bg-[#081523] border border-[#163854] rounded-[2px] flex flex-col justify-end overflow-hidden p-[2px]">
                      <div
                        className="w-full rounded-[1px] transition-all"
                        style={{
                          height: `${Math.max(2, Math.min(100, ch.val))}%`,
                          backgroundColor: ch.muted ? '#475569' : ch.color,
                        }}
                      />
                    </div>
                    <span className="text-[10.5px] text-[#94A3B8]">
                      {ch.name} <span className="text-[#64748B]">({ch.grp})</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        // PATCH PERF (1/3) — Dual filter curve PLUS live Web Audio oscilloscope overlay!
        return (
          <div className="h-full p-2 flex flex-col justify-between gap-1">
            {homeHeader}
            <div className="relative flex-1 min-h-0 rounded-[4px] overflow-hidden border border-[#163854]/60">
              <div className="absolute inset-0">
                <DualFilterCurve
                  f1Cutoff={patch.f1Cutoff}
                  f1Res={patch.f1Res}
                  f2Cutoff={patch.f2Cutoff}
                  f2Res={patch.f2Res}
                  route={patch.filterRoute}
                  f1Type={patch.f1Type ?? 0}
                  f2Type={patch.f2Type ?? 0}
                />
              </div>
              <div className="absolute inset-x-0 bottom-[18px] top-[26px] opacity-85">
                <LiveScopeCanvas color="#ECFEFF" />
              </div>
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-[#94A3B8]">
              <span>{OSC_WAVE_NAMES[patch.oscWave % 6]} · {patch.unison}x · {FILTER_ROUTE_NAMES[patch.filterRoute % 3]}</span>
              <span className="text-[#67E8F9] font-semibold">4D U/D: {activeEngine}</span>
            </div>
          </div>
        );
      }
    }
  };

  // ===================== RIGHT DISPLAY: PRESET BROWSER (when 4D encoder clicked) =====================
  const renderPresetBrowser = () => {
    const engineSelected = state.browserCursor === -2;
    const bankSelected = state.browserCursor === -1;
    const editingEngine = engineSelected && state.browserEditingHeading;
    const editingBank = bankSelected && state.browserEditingHeading;

    return (
      <div className="h-full p-2 flex flex-col justify-between font-mono gap-1">
        <div
          className={`flex items-center justify-between px-2 py-1 rounded-[2px] border text-[11.5px] ${
            editingEngine
              ? 'bg-[#78350F] border-[#FBBF24] text-[#FEF3C7]'
              : engineSelected
              ? 'bg-[#0E7490] border-white text-white'
              : 'bg-[#071524] border-[#13324D] text-[#7DD3FC]'
          }`}
        >
          <span className="font-bold">ENGINE</span>
          <span className="font-bold tracking-wide">
            {editingEngine ? '◄ ' : ''}
            {activeEngine}
            {editingEngine ? ' ►' : ''}
          </span>
        </div>

        <div
          className={`flex items-center justify-between px-2 py-1 rounded-[2px] border text-[11.5px] ${
            editingBank
              ? 'bg-[#78350F] border-[#FBBF24] text-[#FEF3C7]'
              : bankSelected
              ? 'bg-[#0E7490] border-white text-white'
              : 'bg-[#071524] border-[#13324D] text-[#7DD3FC]'
          }`}
        >
          <span className="font-bold">BANK</span>
          <span className="font-bold">
            {editingBank ? '◄ ' : ''}
            {activeBank.id} · {activeBank.name}
            {editingBank ? ' ►' : ''}
          </span>
        </div>

        <div className="flex-1 min-h-0 flex flex-col gap-1 overflow-hidden">
          {(() => {
            const c = Math.max(0, state.browserCursor);
            const start = Math.max(0, Math.min(Math.max(0, bankPresets.length - 6), c - 2));
            return bankPresets.slice(start, start + 6).map((p, i) => {
              const idx = start + i;
              const isCursor = state.browserCursor === idx;
              const isBackup =
                state.browserBackup &&
                state.browserBackup.bankIdx === state.bankIdx &&
                state.browserBackup.presetIdx === idx;
              return (
                <div
                  key={`${activeBank.id}-br-${idx}-${p.name}`}
                  className={`flex items-center justify-between px-2 py-1 rounded-[2px] border text-[11.5px] ${
                    isCursor
                      ? 'bg-[#0E7490] border-white text-white font-bold shadow-[0_0_8px_rgba(34,211,238,0.35)]'
                      : 'bg-[#050E18] border-[#112A42] text-[#94A3B8]'
                  }`}
                >
                  <span className="truncate">
                    {String(idx + 1).padStart(2, '0')}. {p.name}
                  </span>
                  <span className="text-[9.5px] shrink-0 ml-2 opacity-85">
                    {isCursor ? 'PREVIEW' : isBackup ? 'ORIG' : `${fmtHz(p.f1Cutoff)}Hz`}
                  </span>
                </div>
              );
            });
          })()}
        </div>

        <div className="text-[9.5px] text-[#7DD3FC]/90 text-center border-t border-[#12304A] pt-1 shrink-0 truncate">
          TURN: MOVE · CLICK: {engineSelected || bankSelected ? (state.browserEditingHeading ? 'DONE' : 'EDIT') : 'KEEP'} · &lt; LEFT: CANCEL · ◄► BANK · ▲▼ ENG
        </div>
      </div>
    );
  };

  const holdBars = Math.round(state.fileHoldProgress * 12);
  const holdBarText = `[${'#'.repeat(holdBars)}${'-'.repeat(12 - holdBars)}]`;
  const holdRemSec = Math.max(0, 2 - state.fileHoldProgress * 2).toFixed(1);

  const recHoldBars = Math.round(state.recHoldProgress * 12);
  const recHoldBarText = `[${'#'.repeat(recHoldBars)}${'-'.repeat(12 - recHoldBars)}]`;
  const recHoldRemSec = Math.max(0, 1 - state.recHoldProgress).toFixed(1);

  const activeDrumPattern = STARFISH_DRUM_PATTERNS[state.drumPatternIdx] || STARFISH_DRUM_PATTERNS[0];
  const activeKitName = DRUM_KIT_NAMES[state.drumKitIdx] || `KIT ${state.drumKitIdx + 1}`;
  const isPatternsMode = state.padPlayMode === 'patterns';
  const isSnapshotsMode = state.padPlayMode === 'snapshots';

  const pageAccent = isPatternsMode
    ? '#F59E0B'
    : isSnapshotsMode
    ? '#A78BFA'
    : state.page === 'SEQ'
    ? DRUM_VOICE_COLORS[state.seqDrumVoice % DRUM_VOICE_COLORS.length]
    : STARFISH_PAGE_COLORS[state.page] || '#22D3EE';

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 select-none pointer-events-none cursor-default">
      {/* DISPLAY A (LEFT): Full 480x272 Open Page + K1–K4 (or authentic Boot Splash on launch) */}
      <div
        className="relative aspect-[480/272] w-full bg-[#040B14] rounded-[2px] overflow-hidden border flex flex-col justify-between p-2 transition-colors"
        style={{ borderColor: `${pageAccent}77`, boxShadow: `0 0 18px ${pageAccent}18` }}
      >
        {state.bootStartMs !== null && state.bootUntilMs > Date.now() && (
          <div className="absolute inset-0 z-30 bg-[#040B14]">
            <StarfishBootSplashCanvas
              bootStartMs={state.bootStartMs}
              mascotIdx={state.bootMascotIdx}
              weatherIdx={state.bootWeatherIdx}
              jingleIdx={state.bootJingleIdx}
              presetName={state.bootPresetName || patch.name}
              accent={pageAccent}
            />
          </div>
        )}
        <TopButtonRow buttons={STARFISH_TOP_BUTTONS.slice(0, 4)} activePage={state.page} />

        <div className="flex items-center justify-between border-b border-[#164E63] pb-1 shrink-0 gap-1">
          <div className="flex items-center gap-1 min-w-0">
            <MiniStarfishCanvas
              themeIdx={state.gloTheme ?? 1}
              bpm={state.seqBpm}
              playing={state.seqPlaying}
              isSeq={state.page === 'SEQ'}
              resPeak={patch.f1Res >= 72 || patch.f2Res >= 72}
              drvPeak={patch.drive >= 54}
            />
            <span className="text-[13.5px] font-mono font-bold tracking-[0.12em] text-[#22D3EE]">
              STARFISH
            </span>
            <span className="text-[10.5px] font-mono px-2 py-[2px] rounded-[2px] bg-[#083344] border border-[#0E7490] text-[#ECFEFF] whitespace-nowrap">
              {hasMultipleSubPages ? `${state.page} ${activeSubIdx + 1}/${pageNames.length}` : state.page}
            </span>
            {isPatternsMode && (
              <span className="text-[10px] font-mono font-bold px-1 py-[1px] rounded-[2px] bg-[#78350F] border border-[#F59E0B] text-[#FEF3C7] whitespace-nowrap">
                PAT {activeDrumPattern.id}
              </span>
            )}
            {isSnapshotsMode && (
              <span className="text-[10px] font-mono font-bold px-1 py-[1px] rounded-[2px] bg-[#3B0764] border border-[#A78BFA] text-[#EDE9FE] whitespace-nowrap">
                SCENE
              </span>
            )}
            {state.chordsEnabled && state.gloChord > 0 && (
              <span className="text-[10px] font-mono font-bold px-1 py-[1px] rounded-[2px] bg-[#1E3A8A] border border-[#60A5FA] text-[#DBEAFE] whitespace-nowrap">
                CHD {GLO_CHORD_NAMES[state.gloChord]}
              </span>
            )}
          </div>
          <span className="text-[12px] font-mono font-semibold text-[#E2E8F0] truncate">
            {activeBank.id}:{state.presetIdx + 1} {patch.name}
          </span>
          <span
            className={`text-[11px] font-mono font-bold whitespace-nowrap ${
              state.recCountInLeft > 0
                ? 'text-[#FBBF24]'
                : state.seqRecording
                ? 'text-[#EF4444]'
                : state.recArmed
                ? 'text-[#F59E0B]'
                : heldNotes.length > 0
                ? 'text-[#22D3EE]'
                : state.seqPlaying
                ? 'text-[#22C55E]'
                : 'text-[#7DD3FC]'
            }`}
          >
            {state.recCountInLeft > 0
              ? `CNT ${state.recCountInLeft}`
              : state.seqRecording
              ? '● REC'
              : state.recArmed
              ? 'WAIT NOTE'
              : heldNotes.length > 0
              ? heldNotes.join(' ')
              : state.seqPlaying
              ? '▶ PLAY'
              : `${state.seqBpm} BPM`}
          </span>
        </div>

        <div className="relative flex-1 min-h-0 my-1 rounded-[2px] bg-[#050E18] border border-[#0F2942] overflow-hidden flex flex-col">
          <div className="flex-1 min-h-0 overflow-hidden">
            {renderPageBody(state.page, activeSubIdx, leftKnobs, 'left')}
          </div>
          {state.engineHudText && state.engineHudUntilMs > Date.now() && (
            <div className="absolute top-1.5 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-[2px] bg-[#040B14]/92 border border-[#F472B6] shadow-[0_0_12px_rgba(244,114,182,0.45)] font-mono text-[12px] font-bold text-[#FCE7F3] tracking-wider whitespace-nowrap">
              ALGO → {state.engineHudText}
            </div>
          )}
          {isPatternsMode && (
            <div className="shrink-0 bg-[#1C1206]/95 border-t border-[#F59E0B]/70 px-2 py-[3.5px] flex items-center justify-between text-[10px] font-mono">
              <span className="font-bold text-[#FDE68A]">
                PATTERN · P1–P8 GROOVES | K1–K8 KITS
              </span>
              <span className="text-[#FBBF24] font-bold truncate ml-1">
                {activeDrumPattern.id} {activeDrumPattern.name}
              </span>
            </div>
          )}
          {isSnapshotsMode && (
            <div className="shrink-0 bg-[#170C2B]/95 border-t border-[#A78BFA]/70 px-2 py-[3.5px] flex items-center justify-between text-[10px] font-mono">
              <span className="font-bold text-[#DDD6FE]">
                SCENE · S1–S8 RECALL / STORE
              </span>
              <span className="text-[#C4B5FD] font-bold">
                P1–8: RCL · P9–16: STR
              </span>
            </div>
          )}
        </div>

        <ParamStrip knobs={leftKnobs} startNum={1} accent={pageAccent} />
      </div>

      {/* DISPLAY B (RIGHT): Preset Browser OR Next Sub-Page + K5–K8 */}
      <div
        className="relative aspect-[480/272] w-full bg-[#040B14] rounded-[2px] overflow-hidden border flex flex-col justify-between p-2 transition-colors"
        style={{ borderColor: `${pageAccent}77`, boxShadow: `0 0 18px ${pageAccent}18` }}
      >
        <TopButtonRow buttons={STARFISH_TOP_BUTTONS.slice(4, 8)} activePage={state.page} />

        <div
          className={`flex items-center justify-between border-b pb-1 shrink-0 text-[11.5px] font-mono ${
            state.fileHoldProgress > 0
              ? 'border-[#F59E0B] text-[#FDE68A] font-bold'
              : state.recHoldProgress > 0
              ? 'border-[#EF4444] text-[#FCA5A5] font-bold'
              : state.browserOpen
              ? 'border-[#22D3EE] text-[#ECFEFF] font-bold'
              : isPatternsMode
              ? 'border-[#F59E0B] text-[#FDE68A] font-bold'
              : isSnapshotsMode
              ? 'border-[#A78BFA] text-[#DDD6FE] font-bold'
              : 'border-[#164E63] text-[#94A3B8]'
          }`}
        >
          {state.fileHoldProgress > 0 ? (
            <>
              <span>FILE HELD: QUIT IN {holdRemSec}s</span>
              <span>{holdBarText}</span>
            </>
          ) : state.recHoldProgress > 0 ? (
            <>
              <span>
                REC HELD: CLR {state.page === 'SEQ' ? 'DRUMS' : 'SYNTH'} IN {recHoldRemSec}s
              </span>
              <span>{recHoldBarText}</span>
            </>
          ) : state.browserOpen ? (
            <>
              <span className="text-[#22D3EE]">PRESET BROWSER</span>
              <span className="text-[#FDE68A]">
                {state.browserEditingHeading ? 'EDITING HEADING' : 'LIVE PREVIEW'}
              </span>
            </>
          ) : isPatternsMode ? (
            <>
              <span className="text-[#FDE68A]">
                {activeDrumPattern.id} {activeDrumPattern.name} · K{state.drumKitIdx + 1} {activeKitName}
              </span>
              <span className="text-[#F59E0B] shrink-0 ml-1">KEYBOARD: EXIT</span>
            </>
          ) : isSnapshotsMode ? (
            <>
              <span className="text-[#DDD6FE]">
                SCENE · S1–S8 RECALL / STORE
              </span>
              <span className="text-[#C4B5FD] shrink-0 ml-1">
                {state.activeSnapshotSlot !== null ? `ACT S${state.activeSnapshotSlot + 1}` : 'EMPTY'}
              </span>
            </>
          ) : showSeqGridOnRight ? (
            <>
              <span className="font-semibold truncate" style={{ color: pageAccent }}>
                8-TRACK DRUM GRID · {activeKitName}
              </span>
              <span className="text-[#94A3B8] shrink-0 ml-1">
                {state.seqBars}-BAR · {state.seqBpm} BPM
              </span>
            </>
          ) : (
            <>
              <span className="font-semibold truncate" style={{ color: visPalette.colors[0] }}>
                {isKitAuto ? `AUTO · ${visPalette.title}` : `${visPalIdx + 1}/10 · ${visPalette.title}`}
              </span>
              <span className="text-[#94A3B8] shrink-0 ml-1">
                {state.memoriseStatus === 'MEMORISED' ? 'SNAP · ' : ''}I{isIntAuto ? 'AUTO' : visInt} H{isHueAuto ? 'AUTO' : `${visHueDeg}°`} C{isChaosAuto ? 'AUTO' : visChaos}
              </span>
            </>
          )}
        </div>

        <div className="relative flex-1 min-h-0 my-1 rounded-[2px] bg-[#030811] border border-[#0F2942] overflow-hidden flex flex-col">
          <div className="relative flex-1 min-h-0 overflow-hidden">
            {state.browserOpen ? (
              renderPresetBrowser()
            ) : showSeqGridOnRight ? (
              renderPageBody('SEQ', activeSubIdx, leftKnobs, 'right')
            ) : (
              <>
                <StarfishVisualStage
                  sceneIdx={isKitAuto ? autoSceneIdx : rawVisPal}
                  kitAuto={isKitAuto}
                  intensity={isIntAuto ? 65 : visInt}
                  intensityAuto={isIntAuto}
                  hueShiftDeg={isHueAuto ? 0 : visHueDeg}
                  hueAuto={isHueAuto}
                  chaos={isChaosAuto ? 55 : visChaos}
                  chaosAuto={isChaosAuto}
                  lfoRate={patch.lfoRate}
                  lfoDepth={patch.lfoDepth}
                  shimmer={patch.shimmer}
                  playing={state.seqPlaying}
                  activeNoteCount={heldNotes.length}
                  onAutoSceneChange={setAutoSceneIdx}
                />
                <div className="absolute top-1 left-1.5 right-1.5 flex items-center justify-between text-[9px] font-mono text-[#E2E8F0]/80">
                  <span className="px-2 py-[2px] rounded-[2px] bg-[#030811]/75 border border-white/10">
                    {activeBank.id}:{state.presetIdx + 1} · {state.seqPlaying ? '▶ LIVE' : `${state.seqBpm} BPM`}
                    {anyVisAuto ? ' · AUTO' : ''}
                  </span>
                  <span className="px-2 py-[2px] rounded-[2px] bg-[#030811]/75 border border-white/10">
                    MAX RIGHT = AUTO MORPH
                  </span>
                </div>
              </>
            )}
          </div>
          {isPatternsMode && !state.browserOpen && (
            <div className="shrink-0 bg-[#1C1206]/95 border-t border-[#F59E0B]/70 px-1.5 py-[3.5px] grid grid-cols-8 gap-[2px] font-mono text-[9px]">
              {STARFISH_DRUM_PATTERNS.map((p, idx) => {
                const active = idx === state.drumPatternIdx;
                return (
                  <div
                    key={p.id}
                    className={`rounded-[1px] text-center py-[1px] font-bold truncate border ${
                      active
                        ? 'bg-[#F59E0B] border-white text-[#040B14]'
                        : 'bg-[#0C141F] border-[#F59E0B]/35 text-[#FDE68A]/80'
                    }`}
                  >
                    {p.id}
                  </div>
                );
              })}
            </div>
          )}
          {isSnapshotsMode && !state.browserOpen && (
            <div className="shrink-0 bg-[#170C2B]/95 border-t border-[#A78BFA]/70 px-1.5 py-[3.5px] grid grid-cols-8 gap-[2px] font-mono text-[9px]">
              {state.snapshotSlots.map((slot, idx) => {
                const isAct = state.activeSnapshotSlot === idx;
                return (
                  <div
                    key={idx}
                    className={`rounded-[1px] text-center py-[1px] font-bold truncate border ${
                      isAct
                        ? 'bg-[#A78BFA] border-white text-[#040B14]'
                        : slot
                        ? 'bg-[#2E1065] border-[#A78BFA]/60 text-[#EDE9FE]'
                        : 'bg-[#090D16] border-[#334155] text-[#64748B]'
                    }`}
                  >
                    S{idx + 1}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {!showSeqGridOnRight && (
          <ParamStrip knobs={rightKnobs} startNum={5} accent={visPalette.colors[0]} />
        )}
      </div>
    </div>
  );
};
