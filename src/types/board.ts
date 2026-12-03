import type { PDFDocumentProxy } from 'pdfjs-dist';

export type BoardTemplate = 'white' | 'black' | 'graph' | 'ruled';
export type ToolType =
  | 'pen'
  | 'eraser'
  | 'laser'
  | 'shape'
  | 'text'
  | 'select'
  | 'lasso'
  | 'snip'
  | 'pan';
export type ShapeType =
  | 'rect'
  | 'circle'
  | 'line'
  | 'arrow'
  | 'tri'
  | 'axesNum'
  | 'parabola'
  | 'cube3d'
  | 'cylinder3d'
  | 'cone3d'
  | 'lens'
  | 'resistor'
  | 'capacitor'
  | 'wave'
  | 'benzene'
  | 'beaker';
export type BrushType = 'normal' | 'highlighter' | 'neon' | 'dashed' | 'emojiStar';
export type PalmSensitivity = 'auto' | 'threePlus' | 'wide';
export type Handedness = 'right' | 'left';
export type GeometryToolKind = 'ruler' | 'protractor' | 'compass';

export interface Point {
  x: number;
  y: number;
}

export interface Stroke {
  color: string;
  width: number;
  erase: boolean;
  shape?: ShapeType;
  sharp?: boolean;
  brush: BrushType;
  pts: Point[];
}

export interface BoardImage {
  id: string;
  src: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoardText {
  id: string;
  text: string;
  x: number;
  y: number;
  size: number;
  color: string;
}

export interface PageSnapshot {
  strokes: Stroke[];
  images: BoardImage[];
  texts: BoardText[];
}

export interface WeakPollInfo {
  question: string;
  wrongPct: number;
  totalVotes: number;
  markedAt: number;
}

export interface TimelineChapter {
  id: string;
  timeSec: number;
  label: string;
  slideNum: number;
}

export interface PageData {
  id: string;
  type: 'blank' | 'pdf';
  template: BoardTemplate;
  pdfDoc?: PDFDocumentProxy;
  pageNum?: number;
  boardW: number;
  boardH: number;
  infinite?: boolean;
  panX?: number;
  panY?: number;
  darkPdf?: boolean;
  starred?: boolean;
  weakPoll?: WeakPollInfo;
  strokes: Stroke[];
  images: BoardImage[];
  texts: BoardText[];
  history: PageSnapshot[];
  redo: PageSnapshot[];
  hasMcqPoll?: boolean;
}

export type PollPresetType = 'abcd' | 'tf' | 'yn' | 'custom';

export interface PollOption {
  key: string;
  label: string;
  match?: string[];
}

export const PRESET_COLORS = [
  '#f43f5e',
  '#10d47a',
  '#facc15',
  '#00c4ff',
  '#a855f7',
  '#fb923c',
  '#0f172a',
  '#ffffff',
  '#ef4444',
  '#3b82f6',
  '#22c55e',
  '#fde047',
];
