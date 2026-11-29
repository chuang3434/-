const get = (id) => document.getElementById(id);
const list = get('chapter-list');
const search = get('search');
const ranges = get('ranges');
const original = get('original');
const annotationToggle = get('annotations');
const definition = get('definition');
const chapterTitle = get('chapter-title');
const batchSize = 20;

let titles = [];
let glossary = new Map();
let termPattern;
let activeBatch = 0;
let activeChapter = 1;
let currentText = null;
let requestId = 0;

async function read(path, format = 'json') {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`無法載入 ${path}（${response.status}）`);
  return response[format]();
}

function chineseNumber(n) {
  const digits = '零一二三四五六七八九';
  if (n < 10) return digits[n];
  if (n < 100) return (n < 20 ? '' : digits[Math.floor(n / 10)]) + '十' + (n % 10 ? digits[n % 10] : '');
  if (n === 100) return '一百';
  return '一百' + (n < 110 ? '零' + digits[n % 10] : (n < 120 ? '一' : '') + chineseNumber(n % 100));
}

const chapterLabel = (n) => `第${chineseNumber(n)}回`;
const chapterPath = (n) => `#chapter-${n}`;

function element(tag, value) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  return node;
}

function renderIndex() {
  const query = search.value.trim().toLowerCase();
  const entries = titles.map((title, i) => ({ title, n: i + 1 }));
  const shown = query
    ? entries.filter(({ title, n }) => title.includes(query) || chapterLabel(n).includes(query) || String(n) === query)
    : entries.slice(activeBatch * batchSize, (activeBatch + 1) * batchSize);

  [...ranges.children].forEach((button, i) => button.setAttribute('aria-pressed', String(!query && i === activeBatch)));
  get('search-status').textContent = query ? `找到 ${shown.length} 回` : `顯示 ${shown.length} 回`;
  list.replaceChildren();
  for (const { title, n } of shown) {
    const li = element('li');
    const link = element('a');
    link.href = chapterPath(n);
    if (n === activeChapter) link.setAttribute('aria-current', 'true');
    link.append(element('small', chapterLabel(n)), element('span', title));
    li.append(link);
    list.append(li);
  }
  if (!shown.length) {
    const li = element('li', '找不到符合的回目。');
    li.className = 'empty';
    list.append(li);
  }
}

function renderRanges() {
  for (let start = 1; start <= titles.length; start += batchSize) {
    const button = element('button', `第 ${start}–${Math.min(start + batchSize - 1, titles.length)} 回`);
    button.type = 'button';
    button.addEventListener('click', () => {
      activeBatch = (start - 1) / batchSize;
      search.value = '';
      renderIndex();
    });
    ranges.append(button);
  }
}

function renderGuides(guides, opening) {
  const entries = guides.map((guide, i) => {
    const n = i + 1;
    const entry = element('details');
    const summary = element('summary', `${chapterLabel(n)}　${titles[i]}`);
    const body = element('p', guide);
    const link = element('a', '讀原文 →');
    link.href = chapterPath(n);
    body.append(link);
    entry.append(summary, body);
    if (n === 1) {
      const excerpt = element('section');
      excerpt.className = 'opening';
      excerpt.append(
        element('h3', '白話翻譯試讀'),
        element('p', '依原文順序翻譯第一回開頭四段。'),
        ...opening.map((paragraph) => element('p', paragraph)),
      );
      entry.append(excerpt);
    }
    return entry;
  });
  get('guide-list').replaceChildren(...entries);
}

function showDefinition(word) {
  get('definition-word').textContent = word;
  get('definition-text').textContent = glossary.get(word);
  definition.showModal();
}

function annotate(node, value, words) {
  if (!annotationToggle.checked || !termPattern) {
    node.textContent = value;
    return;
  }

  let end = 0;
  for (const match of value.matchAll(termPattern)) {
    const word = match[0];
    node.append(value.slice(end, match.index));
    const button = element('button', word);
    button.type = 'button';
    button.className = 'term';
    button.dataset.word = word;
    button.setAttribute('aria-haspopup', 'dialog');
    node.append(button);
    words.add(word);
    end = match.index + word.length;
  }
  node.append(value.slice(end));
}

