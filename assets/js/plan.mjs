// Enhance a Hugo-rendered study plan (task list under h2 headings) into a
// vertical "spine" timeline. The source stays plain Markdown:
//
//   ## 主题名
//   - [x] 步骤 @ 10-14 → 10-20   完成，附开始/完成日期
//   - [ ] 步骤 @ 10-25 →          进行中（只有开始日期）
//   - [ ] 步骤                    计划中
//     - 页边注（缩进的普通列表项）

function toDay(s) {
  const m = String(s).trim().match(/^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  return { year: m[1] ? Number(m[1]) : null, month: Number(m[2]), day: Number(m[3]), raw: String(s).trim() };
}

function parseRange(s) {
  const raw = String(s).trim();
  const m = raw.match(/^(.*?)\s*(?:→|->)\s*(.*)$/);
  let start = null;
  let finish = null;
  if (m) {
    if (m[1]) start = toDay(m[1]);
    if (m[2]) finish = toDay(m[2]);
  } else {
    finish = toDay(raw);
  }
  return { start, finish };
}

function cmp(a, b) {
  const year = new Date().getFullYear();
  const ya = a.year || year;
  const yb = b.year || year;
  if (ya !== yb) return ya - yb;
  return (a.month - b.month) || (a.day - b.day);
}

function formatRange(r) {
  if (r.start && r.finish) return `${r.start.raw} → ${r.finish.raw}`;
  if (r.finish) return r.finish.raw;
  if (r.start) return `${r.start.raw} →`;
  return '';
}

function splitDate(text) {
  const idx = text.indexOf('@');
  if (idx === -1) return { title: text.trim(), range: null };
  return { title: text.slice(0, idx).trim(), range: parseRange(text.slice(idx + 1)) };
}

function buildTheme(h2) {
  const section = document.createElement('section');
  section.className = 'plan-theme';

  const node = document.createElement('span');
  node.className = 'plan-node';
  section.appendChild(node);

  const head = document.createElement('div');
  head.className = 'plan-theme-head';

  const name = document.createElement('h2');
  name.className = 'plan-theme-name';
  const nameSource = h2.cloneNode(true);
  nameSource.querySelectorAll('a').forEach((a) => a.remove());
  name.textContent = nameSource.textContent.trim();
  head.appendChild(name);

  const range = document.createElement('span');
  range.className = 'plan-range';
  head.appendChild(range);

  const count = document.createElement('span');
  count.className = 'plan-count';
  head.appendChild(count);

  section.appendChild(head);

  const steps = document.createElement('ul');
  steps.className = 'plan-steps';
  section.appendChild(steps);

  return { section, steps, range, count, days: [], done: 0, total: 0 };
}

function buildSteps(ul, theme, allFinishes) {
  for (const li of Array.from(ul.children)) {
    if (li.tagName !== 'LI') continue;
    const input = li.querySelector(':scope > input[type="checkbox"]');
    if (!input) continue;

    theme.total += 1;
    if (input.checked) theme.done += 1;

    const clone = li.cloneNode(true);
    clone.querySelectorAll(':scope > ul, :scope > input').forEach((n) => n.remove());
    const raw = clone.textContent.replace(/\s+/g, ' ').trim();
    const { title, range } = splitDate(raw);
    const notes = Array.from(li.querySelectorAll(':scope > ul > li'))
      .map((n) => n.textContent.trim())
      .filter(Boolean);

    const step = document.createElement('li');
    step.className = 'plan-step';

    const dot = document.createElement('span');
    dot.className = 'plan-dot';
    step.appendChild(dot);

    const text = document.createElement('span');
    text.className = 'plan-text';
    text.textContent = title;
    step.appendChild(text);

    let state = 'planned';
    if (input.checked) state = 'done';
    else if (range && range.start && !range.finish) state = 'progress';
    step.classList.add(state);

    if (range) {
      if (range.finish) { theme.days.push(range.finish); allFinishes.push(range.finish); }
      if (range.start) theme.days.push(range.start);
      const date = document.createElement('span');
      date.className = 'plan-date';
      date.textContent = formatRange(range);
      step.appendChild(date);
    }

    for (const n of notes) {
      const note = document.createElement('span');
      note.className = 'plan-note';
      note.textContent = n;
      step.appendChild(note);
    }

    theme.steps.appendChild(step);
  }

  theme.count.textContent = `${theme.done} / ${theme.total}`;
  if (theme.days.length) {
    const sorted = theme.days.slice().sort(cmp);
    theme.range.textContent = sorted.length === 1 ? sorted[0].raw : `${sorted[0].raw} → ${sorted[sorted.length - 1].raw}`;
  }
}

function initPlan() {
  const root = document.querySelector('[data-plan]');
  if (!root) return;

  const spine = document.createElement('div');
  spine.className = 'plan-spine';
  let current = null;
  const allFinishes = [];

  for (const el of Array.from(root.children)) {
    if (el.tagName === 'H2') {
      current = buildTheme(el);
      spine.appendChild(current.section);
    } else if (el.tagName === 'UL' && current) {
      buildSteps(el, current, allFinishes);
    } else if (el.tagName !== 'SCRIPT') {
      spine.appendChild(el.cloneNode(true));
    }
  }

  root.replaceChildren(spine);

  const lastmod = document.querySelector('[data-plan-lastmod]');
  if (lastmod && allFinishes.length) {
    const sorted = allFinishes.slice().sort(cmp);
    lastmod.textContent = `最后更新 · ${sorted[sorted.length - 1].raw}`;
  }
}

if (typeof document !== 'undefined') initPlan();
