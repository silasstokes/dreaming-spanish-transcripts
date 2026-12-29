// Helpers shared by the content script and the extension's own pages (popup, transcript page).

const DST = (() => {
  // Translated UI text. Falls back to the key so a missing string is visible, not blank.
  function t(key, subs) {
    const args = subs == null ? undefined : [].concat(subs).map(String);
    return chrome.i18n.getMessage(key, args) || key;
  }

  const uiLocale = chrome.i18n.getUILanguage();
  const fmt = (n) => Number(n).toLocaleString(uiLocale);
  const fmtDate = (d, opts = { dateStyle: 'medium' }) => new Intl.DateTimeFormat(uiLocale, opts).format(new Date(d));
  const tn = (key, n) => DSTCore.count(t, fmt, key, n);   // "1 video" / "3 videos"

  // ---------- settings (chosen in the toolbar popup) ----------

  const SETTINGS_DEFAULTS = {
    stills: false, stillGap: 30, nextMinutes: 60, theater: false, vocab: true, rareBelow: 3,
    promptCopy: false, promptId: 'quiz', customPrompt: '', vocabPanelOpen: true, vocabMinutes: 60,
  };
  const STILL_FORMATS = ['open', 'pdf', 'html'];   // formats that can show pictures

  async function getSettings() {
    const { settings = {} } = await chrome.storage.local.get('settings');
    return { ...SETTINGS_DEFAULTS, ...settings };
  }

  // The prompt for "Copy transcript with prompt": a built-in one in the UI language, naming the
  // video's language, or the user's own text.
  function promptText(settings, lang) {
    if (settings.promptId === 'custom') return settings.customPrompt || '';
    const id = DSTCore.PROMPT_PRESETS.includes(settings.promptId) ? settings.promptId : DSTCore.PROMPT_PRESETS[0];
    return t('prompt_' + id, t('langIn_' + lang));
  }

  async function saveSettings(patch) {
    const next = { ...(await getSettings()), ...patch };
    await chrome.storage.local.set({ settings: next });
    return next;
  }

  // ---------- word history (new and rare words; built by words.js) ----------
  // words:<lang>    { counts: { word: watched videos it was heard in }, ids: [counted video ids] }
  // wordSync:<lang> { state: 'queued'|'running'|'paused'|'waiting'|'done', done, total, heartbeat,
  //                   owner, error, retryAt, checkedAt, updatedAt }

  async function getWordHistory(lang) {
    return (await chrome.storage.local.get('words:' + lang))['words:' + lang] || null;
  }

  async function saveWordHistory(lang, history) {
    await chrome.storage.local.set({ ['words:' + lang]: history });
  }

  async function getWordStatus(lang) {
    return (await chrome.storage.local.get('wordSync:' + lang))['wordSync:' + lang] || null;
  }

  async function setWordStatus(lang, patch) {
    const next = { ...(await getWordStatus(lang)), ...patch };
    await chrome.storage.local.set({ ['wordSync:' + lang]: next });
    return next;
  }

  async function deleteWordHistory(lang) {
    await chrome.storage.local.remove(['words:' + lang, 'wordSync:' + lang]);
  }

  // ---------- export history (what was exported, never the transcript text) ----------

  const HISTORY_KEY = 'history';
  const HISTORY_LIMIT = 500;

  async function addHistory(doc, format) {
    const { [HISTORY_KEY]: history = [] } = await chrome.storage.local.get(HISTORY_KEY);
    history.unshift(DSTCore.historyEntry(doc, format));
    await chrome.storage.local.set({ [HISTORY_KEY]: history.slice(0, HISTORY_LIMIT) });
  }

  async function getHistory() {
    const { [HISTORY_KEY]: history = [] } = await chrome.storage.local.get(HISTORY_KEY);
    return history;
  }

  // ---------- handing a transcript to the transcript page ----------

  const JOBS_KEY = 'jobs';
  const JOBS_KEPT = 5;   // keep the last few so a reload of the transcript tab still works

  async function saveJob(doc) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const { [JOBS_KEY]: jobs = [] } = await chrome.storage.local.get(JOBS_KEY);
    const keep = [id, ...jobs].slice(0, JOBS_KEPT);
    const drop = jobs.filter((j) => !keep.includes(j)).map((j) => 'job:' + j);
    await chrome.storage.local.set({ ['job:' + id]: doc, [JOBS_KEY]: keep });
    if (drop.length) await chrome.storage.local.remove(drop);
    return id;
  }

  async function loadJob(id) {
    const key = 'job:' + id;
    return (await chrome.storage.local.get(key))[key] || null;
  }

  // Opens the transcript page in a new tab; `print` opens the print dialog (Save as PDF).
  async function openTranscript(doc, { print = false } = {}) {
    const job = await saveJob(doc);
    await chrome.runtime.sendMessage({ type: 'OPEN_TRANSCRIPT', job, print });
  }

  // ---------- exports ----------

  function download(text, mime, filename) {
    const url = URL.createObjectURL(new Blob([text], { type: mime + ';charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: filename, style: 'display:none' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // The merged new/rare words of a doc; NO_HISTORY when there is no word history to compare with.
  function vocabOf(doc) {
    if (!doc.videos.some((v) => v.vocab)) throw new Error('NO_HISTORY');
    return DSTCore.mergeVocab(doc.videos);
  }

  // format: 'copy' | 'prompt' | 'open' | 'pdf' | 'html' | 'txt' | 'md' | 'vocab' | 'vocabtxt' | 'vocabcsv'.
  // Records the export in history.
  async function exportDoc(doc, format) {
    switch (format) {
      case 'copy':
        await navigator.clipboard.writeText(DSTCore.toPlainText(doc, t, fmt));
        break;
      case 'prompt':
        await navigator.clipboard.writeText(DSTCore.withPrompt(promptText(await getSettings(), doc.lang), DSTCore.toPlainText(doc, t, fmt)));
        break;
      case 'open':
      case 'pdf':
        await openTranscript(doc, { print: format === 'pdf' });
        break;
      case 'vocab':
        await navigator.clipboard.writeText(DSTCore.vocabText(vocabOf(doc), t));
        break;
      case 'vocabtxt':   // fallback when the clipboard isn't available
        download(DSTCore.vocabText(vocabOf(doc), t), 'text/plain', 'vocab-' + DSTCore.fileName(doc, 'txt'));
        break;
      case 'vocabcsv':
        download(DSTCore.vocabCsv(doc, vocabOf(doc)), 'text/csv', 'vocab-' + DSTCore.fileName(doc, 'csv'));
        break;
      case 'html':
        download(DSTCore.renderDocument(doc, t, fmt), 'text/html', DSTCore.fileName(doc, 'html'));
        break;
      case 'txt':
        download(DSTCore.toPlainText(doc, t, fmt), 'text/plain', DSTCore.fileName(doc, 'txt'));
        break;
      case 'md':
        download(DSTCore.toMarkdown(doc, t, fmt), 'text/markdown', DSTCore.fileName(doc, 'md'));
        break;
      default:
        throw new Error('Unknown format ' + format);
    }
    await addHistory(doc, format);
  }

  // Error codes thrown by DSTApi -> a sentence for the user.
  function errorText(e) {
    const code = String(e?.message || e);
    if (code === 'NOT_LOGGED_IN') return t('errNotLoggedIn');
    if (code === 'NETWORK') return t('errNetwork');
    if (code === 'NO_MATCHES') return t('errNoMatches');
    if (code === 'COPY_FAILED') return t('errCopyFailed');
    if (code === 'NO_HISTORY') return t('vocabNeedsHistory');
    return t('errGeneric', code);
  }

  return {
    t, tn, fmt, fmtDate, SETTINGS_DEFAULTS, STILL_FORMATS, getSettings, saveSettings, promptText,
    getWordHistory, saveWordHistory, getWordStatus, setWordStatus, deleteWordHistory, addHistory, getHistory, saveJob, loadJob, openTranscript, download, exportDoc, vocabOf, errorText,
  };
})();
