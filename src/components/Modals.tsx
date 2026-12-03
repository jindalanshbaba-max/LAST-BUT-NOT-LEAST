import React, { useEffect, useState } from 'react';
import { hexToRgb, hslToHex, rgbToHsl } from '../utils/color';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  confirmLabel = 'Yes',
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-5">
      <div className="bg-[#141923] border border-[#273145] rounded-2xl p-6 max-w-md w-full text-center shadow-2xl">
        <h3 className="text-xl font-bold text-white mb-5">{title}</h3>
        <div className="flex gap-3 justify-center">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 h-13 rounded-xl bg-[#232b3b] hover:bg-[#2c364a] text-[#eef2f7] text-base font-bold transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 h-13 rounded-xl bg-[#ff5468] hover:bg-[#ff6a7b] text-white text-base font-bold transition-colors"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

interface TextModalProps {
  open: boolean;
  initialText: string;
  initialSize: number;
  isEditing: boolean;
  onCancel: () => void;
  onConfirm: (text: string, size: number) => void;
}

export const TextModal: React.FC<TextModalProps> = ({
  open,
  initialText,
  initialSize,
  isEditing,
  onCancel,
  onConfirm,
}) => {
  const [text, setText] = useState(initialText);
  const [size, setSize] = useState(initialSize);

  useEffect(() => {
    if (open) {
      setText(initialText);
      setSize(initialSize);
    }
  }, [open, initialText, initialSize]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-5">
      <div className="bg-[#141923] border border-[#273145] rounded-2xl p-6 max-w-xl w-full shadow-2xl space-y-4">
        <h3 className="text-xl font-bold text-white">{isEditing ? 'Edit Text' : 'Add Text'}</h3>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              if (text.trim()) onConfirm(text.trim(), size);
            }
          }}
          placeholder="Type equation or note here..."
          className="w-full min-h-[120px] rounded-xl bg-[#0b0e14] border border-[#263042] p-3.5 text-lg text-white resize-y focus:border-[#00c4ff] outline-none"
        />
        <div className="flex flex-wrap gap-1.5">
          {['²', '³', '√', 'π', 'θ', 'α', 'β', 'Δ', '∑', '∫', '∞', '→', '⇌', '≤', '≥', '≠', '°', '±', '×', '÷'].map(
            (sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setText((prev) => prev + sym)}
                className="h-8 min-w-[32px] px-2 rounded-lg bg-[#1b2333] hover:bg-[#263147] border border-[#2d3b54] text-sm font-bold text-[#7fe3ff]"
              >
                {sym}
              </button>
            )
          )}
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm font-semibold text-[#8c97ab]">Size</span>
          <input
            type="range"
            min={16}
            max={96}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            className="tv-range flex-1"
          />
          <span className="font-mono-num text-sm font-bold text-white min-w-[44px] text-right">
            {size}px
          </span>
        </div>
        <div className="flex gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 h-13 rounded-xl bg-[#232b3b] hover:bg-[#2c364a] text-[#eef2f7] text-base font-bold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              if (text.trim()) onConfirm(text.trim(), size);
            }}
            className="flex-1 h-13 rounded-xl bg-[#00c4ff] hover:bg-[#33d1ff] text-[#041822] text-base font-bold"
          >
            {isEditing ? 'Update' : 'Add'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ColorModalProps {
  open: boolean;
  initialColor: string;
  onCancel: () => void;
  onApply: (hex: string) => void;
}

export const ColorModal: React.FC<ColorModalProps> = ({
  open,
  initialColor,
  onCancel,
  onApply,
}) => {
  const [h, setH] = useState(0);
  const [s, setS] = useState(100);
  const [l, setL] = useState(50);
  const [hexInput, setHexInput] = useState(initialColor.toUpperCase());

  useEffect(() => {
    if (!open) return;
    const rgb = hexToRgb(initialColor) || { r: 244, g: 63, b: 94 };
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    setH(hsl.h);
    setS(hsl.s);
    setL(hsl.l);
    setHexInput(hslToHex(hsl.h, hsl.s, hsl.l).toUpperCase());
  }, [open, initialColor]);

  if (!open) return null;

  const previewHex = hslToHex(h, s, l);

  const syncFromHsl = (nh: number, ns: number, nl: number) => {
    setH(nh);
    setS(ns);
    setL(nl);
    setHexInput(hslToHex(nh, ns, nl).toUpperCase());
  };

  const handleHexChange = (val: string) => {
    setHexInput(val.toUpperCase());
    const rgb = hexToRgb(val);
    if (!rgb) return;
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    setH(hsl.h);
    setS(hsl.s);
    setL(hsl.l);
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-5">
      <div className="bg-[#141923] border border-[#273145] rounded-2xl p-6 max-w-lg w-full shadow-2xl space-y-5">
        <h3 className="text-xl font-bold text-white">Custom Colour</h3>

        <div className="flex items-center gap-4">
          <div
            className="w-24 h-14 rounded-xl border-2 border-white shrink-0 shadow"
            style={{ backgroundColor: previewHex }}
          />
          <input
            type="text"
            maxLength={7}
            value={hexInput}
            onChange={(e) => handleHexChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onApply(previewHex);
              }
            }}
            aria-label="Hex colour"
            className="flex-1 h-14 rounded-xl bg-[#0b0e14] border border-[#263042] px-4 text-xl font-mono-num font-bold text-white uppercase outline-none focus:border-[#00c4ff] min-w-0"
          />
        </div>

        <div className="space-y-4">
          <div>
            <div className="flex justify-between text-xs font-bold text-[#cbd5e1] mb-2">
              <span>Hue</span>
              <span className="font-mono-num text-[#00c4ff]">{h}°</span>
            </div>
            <input
              type="range"
              min={0}
              max={360}
              value={h}
              onChange={(e) => syncFromHsl(Number(e.target.value), s, l)}
              style={{
                background:
                  'linear-gradient(90deg,#ff0000,#ffff00,#00ff00,#00ffff,#0000ff,#ff00ff,#ff0000)',
              }}
              className="tv-range w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs font-bold text-[#cbd5e1] mb-2">
              <span>Saturation</span>
              <span className="font-mono-num text-[#00c4ff]">{s}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={s}
              onChange={(e) => syncFromHsl(h, Number(e.target.value), l)}
              style={{
                background: `linear-gradient(90deg,hsl(${h},0%,${l}%),hsl(${h},100%,${l}%))`,
              }}
              className="tv-range w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs font-bold text-[#cbd5e1] mb-2">
              <span>Lightness</span>
              <span className="font-mono-num text-[#00c4ff]">{l}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={l}
              onChange={(e) => syncFromHsl(h, s, Number(e.target.value))}
              style={{
                background: `linear-gradient(90deg,#000,hsl(${h},${s}%,50%),#fff)`,
              }}
              className="tv-range w-full"
            />
          </div>
        </div>

        <div className="flex gap-3 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 h-13 rounded-xl bg-[#232b3b] hover:bg-[#2c364a] text-[#eef2f7] text-base font-bold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onApply(previewHex)}
            className="flex-1 h-13 rounded-xl bg-[#00c4ff] hover:bg-[#33d1ff] text-[#041822] text-base font-bold"
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
};

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ open, onClose }) => {
  if (!open) return null;
  const rows = [
    { label: '1 finger / stylus', desc: 'Draw, write equations, or sketch shapes on the board' },
    {
      label: '2+ fingers or palm',
      desc: 'Touch with two fingers or flat palm anywhere on the board to erase cleanly',
    },
    { label: 'Drag / Zoom buttons', desc: 'Use the Drag tool or bottom-right zoom buttons to pan & zoom' },
    { label: 'Lasso & Select', desc: 'Circle handwritten notes with Lasso to move, resize, duplicate or recolor' },
    { label: 'Smart Ink', desc: 'Long straight lines and closed shapes auto-snap cleanly' },
    { label: 'Geometry Tools', desc: 'Open Scale, Protractor (D) & Compass anytime from Toolbox → Shapes & Geo' },
    { label: 'Snip & MCQ Clipper', desc: 'Drag a box on any PDF/slide to copy that question & launch a 1-tap Poll' },
  ];

  return (
    <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-5">
      <div className="bg-[#141923] border border-[#273145] rounded-2xl p-6 max-w-lg w-full shadow-2xl space-y-5">
        <h3 className="text-xl font-bold text-white">TV Touch &amp; Stylus Gestures</h3>
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.label} className="flex items-start gap-3 text-sm leading-relaxed">
              <span className="font-bold text-[#00c4ff] min-w-[150px] shrink-0">{r.label}</span>
              <span className="text-[#cbd5e1]">{r.desc}</span>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-full h-13 rounded-xl bg-[#00c4ff] hover:bg-[#33d1ff] text-[#041822] text-base font-bold"
        >
          Got it
        </button>
      </div>
    </div>
  );
};
