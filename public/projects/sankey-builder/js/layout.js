// Box and band positions. d3-sankey does the layout; the steps here add gaps between bands,
// a minimum band width, a natural box order, and room for bands that skip columns.
(() => {
  const SB = window.SB;

  // Names that read as a bad outcome sink to the bottom of their column in natural order.
  const NEGATIVE = /reject|declin|ghost|no (reply|response|answer)|withdr|lost|fail|denied|drop|churn|bounce|unqualified/i;

  SB.validLinks = s => s.links.filter(l => l.source && l.target && l.source !== l.target && l.value > 0);
  SB.nodeNames = s => [...new Set(SB.validLinks(s).flatMap(l => [l.source, l.target]))];

  SB.colorOf = (s, name, names = SB.nodeNames(s)) => {
    if (s.nodes[name]?.color) return s.nodes[name].color;
    const p = SB.PALETTES[s.opts.palette] || SB.PALETTES.Pastel;
    return p[Math.max(0, names.indexOf(name)) % p.length];
  };

  // Lower rank means higher in its column. A saved manual order wins; otherwise the
  // order names first appear in the data, with bad outcomes last, and bad end points
  // (such as a final Rejected box) below bad outcomes that lead somewhere.
  SB.rank = s => {
    const names = SB.nodeNames(s), rank = new Map();
    const sources = new Set(SB.validLinks(s).map(l => l.source));
    names.forEach((n, i) => {
      const manual = s.order.indexOf(n);
      const bad = NEGATIVE.test(n) ? 100000 + (sources.has(n) ? 0 : 50000) : 0;
      rank.set(n, manual >= 0 ? manual : 10000 + i + bad);
    });
    return rank;
  };

  SB.isCyclic = links => {
    const out = {};
    links.forEach(l => (out[l.source] ??= []).push(l.target));
    const state = {};
    const visit = n => {
      if (state[n] === 1) return true;
      if (state[n] === 2) return false;
      state[n] = 1;
      for (const m of out[n] || []) if (visit(m)) return true;
      state[n] = 2;
      return false;
    };
    return Object.keys(out).some(visit);
  };

  // Real totals per box, before any width changes for display.
  SB.totals = links => {
    const real = {};
    const add = (n, k, v) => { (real[n] ??= { in: 0, out: 0 })[k] += v; };
    links.forEach(l => { add(l.source, 'out', l.value); add(l.target, 'in', l.value); });
    for (const r of Object.values(real)) r.value = Math.max(r.in, r.out);
    const total = Object.values(real).filter(r => !r.in).reduce((sum, r) => sum + r.out, 0) || 1;
    return { real, total };
  };

  SB.layout = (s, { W, H, left, right, top, bottom, labels = new Map(), allowGrow = false }) => {
    const o = s.opts, links = SB.validLinks(s), names = SB.nodeNames(s), rank = SB.rank(s);
    const T = top, B = H - bottom;
    const width = v => (o.boost ? Math.sqrt(v) : v);
    const run = (nodes, edges, floor, sort) => {
      const gen = d3.sankey().nodeId(d => d.id).nodeWidth(o.nodeWidth).nodePadding(o.nodePad).iterations(32)
        .nodeAlign(o.align === 'justify' ? d3.sankeyJustify : d3.sankeyLeft)
        .extent([[left, T], [W - right, Math.max(T + 40, floor)]]);
      if (sort) gen.nodeSort(sort);
      return gen({ nodes, links: edges });
    };

    // Pass 1 finds each box's column.
    const first = run(names.map(id => ({ id })), links.map(l => ({ source: l.source, target: l.target, value: width(l.value) })), B);
    const column = new Map(first.nodes.map(n => [n.id, n.layer]));

    // A band that skips columns gets an invisible stop in every column it passes, so the
    // layout reserves room for it there and no box ends up on top of it.
    const build = floor => {
      const nodes = names.map(id => ({ id, name: id })), edges = [], chains = [];
      links.forEach((l, li) => {
        const ids = [l.source];
        for (let k = 1; k < column.get(l.target) - column.get(l.source); k++) {
          const id = `\u0000${li}:${k}`;
          nodes.push({ id, dummy: true, chain: li });
          ids.push(id);
        }
        ids.push(l.target);
        const segs = [];
        for (let k = 0; k < ids.length - 1; k++) {
          const e = { source: ids[k], target: ids[k + 1], value: width(l.value) };
          edges.push(e);
          segs.push(e);
        }
        chains.push({ index: li, link: l, segs });
      });
      // Natural order: a passing band sits just below the boxes ranked up to its destination,
      // so a band into the top box runs along the top and one into the bottom box along the
      // bottom. Passing bands into the same box keep their sources' order reversed, which
      // stacks them without crossing.
      const key = n => (n.dummy
        ? [rank.get(links[n.chain].target), 1, -rank.get(links[n.chain].source)]
        : [rank.get(n.id), 0, 0]);
      const sort = o.order === 'smart'
        ? (a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; }
        : undefined;
      const g = run(nodes, edges, floor, sort);
      return { g, chains, sort };
    };
    const need = side => d3.sum(side, l => l.width) + o.gap * Math.max(0, side.length - 1);

    const { g, chains, sort } = build(B);
    const cols = [...d3.group(g.nodes, n => n.layer).values()];
    const xs = new Map(g.nodes.map(n => [n.layer, n.x0]));
    for (const col of cols) col.sort(sort || ((a, b) => a.y0 - b.y0));
    // The true-proportion scale: the fullest column filling the whole height.
    const avail = B - T;
    const kyRef = avail / (d3.max(cols, col => d3.sum(col, n => n.value)) || 1);

    // Space between two neighbours. A box whose label is taller than the box already has
    // margin in its label room, so it only needs a small gap.
    const padOf = n => (n.room > n.h + 0.5 ? 6 : o.nodePad);
    const pad = (a, b) => Math.min(padOf(a), padOf(b));

    // Sizes every band and box for a scale, and returns the height the tallest column needs.
    // Each box holds the space of its box or its label, whichever is taller, so a label always
    // sits beside its own box. Small boxes get the one-line label where it fits before the next column.
    const size = ky => {
      for (const l of g.links) l.width = Math.max(ky * l.value, o.minBand);
      let most = 0;
      for (const col of cols) {
        let sum = 0;
        col.forEach((n, i) => {
          // Real boxes stay at least 12px tall so a tiny count is still something to click.
          n.h = Math.max(ky * n.value, need(n.sourceLinks), need(n.targetLinks), n.dummy ? 0 : 12);
          const lab = !n.dummy && labels.get(n.name);
          const space = n.targetLinks.length && xs.has(n.layer + 1) ? xs.get(n.layer + 1) - n.x1 : Infinity;
          n.compact = !!lab && n.h < lab.full && lab.compactW + 24 <= space;
          n.room = lab ? Math.max(n.h, n.compact ? lab.compact : lab.full) : n.h;
          sum += n.room + (i ? pad(col[i - 1], n) : 0);
        });
        most = Math.max(most, sum);
      }
      return most;
    };

    // The largest scale at which every column fits. When that would shrink the boxes well below
    // true proportions, ask for a taller chart instead (grow), so labels never pile up.
    const TARGET = 0.7, MAX_GROW = 3 * avail;
    let lo = 0, hi = kyRef;
    if (size(hi) <= avail) lo = hi;
    else for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (size(mid) <= avail) lo = mid; else hi = mid; }
    let ky = lo, grow = 0;
    if (allowGrow && ky < kyRef * TARGET) {
      ky = kyRef * TARGET;
      grow = Math.min(MAX_GROW, Math.ceil(size(ky) - avail));
    }
    size(ky);

    for (const col of cols) {
      for (const n of col) { const c = (n.y0 + n.y1) / 2; n.y0 = c - n.h / 2; n.y1 = c + n.h / 2; }
      const top = n => (n.y0 + n.y1) / 2 - n.room / 2;
      const shift = (n, by) => { n.y0 += by; n.y1 += by; };
      let y = T;
      col.forEach((n, i) => { if (top(n) < y) shift(n, y - top(n)); y = top(n) + n.room + (col[i + 1] ? pad(n, col[i + 1]) : 0); });
      for (let i = col.length - 1; i >= 0; i--) {
        const n = col[i], limit = i === col.length - 1 ? B : top(col[i + 1]) - pad(n, col[i + 1]);
        if (top(n) + n.room > limit) shift(n, limit - top(n) - n.room);
      }
    }

    // Positions the person dragged by hand.
    for (const n of g.nodes) {
      const dy = !n.dummy && s.nodes[n.name]?.dy;
      if (dy) { const h = n.y1 - n.y0; n.y0 = Math.max(0, Math.min(H - h, n.y0 + dy)); n.y1 = n.y0 + h; }
    }

    // Stack each box's bands in the order of the boxes they connect to, centered, with gaps.
    const place = () => {
      for (const n of g.nodes) {
        const lay = (side, end, other) => {
          side.sort((a, b) => (a[other].y0 + a[other].y1) - (b[other].y0 + b[other].y1));
          let y = (n.y0 + n.y1) / 2 - need(side) / 2;
          for (const l of side) { l[end] = y + l.width / 2; y += l.width + o.gap; }
        };
        lay(n.sourceLinks, 'y0', 'target');
        lay(n.targetLinks, 'y1', 'source');
      }
    };
    place();
    return { g, chains, place, grow, ...SB.totals(links) };
  };
})();