function renderText() {
  const words = new Set();
  chapterTitle.replaceChildren();
  annotate(chapterTitle, titles[activeChapter - 1], words);
  get('glossary-panel').hidden = !annotationToggle.checked;
  get('annotation-hint').hidden = !annotationToggle.checked;

  if (!currentText) return;
  const paragraphs = currentText.map((line) => {
    const paragraph = element('p');
    annotate(paragraph, line, words);
    return paragraph;
  });
  original.replaceChildren(...paragraphs);
  const definitions = [...words].flatMap((word) => [element('dt', word), element('dd', glossary.get(word))]);
  get('glossary').replaceChildren(...definitions);
}

function setPager(id, n, label) {
  const link = get(id);
  link.hidden = n < 1 || n > titles.length;
  link.href = chapterPath(n);
  link.textContent = `${label}　${chapterLabel(n)}`;
}

async function selectChapter(n, moveToReader) {
  const currentRequest = ++requestId;
  activeChapter = n;
  activeBatch = Math.floor((n - 1) / batchSize);
  currentText = null;
  get('chapter-number').textContent = chapterLabel(n);
  original.setAttribute('aria-busy', 'true');
  original.replaceChildren(element('p', '載入原文中…'));
  get('glossary').replaceChildren();
  setPager('previous', n - 1, '← 上一回');
  setPager('next', n + 1, '下一回 →');
  renderIndex();
  renderText();
  if (moveToReader) {
    get('reader').scrollIntoView();
    chapterTitle.focus({ preventScroll: true });
  }

  try {
    const result = await read(`data/text/${n}.json`);
    if (currentRequest !== requestId) return;
    currentText = result;
    renderText();
  } catch (error) {
    if (currentRequest !== requestId) return;
    const retry = element('button', '重新載入本回');
    retry.type = 'button';
    retry.addEventListener('click', () => selectChapter(n, false));
    original.replaceChildren(element('p', '這一回的原文暫時無法載入。'), retry);
    console.error(error);
  } finally {
    if (currentRequest === requestId) original.removeAttribute('aria-busy');
  }
}

function linkedChapter() {
  const match = /^#chapter-(\d+)$/.exec(location.hash);
  const n = Number(match?.[1]);
  return n >= 1 && n <= titles.length ? n : null;
}

async function init() {
  const results = await Promise.all([
    read('data/chapters.json'),
    read('data/glossary.txt', 'text'),
    read('data/guides.json'),
    read('data/opening.json'),
  ]);
  const [chapterTitles, terms, guides, opening] = results;
  titles = chapterTitles;
  glossary = new Map(terms.trim().split('\n').map((line) => line.split('|')));
  const sorted = [...glossary.keys()].sort((a, b) => b.length - a.length);
  termPattern = new RegExp(sorted.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gu');

  renderRanges();
  renderGuides(guides, opening);
  search.addEventListener('input', renderIndex);
  annotationToggle.addEventListener('change', renderText);
  get('reader').addEventListener('click', (event) => {
    if (event.target instanceof HTMLButtonElement && event.target.dataset.word) {
      showDefinition(event.target.dataset.word);
    }
  });
  definition.addEventListener('click', (event) => {
    if (event.target === definition) {
      const rect = definition.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) definition.close();
    }
  });
  addEventListener('hashchange', () => {
    const n = linkedChapter();
    if (n) selectChapter(n, true);
  });
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href^="#chapter-"]');
    if (link && link.hash === location.hash && linkedChapter()) {
      event.preventDefault();
      get('reader').scrollIntoView();
      chapterTitle.focus({ preventScroll: true });
    }
  });

  const n = linkedChapter();
  await selectChapter(n ?? 1, n !== null);
}

init().catch((error) => {
  original.textContent = '無法載入書籍資料。請重新整理頁面。';
  list.replaceChildren(element('li', '無法載入章回目錄。'));
  console.error(error);
});
