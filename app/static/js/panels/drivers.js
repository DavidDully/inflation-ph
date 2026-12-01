/* Spending categories: contribution bars and detail table. */
import { get } from "../api.js";
import { setState } from "../store.js";
import { C, baseLayout, config, $ } from "./common.js";

export async function renderDrivers(state) {
  const rows = (await get("/drivers/treemap", { date: state.focusDate })).data;
  if (document.getElementById("contribChart")) drawContrib(rows);
  if (document.getElementById("sectorTable")) drawTable(rows, state);
}

function wrapLabel(name, width = 26) {
  const words = name.replace(/,\s+/g, " ").split(" ");
  const lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > width && line) {
      lines.push(line);
      line = w;
    } else {
      line = `${line} ${w}`.trim();
    }
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, 2);
  if (lines.length > 2) shown[1] = `${shown[1].slice(0, width - 1)}…`;
  return shown.join("<br>");
}

function drawContrib(rows) {
  const sorted = [...rows].sort((a, b) => (a.contribution ?? 0) - (b.contribution ?? 0));
  Plotly.react("contribChart", [{
    type: "bar", orientation: "h",
    x: sorted.map((r) => r.contribution),
    y: sorted.map((r) => wrapLabel(r.name.toLowerCase())),
    customdata: sorted.map((r) => r.name),
    marker: { color: sorted.map((r) => (r.value > 4 ? C.vermilion : C.teal)) },
    hovertemplate: "%{customdata}<br>%{x:.2f} percentage points<extra></extra>",
  }], baseLayout({ margin: { l: 168, r: 18, t: 8, b: 34 },
    yaxis: { tickfont: { size: 10 } },
    xaxis: { title: "share of basket × inflation (pp)", gridcolor: C.line } }), config);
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
  table.innerHTML = "<tr><th>Sector</th><th>Share of basket</th><th>Inflation</th><th>Push (pp)</th></tr>" +
    rows.map((r) => `<tr data-code="${r.code}" class="${state.sector === r.code ? "active" : ""}" style="${state.sector === r.code ? "background:var(--teal-soft)" : ""}">` +
      `<td class="name">${r.name}</td><td>${r.weight_pct.toFixed(1)}%</td>` +
      `<td>${r.value == null ? "—" : r.value.toFixed(1) + "%"}</td>` +
      `<td>${r.contribution == null ? "—" : r.contribution.toFixed(2)}</td></tr>`).join("");
  table.querySelectorAll("tr[data-code]").forEach((tr) => {
    tr.addEventListener("click", () => setState({ sector: tr.dataset.code }));
  });
}
