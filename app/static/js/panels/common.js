/* Shared Plotly theme, colour meaning, display labels + small DOM helpers. */
export const C = {
  ink: "#14201f", muted: "#5b6b68", line: "#e2ddd0", paper: "#fffdf8",
  teal: "#0d6e63", tealSoft: "#8fb7a9", vermilion: "#c74b2b",
  amber: "#b8791f", graphite: "#3f4a48", navy: "#0f2f2c",
};

/* One colour meaning everywhere: hot / above target = theme red, cool / below = blue,
   neutral grey in between. Map, ranked list, calendar and bars all use these. */
export const PAL = {
  hot: "#c74b2b", hotDeep: "#7f2614", hotLight: "#e8a48b",
  cool: "#2f6b9a", coolDeep: "#173f63", coolLight: "#9cbdd6",
  neutral: "#e4e2dc", neutralInk: "#8a9490",
  band: "rgba(91,107,104,0.13)", // 2–4% target band
};

export const TARGET = [2, 4];

/* Diverging stops in value units for each measure. Year-on-year is centred on the
   2–4% target (in-target regions look neutral); the month-to-month change is centred at 0. */
export const SCALES = {
  yoy: [[-1, PAL.coolDeep], [0, PAL.cool], [1, PAL.coolLight], [2, PAL.neutral], [4, PAL.neutral],
        [6, PAL.hotLight], [8, PAL.hot], [10, PAL.hotDeep]],
  mom: [[-1.5, PAL.coolDeep], [-1, PAL.cool], [-0.5, PAL.coolLight], [0, PAL.neutral],
        [0.5, PAL.hotLight], [1, PAL.hot], [1.5, PAL.hotDeep]],
  // calendar: monthly headline inflation centred at 3%
  cal: [[0, PAL.cool], [1.5, PAL.coolLight], [3, PAL.neutral], [6, PAL.hotLight], [9, PAL.hot]],
};

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function scaleColor(stops, v) {
  if (v == null || Number.isNaN(v)) return null;
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [x1, c1] = stops[i];
    if (v <= x1) {
      const [x0, c0] = stops[i - 1];
      const f = x1 === x0 ? 1 : (v - x0) / (x1 - x0);
      const a = hex(c0), b = hex(c1);
      return `#${a.map((p, j) => Math.round(p + (b[j] - p) * f).toString(16).padStart(2, "0")).join("")}`;
    }
  }
  return stops[stops.length - 1][1];
}
// Plotly colorscale (0..1) from value stops; pairs with cmin/zmin = first, cmax/zmax = last.
export function plotlyScale(stops) {
  const lo = stops[0][0], hi = stops[stops.length - 1][0];
  return stops.map(([v, c]) => [(v - lo) / (hi - lo), c]);
}
export const cssRamp = (stops) => {
  const lo = stops[0][0], hi = stops[stops.length - 1][0];
  return `linear-gradient(90deg, ${stops.map(([v, c]) => `${c} ${((v - lo) / (hi - lo) * 100).toFixed(1)}%`).join(", ")})`;
};

/* Fonts and sizes shared by every chart. Minimum 12px for any chart text. */
export const FONT = '"Google Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const FONT_CODE = '"Google Sans Code", ui-monospace, "SF Mono", Menlo, Consolas, monospace';
export const FS = { tick: 12, label: 13, base: 13, hover: 13 };
const tickFont = { family: FONT, size: FS.tick, color: C.muted };
const titleFont = { family: FONT, size: FS.label, color: C.ink };

const axisDefaults = () => ({ gridcolor: C.line, zeroline: false, automargin: true, tickfont: { ...tickFont } });
function axis(a = {}) {
  const out = { ...axisDefaults(), ...a, tickfont: { ...tickFont, ...(a.tickfont || {}) } };
  if (a.title != null) {
    const t = typeof a.title === "string" ? { text: a.title } : a.title;
    out.title = { ...t, font: { ...titleFont, ...(t.font || {}) }, standoff: t.standoff ?? 8 };
  }
  return out;
}
// Colorbar with the shared fonts.
export function colorbar(cb = {}) {
  const t = typeof cb.title === "string" ? { text: cb.title } : cb.title || {};
  return {
    thickness: 10, len: 0.8, outlinewidth: 0, ...cb,
    tickfont: { ...tickFont, ...(cb.tickfont || {}) },
    title: { ...t, font: { ...titleFont, ...(t.font || {}) } },
  };
}
// Annotation with the shared font.
export const note = (a) => ({ showarrow: false, ...a, font: { family: FONT, size: FS.tick, color: C.muted, ...(a.font || {}) } });

