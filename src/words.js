// Word history: for each language, how many of the user's watched videos contain each word.
// Used to mark "new" words (never heard in a watched video) and "rare" ones (heard in a few).
//
// Built by a slow background sync in a Dreaming tab (the token lives there):
//  - each watched video's subtitles are fetched once, ever; only word counts are kept
//  - one request every GAP_MS, so Dreaming's servers barely notice
//  - on a server error the sync waits RETRY_MS, then continues where it stopped
//  - once built, it checks for newly watched videos at most every RECHECK_MS
// The popup starts and pauses it by writing the status in storage; with several Dreaming tabs
// open, a heartbeat makes sure only one of them runs the sync.

const DSTWords = (() => {
  const GAP_MS = 2000;
  const STALE_MS = 15000;
  const RETRY_MS = 10 * 60 * 1000;
  const RECHECK_MS = 60 * 60 * 1000;
  const SAVE_EVERY = 10;
  const me = Math.random().toString(36).slice(2);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // New/rare lists on every video of `doc` (in place), when a history exists and either the
  // setting is on or `force` (the vocab features themselves) asks for it.
  async function annotate(doc, { force = false } = {}) {
    const settings = await DST.getSettings();
    const history = settings.vocab || force ? await DST.getWordHistory(doc.lang) : null;
    for (const v of doc.videos) {
      v.vocab = history?.ids?.length && v.paragraphs.length ? DSTCore.analyzeVideo(v, history, settings.rareBelow) : null;
    }
    return doc;
  }

  // ---------- the sync ----------

  let running = false;

  function claimable(status, now) {
    if (!status) return false;
    switch (status.state) {
      case 'queued': return true;
      case 'running': return now - (status.heartbeat || 0) > STALE_MS;   // its tab went away
      case 'waiting': return now >= (status.retryAt || 0);
      case 'done': return now - (status.checkedAt || 0) > RECHECK_MS;
      default: return false;   // paused, or never built
    }
  }

  // Called on load, on a timer and when the status changes. Runs at most one sync per tab.
  async function maybeRun() {
    if (running || !DSTApi.loggedIn()) return;
    running = true;
    try {
      for (const lang of Object.values(DSTCore.LANGUAGES)) {
        if (!claimable(await DST.getWordStatus(lang), Date.now())) continue;
        await DST.setWordStatus(lang, { state: 'running', owner: me, heartbeat: Date.now(), error: null });
        await sleep(300 + Math.random() * 400);
        if ((await DST.getWordStatus(lang))?.owner !== me) continue;   // another tab claimed it first
        await sync(lang);
        return;
      }
    } finally {
      running = false;
    }
  }

  async function sync(lang) {
    const history = (await DST.getWordHistory(lang)) || { counts: {}, ids: [] };
    const counted = new Set(history.ids);
    let unsaved = 0;
    const save = async () => {
      if (!unsaved) return;
      await DST.saveWordHistory(lang, history);
      unsaved = 0;
    };

    let watchedList;
    try {
      watchedList = await DSTApi.watched(lang, { fresh: true });
    } catch (e) {
      return fail(lang, e);
    }
    const todo = watchedList.filter((w) => w.watched && !counted.has(w.videoId)).map((w) => w.videoId);
    const total = counted.size + todo.length;
    await DST.setWordStatus(lang, { done: counted.size, total, heartbeat: Date.now() });

    for (const id of todo) {
      const status = await DST.getWordStatus(lang);
      if (status?.owner !== me || status.state !== 'running') {   // paused in the popup, or deleted
        if (status) await save();
        return;
      }
      let video;
      try {
        video = await DSTApi.video(id);
      } catch (e) {
        if (!/^HTTP_4\d\d$/.test(e.message) || e.message === 'HTTP_429') {
          await save();
          return fail(lang, e);
        }
        video = null;   // this video is gone or private: count it as having no words
      }
      const paragraphs = DSTCore.toParagraphs(DSTCore.parseVtt(video?.subtitles));
      for (const word of DSTCore.videoWords(paragraphs)) history.counts[word] = (history.counts[word] || 0) + 1;
      history.ids.push(id);
      counted.add(id);
      if (++unsaved >= SAVE_EVERY) await save();
      await DST.setWordStatus(lang, { done: counted.size, total, heartbeat: Date.now() });
      await sleep(GAP_MS);
    }
    await save();
    const now = Date.now();
    await DST.setWordStatus(lang, {
      state: 'done', done: counted.size, total, checkedAt: now, heartbeat: now, ...(todo.length ? { updatedAt: now } : {}),
    });
  }

  function fail(lang, e) {
    const error = String(e?.message || e);
    if (error === 'NOT_LOGGED_IN') return DST.setWordStatus(lang, { state: 'paused', error });
    return DST.setWordStatus(lang, { state: 'waiting', error, retryAt: Date.now() + RETRY_MS });
  }

  function start() {
    maybeRun();
    setInterval(maybeRun, 30000);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && Object.keys(changes).some((k) => k.startsWith('wordSync:'))) maybeRun();
    });
  }

  return { annotate, start, claimable };
})();
