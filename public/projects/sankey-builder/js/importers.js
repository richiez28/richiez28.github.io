// Turning spreadsheets, pasted cells and Google Sheets links into a list of flows.
(() => {
  const SB = window.SB;

  const num = x => parseFloat(String(x ?? '').replace(/[,\s$%€£]/g, ''));
  const hex = x => {
    const s = String(x ?? '').trim();
    if (!/^#([0-9a-f]{3}){1,2}$/i.test(s)) return undefined;
    return s.length === 4 ? '#' + [...s.slice(1)].map(c => c + c).join('') : s.toLowerCase();
  };
  SB.util = { num, hex };

  // Split one CSV line, honoring quoted cells.
  const splitRow = (line, delim) => {
    const out = [];
    let cur = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') quoted = false;
        else cur += c;
      } else if (c === '"') quoted = true;
      else if (c === delim) { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out;
  };

  const txt = c => String(c ?? '').trim();
  const isNum = c => txt(c) !== '' && !isNaN(num(c));
  // 0 -> A, 25 -> Z, 26 -> AA, like spreadsheet column letters.
  const letter = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  SB.util.txt = txt;

  // The headings row: the first row (of the first 30) with two or more cells that are all text,
  // followed by at least one row of data. -1 when the data has no headings.
  SB.findHeader = rows => {
    for (let r = 0; r < Math.min(rows.length, 30); r++) {
      const cells = (rows[r] || []).map(txt).filter(Boolean);
      if (cells.length >= 2 && !cells.some(isNum) && rows.slice(r + 1).some(x => x && x.some(txt))) return r;
    }
    return -1;
  };

  // A grid of cells to {cols, body}. With headings, only columns that have a heading count, so
  // notes or summary blocks placed beside the table are ignored.
  SB.makeTable = (rows, header) => {
    rows = rows.map(r => r || []);
    const width = Math.max(0, ...rows.map(r => r.length));
    const head = header >= 0 ? rows[header] : [];
    const cols = [];
    for (let i = 0; i < width; i++) {
      const name = txt(head[i]);
      if (header >= 0 ? name : rows.some(r => txt(r[i]))) cols.push({ i, name: name || `Column ${letter(i)}` });
    }
    const body = rows.slice(header + 1).filter(r => cols.some(c => txt(r[c.i])));
    for (const c of cols) {
      c.counts = new Map();
      for (const r of body) { const v = txt(r[c.i]); c.counts.set(v, (c.counts.get(v) || 0) + 1); }
      c.filled = body.length - (c.counts.get('') || 0);
      c.numeric = body.filter(r => isNum(r[c.i])).length;
      c.isNum = c.filled > 0 && c.numeric / c.filled > 0.8;
    }
    return { cols, body };
  };

  // A first guess at how to read a table. The person can change every part of it.
  SB.guessMap = t => {
    const named = re => t.cols.find(c => re.test(c.name.toLowerCase()));
    const base = { mode: 'count', root: 'Total', stages: [], value: -1, from: -1, fixed: 'Total', to: -1, color: -1, rename: {}, skip: {} };
    const [a, b, c] = t.cols;
    const from = named(/^(source|from|start)\b/), to = named(/^(target|to|destination|next)\b/);
    const color = named(/^colou?r$/)?.i ?? -1;
    if (from && to) {
      const value = named(/^(value|count|amount|number|total|qty|weight|size)\b/) || t.cols.find(x => x.isNum && x !== from && x !== to);
      return { ...base, mode: 'flows', from: from.i, to: to.i, value: value ? value.i : -1, color };
    }
    if (a && b && c && !a.isNum && !b.isNum && c.isNum) return { ...base, mode: 'flows', from: a.i, to: b.i, value: c.i, color };
    if (a && b && !a.isNum && b.isNum) return { ...base, mode: 'flows', to: a.i, value: b.i };
    // One row per item: group by the column that looks most like a category.
    const n = t.body.length;
    const cats = t.cols.filter(x => !x.isNum && x.counts.size >= 2 && x.counts.size <= Math.max(30, n * 0.05) && x.counts.size < n * 0.6);
    const pick = cats.find(x => /status|stage|result|outcome|state|phase|step|category|type/i.test(x.name))
      || cats.sort((p, q) => q.counts.size - p.counts.size)[0] || t.cols.find(x => !x.isNum) || a;
    const m = { ...base, stages: pick ? [pick.i] : [] };
    if (pick && pick.counts.has('')) m.rename[pick.i] = { '': 'No value' };
    return m;
  };

  // A table plus a mapping to flows. Rows with the same From and To are added together.
  SB.buildLinks = (t, m) => {
    const agg = new Map();
    const add = (s, g, v, color) => {
      if (!s || !g || s === g || !(v > 0)) return;
      const k = s + '\u0000' + g, e = agg.get(k);
      if (e) e.value += v;
      else agg.set(k, { source: s, target: g, value: v, ...(color ? { color } : {}) });
    };
    for (const r of t.body) {
      const w = m.value < 0 ? 1 : num(r[m.value]);
      if (!(w > 0)) continue;
      if (m.mode === 'flows') {
        add(m.from < 0 ? txt(m.fixed) : txt(r[m.from]), txt(r[m.to]), w, m.color >= 0 ? hex(r[m.color]) : undefined);
        continue;
      }
      const path = [txt(m.root) || 'Total'];
      for (const ci of m.stages) {
        const raw = txt(r[ci]);
        if (m.skip[ci]?.[raw]) break;
        const renamed = txt(m.rename[ci]?.[raw]);
        if (!renamed && !raw) break;
        // A new name can hold several steps: "Interviews > Offer".
        const parts = renamed ? renamed.split('>').map(txt).filter(Boolean) : [raw];
        for (const part of parts) if (part !== path[path.length - 1]) path.push(part);
      }
      for (let i = 1; i < path.length; i++) add(path[i - 1], path[i], w);
    }
    return [...agg.values()]
      .map(l => ({ ...l, value: Math.round(l.value * 100) / 100 }))
      .sort((p, q) => q.value - p.value);
  };

  // Pasted text: SankeyMATIC lines ("A [5] B") give flows directly; anything else is a grid of cells.
  SB.parseText = text => {
    const lines = text.split(/\r?\n/).filter(s => s.trim() && !s.trim().startsWith("'"));
    const re = /^(.+?)\s*\[\s*([\d.,]+)\s*\]\s*(.+?)(?:\s+(#[0-9a-f]{3,6}))?\s*$/i;
    if (lines.length && lines.every(l => re.test(l))) {
      return { links: lines.map(l => {
        const m = l.match(re), color = hex(m[4]);
        return { source: m[1].trim(), target: m[3].trim(), value: num(m[2]), ...(color ? { color } : {}) };
      }) };
    }
    const all = text.split(/\r?\n/);
    const delim = text.includes('\t') ? '\t' : text.includes(';') && !text.includes(',') ? ';' : ',';
    return { rows: all.map(l => splitRow(l, delim)) };
  };

  // The spreadsheet reader is large, so it loads the first time someone opens a workbook.
  let xlsx;
  const loadXlsx = () => xlsx ??= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'vendor/xlsx.full.min.js';
    s.onload = ok;
    s.onerror = () => fail(new Error('the spreadsheet reader did not load'));
    document.head.append(s);
  });

  // Returns {tables: [{name, rows}], from}. Every sheet in a workbook becomes one table.
  SB.readFile = async file => {
    if (/\.(csv|tsv|txt)$/i.test(file.name)) {
      const p = SB.parseText(await file.text());
      return p.links ? { links: p.links, from: file.name } : { tables: [{ name: file.name, rows: p.rows }], from: file.name };
    }
    await loadXlsx();
    const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const tables = wb.SheetNames.map(name => ({
      name,
      rows: window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '', blankrows: true }),
    }));
    return { tables, from: file.name };
  };

  // A Google Sheets link to its CSV address. Keeps the tab (gid) the link points at.
  SB.sheetsCsvUrl = url => {
    const id = String(url).match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (!id) return null;
    const gid = String(url).match(/[#&?]gid=(\d+)/);
    return `https://docs.google.com/spreadsheets/d/${id[1]}/gviz/tq?tqx=out:csv${gid ? '&gid=' + gid[1] : ''}`;
  };

  SB.readSheet = async url => {
    const csv = SB.sheetsCsvUrl(url);
    if (!csv) throw new Error('That is not a Google Sheets link.');
    let res;
    try { res = await fetch(csv); } catch { throw new Error('Could not reach Google Sheets. Check your connection.'); }
    const text = await res.text();
    if (!res.ok || /^\s*</.test(text)) throw new Error('Google Sheets refused. Set the sheet to "Anyone with the link can view".');
    const p = SB.parseText(text);
    return p.links ? { links: p.links, from: 'Google Sheets' } : { tables: [{ name: 'Google Sheet', rows: p.rows }], from: 'Google Sheets' };
  };
})();
