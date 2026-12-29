import { useState } from 'react';
import { MoveHorizontal } from 'lucide-react';

interface ImageCompareSliderProps {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel?: string;
  afterLabel?: string;
  className?: string;
}

export function ImageCompareSlider({
  beforeUrl,
  afterUrl,
  beforeLabel = 'Before',
  afterLabel = 'After',
  className = '',
}: ImageCompareSliderProps) {
  const [split, setSplit] = useState(50);

  return (
    <div
      className={`relative select-none overflow-hidden rounded-xl border border-[#e3e8f0] ${className}`}
      style={{
        backgroundImage:
          'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
        backgroundSize: '20px 20px',
        backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
        backgroundColor: '#f8fafc',
      }}
    >
      {/* After (Edited) base image */}
      <img
        src={afterUrl}
        alt={afterLabel}
        className="block max-h-[460px] w-full object-contain"
        draggable={false}
      />

      {/* Before (Original) clipped overlay */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
      >
        <img
          src={beforeUrl}
          alt={beforeLabel}
          className="block h-full max-h-[460px] w-full object-contain"
          draggable={false}
        />
      </div>

      {/* Divider Line & Handle */}
      <div
        className="pointer-events-none absolute bottom-0 top-0 z-10 w-0.5 bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.25)]"
        style={{ left: `${split}%` }}
      >
        <div className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-slate-300 bg-white text-[#1f447e] shadow-md">
          <MoveHorizontal className="h-4 w-4" aria-hidden="true" />
        </div>
      </div>

      {/* Corner Labels */}
      <span className="pointer-events-none absolute left-3 top-3 z-10 rounded-md bg-slate-900/75 px-2 py-0.5 text-[11px] font-semibold text-white">
        {beforeLabel}
      </span>
      <span className="pointer-events-none absolute right-3 top-3 z-10 rounded-md bg-[#1f447e]/90 px-2 py-0.5 text-[11px] font-semibold text-white">
        {afterLabel}
      </span>

      {/* Accessible Range Control overlay */}
      <input
        type="range"
        min={0}
        max={100}
        value={split}
        onChange={(e) => setSplit(Number(e.target.value))}
        aria-label="Compare before and after image"
        className="absolute inset-0 z-20 h-full w-full cursor-ew-resize opacity-0"
      />
    </div>
  );
}
