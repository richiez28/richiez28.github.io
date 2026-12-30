// Drawing the chart and handling clicks and drags on it.
(() => {
  const SB = window.SB;
  const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
  const INK = '#0f172a', MUTED = '#64748b', CANVAS = '#ffffff';

  // Which column each box landed in on the last draw. Used by Move up and Move down.
  SB.columns = new Map();
  SB.columnOf = name => (SB.columns.has(name) ? SB.columns.get(name) : null);

  const fmt = v =>(+v.toFixed(2)).toLocaleString();
  const pct = v => (v >= 10 ? v.toFixed(0) : v.toFixed(1)) + '%';
  const wrap = (text, max) => {
    const out = [];
    let line = '';
    for (const w of text.split(/\s+/)) {
      if (line && (line + ' ' + w).length > max) { out.push(line); line = w; }
      else line = line ? line + ' ' + w : w;
    }
    if (line) out.push(line);
    return out;
  };

  // The lines of one box's label: number, name (wrapped), percentage.
  const labelLines = (s, name, value, total, scale) => {
    const lines = [];
    if (s.opts.showValue) lines.push({ text: fmt(value), size: 22 * scale, weight: 800, fill: INK });
    wrap(name, scale < 1 ? 14 : 22).forEach(text => lines.push({ text, size: 15 * scale, weight: 600, fill: INK }));
    if (s.opts.showPct) lines.push({ text: `(${pct(value / total * 100)})`, size: 14 * scale, weight: 500, fill: MUTED });
    return lines;
  };

  const writeLines = (text, lines, x, yTop) => {
    let y = yTop;
    for (const l of lines) {
      y += l.size * 1.22;
      text.append('tspan').attr('x', x).attr('y', y - l.size * 0.26)
        .attr('font-size', l.size).attr('font-weight', l.weight).attr('fill', l.fill).attr('font-family', FONT).text(l.text);
    }
  };
  const blockHeight = lines => lines.reduce((sum, l) => sum + l.size * 1.22, 0);

  // The one-line label for a small box: number, name and percentage side by side.
  const compactLines = (s, name, value, total, scale) => {
    const parts = [];
    if (s.opts.showValue) parts.push({ text: fmt(value), size: 16 * scale, weight: 800, fill: INK });
    parts.push({ text: name, size: 14 * scale, weight: 600, fill: INK });
    if (s.opts.showPct) parts.push({ text: `(${pct(value / total * 100)})`, size: 13 * scale, weight: 500, fill: MUTED });
    return parts;
  };
  const writeCompact = (text, parts, x, yMid) => {
    parts.forEach((l, k) => {
      const t = text.append('tspan').attr('font-size', l.size).attr('font-weight', l.weight).attr('fill', l.fill)
        .attr('font-family', FONT).text(l.text);
      if (k === 0) t.attr('x', x).attr('y', yMid + 5);
      else t.attr('dx', 6);
    });
  };
  const COMPACT_H = scale => 16 * scale * 1.22 + 10;

  SB.drawChart = (svgEl, s, { onSelect, onMove }) => {
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    const o = s.opts, sel = SB.ui.sel;
    const W = svgEl.clientWidth || 900;
    let H = o.height;
    svg.attr('viewBox', `0 0 ${W} ${H}`).attr('height', H);
    svg.append('rect').attr('class', 'bg').attr('width', W).attr('height', H).attr('fill', CANVAS);

    const links = SB.validLinks(s);
    const message = text => svg.append('text').attr('x', W / 2).attr('y', H / 2).attr('text-anchor', 'middle')
      .attr('font-family', FONT).attr('font-size', 16).attr('fill', MUTED).text(text);
    if (!links.length) return false;
    if (SB.isCyclic(links)) { message('These flows loop back on themselves. A Sankey chart needs flows that only move forward.'); return true; }

    // Measure the side labels first so the chart leaves exactly enough room for them.
    const scale = W < 640 ? 0.82 : 1;
    const { real, total } = SB.totals(links);
    const measure = svg.append('text').attr('visibility', 'hidden');
    const compactW = new Map();
    const widthOf = name => {
      measure.selectAll('*').remove();
      writeLines(measure, labelLines(s, name, real[name].value, total, scale), 0, 0);
      const full = measure.node().getBBox().width;
      measure.selectAll('*').remove();
      writeCompact(measure, compactLines(s, name, real[name].value, total, scale), 0, 0);
      compactW.set(name, measure.node().getBBox().width);
      return Math.max(full, compactW.get(name));
    };
    const names = SB.nodeNames(s);
    const firsts = names.filter(n => !real[n].in), lasts = names.filter(n => !real[n].out);
    const left = Math.min(W * 0.28, Math.max(0, ...firsts.map(widthOf)) + 28);
    const right = Math.min(W * 0.28, Math.max(0, ...lasts.map(widthOf)) + 28);
    names.filter(n => !compactW.has(n)).forEach(widthOf);
    measure.remove();

    // Room each label needs beside its box, full and one-line.
    const labelRoom = new Map(names.map(n => [n, {
      full: blockHeight(labelLines(s, n, real[n].value, total, scale)) + 12,
      compact: COMPACT_H(scale),
      compactW: compactW.get(n),
    }]));

    // When the labels do not fit at the chosen height, the chart grows taller instead of
    // letting labels slide away from their boxes.
    let L;
    const opts = { W, left, right, top: 24, bottom: 24, labels: labelRoom };
    try {
      L = SB.layout(s, { ...opts, H, allowGrow: true });
      if (L.grow > 0) {
        H += L.grow;
        L = SB.layout(s, { ...opts, H });
        svg.attr('viewBox', `0 0 ${W} ${H}`).attr('height', H);
        svg.select('rect.bg').attr('height', H);
      }
    } catch (e) { message('These flows cannot be drawn: ' + e.message); return true; }
    const { g, place, chains } = L;
    const boxes = g.nodes.filter(n => !n.dummy);
    SB.columns = new Map(boxes.map(n => [n.name, n.layer]));
    const colorOf = name => SB.colorOf(s, name, names);

    // Bands
    const defs = svg.append('defs');
    const strokeOf = d => {
      if (d.color) return d.color;
      if (o.mode === 'source') return colorOf(d.source.name);
      if (o.mode === 'target') return colorOf(d.target.name);
      if (o.mode === 'grey') return '#94a3b8';
      const id = 'band' + d.index;
      const grad = defs.append('linearGradient').attr('id', id).attr('gradientUnits', 'userSpaceOnUse')
        .attr('x1', d.source.x1).attr('x2', d.target.x0);
      grad.append('stop').attr('offset', '0%').attr('stop-color', colorOf(d.source.name));
      grad.append('stop').attr('offset', '100%').attr('stop-color', colorOf(d.target.name));
      return `url(#${id})`;
    };
    const linkIndex = d => s.links.findIndex(l => l.source === d.source.name && l.target === d.target.name);
    const isSelected = d => sel?.type === 'link' && s.links[sel.i]?.source === d.source.name && s.links[sel.i]?.target === d.target.name;
    const touches = d => sel?.type === 'node' && (d.source.name === sel.name || d.target.name === sel.name);
    const opacity = d => (isSelected(d) || touches(d) ? Math.min(1, o.opacity + 0.3) : sel ? o.opacity * 0.45 : o.opacity);
    // One band per flow. A flow that skips columns runs straight through its invisible stops.
    const flows = chains.map(c => ({
      segs: c.segs, index: c.index, color: c.link.color, real: c.link.value, width: c.segs[0].width,
      source: c.segs[0].source, target: c.segs[c.segs.length - 1].target,
    }));
    const path = d => {
      let p = '';
      d.segs.forEach((l, k) => {
        const xa = l.source.x1, xb = l.target.x0, xm = (xa + xb) / 2;
        p += (k ? 'L' : 'M') + `${xa},${l.y0}C${xm},${l.y0} ${xm},${l.y1} ${xb},${l.y1}`;
      });
      return p;
    };
    const bands = svg.append('g').attr('fill', 'none').selectAll('path').data(flows).join('path')
      .attr('class', 'band').attr('d', path).attr('stroke', strokeOf).attr('stroke-width', d => d.width).attr('stroke-opacity', opacity)
      .on('mouseenter', function () { d3.select(this).attr('stroke-opacity', Math.min(1, o.opacity + 0.3)); })
      .on('mouseleave', function (e, d) { d3.select(this).attr('stroke-opacity', opacity(d)); })
      .on('click', (e, d) => { e.stopPropagation(); onSelect({ type: 'link', i: linkIndex(d) }); });
    bands.append('title').text(d => `${d.source.name} → ${d.target.name}: ${fmt(d.real)}`);

    // Labels sit above the bands but below the boxes, so a label's backing never hides a box.
    const labelLayer = svg.append('g');

    // Boxes
    const radius = Math.min(6, o.nodeWidth / 3);
    const nodes = svg.append('g').selectAll('g').data(boxes).join('g').attr('class', 'node')
      .on('click', (e, d) => { e.stopPropagation(); onSelect({ type: 'node', name: d.name }); });
    nodes.append('rect').attr('x', d => d.x0).attr('y', d => d.y0)
      .attr('width', d => d.x1 - d.x0).attr('height', d => Math.max(3, d.y1 - d.y0)).attr('rx', radius)
      .attr('fill', d => colorOf(d.name))
      .attr('stroke', d => (sel?.type === 'node' && sel.name === d.name ? INK : 'none')).attr('stroke-width', 2.5);
    nodes.append('title').text(d => d.name);

    // Labels: left of the first column, right of every other box. Overlapping labels are pushed apart.
    const labels = labelLayer, placed = new Map();
    for (const d of boxes) {
      const onLeft = !real[d.name].in;
      const x = onLeft ? d.x0 - 12 : d.x1 + 12;
      const group = labels.append('g').attr('class', 'label')
        .on('click', e => { e.stopPropagation(); onSelect({ type: 'node', name: d.name }); });
      const plate = group.append('rect');
      const text = group.append('text').attr('text-anchor', onLeft ? 'end' : 'start');
      const mid = (d.y0 + d.y1) / 2;
      if (d.compact) writeCompact(text, compactLines(s, d.name, real[d.name].value, total, scale), x, mid);
      else {
        const lines = labelLines(s, d.name, real[d.name].value, total, scale);
        writeLines(text, lines, x, mid - blockHeight(lines) / 2);
      }
      const b = text.node().getBBox();
      plate.attr('x', b.x - 7).attr('y', b.y - 4).attr('width', b.width + 14).attr('height', b.height + 8)
        .attr('rx', 8).attr('fill', CANVAS).attr('fill-opacity', o.plates ? 0.88 : 0);
      placed.set(d.name, { group, d, top: b.y - 4, bottom: b.y + b.height + 4, side: (onLeft ? 'L' : 'R') + d.layer, shift: 0 });
    }
    // Labels in the same column must not overlap: push them apart, then back inside the chart.
    const list = [...placed.values()];
    const move = (l, by) => { l.top += by; l.bottom += by; l.shift += by; };
    for (const group of d3.group(list, l => l.side).values()) {
      group.sort((a, b) => a.top - b.top);
      let y = 2;
      for (const l of group) { if (l.top < y) move(l, y - l.top); y = l.bottom + 4; }
      let limit = H - 2;
      for (let i = group.length - 1; i >= 0; i--) { const l = group[i]; if (l.bottom > limit) move(l, limit - l.bottom); limit = l.top - 4; }
    }
    for (const l of list) { l.d.shift = l.shift; l.group.attr('transform', `translate(0,${l.shift})`); }

    // Dragging a box moves it up or down; the bands follow.
    nodes.call(d3.drag()
      .on('start', (e, d) => { d.start = d.y0; d.moved = false; })
      .on('drag', function (e, d) {
        const h = d.y1 - d.y0;
        d.y0 = Math.max(0, Math.min(H - h, d.y0 + e.dy)); d.y1 = d.y0 + h; d.moved = true;
        d3.select(this).attr('transform', `translate(0,${d.y0 - d.start})`);
        placed.get(d.name).group.attr('transform', `translate(0,${d.shift + d.y0 - d.start})`);
        place();
        bands.attr('d', path);
      })
      .on('end', (e, d) => { if (d.moved) onMove(d.name, d.y0 - d.start); }));

    svg.on('click', () => onSelect(null));
    return true;
  };
})();
