/* Overview panels: headline vs core, calendar, long run, focus line. */
import { get } from "../api.js";
import { setState } from "../store.js";
import { C, SCALES, baseLayout, config, colorbar, plotlyScale, targetBand, bandLabel, $, empty, narrow } from "./common.js";

let national = { start: null, end: null };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export async function renderOverview(state) {
  const range = { start: state.start, end: state.end };
  if (national.start !== state.start || national.end !== state.end) {
    national = { ...range, rows: (await get("/series/headline", range)).data };
  }
  const rows = national.rows || [];

  if (document.getElementById("headlineChart")) drawHeadline(rows);
  if (document.getElementById("calendarChart")) drawCalendar((await get("/calendar", range)).data);
  if (document.getElementById("longChart")) {
    drawLong((await get("/series/headline", { start: "1958-01-01", end: "2026-10-01" })).data);
  }
  bindFocusClicks();
  await drawFocus(state, rows);
}

function focusFromDate(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return;
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  setState({ focusDate: date });
}

function bindFocusClicks() {
  const bind = (id, handler) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (typeof el.on !== "function") {
      requestAnimationFrame(() => bind(id, handler));
      return;
    }
    if (el._focusBound) return;
    el.on("plotly_click", handler);
    el._focusBound = true;
  };
  bind("headlineChart", (e) => focusFromDate(e.points?.[0]?.x));
  bind("longChart", (e) => focusFromDate(e.points?.[0]?.x));
  bind("focusChart", (e) => focusFromDate(e.points?.[0]?.x));
  bind("calendarChart", (e) => {
    const p = e.points?.[0];
    if (!p) return;
    const month = Number(p.x);
    const year = Number(p.y);
    if (!month || !year) return;
    setState({ focusDate: `${year}-${String(month).padStart(2, "0")}-01` });
  });
}

// Last non-null point of a series, for direct labels.
function lastPoint(xs, ys) {
  for (let i = ys.length - 1; i >= 0; i--) if (ys[i] != null) return [xs[i], ys[i]];
  return [null, null];
}

function drawHeadline(rows) {
  const dates = rows.map((r) => r.date);
  const headline = rows.map((r) => r.headline);
  const core = rows.map((r) => r.core);
  const ma = rows.map((r) => r.ma12);
  const [hx, hy] = lastPoint(dates, headline);
  const [cx, cy] = lastPoint(dates, core);
  // Direct labels in the right margin; nudge apart when the two end values are close.
  const span = Math.max(...headline.filter((v) => v != null), 1);
  const gap = hy != null && cy != null ? hy - cy : 99;
  const nudge = Math.abs(gap) < span * 0.12 ? 12 : 0;
  const endLabel = (x, y, text, color, dir) => ({
    x, y, xref: "x", yref: "y", xanchor: "left", yanchor: "middle", xshift: 8, yshift: dir * nudge,
    text, align: "left", font: { size: 12, color },
  });
  Plotly.react("headlineChart", [
    { x: dates, y: headline, type: "scatter", mode: "lines", name: "Overall inflation", showlegend: false,
      line: { color: C.teal, width: 2.4 }, hovertemplate: "Overall %{x|%b %Y}: %{y:.1f}%<extra></extra>" },
    { x: dates, y: core, type: "scatter", mode: "lines", name: "Core inflation", showlegend: false,
      line: { color: C.graphite, width: 1.6, dash: "dash" },
      hovertemplate: "Core %{x|%b %Y}: %{y:.1f}%<extra></extra>" },
    { x: dates, y: ma, type: "scatter", mode: "lines", name: "12-month average", visible: "legendonly",
      line: { color: C.muted, width: 1.2, dash: "dot" }, hovertemplate: "12-month average: %{y:.1f}%<extra></extra>" },
    { x: [hx, cx], y: [hy, cy], type: "scatter", mode: "markers", showlegend: false, hoverinfo: "skip",
      marker: { size: 7, color: [C.teal, C.graphite], line: { color: C.paper, width: 1.5 } } },
  ], baseLayout({
    yaxis: { title: "Inflation (%)" },
    xaxis: { gridcolor: "rgba(0,0,0,0)" },
    margin: { l: 48, r: 64, t: 10, b: 30 },
    showlegend: true,
    legend: { orientation: "h", x: 0, xanchor: "left", y: -0.12, yanchor: "top" },
    shapes: [targetBand()],
    annotations: [
      bandLabel(),
      ...(hy != null ? [endLabel(hx, hy, `<b>Overall<br>${hy.toFixed(1)}%</b>`, C.teal, gap >= 0 ? 1 : -1)] : []),
      ...(cy != null ? [endLabel(cx, cy, `Core<br>${cy.toFixed(1)}%`, C.graphite, gap >= 0 ? -1 : 1)] : []),
    ],
  }), config);
}

