const get = (id) => document.getElementById(id);
const list = get('chapter-list');
const search = get('search');
const ranges = get('ranges');
const original = get('original');
const annotationToggle = get('annotations');
const definition = get('definition');
const chapterTitle = get('chapter-title');
const batchSize = 20;
const resumeButton = get('resume-reading');
const progressKey = 'honglou-reading-progress';
const translationReaders = new Map();

let readingProgress = null;
let progressTimer;
let restoring = false;

let titles = [];
let glossary = new Map();
let termPattern;
let activeBatch = 0;
let activeChapter = 1;
let currentText = null;
let requestId = 0;
let characterData;
let characterDataReady;
const characterContent = get('character-content');
const characterCount = get('character-count');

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

function restoreSavedProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey));
    if (saved && Number.isInteger(saved.chapter) && titles[saved.chapter - 1] &&
        Number.isInteger(saved.paragraph) && saved.paragraph >= 0 &&
        (saved.mode === 'original' || translationReaders.has(saved.chapter) && saved.mode === 'translation')) {
      readingProgress = saved;
      updateResumeButton();
    }
  } catch {
    // Reading still works when storage is unavailable.
  }
}

function updateResumeButton() {
  const { chapter, mode } = readingProgress;
  const label = mode === 'translation' ? '白話譯文' : '原文';
  resumeButton.textContent = `繼續閱讀・${chapterLabel(chapter)}${label}`;
  resumeButton.hidden = false;
}

function markReadingText(node, chapter, mode) {
  node.dataset.readingChapter = chapter;
  node.dataset.readingMode = mode;
}

function saveReadingProgress() {
  if (restoring || definition.open) return;
  const y = Math.round(window.innerHeight * 0.25);
  const paragraph = [...document.querySelectorAll('[data-reading-mode]')]
    .map((region) => {
      const rect = region.getBoundingClientRect();
      if (!rect.width || rect.top > y || rect.bottom <= y) return null;
      return document.elementFromPoint(rect.left + 4, y)?.closest('[data-reading-paragraph]');
    })
    .find(Boolean);
  if (!paragraph) return;

  const region = paragraph.parentElement;
  const chapter = Number(region.dataset.readingChapter);
  const mode = region.dataset.readingMode;
  const index = Number(paragraph.dataset.readingParagraph);
  if (readingProgress?.chapter === chapter && readingProgress.mode === mode &&
      readingProgress.paragraph === index) return;

  readingProgress = { chapter, mode, paragraph: index };
  updateResumeButton();
  try {
    localStorage.setItem(progressKey, JSON.stringify(readingProgress));
  } catch {
    // The resume button remains available for the current visit.
  }
}

function jumpToParagraph(region, index) {
  const paragraph = region.children[index] ?? region.firstElementChild;
  if (!paragraph?.hasAttribute('data-reading-paragraph')) return false;

  paragraph.tabIndex = -1;
  paragraph.focus({ preventScroll: true });
  const top = paragraph.getBoundingClientRect().top + window.scrollY
    - Math.round(window.innerHeight * 0.25) + 2;
  window.scrollTo({ top, behavior: 'instant' });
  return true;
}

