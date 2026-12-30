// The import dialog: shows the data, guesses how to read it, and lets the person choose
// the sheet, the headings row and which columns become the chart.
(() => {
  const SB = window.SB;
  const $ = s => document.querySelector(s);
  const esc = v => SB.esc(v);
  const { txt } = SB.util;
  const dlg = $('#mapDialog');
  const MAX_VALUES = 60;
  let sheets = [], cur, map, done;

  // ----- state -----
  const load = sheet => {
    cur = sheet;
    cur.t = SB.makeTable(cur.rows, cur.header);
    map = SB.guessMap(cur.t);
  };
  const col = i => cur.t.cols.find(c => c.i === i);
  const usedCols = () => map.mode === 'flows' ? [map.from, map.to, map.value, map.color] : [...map.stages, map.value];

  SB.openMapper = (input, onDone) => {
    sheets = input.tables.map(x => ({ name: x.name, rows: x.rows, header: SB.findHeader(x.rows) }));
    sheets.forEach(x => { x.size = SB.makeTable(x.rows, x.header).body.length; });
    const withData = sheets.filter(x => x.size);
    if (!withData.length) return SB.toast(`No data found in ${input.from}.`);
    done = onDone;
    $('#mapTitle').textContent = `Import ${input.from}`;
    load(withData.reduce((a, b) => (b.size > a.size ? b : a)));
    renderForm();
    dlg.showModal();
  };

  // ----- form -----
  const options = (selected, extra = []) =>
    [...extra, ...cur.t.cols.map(c => [c.i, c.name])]
      .map(([v, label]) => `<option value="${v}"${v === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const numOptions = selected =>
    [[-1, 'Count each row as 1'], ...cur.t.cols.filter(c => c.isNum).map(c => [c.i, `Add up "${c.name}"`])]
      .map(([v, label]) => `<option value="${v}"${v === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');

  const rowPreview = r => (cur.rows[r] || []).map(txt).filter(Boolean).slice(0, 3).join(', ').slice(0, 60);

  // Values that share the text before a bracket or separator, such as "1st Round (OA)" and
  // "1st Round (Phone)". Returns [[prefix, [values]]] for prefixes with two or more values.
  const prefixGroups = ci => {
    const groups = new Map(), counts = col(ci).counts;
    for (const v of counts.keys()) {
      const m = v.match(/^(.+?)\s*[([{]/) || v.match(/^(.+?)\s+[-–—:|/]\s+/);
      const p = m && m[1].trim();
      if (p) (groups.get(p) || groups.set(p, []).get(p)).push(v);
    }
    for (const [p, vs] of groups) if (counts.has(p) && !vs.includes(p)) vs.push(p);
    return [...groups].filter(([p, vs]) => vs.length >= 2
      && !map.dismissed?.[ci]?.includes(p)
      && vs.some(v => txt(map.rename[ci]?.[v]) !== p));
  };
  const suggestion = ci => {
    const groups = prefixGroups(ci);
    if (!groups.length) return '';
    const counts = col(ci).counts;
    const chip = ([p, vs]) => `<button type="button" data-combine="${ci}" data-p="${esc(p)}" title="${esc(vs.join(', '))}">
      ${esc(p)} <span>${vs.length} values, ${d3.sum(vs, v => counts.get(v))} rows</span></button>`;
    return `<div class="suggest" role="group" aria-label="Combine similar values">
      <p><b>Combine similar values?</b> These only differ in the part in brackets.</p>
      <div class="chips">${groups.map(chip).join('')}</div>
      <div class="row"><button type="button" class="primary" data-combine-all="${ci}">Combine all</button>
      <button type="button" class="ghost" data-dismiss="${ci}">Keep them separate</button></div></div>`;
  };

  const valuesList = ci => {
    const c = col(ci);
    const entries = [...c.counts].sort((a, b) => b[1] - a[1]);
    const shown = entries.slice(0, MAX_VALUES);
    const rows = shown.map(([v, n]) => {
      const key = esc(v);
      const on = !map.skip[ci]?.[v];
      return `<tr>
        <td><input type="checkbox" data-skip="${ci}" data-v="${key}"${on ? ' checked' : ''} aria-label="Include ${key || 'empty cells'}"></td>
        <td class="v">${v ? key : '<i>Empty cells</i>'}</td>
        <td class="n">${n}</td>
        <td><input type="text" data-rename="${ci}" data-v="${key}" value="${esc(map.rename[ci]?.[v] ?? '')}" placeholder="${v ? key : 'Leave out'}"${on ? '' : ' disabled'}></td>
      </tr>`;
    }).join('');
    const more = entries.length - shown.length;
    return `<h4>${esc(c.name)} <span>${entries.length} different values</span></h4>
      ${suggestion(ci)}
      <table class="values"><thead><tr><th></th><th>Value</th><th>Rows</th><th>Show as</th></tr></thead><tbody>${rows}</tbody></table>
      ${more > 0 ? `<p class="hint">${more} rarer values are kept under their own names.</p>` : ''}`;
  };

  const renderForm = () => {
    const usable = sheets.filter(x => x.size);
    const headOpts = [[-1, 'No headings']].concat(
      cur.rows.slice(0, 30).map((r, k) => [k, `Row ${k + 1}: ${rowPreview(k)}`]).filter(([k]) => rowPreview(k)));
    let html = '';
    if (usable.length > 1) {
      html += `<label for="mSheet">Sheet</label><select id="mSheet">${usable.map(x =>
        `<option value="${sheets.indexOf(x)}"${x === cur ? ' selected' : ''}>${esc(x.name)} (${x.size} rows)</option>`).join('')}</select>`;
    }
    html += `<label for="mHead">Headings are in</label><select id="mHead">${headOpts.map(([v, l]) =>
      `<option value="${v}"${v === cur.header ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    html += `<div class="seg" role="radiogroup" aria-label="How to read the rows">
      <button type="button" data-mode="count" aria-pressed="${map.mode === 'count'}">Each row is one item</button>
      <button type="button" data-mode="flows" aria-pressed="${map.mode === 'flows'}">Each row is one flow</button></div>`;

    if (map.mode === 'count') {
      html += `<p class="hint">Rows are grouped by the columns you pick. Example: one row per job application, grouped by Status.</p>
        <label for="mRoot">Name of the first box</label><input id="mRoot" type="text" value="${esc(map.root)}">`;
      const steps = [...map.stages, -1].slice(0, 4);
      steps.forEach((ci, k) => {
        html += `<label for="mStage${k}">${k === 0 ? 'Group by' : 'Then by'}</label>
          <select id="mStage${k}" data-stage="${k}">${options(ci, k === 0 ? [] : [[-1, k === map.stages.length ? 'Add another column…' : 'None']])}</select>`;
      });
      html += `<label for="mValue">Size of each row</label><select id="mValue">${numOptions(map.value)}</select>`;
      html += `<p class="hint">Rename values to merge them. Give several values the same name, or use ">" for extra steps, like "Interviews > Offer". Untick a value to leave it out.</p>`;
      html += map.stages.map(valuesList).join('');
    } else {
      html += `<p class="hint">Each row names where a flow starts, where it ends and how big it is.</p>
        <label for="mFrom">From</label><select id="mFrom">${options(map.from, [[-1, 'The same name for every row']])}</select>
        ${map.from < 0 ? `<input id="mFixed" type="text" value="${esc(map.fixed)}" aria-label="Name for every row">` : ''}
        <label for="mTo">To</label><select id="mTo">${options(map.to, [[-1, 'Choose a column']])}</select>
        <label for="mValue">Amount</label><select id="mValue">${numOptions(map.value)}</select>
        <label for="mColor">Color (optional)</label><select id="mColor">${options(map.color, [[-1, 'None']])}</select>`;
    }
    $('#mapForm').innerHTML = html;
    renderPreview();
  };

  // ----- preview -----
  // What a column is used for, shown under its heading in the preview.
  const roleOf = i => {
    if (map.mode === 'flows') return { [map.from]: 'From', [map.to]: 'To', [map.value]: 'Amount', [map.color]: 'Color' }[i];
    const k = map.stages.indexOf(i);
    if (k >= 0) return k === 0 ? 'Group by' : `Then by (${k + 1})`;
    if (map.value === i) return 'Size';
  };
  const renderPreview = () => {
    const cols = cur.t.cols;
    const head = cols.map(c => {
      const role = roleOf(c.i);
      return `<th data-col="${c.i}" class="${role ? 'on' : ''}" tabindex="0" title="Click to use this column">
        ${esc(c.name)}${role ? `<small>${role}</small>` : ''}</th>`;
    }).join('');
    const body = cur.t.body.slice(0, 6).map(r =>
      `<tr>${cols.map(c => `<td data-col="${c.i}" class="${roleOf(c.i) ? 'on' : ''}">${esc(txt(r[c.i]).slice(0, 40))}</td>`).join('')}</tr>`).join('');
    $('#mapData').innerHTML = `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
    $('#mapDataNote').textContent = `${cur.t.body.length} rows, ${cols.length} columns. Click any column to use it.`;

    const links = SB.buildLinks(cur.t, map);
    const fmt = d3.format(',');
    const nodes = new Set(links.flatMap(l => [l.source, l.target]));
    $('#mapSum').textContent = links.length
      ? `${links.length} flows between ${nodes.size} boxes.`
      : 'No flows yet. Pick the columns that hold your data.';
    $('#mapFlows').innerHTML = links.slice(0, 14).map(l =>
      `<li><span>${esc(l.source)}</span><span class="arrow">→</span><span>${esc(l.target)}</span><b>${fmt(l.value)}</b></li>`).join('')
      + (links.length > 14 ? `<li class="more">and ${links.length - 14} more</li>` : '');
    if (SB.isCyclic(links)) $('#mapSum').textContent += ' Some flows loop back to an earlier box, which a Sankey chart can’t draw.';
    dlg.querySelectorAll('[data-finish]').forEach(b => { b.disabled = !links.length; });
    return links;
  };

  // ----- column menu (clicking a column in the preview) -----
  const menu = $('#mapColMenu');
  const closeMenu = () => { menu.hidden = true; };
  const openMenu = (ci, anchor) => {
    const c = col(ci), role = roleOf(ci);
    const items = map.mode === 'count'
      ? [['group', 'Group by this column'], ['then', 'Then group by this column'],
         ...(c.isNum ? [['size', 'Add up as the size of each row']] : [])]
      : [['from', 'From'], ['to', 'To'], ...(c.isNum ? [['amount', 'Amount']] : []), ['color', 'Color']];
    if (role) items.push(['remove', 'Stop using this column']);
    menu.innerHTML = `<p>${esc(c.name)}</p>` + items.map(([k, l]) => `<button type="button" data-use="${k}" data-ci="${ci}">${l}</button>`).join('');
    const r = anchor.getBoundingClientRect(), box = dlg.getBoundingClientRect();
    menu.style.left = `${Math.min(r.left - box.left, box.width - 240)}px`;
    menu.style.top = `${r.bottom - box.top + 4}px`;
    menu.hidden = false;
    menu.querySelector('button').focus();
  };
  const useColumn = (kind, ci) => {
    const drop = () => {
      map.stages = map.stages.filter(x => x !== ci);
      for (const f of ['from', 'to', 'value', 'color']) if (map[f] === ci) map[f] = -1;
    };
    if (kind === 'remove') drop();
    else if (kind === 'group') { drop(); map.stages = [ci, ...map.stages.slice(1)]; }
    else if (kind === 'then') { drop(); map.stages = [...map.stages, ci].slice(0, 4); }
    else if (kind === 'size' || kind === 'amount') { drop(); map.value = ci; }
    else { drop(); map[kind] = ci; }
    const c = col(ci);
    if (map.stages.includes(ci) && c.counts.has('') && !map.rename[ci]) map.rename[ci] = { '': 'No value' };
    closeMenu();
    renderForm();
  };

  // ----- events -----
  dlg.addEventListener('change', e => {
    const el = e.target, v = +el.value;
    if (el.id === 'mSheet') { load(sheets[v]); return renderForm(); }
    if (el.id === 'mHead') { cur.header = v; load(cur); return renderForm(); }
    if (el.dataset.stage != null) {
      const k = +el.dataset.stage;
      map.stages = v < 0 ? map.stages.slice(0, k) : [...map.stages.slice(0, k), v, ...map.stages.slice(k + 1)];
      map.stages = map.stages.filter((x, i, a) => a.indexOf(x) === i);
      const c = col(v);
      if (c && c.counts.has('') && !map.rename[v]) map.rename[v] = { '': 'No value' };
      return renderForm();
    }
    if (el.dataset.skip != null) {
      const ci = el.dataset.skip;
      (map.skip[ci] ||= {})[el.dataset.v] = !el.checked;
      return renderForm();
    }
    const field = { mValue: 'value', mFrom: 'from', mTo: 'to', mColor: 'color' }[el.id];
    if (field) { map[field] = v; return renderForm(); }
  });
  dlg.addEventListener('keydown', e => {
    const th = e.target.closest('th[data-col]');
    if (th && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openMenu(+th.dataset.col, th); }
    if (e.key === 'Escape' && !menu.hidden) { e.preventDefault(); closeMenu(); }
  });
  dlg.addEventListener('input', e => {
    const el = e.target;
    if (el.id === 'mRoot') map.root = el.value;
    else if (el.id === 'mFixed') map.fixed = el.value;
    else if (el.dataset.rename != null) {
      // Values merged under one name move together: renaming one renames the rest.
      const r = (map.rename[el.dataset.rename] ||= {}), old = txt(r[el.dataset.v]);
      r[el.dataset.v] = el.value;
      if (old && txt(el.value)) {
        for (const input of dlg.querySelectorAll(`[data-rename="${el.dataset.rename}"]`)) {
          if (input !== el && txt(r[input.dataset.v]) === old) { r[input.dataset.v] = el.value; input.value = el.value; }
        }
      }
    }
    else return;
    renderPreview();
  });
  dlg.addEventListener('click', e => {
    const cell = e.target.closest('[data-col]');
    if (cell) return openMenu(+cell.dataset.col, $(`#mapData th[data-col="${cell.dataset.col}"]`));
    if (!e.target.closest('#mapColMenu')) closeMenu();
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.use) return useColumn(b.dataset.use, +b.dataset.ci);
    const combine = (ci, groups) => {
      const r = (map.rename[ci] ||= {});
      for (const [p, vs] of groups) for (const v of vs) if (!txt(r[v]) || txt(r[v]) === v) r[v] = p;
      renderForm();
    };
    if (b.dataset.combine != null) return combine(b.dataset.combine, prefixGroups(+b.dataset.combine).filter(([p]) => p === b.dataset.p));
    if (b.dataset.combineAll != null) return combine(b.dataset.combineAll, prefixGroups(+b.dataset.combineAll));
    if (b.dataset.dismiss != null) {
      const ci = b.dataset.dismiss;
      ((map.dismissed ||= {})[ci] ||= []).push(...prefixGroups(+ci).map(([p]) => p));
      return renderForm();
    }
    if (b.dataset.mode) { map.mode = b.dataset.mode; return renderForm(); }
    if (b.dataset.finish) {
      const links = renderPreview();
      dlg.close();
      done(links, b.dataset.finish === 'add');
    }
    if (b.dataset.cancel != null) dlg.close();
  });
})();
