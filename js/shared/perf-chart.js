// Small line chart for a student's quiz percentages. Plain SVG, no library. Styles: .chart in css/components.css.
const WIDTH = 320,
  HEIGHT = 170;
const PAD = { left: 30, right: 14, top: 22, bottom: 26 };

export function lineChart(points) {
  if (!points.length) return "";
  const innerWidth = WIDTH - PAD.left - PAD.right;
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (index) =>
    PAD.left +
    (points.length === 1
      ? innerWidth / 2
      : (innerWidth * index) / (points.length - 1));
  const y = (percent) =>
    PAD.top + innerHeight * (1 - Math.min(100, Math.max(0, percent)) / 100);

  const gridLines = [0, 50, 100]
    .map(
      (level) => `
        <line class="gridline" x1="${PAD.left}" x2="${WIDTH - PAD.right}" y1="${y(level)}" y2="${y(level)}"/>
        <text class="axis" x="${PAD.left - 6}" y="${y(level) + 3}" text-anchor="end">${level}</text>`,
    )
    .join("");

  const coords = points.map(
    (point, index) => `${x(index).toFixed(1)},${y(point.pct).toFixed(1)}`,
  );
  const area =
    points.length > 1
      ? `<polygon class="area" points="${x(0).toFixed(1)},${y(0)} ${coords.join(" ")} ${x(points.length - 1).toFixed(1)},${y(0)}"/>`
      : "";
  const line =
    points.length > 1
      ? `<polyline class="line" points="${coords.join(" ")}"/>`
      : "";

  const dots = points
    .map((point, index) => {
      const isLast = index === points.length - 1;
      return `<circle class="dot${isLast ? " last" : ""}" cx="${x(index).toFixed(1)}" cy="${y(point.pct).toFixed(1)}" r="${isLast ? 5 : 4}"><title>${point.label}: ${Math.round(point.pct)}%</title></circle>`;
    })
    .join("");

  const last = points[points.length - 1];
  const lastLabel = `<text class="value" x="${x(points.length - 1).toFixed(1)}" y="${(y(last.pct) - 10).toFixed(1)}" text-anchor="${points.length > 1 ? "end" : "middle"}">${Math.round(last.pct)}%</text>`;

  const step = Math.ceil(points.length / 6);
  const labels = points
    .map((point, index) =>
      index % step === 0
        ? `<text class="axis" x="${x(index).toFixed(1)}" y="${HEIGHT - 8}" text-anchor="middle">Q${index + 1}</text>`
        : "",
    )
    .join("");

  return `<svg class="chart" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Quiz percentage trend">${gridLines}${area}${line}${dots}${lastLabel}${labels}</svg>`;
}
