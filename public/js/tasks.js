// Renders the interactive mission panels. Each renderer returns a getAnswer() function.

const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function renderTask(body, task) {
  body.innerHTML = '';
  if (task.intro) body.append(el('div', 'task-intro' + (task.type === 'multi' ? ' client' : ''), (task.type === 'multi' ? '<b>📨 Message from the client:</b><br>' : '') + esc(task.intro)));
  if (task.monitor) {
    const mon = el('div', 'monitor');
    mon.innerHTML = task.monitor.map((l) => (/FULL|ERROR/.test(l) ? `<span class="err">${esc(l)}</span>` : esc(l))).join('\n');
    body.append(mon);
  }
  if (task.prompt) body.append(el('div', 'task-prompt', esc(task.prompt)));
  switch (task.type) {
    case 'multi': return options(body, task.options, true);
    case 'single': return options(body, task.options, false);
    case 'cells': return cells(body, task);
    case 'ai': return ai(body, task);
    case 'order': return order(body, task);
    default: return () => null;
  }
}

function options(body, opts, multi) {
  const list = el('div', 'opt-list');
  const picked = new Set();
  for (const o of opts) {
    const b = el('button', 'opt', `<span class="box"></span><span>${esc(o.label)}</span>`);
    b.onclick = () => {
      if (multi) { picked.has(o.id) ? picked.delete(o.id) : picked.add(o.id); }
      else { picked.clear(); picked.add(o.id); list.querySelectorAll('.opt').forEach((x) => { x.classList.remove('sel'); x.querySelector('.box').textContent = ''; }); }
      b.classList.toggle('sel', picked.has(o.id));
      b.querySelector('.box').textContent = picked.has(o.id) ? '✓' : '';
    };
    list.append(b);
  }
  body.append(list);
  return () => (multi ? [...picked] : [...picked][0] || null);
}

function cells(body, task) {
  const t = el('table', 'data-table');
  t.innerHTML = '<tr>' + task.columns.map((c) => `<th>${esc(c)}</th>`).join('') + '</tr>';
  const flagged = new Set();
  task.rows.forEach((row, r) => {
    const tr = document.createElement('tr');
    row.forEach((v, c) => {
      const td = el('td', v === '' ? 'empty' : '', v === '' ? '(empty)' : esc(v));
      if (c > 0) {
        td.onclick = () => {
          const k = `${r}-${c}`;
          flagged.has(k) ? flagged.delete(k) : flagged.add(k);
          td.classList.toggle('flag', flagged.has(k));
        };
      } else td.style.cursor = 'default';
      tr.append(td);
    });
    t.append(tr);
  });
  body.append(t);
  body.append(el('p', 'hint', 'Tip: tap a cell to flag it, tap again to unflag. Split the rows between teammates!'));
  return () => [...flagged];
}

function ai(body, task) {
  let wrong = null, fix = null;
  body.append(el('div', 'task-prompt', 'Step 1 – Which prediction is wrong?'));
  const grid = el('div', 'pred-grid');
  for (const p of task.predictions) {
    const b = el('button', 'pred', `<span class="emo">${p.input}</span><span class="arrow">AI says ⬇</span>${esc(p.output)}`);
    b.onclick = () => { wrong = p.id; grid.querySelectorAll('.pred').forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); };
    grid.append(b);
  }
  body.append(grid);
  body.append(el('div', 'task-prompt', 'Step 2 – What data would improve the AI?'));
  const getFix = options(body, task.fixes, false);
  return () => { fix = getFix(); return { wrong, fix }; };
}

