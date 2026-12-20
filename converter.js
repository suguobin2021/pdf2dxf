// PDF -> DXF conversion core. Pure ES module: works in the browser and in Node.
// Copyright (c) 2026 Guobin Su. MIT License.

const PT_TO = { mm: 25.4 / 72, in: 1 / 72, pt: 1 };

function mul(m, n) {
  // m then n?  Returns m x n in PDF convention: [a b c d e f]
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}
function apply(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function toRGB(args) {
  if (!args) return [0, 0, 0];
  if (typeof args[0] === 'string' && args[0][0] === '#') {
    const h = args[0];
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }
  if (typeof args === 'string' && args[0] === '#') return toRGB([args]);
  return [args[0] | 0, args[1] | 0, args[2] | 0];
}
function hex(rgb) {
  return rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

// Nearest AutoCAD Color Index among the basic colours.
const ACI = [
  [1, [255, 0, 0]], [2, [255, 255, 0]], [3, [0, 255, 0]], [4, [0, 255, 255]],
  [5, [0, 0, 255]], [6, [255, 0, 255]], [7, [0, 0, 0]], [7, [255, 255, 255]],
  [8, [128, 128, 128]], [9, [192, 192, 192]], [30, [255, 127, 0]], [250, [51, 51, 51]],
];
export function aciFor(rgb) {
  let best = 7, bd = Infinity;
  for (const [i, c] of ACI) {
    const d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function bezier(p0, p1, p2, p3, segs) {
  const out = [];
  for (let i = 1; i <= segs; i++) {
    const t = i / segs, u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.push([
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
    ]);
  }
  return out;
}
function segsFor(p0, p1, p2, p3) {
  const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) + Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
  return Math.max(4, Math.min(64, Math.ceil(len / 2))); // ~1 segment per 2pt of control polygon
}

// A closed, curved, evenly-round outline becomes a true CIRCLE.
function asCircle(pts) {
  if (pts.length < 12) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const w = x1 - x0, h = y1 - y0;
  if (w <= 0 || Math.abs(w - h) > 0.01 * w) return null;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = w / 2;
  for (const [x, y] of pts) if (Math.abs(Math.hypot(x - cx, y - cy) - r) > 0.005 * r + 1e-3) return null;
  return { cx, cy, r };
}

/**
 * Extract vector geometry + text from a pdf.js page.
 * @returns {{paths:Array, texts:Array, stats:Object, width:number, height:number}}
 *   coordinates are in PDF points, origin at page lower-left (y up, like DXF).
 */
export async function extractPage(page, OPS, opts = {}) {
  const includeFills = opts.includeFills !== false;
  const includeText = opts.includeText !== false;
  const [vx0, vy0, vx1, vy1] = page.view;
  const base = [1, 0, 0, 1, -vx0, -vy0];
  const ops = await page.getOperatorList();
  const paths = [];
  const stats = { images: 0, skippedWhiteFills: 0, clips: 0 };

  let st = { ctm: base, stroke: [0, 0, 0], fill: [0, 0, 0], dash: null };
  const stack = [];
  let subpaths = []; // [{pts:[[x,y]...], closed}]
  let cur = null;
  let cp = null; // current point in user space (untransformed)
  let pendingClip = false;

  const T = (x, y) => apply(st.ctm, x, y);
  const startSub = (x, y) => { cur = { pts: [T(x, y)], closed: false, start: [x, y] }; subpaths.push(cur); cp = [x, y]; };

  function emit(kind) {
    // kind: 'stroke' | 'fill' | 'both'
    const color = kind === 'fill' ? st.fill : st.stroke;
    if (kind === 'fill') {
      if (!includeFills) return;
      if (color[0] > 245 && color[1] > 245 && color[2] > 245) { stats.skippedWhiteFills++; return; }
    }
    for (const sp of subpaths) {
      if (sp.pts.length < 2) continue;
      // drop consecutive duplicates
      const pts = [sp.pts[0]];
      for (let i = 1; i < sp.pts.length; i++) {
        const p = sp.pts[i], q = pts[pts.length - 1];
        if (Math.abs(p[0] - q[0]) > 1e-6 || Math.abs(p[1] - q[1]) > 1e-6) pts.push(p);
      }
      let closed = sp.closed || kind !== 'stroke';
      if (pts.length > 2) {
        const a = pts[0], b = pts[pts.length - 1];
        if (Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6) { pts.pop(); closed = true; }
      }
      if (pts.length < 2) continue;
      if (pts.length === 2) closed = false;
      const circle = closed && sp.curved ? asCircle(pts) : null;
      paths.push({ pts, closed, rgb: color.slice(), kind, circle, dashed: kind === 'stroke' && !!st.dash });
    }
  }
  function endPath() { subpaths = []; cur = null; }

  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    switch (fn) {
      case OPS.save: stack.push({ ...st }); break;
      case OPS.restore: if (stack.length) st = stack.pop(); break;
      case OPS.transform: st = { ...st, ctm: mul(args, st.ctm) }; break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...st });
        if (args && args[0]) st = { ...st, ctm: mul(args[0], st.ctm) };
        break;
      case OPS.paintFormXObjectEnd: if (stack.length) st = stack.pop(); break;
      case OPS.setDash: {
        const arr = args && args[0];
        st = { ...st, dash: Array.isArray(arr) && arr.some((v) => v > 0) ? arr.slice() : null };
        break;
      }
      case OPS.setStrokeRGBColor: st = { ...st, stroke: toRGB(args) }; break;
      case OPS.setFillRGBColor: st = { ...st, fill: toRGB(args) }; break;
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject:
      case OPS.paintJpegXObject: case OPS.paintImageXObjectRepeat:
        stats.images++; break;
      case OPS.constructPath: {
        const [sub, coords] = args;
        let k = 0;
        for (const op of sub) {
          switch (op) {
            case OPS.moveTo: startSub(coords[k], coords[k + 1]); k += 2; break;
            case OPS.lineTo:
              if (!cur && cp) startSub(cp[0], cp[1]);
              if (!cur) startSub(coords[k], coords[k + 1]);
              else { cur.pts.push(T(coords[k], coords[k + 1])); cp = [coords[k], coords[k + 1]]; }
              k += 2; break;
            case OPS.curveTo: case OPS.curveTo2: case OPS.curveTo3: {
              let c1, c2, e;
              const p0 = cp || [coords[k], coords[k + 1]];
              if (op === OPS.curveTo) { c1 = [coords[k], coords[k + 1]]; c2 = [coords[k + 2], coords[k + 3]]; e = [coords[k + 4], coords[k + 5]]; k += 6; }
              else if (op === OPS.curveTo2) { c1 = p0; c2 = [coords[k], coords[k + 1]]; e = [coords[k + 2], coords[k + 3]]; k += 4; }
              else { c1 = [coords[k], coords[k + 1]]; c2 = [coords[k + 2], coords[k + 3]]; e = c2; k += 4; }
              if (!cur) startSub(p0[0], p0[1]);
              const P = [T(...p0), T(...c1), T(...c2), T(...e)];
              cur.pts.push(...bezier(...P, segsFor(...P)));
              cur.curved = true;
              cp = e;
              break;
            }
            case OPS.rectangle: {
              const [x, y, w, h] = [coords[k], coords[k + 1], coords[k + 2], coords[k + 3]];
              k += 4;
              const r = { pts: [T(x, y), T(x + w, y), T(x + w, y + h), T(x, y + h)], closed: true };
              subpaths.push(r); cur = null; cp = [x, y];
              break;
            }
            case OPS.closePath:
              if (cur) { cur.closed = true; cp = cur.start; cur = null; }
              break;
            default: break;
          }
        }
        break;
      }
      case OPS.stroke: emit('stroke'); endPath(); break;
      case OPS.closeStroke: if (subpaths.length) subpaths[subpaths.length - 1].closed = true; emit('stroke'); endPath(); break;
      case OPS.fill: case OPS.eoFill: emit('fill'); endPath(); break;
      case OPS.fillStroke: case OPS.eoFillStroke: case OPS.closeFillStroke: case OPS.closeEOFillStroke:
        emit('stroke'); endPath(); break; // outline once, in stroke colour
      case OPS.clip: case OPS.eoClip: pendingClip = true; stats.clips++; break;
      case OPS.endPath: endPath(); pendingClip = false; break;
      default: break;
    }
  }
  void pendingClip;

  const texts = [];
  if (includeText) {
    const tc = await page.getTextContent();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const m = it.transform;
      const p = apply(base, m[4], m[5]);
      const h = Math.hypot(m[2], m[3]) || Math.hypot(m[0], m[1]);
      const rot = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
      texts.push({ str: it.str, x: p[0], y: p[1], h, rot, w: it.width });
    }
  }
  // Honour the page's /Rotate so the DXF comes out the way the PDF viewer shows it.
  let W = vx1 - vx0, H = vy1 - vy0;
  const rot = (((page.rotate || 0) % 360) + 360) % 360;
  if (rot) {
    const R = rot === 90 ? ([x, y]) => [y, W - x] : rot === 180 ? ([x, y]) => [W - x, H - y] : ([x, y]) => [H - y, x];
    for (const p of paths) {
      p.pts = p.pts.map(R);
      if (p.circle) { const [cx, cy] = R([p.circle.cx, p.circle.cy]); p.circle = { ...p.circle, cx, cy }; }
    }
    for (const t of texts) { [t.x, t.y] = R([t.x, t.y]); t.rot -= rot; }
    if (rot !== 180) [W, H] = [H, W];
  }
  return { paths, texts, stats, width: W, height: H, rotate: rot };
}

