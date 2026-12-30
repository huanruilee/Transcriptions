// 朝聖正行 第26講 獨立播放器 — 頁面控制（播放單位＝成書段落）
import {
  SESSION_JSON, BOOK_L26_URL, SESSION_ID,
  parsePlayerParams, buildParagraphUnits, resolveParagraphIndex, buildPlayerUrl,
  sentenceIndexInParagraph, formatTime, resolveSessionDisclosure, isInteractiveTarget,
} from './player26.js';

const $ = (id) => document.getElementById(id);

const els = {
  title: $('p26-title'),
  meta: $('p26-meta'),
  sessionWarn: $('p26-session-warn'),
  disclosure: $('p26-disclosure'),
  trust: $('p26-trust'),
  trustIcon: $('p26-trust-icon'),
  trustLabel: $('p26-trust-label'),
  notice: $('p26-notice'),
  pendingBadge: $('p26-pending-badge'),
  noticeToggle: $('p26-notice-toggle'),
  prev: $('p26-prev'),
  current: $('p26-current'),
  next: $('p26-next'),
  bigplay: $('p26-bigplay'),
  progressFill: $('p26-progress-fill'),
  timeNow: $('p26-time-now'),
  timeTotal: $('p26-time-total'),
  prevSeg: $('p26-prev-seg'),
  nextSeg: $('p26-next-seg'),
  loop: $('p26-loop'),
  status: $('p26-status'),
  book: $('p26-book'),
  audio: $('p26-audio'),
};

let units = [];
let index = -1;
let sessionTitle = '';
let loopEnabled = false;

function setStatus(msg) {
  els.status.textContent = msg;
}

function currentUnit() {
  return index >= 0 && index < units.length ? units[index] : null;
}

function unitText(unit) {
  return unit ? unit.sentences.map((s) => s.text).join('') : '';
}

function snippet(text, max = 60) {
  if (!text) return '';
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/** 段落文字：逐句以 <span data-seg> 呈現，供段內逐句高亮 */
function renderParagraph(unit) {
  els.current.textContent = '';
  if (!unit) return;
  const pending = unit.sentences.some((s) => s.reviewNeeded);
  unit.sentences.forEach((s, i) => {
    const span = document.createElement('span');
    span.className = 'p26-sentence';
    span.dataset.seg = s.id;
    span.dataset.index = String(i);
    span.textContent = s.text;
    if (s.reviewNeeded) span.classList.add('is-pending');
    els.current.appendChild(span);
  });
  els.current.classList.toggle('is-pending', pending);
  els.pendingBadge.hidden = !pending;
}

function renderTexts() {
  const unit = currentUnit();
  renderParagraph(unit);
  const prev = index > 0 ? units[index - 1] : null;
  const next = index < units.length - 1 ? units[index + 1] : null;
  els.prev.textContent = prev ? snippet(unitText(prev)) : '';
  els.next.textContent = next ? snippet(unitText(next)) : '';
  if (unit) {
    const head = unit.heading ? ` · ${unit.heading}` : '';
    els.meta.textContent = `第 ${index + 1} / ${units.length} 段（${unit.sentences.length} 句）${head}`;
  } else {
    els.meta.textContent = '';
  }
  els.prevSeg.disabled = index <= 0;
  els.nextSeg.disabled = index >= units.length - 1;
}

/** 段內逐句高亮（隨 timeupdate 跟隨） */
function renderSentenceHighlight(currentTime) {
  const unit = currentUnit();
  if (!unit) return;
  const active = sentenceIndexInParagraph(unit, currentTime);
  els.current.querySelectorAll('.p26-sentence').forEach((span, i) => {
    span.classList.toggle('is-active', i === active);
  });
}

// 待核揭露：文案與欄位來源同 reader（TrustStatusLabel + ReaderNotice）
let noticeExpanded = false;

function measureNotice() {
  const el = els.notice;
  if (!el || !el.textContent.trim()) return;
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 0;
  const overflows = lineHeight > 0 && el.scrollHeight > lineHeight * 2 + 1;
  els.noticeToggle.hidden = !overflows;
  if (!overflows) {
    noticeExpanded = false;
    el.classList.remove('is-collapsed');
  } else {
    el.classList.toggle('is-collapsed', !noticeExpanded);
  }
  els.noticeToggle.setAttribute('aria-expanded', String(noticeExpanded));
  els.noticeToggle.textContent = noticeExpanded ? '收合' : '展開';
  const link = el.querySelector('a');
  if (link) {
    if (overflows && !noticeExpanded) link.setAttribute('tabindex', '-1');
    else link.removeAttribute('tabindex');
  }
}

function renderDisclosure(session) {
  const d = resolveSessionDisclosure(session);
  els.disclosure.hidden = false;
  els.trustIcon.textContent = d.icon;
  els.trustLabel.textContent = d.label;
  els.trust.dataset.trustTier = d.tier;

  els.notice.textContent = d.notice ? `閱讀提醒：${d.notice}` : '';
  if (d.reviewPath) {
    if (d.notice) els.notice.append(' ');
    const link = document.createElement('a');
    link.href = d.reviewPath;
    link.className = 'p26-notice-link';
    link.textContent = '原音抽查與待覆核清單';
    els.notice.append(link);
  }
  els.notice.classList.add('is-collapsed');
  noticeExpanded = false;
  measureNotice();
  window.addEventListener('resize', measureNotice);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureNotice);
}

