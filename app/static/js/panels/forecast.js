/* Forecast tab: live SARIMA/ETS fits with scenario controls and fan chart. */
import { post, get } from "../api.js";
import { C, TARGET, baseLayout, config, targetBand, $, csvDownload, narrow, sentenceCase } from "./common.js";

let last = null;

export async function renderBacktest() {
  const m = await get("/model/metrics"); // fallback if endpoint missing is handled below
  return m;
}

export async function initForecast(meta) {
  const nodeSel = $("#fcNode");
  if (nodeSel && nodeSel.options.length <= 1) {
    meta.shock_nodes.slice(0, 40).forEach((n) => {
      const o = document.createElement("option");
      o.value = n.code;
      o.textContent = `${sentenceCase(n.name)} (${n.weight}% of basket)`;
      nodeSel.appendChild(o);
    });
  }
  const horizon = $("#fcHorizon"), shock = $("#fcShock");
  horizon.addEventListener("input", () => { $("#fcHorizonVal").textContent = horizon.value; });
  shock.addEventListener("input", () => { $("#fcShockVal").textContent = shock.value; });
  $("#fcRun").addEventListener("click", () => run());
  $("#fcCsvBtn").addEventListener("click", () => {
    if (!last) return;
    const rows = last.data.flatMap((p) => p.rows.map((r) => ({ model: p.model, ...r })));
    csvDownload("forecast.csv", rows);
  });
  $("#fcSqlBtn").addEventListener("click", async () => {
    const drawer = $("#fcSql");
    drawer.classList.toggle("open");
    if (drawer.classList.contains("open")) {
      const sql = (await get("/sql/headline")).data.sql; // show pipeline provenance for the fit input
      $("#fcSql pre").textContent =
        "-- Input series the forecast is fitted on (headline.sql)\n" + sql;
    }
  });
  bindNarrative();
}

function bindNarrative() {
  const holder = $("#backtestTable");
  get("/model/backtest").then((res) => {
    const rows = res.data || [];
    if (!rows.length) return;
    holder.innerHTML = "<tr><th>Fold</th><th>Model</th><th>Average error</th><th>RMS error</th></tr>" +
      rows.map((r) => `<tr><td>${r.window}</td><td class="name">${r.model}</td>` +
        `<td>${r.MAE.toFixed(2)}</td><td>${r.RMSE.toFixed(2)}</td></tr>`).join("");
  }).catch(() => {
    holder.innerHTML = `<tr><td colspan="4">Backtest artifact unavailable.</td></tr>`;
  });
}