export const baseLayout = (overrides = {}) => {
  const { xaxis, yaxis, yaxis2, legend, font, hoverlabel, annotations, ...rest } = overrides;
  const layout = {
    paper_bgcolor: C.paper,
    plot_bgcolor: C.paper,
    font: { family: FONT, size: FS.base, color: C.ink, ...(font || {}) },
    margin: { l: 48, r: 18, t: 14, b: 40 },
    hoverlabel: { bgcolor: C.navy, bordercolor: C.navy, ...(hoverlabel || {}),
      font: { family: FONT, color: "#f6f4ee", size: FS.hover, ...(hoverlabel?.font || {}) } },
    xaxis: axis(xaxis),
    yaxis: axis(yaxis),
    legend: { orientation: "h", y: 1.12, x: 0, ...(legend || {}),
      font: { family: FONT, size: FS.tick, color: C.ink, ...(legend?.font || {}) } },
    ...rest,
  };
  if (yaxis2) layout.yaxis2 = axis(yaxis2);
  if (annotations) layout.annotations = annotations.map(note);
  return layout;
};

// Light 2–4% target band drawn under the data.
export const targetBand = () => ({
  type: "rect", xref: "paper", x0: 0, x1: 1, y0: TARGET[0], y1: TARGET[1],
  fillcolor: PAL.band, line: { width: 0 }, layer: "below",
});
export const bandLabel = () => ({ xref: "paper", x: 0.005, xanchor: "left", y: TARGET[1], yanchor: "top",
  text: "2–4% target", font: { size: 12, color: C.muted } });

export const config = { displayModeBar: false, responsive: true };
export const narrow = () => matchMedia("(max-width: 600px)").matches;

/* Plain-language display names. PSA's level-1 COICOP groups, by code. */
export const SECTOR_LABELS = {
  "01": "Food & drinks",
  "02": "Alcohol & tobacco",
  "03": "Clothing & footwear",
  "04": "Housing, water & utilities",
  "05": "Furnishings & household",
  "06": "Health",
  "07": "Transport",
  "08": "Information & communication",
  "09": "Recreation & culture",
  "10": "Education",
  "11": "Restaurants & hotels",
  "12": "Financial services",
  "13": "Personal care & misc.",
};
export const sentenceCase = (s = "") => {
  const t = s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  return t.replace(/\(([a-z]{1,4})\)/g, (_, a) => `(${a.toUpperCase()})`);
};
export const sectorLabel = (code, name = "") => SECTOR_LABELS[String(code).padStart(2, "0")] || sentenceCase(name);

export const FEATURE_LABELS = {
  ma3: "3-month average", ma6: "6-month average", ma12: "12-month average",
  time_idx: "Time trend", vol12: "12-month volatility",
  lag1: "Inflation 1 month ago", lag2: "Inflation 2 months ago", lag3: "Inflation 3 months ago",
  lag6: "Inflation 6 months ago", lag12: "Inflation 12 months ago",
  // two encodings of one season; Plotly merges equal category names, so they stay distinct
  month_sin: "Season (calendar month), part 1", month_cos: "Season (calendar month), part 2",
};
export const featureLabel = (f) => FEATURE_LABELS[f] || f;

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function monthLabel(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleString("en", { month: "short", year: "numeric" });
}

export function statusChip(value) {
  return value > 4 ? "red" : "green";
}

export function clearNode(node) { while (node.firstChild) node.removeChild(node.firstChild); }

export function empty(container, text = "No data for this selection.") {
  container.innerHTML = `<div class="empty">${text}</div>`;
}

export function csvDownload(filename, rows) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const lines = [keys.join(",")];
  rows.forEach((r) => lines.push(keys.map((k) => {
    const v = r[k] ?? "";
    return /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : v;
  }).join(",")));
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