function renderTimes() {
  const unit = currentUnit();
  const t = els.audio.currentTime || 0;
  if (!unit) {
    els.progressFill.style.width = '0%';
    els.timeNow.textContent = '00:00';
    els.timeTotal.textContent = '00:00';
    return;
  }
  const span = unit.end - unit.start;
  const pct = span > 0 ? Math.min(1, Math.max(0, (t - unit.start) / span)) : 0;
  els.progressFill.style.width = `${(pct * 100).toFixed(1)}%`;
  // 時間一律以「本段」為基準：段內已播／段長
  const elapsed = Math.min(Math.max(0, t - unit.start), span);
  els.timeNow.textContent = formatTime(elapsed);
  els.timeTotal.textContent = formatTime(span);
}

/** URL 同步：維持既有格式（segId＝段落第一句、t＝段落起點），既有 94 個成書連結格式不變 */
function syncUrl() {
  const unit = currentUnit();
  if (!unit) return;
  const url = buildPlayerUrl(window.location.pathname, {
    segId: unit.fromId,
    time: Math.floor(unit.start * 10) / 10,
  });
  window.history.replaceState({}, '', url);
}

function seekToParagraphStart() {
  const unit = currentUnit();
  if (!unit) return;
  try {
    els.audio.currentTime = unit.start;
  } catch {
    /* 若瀏覽器尚未載入 metadata，等 loadedmetadata 再定位 */
  }
  renderTimes();
  renderSentenceHighlight(unit.start);
}

function selectParagraph(nextIndex, { seek = true, keepPlaying = false } = {}) {
  if (nextIndex < 0 || nextIndex >= units.length) return;
  const wasPlaying = !els.audio.paused;
  index = nextIndex;
  renderTexts();
  syncUrl();
  if (seek) seekToParagraphStart();
  if (keepPlaying && wasPlaying) {
    els.audio.play().catch(() => {
      setStatus('瀏覽器暫停播放，請再按一次播放鍵。');
    });
  }
}

function playCurrent() {
  const unit = currentUnit();
  if (!unit) return;
  // 一鍵播段首：若目前不在本段區間，先定位到段首
  if (els.audio.currentTime < unit.start || els.audio.currentTime >= unit.end) {
    seekToParagraphStart();
  }
  els.audio.play().catch(() => {
    setStatus('瀏覽器阻擋自動播放，請按播放鍵。');
    showBigPlay(true);
  });
}

function showBigPlay(show) {
  const label = show ? '播放本段' : '暫停';
  els.bigplay.classList.toggle('is-playing', !show);
  els.bigplay.querySelector('.p26-bigplay-icon').textContent = show ? '▶' : '⏸';
  els.bigplay.querySelector('.p26-bigplay-label').textContent = label;
  els.bigplay.setAttribute('aria-label', label);
}

/** 段末：循環開＝回段首續播整段；循環關＝停在段末不自動接下一段 */
function handleParagraphEnd() {
  const unit = currentUnit();
  if (!unit) return;
  if (loopEnabled) {
    els.audio.currentTime = unit.start;
    renderSentenceHighlight(unit.start);
    const p = els.audio.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } else {
    els.audio.pause();
    try {
      els.audio.currentTime = unit.end;
    } catch { /* ignore */ }
    showBigPlay(true);
    renderTimes();
    setStatus('本段播畢（段落循環未開啟，不自動接下一段）。');
  }
}

