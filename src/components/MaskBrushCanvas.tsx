import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Eraser, Paintbrush, RotateCcw, Trash2 } from 'lucide-react';

interface MaskBrushCanvasProps {
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  compact?: boolean;
  bn?: boolean;
  onMaskChange: (maskBase64: string | null) => void;
}

/**
 * Interactive brush-mask painter for real object removal (LaMa / local boundary-diffusion inpainter).
 * Exports a genuine binary white-on-black PNG mask matching the original image resolution.
 */
export function MaskBrushCanvas({
  imageUrl,
  imageWidth,
  imageHeight,
  compact = false,
  bn = false,
  onMaskChange,
}: MaskBrushCanvasProps) {
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const historyRef = useRef<ImageData[]>([]);

  const [brushSize, setBrushSize] = useState(compact ? 26 : 34);
  const [tool, setTool] = useState<'brush' | 'eraser'>('brush');
  const [hasStrokes, setHasStrokes] = useState(false);

  // Compute safe display canvas size preserving aspect ratio
  const maxW = compact ? 520 : 760;
  const maxH = compact ? 280 : 420;
  const aspect = imageWidth > 0 && imageHeight > 0 ? imageWidth / imageHeight : 4 / 3;
  let displayW = maxW;
  let displayH = Math.round(displayW / aspect);
  if (displayH > maxH) {
    displayH = maxH;
    displayW = Math.round(displayH * aspect);
  }

  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    canvas.width = Math.max(1, imageWidth || displayW);
    canvas.height = Math.max(1, imageHeight || displayH);
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    historyRef.current = [];
    setHasStrokes(false);
    onMaskChange(null);
    // Reset cleanly when image source changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl, imageWidth, imageHeight]);

  const exportBinaryMask = () => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const src = ctx.getImageData(0, 0, w, h).data;
    let painted = 0;

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = w;
    maskCanvas.height = h;
    const mctx = maskCanvas.getContext('2d');
    if (!mctx) return;

    const outData = mctx.createImageData(w, h);
    for (let i = 0; i < w * h; i += 1) {
      const alpha = src[i * 4 + 3];
      const on = alpha > 20;
      if (on) painted += 1;
      const v = on ? 255 : 0;
      outData.data[i * 4] = v;
      outData.data[i * 4 + 1] = v;
      outData.data[i * 4 + 2] = v;
      outData.data[i * 4 + 3] = 255;
    }
    mctx.putImageData(outData, 0, 0);

    if (painted === 0) {
      setHasStrokes(false);
      onMaskChange(null);
      return;
    }
    setHasStrokes(true);
    const b64 = maskCanvas.toDataURL('image/png').split(',')[1] || null;
    onMaskChange(b64);
  };

  const getCanvasPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = overlayRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = overlayRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    historyRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (historyRef.current.length > 15) historyRef.current.shift();

    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    lastPointRef.current = pt;

    const scaleRadius = Math.max(4, brushSize * (canvas.width / Math.max(1, displayW)));
    ctx.save();
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.fillStyle = 'rgba(239, 68, 68, 0.58)';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, scaleRadius / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = overlayRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const pt = getCanvasPoint(e);
    const prev = lastPointRef.current ?? pt;
    const scaleWidth = Math.max(6, brushSize * (canvas.width / Math.max(1, displayW)));

    ctx.save();
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.58)';
    ctx.lineWidth = scaleWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    ctx.restore();

    lastPointRef.current = pt;
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    exportBinaryMask();
  };

  const handleUndo = () => {
    const canvas = overlayRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || historyRef.current.length === 0) return;
    const prev = historyRef.current.pop();
    if (prev) ctx.putImageData(prev, 0, 0);
    exportBinaryMask();
  };

  const handleClear = () => {
    const canvas = overlayRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    historyRef.current = [];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStrokes(false);
    onMaskChange(null);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTool('brush')}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium ${
              tool === 'brush'
                ? 'border-red-500 bg-red-50 text-red-700'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            <Paintbrush className="h-3.5 w-3.5" aria-hidden="true" />
            {bn ? 'ব্রাশ' : 'Brush'}
          </button>
          <button
            type="button"
            onClick={() => setTool('eraser')}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium ${
              tool === 'eraser'
                ? 'border-[#1f447e] bg-[#eef3fa] text-[#1f447e]'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
            {bn ? 'ইরেজার' : 'Eraser'}
          </button>
          <label className="ml-1 flex items-center gap-1.5 text-[11px] text-slate-600">
            <span>{bn ? 'আকার' : 'Size'}</span>
            <input
              type="range"
              min={8}
              max={90}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="w-20"
            />
          </label>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyRef.current.length === 0}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            aria-label={bn ? 'পূর্বাবস্থায় ফিরুন' : 'Undo brush stroke'}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleClear}
            disabled={!hasStrokes}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            aria-label={bn ? 'মাস্ক মুছুন' : 'Clear mask'}
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="relative mx-auto overflow-hidden rounded-xl border border-slate-200 bg-slate-900/5" style={{ width: 'fit-content', maxWidth: '100%' }}>
        <img
          src={imageUrl}
          alt={bn ? 'অবজেক্ট নির্বাচনের ছবি' : 'Image for object selection mask'}
          className="block max-h-[420px] w-auto select-none object-contain"
          style={{ maxHeight: compact ? '280px' : '420px' }}
          draggable={false}
        />
        <canvas
          ref={overlayRef}
          data-testid="object-mask-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
          aria-label={bn ? 'যে অবজেক্টটি মুছতে চান তার ওপর ব্রাশ দিয়ে আঁকুন' : 'Paint over the object you want to remove'}
        />
      </div>

      <p className="text-[11px] text-slate-500">
        {hasStrokes
          ? bn
            ? 'লাল চিহ্নিত অংশটি মুছে ফেলা হবে।'
            : 'Red painted area will be removed via local inpainting.'
          : bn
            ? 'যে বস্তু বা দাগ সরাতে চান তার ওপর ব্রাশ দিয়ে আঁকুন।'
            : 'Paint directly over any object, text, or blemish you want to remove.'}
      </p>
    </div>
  );
}
