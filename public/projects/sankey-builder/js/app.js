// Starts the app and connects the app bar, imports, dialogs, toasts and shortcuts.
(() => {
  const SB = window.SB;
  const $ = q => document.querySelector(q);
  const $$ = q => [...document.querySelectorAll(q)];
  const store = SB.store;

  // ----- toast -----
  let toastTimer;
  SB.toast = (text, actionLabel, action) => {
    $('#toastText').textContent = text;
    const btn = $('#toastAction');
    btn.hidden = !actionLabel;
    if (actionLabel) {
      btn.textContent = actionLabel;
      btn.onclick = () => { $('#toast').hidden = true; action(); };
    }
    $('#toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('#toast').hidden = true; }, actionLabel ? 8000 : 4000);
  };

  // ----- rendering -----
  const svgEl = $('#svg');
  const select = sel => { SB.ui.sel = sel; if (sel) SB.showTab('sel'); render(); };
  const drawChart = () => {
    const drawn = SB.drawChart(svgEl, store.s, {
      onSelect: select,
      onMove: (name, dy) => store.commit(s => { const n = (s.nodes[name] ??= {}); n.dy = (n.dy || 0) + dy; }),
    });
    svgEl.hidden = !drawn;
    $('#empty').hidden = drawn;
  };
  const render = () => {
    const s = store.s;
    if (document.activeElement !== $('#title')) $('#title').value = s.title || '';
    if (document.activeElement !== $('#subtitle')) $('#subtitle').value = s.subtitle || '';
    $('#undo').disabled = !store.past.length;
    $('#redo').disabled = !store.future.length;
    $('#chartPick').innerHTML = store.list().map(c => `<option value="${c.id}"${c.id === store.data.current ? ' selected' : ''}>${SB.esc(c.name)}</option>`).join('');
    drawChart();
    SB.drawPanels(s);
  };
  SB.onChange(render);

  // ----- importing -----
  const apply = ({ links, from }, append) => {
    if (!links.length) return SB.toast(`No flows found in ${from}.`);
    store.commit(s => {
      const before = SB.validLinks(s).length ? SB.totals(SB.validLinks(s)).total : null;
      if (append) s.links.push(...links);
      else { s.links = links; s.nodes = {}; s.order = []; }
      // A subtitle that showed the old total ("Total applications: 112") gets the new one.
      const after = SB.totals(SB.validLinks(s)).total;
      if (before != null && s.subtitle) {
        for (const old of new Set([before.toLocaleString(), String(before)])) {
          const re = new RegExp(`(^|[^\\d.,])${old.replace(/[.,]/g, '\\$&')}(?![\\d.,]*\\d)`);
          if (re.test(s.subtitle)) { s.subtitle = s.subtitle.replace(re, `$1${after.toLocaleString()}`); break; }
        }
      }
      SB.ui.sel = null;
    });
    SB.toast(`${append ? 'Added' : 'Loaded'} ${links.length} flows from ${from}.`, 'Undo', () => store.undo());
  };
  const openFile = async file => {
    if (!file) return;
    SB.toast(`Reading ${file.name}…`);
    try { review(await SB.readFile(file)); } catch (e) { SB.toast(`Could not read ${file.name}: ${e.message}`); }
  };
  // Tables go through the import dialog. SankeyMATIC text already names its flows.
  const review = result => {
    if (result.links) return apply(result);
    SB.openMapper(result, (links, append) => apply({ links, from: result.from }, append));
  };
  const startImport = kind => {
    if (kind === 'file') return $('#file').click();
    if (kind === 'sheets') { $('#sheetsError').textContent = ''; return $('#sheetsDialog').showModal(); }
    if (kind === 'paste') { SB.showTab('data'); $('#pasteBox').hidden = false; return $('#paste').focus(); }
    if (kind === 'example') store.commit(s => Object.assign(s, SB.example()));
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-import]');
    if (b) startImport(b.dataset.import);
  });
  $('#file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
  $('#pasteNext').onclick = () => {
    const p = SB.parseText($('#paste').value);
    $('#pasteBox').hidden = true;
    review(p.links ? { links: p.links, from: 'the pasted cells' } : { tables: [{ name: 'Pasted cells', rows: p.rows }], from: 'the pasted cells' });
  };
  $('#pasteCancel').onclick = () => { $('#pasteBox').hidden = true; };

  $('#sheetsForm').addEventListener('submit', async e => {
    if (e.submitter?.value !== 'go') return;
    e.preventDefault();
    const go = $('#sheetsGo');
    go.disabled = true;
    go.textContent = 'Loading…';
    try {
      const result = await SB.readSheet($('#sheetsUrl').value.trim());
      $('#sheetsDialog').close();
      review(result);
    } catch (err) {
      $('#sheetsError').textContent = err.message;
    } finally {
      go.disabled = false;
      go.textContent = 'Load sheet';
    }
  });

  // Dropping a file anywhere on the page loads it.
  let dragDepth = 0;
  window.addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; $('#dropCover').hidden = false; } });
  window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropCover').hidden = true; } });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => { e.preventDefault(); dragDepth = 0; $('#dropCover').hidden = true; openFile(e.dataTransfer.files[0]); });

  // ----- app bar -----
  $('#title').addEventListener('change', e => store.commit(s => { s.title = e.target.value; }));
  $('#subtitle').addEventListener('change', e => store.commit(s => { s.subtitle = e.target.value; }));
  $('#undo').onclick = () => store.undo();
  $('#redo').onclick = () => store.redo();
  $('#chartPick').onchange = e => { SB.ui.sel = null; store.switchTo(e.target.value); };

  const menus = [['#chartMenuBtn', '#chartMenu'], ['#exportBtn', '#exportMenu']];
  const closeMenus = () => menus.forEach(([b, m]) => { $(m).hidden = true; $(b).setAttribute('aria-expanded', 'false'); });
  for (const [btn, menu] of menus) {
    $(btn).onclick = e => {
      e.stopPropagation();
      const open = $(menu).hidden;
      closeMenus();
      $(menu).hidden = !open;
      $(btn).setAttribute('aria-expanded', String(open));
    };
  }
  document.addEventListener('click', closeMenus);

  $('#chartMenu').addEventListener('click', e => {
    const kind = e.target.dataset.chart;
    if (!kind) return;
    SB.ui.sel = null;
    if (kind === 'new') store.create('Untitled chart');
    if (kind === 'dup') store.create(store.chart.name + ' (copy)', JSON.parse(JSON.stringify(store.s)));
    if (kind === 'rename') { $('#renameInput').value = store.chart.name; $('#renameDialog').showModal(); }
    if (kind === 'delete') {
      const backup = JSON.stringify(store.data), name = store.chart.name;
      store.remove();
      SB.toast(`Deleted "${name}".`, 'Undo', () => store.restore(backup));
    }
  });
  $('#renameForm').addEventListener('submit', e => {
    if (e.submitter?.value !== 'ok') return;
    const name = $('#renameInput').value.trim();
    if (name) store.rename(name);
  });

  $('#exportMenu').addEventListener('click', e => { const kind = e.target.dataset.export; if (kind) SB.exportAs(kind); });

  // Reset asks for a second click, then offers Undo in case it was a mistake.
  const reset = $('#reset');
  let resetTimer;
  const disarm = () => { reset.classList.remove('armed'); reset.textContent = 'Reset everything'; };
  reset.onclick = () => {
    if (!reset.classList.contains('armed')) {
      reset.classList.add('armed');
      reset.textContent = 'Click again to reset';
      clearTimeout(resetTimer);
      resetTimer = setTimeout(disarm, 4000);
      return;
    }
    clearTimeout(resetTimer);
    disarm();
    SB.ui.sel = null;
    const backup = store.resetAll();
    $('#paste').value = '';
    $('#pasteBox').hidden = true;
    SB.showTab('data');
    SB.toast('Reset every chart, color, position and setting.', 'Undo', () => store.restore(backup));
  };

  // ----- shortcuts -----
  document.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, select, dialog')) return;
    const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
    if (mod && key === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); }
    else if (mod && key === 'y') { e.preventDefault(); store.redo(); }
    else if (e.key === 'Escape' && SB.ui.sel) select(null);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && SB.ui.sel) {
      e.preventDefault();
      const sel = SB.ui.sel;
      store.commit(s => {
        if (sel.type === 'link') s.links.splice(sel.i, 1);
        else { s.links = s.links.filter(l => l.source !== sel.name && l.target !== sel.name); delete s.nodes[sel.name]; }
        SB.ui.sel = null;
      });
      SB.toast('Deleted.', 'Undo', () => store.undo());
    }
  });

  // ----- start -----
  store.init();
  SB.wirePanels();
  new ResizeObserver(() => drawChart()).observe($('#chart'));
  if (document.fonts?.ready) document.fonts.ready.then(drawChart);
  render();
})();
