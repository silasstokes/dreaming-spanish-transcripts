// Content script for app.dreaming.com.
//  - Watch page: a "Transcript" button with Copy / Open / Export, and a theater mode toggle.
//  - Browse page: "Transcribe multiple videos" turns on a selection mode (like selecting photos
//    on a phone): tap cards to select them, then act on them from a bar at the bottom.
//  - Browse page: "Transcribe next [slider] min" takes the next unwatched videos in the list as the
//    user has filtered and sorted it.
// Dreaming is a single-page app, so everything is (re)inserted whenever the page changes.

(() => {
  const { t, fmt } = DST;
  const FORMATS = [['pdf', 'formatPdf', '.pdf'], ['html', 'formatHtml', '.html'], ['txt', 'formatTxt', '.txt'], ['md', 'formatMd', '.md']];

  const ICONS = {
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    open: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
    chevron: '<path d="M6 9l6 6 6-6"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8"/><path d="M8 13h5"/>',
    select: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M15 17.5l2 2 4-4"/>',
    close: '<path d="M18 6L6 18"/><path d="M6 6l12 12"/>',
    theater: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9v6"/><path d="M18 9v6"/>',
  };

  // ---------- small DOM helpers ----------

  function icon(name) {
    const span = document.createElement('span');
    span.className = 'dst-icon';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
    return span;
  }

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (v === true) node.setAttribute(k, '');
      else if (v !== false && v != null) node.setAttribute(k, v);
    }
    node.append(...children);
    return node;
  }

  const lang = () => DSTCore.langFromPath(location.pathname);
  const pageKind = () => {
    if (/\/watch\/?$/.test(location.pathname)) return 'watch';
    if (/\/browse\/?$/.test(location.pathname)) return 'browse';
    return 'other';
  };

  // ---------- toast ----------

  let toastTimer;
  function toast(message, { error = false } = {}) {
    let box = document.querySelector('.dst-toast');
    if (!box) {
      box = el('div', { class: 'dst-toast', role: 'status', 'aria-live': 'polite' });
      document.body.append(box);
    }
    box.textContent = message;
    box.classList.toggle('dst-toast-error', error);
    box.classList.add('dst-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('dst-show'), error ? 7000 : 3500);
  }

  // ---------- running an export ----------

  function successText(format, doc) {
    if (format === 'copy') return t('toastCopied', fmt(doc.words));
    if (format === 'prompt') return t('toastCopiedPrompt', fmt(doc.words));
    if (format === 'open' || format === 'pdf') return t('toastOpened');
    return t('toastDownloaded');
  }

  // getDoc: () => Promise<doc>. Copy can fail when the browser decides the click is too old
  // (a long multi-video fetch); then the transcript opens in a tab, where Copy works.
  // onStatus(text) shows progress while stills are added (when the setting is on).
  async function run(format, getDoc, { onStatus = (text) => toast(text), isCancelled } = {}) {
    let doc;
    try {
      doc = await DSTWords.annotate(await getDoc());
      const settings = await DST.getSettings();
      if (settings.stills && DST.STILL_FORMATS.includes(format)) {
        await DSTStills.add(doc, {
          gapSec: settings.stillGap,
          isCancelled,
          onProgress: (done, total) => {
            if (done < total) onStatus(t('stillsProgress', [fmt(done + 1), fmt(total)]));
          },
        });
      }
      await DST.exportDoc(doc, format);
      toast(successText(format, doc));
      return true;
    } catch (e) {
      if (e?.message === 'CANCELLED') return false;
      if ((format === 'copy' || format === 'prompt') && doc) {
        toast(t('errCopyFailed'), { error: true });
        await DST.exportDoc(doc, 'open').catch(() => {});
        return true;
      }
      toast(DST.errorText(e), { error: true });
      return false;
    }
  }

  // ---------- menus ----------

  let menu = null;

  function closeMenu() {
    if (!menu) return;
    menu.node.remove();
    menu.anchor.setAttribute('aria-expanded', 'false');
    const { onClose } = menu;
    menu = null;
    onClose?.();
  }

  function openMenu(anchor, children, { onClose } = {}) {
    closeMenu();
    const node = el('div', { class: 'dst-menu', role: 'menu' }, children);
    document.body.append(node);
    const r = anchor.getBoundingClientRect();
    const h = node.offsetHeight;
    const w = node.offsetWidth;
    const below = r.bottom + 6;
    node.style.top = `${below + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : below}px`;
    node.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    anchor.setAttribute('aria-expanded', 'true');
    menu = { node, anchor, onClose };
    node.querySelector('button')?.focus();
  }

  function menuItem(label, onclick, { iconName, hint, expands } = {}) {
    const props = { class: 'dst-menu-item', type: 'button', role: 'menuitem', onclick };
    if (expands) props['aria-expanded'] = 'false';
    return el('button', props, [
      iconName ? icon(iconName) : el('span', { class: 'dst-icon' }),
      el('span', { class: 'dst-menu-label', text: label }),
      hint ? el('span', { class: 'dst-menu-hint', text: hint }) : '',
      expands ? icon('chevron') : '',
    ]);
  }

  // "Copy transcript with prompt", only when that setting is on.
  let promptCopy = false;
  DST.getSettings().then((s) => { promptCopy = s.promptCopy; });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    promptCopy = !!changes.settings.newValue?.promptCopy;
    renderActionBar();
  });
  const promptItem = (act) => (promptCopy ? menuItem(t('copyWithPrompt'), () => act('prompt'), { iconName: 'chat' }) : '');

  // Export ▸ formats, shown inline under the item that toggles them.
  function formatList(onPick) {
    const list = el('div', { class: 'dst-formats', hidden: true });
    for (const [format, key, hint] of FORMATS) list.append(menuItem(t(key), () => onPick(format), { hint }));
    return list;
  }

  function exportToggle(list) {
    const item = menuItem(t('exportTranscript'), () => {
      list.hidden = !list.hidden;
      item.setAttribute('aria-expanded', String(!list.hidden));
    }, { iconName: 'download', expands: true });
    return item;
  }

  document.addEventListener('click', (e) => {
    if (menu && !menu.node.contains(e.target) && !menu.anchor.contains(e.target)) closeMenu();
  }, true);
  window.addEventListener('scroll', closeMenu, { passive: true });
  window.addEventListener('resize', closeMenu);

  // ---------- watch page: one video ----------

  const videoDocs = new Map();   // id -> Promise<doc>, fetched when the menu opens

  function videoDoc(id) {
    if (!videoDocs.has(id)) {
      const p = DSTApi.buildDoc({ lang: lang(), ids: [id], kind: 'video' });
      p.catch(() => videoDocs.delete(id));
      videoDocs.set(id, p);
    }
    return videoDocs.get(id);
  }

  function ensureWatchButton() {
    const actions = document.querySelector('[data-testid="video-actions"]');
    if (!actions || actions.querySelector('.dst-watch-btn')) return;
    const btn = el('button', {
      class: 'dst-btn dst-watch-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
    }, [icon('doc'), el('span', { text: t('btnTranscript') }), icon('chevron')]);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (menu?.anchor === btn) closeMenu();
      else openWatchMenu(btn);
    });
    const theaterBtn = el('button', { class: 'dst-btn dst-theater-btn', type: 'button', onclick: () => DST.saveSettings({ theater: !theater }) },
      [icon('theater'), el('span', { text: t('theaterMode') })]);
    const options = actions.querySelector('.ds-video-section__options');
    actions.insertBefore(theaterBtn, options);
    actions.insertBefore(btn, options);
    renderTheaterButton();
  }

  // ---------- watch page: theater mode ----------
  // A class on <html> lets content.css widen the player to the whole content column and move the
  // playlist below it. The setting lives in storage, so the popup and the page button stay in sync.

  let theater = false;

  function applyTheater() {
    const on = theater && pageKind() === 'watch';
    if (document.documentElement.classList.contains('dst-theater') === on) return;
    document.documentElement.classList.toggle('dst-theater', on);
    // The narrowed sidebar shows only icons, so name each link in a hover tooltip.
    for (const a of document.querySelectorAll('[data-testid="sidebar"] a')) {
      if (on && !a.title) {
        a.title = a.textContent.trim().replace(/\s+/g, ' ');
        a.dataset.dstTitle = '1';
      } else if (!on && a.dataset.dstTitle) {
        a.removeAttribute('title');
        delete a.dataset.dstTitle;
      }
    }
    window.dispatchEvent(new Event('resize'));   // the site's player re-measures its slot on resize
  }

  function renderTheaterButton() {
    const b = document.querySelector('.dst-theater-btn');
    if (!b) return;
    b.setAttribute('aria-pressed', String(theater));
    b.classList.toggle('dst-btn-active', theater);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    theater = !!changes.settings.newValue?.theater;
    applyTheater();
    renderTheaterButton();
  });

  function openWatchMenu(btn) {
    const id = new URLSearchParams(location.search).get('id');
    if (!id) return;
    const sub = el('div', { class: 'dst-menu-sub', text: t('menuLoading') });
    const docPromise = videoDoc(id);
    docPromise.then((doc) => DSTWords.annotate(doc)).then((doc) => {
      const v = doc.videos[0];
      const parts = [DST.tn('docWords', doc.words), DSTCore.mmss(v.duration)];
      if (v.vocab) parts.push(t('menuNewCount', fmt(v.vocab.newWords.length)), t('menuRareCount', fmt(v.vocab.rareWords.length)));
      sub.textContent = v.paragraphs.length ? parts.join(' · ') : t('docNoSubtitles');
    }, (e) => {
      sub.textContent = DST.errorText(e);
      sub.classList.add('dst-error');
    });
    const act = (format) => {
      closeMenu();
      run(format, () => docPromise);
    };
    const formats = formatList(act);
    openMenu(btn, [
      el('div', { class: 'dst-menu-head' }, [el('div', { class: 'dst-menu-title', text: t('menuHeading') }), sub]),
      menuItem(t('copyTranscript'), () => act('copy'), { iconName: 'copy' }),
      promptItem(act),
      menuItem(t('openTranscript'), () => act('open'), { iconName: 'open' }),
      exportToggle(formats),
      formats,
    ]);
  }

  // ---------- browse page: select several videos ----------

  let selectMode = false;
  const selected = new Map();    // id -> true, in the order the user picked them
  let durations = new Map();     // id -> seconds, from the catalog
  let busy = null;               // progress text while fetching
  let cancelled = false;

  function ensureBrowseBar() {
    const toolbar = document.querySelector('[data-testid="browse-toolbar"]');
    if (!toolbar) return;
    const existing = document.querySelector('.dst-browse-bar');
    if (existing && existing.previousElementSibling === toolbar) return;
    existing?.remove();
    const slider = el('input', {
      class: 'dst-next-slider', type: 'range', min: NEXT_MIN, max: NEXT_MAX, step: NEXT_STEP,
      value: nextMinutes, 'aria-label': t('nextSliderLabel'),
    });
    slider.addEventListener('input', () => {
      nextMinutes = Number(slider.value);
      renderBrowseBar();
    });
    slider.addEventListener('change', () => DST.saveSettings({ nextMinutes }));
    toolbar.after(el('div', { class: 'dst-browse-bar' }, [
      el('div', { class: 'dst-next' }, [
        slider,
        el('button', {
          class: 'dst-btn dst-next-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
          onclick: (e) => {
            e.stopPropagation();
            onNextClick(e.currentTarget);
          },
        }),
      ]),
      el('button', { class: 'dst-btn dst-select-btn', type: 'button', onclick: () => (selectMode ? exitSelect() : enterSelect()) }),
      el('span', { class: 'dst-hint' }),
    ]));
    renderBrowseBar();
  }

  function renderBrowseBar() {
    const bar = document.querySelector('.dst-browse-bar');
    if (!bar) return;
    const btn = bar.querySelector('.dst-select-btn');
    btn.replaceChildren(icon(selectMode ? 'close' : 'select'), el('span', { text: selectMode ? t('cancel') : t('selectMultiple') }));
    btn.setAttribute('aria-pressed', String(selectMode));
    btn.classList.toggle('dst-btn-active', selectMode);
    bar.querySelector('.dst-hint').textContent = selectMode ? t('selectHint') : '';
    bar.querySelector('.dst-next').hidden = selectMode;
    const next = bar.querySelector('.dst-next-btn');
    const slider = bar.querySelector('.dst-next-slider');
    slider.value = nextMinutes;
    slider.disabled = !!nextRun;
    next.classList.toggle('dst-btn-active', !!nextRun);
    next.replaceChildren(...(nextRun
      ? [icon('close'), el('span', { text: t('cancel') })]
      : [icon('doc'), el('span', { text: t('nextButton', t('docMinutes', fmt(nextMinutes))) }), icon('chevron')]));
  }

  const cardId = (card) => card.querySelector('[data-video-id]')?.dataset.videoId;

  function decorateCards() {
    for (const card of document.querySelectorAll('[data-testid="watch-video-card"]')) {
      const id = cardId(card);
      if (!id) continue;
      card.classList.add('dst-selectable');
      card.classList.toggle('dst-selected', selected.has(id));
      if (!card.querySelector(':scope > .dst-check')) {
        card.prepend(el('span', { class: 'dst-check', 'aria-hidden': 'true' }, [icon('check')]));
      }
    }
  }

  function undecorateCards() {
    document.querySelectorAll('.dst-check').forEach((n) => n.remove());
    document.querySelectorAll('.dst-selectable').forEach((n) => n.classList.remove('dst-selectable', 'dst-selected'));
  }

  function enterSelect() {
    selectMode = true;
    selected.clear();
    DSTApi.catalog(lang()).then((c) => {
      durations = new Map(c.videos.map((v) => [v._id, v.duration]));
      renderActionBar();
    }, () => {});
    decorateCards();
    renderBrowseBar();
    renderActionBar();
  }

  function exitSelect() {
    if (busy) cancelled = true;
    selectMode = false;
    selected.clear();
    closeMenu();
    undecorateCards();
    renderBrowseBar();
    renderActionBar();
  }

  // In selection mode a tap on a card selects it instead of opening the video.
  window.addEventListener('click', (e) => {
    if (!selectMode || busy) return;
    const card = e.target.closest?.('[data-testid="watch-video-card"]');
    if (!card) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const id = cardId(card);
    if (!id) return;
    if (selected.has(id)) selected.delete(id);
    else selected.set(id, true);
    card.classList.toggle('dst-selected', selected.has(id));
    renderActionBar();
  }, true);

  const progressText = (done, total) => t('fetchingProgress', [fmt(Math.min(done + 1, total)), fmt(total)]);

  function statusText() {
    if (busy) return busy;
    if (!selected.size) return t('selectNone');
    const sec = [...selected.keys()].reduce((sum, id) => sum + (durations.get(id) || 0), 0);
    const parts = [DST.tn('selectedCount', selected.size)];
    if (sec) parts.push(t('docMinutes', fmt(DSTCore.roundMinutes(sec))));
    return parts.join(' · ');
  }

  function renderActionBar() {
    let bar = document.querySelector('.dst-action-bar');
    if (!selectMode) {
      bar?.remove();
      return;
    }
    if (!bar) {
      bar = el('div', { class: 'dst-action-bar', role: 'toolbar', 'aria-label': t('selectMultiple') });
      document.body.append(bar);
    }
    const none = !selected.size || !!busy;
    const status = el('div', { class: 'dst-bar-status', role: 'status', 'aria-live': 'polite', text: statusText() });
    const buttons = busy
      ? [el('button', { class: 'dst-bar-btn', type: 'button', text: t('cancel'), onclick: () => { cancelled = true; } })]
      : [
        el('button', { class: 'dst-bar-btn', type: 'button', disabled: none, onclick: () => runSelection('copy') }, [icon('copy'), el('span', { text: t('actionCopy') })]),
        promptCopy ? el('button', { class: 'dst-bar-btn', type: 'button', disabled: none, onclick: () => runSelection('prompt') }, [icon('chat'), el('span', { text: t('actionCopyPrompt') })]) : '',
        el('button', { class: 'dst-bar-btn', type: 'button', disabled: none, onclick: () => runSelection('open') }, [icon('open'), el('span', { text: t('actionOpen') })]),
        exportBarButton(none),
        el('button', { class: 'dst-bar-btn dst-bar-close', type: 'button', 'aria-label': t('cancel'), onclick: exitSelect }, [icon('close')]),
      ];
    bar.replaceChildren(status, el('div', { class: 'dst-bar-actions' }, buttons));
  }

  function exportBarButton(disabled) {
    const btn = el('button', {
      class: 'dst-bar-btn dst-bar-primary', type: 'button', disabled, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
    }, [icon('download'), el('span', { text: t('actionExport') }), icon('chevron')]);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (menu?.anchor === btn) return closeMenu();
      const list = formatList((format) => {
        closeMenu();
        runSelection(format);
      });
      list.hidden = false;
      openMenu(btn, [list]);
    });
    return btn;
  }

  async function runSelection(format) {
    const ids = [...selected.keys()];
    if (!ids.length || busy) return;
    const status = (text) => {
      busy = text;
      renderActionBar();
    };
    status(progressText(0, ids.length));
    cancelled = false;
    const title = ids.length > 1 ? t('docTitleSelection', DST.fmtDate(new Date())) : undefined;
    const isCancelled = () => cancelled;
    const ok = await run(format, () => DSTApi.buildDoc({
      lang: lang(), ids, kind: 'selection', title, isCancelled,
      onProgress: (done, total) => status(progressText(done, total)),
    }), { onStatus: status, isCancelled });
    busy = null;
    if (ok) exitSelect();
    else renderActionBar();
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (menu) closeMenu();
    else if (selectMode && !busy) exitSelect();
  });

  // ---------- browse page: "Transcribe next N min" ----------
  // Takes the browse list as the user filtered and sorted it, skips finished videos and adds
  // videos until the minutes are covered. The list is virtualized (only cards near the screen
  // exist), so it is read by scrolling from the top, then the scroll position is restored.

  const NEXT_MIN = 15;
  const NEXT_MAX = 240;
  const NEXT_STEP = 15;
  let nextMinutes = DST.SETTINGS_DEFAULTS.nextMinutes;
  let nextRun = null;            // { cancelled } while a "next" export runs
  let nextPreview = new Set();   // ids outlined on the page while the menu is open
  DST.getSettings().then((s) => {
    nextMinutes = s.nextMinutes;
    theater = s.theater;
    renderBrowseBar();
    applyTheater();
    renderTheaterButton();
  });

  const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 200))));
  const jump = (y) => window.scrollTo({ top: y, behavior: 'instant' });

  // Video ids of the browse list in page order, read until isEnough(ids) or the end of the list.
  async function readList(isEnough) {
    const startY = window.scrollY;
    const seen = new Map();   // id -> [top, left] on the page
    const grab = () => {
      for (const card of document.querySelectorAll('[data-testid="watch-video-card"]')) {
        const id = cardId(card);
        if (!id || seen.has(id)) continue;
        const r = card.getBoundingClientRect();
        seen.set(id, [Math.round(r.top + window.scrollY), Math.round(r.left)]);
      }
    };
    const ordered = () => [...seen].sort((a, b) => a[1][0] - b[1][0] || a[1][1] - b[1][1]).map(([id]) => id);
    if (startY > 0) {
      jump(0);
      await settle();
    }
    grab();
    for (let step = 0; step < 80 && !isEnough(ordered()); step++) {
      const before = window.scrollY;
      jump(before + window.innerHeight * 1.5);
      await settle();
      grab();
      if (window.scrollY === before) break;   // reached the end of the list
    }
    if (window.scrollY !== startY) {
      jump(startY);
      await settle();   // let the scroll event pass before a menu opens
    }
    return ordered();
  }

  function markPreview() {
    for (const card of document.querySelectorAll('[data-testid="watch-video-card"]')) {
      card.classList.toggle('dst-next-pick', nextPreview.has(cardId(card)));
    }
  }

  async function onNextClick(btn) {
    if (nextRun) {
      nextRun.cancelled = true;
      return;
    }
    if (menu?.anchor === btn) return closeMenu();
    const language = lang();
    const minutes = nextMinutes;
    btn.disabled = true;
    let plan;
    try {
      const [cat, watchedList] = await Promise.all([DSTApi.catalog(language), DSTApi.watched(language)]);
      const durations = new Map(cat.videos.map((v) => [v._id, v.duration]));
      const ids = await readList((list) => DSTCore.pickNext(list, durations, watchedList, minutes).enough);
      plan = { ...DSTCore.pickNext(ids, durations, watchedList, minutes), watchedList };
    } catch (e) {
      toast(DST.errorText(e), { error: true });
      return;
    } finally {
      btn.disabled = false;
    }
    if (!plan.picked.length) {
      toast(DST.errorText(new Error('NO_MATCHES')), { error: true });
      return;
    }
    nextPreview = new Set(plan.picked.map((p) => p.id));
    markPreview();
    const found = `${DST.tn('docVideos', plan.picked.length)} · ${t('docMinutes', fmt(DSTCore.roundMinutes(plan.totalSec)))}`;
    const act = (format) => {
      closeMenu();
      runNext(format, plan, minutes);
    };
    const formats = formatList(act);
    openMenu(btn, [
      el('div', { class: 'dst-menu-head' }, [
        el('div', { class: 'dst-menu-title', text: t('nextMenuTitle', t('docMinutes', fmt(minutes))) }),
        el('div', { class: 'dst-menu-sub', text: found }),
        el('div', {
          class: 'dst-menu-sub' + (plan.enough ? '' : ' dst-error'),
          text: plan.enough ? t('nextFollowsFilters') : t('nextShort', t('docMinutes', fmt(DSTCore.roundMinutes(plan.totalSec)))),
        }),
      ]),
      menuItem(t('copyTranscript'), () => act('copy'), { iconName: 'copy' }),
      promptItem(act),
      menuItem(t('openTranscript'), () => act('open'), { iconName: 'open' }),
      exportToggle(formats),
      formats,
    ], {
      onClose: () => {
        nextPreview = new Set();
        markPreview();
      },
    });
  }

  async function runNext(format, plan, minutes) {
    nextRun = { cancelled: false };
    const isCancelled = () => nextRun?.cancelled;
    renderBrowseBar();
    toast(progressText(0, plan.picked.length));
    await run(format, () => DSTApi.buildDoc({
      lang: lang(),
      ids: plan.picked.map((p) => p.id),
      watchedList: plan.watchedList,
      kind: 'next',
      title: t('docTitleNext', [fmt(minutes), DST.fmtDate(new Date())]),
      onProgress: (done, total) => {
        if (done < total) toast(progressText(done, total));
      },
      isCancelled,
    }), { isCancelled });
    nextRun = null;
    renderBrowseBar();
  }

  // ---------- keep our UI in place as the app re-renders ----------

  let lastHref = location.href;
  let scheduled = false;

  function tick() {
    scheduled = false;
    if (location.href !== lastHref) {
      lastHref = location.href;
      closeMenu();
      if (pageKind() !== 'browse' && selectMode) exitSelect();
    }
    applyTheater();
    if (!lang()) return;
    const kind = pageKind();
    if (kind === 'watch') ensureWatchButton();
    if (kind === 'browse') {
      ensureBrowseBar();
      if (selectMode) decorateCards();
      if (nextPreview.size) markPreview();
    }
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(tick);
  }

  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  DSTWords.start();
  setInterval(tick, 1000);   // also catches navigation in background tabs, where rAF pauses
  tick();
})();