// ---------------- DXF writer (R12 / AC1009, ASCII) ----------------
// AutoCAD control codes for the common drafting symbols, so they show even with the SHX fonts.
const ACAD_SYM = { '\u00D8': '%%c', '\u2300': '%%c', '\u00F8': '%%c', '\u00B1': '%%p', '\u00B0': '%%d' };
const CJK = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/;
function dxfStr(s) {
  let o = '';
  s = s.replace(/[\u00D8\u2300\u00F8\u00B1\u00B0]/g, (c) => ACAD_SYM[c]);
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 32) continue;
    o += c > 126 ? '\\U+' + c.toString(16).toUpperCase().padStart(4, '0') : ch;
  }
  return o;
}
const f = (n) => (Math.abs(n) < 1e-9 ? '0.0' : (+n.toFixed(6)).toString());

/**
 * @param data result of extractPage
 * @param opts {units:'mm'|'in'|'pt', scale:number (drawing scale factor, e.g. 10 for 1:10), layerByColor:bool}
 */
export function toDXF(data, opts = {}) {
  const units = opts.units || 'mm';
  const k = (PT_TO[units] || PT_TO.mm) * (opts.scale || 1);
  const layerByColor = opts.layerByColor !== false;
  const layers = new Map([['0', 7], ['TEXT', 7]]);
  const ents = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const bb = (x, y) => { if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; };
  let nLine = 0, nPoly = 0, nText = 0, nCircle = 0, nDashed = 0;
  const lt = (p) => (p.dashed ? (nDashed++, '\n6\nDASHED') : '');

  for (const p of data.paths) {
    const layer = layerByColor ? 'PDF_' + hex(p.rgb) : '0';
    if (!layers.has(layer)) layers.set(layer, aciFor(p.rgb));
    const pts = p.pts.map(([x, y]) => [x * k, y * k]);
    pts.forEach(([x, y]) => bb(x, y));
    if (p.circle && opts.circles !== false) {
      ents.push(`0\nCIRCLE\n8\n${layer}${lt(p)}\n10\n${f(p.circle.cx * k)}\n20\n${f(p.circle.cy * k)}\n30\n0.0\n40\n${f(p.circle.r * k)}`);
      nCircle++;
    } else if (pts.length === 2 && !p.closed) {
      ents.push(`0\nLINE\n8\n${layer}${lt(p)}\n10\n${f(pts[0][0])}\n20\n${f(pts[0][1])}\n30\n0.0\n11\n${f(pts[1][0])}\n21\n${f(pts[1][1])}\n31\n0.0`);
      nLine++;
    } else {
      let s = `0\nPOLYLINE\n8\n${layer}${lt(p)}\n66\n1\n10\n0.0\n20\n0.0\n30\n0.0\n70\n${p.closed ? 1 : 0}`;
      for (const [x, y] of pts) s += `\n0\nVERTEX\n8\n${layer}\n10\n${f(x)}\n20\n${f(y)}\n30\n0.0`;
      s += `\n0\nSEQEND\n8\n${layer}`;
      ents.push(s);
      nPoly++;
    }
  }
  for (const t of data.texts) {
    const x = t.x * k, y = t.y * k, h = Math.max(t.h * k, 1e-3);
    const a = (t.rot * Math.PI) / 180, w = (t.w || 0) * k, c = Math.cos(a), sn = Math.sin(a);
    bb(x, y); bb(x + w * c, y + w * sn); bb(x - h * sn, y + h * c); bb(x + w * c - h * sn, y + w * sn + h * c);
    ents.push(`0\nTEXT\n8\nTEXT\n10\n${f(x)}\n20\n${f(y)}\n30\n0.0\n40\n${f(h)}\n1\n${dxfStr(t.str)}\n50\n${f(t.rot)}`);
    nText++;
  }
  const hasCJK = data.texts.some((t) => CJK.test(t.str));
  if (!isFinite(minX)) { minX = minY = 0; maxX = data.width * k; maxY = data.height * k; }

  const layerTable = [...layers].map(([n, c]) => `0\nLAYER\n2\n${n}\n70\n0\n62\n${c}\n6\nCONTINUOUS`).join('\n');
  const out = [
    '999', `PDF2DXF v3 - units: ${units}, scale x${opts.scale || 1}`,
    '0', 'SECTION', '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1009',
    '9', '$INSBASE', '10', '0.0', '20', '0.0', '30', '0.0',
    '9', '$EXTMIN', '10', f(minX), '20', f(minY), '30', '0.0',
    '9', '$EXTMAX', '10', f(maxX), '20', f(maxY), '30', '0.0',
    '9', '$LIMMIN', '10', '0.0', '20', '0.0',
    '9', '$LIMMAX', '10', f(data.width * k), '20', f(data.height * k),
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LTYPE', '70', '2',
    '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0',
    '0', 'LTYPE', '2', 'DASHED', '70', '0', '3', '__ __ __', '72', '65', '73', '2', '40', f(9 * k), '49', f(6 * k), '49', f(-3 * k),
    '0', 'ENDTAB',
    '0', 'TABLE', '2', 'LAYER', '70', String(layers.size),
    layerTable,
    '0', 'ENDTAB',
    '0', 'TABLE', '2', 'STYLE', '70', '1',
    '0', 'STYLE', '2', 'STANDARD', '70', '0', '40', '0.0', '41', '1.0', '50', '0.0', '71', '0', '42', '2.5', '3', hasCJK ? 'simsun.ttc' : 'txt', '4', '\u0000',
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    ents.join('\n'),
    '0', 'ENDSEC',
    '0', 'EOF',
  ].filter((x) => x !== '').join('\n').replace(/\u0000/g, '') + '\n';
  return {
    dxf: out,
    counts: { lines: nLine, polylines: nPoly, circles: nCircle, texts: nText, layers: layers.size, dashed: nDashed },
    extents: [minX, minY, maxX, maxY],
  };
}
