import React, { useRef, useState } from 'react';

interface RotaryEncoderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  curve?: 'linear' | 'log' | 'exp';
  accentColor: string;
  defaultValue: number;
  hideLabel?: boolean;
  isDiscrete?: boolean;
  displayValue?: string;
  onChange: (nextVal: number) => void;
}

export const RotaryEncoder: React.FC<RotaryEncoderProps> = ({
  label,
  value,
  min,
  max,
  unit,
  curve = 'linear',
  accentColor,
  defaultValue,
  hideLabel = false,
  isDiscrete = false,
  displayValue,
  onChange,
}) => {
  const [dragging, setDragging] = useState(false);
  const startYRef = useRef<number>(0);
  const startNormRef = useRef<number>(0);
  const span = max - min;

  const toNorm = (v: number): number => {
    if (span <= 0) return 0;
    const clamped = Math.max(min, Math.min(max, v));
    if (curve === 'log' && min > 0) {
      return Math.log(clamped / min) / Math.log(max / min);
    }
    return (clamped - min) / span;
  };

  const fromNorm = (n: number): number => {
    if (span <= 0) return min;
    const clamped = Math.max(0, Math.min(1, n));
    if (curve === 'log' && min > 0) {
      return min * Math.pow(max / min, clamped);
    }
    const raw = min + clamped * span;
    return isDiscrete ? Math.round(raw) : raw;
  };

  const norm = toNorm(value);
  const angle = -135 + norm * 270;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    startYRef.current = e.clientY;
    startNormRef.current = norm;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || span <= 0) return;
    const dy = startYRef.current - e.clientY;
    const sensitivity = e.shiftKey ? 360 : isDiscrete ? Math.max(70, Math.min(180, span * 24)) : 140;
    const nextNorm = Math.max(0, Math.min(1, startNormRef.current + dy / sensitivity));
    onChange(fromNorm(nextNorm));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      setDragging(false);
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (span <= 0) return;
    const dir = e.deltaY < 0 ? 1 : -1;
    if (isDiscrete) {
      onChange(Math.max(min, Math.min(max, Math.round(value) + dir)));
    } else {
      onChange(fromNorm(norm + dir * (e.shiftKey ? 0.008 : 0.035)));
    }
  };

  const formatValue = (v: number) => {
    if (displayValue) return displayValue;
    if (v >= 1000) return `${(v / 1000).toFixed(2)}k`;
    if (v >= 100) return Math.round(v).toString();
    if (v >= 10) return v.toFixed(1);
    return v.toFixed(2);
  };

  return (
    <div className="flex flex-col items-center no-select">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(2))}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        onDoubleClick={() => onChange(defaultValue)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            if (isDiscrete) onChange(Math.max(min, Math.min(max, Math.round(value) + 1)));
            else onChange(fromNorm(norm + 0.04));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            if (isDiscrete) onChange(Math.max(min, Math.min(max, Math.round(value) - 1)));
            else onChange(fromNorm(norm - 0.04));
          }
        }}
        title={`${label}: ${formatValue(value)}${displayValue ? '' : ` ${unit}`} (Drag or scroll, double-click to reset)`}
        className={`relative w-11 h-11 sm:w-12 sm:h-12 cursor-ns-resize rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF5A1F] ${
          dragging ? 'scale-[1.05]' : ''
        } transition-transform duration-100`}
      >
        <svg viewBox="0 0 56 56" className="w-full h-full drop-shadow-[0_4px_6px_rgba(0,0,0,0.65)]">
          <defs>
            <radialGradient id="mplus-knob-top" cx="40%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#6B788E" />
              <stop offset="55%" stopColor="#2A364B" />
              <stop offset="100%" stopColor="#0E1524" />
            </radialGradient>
            <linearGradient id="mplus-knob-skirt" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#1E2A3F" />
              <stop offset="100%" stopColor="#070C16" />
            </linearGradient>
          </defs>

          {/* Recessed well */}
          <circle cx="28" cy="28" r="26" fill="#050912" stroke="#182742" strokeWidth="1" />
          {/* Outer knurled skirt */}
          <circle cx="28" cy="28" r="22.5" fill="url(#mplus-knob-skirt)" />
          {/* Brushed metallic inner cap */}
          <circle
            cx="28"
            cy="28"
            r="17.5"
            fill="url(#mplus-knob-top)"
            stroke={dragging ? accentColor : '#495A75'}
            strokeWidth="1"
          />
          {/* Subtle knurl ticks around cap */}
          <g transform={`rotate(${angle} 28 28)`}>
            {Array.from({ length: 12 }).map((_, i) => (
              <line
                key={i}
                x1="28"
                y1="7.5"
                x2="28"
                y2="10.2"
                stroke="#3A4B66"
                strokeWidth="1.4"
                transform={`rotate(${i * 30} 28 28)`}
              />
            ))}
            {/* Crisp position indicator line */}
            <line
              x1="28"
              y1="11.5"
              x2="28"
              y2="20"
              stroke={dragging ? '#FFFFFF' : '#E2E8F0'}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>

      {!hideLabel && (
        <div className="text-center leading-tight mt-0.5 max-w-[66px]">
          <div className="text-[9px] font-mono text-[#8FA4C7] truncate">
            {label}
          </div>
          <div className="text-[9px] font-mono tabular-nums text-[#CBD5E1]">
            {formatValue(value)}
            <span className="ml-0.5 text-[8px] text-[#6E82A3]">{unit}</span>
          </div>
        </div>
      )}
    </div>
  );
};
