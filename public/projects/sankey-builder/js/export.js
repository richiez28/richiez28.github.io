// Downloads: the chart as SVG or PNG (with its title), and the flows as CSV.
(() => {
  const SB = window.SB;
  const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

  const fileName = ext => (SB.store.chart.name || 'sankey').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.' + ext;

  const download = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // A standalone SVG: the chart with the title and subtitle set above it.
  SB.chartSvg = () => {
    const s = SB.store.s, src = document.querySelector('#svg');
    const W = +src.getAttribute('viewBox').split(' ')[2], H = +src.getAttribute('height');
    const head = (s.title ? 64 : 0) + (s.subtitle ? 34 : 0) + (s.title || s.subtitle ? 16 : 0);
    const ns = 'http://www.w3.org/2000/svg';
    const out = document.createElementNS(ns, 'svg');
    out.setAttribute('xmlns', ns);
    out.setAttribute('width', W + 64);
    out.setAttribute('height', H + head + 48);
    out.setAttribute('viewBox', `0 0 ${W + 64} ${H + head + 48}`);
    const bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%'); bg.setAttribute('fill', '#ffffff');
    out.append(bg);
    const text = (str, y, size, weight, fill) => {
      const t = document.createElementNS(ns, 'text');
      Object.entries({ x: 32, y, 'font-size': size, 'font-weight': weight, fill, 'font-family': FONT }).forEach(([k, v]) => t.setAttribute(k, v));
      t.textContent = str;
      out.append(t);
    };
    if (s.title) text(s.title, 72, 44, 800, '#0f172a');
    if (s.subtitle) text(s.subtitle, (s.title ? 72 : 40) + 34, 24, 700, '#64748b');
    const body = document.createElementNS(ns, 'g');
    body.setAttribute('transform', `translate(32,${head + 24})`);
    for (const child of src.childNodes) body.append(child.cloneNode(true));
    out.append(body);
    return new XMLSerializer().serializeToString(out);
  };

  SB.exportAs = async kind => {
    const s = SB.store.s;
    if (!SB.validLinks(s).length && kind !== 'csv') return SB.toast('Add some flows first.');
    if (kind === 'svg') return download(new Blob([SB.chartSvg()], { type: 'image/svg+xml' }), fileName('svg'));
    if (kind === 'csv') {
      const cell = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
      const csv = ['Source,Target,Value,Color', ...s.links.map(l => [l.source, l.target, l.value, l.color || ''].map(cell).join(','))].join('\n');
      return download(new Blob([csv], { type: 'text/csv' }), fileName('csv'));
    }
    if (kind === 'copy') {
      try { await navigator.clipboard.writeText(SB.chartSvg()); SB.toast('Copied the chart as SVG.'); }
      catch { SB.toast('Your browser blocked copying.'); }
      return;
    }
    // PNG: draw the SVG onto a canvas at twice the size for sharp text.
    const svg = SB.chartSvg();
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      await new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(new Error('could not render the chart')); img.src = url; });
      const canvas = document.createElement('canvas');
      canvas.width = img.width * 2;
      canvas.height = img.height * 2;
      const ctx = canvas.getContext('2d');
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob(blob => download(blob, fileName('png')), 'image/png');
    } catch (e) {
      SB.toast('PNG export failed: ' + e.message);
    } finally {
      URL.revokeObjectURL(url);
    }
  };
})();
