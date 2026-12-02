/* Spending categories: contribution bars and detail table. */
import { get } from "../api.js";
import { setState } from "../store.js";
import { C, PAL, baseLayout, config, sectorLabel, narrow, $ } from "./common.js";

export async function renderDrivers(state) {
  const rows = (await get("/drivers/treemap", { date: state.focusDate })).data;
  if (document.getElementById("contribChart")) drawContrib(rows);
  if (document.getElementById("sectorTable")) drawTable(rows, state);
}

// Bars push the headline up (hot) or, if negative, pull it down (cool).
const barColor = (v) => ((v ?? 0) < 0 ? PAL.cool : PAL.hot);

function drawContrib(rows) {
  const sorted = [...rows].sort((a, b) => (a.contribution ?? 0) - (b.contribution ?? 0)); // largest ends up on top
  const total = rows.reduce((s, r) => s + (r.contribution ?? 0), 0);
  const anyNeg = rows.some((r) => (r.contribution ?? 0) < 0);
  const max = Math.max(...rows.map((r) => r.contribution ?? 0), 0);
  const min = Math.min(...rows.map((r) => r.contribution ?? 0), 0);
  Plotly.react("contribChart", [{
    type: "bar", orientation: "h",
    x: sorted.map((r) => r.contribution),
    y: sorted.map((r) => sectorLabel(r.code, r.name)),
    customdata: sorted.map((r) => [r.weight_pct, r.value]),
    marker: { color: sorted.map((r) => barColor(r.contribution)) },
    text: sorted.map((r) => (r.contribution == null ? "" : `${r.contribution.toFixed(r.contribution !== 0 && Math.abs(r.contribution) < 0.05 ? 2 : 1)} pp`)),
    textposition: "outside", cliponaxis: false,
    textfont: { size: 12, color: C.ink },
    hovertemplate: "<b>%{y}</b><br>%{x:.2f} pp of headline inflation<br>" +
      "%{customdata[0]:.1f}% of the basket × %{customdata[1]:.1f}% inflation<extra></extra>",
  }], baseLayout({
    margin: { l: 8, r: 16, t: 8, b: 40 },
    yaxis: { gridcolor: "rgba(0,0,0,0)" },
    xaxis: { title: narrow() ? "pp of headline inflation" : "Percentage points of headline inflation",
      range: [min * 1.15, max * (narrow() ? 1.3 : 1.15) || 1] },
    bargap: 0.28,
  }), config);
  const caption = $("#contribCaption");
  if (caption) {
    caption.textContent = `Each bar is the category's basket share × its inflation, in percentage points (pp). ` +
      `Together they add up to ${total.toFixed(1)} pp, about the headline inflation rate. ` +
      `Red bars push inflation up${anyNeg ? "; blue bars pull it down" : ""}.`;
  }
}

export function highlightSector(code) {
  const table = document.getElementById("sectorTable");
  if (!table) return;
  table.querySelectorAll("tr[data-code]").forEach((tr) => {
    tr.style.background = tr.dataset.code === code ? "var(--teal-soft)" : "";
  });
}

function drawTable(rows, state) {
  const table = $("#sectorTable");
  const max = Math.max(...rows.map((r) => Math.abs(r.contribution ?? 0)), 0.01);
  table.innerHTML = "<thead><tr><th>Spending category</th><th class=\"num\">Share of basket</th><th class=\"num\">Inflation</th><th>Push (pp)</th></tr></thead><tbody>" +
    rows.map((r) => {
      const c = r.contribution;
      const bar = c == null ? "" :
        `<span class="dbar" aria-hidden="true"><span style="width:${(Math.abs(c) / max * 100).toFixed(1)}%;background:${barColor(c)}"></span></span>`;
      return `<tr data-code="${r.code}" class="${state.sector === r.code ? "active" : ""}" style="${state.sector === r.code ? "background:var(--teal-soft)" : ""}">` +
        `<td class="name">${sectorLabel(r.code, r.name)}</td><td class="num">${r.weight_pct.toFixed(1)}%</td>` +
        `<td class="num">${r.value == null ? "—" : r.value.toFixed(1) + "%"}</td>` +
        `<td class="push"><span class="push-v">${c == null ? "—" : c.toFixed(2)}</span>${bar}</td></tr>`;
    }).join("") + "</tbody>";
  table.querySelectorAll("tr[data-code]").forEach((tr) => {
    tr.addEventListener("click", () => setState({ sector: tr.dataset.code }));
  });
}
