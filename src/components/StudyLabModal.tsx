import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Atom, LineChart, PlusCircle, Search, X } from 'lucide-react';
import type { BoardTemplate } from '../types/board';

interface StudyLabModalProps {
  open: boolean;
  initialTab?: 'graph' | 'periodic';
  boardTemplate: BoardTemplate;
  onClose: () => void;
  onInsertImageDataUrl: (dataUrl: string, label: string) => void;
}

// ---------------- SAFE MATH EXPRESSION EVALUATOR (NO eval) ----------------
type Token =
  | { type: 'num'; val: number }
  | { type: 'var' }
  | { type: 'ident'; name: string }
  | { type: 'op'; val: string }
  | { type: 'lp' }
  | { type: 'rp' };

function tokenizeExpr(raw: string): Token[] {
  const s = raw.replace(/\s+/g, '').toLowerCase();
  const rawTokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      while (i < s.length && ((s[i] >= '0' && s[i] <= '9') || s[i] === '.')) {
        numStr += s[i++];
      }
      const val = parseFloat(numStr);
      if (!Number.isFinite(val)) return [];
      rawTokens.push({ type: 'num', val });
      continue;
    }
    if (ch >= 'a' && ch <= 'z') {
      let id = '';
      while (i < s.length && s[i] >= 'a' && s[i] <= 'z') {
        id += s[i++];
      }
      if (id === 'x') rawTokens.push({ type: 'var' });
      else if (id === 'pi') rawTokens.push({ type: 'num', val: Math.PI });
      else if (id === 'e') rawTokens.push({ type: 'num', val: Math.E });
      else rawTokens.push({ type: 'ident', name: id });
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      rawTokens.push({ type: 'op', val: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      rawTokens.push({ type: 'lp' });
      i++;
      continue;
    }
    if (ch === ')') {
      rawTokens.push({ type: 'rp' });
      i++;
      continue;
    }
    return [];
  }

  // Insert implicit multiplication (e.g. 2x -> 2*x, x(x+1) -> x*(x+1), 2sin(x) -> 2*sin(x))
  const out: Token[] = [];
  for (let k = 0; k < rawTokens.length; k++) {
    const cur = rawTokens[k];
    if (k > 0) {
      const prev = rawTokens[k - 1];
      const prevEndsAtom = prev.type === 'num' || prev.type === 'var' || prev.type === 'rp';
      const curStartsAtom =
        cur.type === 'num' || cur.type === 'var' || cur.type === 'ident' || cur.type === 'lp';
      if (prevEndsAtom && curStartsAtom) {
        out.push({ type: 'op', val: '*' });
      }
    }
    out.push(cur);
  }
  return out;
}

