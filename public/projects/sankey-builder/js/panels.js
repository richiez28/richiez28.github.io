// The right-hand inspector: data table, style controls and the selected box or band.
(() => {
  const SB = window.SB;
  const $ = q => document.querySelector(q);
  const $$ = q => [...document.querySelectorAll(q)];
  const store = () => SB.store;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  SB.esc = esc;

  SB.showTab = name => {
    $$('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    $$('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== name; });
  };

  // ----- Data tab -----
  const drawRows = s => {
    const sel = SB.ui.sel;
    $('#rows').innerHTML = s.links.map((l, i) => `
      <tr class="${sel?.type === 'link' && sel.i === i ? 'sel' : ''}">
        <td><input type="text" data-i="${i}" data-k="source" value="${esc(l.source)}" aria-label="Source, row ${i + 1}"></td>
        <td><input type="text" data-i="${i}" data-k="target" value="${esc(l.target)}" aria-label="Target, row ${i + 1}"></td>
        <td><input type="number" min="0" step="any" data-i="${i}" data-k="value" value="${esc(l.value)}" aria-label="Value, row ${i + 1}"></td>
        <td><button class="x" data-del="${i}" aria-label="Delete row ${i + 1}">×</button></td>
      </tr>`).join('');
    $('#flowCount').textContent = s.links.length ? `(${s.links.length})` : '';
  };

  // ----- Style tab -----
  const RANGES = { height: v => v + 'px', nodePad: v => v + 'px', nodeWidth: v => v + 'px', opacity: v => Math.round(v * 100) + '%', gap: v => v + 'px', minBand: v => v + 'px' };
  const drawStyle = s => {
    const o = s.opts, names = SB.nodeNames(s);
    $('#palettes').innerHTML = Object.entries(SB.PALETTES).map(([name, colors]) => `
      <button data-palette="${name}" aria-pressed="${o.palette === name}">
        <span class="swatch">${colors.map(c => `<i style="background:${c}"></i>`).join('')}</span>${name}
      </button>`).join('');
    for (const [k, show] of Object.entries(RANGES)) { $('#' + k).value = o[k]; $('#' + k + 'Out').textContent = show(o[k]); }
    $('#order').value = o.order;
    $('#align').value = o.align;
    $('#mode').value = o.mode;
    for (const k of ['boost', 'showValue', 'showPct', 'plates']) $('#' + k).checked = o[k];
    $('#nodeColors').innerHTML = names.map((n, i) => `
      <div class="row"><input type="color" data-node="${i}" value="${SB.colorOf(s, n, names)}" aria-label="Color of ${esc(n)}"><span title="${esc(n)}">${esc(n)}</span></div>`).join('');
  };

  // ----- Selected tab -----
  const drawSelection = s => {
    const sel = SB.ui.sel, pane = $('#selPane'), names = SB.nodeNames(s);
    if (sel?.type === 'node' && names.includes(sel.name)) {
      const n = sel.name, links = SB.validLinks(s);
      const sum = list => list.reduce((t, l) => t + l.value, 0);
      pane.innerHTML = `
        <h3>Box</h3>
        <label for="selName">Name</label><input id="selName" type="text" value="${esc(n)}">
        <div class="stat"><span>In <b>${sum(links.filter(l => l.target === n)).toLocaleString()}</b></span><span>Out <b>${sum(links.filter(l => l.source === n)).toLocaleString()}</b></span></div>
        <label>Color</label><div class="row" style="margin:0"><input id="selColor" type="color" value="${SB.colorOf(s, n, names)}"><button id="selAutoColor" class="ghost">Use palette color</button></div>
        <label>Position</label>
        <div class="row" style="margin:0"><button id="selUp">Move up</button><button id="selDown">Move down</button><button id="selResetPos" class="ghost">Reset</button></div>
        <div class="row"><button id="selDelete" class="danger-text">Delete box and its bands</button></div>`;
    } else if (sel?.type === 'link' && s.links[sel.i]) {
      const l = s.links[sel.i];
      pane.innerHTML = `
        <h3>Band</h3>
        <datalist id="nameList">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <label for="selFrom">From</label><input id="selFrom" type="text" list="nameList" value="${esc(l.source)}">
        <label for="selTo">To</label><input id="selTo" type="text" list="nameList" value="${esc(l.target)}">
        <label for="selValue">Value</label><input id="selValue" type="number" min="0" step="any" value="${esc(l.value)}">
        <label>Color</label><div class="row" style="margin:0"><input id="selBandColor" type="color" value="${l.color || SB.colorOf(s, l.source, names)}"><button id="selBandAuto" class="ghost"${l.color ? '' : ' disabled'}>Use automatic color</button></div>
        <div class="row"><button id="selBandDelete" class="danger-text">Delete band</button></div>`;
    } else {
      pane.innerHTML = '<p class="sel-empty">Click a box or band in the chart to edit it here.</p>';
    }
  };

  SB.drawPanels = s => { drawRows(s); drawStyle(s); drawSelection(s); };

  // Move a box one step up or down within its column. This saves a manual order.
  const moveBox = (name, dir) => {
    const s = store().s, rank = SB.rank(s), names = SB.nodeNames(s);
    const col = SB.columnOf ? SB.columnOf(name) : null;
    const peers = names.filter(n => (col === null ? true : SB.columnOf(n) === col)).sort((a, b) => rank.get(a) - rank.get(b));
    const i = peers.indexOf(name), j = i + dir;
    if (j < 0 || j >= peers.length) return SB.toast(dir < 0 ? 'Already at the top of its column.' : 'Already at the bottom of its column.');
    const order = names.slice().sort((a, b) => rank.get(a) - rank.get(b));
    const a = order.indexOf(peers[i]), b = order.indexOf(peers[j]);
    [order[a], order[b]] = [order[b], order[a]];
    store().commit(st => {
      st.order = order;
      st.opts.order = 'smart';
      for (const n of [peers[i], peers[j]]) if (st.nodes[n]) delete st.nodes[n].dy;
    });
  };

  SB.wirePanels = () => {
    $$('[data-tab]').forEach(b => { b.onclick = () => SB.showTab(b.dataset.tab); });

    $('#rows').addEventListener('change', e => {
      const t = e.target, i = +t.dataset.i, k = t.dataset.k;
      if (!k) return;
      store().commit(s => { s.links[i][k] = k === 'value' ? SB.util.num(t.value) || 0 : t.value.trim(); });
    });
    $('#rows').addEventListener('click', e => {
      const b = e.target.closest('[data-del]');
      if (b) store().commit(s => { s.links.splice(+b.dataset.del, 1); SB.ui.sel = null; });
    });
    $('#addRow').onclick = () => {
      store().commit(s => s.links.push({ source: '', target: '', value: 1 }));
      $$('#rows tr').pop()?.querySelector('input')?.focus();
    };

    $('#palettes').addEventListener('click', e => {
      const b = e.target.closest('[data-palette]');
      if (b) store().commit(s => { s.opts.palette = b.dataset.palette; });
    });
    for (const k of Object.keys(RANGES)) {
      $('#' + k).addEventListener('input', e => { $('#' + k + 'Out').textContent = RANGES[k](+e.target.value); });
      $('#' + k).addEventListener('change', e => store().commit(s => { s.opts[k] = +e.target.value; }));
    }
    for (const k of ['order', 'align', 'mode']) $('#' + k).addEventListener('change', e => store().commit(s => { s.opts[k] = e.target.value; }));
    for (const k of ['boost', 'showValue', 'showPct', 'plates']) $('#' + k).addEventListener('change', e => store().commit(s => { s.opts[k] = e.target.checked; }));
    $('#nodeColors').addEventListener('change', e => {
      const i = e.target.dataset.node;
      if (i == null) return;
      const name = SB.nodeNames(store().s)[+i];
      store().commit(s => { (s.nodes[name] ??= {}).color = e.target.value; });
    });
    $('#resetColors').onclick = () => store().commit(s => {
      for (const n of Object.values(s.nodes)) delete n.color;
      s.links.forEach(l => delete l.color);
    });

    const pane = $('#selPane');
    pane.addEventListener('change', e => {
      const sel = SB.ui.sel, v = e.target.value;
      switch (e.target.id) {
        case 'selName': {
          const old = sel.name, name = v.trim();
          if (!name || name === old) return;
          store().commit(s => {
            s.links.forEach(l => { if (l.source === old) l.source = name; if (l.target === old) l.target = name; });
            if (s.nodes[old]) { s.nodes[name] ??= s.nodes[old]; delete s.nodes[old]; }
            s.order = s.order.map(n => (n === old ? name : n));
            SB.ui.sel = { type: 'node', name };
          });
          break;
        }
        case 'selColor': store().commit(s => { (s.nodes[sel.name] ??= {}).color = v; }); break;
        case 'selFrom': if (v.trim()) store().commit(s => { s.links[sel.i].source = v.trim(); }); break;
        case 'selTo': if (v.trim()) store().commit(s => { s.links[sel.i].target = v.trim(); }); break;
        case 'selValue': store().commit(s => { s.links[sel.i].value = SB.util.num(v) || 0; }); break;
        case 'selBandColor': store().commit(s => { s.links[sel.i].color = v; }); break;
      }
    });
    pane.addEventListener('click', e => {
      const sel = SB.ui.sel;
      switch (e.target.id) {
        case 'selAutoColor': store().commit(s => { if (s.nodes[sel.name]) delete s.nodes[sel.name].color; }); break;
        case 'selUp': moveBox(sel.name, -1); break;
        case 'selDown': moveBox(sel.name, 1); break;
        case 'selResetPos': store().commit(s => { if (s.nodes[sel.name]) delete s.nodes[sel.name].dy; }); break;
        case 'selDelete': {
          const name = sel.name;
          store().commit(s => {
            s.links = s.links.filter(l => l.source !== name && l.target !== name);
            delete s.nodes[name];
            SB.ui.sel = null;
          });
          SB.toast(`Deleted "${name}".`, 'Undo', () => store().undo());
          break;
        }
        case 'selBandAuto': store().commit(s => { delete s.links[sel.i].color; }); break;
        case 'selBandDelete':
          store().commit(s => { s.links.splice(sel.i, 1); SB.ui.sel = null; });
          SB.toast('Deleted the band.', 'Undo', () => store().undo());
          break;
      }
    });
  };
})();
