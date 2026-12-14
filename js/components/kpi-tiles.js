/* Row of four figure tiles: [[label, value, detailHtml], …] → HTML for a .kpis container. */
export const kpiTiles = items => items.map(([k, v, d]) => `<div class="kpi"><small>${k}</small><b>${v}</b>${d}</div>`).join('');
/* small grey detail line under a tile value */
export const kpiNote = (text, cls) => `<span class="d${cls ? ' ' + cls : ''}">${text}</span>`;
