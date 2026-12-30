// Saved charts, undo history and change notifications. Everything is kept in localStorage.
(() => {
  const SB = (window.SB = window.SB || {});
  const KEY = 'sankey-builder';

  SB.PALETTES = {
    Pastel: ['#5b8def', '#a77bf3', '#4cc56f', '#f2c94c', '#eb6b73', '#f2994a', '#2fb5c4', '#e670b0'],
    Ocean: ['#0b6e99', '#1d9bb5', '#4cc3c9', '#8fdccf', '#2f5d8a', '#5b8fd0', '#9fb7e8', '#14496b'],
    Earth: ['#a8551b', '#d08a3c', '#e6b85c', '#7a8b45', '#4f6b3a', '#b5654a', '#8c5a7a', '#5d4a3a'],
    Slate: ['#334155', '#475569', '#64748b', '#94a3b8', '#2563eb', '#0ea5e9', '#cbd5e1', '#0f172a'],
  };

  SB.DEFAULTS = {
    palette: 'Pastel', order: 'smart', align: 'left', height: 560, nodePad: 30, nodeWidth: 26,
    mode: 'gradient', opacity: 0.55, gap: 10, minBand: 6, boost: false,
    showValue: true, showPct: true, plates: true,
  };

  SB.example = () => ({
    title: 'Job search results',
    subtitle: 'Total applications: 112',
    links: [
      { source: 'Applications', target: 'Interviews', value: 14 },
      { source: 'Applications', target: 'Rejected', value: 51 },
      { source: 'Applications', target: 'Ghosted', value: 47 },
      { source: 'Interviews', target: 'No offer', value: 3 },
      { source: 'Interviews', target: 'Onsite or virtual onsite', value: 6 },
      { source: 'Interviews', target: 'Withdrawn', value: 5 },
      { source: 'Onsite or virtual onsite', target: 'No offer', value: 2 },
      { source: 'Onsite or virtual onsite', target: 'Offers', value: 4 },
      { source: 'Offers', target: 'Accepted', value: 1 },
    ],
    nodes: {
      'Applications': { color: '#b5aca6' },
      'Interviews': { color: '#4e6e9e' },
      'Rejected': { color: '#e5913f' },
      'Ghosted': { color: '#d45d5d' },
      'Onsite or virtual onsite': { color: '#6fafa6' },
      'Withdrawn': { color: '#5a9e4b' },
      'No offer': { color: '#e6c34a' },
      'Offers': { color: '#a77ba8' },
      'Accepted': { color: '#e8838f' },
    },
    order: [],
    opts: { ...SB.DEFAULTS },
  });

  SB.blank = () => ({ title: 'Untitled chart', subtitle: '', links: [], nodes: {}, order: [], opts: { ...SB.DEFAULTS } });

  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const write = data => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage full or blocked */ } };
  const newId = () => Math.random().toString(36).slice(2, 10);
  const fresh = () => { const c = { id: newId(), name: 'Job search example', state: SB.example() }; return { current: c.id, charts: { [c.id]: c } }; };

  const listeners = [];
  SB.onChange = fn => listeners.push(fn);
  SB.emit = () => listeners.forEach(fn => fn());

  SB.store = {
    data: null,
    past: [],
    future: [],

    init() {
      const saved = read();
      this.data = saved && saved.charts && Object.keys(saved.charts).length ? saved : fresh();
      for (const c of Object.values(this.data.charts)) {
        c.state.opts = { ...SB.DEFAULTS, ...c.state.opts };
        c.state.nodes ??= {};
        c.state.order ??= [];
        c.state.links ??= [];
      }
      if (!this.data.charts[this.data.current]) this.data.current = Object.keys(this.data.charts)[0];
      write(this.data);
    },

    get chart() { return this.data.charts[this.data.current]; },
    get s() { return this.chart.state; },
    list() { return Object.values(this.data.charts).sort((a, b) => a.name.localeCompare(b.name)); },

    save() { this.chart.updated = Date.now(); write(this.data); },

    // Every edit goes through commit so it can be undone.
    commit(fn) {
      this.past.push(JSON.stringify(this.s));
      if (this.past.length > 200) this.past.shift();
      this.future = [];
      fn(this.s);
      this.save();
      SB.emit();
    },
    undo() { this.step(this.past, this.future); },
    redo() { this.step(this.future, this.past); },
    step(from, to) {
      if (!from.length) return;
      to.push(JSON.stringify(this.s));
      this.chart.state = JSON.parse(from.pop());
      this.save();
      SB.emit();
    },

    switchTo(id) {
      this.data.current = id;
      this.past = [];
      this.future = [];
      write(this.data);
      SB.emit();
    },
    create(name, state) {
      const c = { id: newId(), name, state: state || SB.blank() };
      this.data.charts[c.id] = c;
      this.switchTo(c.id);
    },
    rename(name) { this.chart.name = name; this.save(); SB.emit(); },
    remove() {
      delete this.data.charts[this.data.current];
      const left = Object.keys(this.data.charts);
      if (!left.length) this.data = fresh();
      else this.data.current = left[0];
      this.switchTo(this.data.current);
    },

    // Returns a backup string so the toast can offer to undo the reset.
    resetAll() {
      const backup = JSON.stringify(this.data);
      this.data = fresh();
      this.past = [];
      this.future = [];
      write(this.data);
      SB.emit();
      return backup;
    },
    restore(backup) {
      this.data = JSON.parse(backup);
      this.past = [];
      this.future = [];
      write(this.data);
      SB.emit();
    },
  };

  // What is selected in the chart: null, {type: 'node', name}, or {type: 'link', i}.
  SB.ui = { sel: null };
})();
