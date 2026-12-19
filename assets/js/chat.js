import { readingProgress } from './reading-coffee.mjs';

const $ = (selector, scope = document) => scope.querySelector(selector);
const root = document.documentElement;
const panel = $('#panel');
const inside = $('#inside');
const viewer = $('#viewer');
const menu = $('#menu');
const draft = $('#draft');
const navigation = [...document.querySelectorAll('#topicnav a')];
const sections = [...document.querySelectorAll('.exchange')];
const postRows = [...$('#posts-panel').content.querySelectorAll('[data-read]')];
const tagLinks = [...document.querySelectorAll('#topics .chip')];

// Several links near the end can land at the same scroll position.
let selected = navigation.findIndex((link) => link.hash === location.hash);
function trackTopic() {
  const end = scrollY + innerHeight >= root.scrollHeight - 2;
  const marker = Math.min(220, innerHeight * 0.3);
  let current = 0;
  sections.forEach((section, i) => {
    if (section.getBoundingClientRect().top <= marker) current = i;
  });
  if (end) current = sections.length - 1;
  if (selected >= 0) current = selected;
  const active = $('#topicnav [aria-current]');
  if (active !== navigation[current]) {
    active?.removeAttribute('aria-current');
    navigation[current].setAttribute('aria-current', 'location');
  }
  $('#up').hidden = scrollY < 440;
}
function followScroll() {
  if (!panel.open) selected = -1;
}
navigation.forEach((link, i) =>
  link.addEventListener('click', () => {
    selected = i;
    trackTopic();
  }),
);
window.addEventListener('hashchange', () => {
  selected = navigation.findIndex((link) => link.hash === location.hash);
  trackTopic();
});
window.addEventListener('wheel', followScroll, { passive: true });
window.addEventListener('touchstart', followScroll, { passive: true });
window.addEventListener('pointerdown', (event) => {
  if (event.target === root) followScroll();
});
window.addEventListener('scroll', trackTopic, { passive: true });
window.addEventListener('resize', trackTopic);
trackTopic();

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const reveal = new IntersectionObserver((entries) => {
    let step = 0;
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      reveal.unobserve(target);
      target.style.animationDelay = Math.min(step++, 5) * 69 + 'ms';
      target.classList.add('enter');
    }
  });
  document.querySelectorAll('.exchange > *').forEach((el) => reveal.observe(el));
}

$('#theme').onclick = () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('pref-theme', root.dataset.theme);
};

function toggleMenu(show) {
  menu.hidden = !show;
  $('.plus').setAttribute('aria-expanded', String(show));
}
$('.plus').onclick = () => toggleMenu(menu.hidden);

// Retain the actual field values, expanded questions, and scroll position when going back.
const stack = [];
function showPanel(name, view, top = 0) {
  panel.dataset.view = name;
  panel.classList.toggle('reading', name === 'read');
  $('#panelTitle').textContent = $('#' + name + '-panel').dataset.title;
  $('#prevPanel').hidden = !stack.length;
  $('.progress').hidden = $('#progressbar').hidden = name !== 'read';
  inside.replaceChildren(view);
  if (!panel.open) panel.showModal();
  ($('input,textarea', inside) || inside).focus({ preventScroll: true });
  inside.scrollTop = top;
  updateProgress();
}

function openPanel(name, link) {
  toggleMenu(false);
  if (panel.open && panel.dataset.view !== name) {
    const top = inside.scrollTop;
    const previous = document.createDocumentFragment();
    previous.append(...inside.childNodes);
    stack.push({ name: panel.dataset.view, view: previous, top });
  }
  const view = document.importNode($('#' + name + '-panel').content, true);
  if (['tags', 'archive', 'search'].includes(name))
    view.append(document.importNode($('#posts-panel').content, true));
  if (name === 'nav') {
    for (const source of menu.children) {
      const row = source.cloneNode(true);
      row.className = 'rowbutton';
      view.append(row);
    }
  }
  showPanel(name, view);
  if (name === 'tags') selectTag(link);
  if (name === 'faq') setupFAQ();
  if (name === 'search') setupSearch();
  if (name === 'write') setupLetter();
  if (name === 'read') openPost(link);
}
$('#prevPanel').onclick = () => {
  const { name, view, top } = stack.pop();
  showPanel(name, view, top);
};
$('#closePanel').onclick = () => panel.close();
panel.addEventListener('click', (event) => {
  if (event.target === panel) panel.close();
});
panel.addEventListener('close', () => {
  stack.length = 0;
  inside.replaceChildren();
  const notice = $('.notice');
  notice.textContent = '';
  document.body.append(notice);
});

