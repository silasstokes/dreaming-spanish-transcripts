// Toolbar popup: where to find "Transcribe next N min", the settings, and the export history.

(async () => {
  const { t, fmt } = DST;
  const $ = (id) => document.getElementById(id);
  const STILL_GAPS = [15, 30, 60, 120];   // seconds

  document.documentElement.lang = chrome.i18n.getUILanguage();
  document.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n); });
  document.querySelectorAll('[data-i18n-label]').forEach((n) => n.setAttribute('aria-label', t(n.dataset.i18nLabel)));

  const show = (view) => {
    for (const v of ['main', 'history']) $('view-' + v).hidden = v !== view;
    $('foot').hidden = view !== 'main';
  };

  // ---------- go to the browse page ----------

  // Uses the open Dreaming tab if there is one (keeping its language), otherwise opens one.
  $('go-browse').addEventListener('click', async () => {
    const tabs = await chrome.tabs.query({ url: DSTCore.ORIGIN + '/*' });
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs.find((x) => x.id === active?.id) || tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
    if (!tab) {
      await chrome.tabs.create({ url: DSTCore.ORIGIN + '/spanish/browse' });
      return window.close();
    }
    const url = new URL(tab.url);
    const langPath = DSTCore.LANGUAGE_PATHS[DSTCore.langFromPath(url.pathname)] || 'spanish';
    const onBrowse = /\/browse\/?$/.test(url.pathname);
    await chrome.tabs.update(tab.id, { active: true, ...(onBrowse ? {} : { url: `${DSTCore.ORIGIN}/${langPath}/browse` }) });
    await chrome.windows.update(tab.windowId, { focused: true });
    window.close();
  });

  let settings = await DST.getSettings();

  // ---------- the Dreaming tab's language ----------

  async function dreamingTabs() {
    const tabs = await chrome.tabs.query({ url: DSTCore.ORIGIN + '/*' });
    return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  }
  const [recentTab] = await dreamingTabs();
  const lang = (recentTab?.url && DSTCore.langFromPath(new URL(recentTab.url).pathname)) || 'es';

  // ---------- new and rare words: the word history ----------
  // The sync itself runs in a Dreaming tab (words.js). The popup only changes its status in storage.

  const SEC_PER_VIDEO = 2.5;   // one request every 2 s, plus the request itself
  const STUCK_MS = 10000;      // "queued" this long means no Dreaming tab is running the sync
  let stuckTab = null;
  $('words-title').textContent = t('wordsTitle', t('lang_' + lang));

  function chips(container, values, label, isOn, onPick) {
    container.replaceChildren(...values.map((value) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = label(value);
      b.setAttribute('aria-pressed', String(isOn(value)));
      b.addEventListener('click', () => onPick(value));
      return b;
    }));
  }

  async function renderWords() {
    const st = await DST.getWordStatus(lang);
    const state = st?.state || 'none';
    const done = st?.done || 0;
    const total = st?.total || 0;
    const left = Math.max(1, Math.ceil(((total - done) * SEC_PER_VIDEO) / 60));
    let text;
    let error = false;
    if (state === 'none') text = t('wordsNotBuilt');
    else if (state === 'queued') {
      // A tab opened before the extension was installed or updated runs no (or old) code and
      // never picks the sync up. After a few seconds, say so and offer to reload it.
      const [tab] = await dreamingTabs();
      if (!tab) text = t('wordsNeedsTab');
      else if (Date.now() - (st.queuedAt || 0) > STUCK_MS) {
        text = t('wordsStuck');
        error = true;
        stuckTab = tab;
      } else {
        text = t('wordsStarting');
        setTimeout(renderWords, STUCK_MS + 500);
      }
    }
    else if (state === 'running') text = total ? t('wordsRunning', [fmt(done), fmt(total), fmt(left)]) : t('wordsStarting');
    else if (state === 'paused' && st.error === 'NOT_LOGGED_IN') { text = t('wordsNeedsLogin'); error = true; }
    else if (state === 'paused') text = t('wordsPaused', [fmt(done), fmt(total)]);
    else if (state === 'waiting') { text = t('wordsWaiting', DST.fmtDate(st.retryAt, { timeStyle: 'short' })); error = true; }
    else text = t('wordsDone', [fmt(done), DST.fmtDate(st.updatedAt || st.checkedAt, { dateStyle: 'medium' })]);
    $('words-status').textContent = text;
    $('words-status').classList.toggle('error', error);
    const busy = state === 'queued' || state === 'running';
    $('words-bar').hidden = !(busy || state === 'paused') || !total;
    $('words-fill').style.width = `${total ? Math.round((100 * done) / total) : 0}%`;
    if (state !== 'queued') stuckTab = null;
    $('words-btn').textContent = stuckTab ? t('wordsReloadTab')
      : t({ none: 'wordsBuild', done: 'wordsUpdate' }[state] || (busy ? 'wordsPause' : 'wordsResume'));
    $('words-options').hidden = state === 'none';
    $('vocab').checked = settings.vocab;
    chips($('rare'), [2, 3, 5, 10], (n) => fmt(n), (n) => settings.rareBelow === n, async (n) => {
      settings = await DST.saveSettings({ rareBelow: n });
      renderWords();
    });
  }

  $('words-btn').addEventListener('click', async () => {
    if (stuckTab) {
      await DST.setWordStatus(lang, { queuedAt: Date.now() });   // give the reloaded tab a fresh 10 s
      await chrome.tabs.reload(stuckTab.id);
      return;
    }
    const st = await DST.getWordStatus(lang);
    const busy = st?.state === 'queued' || st?.state === 'running';
    await DST.setWordStatus(lang, busy ? { state: 'paused' } : { state: 'queued', error: null, owner: null, queuedAt: Date.now() });
  });
  $('vocab').addEventListener('change', async () => {
    settings = await DST.saveSettings({ vocab: $('vocab').checked });
  });
  $('words-delete').addEventListener('click', async () => {
    if (!confirm(t('wordsDeleteConfirm'))) return;
    await DST.deleteWordHistory(lang);
    renderWords();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes['wordSync:' + lang]) renderWords();
  });

  // ---------- settings ----------


  function gapLabel(sec) {
    return sec < 60 ? t('docSeconds', fmt(sec)) : t('docMinutes', fmt(sec / 60));
  }

  function renderSettings() {
    $('stills').checked = settings.stills;
    $('theater').checked = settings.theater;
    $('gap-box').hidden = !settings.stills;
    $('gap').replaceChildren(...STILL_GAPS.map((sec) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = gapLabel(sec);
      b.setAttribute('aria-pressed', String(settings.stillGap === sec));
      b.addEventListener('click', async () => {
        settings = await DST.saveSettings({ stillGap: sec });
        renderSettings();
      });
      return b;
    }));
  }

  $('theater').addEventListener('change', async () => {
    settings = await DST.saveSettings({ theater: $('theater').checked });
  });

  // ---------- copy with a prompt ----------

  function renderPrompt() {
    $('prompt-copy').checked = settings.promptCopy;
    $('prompt-box').hidden = !settings.promptCopy;
    const ids = [...DSTCore.PROMPT_PRESETS, 'custom'];
    $('prompt-id').replaceChildren(...ids.map((id) => {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = t('promptName_' + id);
      o.selected = id === settings.promptId;
      return o;
    }));
    if (document.activeElement !== $('prompt-text')) $('prompt-text').value = DST.promptText(settings, lang);
  }

  $('prompt-copy').addEventListener('change', async () => {
    settings = await DST.saveSettings({ promptCopy: $('prompt-copy').checked });
    renderPrompt();
  });
  $('prompt-id').addEventListener('change', async () => {
    settings = await DST.saveSettings({ promptId: $('prompt-id').value });
    renderPrompt();
  });
  // Editing a built-in prompt turns it into your own ("Custom").
  let typing;
  $('prompt-text').addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(async () => {
      settings = await DST.saveSettings({ promptId: 'custom', customPrompt: $('prompt-text').value });
      $('prompt-id').value = 'custom';
    }, 300);
  });

  $('stills').addEventListener('change', async () => {
    settings = await DST.saveSettings({ stills: $('stills').checked });
    renderSettings();
  });

  // ---------- history ----------

  const formatLabel = (f) => t({ vocab: 'historyVocab', vocabtxt: 'historyVocab', vocabcsv: 'historyVocabCsv', prompt: 'historyCopiedPrompt', copy: 'historyCopied', open: 'historyOpened', pdf: 'formatPdf', html: 'formatHtml', txt: 'formatTxt', md: 'formatMd' }[f] || f);
  const whenLabel = (iso) => DST.fmtDate(iso, { dateStyle: 'medium', timeStyle: 'short' });

  async function renderFooter() {
    const [last] = await DST.getHistory();
    $('last-export').textContent = last ? t('popupLastExport', whenLabel(last.at)) : '';
  }

  async function renderHistory() {
    const rows = await DST.getHistory();
    $('history-empty').hidden = rows.length > 0;
    $('history-csv').disabled = !rows.length;
    $('history-clear').hidden = !rows.length;
    $('history-list').replaceChildren(...rows.map((r) => {
      const li = document.createElement('li');
      const top = document.createElement('div');
      top.className = 'row-top';
      const title = document.createElement('span');
      title.className = 'row-title';
      title.textContent = r.title;
      const when = document.createElement('span');
      when.className = 'row-when';
      when.textContent = whenLabel(r.at);
      top.append(title, when);
      const detail = document.createElement('div');
      detail.className = 'row-detail';
      detail.textContent = [
        DST.tn('docVideos', r.videos), t('docMinutes', fmt(r.minutes)), DST.tn('docWords', r.words), formatLabel(r.format),
      ].join(' · ');
      li.append(top, detail);
      return li;
    }));
  }

  $('history-open').addEventListener('click', async () => {
    await renderHistory();
    show('history');
  });
  $('history-back').addEventListener('click', () => show('main'));
  $('history-csv').addEventListener('click', async () => {
    DST.download(DSTCore.historyToCsv(await DST.getHistory()), 'text/csv', 'transcript-export-history.csv');
  });
  $('history-clear').addEventListener('click', async () => {
    if (!confirm(t('historyClearConfirm'))) return;
    await chrome.storage.local.set({ history: [] });
    await renderHistory();
    await renderFooter();
  });

  renderSettings();
  renderPrompt();
  renderWords();
  renderFooter();
  show('main');
})();