async function resumeReading() {
  if (restoring || !readingProgress) return;
  const { chapter, mode, paragraph } = readingProgress;
  restoring = true;
  try {
    if (mode === 'translation') {
      history.pushState(null, '', '#retelling');
      const content = await translationReaders.get(chapter)();
      jumpToParagraph(content, paragraph);
    } else {
      history.pushState(null, '', chapterPath(chapter));
      await selectChapter(chapter, true, paragraph);
    }
  } finally {
    restoring = false;
  }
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

function attachTranslation(entry, n) {
  const translation = element('section');
  translation.className = 'translation';
  const heading = element('h3', '逐段白話譯文');
  const content = element('div');
  markReadingText(content, n, 'translation');
  const status = element('p', '載入譯文中…');
  status.setAttribute('role', 'status');
  const retry = element('button', '重新載入譯文');
  retry.type = 'button';
  retry.hidden = true;
  const map = element('details');
  map.className = 'character-map translation-map';
  map.hidden = true;
  const count = element('span');
  count.className = 'character-count';
  const summary = element('summary', '本回人物關係圖');
  summary.append(count);
  const mapContent = element('div');
  mapContent.className = 'character-content';
  map.append(summary, mapContent);
  translation.append(heading, map, content, status, retry);
  entry.append(translation);

  let loading;

  async function load() {
    retry.hidden = true;
    status.textContent = '載入譯文中…';
    try {
      const paragraphs = await read(`data/translations/${n}.json`);
      content.replaceChildren(...paragraphs.map((value, index) => {
        const paragraph = element('p', value);
        paragraph.dataset.readingParagraph = index;
        return paragraph;
      }));
      status.textContent = '';
      characterDataReady.then(() => {
        if (!characterData) return;
        renderCharacterMapFor(n, paragraphs, content, mapContent, count);
        map.hidden = false;
      });
    } catch (error) {
      status.textContent = '目前無法載入這一回的譯文。';
      retry.hidden = false;
      console.error(error);
    }
  }

  retry.addEventListener('click', () => { loading = load(); });
  function ensureLoaded() {
    loading ??= load();
    return loading;
  }
  entry.addEventListener('toggle', () => {
    if (entry.open) ensureLoaded();
  });
  translationReaders.set(n, async () => {
    entry.open = true;
    await ensureLoaded();
    return content;
  });
}

function renderGuides(guides, translatedChapters) {
  const translated = new Set(translatedChapters);
  get('translation-status').textContent = `逐段白話譯文已完成 ${translated.size} 回，共 ${titles.length} 回。`;
  const entries = guides.map((guide, i) => {
    const n = i + 1;
    const entry = element('details');
    const summary = element('summary', `${chapterLabel(n)}　${titles[i]}`);
    const label = element('span', translated.has(n) ? '有逐段譯文' : '情節導讀');
    label.className = 'guide-label';
    summary.append(label);
    const body = element('p', guide);
    const link = element('a', '讀原文 →');
    link.href = chapterPath(n);
    body.append(link);
    entry.append(summary, body);
    if (translated.has(n)) attachTranslation(entry, n);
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

function prepareCharacterData({ people, relationships }) {
  const aliases = new Map();
  for (const [name, ...otherNames] of people) {
    for (const alias of [name, ...otherNames]) aliases.set(alias, name);
  }
  const pattern = new RegExp(
    [...aliases.keys()].sort((a, b) => b.length - a.length)
      .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
    'gu',
  );
  return { aliases, pattern, relationships };
}

function renderCharacterMap() {
  if (!characterData || !currentText) return;
  renderCharacterMapFor(activeChapter, currentText, original, characterContent, characterCount);
}

function renderCharacterMapFor(chapter, text, readingRegion, container, count) {
  const { aliases, pattern, relationships } = characterData;
  const people = new Map();
  text.forEach((line, paragraph) => {
    for (const [alias] of line.matchAll(pattern)) {
      const name = aliases.get(alias);
      const person = people.get(name);
      if (!person) people.set(name, { label: alias, paragraph });
      else if (alias === name) person.label = name;
    }
  });

  count.textContent = `辨識到 ${people.size} 人`;
  if (!people.size) {
    container.replaceChildren(element('p', '人物資料目前沒有辨識到本回的名字。'));
    return;
  }

  const edges = relationships.filter(([a, b, , since = 1]) =>
    since <= chapter && people.has(a) && people.has(b));
  const picker = element('div');
  picker.className = 'character-picker';
  picker.setAttribute('role', 'group');
  picker.setAttribute('aria-label', '選擇本回人物');
  const graph = element('div');
  graph.className = 'character-graph';
  const buttons = new Map();

  function showPerson(name) {
    const person = people.get(name);
    for (const [id, button] of buttons) button.setAttribute('aria-pressed', String(id === name));

    const center = element('div');
    center.className = 'character-center';
    const jump = element('button', '跳到首次出現');
    jump.type = 'button';
    jump.addEventListener('click', () => jumpToParagraph(readingRegion, person.paragraph));
    center.append(element('h4', person.label), jump);

    const connections = element('ul');
    for (const [a, b, relation] of edges) {
      if (a !== name && b !== name) continue;
      const other = a === name ? b : a;
      const row = element('li');
      row.className = 'character-edge';
      const target = element('button', people.get(other).label);
      target.type = 'button';
      target.addEventListener('click', () => {
        showPerson(other);
        buttons.get(other).focus();
      });
      row.append(element('span', relation), target);
      connections.append(row);
    }

    graph.replaceChildren(center, connections.childElementCount
      ? connections
      : element('p', '目前沒有收錄此人在本回的關係。'));
  }

  for (const [name, person] of people) {
    const button = element('button', person.label);
    button.type = 'button';
    button.addEventListener('click', () => showPerson(name));
    buttons.set(name, button);
    picker.append(button);
  }

  container.replaceChildren(picker, graph);
  showPerson(edges[0]?.[0] ?? people.keys().next().value);
}

function renderText() {
  const words = new Set();
  chapterTitle.replaceChildren();
  annotate(chapterTitle, titles[activeChapter - 1], words);
  get('glossary-panel').hidden = !annotationToggle.checked;
  get('annotation-hint').hidden = !annotationToggle.checked;

  if (!currentText) return;
  markReadingText(original, activeChapter, 'original');
  const paragraphs = currentText.map((line, index) => {
    const paragraph = element('p');
    paragraph.dataset.readingParagraph = index;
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

async function selectChapter(n, moveToReader, paragraph = null) {
  const currentRequest = ++requestId;
  activeChapter = n;
  activeBatch = Math.floor((n - 1) / batchSize);
  currentText = null;
  get('chapter-number').textContent = chapterLabel(n);
  original.setAttribute('aria-busy', 'true');
  original.replaceChildren(element('p', '載入原文中…'));
  get('glossary').replaceChildren();
  characterCount.textContent = '';
  characterContent.replaceChildren(element('p', '載入本回人物中…'));
  setPager('previous', n - 1, '← 上一回');
  setPager('next', n + 1, '下一回 →');
  renderIndex();
  renderText();
  if (moveToReader && paragraph === null) {
    get('reader').scrollIntoView();
    chapterTitle.focus({ preventScroll: true });
  }

  try {
    const result = await read(`data/text/${n}.json`);
    if (currentRequest !== requestId) return;
    currentText = result;
    renderText();
    renderCharacterMap();
    if (paragraph !== null) jumpToParagraph(original, paragraph);
  } catch (error) {
    if (currentRequest !== requestId) return;
    const retry = element('button', '重新載入本回');
    retry.type = 'button';
    retry.addEventListener('click', () => selectChapter(n, false, paragraph));
    original.replaceChildren(element('p', '這一回的原文暫時無法載入。'), retry);
    characterContent.replaceChildren(element('p', '原文載入後即可查看本回人物。'));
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
  characterDataReady = read('data/characters.json').then((data) => {
    characterData = prepareCharacterData(data);
    renderCharacterMap();
  }).catch((error) => {
    get('character-map').hidden = true;
    console.error(error);
  });
  const results = await Promise.all([
    read('data/chapters.json'),
    read('data/glossary.txt', 'text'),
    read('data/guides.json'),
    read('data/translations/index.json'),
  ]);
  const [chapterTitles, terms, guides, translatedChapters] = results;
  titles = chapterTitles;
  glossary = new Map(terms.trim().split('\n').map((line) => line.split('|')));
  const sorted = [...glossary.keys()].sort((a, b) => b.length - a.length);
  termPattern = new RegExp(sorted.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gu');

  renderRanges();
  renderGuides(guides, translatedChapters);
  restoreSavedProgress();
  resumeButton.addEventListener('click', resumeReading);
  addEventListener('scroll', () => {
    clearTimeout(progressTimer);
    progressTimer = setTimeout(saveReadingProgress, 120);
  }, { passive: true });
  addEventListener('pagehide', saveReadingProgress);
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
  const paragraph = readingProgress?.mode === 'original' && readingProgress.chapter === n
    ? readingProgress.paragraph : null;
  await selectChapter(n ?? 1, n !== null, paragraph);
}

init().catch((error) => {
  original.textContent = '無法載入書籍資料。請重新整理頁面。';
  list.replaceChildren(element('li', '無法載入章回目錄。'));
  console.error(error);
});