function drawCalendar(rows) {
  const years = [...new Set(rows.map((r) => r.year))];
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const cell = (y, m) => rows.find((r) => r.year === y && r.month === m);
  const z = years.map((y) => months.map((m) => cell(y, m)?.value ?? null));
  const text = years.map((y) => months.map((m) => {
    const v = cell(y, m)?.value;
    return v == null ? "" : `${MONTHS[m - 1]} ${y}: ${v.toFixed(1)}%`;
  }));
  const stops = SCALES.cal;
  const lo = stops[0][0], hi = stops[stops.length - 1][0];
  Plotly.react("calendarChart", [{
    type: "heatmap", z, x: months, y: years, text,
    colorscale: plotlyScale(stops), zmin: lo, zmax: hi, xgap: 2, ygap: 2,
    colorbar: colorbar({
      title: { text: "Inflation", side: "top" },
      tickvals: [lo, 3, 6, hi], ticktext: [`${lo}% cooler`, "3%", "6%", `${hi}%+ hotter`],
      len: 0.9,
    }),
    hovertemplate: "%{text}<extra></extra>",
  }], baseLayout({
    yaxis: { autorange: "reversed", type: "category", gridcolor: "rgba(0,0,0,0)" },
    xaxis: { tickmode: "array", tickvals: months, ticktext: ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"], gridcolor: "rgba(0,0,0,0)" },
    margin: { l: 50, r: 10, t: 8, b: 26 },
  }), config);
}

function drawLong(rows) {
  Plotly.react("longChart", [{
    x: rows.map((r) => r.date), y: rows.map((r) => r.headline), type: "scatter",
    mode: "lines", line: { color: C.graphite, width: 1.2 },
    hovertemplate: "%{x|%b %Y}: %{y:.1f}%<extra></extra>",
  }], baseLayout({
    yaxis: { title: "Inflation (%)" }, margin: { l: 44, r: 12, t: 8, b: 30 },
    shapes: [targetBand()], annotations: [bandLabel()],
  }), config);
}

async function drawFocus(state, nat) {
  if (!document.getElementById("focusChart")) return;
  const natTrace = {
    x: nat.map((r) => r.date), y: nat.map((r) => r.headline), type: "scatter",
    mode: "lines", name: "Philippines (national)",
    hovertemplate: "National %{x|%b %Y}: %{y:.1f}%<extra></extra>",
  };
  const traces = [natTrace];
  let annotations = [];
  if (state.region) {
    const reg = (await get("/series/region", { region: state.region, start: state.start, end: state.end })).data;
    if (!reg.length) { empty($("#focusChart")); return; }
    natTrace.line = { color: C.muted, width: 1.6, dash: "dot" };
    traces.unshift({
      x: reg.map((r) => r.date), y: reg.map((r) => r.value), type: "scatter",
      mode: "lines", name: state.region, line: { color: C.teal, width: 2.4 },
      hovertemplate: "Region %{x|%b %Y}: %{y:.1f}%<extra></extra>",
    });
  } else {
    natTrace.line = { color: C.graphite, width: 2 };
    annotations = [{ xref: "paper", yref: "paper", x: 0.01, y: 0.98, xanchor: "left", yanchor: "top",
      text: "Pick a region on the map or list to compare", font: { size: 13, color: C.muted },
      bgcolor: "rgba(255,253,248,0.9)" }];
  }
  Plotly.react("focusChart", traces, baseLayout({
    yaxis: { title: "Inflation (%)" }, margin: { l: 48, r: 12, t: 10, b: 30 },
    showlegend: !!state.region,
    legend: narrow() ? { orientation: "h", y: -0.18, yanchor: "top" } : { orientation: "h", y: 1.02, yanchor: "bottom" },
    shapes: [targetBand()], annotations,
  }), config);
  $("#focusLabel").textContent = state.region || "Philippines";
}