function selectTag(link) {
  const chips = [...inside.querySelectorAll('.chip')];
  const active = chips.find((chip) => chip.pathname === link.pathname);
  active.classList.add('on');
  active.setAttribute('aria-current', 'true');
  let count = 0;
  inside.querySelectorAll('[data-read]').forEach((row) => {
    row.hidden = active !== chips[0] && !row.dataset.tags.split(' ').includes(active.pathname);
    if (!row.hidden) count++;
  });
  $('.label', inside).textContent = active.firstChild.textContent.trim() + ' · ' + count + ' 篇';
}

function setupFAQ() {
  for (const heading of inside.querySelectorAll('.faq h2')) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.append(heading.textContent, $('.profile h1 svg').cloneNode(true));
    details.append(summary);
    heading.replaceWith(details);
    while (details.nextElementSibling && !details.nextElementSibling.matches('h2')) {
      details.append(details.nextElementSibling);
    }
  }
  for (const link of inside.querySelectorAll('.faq a')) {
    const match = [...menu.children].find((item) => item.href === link.href);
    if (match) link.dataset.panel = match.dataset.panel;
  }
}

async function setupSearch() {
  const input = $('#query');
  const status = $('.label', inside);
  const rows = [...inside.querySelectorAll('[data-read]')];
  const summaries = rows.map((row) => $('.excerpt', row).textContent);
  let records = new Map();
  function filter() {
    const term = input.value.trim().toLowerCase();
    let count = 0;
    for (const [i, row] of rows.entries()) {
      const text = records.get(row.pathname) || '';
      const pos = text.toLowerCase().indexOf(term);
      const excerpt = $('.excerpt', row);
      excerpt.textContent = summaries[i];
      const fields = [row.textContent, decodeURIComponent(row.dataset.tags)].join(' ').toLowerCase();
      row.hidden = pos < 0 && !fields.includes(term);
      if (row.hidden) continue;
      count++;
      if (term && pos >= 0) {
        const mark = document.createElement('mark');
        mark.textContent = text.slice(pos, pos + term.length);
        excerpt.replaceChildren(
          (pos > 18 ? '…' : '') + text.slice(Math.max(0, pos - 18), pos),
          mark,
          text.slice(pos + term.length, pos + term.length + 56),
        );
      }
    }
    status.textContent = !term ? '全部文章' : count ? '找到 ' + count + ' 篇文章' : '没找到相关文章';
  }
  input.oninput = filter;
  filter();
  try {
    const response = await fetch(input.dataset.index);
    if (!response.ok) throw new Error(response.status);
    const index = await response.json();
    records = new Map(index.map((post) => [new URL(post.permalink).pathname, post.content]));
  } catch {
    input.parentElement.after('正文索引暂时无法加载，仍可搜索标题、摘要和标签。');
    return;
  }
  filter();
}

function updateProgress() {
  const content = $('.reader-body', inside);
  if (!content || !panel.open) return;
  const bounds = content.getBoundingClientRect();
  const frame = inside.getBoundingClientRect();
  const ratio = readingProgress(bounds.top, bounds.bottom, frame.bottom, frame.top);
  $('.progress span').textContent = '已读 ' + Math.floor(ratio * 100) + '%';
  $('#progressbar').style.transform = 'scaleX(' + ratio + ')';
  $('#fill').setAttribute('y', 8 + ratio * 9);
}
inside.addEventListener('scroll', updateProgress, { passive: true });
inside.addEventListener('toggle', updateProgress, true);
inside.addEventListener('load', updateProgress, true);
window.addEventListener('resize', updateProgress);

