// Content script for app.dreaming.com.
//  - Watch page: a "Transcript" button with Copy / Open / Export, and a theater mode toggle.
//  - Browse page: "Transcribe multiple videos" turns on a selection mode (like selecting photos
//    on a phone): tap cards to select them, then act on them from a bar at the bottom.
//  - Browse page: "Transcribe next [1 hr]" / "Vocab for next [1 hr]" take the next unwatched videos in the list as the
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
    words: '<path d="M4 7V5h10v2"/><path d="M9 5v12"/><path d="M7 17h4"/><path d="M14 13h6"/><path d="M14 17h6"/><path d="M14 9h6"/>',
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

  const VOCAB_FORMATS = ['vocab', 'vocabcsv'];

  function successText(format, doc) {
    if (format === 'vocab') return t('toastCopiedVocab', fmt(DSTCore.vocabSize(DST.vocabOf(doc))));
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
      doc = await DSTWords.annotate(await getDoc(), { force: VOCAB_FORMATS.includes(format) });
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
      if (format === 'vocab' && doc && e?.message !== 'NO_HISTORY') {
        toast(t('errCopyVocab'), { error: true });
        await DST.exportDoc(doc, 'vocabtxt').catch(() => {});
        return true;
      }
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

  function placeMenu() {
    if (!menu) return;
    const { node, anchor } = menu;
    const r = anchor.getBoundingClientRect();
    const h = node.offsetHeight;
    const w = node.offsetWidth;
    const below = r.bottom + 6;
    node.style.top = `${below + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : below}px`;
    node.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  }

  // Menus and word popovers. Call placeMenu() again if the content changes size later.
  function openMenu(anchor, children, { onClose, wide = false } = {}) {
    closeMenu();
    const node = el('div', { class: 'dst-menu' + (wide ? ' dst-menu-wide' : ''), role: wide ? 'dialog' : 'menu' }, children);
    document.body.append(node);
    menu = { node, anchor, onClose };
    placeMenu();
    anchor.setAttribute('aria-expanded', 'true');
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

  // ---------- new and rare words on the page ----------
  // All of it follows the popup's "Show new and rare words" switch.

  let vocabOn = DST.SETTINGS_DEFAULTS.vocab;
  DST.getSettings().then((s) => {
    vocabOn = s.vocab;
    schedule();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings) {
      const before = vocabOn;
      vocabOn = changes.settings.newValue?.vocab ?? DST.SETTINGS_DEFAULTS.vocab;
      if (before !== vocabOn) refreshVocabUi();
    }
    // the word history finished building: panels that said "build it first" can show words now
    if (Object.keys(changes).some((k) => k.startsWith('wordSync:') && changes[k].newValue?.state === 'done' && changes[k].oldValue?.state !== 'done')) refreshVocabUi();
  });
  const vocabItem = (act) => (vocabOn ? menuItem(t('copyVocab'), () => act('vocab'), { iconName: 'words' }) : '');

  // The doc of one video with its new/rare words (cached per video).
  const vocabDoc = (id) => videoDoc(id).then((doc) => DSTWords.annotate(doc, { force: true }));

  // Word chips, grouped as New and Rare. onPick(word) makes them buttons (jump to the moment).
  function vocabChips(vocab, onPick) {
    const group = (key, list, kind) => (list.length ? el('div', { class: 'dst-vocab-group' }, [
      el('div', { class: 'dst-vocab-label', text: `${t(key)} · ${fmt(list.length)}` }),
      el('div', { class: 'dst-chips' }, list.map((w) => {
        const title = `${DSTCore.mmss(w.start)} — ${w.sentence}${kind === 'rare' ? ` (${DST.tn('wordsHeardIn', w.heard)})` : ''}`;
        const label = [el('span', { text: w.word }), kind === 'rare' ? el('span', { class: 'dst-chip-count', text: fmt(w.heard) }) : ''];
        return onPick
          ? el('button', { class: `dst-chip dst-chip-${kind}`, type: 'button', title, onclick: () => onPick(w) }, label)
          : el('span', { class: `dst-chip dst-chip-${kind}`, title }, label);
      })),
    ]) : '');
    const groups = [group('vocabCopyNew', vocab.newWords, 'new'), group('vocabCopyRare', vocab.rareWords, 'rare')].filter(Boolean);
    return groups.length ? groups : [el('div', { class: 'dst-vocab-empty', text: t('wordsNone') })];
  }

  const vocabCounts = (vocab) => `${t('menuNewCount', fmt(vocab.newWords.length))} · ${t('menuRareCount', fmt(vocab.rareWords.length))}`;

  function copyVocabButton(id) {
    return el('button', { class: 'dst-btn dst-btn-small', type: 'button', onclick: () => run('vocab', () => videoDoc(id)) }, [icon('copy'), el('span', { text: t('copyVocab') })]);
  }

  // Watch page: a panel between the video and the comments. Click a word to hear it.
  function ensureVocabPanel() {
    const card = document.querySelector('.ds-video-section__card-video');
    const id = new URLSearchParams(location.search).get('id');
    const existing = document.querySelector('.dst-vocab-panel');
    if (!card || !id || !vocabOn) {
      existing?.remove();
      return;
    }
    if (existing && existing.dataset.id === id && existing.parentElement === card.parentElement) return;
    existing?.remove();
    const panel = el('section', { class: 'dst-vocab-panel', 'data-id': id });
    card.after(panel);
    renderVocabPanel(panel, id);
  }

  async function renderVocabPanel(panel, id) {
    const { vocabPanelOpen } = await DST.getSettings();
    const summary = el('span', { class: 'dst-vocab-summary', text: t('menuLoading') });
    const body = el('div', { class: 'dst-vocab-body', hidden: !vocabPanelOpen });
    const toggle = el('button', {
      class: 'dst-vocab-toggle', type: 'button', 'aria-expanded': String(vocabPanelOpen),
      onclick: () => {
        body.hidden = !body.hidden;
        toggle.setAttribute('aria-expanded', String(!body.hidden));
        DST.saveSettings({ vocabPanelOpen: !body.hidden });
      },
    }, [icon('words'), el('span', { class: 'dst-vocab-title', text: t('vocabPanelTitle') }), summary, icon('chevron')]);
    panel.replaceChildren(toggle, body);
    const lang = DSTCore.langFromPath(location.pathname);
    if (!(await DST.getWordHistory(lang))?.ids?.length) {
      summary.textContent = '';
      body.replaceChildren(el('div', { class: 'dst-vocab-empty', text: t('vocabNeedsHistory') }));
      return;
    }
    try {
      const v = (await vocabDoc(id)).videos[0];
      if (!v.vocab) {
        summary.textContent = t('docNoSubtitles');
        return;
      }
      summary.textContent = vocabCounts(v.vocab);
      const seek = (w) => {
        const video = document.querySelector('video');
        if (!video) return;
        video.currentTime = Math.max(0, w.start - 1);
        video.play?.().catch(() => {});
      };
      body.replaceChildren(
        ...vocabChips(DSTCore.mergeVocab([v]), seek),
        el('div', { class: 'dst-vocab-foot' }, [el('span', { text: t('vocabPanelHint') }), copyVocabButton(id)]),
      );
    } catch (e) {
      summary.textContent = DST.errorText(e);
    }
  }

  // Browse page: a small "words" button on each card opens that video's words next to it.
  function ensureCardWordButtons() {
    const show = vocabOn && !selectMode;
    for (const card of document.querySelectorAll('[data-testid="watch-video-card"]')) {
      const existing = card.querySelector('.dst-card-words');
      if (!show) {
        existing?.remove();
        continue;
      }
      const id = cardId(card);
      if (!id || (existing && existing.dataset.id === id)) continue;
      existing?.remove();   // the virtualized list reused this card for another video
      const options = card.querySelector('.ds-video-options');
      if (!options) continue;
      const btn = el('button', {
        class: 'dst-card-words', type: 'button', 'data-id': id, 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
        'aria-label': t('vocabPanelTitle'), title: t('vocabPanelTitle'),
      }, [icon('words')]);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (menu?.anchor === btn) closeMenu();
        else openCardWords(btn, card, id);
      });
      // Inside the options container: the title link's invisible ::after covers the whole card
      // (so a click anywhere opens the video); only that container is raised above it.
      options.prepend(btn);
    }
  }

  async function openCardWords(btn, card, id) {
    const sub = el('div', { class: 'dst-menu-sub', text: t('menuLoading') });
    const body = el('div', { class: 'dst-vocab-body' });
    const title = card.querySelector('[data-testid="video-card-title"]')?.textContent || '';
    openMenu(btn, [el('div', { class: 'dst-menu-head' }, [el('div', { class: 'dst-menu-title', text: title }), sub]), body], { wide: true });
    const mine = menu;
    const lang = DSTCore.langFromPath(location.pathname);
    if (!(await DST.getWordHistory(lang))?.ids?.length) {
      sub.textContent = t('vocabNeedsHistory');
      placeMenu();
      return;
    }
    try {
      const v = (await vocabDoc(id)).videos[0];
      if (menu !== mine) return;   // closed while loading
      if (!v.vocab) {
        sub.textContent = t('docNoSubtitles');
      } else {
        sub.textContent = vocabCounts(v.vocab);
        body.replaceChildren(...vocabChips(DSTCore.mergeVocab([v])), el('div', { class: 'dst-vocab-foot' }, [copyVocabButton(id)]));
      }
    } catch (e) {
      if (menu !== mine) return;
      sub.textContent = DST.errorText(e);
      sub.classList.add('dst-error');
    }
    placeMenu();
  }

  function refreshVocabUi() {
    document.querySelector('.dst-vocab-panel')?.remove();
    renderBrowseBar();
    schedule();
  }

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
      vocabItem(act),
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
    // Stay put anywhere next to the toolbar: insisting on "right after it" would fight forever
    // with anything else (another extension) that also inserts there.
    if (existing && existing.parentElement === toolbar.parentElement) return;
    existing?.remove();
    toolbar.after(el('div', { class: 'dst-browse-bar' }, [
      durationControl('transcript'),
      durationControl('vocab'),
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
    for (const control of bar.querySelectorAll('.dst-dur')) paintDuration(control);
  }

  // ---------- "Transcribe next [1 hr]" / "Vocab for next [1 hr]" ----------
  // A pill with a text field for the length of time. The words around the field come from one
  // translated string ("Transcribe next $1"), split at $1, so any word order works. The words and
  // the ▾ open the menu; Enter in the field does too. Each control remembers its last value.

  const DURATION = {
    transcript: { setting: 'nextMinutes', label: 'nextButton', iconName: 'doc' },
    vocab: { setting: 'vocabMinutes', label: 'vocabButton', iconName: 'words' },
  };
  const durationMinutes = { transcript: DST.SETTINGS_DEFAULTS.nextMinutes, vocab: DST.SETTINGS_DEFAULTS.vocabMinutes };
  DST.getSettings().then((s) => {
    durationMinutes.transcript = s.nextMinutes;
    durationMinutes.vocab = s.vocabMinutes;
    document.querySelectorAll('.dst-dur').forEach((c) => {
      c.querySelector('input').value = durationText(c.dataset.mode);
      c.fit();
    });
  });
  const durationText = (mode) => DSTCore.formatDuration(durationMinutes[mode], t, fmt);

  function durationControl(mode) {
    const { label, iconName } = DURATION[mode];
    const [before, after = ''] = t(label, '\u0001').split('\u0001');
    const open = (e) => {
      e.stopPropagation();
      onNextClick(control.querySelector('.dst-dur-act'), mode);
    };
    const input = el('input', {
      class: 'dst-dur-input', type: 'text', inputmode: 'text', autocomplete: 'off', spellcheck: 'false',
      value: durationText(mode), 'aria-label': t('durationLabel'), title: t('durationHint'),
    });
    const fit = () => { input.style.width = `${Math.max(6, input.value.length + 2)}ch`; };
    const commit = () => {
      const minutes = DSTCore.parseDuration(input.value);
      input.toggleAttribute('aria-invalid', minutes == null);
      if (minutes == null) return null;
      durationMinutes[mode] = minutes;
      input.value = durationText(mode);
      fit();
      DST.saveSettings({ [DURATION[mode].setting]: minutes });
      return minutes;
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();   // keep the site's keyboard shortcuts out of the field
      if (e.key === 'Enter' && commit() != null) open(e);
    });
    input.addEventListener('input', () => {
      input.removeAttribute('aria-invalid');
      fit();
    });
    input.addEventListener('change', commit);
    input.addEventListener('click', (e) => e.stopPropagation());
    const control = el('div', { class: `dst-dur dst-dur-${mode}`, 'data-mode': mode }, [
      el('button', { class: 'dst-dur-act', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: open },
        [icon(iconName), el('span', { class: 'dst-dur-before', text: before.trim() })]),
      input,
      after.trim() ? el('button', { class: 'dst-dur-after', type: 'button', tabindex: '-1', onclick: open, text: after.trim() }) : '',
      el('button', { class: 'dst-dur-more', type: 'button', tabindex: '-1', 'aria-hidden': 'true', onclick: open }, [icon('chevron')]),
    ]);
    control.commit = commit;
    control.fit = fit;
    fit();
    return control;
  }

  // While one control runs it shows Cancel; the other waits.
  function paintDuration(control) {
    const mode = control.dataset.mode;
    const active = nextRun?.mode === mode;
    control.hidden = selectMode || (mode === 'vocab' && !vocabOn);
    control.classList.toggle('dst-dur-running', active);
    control.querySelectorAll('button, input').forEach((n) => { n.disabled = !!nextRun && !active; });
    const act = control.querySelector('.dst-dur-act');
    const before = t(DURATION[mode].label, '\u0001').split('\u0001')[0].trim();
    act.replaceChildren(...(active ? [icon('close'), el('span', { text: t('cancel') })] : [icon(DURATION[mode].iconName), el('span', { class: 'dst-dur-before', text: before })]));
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

  let nextRun = null;            // { cancelled } while a "next" export runs
  let nextPreview = new Set();   // ids outlined on the page while the menu is open
  DST.getSettings().then((s) => {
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

  // mode: 'transcript' (Transcribe next) or 'vocab' (Vocab for next).
  async function onNextClick(btn, mode = 'transcript') {
    if (nextRun) {
      nextRun.cancelled = true;
      return;
    }
    if (menu?.anchor === btn) return closeMenu();
    const language = lang();
    const control = btn.closest('.dst-dur');
    const minutes = control?.commit();
    if (minutes == null) {
      toast(t('errDuration'), { error: true });
      control?.querySelector('input').focus();
      return;
    }
    if (mode === 'vocab' && !(await DST.getWordHistory(language))?.ids?.length) {
      toast(t('vocabNeedsHistory'), { error: true });
      return;
    }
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
      runNext(format, plan, minutes, mode);
    };
    const formats = formatList(act);
    const items = mode === 'vocab'
      ? [
        menuItem(t('copyVocab'), () => act('vocab'), { iconName: 'copy' }),
        menuItem(t('downloadVocabCsv'), () => act('vocabcsv'), { iconName: 'download', hint: '.csv' }),
      ]
      : [
        menuItem(t('copyTranscript'), () => act('copy'), { iconName: 'copy' }),
        promptItem(act),
        menuItem(t('openTranscript'), () => act('open'), { iconName: 'open' }),
        exportToggle(formats),
        formats,
      ];
    openMenu(btn, [
      el('div', { class: 'dst-menu-head' }, [
        el('div', { class: 'dst-menu-title', text: t(mode === 'vocab' ? 'vocabMenuTitle' : 'nextMenuTitle', DSTCore.formatDuration(minutes, t, fmt)) }),
        el('div', { class: 'dst-menu-sub', text: found }),
        el('div', {
          class: 'dst-menu-sub' + (plan.enough ? '' : ' dst-error'),
          text: plan.enough ? t('nextFollowsFilters') : t('nextShort', t('docMinutes', fmt(DSTCore.roundMinutes(plan.totalSec)))),
        }),
      ]),
      ...items,
    ], {
      onClose: () => {
        nextPreview = new Set();
        markPreview();
      },
    });
  }

  async function runNext(format, plan, minutes, mode) {
    nextRun = { cancelled: false, mode };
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
    if (kind === 'watch') {
      ensureWatchButton();
      ensureVocabPanel();
    } else document.querySelector('.dst-vocab-panel')?.remove();
    if (kind === 'browse') {
      ensureBrowseBar();
      ensureCardWordButtons();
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