export async function run(state) {
  const payload = {
    model: $("#fcModel").value,
    horizon: Number($("#fcHorizon").value),
    shock_node: $("#fcNode").value || null,
    shock_pct: Number($("#fcShock").value),
    shock_start: Number($("#fcShockStart").value),
  };
  const btn = $("#fcRun");
  btn.disabled = true;
  btn.textContent = "Fitting…";
  try {
    last = await post("/forecast", payload);
    draw(last);
    if (last.meta?.error) {
      $("#fcMeta").textContent = `Fit failed: ${last.meta.error}`;
    }
  } catch (err) {
    $("#fcMeta").textContent = `Forecast request failed: ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = "Fit forecast";
  }
}

const MODEL_COLORS = { SARIMA: C.teal, ETS: C.amber }; // red is reserved for "hot / above target"
const MODEL_FILL = { SARIMA: "13,110,99", ETS: "184,121,31" };

function draw(body) {
  const traces = [];
  const hist = body.history || [];
  const scenario = (body.baseline || []).length ? body.data || [] : [];
  // With a what-if, the bands and solid line are the no-change baseline; the scenario is a dashed line.
  const paths = scenario.length ? body.baseline : body.data || [];
  const visibleVals = hist.map((h) => h.value);
  traces.push({
    x: hist.map((h) => h.date), y: hist.map((h) => h.value), type: "scatter",
    mode: "lines", name: "Actual", line: { color: C.ink, width: 1.8 },
    hovertemplate: "Actual %{x|%b %Y}: %{y:.1f}%<extra></extra>",
  });
  paths.forEach((path) => {
    const c = MODEL_COLORS[path.model] || C.graphite;
    const rgb = MODEL_FILL[path.model] || "63,74,72";
    const rows = path.rows;
    const x = rows.map((r) => r.date);
    const band = (lo, hi, level, alpha, visible) => {
      const group = `${path.model}${level}`;
      traces.push({ x, y: rows.map((r) => r[hi]), type: "scatter", mode: "lines", line: { width: 0 },
        showlegend: false, hoverinfo: "skip", legendgroup: group, visible });
      traces.push({ x, y: rows.map((r) => r[lo]), type: "scatter", mode: "lines", line: { width: 0 },
        fill: "tonexty", fillcolor: `rgba(${rgb},${alpha})`, legendgroup: group, visible,
        name: `${path.model} ${level}% range`, hoverinfo: "skip" });
    };
    band("lo95", "hi95", 95, 0.10, "legendonly");
    band("lo80", "hi80", 80, 0.22, true);
    traces.push({
      x, y: rows.map((r) => r.inflation), type: "scatter", mode: "lines",
      name: scenario.length ? `${path.model} baseline (no price change)` : `${path.model} forecast`,
      line: { color: c, width: 2.2 },
      customdata: rows.map((r) => [r.lo80, r.hi80]),
      hovertemplate: "%{x|%b %Y}: %{y:.1f}% (80% range %{customdata[0]:.1f}–%{customdata[1]:.1f}%)<extra>" + path.model + "</extra>",
    });
    rows.forEach((r) => visibleVals.push(r.inflation, r.lo80, r.hi80));
  });
  scenario.forEach((path) => {
    const rows = path.rows;
    traces.push({
      x: rows.map((r) => r.date), y: rows.map((r) => r.inflation), type: "scatter", mode: "lines",
      name: `${path.model} what-if scenario`,
      line: { color: MODEL_COLORS[path.model] || C.graphite, width: 2.2, dash: "dash" },
      hovertemplate: "What-if %{x|%b %Y}: %{y:.1f}%<extra>" + path.model + "</extra>",
    });
    rows.forEach((r) => visibleVals.push(r.inflation));
  });
  // Clamp to the data and the 80% band so the 95% band (legend-only) can't squeeze the chart.
  const vals = visibleVals.filter((v) => v != null && Number.isFinite(v));
  const lo = Math.min(...vals, 0), hi = Math.max(...vals, TARGET[1]);
  const pad = (hi - lo) * 0.08;
  const startX = hist[hist.length - 1]?.date;
  Plotly.react("fanChart", traces, baseLayout({
    yaxis: { title: "Inflation (%)", range: [lo - (lo < 0 ? pad : 0), hi + pad] },
    xaxis: {},
    margin: { l: 52, r: 16, t: 24, b: 30 },
    legend: narrow() ? { orientation: "h", y: -0.14, yanchor: "top" } : { orientation: "h", y: 1.04, yanchor: "bottom" },
    shapes: [
      targetBand(),
      ...(startX ? [{ type: "line", xref: "x", yref: "paper", x0: startX, x1: startX, y0: 0, y1: 1,
        line: { color: C.muted, width: 1, dash: "dot" } }] : []),
    ],
    annotations: startX ? [{ xref: "x", yref: "paper", x: startX, y: 1, xanchor: "left", yanchor: "top",
      xshift: 4, text: "Forecast starts", font: { size: 12, color: C.muted } }] : [],
  }), config);
  const n = body.data?.[0]?.rows?.length || 0;
  const models = (body.data || []).map((p) => p.model).join(" and ");
  $("#fcMeta").textContent = `${models}, ${n} months ahead. Shaded band = 80% likely range (turn on the 95% range in the legend). ` +
    (scenario.length ? "Dashed line = your what-if price change; solid line = forecast with no price change. " : "") +
    "Price changes use the 2018 basket-weight approximation.";
  const fit = body.meta?.fit_ms ? `Fit time ${body.meta.fit_ms} ms. ` : "";
  const aic = (body.data || []).filter((p) => p.aic != null).map((p) => `${p.model} AIC ${p.aic}`).join(", ");
  const info = $("#fcFitInfo");
  if (info) info.textContent = `${aic ? `${aic}. ` : ""}${fit}`.trim() || "Fit details appear after a forecast runs.";
}