async function openPost(link) {
  const article = $('.prose', inside);
  const body = $('.reader-body', article);
  const title = $('h1 a', article);
  const index = postRows.findIndex((row) => row.getAttribute('href') === link.pathname);
  const row = postRows[index];
  title.textContent = $('b', row).textContent;
  title.href = link.pathname;
  const meta = $('.filemeta', row).cloneNode(true);
  meta.prepend(article.dataset.author, document.createElement('i'));
  $('header', article).append(meta);
  for (const tag of tagLinks) {
    if (!row.dataset.tags.split(' ').includes(tag.pathname)) continue;
    const chip = tag.cloneNode(false);
    chip.textContent = '#' + tag.firstChild.textContent.trim();
    $('.chips', article).append(chip);
  }
  for (const [neighbor, label] of [
    [postRows[index - 1], '上一篇'],
    [postRows[index + 1], '下一篇'],
  ]) {
    if (!neighbor) continue;
    const next = neighbor.cloneNode(true);
    const caption = document.createElement('span');
    caption.className = 'label';
    caption.textContent = label;
    $('b', next).before(caption);
    $('footer', article).append(next);
  }

  // The canonical Hugo page is the single source for rendered Markdown and its assets.
  let content;
  try {
    const response = await fetch(link.pathname);
    if (!response.ok) throw new Error(response.status);
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    content = $('.post-single .post-content', page);
    if (!content) throw new Error('Missing article');
  } catch {
    const original = title.cloneNode(true);
    original.textContent = '打开文章原页';
    body.replaceChildren('暂时无法加载正文。', original);
    return;
  }
  body.replaceChildren(...content.childNodes);
  for (const asset of body.querySelectorAll('img[src],a[href]')) {
    const attr = asset.matches('img') ? 'src' : 'href';
    const href = asset.getAttribute(attr);
    if (!href.startsWith('#')) asset.setAttribute(attr, new URL(href, title.href).href);
  }
  const headings = body.querySelectorAll('h2[id],h3[id]');
  if (headings.length) {
    const toc = document.createElement('details');
    toc.className = 'reader-toc';
    toc.open = true;
    const summary = document.createElement('summary');
    summary.append('目录', $('.profile h1 svg').cloneNode(true));
    const nav = document.createElement('div');
    for (const heading of headings) {
      $('.anchor', heading)?.remove();
      const anchor = document.createElement('a');
      anchor.href = '#' + heading.id;
      anchor.textContent = heading.textContent;
      nav.append(anchor);
    }
    toc.append(summary, nav);
    body.before(toc);
  }
  for (const img of body.querySelectorAll('img:not(a img)')) {
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', '放大图片');
    img.onkeydown = (event) => {
      if (['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        img.click();
      }
    };
    img.onclick = () => {
      const large = $('img', viewer);
      large.src = img.src;
      large.alt = img.alt;
      viewer.showModal();
    };
  }
  for (const code of body.querySelectorAll('pre > code')) {
    const copyButton = document.createElement('button');
    copyButton.textContent = '复制';
    copyButton.onclick = () => copy(code.textContent);
    code.after(copyButton);
  }
  if (link.hash && article.isConnected) {
    const target = body.querySelector('#' + CSS.escape(decodeURIComponent(link.hash.slice(1))));
    target?.scrollIntoView({ behavior: 'instant' });
  }
  updateProgress();
}
viewer.onclick = () => viewer.close();

function sizeDraft() {
  draft.style.height = '34px';
  const height = Math.min(135, draft.scrollHeight);
  draft.style.height = height + 'px';
  root.style.setProperty('--draft-growth', height - 34 + 'px');
}
function setupLetter() {
  const letter = $('#letter');
  letter.value = draft.value;
  function sync() {
    draft.value = letter.value;
    sizeDraft();
    $('#mailto').href =
      $('#email').href +
      '?subject=' +
      encodeURIComponent('来自 ' + document.title + ' 的来信') +
      '&body=' +
      encodeURIComponent(letter.value);
  }
  letter.oninput = sync;
  sync();
}
draft.oninput = sizeDraft;
draft.onkeydown = (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    openPanel('write');
  }
};
$('#compose').onsubmit = (event) => {
  event.preventDefault();
  openPanel('write');
};

let timer;
async function copy(text) {
  const message = $('.notice');
  (panel.open ? panel : document.body).append(message);
  try {
    await navigator.clipboard.writeText(text);
    message.textContent = '已复制';
  } catch {
    message.textContent = '无法自动复制，请选中文字手动复制。';
  }
  clearTimeout(timer);
  timer = setTimeout(() => (message.textContent = ''), 2200);
}

document.addEventListener('click', (event) => {
  if (!event.target.closest('#menu,.plus')) toggleMenu(false);
  const link = event.target.closest('a,button');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (link.dataset.copy) {
    const source = document.getElementById(link.dataset.copy);
    if (source === $('#letter') && !source.value) return source.focus();
    copy(source.value ?? source.textContent);
  }
  if (link.matches('.prose a[href^="#"]')) {
    event.preventDefault();
    const target = decodeURIComponent(link.hash.slice(1));
    inside.querySelector('#' + CSS.escape(target))?.scrollIntoView({ behavior: 'auto' });
    return;
  }
  const name = link.hasAttribute('data-read') ? 'read' : link.dataset.panel;
  if (name) {
    event.preventDefault();
    openPanel(name, link);
  }
});
document.addEventListener('keydown', (event) => {
  if (event.isComposing || viewer.open) return;
  if (event.key === 'Escape' && !menu.hidden) {
    toggleMenu(false);
    $('.plus').focus();
    return;
  }
  const shortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
  if (shortcut || (event.key === '/' && !panel.open && event.target !== draft)) {
    event.preventDefault();
    if (!panel.open || panel.dataset.view !== 'search') openPanel('search');
  }
  if (['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', ' '].includes(event.key)) followScroll();
});
