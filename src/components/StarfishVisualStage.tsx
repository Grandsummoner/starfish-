import React, { useEffect, useRef } from 'react';
import { maschineEngine } from '../audio/maschineEngine';

interface StarfishVisualStageProps {
  sceneIdx: number; // 0..9 (K5 ART KIT)
  kitAuto?: boolean; // true when K5 at extreme right (slow random dissolve across all 10 kits)
  intensity: number; // 0..100 (K6 INTENSITY + music reactivity)
  intensityAuto?: boolean; // true when K6 at extreme right (slow random intensity morph)
  hueShiftDeg: number; // 0..360 (K7 HUE color shift)
  hueAuto?: boolean; // true when K7 at extreme right (slow random hue drift)
  chaos: number; // 0..100 (K8 RANDOM CHAOS — 24 evolving events, fade/color/object shifts)
  chaosAuto?: boolean; // true when K8 at extreme right (slow random morph across all 24 chaos variables)
  lfoRate: number;
  lfoDepth: number;
  shimmer: number;
  playing: boolean;
  activeNoteCount: number;
  onAutoSceneChange?: (sceneIdx: number) => void;
}

interface DustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  phase: number;
  hueBias: number;
}

interface KoiFish {
  x: number;
  y: number;
  angle: number;
  speed: number;
  turnOffset: number;
  size: number;
  color: string;
  spotColor: string;
  tailPhase: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

// 24 distinct subtle, fading chaos events (max 1–3 active so the art stays atmospheric & uncrowded)
interface ChaosEvent {
  type: number; // 0..23
  age: number;
  duration: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  seed: number;
  hue: number;
}

function hash(seed: number, n: number): number {
  const x = Math.sin(seed * 127.1 + n * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function hsla(h: number, s: number, l: number, a: number): string {
  return `hsla(${(((h % 360) + 360) % 360).toFixed(1)}, ${s}%, ${l}%, ${clamp01(a).toFixed(3)})`;
}

export const StarfishVisualStage: React.FC<StarfishVisualStageProps> = ({
  sceneIdx,
  kitAuto = false,
  intensity,
  intensityAuto = false,
  hueShiftDeg,
  hueAuto = false,
  chaos,
  chaosAuto = false,
  lfoRate,
  lfoDepth,
  shimmer,
  playing,
  activeNoteCount,
  onAutoSceneChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timeRef = useRef(0);
  const lastNowRef = useRef<number | null>(null);
  const lastSceneRef = useRef(sceneIdx);
  const fadeAlphaRef = useRef(1);
  const smoothBassRef = useRef(0.14);
  const smoothMidRef = useRef(0.14);
  const smoothHighRef = useRef(0.12);
  const prevRawBassRef = useRef(0);
  const kickPulseRef = useRef(0);
  const chaosSeedRef = useRef(1);
  const hueDriftRef = useRef(0);
  const hueTargetRef = useRef(0);
  const itemModRef = useRef(0);
  const itemTargetRef = useRef(0);
  const trailFadeRef = useRef(0.28);
  const trailTargetRef = useRef(0.28);
  const nextEventTimerRef = useRef(1.8);
  const eventsRef = useRef<ChaosEvent[]>([]);
  const particlesRef = useRef<DustParticle[]>([]);
  const koiRef = useRef<KoiFish[]>([]);
  const ripplesRef = useRef<Ripple[]>([]);
  const boltAlphaRef = useRef(0);
  const boltXRef = useRef(0.5);
  const boltTimerRef = useRef(1.4);

  // Smooth AUTO morph states (extreme right detent on K5–K8)
  const autoSceneRef = useRef(Math.max(0, Math.min(9, Math.round(sceneIdx))));
  const autoScenePendingRef = useRef<number | null>(null);
  const autoSceneTimerRef = useRef(12);
  const autoIntCurRef = useRef(Math.max(0, Math.min(100, intensity)));
  const autoIntTargetRef = useRef(65);
  const autoIntTimerRef = useRef(6);
  const autoHueCurRef = useRef(hueShiftDeg);
  const autoHueTargetRef = useRef(hueShiftDeg);
  const autoHueTimerRef = useRef(5);
  const autoChaosCurRef = useRef(Math.max(0, Math.min(100, chaos)));
  const autoChaosTargetRef = useRef(55);
  const autoChaosTimerRef = useRef(5.5);
  const autoChaosDeckRef = useRef<number[]>([]);
  const onAutoSceneChangeRef = useRef(onAutoSceneChange);
  onAutoSceneChangeRef.current = onAutoSceneChange;

  // Initialize smooth persistent particle/koi pools once
  useEffect(() => {
    const pts: DustParticle[] = [];
    for (let i = 0; i < 180; i++) {
      pts.push({
        x: Math.random(),
        y: Math.random(),
        vx: 0.02 + Math.random() * 0.07,
        vy: -0.02 - Math.random() * 0.07,
        size: 0.6 + Math.random() * 2.2,
        life: Math.random(),
        phase: Math.random() * Math.PI * 2,
        hueBias: Math.random(),
      });
    }
    particlesRef.current = pts;

    koiRef.current = [
      { x: 0.24, y: 0.36, angle: 0.35, speed: 0.044, turnOffset: 0.1, size: 1.0, color: '#FB7185', spotColor: '#FFF7ED', tailPhase: 0 },
      { x: 0.66, y: 0.62, angle: -2.1, speed: 0.038, turnOffset: 1.9, size: 0.88, color: '#F59E0B', spotColor: '#FFFFFF', tailPhase: 1.6 },
      { x: 0.46, y: 0.27, angle: 1.7, speed: 0.034, turnOffset: 3.4, size: 0.78, color: '#FEF3C7', spotColor: '#EF4444', tailPhase: 3.1 },
      { x: 0.78, y: 0.33, angle: 2.6, speed: 0.04, turnOffset: 4.5, size: 0.72, color: '#F97316', spotColor: '#1E293B', tailPhase: 4.4 },
      { x: 0.35, y: 0.72, angle: -0.6, speed: 0.036, turnOffset: 5.7, size: 0.68, color: '#F472B6', spotColor: '#FFFFFF', tailPhase: 2.4 },
      { x: 0.85, y: 0.75, angle: 3.1, speed: 0.042, turnOffset: 0.8, size: 0.76, color: '#38BDF8', spotColor: '#E0F2FE', tailPhase: 0.9 },
    ];
    ripplesRef.current = [];
  }, []);

  // Crisp HiDPI / Retina resize observer (zero blurry pixel stretching!)
  useEffect(() => {
    const el = containerRef.current;
    const canvas = canvasRef.current;
    if (!el || !canvas) return;

    const resize = () => {
      const rect = el.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const targetW = Math.max(640, Math.round(rect.width * dpr));
      const targetH = Math.max(288, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Smooth cross-fade dissolve when changing manual scenes
  useEffect(() => {
    if (!kitAuto && lastSceneRef.current !== sceneIdx) {
      lastSceneRef.current = sceneIdx;
      autoSceneRef.current = ((Math.round(sceneIdx) % 10) + 10) % 10;
      autoScenePendingRef.current = null;
      fadeAlphaRef.current = 0.92;
      ripplesRef.current = [];
      boltAlphaRef.current = 0;
      eventsRef.current = [];
      hueTargetRef.current = 0;
    }
  }, [sceneIdx, kitAuto]);

  useEffect(() => {
    let raf = 0;
    const freqBuf = new Uint8Array(128);

    const drawNextDeckChaosType = () => {
      if (autoChaosDeckRef.current.length === 0) {
        // Fisher-Yates shuffle across all 24 chaos event types so none are starved or repeated immediately
        const deck = Array.from({ length: 24 }, (_, i) => i);
        for (let i = deck.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [deck[i], deck[j]] = [deck[j], deck[i]];
        }
        autoChaosDeckRef.current = deck;
      }
      return autoChaosDeckRef.current.pop() ?? 0;
    };

    const spawnChaosEvent = (chaosN: number, forcedType?: number) => {
      if (eventsRef.current.length >= (chaosN > 0.65 ? 3 : 2)) return;
      const type = forcedType ?? (chaosAuto ? drawNextDeckChaosType() : Math.floor(Math.random() * 24));
      const duration = 2.8 + Math.random() * 4.4;
      const fromLeft = Math.random() > 0.5;
      eventsRef.current.push({
        type,
        age: 0,
        duration,
        x: fromLeft ? -0.08 : 1.08,
        y: 0.14 + Math.random() * 0.68,
        vx: (fromLeft ? 1 : -1) * (0.09 + Math.random() * 0.16),
        vy: (Math.random() - 0.5) * 0.08,
        size: 0.65 + Math.random() * 0.9,
        seed: Math.random() * 999,
        hue: Math.random() * 360,
      });

      // Global mood drifts triggered gently by chaos
      if (type === 0) hueTargetRef.current = (Math.random() - 0.5) * (95 * chaosN + 35);
      if (type === 1) trailTargetRef.current = 0.06 + Math.random() * 0.14;
      if (type === 20) itemTargetRef.current = (Math.random() - 0.5) * 2.2;
    };

    const drawChaosEvent = (
      ctx: CanvasRenderingContext2D,
      ev: ChaosEvent,
      w: number,
      h: number,
      t: number,
      bE: number,
      intN: number,
      canvas: HTMLCanvasElement
    ) => {
      const p = clamp01(ev.age / ev.duration);
      // Silky fade-in / hold / fade-out envelope (never pops harshly!)
      const alpha = Math.sin(p * Math.PI) * (0.38 + intN * 0.52);
      const ex = (ev.x + ev.vx * ev.age) * w;
      const ey = (ev.y + ev.vy * ev.age + Math.sin(ev.age * 1.4 + ev.seed) * 0.025) * h;
      const unit = Math.min(w, h) * 0.12 * ev.size;

      ctx.save();
      switch (ev.type) {
        case 0: // Color temperature wash
          ctx.fillStyle = hsla(ev.hue, 75, 55, alpha * 0.14);
          ctx.fillRect(0, 0, w, h);
          break;
        case 1: // Slow luminous persistence aura
          ctx.fillStyle = hsla(ev.hue, 65, 65, alpha * 0.08);
          ctx.fillRect(0, 0, w, h);
          break;
        case 2: { // Drifting mist bank
          const mx = (0.1 + p * 0.8) * w;
          const my = h * (0.58 + Math.sin(ev.seed) * 0.16);
          const g = ctx.createRadialGradient(mx, my, 4, mx, my, unit * 3.8);
          g.addColorStop(0, `rgba(226, 232, 240, ${(alpha * 0.22).toFixed(3)})`);
          g.addColorStop(1, 'rgba(226, 232, 240, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
          break;
        }
        case 3: { // Shooting comet with curved tail
          const cx = (ev.vx > 0 ? -0.1 + p * 1.25 : 1.1 - p * 1.25) * w;
          const cy = (0.1 + p * 0.48) * h;
          const dir = ev.vx > 0 ? -1 : 1;
          const tg = ctx.createLinearGradient(cx, cy, cx + dir * unit * 2.4, cy - unit * 0.9);
          tg.addColorStop(0, hsla(ev.hue, 90, 88, alpha * 0.95));
          tg.addColorStop(1, hsla(ev.hue, 80, 60, 0));
          ctx.strokeStyle = tg;
          ctx.lineWidth = Math.max(1.8, unit * 0.08);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + dir * unit * 2.4, cy - unit * 0.9);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(2, unit * 0.1), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
          ctx.fill();
          break;
        }
        case 4: { // Passing bird silhouettes
          ctx.strokeStyle = `rgba(226, 232, 240, ${(alpha * 0.65).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.2, unit * 0.045);
          for (let i = 0; i < 4; i++) {
            const bx = ex - i * unit * 0.48;
            const by = ey + (i % 2 === 0 ? -1 : 1) * i * unit * 0.2;
            const flap = Math.sin(t * 7.5 + i * 1.4 + ev.seed) * unit * 0.22;
            ctx.beginPath();
            ctx.moveTo(bx - unit * 0.28, by + flap);
            ctx.quadraticCurveTo(bx - unit * 0.1, by - unit * 0.12, bx, by);
            ctx.quadraticCurveTo(bx + unit * 0.1, by - unit * 0.12, bx + unit * 0.28, by + flap);
            ctx.stroke();
          }
          break;
        }
        case 5: { // Iridescent drifting glass orb
          const r = unit * (0.45 + bE * 0.18);
          const og = ctx.createRadialGradient(ex - r * 0.3, ey - r * 0.3, r * 0.08, ex, ey, r);
          og.addColorStop(0, `rgba(255,255,255,${(alpha * 0.72).toFixed(3)})`);
          og.addColorStop(0.55, hsla(ev.hue, 80, 68, alpha * 0.26));
          og.addColorStop(1, hsla(ev.hue + 60, 85, 62, 0));
          ctx.fillStyle = og;
          ctx.beginPath();
          ctx.arc(ex, ey, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = hsla(ev.hue + 40, 85, 82, alpha * 0.55);
          ctx.lineWidth = 1.2;
          ctx.stroke();
          break;
        }
        case 6: { // Eclipse halo ring
          const r = unit * (1.2 + bE * 0.3);
          const cx = w * (0.28 + hash(ev.seed, 1) * 0.44);
          const cy = h * (0.28 + hash(ev.seed, 2) * 0.26);
          const eg = ctx.createRadialGradient(cx, cy, r * 0.88, cx, cy, r * 1.45);
          eg.addColorStop(0, hsla(ev.hue, 85, 76, alpha * 0.65));
          eg.addColorStop(1, hsla(ev.hue, 85, 60, 0));
          ctx.fillStyle = eg;
          ctx.beginPath();
          ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(3, 6, 14, ${(alpha * 0.78).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 7: { // Falling petals / blossoms
          for (let i = 0; i < 9; i++) {
            const px = (hash(ev.seed, i * 3) + p * 0.22 + Math.sin(t * 1.6 + i) * 0.04) * w;
            const py = ((hash(ev.seed, i * 3 + 1) * 0.4 - 0.1 + p * 1.25) % 1.2) * h;
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(t * 2 + i);
            ctx.fillStyle = hsla(ev.hue + i * 8, 82, 76, alpha * 0.78);
            ctx.beginPath();
            ctx.ellipse(0, 0, unit * 0.18, unit * 0.09, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          break;
        }
        case 8: { // Rising warm lanterns
          for (let i = 0; i < 5; i++) {
            const lx = (0.12 + hash(ev.seed, i) * 0.76 + Math.sin(t * 0.8 + i) * 0.025) * w;
            const ly = (1.05 - p * (0.75 + hash(ev.seed, i + 9) * 0.5)) * h;
            const lg = ctx.createRadialGradient(lx, ly, 1, lx, ly, unit * 0.42);
            lg.addColorStop(0, `rgba(255, 244, 196, ${(alpha * 0.85).toFixed(3)})`);
            lg.addColorStop(0.5, `rgba(251, 146, 60, ${(alpha * 0.38).toFixed(3)})`);
            lg.addColorStop(1, 'rgba(251, 146, 60, 0)');
            ctx.fillStyle = lg;
            ctx.beginPath();
            ctx.arc(lx, ly, unit * 0.42, 0, Math.PI * 2);
            ctx.fill();
          }
          break;
        }
        case 9: { // Sonar energy ring
          const r = Math.max(8, p * Math.max(w, h) * 0.62);
          ctx.beginPath();
          ctx.arc(w * 0.5, h * 0.5, r, 0, Math.PI * 2);
          ctx.strokeStyle = hsla(ev.hue, 88, 72, (1 - p) * alpha * 0.7);
          ctx.lineWidth = 1.6 + (1 - p) * 2.5;
          ctx.stroke();
          break;
        }
        case 10: { // Soft starburst bloom
          const sx = w * (0.2 + hash(ev.seed, 4) * 0.6);
          const sy = h * (0.2 + hash(ev.seed, 5) * 0.4);
          const r = unit * (1.5 + p * 1.4);
          const bg = ctx.createRadialGradient(sx, sy, 2, sx, sy, r);
          bg.addColorStop(0, `rgba(255,255,255,${(alpha * 0.78).toFixed(3)})`);
          bg.addColorStop(0.35, hsla(ev.hue, 85, 70, alpha * 0.36));
          bg.addColorStop(1, hsla(ev.hue, 85, 60, 0));
          ctx.fillStyle = bg;
          ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
          break;
        }
        case 11: { // Drifting ringed planet
          const px = (0.15 + hash(ev.seed, 6) * 0.7 + (p - 0.5) * 0.08) * w;
          const py = (0.22 + hash(ev.seed, 7) * 0.25) * h;
          const pr = unit * 0.72;
          ctx.globalAlpha = alpha * 0.62;
          ctx.fillStyle = hsla(ev.hue, 50, 48, 0.75);
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(-0.28);
          ctx.scale(1.9, 0.38);
          ctx.strokeStyle = hsla(ev.hue + 40, 75, 80, 0.85);
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, pr * 1.15, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          break;
        }
        case 12: { // Rotating prism shard
          ctx.translate(ex, ey);
          ctx.rotate(t * 1.4 + ev.seed);
          const sr = unit * 0.62;
          ctx.beginPath();
          ctx.moveTo(0, -sr);
          ctx.lineTo(sr * 0.56, 0);
          ctx.lineTo(0, sr * 0.85);
          ctx.lineTo(-sr * 0.56, 0);
          ctx.closePath();
          ctx.fillStyle = hsla(ev.hue, 88, 72, alpha * 0.28);
          ctx.fill();
          ctx.strokeStyle = hsla(ev.hue + 30, 95, 86, alpha * 0.82);
          ctx.lineWidth = 1.5;
          ctx.stroke();
          break;
        }
        case 13: { // Graceful manta / glider silhouette
          ctx.translate(ex, ey);
          if (ev.vx < 0) ctx.scale(-1, 1);
          const wing = Math.sin(t * 3.1 + ev.seed) * unit * 0.18;
          ctx.fillStyle = `rgba(6, 12, 24, ${(alpha * 0.68).toFixed(3)})`;
          ctx.strokeStyle = hsla(ev.hue, 80, 75, alpha * 0.55);
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(unit * 0.85, 0);
          ctx.quadraticCurveTo(unit * 0.15, -unit * 0.55 + wing, -unit * 0.45, -unit * 0.1 + wing * 0.5);
          ctx.lineTo(-unit * 1.05, 0);
          ctx.lineTo(-unit * 0.45, unit * 0.1 - wing * 0.5);
          ctx.quadraticCurveTo(unit * 0.15, unit * 0.55 - wing, unit * 0.85, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          break;
        }
        case 14: { // Guest aurora ribbon across any scene
          const baseY = h * (0.24 + hash(ev.seed, 2) * 0.34);
          for (let x = 0; x < w; x += 4) {
            const nx = x / w;
            const wy = baseY + Math.sin(nx * 6 + t * 0.9 + ev.seed) * unit * 0.55;
            const hg = ctx.createLinearGradient(x, wy - unit * 1.2, x, wy + unit * 0.4);
            hg.addColorStop(0, hsla(ev.hue, 85, 65, 0));
            hg.addColorStop(0.55, hsla(ev.hue, 85, 68, alpha * 0.28));
            hg.addColorStop(1, hsla(ev.hue + 45, 85, 65, 0));
            ctx.fillStyle = hg;
            ctx.fillRect(x, wy - unit * 1.2, 4.5, unit * 1.6);
          }
          break;
        }
        case 15: { // Twin thin orbital rings
          ctx.translate(w * 0.5, h * 0.5);
          for (let r = 0; r < 2; r++) {
            ctx.save();
            ctx.rotate(t * (r === 0 ? 0.3 : -0.25) + r * 1.1 + ev.seed);
            ctx.scale(1.85, 0.42 + r * 0.14);
            ctx.strokeStyle = hsla(ev.hue + r * 80, 88, 78, alpha * 0.55);
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.arc(0, 0, Math.min(w, h) * (0.34 + bE * 0.08), 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
          break;
        }
        case 16: { // Shimmering diagonal rain squall veil
          ctx.strokeStyle = hsla(ev.hue, 60, 84, alpha * 0.32);
          ctx.lineWidth = 1;
          for (let i = 0; i < 36; i++) {
            const rx = ((hash(ev.seed, i) + t * 0.18) % 1) * w;
            const ry = ((hash(ev.seed, i + 40) + t * 0.72) % 1) * h;
            ctx.beginPath();
            ctx.moveTo(rx, ry);
            ctx.lineTo(rx - 10, ry + 26);
            ctx.stroke();
          }
          break;
        }
        case 17: { // Subtle chromatic halo pulse
          ctx.globalCompositeOperation = 'screen';
          const grad = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.55);
          grad.addColorStop(0, hsla(ev.hue, 95, 65, alpha * 0.12));
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
          break;
        }
        case 18: { // Faint horizon mirror shimmer echo
          ctx.globalAlpha = alpha * 0.22;
          ctx.translate(0, h);
          ctx.scale(1, -0.5);
          ctx.drawImage(canvas, 0, 0, w, h);
          break;
        }
        case 19: { // Fine sacred dodecagon halo
          ctx.translate(w / 2, h / 2);
          ctx.rotate(t * 0.25 + ev.seed);
          const sides = 12;
          const r = Math.min(w, h) * (0.28 + p * 0.18 + bE * 0.08);
          ctx.beginPath();
          for (let i = 0; i <= sides; i++) {
            const a = (i / sides) * Math.PI * 2;
            if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
            else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          ctx.strokeStyle = hsla(ev.hue, 85, 78, alpha * 0.5);
          ctx.lineWidth = 1.2;
          ctx.stroke();
          break;
        }
        case 20: // Item morph indicator ripple (soft veil while scene item density changes)
          ctx.fillStyle = hsla(ev.hue, 50, 75, alpha * 0.06);
          ctx.fillRect(0, 0, w, h);
          break;
        case 21: { // Firefly constellation linking with delicate hairlines
          const ptsArr: { x: number; y: number }[] = [];
          for (let i = 0; i < 6; i++) {
            ptsArr.push({
              x: (0.2 + hash(ev.seed, i * 2) * 0.6 + Math.sin(t * 0.9 + i) * 0.04) * w,
              y: (0.2 + hash(ev.seed, i * 2 + 1) * 0.58 + Math.cos(t * 0.8 + i) * 0.04) * h,
            });
          }
          ctx.strokeStyle = hsla(ev.hue, 88, 80, alpha * 0.28);
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ptsArr.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.stroke();
          ptsArr.forEach((pt) => {
            ctx.fillStyle = hsla(ev.hue, 95, 88, alpha * 0.9);
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 2.4 + bE * 2, 0, Math.PI * 2);
            ctx.fill();
          });
          break;
        }
        case 22: { // Floating warm lens bokeh rings
          for (let i = 0; i < 4; i++) {
            const bx = (0.14 + hash(ev.seed, i) * 0.72 + Math.sin(t * 0.35 + i) * 0.03) * w;
            const by = (0.2 + hash(ev.seed, i + 12) * 0.6) * h;
            const br = unit * (0.4 + hash(ev.seed, i + 20) * 0.65);
            ctx.strokeStyle = hsla(ev.hue + i * 24, 80, 78, alpha * 0.22);
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(bx, by, br, 0, Math.PI * 2);
            ctx.stroke();
          }
          break;
        }
        case 23:
        default: { // Delicate analog film dust & golden speck drift
          for (let i = 0; i < 16; i++) {
            const dx = hash(ev.seed + Math.floor(t * 2), i) * w;
            const dy = hash(ev.seed + Math.floor(t * 2), i + 30) * h;
            ctx.fillStyle = `rgba(255, 250, 235, ${(alpha * 0.42 * Math.random()).toFixed(3)})`;
            ctx.fillRect(dx, dy, 1.8, 1.8);
          }
          break;
        }
      }
      ctx.restore();
    };

    const draw = (now: number) => {
      const dt = lastNowRef.current === null ? 0.016 : Math.min(0.05, (now - lastNowRef.current) / 1000);
      lastNowRef.current = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;

          // K5 AUTO: very slow random dissolve across all 10 visual kits (every ~13–20s)
          if (kitAuto) {
            if (autoScenePendingRef.current !== null) {
              // Gentle fade-out dissolve before swapping scene
              fadeAlphaRef.current = Math.min(1, fadeAlphaRef.current + dt * 0.82);
              if (fadeAlphaRef.current >= 0.98) {
                autoSceneRef.current = autoScenePendingRef.current;
                autoScenePendingRef.current = null;
                ripplesRef.current = [];
                boltAlphaRef.current = 0;
                eventsRef.current = [];
                chaosSeedRef.current = Math.random() * 99 + 1;
                onAutoSceneChangeRef.current?.(autoSceneRef.current);
              }
            } else {
              autoSceneTimerRef.current -= dt;
              if (autoSceneTimerRef.current <= 0) {
                let nextPick = Math.floor(Math.random() * 10);
                if (nextPick === autoSceneRef.current) nextPick = (nextPick + 1 + Math.floor(Math.random() * 9)) % 10;
                autoScenePendingRef.current = nextPick;
                autoSceneTimerRef.current = 13 + Math.random() * 7;
              }
            }
          } else {
            autoScenePendingRef.current = null;
          }

          // K6 AUTO: very slow random intensity morph between 22% and 96%
          if (intensityAuto) {
            autoIntTimerRef.current -= dt;
            if (autoIntTimerRef.current <= 0) {
              autoIntTargetRef.current = 22 + Math.random() * 74;
              autoIntTimerRef.current = 7 + Math.random() * 6;
            }
            autoIntCurRef.current += (autoIntTargetRef.current - autoIntCurRef.current) * Math.min(1, dt * 0.28);
          } else {
            autoIntCurRef.current += (intensity - autoIntCurRef.current) * Math.min(1, dt * 4);
          }

          // K7 AUTO: very slow random hue glide across 0°..360° (shortest-arc wrap!)
          if (hueAuto) {
            autoHueTimerRef.current -= dt;
            if (autoHueTimerRef.current <= 0) {
              autoHueTargetRef.current = Math.random() * 360;
              autoHueTimerRef.current = 6.5 + Math.random() * 6.5;
            }
            const deltaHue = ((autoHueTargetRef.current - autoHueCurRef.current + 540) % 360) - 180;
            autoHueCurRef.current = (autoHueCurRef.current + deltaHue * Math.min(1, dt * 0.26) + 360) % 360;
          } else {
            const deltaHue = ((hueShiftDeg - autoHueCurRef.current + 540) % 360) - 180;
            autoHueCurRef.current = (autoHueCurRef.current + deltaHue * Math.min(1, dt * 5) + 360) % 360;
          }

          // K8 AUTO: very slow random morph across chaos amount + all 24 variables/density/fade
          if (chaosAuto) {
            autoChaosTimerRef.current -= dt;
            if (autoChaosTimerRef.current <= 0) {
              autoChaosTargetRef.current = 18 + Math.random() * 80;
              itemTargetRef.current = (Math.random() - 0.5) * 2.4;
              trailTargetRef.current = 0.08 + Math.random() * 0.24;
              hueTargetRef.current = (Math.random() - 0.5) * 110;
              autoChaosTimerRef.current = 5.5 + Math.random() * 6;
            }
            autoChaosCurRef.current += (autoChaosTargetRef.current - autoChaosCurRef.current) * Math.min(1, dt * 0.3);
          } else {
            autoChaosCurRef.current += (chaos - autoChaosCurRef.current) * Math.min(1, dt * 4);
          }

          const effIntensity = clamp01(autoIntCurRef.current / 100);
          const intN = effIntensity;
          const flowN = 0.45 + intN * 0.25;
          const chaosN = clamp01(autoChaosCurRef.current / 100);
          const morphN = clamp01(intN * 0.72 + chaosN * 0.28);
          const activeScene = kitAuto
            ? autoSceneRef.current
            : ((Math.round(sceneIdx) % 10) + 10) % 10;

          // Smooth exponential interpolation of chaos mood shifts (zero stepping!)
          hueDriftRef.current += (hueTargetRef.current - hueDriftRef.current) * Math.min(1, dt * 0.65);
          itemModRef.current += (itemTargetRef.current - itemModRef.current) * Math.min(1, dt * 0.55);
          trailFadeRef.current += (trailTargetRef.current - trailFadeRef.current) * Math.min(1, dt * 0.75);
          const targetBaseTrail = 0.34 - flowN * 0.16;
          trailTargetRef.current += (targetBaseTrail - trailTargetRef.current) * Math.min(1, dt * 0.25);
          hueTargetRef.current *= Math.pow(0.92, dt);

          // Live Web Audio FFT analysis + sharp transient onset detector
          let bass = 0;
          let mid = 0;
          let high = 0;
          const analyser = maschineEngine.getAnalyser();
          if (analyser) {
            analyser.getByteFrequencyData(freqBuf);
            for (let i = 0; i < 10; i++) bass += freqBuf[i];
            for (let i = 10; i < 42; i++) mid += freqBuf[i];
            for (let i = 42; i < 96; i++) high += freqBuf[i];
            bass /= 10 * 255;
            mid /= 32 * 255;
            high /= 54 * 255;
          }

          const bassDelta = Math.max(0, bass - prevRawBassRef.current);
          prevRawBassRef.current = bass;
          if (bassDelta > 0.042 || (activeNoteCount > 0 && Math.random() < 0.06)) {
            kickPulseRef.current = Math.min(1, Math.max(kickPulseRef.current, bassDelta * 6.5 + 0.25));
            if (activeScene === 1 && ripplesRef.current.length < 16) {
              ripplesRef.current.push({
                x: 0.12 + Math.random() * 0.76,
                y: 0.16 + Math.random() * 0.68,
                r: 2,
                maxR: 34 + intN * 52 + bass * 46,
                alpha: 0.68 + intN * 0.26,
              });
            }
            if (activeScene === 8 && (bassDelta > 0.07 || Math.random() < chaosN * 0.35)) {
              boltAlphaRef.current = Math.min(1, 0.72 + intN * 0.28);
              boltXRef.current = 0.14 + Math.random() * 0.72;
            }
            // Music hits occasionally summon a subtle chaos event when K8 > 10%
            if (chaosN > 0.1 && Math.random() < chaosN * 0.22) {
              spawnChaosEvent(chaosN);
            }
          }
          kickPulseRef.current *= Math.pow(0.05, dt);

          const idle =
            0.12 +
            Math.sin(now * 0.0008 * Math.max(0.4, Math.min(3.5, lfoRate || 1))) *
              (0.05 + (lfoDepth / 100) * 0.06) +
            (playing ? 0.07 : 0) +
            Math.min(0.24, activeNoteCount * 0.08);

          const reactGain = 0.55 + intN * 1.9;
          smoothBassRef.current += (Math.max(bass * reactGain + kickPulseRef.current * 0.42, idle * 0.52) - smoothBassRef.current) * 0.14;
          smoothMidRef.current += (Math.max(mid * reactGain, idle * 0.45) - smoothMidRef.current) * 0.12;
          smoothHighRef.current += (Math.max(high * reactGain, (shimmer / 100) * 0.22) - smoothHighRef.current) * 0.14;

          const bE = Math.min(1.5, smoothBassRef.current);
          const mE = Math.min(1.4, smoothMidRef.current);
          const hE = Math.min(1.4, smoothHighRef.current);
          const kick = kickPulseRef.current;

          // Periodic calm-paced chaos event scheduler (not busy all the time!)
          nextEventTimerRef.current -= dt;
          if (chaosN > 0.04 && nextEventTimerRef.current <= 0) {
            spawnChaosEvent(chaosN);
            nextEventTimerRef.current = 5.2 - chaosN * 3.4 + Math.random() * 2.8;
          }

          // Slow-mo time dilation if event #20 is active
          const hasSlowMo = eventsRef.current.some((e) => e.type === 20);
          const timeScale = hasSlowMo ? 0.48 : 1;
          timeRef.current += dt * (0.2 + flowN * 1.55 + bE * 0.42) * timeScale;
          const t = timeRef.current;
          const seed = chaosSeedRef.current;

          const swell = 0.5 + 0.5 * (0.62 * Math.sin(t * 0.28 + seed) + 0.38 * Math.sin(t * 0.11 + seed * 0.4));
          const fadeWave = 0.48 + 0.52 * Math.sin(t * 0.18 + hash(seed, 3) * 6.28);
          const energy = clamp01(0.2 + intN * 0.34 + swell * 0.3 + bE * 0.48);
          const pts = particlesRef.current;
          const scaleDpr = Math.max(1, w / 480);

          // Apply live K7 HUE rotation (manual or AUTO smooth random drift) + smooth chaos hue drift
          ctx.save();
          const totalHue = autoHueCurRef.current + hueDriftRef.current;
          ctx.filter = Math.abs(totalHue) > 1 ? `hue-rotate(${totalHue.toFixed(1)}deg)` : 'none';
          const zoom = 1 + (hasSlowMo ? 0.025 : 0) + Math.sin(t * 0.22) * 0.012 + kick * chaosN * 0.018;
          ctx.translate(w / 2, h / 2);
          ctx.scale(zoom, zoom);
          ctx.translate(-w / 2, -h / 2);

          switch (activeScene) {
            // 0: SAND DUNES — silky high-res twilight dunes, glowing sun & wind-blown dust
            case 0: {
              const sunY = h * (0.28 + Math.sin(t * 0.12 + morphN * 1.5) * 0.11);
              const sunX = w * (0.5 + Math.cos(t * 0.07 + seed) * 0.16);
              const sky = ctx.createLinearGradient(0, 0, 0, h);
              sky.addColorStop(0, `rgb(${Math.round(18 + swell * 28)}, ${Math.round(12 + swell * 16)}, ${Math.round(38 + (1 - swell) * 32)})`);
              sky.addColorStop(0.46, `rgb(${Math.round(122 + swell * 76)}, ${Math.round(50 + swell * 46)}, ${Math.round(30 + (1 - swell) * 20)})`);
              sky.addColorStop(0.76, `rgb(${Math.round(208 + bE * 36)}, ${Math.round(122 + swell * 52)}, ${Math.round(44 + hE * 28)})`);
              sky.addColorStop(1, '#1A0A06');
              ctx.fillStyle = sky;
              ctx.fillRect(0, 0, w, h);

              const halo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, (90 + swell * 46 + bE * 38) * scaleDpr);
              halo.addColorStop(0, `rgba(254, 244, 165, ${0.72 + bE * 0.24})`);
              halo.addColorStop(0.32, `rgba(251, 146, 60, ${0.38 + swell * 0.22})`);
              halo.addColorStop(1, 'rgba(251, 146, 60, 0)');
              ctx.fillStyle = halo;
              ctx.fillRect(0, 0, w, h);
              ctx.beginPath();
              ctx.arc(sunX, sunY, (18 + morphN * 9 + bE * 5) * scaleDpr, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(255, 249, 218, 0.9)';
              ctx.fill();

              const ridgeCount = Math.max(4, Math.min(6, Math.round(5 + itemModRef.current * 0.4)));
              const ridgeColors = ['#4B1F11', '#6D2C13', '#923E17', '#B45309', '#3E170B', '#1C0905'];
              const crestColors = ['#FDE68A', '#FDBA74', '#F59E0B', '#D97706', '#B45309', '#92400E'];
              const stepX = Math.max(2, Math.round(w / 180));
              for (let r = 0; r < ridgeCount; r++) {
                const depth = r / Math.max(1, ridgeCount - 1);
                const baseY = h * (0.48 + depth * 0.39);
                const amp = (11 + depth * 18) * (0.65 + morphN * 0.65) * scaleDpr;
                const drift = t * (0.16 + depth * 0.38);
                ctx.beginPath();
                ctx.moveTo(0, h);
                for (let x = 0; x <= w + stepX; x += stepX) {
                  const nx = x / w;
                  const y =
                    baseY +
                    Math.sin(nx * (4.1 + r * 0.65) + drift + seed) * amp +
                    Math.cos(nx * (8.9 - r * 0.85) - drift * 0.55) * (amp * 0.3);
                  ctx.lineTo(x, y);
                }
                ctx.lineTo(w, h);
                ctx.closePath();
                ctx.fillStyle = ridgeColors[r % ridgeColors.length];
                ctx.fill();
                ctx.strokeStyle = crestColors[r % crestColors.length];
                ctx.globalAlpha = (0.18 + swell * 0.32 + bE * 0.16) * (1 - depth * 0.25);
                ctx.lineWidth = 1.2 * scaleDpr;
                ctx.stroke();
                ctx.globalAlpha = 1;
              }

              const dustN = Math.floor(48 + morphN * 65);
              for (let i = 0; i < dustN; i++) {
                const p = pts[i];
                p.x = (p.x + dt * (0.035 + p.vx * (1 + flowN * 1.4) + bE * 0.06)) % 1;
                p.y = (p.y + Math.sin(t * 1.1 + p.phase) * dt * 0.015 + 1) % 1;
                if (p.y < 0.34) continue;
                const a = Math.sin(now * 0.001 + p.phase) * 0.5 + 0.5;
                ctx.fillStyle = `rgba(254, 240, 180, ${(a * (0.28 + hE * 0.45) * fadeWave).toFixed(3)})`;
                ctx.fillRect(p.x * w, p.y * h, p.size * 2.1 * scaleDpr, 1.0 * scaleDpr);
              }
              break;
            }

            // 1: KOI POND — silky jade caustic water, lotus pads, smooth ripples & articulated koi
            case 1: {
              const pond = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, w * 0.65);
              pond.addColorStop(0, `rgb(${Math.round(14 + swell * 18)}, ${Math.round(80 + swell * 34)}, ${Math.round(84 + mE * 28)})`);
              pond.addColorStop(0.65, '#073B42');
              pond.addColorStop(1, '#031A22');
              ctx.fillStyle = pond;
              ctx.fillRect(0, 0, w, h);

              ctx.save();
              ctx.globalCompositeOperation = 'screen';
              const stepX = Math.max(3, Math.round(w / 140));
              for (let i = 0; i < 6; i++) {
                const cy = h * (0.14 + i * 0.145);
                ctx.beginPath();
                for (let x = 0; x <= w + stepX; x += stepX) {
                  const y = cy + Math.sin(x * (0.014 / scaleDpr) + t * (0.55 + i * 0.1) + seed) * (11 + morphN * 14) * scaleDpr;
                  if (x === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.strokeStyle = `rgba(94, 234, 212, ${(0.05 + swell * 0.08 + hE * 0.07).toFixed(3)})`;
                ctx.lineWidth = (9 + i * 1.8) * scaleDpr;
                ctx.stroke();
              }
              ctx.restore();

              if (ripplesRef.current.length < 10 && Math.random() < 0.018 + bE * 0.12) {
                ripplesRef.current.push({
                  x: 0.1 + Math.random() * 0.8,
                  y: 0.14 + Math.random() * 0.72,
                  r: 2,
                  maxR: (30 + Math.random() * 44 + bE * 28) * scaleDpr,
                  alpha: 0.55 + bE * 0.35,
                });
              }
              ripplesRef.current = ripplesRef.current.filter((rip) => {
                rip.r += dt * (20 + flowN * 28) * scaleDpr;
                rip.alpha *= Math.pow(0.28, dt);
                if (rip.alpha < 0.02 || rip.r > rip.maxR) return false;
                ctx.beginPath();
                ctx.arc(rip.x * w, rip.y * h, rip.r, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(167, 243, 208, ${rip.alpha.toFixed(3)})`;
                ctx.lineWidth = 1.2 * scaleDpr;
                ctx.stroke();
                return true;
              });

              const fishCount = Math.max(2, Math.min(6, Math.round(3 + morphN * 2 + itemModRef.current * 0.7)));
              for (let fi = 0; fi < fishCount; fi++) {
                const f = koiRef.current[fi];
                f.angle += Math.sin(t * 0.65 + f.turnOffset) * dt * 0.85;
                f.tailPhase += dt * (4.8 + flowN * 4.2 + bE * 3.5);
                f.x += Math.cos(f.angle) * f.speed * (0.55 + flowN * 0.9) * dt;
                f.y += Math.sin(f.angle) * f.speed * (0.55 + flowN * 0.9) * dt;
                if (f.x < -0.1) f.x = 1.1;
                if (f.x > 1.1) f.x = -0.1;
                if (f.y < -0.12) f.y = 1.12;
                if (f.y > 1.12) f.y = -0.12;

                ctx.save();
                ctx.translate(f.x * w, f.y * h);
                ctx.rotate(f.angle);
                const sz = f.size * scaleDpr;

                ctx.fillStyle = 'rgba(2, 12, 16, 0.28)';
                ctx.beginPath();
                ctx.ellipse(-5 * sz, 8 * sz, 18 * sz, 6 * sz, 0, 0, Math.PI * 2);
                ctx.fill();

                const finWave = Math.sin(f.tailPhase) * 0.22;
                ctx.fillStyle = f.spotColor;
                ctx.globalAlpha = 0.68;
                ctx.beginPath();
                ctx.ellipse(2 * sz, -8 * sz, 6.2 * sz, 2.5 * sz, -0.5 + finWave, 0, Math.PI * 2);
                ctx.ellipse(2 * sz, 8 * sz, 6.2 * sz, 2.5 * sz, 0.5 - finWave, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;

                const segWidths = [6.6, 7.6, 6.4, 4.8, 3.3, 2.2, 1.4];
                for (let s = 0; s < segWidths.length; s++) {
                  const sx = 9 * sz - s * 5.2 * sz;
                  const sway = Math.sin(f.tailPhase - s * 0.55) * (s * 1.2) * sz;
                  ctx.beginPath();
                  ctx.arc(sx, sway, segWidths[s] * sz, 0, Math.PI * 2);
                  ctx.fillStyle = s === 2 || s === 4 ? f.spotColor : f.color;
                  ctx.fill();
                }
                const tailSway = Math.sin(f.tailPhase - 3.6) * 7.5 * sz;
                ctx.beginPath();
                ctx.moveTo(-22 * sz, tailSway * 0.6);
                ctx.quadraticCurveTo(-34 * sz, tailSway - 9 * sz, -38 * sz, tailSway - 4 * sz);
                ctx.lineTo(-31 * sz, tailSway);
                ctx.lineTo(-38 * sz, tailSway + 5 * sz);
                ctx.quadraticCurveTo(-34 * sz, tailSway + 9 * sz, -22 * sz, tailSway * 0.6);
                ctx.fillStyle = 'rgba(255,255,255,0.62)';
                ctx.fill();
                ctx.restore();
              }

              const pads = [
                { x: 0.14, y: 0.22, r: 22 },
                { x: 0.86, y: 0.24, r: 19 },
                { x: 0.84, y: 0.78, r: 26 },
                { x: 0.16, y: 0.82, r: 16 },
              ];
              pads.forEach((pad, idx) => {
                const px = pad.x * w + Math.sin(t * 0.45 + idx) * 4 * scaleDpr;
                const py = pad.y * h + Math.cos(t * 0.35 + idx) * 3 * scaleDpr;
                const pr = pad.r * scaleDpr;
                ctx.beginPath();
                ctx.arc(px, py, pr, 0.28 + idx * 0.7, Math.PI * 2 - 0.18 + idx * 0.7);
                ctx.lineTo(px, py);
                ctx.closePath();
                ctx.fillStyle = idx % 2 === 0 ? 'rgba(13, 148, 136, 0.45)' : 'rgba(16, 185, 129, 0.36)';
                ctx.fill();
                ctx.strokeStyle = 'rgba(167, 243, 208, 0.3)';
                ctx.lineWidth = scaleDpr;
                ctx.stroke();
                if (idx === 2) {
                  ctx.beginPath();
                  ctx.arc(px - 2 * scaleDpr, py - 2 * scaleDpr, (5 + swell * 2.5) * scaleDpr, 0, Math.PI * 2);
                  ctx.fillStyle = `rgba(251, 113, 133, ${(0.55 + swell * 0.35).toFixed(3)})`;
                  ctx.fill();
                }
              });
              break;
            }

            // 2: BLADE RUNNER — razor-sharp rain-slicked cyberpunk megalopolis
            case 2: {
              const horizonY = h * 0.56;
              const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
              sky.addColorStop(0, '#060516');
              sky.addColorStop(0.55, `rgb(${Math.round(32 + swell * 32)}, 12, ${Math.round(62 + mE * 40)})`);
              sky.addColorStop(1, `rgb(${Math.round(135 + bE * 65)}, ${Math.round(28 + swell * 28)}, ${Math.round(115 + mE * 45)})`);
              ctx.fillStyle = sky;
              ctx.fillRect(0, 0, w, h);

              const ground = ctx.createLinearGradient(0, horizonY, 0, h);
              ground.addColorStop(0, `rgba(232, 121, 249, ${0.28 + bE * 0.25})`);
              ground.addColorStop(0.3, '#0B0C20');
              ground.addColorStop(1, '#04050E');
              ctx.fillStyle = ground;
              ctx.fillRect(0, horizonY, w, h - horizonY);

              ctx.strokeStyle = `rgba(34, 211, 238, ${(0.22 + swell * 0.3 + bE * 0.26).toFixed(3)})`;
              ctx.lineWidth = scaleDpr;
              for (let i = -8; i <= 8; i++) {
                ctx.beginPath();
                ctx.moveTo(w / 2 + i * 7 * scaleDpr, horizonY);
                ctx.lineTo(w / 2 + i * 72 * scaleDpr, h);
                ctx.stroke();
              }
              const gridScroll = (t * 0.85) % 1;
              for (let j = 0; j < 12; j++) {
                const depth = Math.pow((j + gridScroll) / 12, 2.2);
                const gy = horizonY + depth * (h - horizonY);
                ctx.beginPath();
                ctx.moveTo(0, gy);
                ctx.lineTo(w, gy);
                ctx.strokeStyle = `rgba(244, 63, 94, ${(0.12 + depth * 0.56).toFixed(3)})`;
                ctx.stroke();
              }

              const towerCount = 20;
              for (let i = 0; i < towerCount; i++) {
                const tx = (i / towerCount) * w - 2;
                const tw = w / towerCount + 5;
                const th = (28 + hash(seed + 1, i) * 105) * scaleDpr * (0.72 + morphN * 0.45);
                const ty = horizonY - th;
                ctx.fillStyle = i % 2 === 0 ? '#070917' : '#0E0A1F';
                ctx.fillRect(tx, ty, tw, th + 2);
                const col = i % 3 === 0 ? '34,211,238' : i % 3 === 1 ? '232,121,249' : '251,146,60';
                const pulse = 0.24 + 0.52 * (Math.sin(t * 2.0 + i * 1.6) * 0.5 + 0.5) * energy;
                ctx.fillStyle = `rgba(${col}, ${pulse.toFixed(3)})`;
                ctx.fillRect(tx + 3 * scaleDpr, ty + 6 * scaleDpr, Math.max(2, tw - 10 * scaleDpr), 2.2 * scaleDpr);
                for (let wy = ty + 14 * scaleDpr; wy < horizonY - 6 * scaleDpr; wy += 9 * scaleDpr) {
                  if (hash(i * 11, Math.round(wy)) > 0.52) {
                    ctx.fillStyle = `rgba(${col}, ${(0.15 + hash(Math.round(wy), seed) * 0.52).toFixed(3)})`;
                    ctx.fillRect(tx + 4 * scaleDpr, wy, tw * 0.22, 1.8 * scaleDpr);
                    ctx.fillRect(tx + tw * 0.52, wy, tw * 0.18, 1.8 * scaleDpr);
                  }
                }
              }

              const smog = ctx.createRadialGradient(w / 2, horizonY, 10, w / 2, horizonY, w * 0.65);
              smog.addColorStop(0, `rgba(232, 121, 249, ${(0.26 + swell * 0.28 + bE * 0.22).toFixed(3)})`);
              smog.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = smog;
              ctx.fillRect(0, horizonY - 60 * scaleDpr, w, 120 * scaleDpr);

              const rainCount = Math.floor(48 + morphN * 75);
              ctx.lineWidth = scaleDpr * 0.9;
              for (let i = 0; i < rainCount; i++) {
                const p = pts[i];
                p.y = (p.y + dt * (0.9 + p.vy * -2 + flowN * 0.85)) % 1;
                p.x = (p.x + dt * 0.07 + 1) % 1;
                const rx = p.x * w;
                const ry = p.y * h;
                ctx.strokeStyle =
                  i % 3 === 0
                    ? `rgba(232, 121, 249, ${(0.18 + hE * 0.35).toFixed(3)})`
                    : `rgba(165, 243, 252, ${(0.16 + hE * 0.35).toFixed(3)})`;
                ctx.beginPath();
                ctx.moveTo(rx, ry);
                ctx.lineTo(rx + 4 * scaleDpr, ry + (11 + bE * 8) * scaleDpr);
                ctx.stroke();
              }
              break;
            }

            // 3: VOLCANO — smooth molten caldera, ash plumes & glowing drifting embers
            case 3: {
              const sky = ctx.createLinearGradient(0, 0, 0, h);
              sky.addColorStop(0, '#090305');
              sky.addColorStop(0.45, `rgb(${Math.round(52 + energy * 55)}, ${Math.round(10 + bE * 18)}, 8)`);
              sky.addColorStop(1, '#1A0403');
              ctx.fillStyle = sky;
              ctx.fillRect(0, 0, w, h);

              const craterX = w * 0.5;
              const craterY = h * 0.56;
              const magmaGlow = ctx.createRadialGradient(craterX, craterY, 6, craterX, craterY - 22 * scaleDpr, (130 + bE * 68 + swell * 45) * scaleDpr);
              magmaGlow.addColorStop(0, `rgba(254, 240, 138, ${(0.65 + bE * 0.3).toFixed(3)})`);
              magmaGlow.addColorStop(0.32, `rgba(249, 115, 22, ${(0.45 + swell * 0.25).toFixed(3)})`);
              magmaGlow.addColorStop(0.7, `rgba(185, 28, 28, ${(0.18 + energy * 0.2).toFixed(3)})`);
              magmaGlow.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = magmaGlow;
              ctx.fillRect(0, 0, w, h);

              for (let i = 0; i < 6; i++) {
                const py = ((craterY - (((t * 20 + i * 30) * scaleDpr) % (155 * scaleDpr))) + h) % h;
                const spread = (24 + (craterY - py) / scaleDpr * (0.45 + morphN * 0.35)) * scaleDpr;
                const px = craterX + Math.sin(t * 0.7 + i * 1.4) * spread * 0.55;
                const pGrad = ctx.createRadialGradient(px, py, 2, px, py, 26 * scaleDpr + spread * 0.38);
                pGrad.addColorStop(0, `rgba(40, 16, 14, ${(0.52 * fadeWave).toFixed(3)})`);
                pGrad.addColorStop(1, 'rgba(18, 6, 6, 0)');
                ctx.fillStyle = pGrad;
                ctx.beginPath();
                ctx.arc(px, py, 26 * scaleDpr + spread * 0.38, 0, Math.PI * 2);
                ctx.fill();
              }

              ctx.beginPath();
              ctx.moveTo(0, h);
              ctx.lineTo(w * 0.12, h * 0.84);
              ctx.lineTo(w * 0.34, h * 0.61);
              ctx.lineTo(w * 0.43, craterY);
              ctx.lineTo(w * 0.57, craterY);
              ctx.lineTo(w * 0.66, h * 0.61);
              ctx.lineTo(w * 0.88, h * 0.84);
              ctx.lineTo(w, h);
              ctx.closePath();
              ctx.fillStyle = '#0D0505';
              ctx.fill();

              for (let v = 0; v < 5; v++) {
                const side = v - 2;
                ctx.beginPath();
                ctx.moveTo(craterX + side * 12 * scaleDpr, craterY + 2 * scaleDpr);
                for (let s = 1; s <= 24; s++) {
                  const prog = s / 24;
                  const lx = craterX + side * (12 + prog * (58 + morphN * 42)) * scaleDpr + Math.sin(prog * 8 + v + t * 0.38) * 8 * scaleDpr;
                  const ly = craterY + prog * (h - craterY);
                  ctx.lineTo(lx, ly);
                }
                ctx.strokeStyle = `rgba(251, 146, 60, ${(0.35 + energy * 0.55).toFixed(3)})`;
                ctx.lineWidth = (2.4 - Math.abs(side) * 0.32 + bE * 2.0) * scaleDpr;
                ctx.stroke();
              }

              for (let i = 0; i < Math.floor(48 + morphN * 75); i++) {
                const p = pts[i];
                p.life -= dt * (0.35 + (1 - flowN) * 0.12);
                if (p.life <= 0) {
                  p.x = 0.44 + Math.random() * 0.12;
                  p.y = 0.56;
                  p.vx = (Math.random() - 0.5) * (0.34 + morphN * 0.38);
                  p.vy = -(0.22 + Math.random() * 0.44 + bE * 0.38);
                  p.life = 0.65 + Math.random() * 0.75;
                }
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.vy += 0.24 * dt;
                const a = clamp01(p.life);
                ctx.fillStyle = `rgba(254, ${Math.round(110 + a * 130)}, ${Math.round(20 + a * 70)}, ${a.toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(p.x * w, p.y * h, p.size * (0.5 + a * 0.65) * scaleDpr, 0, Math.PI * 2);
                ctx.fill();
              }
              break;
            }

            // 4: SPACE TRIP — velvety cosmic nebula & silky warp streaks
            case 4: {
              ctx.fillStyle = `rgba(3, 4, 14, ${trailFadeRef.current.toFixed(3)})`;
              ctx.fillRect(0, 0, w, h);

              for (let n = 0; n < 3; n++) {
                const nx = w * (0.5 + Math.cos(t * 0.16 + n * 2.1 + seed) * 0.28);
                const ny = h * (0.5 + Math.sin(t * 0.13 + n * 1.9) * 0.22);
                const nr = (78 + morphN * 65 + swell * 40 + bE * 32) * scaleDpr;
                const neb = ctx.createRadialGradient(nx, ny, 4, nx, ny, nr);
                const col = n === 0 ? '129,140,248' : n === 1 ? '192,132,252' : '56,189,248';
                neb.addColorStop(0, `rgba(${col}, ${(0.18 + energy * 0.2).toFixed(3)})`);
                neb.addColorStop(1, 'rgba(3,4,14,0)');
                ctx.fillStyle = neb;
                ctx.fillRect(0, 0, w, h);
              }

              const ringR = (26 + morphN * 26 + bE * 18) * scaleDpr;
              ctx.save();
              ctx.translate(w * 0.5, h * 0.5);
              ctx.rotate(t * 0.32);
              ctx.scale(1.65, 0.5);
              ctx.beginPath();
              ctx.arc(0, 0, ringR, 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(224, 231, 255, ${(0.28 + swell * 0.45 + bE * 0.25).toFixed(3)})`;
              ctx.lineWidth = 2.2 * scaleDpr;
              ctx.stroke();
              ctx.restore();

              const starCount = Math.floor(72 + morphN * 75);
              for (let i = 0; i < starCount; i++) {
                const p = pts[i];
                const dx = p.x - 0.5;
                const dy = p.y - 0.5;
                const spd = 0.24 + flowN * 1.35 + bE * 0.95;
                p.x += dx * spd * dt;
                p.y += dy * spd * dt;
                if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1 || Math.hypot(dx, dy) < 0.008) {
                  const ang = Math.random() * Math.PI * 2;
                  const dist = 0.015 + Math.random() * 0.08;
                  p.x = 0.5 + Math.cos(ang) * dist;
                  p.y = 0.5 + Math.sin(ang) * dist;
                }
                const dist = Math.hypot(p.x - 0.5, p.y - 0.5);
                const sx = p.x * w;
                const sy = p.y * h;
                const tail = (3 + dist * (18 + flowN * 36 + bE * 24)) * scaleDpr;
                ctx.strokeStyle =
                  i % 4 === 0
                    ? `rgba(192, 132, 252, ${clamp01(dist * 2.2).toFixed(3)})`
                    : `rgba(224, 242, 254, ${clamp01(dist * 2.2).toFixed(3)})`;
                ctx.lineWidth = (0.7 + dist * 1.7) * scaleDpr;
                ctx.beginPath();
                ctx.moveTo(sx, sy);
                ctx.lineTo(sx - ((p.x - 0.5) / Math.max(0.01, dist)) * tail, sy - ((p.y - 0.5) / Math.max(0.01, dist)) * tail);
                ctx.stroke();
              }
              break;
            }

            // 5: AURORA SKY — ultra-smooth northern lights curtains over still polar water
            case 5: {
              const sky = ctx.createLinearGradient(0, 0, 0, h);
              sky.addColorStop(0, '#020617');
              sky.addColorStop(0.55, '#041E2B');
              sky.addColorStop(0.72, '#062834');
              sky.addColorStop(1, '#020B12');
              ctx.fillStyle = sky;
              ctx.fillRect(0, 0, w, h);

              for (let i = 0; i < 55; i++) {
                const sx = hash(seed, i * 2) * w;
                const sy = hash(seed, i * 2 + 1) * h * 0.55;
                const tw = Math.sin(t * 2.0 + i * 1.7) * 0.5 + 0.5;
                ctx.fillStyle = `rgba(236, 254, 255, ${(0.18 + tw * 0.58).toFixed(3)})`;
                ctx.fillRect(sx, sy, 1.2 * scaleDpr, 1.2 * scaleDpr);
              }

              const ribbons = Math.max(2, Math.min(5, Math.round(3 + morphN * 1.6 + itemModRef.current * 0.4)));
              const waterY = h * 0.72;
              const stepX = Math.max(2, Math.round(w / 220));
              for (let r = 0; r < ribbons; r++) {
                const phase = t * (0.32 + r * 0.09) + r * 1.6 + seed;
                const ribAlpha = 0.18 + 0.34 * (Math.sin(t * 0.24 + r * 1.4) * 0.5 + 0.5) + bE * 0.22;
                const colA = r % 2 === 0 ? '52,211,153' : '34,211,238';
                const colB = r % 2 === 0 ? '167,139,250' : '52,211,153';
                for (let x = 0; x < w; x += stepX) {
                  const nx = x / w;
                  const waveY =
                    h * (0.28 + r * 0.08) +
                    Math.sin(nx * 5.2 + phase) * (16 + morphN * 14) * scaleDpr +
                    Math.cos(nx * 10.6 - phase * 0.65) * 6.5 * scaleDpr;
                  const height = (42 + Math.sin(nx * 7.2 + phase * 1.3) * 19 + bE * 26) * scaleDpr;
                  const g = ctx.createLinearGradient(x, waveY - height, x, waveY + 18 * scaleDpr);
                  g.addColorStop(0, `rgba(${colB}, 0)`);
                  g.addColorStop(0.55, `rgba(${colA}, ${(ribAlpha * (0.6 + hE * 0.5)).toFixed(3)})`);
                  g.addColorStop(1, `rgba(${colA}, 0)`);
                  ctx.fillStyle = g;
                  ctx.fillRect(x, waveY - height, stepX + 0.8, height + 18 * scaleDpr);
                  ctx.fillStyle = `rgba(${colA}, ${(ribAlpha * 0.16).toFixed(3)})`;
                  ctx.fillRect(x, waterY + 2, stepX + 0.5, (h - waterY) * (0.35 + Math.sin(t * 1.5 + nx * 16) * 0.15));
                }
              }
              ctx.fillStyle = '#01060B';
              ctx.fillRect(0, waterY - 1, w, 2 * scaleDpr);
              break;
            }

            // 6: BIOLUM DEEP — volumetric sunbeams, smooth jellyfish & glowing drifting spores
            case 6: {
              const sea = ctx.createLinearGradient(0, 0, 0, h);
              sea.addColorStop(0, '#04253B');
              sea.addColorStop(0.5, '#03152A');
              sea.addColorStop(1, '#020714');
              ctx.fillStyle = sea;
              ctx.fillRect(0, 0, w, h);

              for (let i = 0; i < 4; i++) {
                const bx = w * (0.18 + i * 0.22 + Math.sin(t * 0.22 + i) * 0.05);
                const beam = ctx.createLinearGradient(bx, 0, bx + 40 * scaleDpr, h);
                beam.addColorStop(0, `rgba(125, 211, 252, ${(0.08 + swell * 0.12 + hE * 0.08).toFixed(3)})`);
                beam.addColorStop(1, 'rgba(125, 211, 252, 0)');
                ctx.fillStyle = beam;
                ctx.beginPath();
                ctx.moveTo(bx - 16 * scaleDpr, 0);
                ctx.lineTo(bx + 26 * scaleDpr, 0);
                ctx.lineTo(bx + 78 * scaleDpr, h);
                ctx.lineTo(bx - 18 * scaleDpr, h);
                ctx.closePath();
                ctx.fill();
              }

              const jellies = Math.max(2, Math.min(5, Math.round(3 + morphN * 1.4 + itemModRef.current * 0.5)));
              for (let j = 0; j < jellies; j++) {
                const pulse = Math.sin(t * 2.1 + j * 2.1);
                const jx = w * (0.2 + (j / Math.max(1, jellies - 1)) * 0.6 + Math.sin(t * 0.35 + j + seed) * 0.06);
                const jy = h * (0.36 + Math.cos(t * 0.28 + j * 1.4) * 0.18) - pulse * 5 * scaleDpr;
                const jr = (16 + (j % 3) * 4 + bE * 6) * scaleDpr;
                const col = j % 2 === 0 ? '244,114,182' : '56,189,248';
                ctx.strokeStyle = `rgba(${col}, ${(0.28 + energy * 0.35).toFixed(3)})`;
                ctx.lineWidth = 1.2 * scaleDpr;
                for (let tr = -2; tr <= 2; tr++) {
                  ctx.beginPath();
                  ctx.moveTo(jx + tr * 5 * scaleDpr, jy + 3 * scaleDpr);
                  ctx.bezierCurveTo(
                    jx + (tr * 7 + Math.sin(t * 2.4 + tr) * 8) * scaleDpr,
                    jy + 24 * scaleDpr,
                    jx + (tr * 6 - Math.cos(t * 2.0 + tr) * 9) * scaleDpr,
                    jy + 44 * scaleDpr,
                    jx + (tr * 8 + Math.sin(t * 1.8 + tr) * 12) * scaleDpr,
                    jy + (62 + morphN * 14) * scaleDpr
                  );
                  ctx.stroke();
                }
                const bell = ctx.createRadialGradient(jx, jy - 4 * scaleDpr, 2, jx, jy, jr + 10 * scaleDpr);
                bell.addColorStop(0, `rgba(255, 255, 255, ${(0.55 + bE * 0.3).toFixed(3)})`);
                bell.addColorStop(0.5, `rgba(${col}, ${(0.45 + swell * 0.25).toFixed(3)})`);
                bell.addColorStop(1, `rgba(${col}, 0)`);
                ctx.fillStyle = bell;
                ctx.beginPath();
                ctx.arc(jx, jy, jr + pulse * 2.2 * scaleDpr, Math.PI, 0, false);
                ctx.closePath();
                ctx.fill();
              }

              for (let i = 0; i < Math.floor(48 + morphN * 75); i++) {
                const p = pts[i];
                p.y = (p.y - dt * (0.015 + p.vy * -0.18 * (0.5 + flowN)) + 1) % 1;
                p.x = (p.x + Math.sin(t * 0.7 + p.phase) * dt * 0.012 + 1) % 1;
                const a = (Math.sin(t * 1.8 + p.phase) * 0.5 + 0.5) * (0.3 + hE * 0.55);
                ctx.fillStyle = p.hueBias > 0.5 ? `rgba(56, 189, 248, ${a.toFixed(3)})` : `rgba(244, 114, 182, ${a.toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(p.x * w, p.y * h, p.size * 0.9 * scaleDpr, 0, Math.PI * 2);
                ctx.fill();
              }
              break;
            }

            // 7: ZEN LOTUS — luminous stained-glass lotus breathing outward
            case 7: {
              const bg = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.6);
              bg.addColorStop(0, `rgb(${Math.round(38 + swell * 28)}, ${Math.round(14 + mE * 20)}, ${Math.round(42 + (1 - swell) * 18)})`);
              bg.addColorStop(1, '#07040D');
              ctx.fillStyle = bg;
              ctx.fillRect(0, 0, w, h);

              const petals = Math.max(6, Math.round(8 + morphN * 6 + itemModRef.current) * 2 / 2);
              ctx.save();
              ctx.translate(w / 2, h / 2);
              ctx.globalCompositeOperation = 'lighter';
              for (let ring = 0; ring < 3; ring++) {
                const rot = t * (0.14 + ring * 0.08) * (ring % 2 === 0 ? 1 : -1);
                const rLen = (34 + ring * 26) * (0.85 + swell * 0.25 + bE * 0.22) * scaleDpr;
                const col = ring === 0 ? '251,191,36' : ring === 1 ? '244,114,182' : '45,212,191';
                for (let p = 0; p < petals; p++) {
                  const ang = (p / petals) * Math.PI * 2 + rot;
                  ctx.save();
                  ctx.rotate(ang);
                  ctx.beginPath();
                  ctx.moveTo(0, 0);
                  ctx.quadraticCurveTo(rLen * 0.55, -rLen * (0.28 + morphN * 0.14), rLen, 0);
                  ctx.quadraticCurveTo(rLen * 0.55, rLen * (0.28 + morphN * 0.14), 0, 0);
                  ctx.fillStyle = `rgba(${col}, ${(0.1 + fadeWave * 0.14 + bE * 0.12).toFixed(3)})`;
                  ctx.fill();
                  ctx.strokeStyle = `rgba(${col}, ${(0.28 + hE * 0.35).toFixed(3)})`;
                  ctx.lineWidth = 1.1 * scaleDpr;
                  ctx.stroke();
                  ctx.restore();
                }
              }
              const core = ctx.createRadialGradient(0, 0, 1, 0, 0, (22 + bE * 14) * scaleDpr);
              core.addColorStop(0, 'rgba(255, 251, 235, 0.92)');
              core.addColorStop(0.5, 'rgba(251, 191, 36, 0.45)');
              core.addColorStop(1, 'rgba(251, 191, 36, 0)');
              ctx.fillStyle = core;
              ctx.beginPath();
              ctx.arc(0, 0, (22 + bE * 14) * scaleDpr, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
              break;
            }

            // 8: NEON STORM — moody sheet lightning, branching bolts & sweeping diagonal rain
            case 8: {
              boltAlphaRef.current = Math.max(0, boltAlphaRef.current - dt * 1.8);
              boltTimerRef.current -= dt;
              if (boltTimerRef.current <= 0) {
                boltAlphaRef.current = 0.72 + bE * 0.28;
                boltXRef.current = 0.16 + Math.random() * 0.68;
                boltTimerRef.current = 1.6 + Math.random() * (2.6 - flowN * 1.2);
              }
              const flash = boltAlphaRef.current;
              const sky = ctx.createLinearGradient(0, 0, 0, h);
              sky.addColorStop(0, `rgb(${Math.round(8 + flash * 42)}, ${Math.round(10 + flash * 38)}, ${Math.round(28 + flash * 70)})`);
              sky.addColorStop(0.6, `rgb(${Math.round(16 + swell * 18 + flash * 65)}, ${Math.round(18 + flash * 48)}, ${Math.round(44 + flash * 90)})`);
              sky.addColorStop(1, '#04060E');
              ctx.fillStyle = sky;
              ctx.fillRect(0, 0, w, h);

              if (flash > 0.06) {
                ctx.save();
                let bx = boltXRef.current * w;
                let by = 18 * scaleDpr;
                ctx.beginPath();
                ctx.moveTo(bx, by);
                for (let seg = 0; seg < 12; seg++) {
                  bx += (hash(Math.floor(t * 2), seg) - 0.5) * 38 * scaleDpr;
                  by += h * 0.075;
                  ctx.lineTo(bx, by);
                  if (seg === 4 || seg === 8) {
                    ctx.moveTo(bx, by);
                    ctx.lineTo(bx + (seg === 4 ? 28 : -24) * scaleDpr, by + 30 * scaleDpr);
                    ctx.moveTo(bx, by);
                  }
                }
                ctx.strokeStyle = `rgba(192, 132, 252, ${(flash * 0.62).toFixed(3)})`;
                ctx.lineWidth = 4.0 * scaleDpr;
                ctx.stroke();
                ctx.strokeStyle = `rgba(248, 250, 252, ${flash.toFixed(3)})`;
                ctx.lineWidth = 1.4 * scaleDpr;
                ctx.stroke();
                ctx.restore();
              }

              for (let c = 0; c < 7; c++) {
                const cx = (((c * 92 + t * 14 * (0.4 + flowN * 0.8)) * scaleDpr) % (w + 140 * scaleDpr)) - 70 * scaleDpr;
                const cy = (18 + (c % 2) * 14) * scaleDpr;
                const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, (58 + morphN * 24) * scaleDpr);
                cg.addColorStop(0, `rgba(${Math.round(28 + flash * 60)}, ${Math.round(26 + flash * 50)}, ${Math.round(58 + flash * 90)}, 0.82)`);
                cg.addColorStop(1, 'rgba(6,8,18,0)');
                ctx.fillStyle = cg;
                ctx.beginPath();
                ctx.arc(cx, cy, (58 + morphN * 24) * scaleDpr, 0, Math.PI * 2);
                ctx.fill();
              }

              for (let i = 0; i < Math.floor(54 + morphN * 80); i++) {
                const p = pts[i];
                p.y = (p.y + dt * (1.05 + flowN * 0.9)) % 1;
                p.x = (p.x - dt * 0.24 + 1) % 1;
                ctx.strokeStyle = `rgba(147, 197, 253, ${(0.18 + flash * 0.45 + hE * 0.2).toFixed(3)})`;
                ctx.lineWidth = scaleDpr * 0.9;
                ctx.beginPath();
                ctx.moveTo(p.x * w, p.y * h);
                ctx.lineTo(p.x * w - 7 * scaleDpr, p.y * h + 15 * scaleDpr);
                ctx.stroke();
              }
              break;
            }

            // 9: SUMI-E INK — swirling liquid marble ink washes & glowing gold kintsugi veins
            case 9:
            default: {
              // Deep obsidian washi backdrop with slow breathing trail fade
              ctx.fillStyle = `rgba(9, 10, 14, ${Math.max(0.08, trailFadeRef.current * 0.65).toFixed(3)})`;
              ctx.fillRect(0, 0, w, h);

              // Flowing organic sumi-e ink pools diffusing softly
              const poolCount = 5 + Math.floor(morphN * 3);
              for (let i = 0; i < poolCount; i++) {
                const px = w * (0.5 + Math.sin(t * (0.21 + i * 0.04) + i * 1.9 + seed) * 0.34);
                const py = h * (0.5 + Math.cos(t * (0.17 + i * 0.03) + i * 2.4) * 0.28);
                const pr = (48 + (i % 3) * 26 + swell * 24 + bE * 34) * scaleDpr;
                const ink = ctx.createRadialGradient(px, py, 2, px, py, pr);
                const tone =
                  i % 3 === 0
                    ? `rgba(226, 232, 240, ${(0.12 + energy * 0.14).toFixed(3)})`
                    : i % 3 === 1
                    ? `rgba(56, 189, 248, ${(0.1 + mE * 0.14).toFixed(3)})`
                    : `rgba(20, 24, 34, ${(0.34 + fadeWave * 0.22).toFixed(3)})`;
                ink.addColorStop(0, tone);
                ink.addColorStop(0.55, i % 3 === 2 ? 'rgba(15, 18, 28, 0.12)' : 'rgba(148, 163, 184, 0.04)');
                ink.addColorStop(1, 'rgba(9, 10, 14, 0)');
                ctx.fillStyle = ink;
                ctx.beginPath();
                ctx.arc(px, py, pr, 0, Math.PI * 2);
                ctx.fill();
              }

              // Sweeping calligraphic silk ribbons (smooth high-density curves)
              const ribbons = 4 + Math.floor(morphN * 3);
              const stepX = Math.max(3, Math.round(w / 180));
              for (let r = 0; r < ribbons; r++) {
                const isGold = r === 1 || r === ribbons - 1;
                const baseY = h * (0.2 + (r / Math.max(1, ribbons - 1)) * 0.6);
                ctx.beginPath();
                for (let x = 0; x <= w + stepX; x += stepX) {
                  const nx = x / w;
                  const y =
                    baseY +
                    Math.sin(nx * (4.8 + r * 0.8) + t * (0.45 + r * 0.12) + seed) * (18 + bE * 18) * scaleDpr +
                    Math.cos(nx * (11.2 - r * 0.9) - t * 0.35 + r) * (7 + mE * 9) * scaleDpr;
                  if (x === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.strokeStyle = isGold
                  ? `rgba(251, 191, 36, ${(0.28 + energy * 0.48).toFixed(3)})`
                  : `rgba(226, 232, 240, ${(0.18 + swell * 0.32 + hE * 0.18).toFixed(3)})`;
                ctx.lineWidth = (isGold ? 1.5 + bE * 1.4 : 2.6 + mE * 2.0) * scaleDpr;
                ctx.stroke();
              }

              // Delicate kintsugi gold-leaf flecks drifting calmly
              for (let i = 0; i < Math.floor(28 + morphN * 42); i++) {
                const p = pts[i];
                p.x = (p.x + Math.sin(t * 0.4 + p.phase) * dt * 0.025 + 1) % 1;
                p.y = (p.y + Math.cos(t * 0.35 + p.phase) * dt * 0.02 + 1) % 1;
                const a = (Math.sin(t * 1.4 + p.phase) * 0.5 + 0.5) * (0.28 + hE * 0.48);
                ctx.fillStyle = `rgba(253, 224, 71, ${a.toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(p.x * w, p.y * h, p.size * 0.72 * scaleDpr, 0, Math.PI * 2);
                ctx.fill();
              }
              break;
            }
          }

          // Render active subtle Chaos Events (fade in/out smoothly — never crowded!)
          eventsRef.current = eventsRef.current.filter((ev) => {
            ev.age += dt;
            if (ev.age >= ev.duration) return false;
            drawChaosEvent(ctx, ev, w, h, t, bE, intN, canvas);
            return true;
          });

          // Smooth cross-fade dissolve veil when changing scenes (slower during K5 AUTO morph)
          ctx.filter = 'none';
          if (fadeAlphaRef.current > 0.01) {
            ctx.fillStyle = `rgba(3, 8, 17, ${fadeAlphaRef.current.toFixed(3)})`;
            ctx.fillRect(0, 0, w, h);
            if (autoScenePendingRef.current === null) {
              fadeAlphaRef.current = Math.max(0, fadeAlphaRef.current - dt * (kitAuto ? 0.72 : 2.2));
            }
          }

          // Subtle OLED vignette
          const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.22, w / 2, h / 2, w * 0.64);
          vig.addColorStop(0, 'rgba(0,0,0,0)');
          vig.addColorStop(1, `rgba(2, 5, 12, ${(0.28 + (1 - fadeWave) * 0.2 + (1 - intN) * 0.14).toFixed(3)})`);
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [sceneIdx, kitAuto, intensity, intensityAuto, hueShiftDeg, hueAuto, chaos, chaosAuto, lfoRate, lfoDepth, shimmer, playing, activeNoteCount]);

  return (
    <div ref={containerRef} className="w-full h-full overflow-hidden bg-[#030811]">
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};