function order(body, task) {
  const pipe = el('div', 'pipeline');
  const slots = [];
  for (let i = 0; i < 4; i++) {
    const s = el('div', 'slot', `<span class="n">${i + 1}</span>`);
    s.dataset.slot = i;
    pipe.append(s);
    slots.push(s);
  }
  const tray = el('div', 'tray');
  tray.dataset.tray = '1';
  body.append(pipe, tray);
  body.append(el('p', 'hint', 'Drag the pieces (or tap a piece, then tap a slot). Tap a placed piece to send it back.'));

  let selected = null;
  const makePiece = (it) => {
    const p = el('div', 'piece', `<span class="ic">${it.icon}</span>${esc(it.label)}`);
    p.dataset.id = it.id;
    attachDrag(p);
    return p;
  };
  task.items.forEach((it) => tray.append(makePiece(it)));

  function placeIn(piece, target) {
    if (target.classList.contains('slot')) {
      const existing = target.querySelector('.piece');
      if (existing && existing !== piece) tray.append(existing);
    }
    target.append(piece);
    piece.style.outline = '';
    selected = null;
  }

  function attachDrag(p) {
    let start = null, ghost = null, moved = false;
    p.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      start = { x: e.clientX, y: e.clientY };
      moved = false;
      p.setPointerCapture(e.pointerId);
    });
    p.addEventListener('pointermove', (e) => {
      if (!start) return;
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) {
        moved = true;
        ghost = p.cloneNode(true);
        ghost.classList.add('dragging');
        document.body.append(ghost);
        p.style.opacity = '0.3';
      }
      if (ghost) {
        ghost.style.left = e.clientX - ghost.offsetWidth / 2 + 'px';
        ghost.style.top = e.clientY - ghost.offsetHeight / 2 + 'px';
        slots.forEach((s) => s.classList.remove('over'));
        const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('.slot');
        if (under) under.classList.add('over');
      }
    });
    const end = (e) => {
      if (!start) return;
      start = null;
      p.style.opacity = '';
      slots.forEach((s) => s.classList.remove('over'));
      if (ghost) {
        ghost.remove(); ghost = null;
        const under = document.elementFromPoint(e.clientX, e.clientY);
        const target = under?.closest('.slot') || under?.closest('.tray');
        if (target) placeIn(p, target);
      } else if (!moved) {
        // tap: from a slot -> back to the tray; in the tray -> select it
        if (p.parentElement.classList.contains('slot')) { tray.append(p); selected = null; }
        else {
          body.querySelectorAll('.piece').forEach((x) => (x.style.outline = ''));
          selected = selected === p ? null : p;
          if (selected) p.style.outline = '3px solid #3d8bff';
        }
      }
    };
    p.addEventListener('pointerup', end);
    p.addEventListener('pointercancel', end);
  }
  slots.forEach((s) => s.addEventListener('click', (e) => {
    if (selected && !e.target.closest('.piece')) placeIn(selected, s);
  }));

  const get = () => slots.map((s) => s.querySelector('.piece')?.dataset.id || null);
  get.onSuccess = () => pipe.classList.add('success');
  return get;
}

export function renderDeploy(body, { missions, MISSIONS, presence }) {
  body.innerHTML = '';
  body.append(el('div', 'task-intro', presence.length > 1 ? 'All systems are ready. Your whole team must be inside the Command Centre to deploy the solution to the client.' : 'All systems are ready. Deploy the solution to the client!'));
  body.append(el('div', 'task-prompt', presence.length > 1 ? 'Problems solved by your team:' : 'Problems you solved:'));
  const ul = el('ul', 'deploy-summary');
  const lines = {
    1: 'Understood the client\'s requirements',
    2: 'Found and fixed the corrupted customer data',
    3: 'Fixed the AI system\'s wrong predictions',
    4: 'Connected Database → API → AI → Dashboard',
    5: 'Restored the server and brought the dashboard online',
  };
  for (const m of MISSIONS.filter((m) => m.id < 6)) {
    const st = missions[m.id];
    ul.append(el('li', st.done ? '' : 'no', `${st.done ? '✅' : '⬜'} ${lines[m.id]}${st.done ? ` <small>– ${esc(st.by)}</small>` : ''}`));
  }
  body.append(ul);
  if (presence.length > 1) body.append(el('div', 'task-prompt', 'Team in the Command Centre:'));
  const pres = el('div', 'presence');
  body.append(pres);
  const btn = el('button', 'deploy-btn', '🚀 DEPLOY SOLUTION');
  body.append(btn);
  const update = (presenceNow) => {
    pres.innerHTML = presenceNow.map((p) => `<span class="${p.inside ? 'in' : ''}">${p.inside ? '✔' : '…'} ${esc(p.name)}</span>`).join('');
    btn.disabled = !presenceNow.every((p) => p.inside);
  };
  update(presence);
  return { btn, update };
}

export { $ };