function wire() {
  els.bigplay.addEventListener('click', () => {
    if (els.audio.paused) {
      setStatus('');
      playCurrent();
    } else {
      els.audio.pause();
    }
  });

  els.audio.addEventListener('play', () => showBigPlay(false));
  els.audio.addEventListener('pause', () => showBigPlay(true));

  els.audio.addEventListener('loadedmetadata', () => {
    // 首次定位到段首
    seekToParagraphStart();
  });

  els.audio.addEventListener('timeupdate', () => {
    const unit = currentUnit();
    if (!unit) return;
    // 只有播放中才處理段末（暫停中不重複觸發，避免循環模式被排隊事件誤重播）
    if (!els.audio.paused && els.audio.currentTime >= unit.end) {
      handleParagraphEnd();
      return;
    }
    renderTimes();
    renderSentenceHighlight(els.audio.currentTime);
  });

  els.audio.addEventListener('ended', () => {
    const unit = currentUnit();
    if (!unit) return;
    if (loopEnabled) {
      handleParagraphEnd();
      return;
    }
    els.audio.pause();
    showBigPlay(true);
    renderTimes();
    setStatus('音檔播畢。');
  });

  els.audio.addEventListener('error', () => {
    setStatus('音檔載入失敗，請重新整理或稍後再試。');
  });

  els.prevSeg.addEventListener('click', () => selectParagraph(index - 1, { keepPlaying: true }));
  els.nextSeg.addEventListener('click', () => selectParagraph(index + 1, { keepPlaying: true }));

  els.loop.addEventListener('change', () => {
    loopEnabled = els.loop.checked;
    setStatus(loopEnabled ? '段落循環：開（段末回段首重播整段）。' : '段落循環：關（段末停止，不自動連播）。');
  });

  document.querySelectorAll('.p26-rate').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rate = Number(btn.dataset.rate);
      if (!Number.isFinite(rate)) return;
      els.audio.playbackRate = rate;
      document.querySelectorAll('.p26-rate').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
        b.setAttribute('aria-pressed', String(b === btn));
      });
    });
  });

  // 鍵盤：空白播放/暫停，左右換段；已聚焦的互動元素（按鈕、連結、欄位）保留原生行為
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (isInteractiveTarget(event.target)) return;
    if (event.code === 'Space') {
      event.preventDefault();
      els.bigplay.click();
    } else if (event.code === 'ArrowLeft') {
      selectParagraph(index - 1, { keepPlaying: true });
    } else if (event.code === 'ArrowRight') {
      selectParagraph(index + 1, { keepPlaying: true });
    }
  });

  els.noticeToggle.addEventListener('click', () => {
    noticeExpanded = !noticeExpanded;
    measureNotice();
  });
}

async function init() {
  els.book.href = BOOK_L26_URL;
  const params = parsePlayerParams(window.location.search, window.location.hash);

  let session;
  try {
    const resp = await fetch(SESSION_JSON, { cache: 'no-cache' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    session = await resp.json();
  } catch (err) {
    els.meta.textContent = '逐字稿載入失敗';
    els.current.textContent = `無法載入 ${SESSION_JSON}（${err.message}）`;
    setStatus('逐字稿載入失敗。');
    return;
  }

  sessionTitle = session.title || '';
  units = buildParagraphUnits(session);
  if (!units.length) {
    els.current.textContent = '此講沒有可播放的段落。';
    return;
  }

  els.title.textContent = `第${params.sessionId}講 ${sessionTitle}`;
  document.title = `朝聖正行開示 第${params.sessionId}講 ${sessionTitle} · 段落播放器`;

  if (!params.sessionSupported) {
    els.sessionWarn.hidden = false;
    els.sessionWarn.textContent = `本頁目前僅製作第${SESSION_ID}講；連結指定的第${params.requestedSession}講尚未提供，以下為第${SESSION_ID}講。`;
  }

  renderDisclosure(session);

  const audioSrc = session.audioUrl || '';
  if (audioSrc) {
    els.audio.src = audioSrc;
  } else {
    setStatus('此講沒有音檔 URL。');
  }

  // 初始段落：深連結 segId 反查所屬段落，其次 t，否則第一段
  const startIndex = resolveParagraphIndex(units, { segId: params.segId, time: params.time });
  index = startIndex < 0 ? 0 : startIndex;
  renderTexts();
  renderTimes();
  renderSentenceHighlight(units[index].start);
  syncUrl();

  // 不假裝 autoplay：保持暫停並顯示大播放鍵
  showBigPlay(true);
  els.audio.pause();

  wire();
}

init();