function compileMathFn(expr: string): ((x: number) => number) | null {
  const cleaned = expr.replace(/^y\s*=\s*/i, '').trim();
  if (!cleaned) return null;
  const tokens = tokenizeExpr(cleaned);
  if (!tokens.length) return null;

  return (xVal: number): number => {
    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parseExpr = (): number => {
      let left = parseTerm();
      while (peek()?.type === 'op' && (peek() as { val: string }).val.match(/^[+-]$/)) {
        const op = (consume() as { val: string }).val;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const parseTerm = (): number => {
      let left = parsePower();
      while (peek()?.type === 'op' && (peek() as { val: string }).val.match(/^[*/]$/)) {
        const op = (consume() as { val: string }).val;
        const right = parsePower();
        left = op === '*' ? left * right : left / right;
      }
      return left;
    };

    const parsePower = (): number => {
      const base = parseUnary();
      if (peek()?.type === 'op' && (peek() as { val: string }).val === '^') {
        consume();
        const exp = parsePower();
        return Math.pow(base, exp);
      }
      return base;
    };

    const parseUnary = (): number => {
      if (peek()?.type === 'op' && (peek() as { val: string }).val === '-') {
        consume();
        return -parseUnary();
      }
      if (peek()?.type === 'op' && (peek() as { val: string }).val === '+') {
        consume();
        return parseUnary();
      }
      return parsePrimary();
    };

    const parsePrimary = (): number => {
      const tk = peek();
      if (!tk) return NaN;
      if (tk.type === 'num') {
        consume();
        return tk.val;
      }
      if (tk.type === 'var') {
        consume();
        return xVal;
      }
      if (tk.type === 'lp') {
        consume();
        const v = parseExpr();
        if (peek()?.type === 'rp') consume();
        return v;
      }
      if (tk.type === 'ident') {
        consume();
        let arg: number;
        if (peek()?.type === 'lp') {
          consume();
          arg = parseExpr();
          if (peek()?.type === 'rp') consume();
        } else {
          arg = parsePower();
        }
        switch (tk.name) {
          case 'sin':
            return Math.sin(arg);
          case 'cos':
            return Math.cos(arg);
          case 'tan':
            return Math.tan(arg);
          case 'sqrt':
            return Math.sqrt(arg);
          case 'abs':
            return Math.abs(arg);
          case 'ln':
            return Math.log(arg);
          case 'log':
            return Math.log10(arg);
          case 'exp':
            return Math.exp(arg);
          default:
            return NaN;
        }
      }
      return NaN;
    };

    try {
      const res = parseExpr();
      return pos === tokens.length ? res : NaN;
    } catch {
      return NaN;
    }
  };
}

// ---------------- COMPACT 118-ELEMENT PERIODIC DATASET ----------------
// Format: [Z, Sym, Name, Mass, Group(1-18), Period(1-7, 8=La, 9=Ac), CategoryCode, Shell/Valency]
// Cat: 0=Alkali, 1=Alkaline, 2=Transition, 3=Post-Trans, 4=Metalloid, 5=Nonmetal, 6=Halogen, 7=Noble, 8=Lanthanide, 9=Actinide
type ElTuple = [number, string, string, string, number, number, number, string];

const CAT_META: Array<{ label: string; bg: string; border: string; text: string }> = [
  { label: 'Alkali Metal', bg: '#3b1824', border: '#f43f5e', text: '#fda4af' },
  { label: 'Alkaline Earth', bg: '#3b2414', border: '#fb923c', text: '#fdba74' },
  { label: 'Transition Metal', bg: '#16283e', border: '#38bdf8', text: '#7dd3fc' },
  { label: 'Post-Transition', bg: '#18332c', border: '#2dd4bf', text: '#5eead4' },
  { label: 'Metalloid', bg: '#262e18', border: '#a3e635', text: '#bef264' },
  { label: 'Reactive Nonmetal', bg: '#103526', border: '#10d47a', text: '#6ee7b7' },
  { label: 'Halogen', bg: '#332b12', border: '#facc15', text: '#fde047' },
  { label: 'Noble Gas', bg: '#291c42', border: '#a855f7', text: '#d8b4fe' },
  { label: 'Lanthanide', bg: '#2a2238', border: '#c084fc', text: '#e9d5ff' },
  { label: 'Actinide', bg: '#361d31', border: '#f472b6', text: '#f9a8d4' },
];

const ELEMENTS: ElTuple[] = [
  [1,'H','Hydrogen','1.008',1,1,5,'1s1 · +1/-1'],[2,'He','Helium','4.0026',18,1,7,'1s2 · 0'],
  [3,'Li','Lithium','6.94',1,2,0,'[He]2s1 · +1'],[4,'Be','Beryllium','9.0122',2,2,1,'[He]2s2 · +2'],
  [5,'B','Boron','10.81',13,2,4,'[He]2s2 2p1 · +3'],[6,'C','Carbon','12.011',14,2,5,'[He]2s2 2p2 · ±4'],
  [7,'N','Nitrogen','14.007',15,2,5,'[He]2s2 2p3 · -3/+5'],[8,'O','Oxygen','15.999',16,2,5,'[He]2s2 2p4 · -2'],
  [9,'F','Fluorine','18.998',17,2,6,'[He]2s2 2p5 · -1'],[10,'Ne','Neon','20.180',18,2,7,'[He]2s2 2p6 · 0'],
  [11,'Na','Sodium','22.990',1,3,0,'[Ne]3s1 · +1'],[12,'Mg','Magnesium','24.305',2,3,1,'[Ne]3s2 · +2'],
  [13,'Al','Aluminium','26.982',13,3,3,'[Ne]3s2 3p1 · +3'],[14,'Si','Silicon','28.085',14,3,4,'[Ne]3s2 3p2 · ±4'],
  [15,'P','Phosphorus','30.974',15,3,5,'[Ne]3s2 3p3 · -3/+5'],[16,'S','Sulfur','32.06',16,3,5,'[Ne]3s2 3p4 · -2/+6'],
  [17,'Cl','Chlorine','35.45',17,3,6,'[Ne]3s2 3p5 · -1/+7'],[18,'Ar','Argon','39.948',18,3,7,'[Ne]3s2 3p6 · 0'],
  [19,'K','Potassium','39.098',1,4,0,'[Ar]4s1 · +1'],[20,'Ca','Calcium','40.078',2,4,1,'[Ar]4s2 · +2'],
  [21,'Sc','Scandium','44.956',3,4,2,'[Ar]3d1 4s2 · +3'],[22,'Ti','Titanium','47.867',4,4,2,'[Ar]3d2 4s2 · +4'],
  [23,'V','Vanadium','50.942',5,4,2,'[Ar]3d3 4s2 · +5'],[24,'Cr','Chromium','51.996',6,4,2,'[Ar]3d5 4s1 · +3/+6'],
  [25,'Mn','Manganese','54.938',7,4,2,'[Ar]3d5 4s2 · +2/+7'],[26,'Fe','Iron','55.845',8,4,2,'[Ar]3d6 4s2 · +2/+3'],
  [27,'Co','Cobalt','58.933',9,4,2,'[Ar]3d7 4s2 · +2/+3'],[28,'Ni','Nickel','58.693',10,4,2,'[Ar]3d8 4s2 · +2'],
  [29,'Cu','Copper','63.546',11,4,2,'[Ar]3d10 4s1 · +1/+2'],[30,'Zn','Zinc','65.38',12,4,2,'[Ar]3d10 4s2 · +2'],
  [31,'Ga','Gallium','69.723',13,4,3,'[Ar]3d10 4s2 4p1 · +3'],[32,'Ge','Germanium','72.630',14,4,4,'[Ar]3d10 4s2 4p2 · +4'],
  [33,'As','Arsenic','74.922',15,4,4,'[Ar]3d10 4s2 4p3 · ±3/+5'],[34,'Se','Selenium','78.971',16,4,5,'[Ar]3d10 4s2 4p4 · -2/+6'],
  [35,'Br','Bromine','79.904',17,4,6,'[Ar]3d10 4s2 4p5 · -1/+5'],[36,'Kr','Krypton','83.798',18,4,7,'[Ar]3d10 4s2 4p6 · 0'],
  [37,'Rb','Rubidium','85.468',1,5,0,'[Kr]5s1 · +1'],[38,'Sr','Strontium','87.62',2,5,1,'[Kr]5s2 · +2'],
  [39,'Y','Yttrium','88.906',3,5,2,'[Kr]4d1 5s2 · +3'],[40,'Zr','Zirconium','91.224',4,5,2,'[Kr]4d2 5s2 · +4'],
  [41,'Nb','Niobium','92.906',5,5,2,'[Kr]4d4 5s1 · +5'],[42,'Mo','Molybdenum','95.95',6,5,2,'[Kr]4d5 5s1 · +6'],
  [43,'Tc','Technetium','98',7,5,2,'[Kr]4d5 5s2 · +7'],[44,'Ru','Ruthenium','101.07',8,5,2,'[Kr]4d7 5s1 · +3/+4'],
  [45,'Rh','Rhodium','102.91',9,5,2,'[Kr]4d8 5s1 · +3'],[46,'Pd','Palladium','106.42',10,5,2,'[Kr]4d10 · +2/+4'],
  [47,'Ag','Silver','107.87',11,5,2,'[Kr]4d10 5s1 · +1'],[48,'Cd','Cadmium','112.41',12,5,2,'[Kr]4d10 5s2 · +2'],
  [49,'In','Indium','114.82',13,5,3,'[Kr]4d10 5s2 5p1 · +3'],[50,'Sn','Tin','118.71',14,5,3,'[Kr]4d10 5s2 5p2 · +2/+4'],
  [51,'Sb','Antimony','121.76',15,5,4,'[Kr]4d10 5s2 5p3 · ±3/+5'],[52,'Te','Tellurium','127.60',16,5,4,'[Kr]4d10 5s2 5p4 · -2/+6'],
  [53,'I','Iodine','126.90',17,5,6,'[Kr]4d10 5s2 5p5 · -1/+7'],[54,'Xe','Xenon','131.29',18,5,7,'[Kr]4d10 5s2 5p6 · 0'],
  [55,'Cs','Cesium','132.91',1,6,0,'[Xe]6s1 · +1'],[56,'Ba','Barium','137.33',2,6,1,'[Xe]6s2 · +2'],
  [57,'La','Lanthanum','138.91',3,8,8,'[Xe]5d1 6s2 · +3'],[58,'Ce','Cerium','140.12',4,8,8,'[Xe]4f1 5d1 6s2 · +3/+4'],
  [59,'Pr','Praseodymium','140.91',5,8,8,'[Xe]4f3 6s2 · +3'],[60,'Nd','Neodymium','144.24',6,8,8,'[Xe]4f4 6s2 · +3'],
  [61,'Pm','Promethium','145',7,8,8,'[Xe]4f5 6s2 · +3'],[62,'Sm','Samarium','150.36',8,8,8,'[Xe]4f6 6s2 · +3'],
  [63,'Eu','Europium','151.96',9,8,8,'[Xe]4f7 6s2 · +2/+3'],[64,'Gd','Gadolinium','157.25',10,8,8,'[Xe]4f7 5d1 6s2 · +3'],
  [65,'Tb','Terbium','158.93',11,8,8,'[Xe]4f9 6s2 · +3'],[66,'Dy','Dysprosium','162.50',12,8,8,'[Xe]4f10 6s2 · +3'],
  [67,'Ho','Holmium','164.93',13,8,8,'[Xe]4f11 6s2 · +3'],[68,'Er','Erbium','167.26',14,8,8,'[Xe]4f12 6s2 · +3'],
  [69,'Tm','Thulium','168.93',15,8,8,'[Xe]4f13 6s2 · +3'],[70,'Yb','Ytterbium','173.05',16,8,8,'[Xe]4f14 6s2 · +3'],
  [71,'Lu','Lutetium','174.97',17,8,8,'[Xe]4f14 5d1 6s2 · +3'],
  [72,'Hf','Hafnium','178.49',4,6,2,'[Xe]4f14 5d2 6s2 · +4'],[73,'Ta','Tantalum','180.95',5,6,2,'[Xe]4f14 5d3 6s2 · +5'],
  [74,'W','Tungsten','183.84',6,6,2,'[Xe]4f14 5d4 6s2 · +6'],[75,'Re','Rhenium','186.21',7,6,2,'[Xe]4f14 5d5 6s2 · +7'],
  [76,'Os','Osmium','190.23',8,6,2,'[Xe]4f14 5d6 6s2 · +4/+8'],[77,'Ir','Iridium','192.22',9,6,2,'[Xe]4f14 5d7 6s2 · +3/+4'],
  [78,'Pt','Platinum','195.08',10,6,2,'[Xe]4f14 5d9 6s1 · +2/+4'],[79,'Au','Gold','196.97',11,6,2,'[Xe]4f14 5d10 6s1 · +1/+3'],
  [80,'Hg','Mercury','200.59',12,6,2,'[Xe]4f14 5d10 6s2 · +1/+2'],[81,'Tl','Thallium','204.38',13,6,3,'[Xe]4f14 5d10 6s2 6p1 · +1/+3'],
  [82,'Pb','Lead','207.2',14,6,3,'[Xe]4f14 5d10 6s2 6p2 · +2/+4'],[83,'Bi','Bismuth','208.98',15,6,3,'[Xe]4f14 5d10 6s2 6p3 · +3'],
  [84,'Po','Polonium','209',16,6,4,'[Xe]4f14 5d10 6s2 6p4 · +2/+4'],[85,'At','Astatine','210',17,6,6,'[Xe]4f14 5d10 6s2 6p5 · -1'],
  [86,'Rn','Radon','222',18,6,7,'[Xe]4f14 5d10 6s2 6p6 · 0'],
  [87,'Fr','Francium','223',1,7,0,'[Rn]7s1 · +1'],[88,'Ra','Radium','226',2,7,1,'[Rn]7s2 · +2'],
  [89,'Ac','Actinium','227',3,9,9,'[Rn]6d1 7s2 · +3'],[90,'Th','Thorium','232.04',4,9,9,'[Rn]6d2 7s2 · +4'],
  [91,'Pa','Protactinium','231.04',5,9,9,'[Rn]5f2 6d1 7s2 · +5'],[92,'U','Uranium','238.03',6,9,9,'[Rn]5f3 6d1 7s2 · +6'],
  [93,'Np','Neptunium','237',7,9,9,'[Rn]5f4 6d1 7s2 · +5'],[94,'Pu','Plutonium','244',8,9,9,'[Rn]5f6 7s2 · +4'],
  [95,'Am','Americium','243',9,9,9,'[Rn]5f7 7s2 · +3'],[96,'Cm','Curium','247',10,9,9,'[Rn]5f7 6d1 7s2 · +3'],
  [97,'Bk','Berkelium','247',11,9,9,'[Rn]5f9 7s2 · +3'],[98,'Cf','Californium','251',12,9,9,'[Rn]5f10 7s2 · +3'],
  [99,'Es','Einsteinium','252',13,9,9,'[Rn]5f11 7s2 · +3'],[100,'Fm','Fermium','257',14,9,9,'[Rn]5f12 7s2 · +3'],
  [101,'Md','Mendelevium','258',15,9,9,'[Rn]5f13 7s2 · +3'],[102,'No','Nobelium','259',16,9,9,'[Rn]5f14 7s2 · +2'],
  [103,'Lr','Lawrencium','266',17,9,9,'[Rn]5f14 7s2 7p1 · +3'],
  [104,'Rf','Rutherfordium','267',4,7,2,'[Rn]5f14 6d2 7s2 · +4'],[105,'Db','Dubnium','268',5,7,2,'[Rn]5f14 6d3 7s2 · +5'],
  [106,'Sg','Seaborgium','269',6,7,2,'[Rn]5f14 6d4 7s2 · +6'],[107,'Bh','Bohrium','270',7,7,2,'[Rn]5f14 6d5 7s2 · +7'],
  [108,'Hs','Hassium','277',8,7,2,'[Rn]5f14 6d6 7s2 · +8'],[109,'Mt','Meitnerium','278',9,7,2,'[Rn]5f14 6d7 7s2 · +3'],
  [110,'Ds','Darmstadtium','281',10,7,2,'[Rn]5f14 6d8 7s2 · +2'],[111,'Rg','Roentgenium','282',11,7,2,'[Rn]5f14 6d9 7s2 · +3'],
  [112,'Cn','Copernicium','285',12,7,2,'[Rn]5f14 6d10 7s2 · +2'],[113,'Nh','Nihonium','286',13,7,3,'[Rn]5f14 6d10 7s2 7p1 · +1'],
  [114,'Fl','Flerovium','289',14,7,3,'[Rn]5f14 6d10 7s2 7p2 · +2'],[115,'Mc','Moscovium','290',15,7,3,'[Rn]5f14 6d10 7s2 7p3 · +1/+3'],
  [116,'Lv','Livermorium','293',16,7,3,'[Rn]5f14 6d10 7s2 7p4 · +2'],[117,'Ts','Tennessine','294',17,7,6,'[Rn]5f14 6d10 7s2 7p5 · -1'],
  [118,'Og','Oganesson','294',18,7,7,'[Rn]5f14 6d10 7s2 7p6 · 0'],
];

const GRAPH_PRESETS = [
  { label: 'Parabola', eq1: 'x^2', eq2: '2x + 1' },
  { label: 'Trig Waves', eq1: '2*sin(x)', eq2: 'cos(2x)' },
  { label: 'Hyperbola', eq1: '4/x', eq2: 'x' },
  { label: 'Exp & Log', eq1: 'e^(0.4x)', eq2: 'ln(x)' },
];

export const StudyLabModal: React.FC<StudyLabModalProps> = ({
  open,
  initialTab = 'graph',
  boardTemplate,
  onClose,
  onInsertImageDataUrl,
}) => {
  const [tab, setTab] = useState<'graph' | 'periodic'>(initialTab);

  // Graph Plotter State
  const [eqs, setEqs] = useState<string[]>(['x^2 - 2', 'x + 1', '']);
  const [range, setRange] = useState(8);
  const graphCanvasRef = useRef<HTMLCanvasElement>(null);

  // Periodic Table State
  const [search, setSearch] = useState('');
  const [selectedZ, setSelectedZ] = useState<number>(6);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const darkBoard = boardTemplate === 'black';
  const eqColors = darkBoard ? ['#00c4ff', '#facc15', '#10d47a'] : ['#0284c7', '#dc2626', '#059669'];

  // Draw Equation Graph whenever equations/range/theme change
  useEffect(() => {
    if (!open || tab !== 'graph') return;
    const canvas = graphCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const bg = darkBoard ? '#111621' : '#ffffff';
    const gridCol = darkBoard ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.09)';
    const axisCol = darkBoard ? '#cbd5e1' : '#334155';
    const labelCol = darkBoard ? '#94a3b8' : '#64748b';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const xMin = -range;
    const xMax = range;
    const aspect = H / W;
    const yMax = range * aspect;
    const yMin = -yMax;

    const toPx = (wx: number) => ((wx - xMin) / (xMax - xMin)) * W;
    const toPy = (wy: number) => H - ((wy - yMin) / (yMax - yMin)) * H;

    const step = range <= 6 ? 1 : range <= 14 ? 2 : 5;
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = Math.ceil(xMin / step) * step; gx <= xMax; gx += step) {
      const px = toPx(gx);
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H);
    }
    for (let gy = Math.ceil(yMin / step) * step; gy <= yMax; gy += step) {
      const py = toPy(gy);
      ctx.moveTo(0, py);
      ctx.lineTo(W, py);
    }
    ctx.stroke();

    // Axes
    const ox = toPx(0);
    const oy = toPy(0);
    ctx.strokeStyle = axisCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, oy);
    ctx.lineTo(W, oy);
    ctx.moveTo(ox, 0);
    ctx.lineTo(ox, H);
    ctx.stroke();

    // Tick numbers
    ctx.fillStyle = labelCol;
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let gx = Math.ceil(xMin / step) * step; gx <= xMax; gx += step) {
      if (gx === 0) continue;
      ctx.fillText(String(gx), toPx(gx), Math.min(H - 20, Math.max(4, oy + 5)));
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let gy = Math.ceil(yMin / step) * step; gy <= yMax; gy += step) {
      if (gy === 0) continue;
      ctx.fillText(String(gy), Math.min(W - 6, Math.max(26, ox - 6)), toPy(gy));
    }

    // Plot curves
    eqs.forEach((rawEq, idx) => {
      const fn = compileMathFn(rawEq);
      if (!fn) return;
      ctx.strokeStyle = eqColors[idx];
      ctx.lineWidth = 3.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let penDown = false;
      let prevY = 0;
      const samples = 520;
      for (let i = 0; i <= samples; i++) {
        const wx = xMin + (i / samples) * (xMax - xMin);
        const wy = fn(wx);
        if (!Number.isFinite(wy) || Math.abs(wy) > yMax * 6) {
          penDown = false;
          continue;
        }
        const py = toPy(wy);
        if (penDown && Math.abs(wy - prevY) > (yMax - yMin) * 0.9) {
          penDown = false;
        }
        if (!penDown) {
          ctx.moveTo(toPx(wx), py);
          penDown = true;
        } else {
          ctx.lineTo(toPx(wx), py);
        }
        prevY = wy;
      }
      ctx.stroke();

      // Legend badge in top-right
      const labelY = 18 + idx * 24;
      ctx.fillStyle = eqColors[idx];
      ctx.font = '700 15px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(`y = ${rawEq.replace(/^y\s*=\s*/i, '')}`, W - 16, labelY);
    });
  }, [open, tab, eqs, range, darkBoard, eqColors]);

  const selectedEl = useMemo(
    () => ELEMENTS.find((el) => el[0] === selectedZ) || ELEMENTS[5],
    [selectedZ]
  );

  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      ELEMENTS.filter(
        (el) =>
          String(el[0]) === q ||
          el[1].toLowerCase().includes(q) ||
          el[2].toLowerCase().includes(q)
      ).map((el) => el[0])
    );
  }, [search]);

  if (!open) return null;

  const insertGraphToBoard = () => {
    const canvas = graphCanvasRef.current;
    if (!canvas) return;
    onInsertImageDataUrl(canvas.toDataURL('image/png'), 'Graph added to board');
    onClose();
  };

  const insertElementCardToBoard = () => {
    const [z, sym, name, mass, grp, per, catIdx, cfg] = selectedEl;
    const cat = CAT_META[catIdx];
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 300;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#111622';
    ctx.strokeStyle = cat.border;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 6, 468, 288, 22);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = cat.text;
    ctx.font = '700 26px "JetBrains Mono", monospace';
    ctx.fillText(`#${z}`, 30, 48);

    ctx.textAlign = 'right';
    ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(cat.label, 448, 46);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 84px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(sym, 30, 148);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(name, 30, 198);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.fillText(`Mass: ${mass} u   ·   Grp ${grp}  Per ${per <= 7 ? per : per === 8 ? '6 (La)' : '7 (Ac)'}`, 30, 238);
    ctx.fillStyle = '#7fe3ff';
    ctx.fillText(cfg, 30, 270);

    onInsertImageDataUrl(c.toDataURL('image/png'), `${name} (${sym}) pinned to board`);
    onClose();
  };

  const renderElementCell = (el: ElTuple) => {
    const [z, sym, name, , grp, per, catIdx] = el;
    const cat = CAT_META[catIdx];
    const isSelected = z === selectedZ;
    const dimmed = searchMatches ? !searchMatches.has(z) : false;
    return (
      <button
        key={z}
        type="button"
        onClick={() => setSelectedZ(z)}
        style={{
          gridColumnStart: grp,
          gridRowStart: per <= 7 ? per : per === 8 ? 9 : 10,
          backgroundColor: cat.bg,
          borderColor: isSelected ? '#ffffff' : cat.border,
        }}
        title={`${z} ${name}`}
        className={`h-11 rounded-md border text-left px-1 flex flex-col justify-center leading-none transition-all ${
          isSelected ? 'ring-2 ring-white scale-110 z-10' : 'hover:scale-105'
        } ${dimmed ? 'opacity-20' : 'opacity-100'}`}
      >
        <span className="font-mono-num text-[9px] text-white/75">{z}</span>
        <span className="text-xs font-extrabold" style={{ color: cat.text }}>
          {sym}
        </span>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5">
      <div className="bg-[#0e131d] border border-[#253044] rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#232b3b] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#151c29] border border-[#232b3b]">
            <button
              type="button"
              onClick={() => setTab('graph')}
              className={`h-9 px-3.5 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap ${
                tab === 'graph'
                  ? 'bg-[#00c4ff] text-[#041822]'
                  : 'text-[#cbd5e1] hover:text-white'
              }`}
            >
              <LineChart className="w-4 h-4" />
              Equation Graph Plotter
            </button>
            <button
              type="button"
              onClick={() => setTab('periodic')}
              className={`h-9 px-3.5 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors whitespace-nowrap ${
                tab === 'periodic'
                  ? 'bg-[#10d47a] text-[#031d14]'
                  : 'text-[#cbd5e1] hover:text-white'
              }`}
            >
              <Atom className="w-4 h-4" />
              Periodic Table
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close lab"
            className="w-10 h-10 rounded-xl bg-[#161c28] hover:bg-[#1e2636] border border-[#263042] text-white flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {tab === 'graph' ? (
          <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4 custom-scroll">
            <div className="space-y-4">
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#8c97ab]">Equations (y = f(x))</div>
                {eqs.map((val, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span
                      className="w-3 h-8 rounded-full shrink-0"
                      style={{ backgroundColor: eqColors[idx] }}
                    />
                    <div className="flex-1 flex items-center bg-[#090d14] border border-[#263042] rounded-xl px-3 h-11 focus-within:border-[#00c4ff]">
                      <span className="font-mono-num text-xs text-[#64748b] mr-1.5">y=</span>
                      <input
                        type="text"
                        value={val}
                        onChange={(e) => {
                          const next = [...eqs];
                          next[idx] = e.target.value;
                          setEqs(next);
                        }}
                        placeholder={idx === 0 ? 'x^2' : idx === 1 ? '2x + 1' : 'sin(x)'}
                        className="w-full bg-transparent text-sm font-mono-num text-white outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-[#8c97ab]">
                  <span>Axis Range</span>
                  <span className="font-mono-num text-white">±{range}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[5, 8, 15].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`h-9 rounded-lg border font-mono-num text-xs font-bold ${
                        range === r
                          ? 'bg-[#0b3d52] border-[#00c4ff] text-[#7fe3ff]'
                          : 'bg-[#161c28] border-[#263042] text-[#cbd5e1]'
                      }`}
                    >
                      ±{r}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#8c97ab]">Quick Presets</div>
                <div className="grid grid-cols-2 gap-2">
                  {GRAPH_PRESETS.map((pr) => (
                    <button
                      key={pr.label}
                      type="button"
                      onClick={() => setEqs([pr.eq1, pr.eq2, ''])}
                      className="h-9 px-2.5 rounded-lg bg-[#161c28] hover:bg-[#1e2636] border border-[#263042] text-xs font-semibold text-[#cbd5e1] truncate"
                    >
                      {pr.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={insertGraphToBoard}
                className="w-full h-12 rounded-xl bg-[#00c4ff] hover:bg-[#33d1ff] text-[#041822] text-sm font-bold flex items-center justify-center gap-2"
              >
                <PlusCircle className="w-4 h-4" />
                Insert Graph on Board
              </button>
            </div>

            <div className="bg-[#090d14] border border-[#232b3b] rounded-2xl p-2 flex items-center justify-center">
              <canvas
                ref={graphCanvasRef}
                width={840}
                height={520}
                className="w-full h-auto rounded-xl block"
              />
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scroll">
            {/* Search & Active Element Banner */}
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto] gap-3 items-center">
              <div className="flex items-center gap-3 bg-[#141a26] border border-[#263042] rounded-2xl p-3">
                <div
                  style={{
                    backgroundColor: CAT_META[selectedEl[6]].bg,
                    borderColor: CAT_META[selectedEl[6]].border,
                  }}
                  className="w-16 h-16 rounded-xl border-2 flex flex-col items-center justify-center shrink-0"
                >
                  <span className="font-mono-num text-[10px] text-white/80">{selectedEl[0]}</span>
                  <span
                    className="text-2xl font-extrabold leading-none"
                    style={{ color: CAT_META[selectedEl[6]].text }}
                  >
                    {selectedEl[1]}
                  </span>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-lg font-extrabold text-white">{selectedEl[2]}</span>
                    <span className="text-xs text-[#8c97ab]">·</span>
                    <span
                      className="text-xs font-bold"
                      style={{ color: CAT_META[selectedEl[6]].text }}
                    >
                      {CAT_META[selectedEl[6]].label}
                    </span>
                  </div>
                  <div className="font-mono-num text-xs text-[#cbd5e1] mt-1">
                    Mass: {selectedEl[3]} u · Group {selectedEl[4]} · {selectedEl[7]}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={insertElementCardToBoard}
                  className="h-11 px-4 rounded-xl bg-[#10d47a] hover:bg-[#22e58b] text-[#031d14] text-xs font-extrabold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                >
                  <PlusCircle className="w-4 h-4" />
                  Pin to Board
                </button>
              </div>

              <div className="flex items-center bg-[#090d14] border border-[#263042] rounded-xl px-3 h-12 w-full lg:w-64 focus-within:border-[#10d47a]">
                <Search className="w-4 h-4 text-[#64748b] mr-2 shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search element, symbol, Z..."
                  className="w-full bg-transparent text-xs text-white outline-none"
                />
              </div>
            </div>

            {/* 18-Column Grid */}
            <div className="overflow-x-auto pb-2 custom-scroll">
              <div
                className="grid gap-1 min-w-[780px]"
                style={{
                  gridTemplateColumns: 'repeat(18, minmax(38px, 1fr))',
                  gridTemplateRows: 'repeat(10, auto)',
                }}
              >
                {ELEMENTS.map(renderElementCell)}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
