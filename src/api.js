// Dreaming API client. Runs in the content script, inside the user's Dreaming tab.
//
// Why here: the request is same-origin, the login token never leaves the tab, and the content
// script's isolated world has its own fetch. The site's own fetch wrapper (which logs the user
// out on any 401) never sees these requests.
//
// Politeness: per-video requests go out one at a time, at least 300 ms apart.

const DSTApi = (() => {
  const SPACING_MS = 300;
  const catalogs = {};
  let queue = Promise.resolve();
  let lastVideoAt = 0;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function token() {
    const raw = localStorage.getItem('token');
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);   // some builds store it JSON-quoted
      if (typeof parsed === 'string') return parsed;
    } catch { /* plain string */ }
    return raw;
  }

  async function get(path, { auth = false } = {}) {
    const headers = {};
    if (auth) {
      const tok = token();
      if (!tok) throw new Error('NOT_LOGGED_IN');
      headers.Authorization = 'Bearer ' + tok;
    }
    let res;
    try {
      res = await fetch(location.origin + path, { headers, credentials: 'omit' });
    } catch {
      throw new Error('NETWORK');
    }
    if (res.status === 401 || res.status === 403) throw new Error('NOT_LOGGED_IN');
    if (!res.ok) throw new Error('HTTP_' + res.status);
    return res.json();
  }

  // Public catalog for a language ('es', 'fr'); cached for the life of the tab.
  function catalog(lang) {
    if (!catalogs[lang]) {
      catalogs[lang] = get(`/videos/prod/${lang}.json`).catch((e) => {
        delete catalogs[lang];
        throw e;
      });
    }
    return catalogs[lang];
  }

  // The user's watch history. Kept for a minute so opening several word panels doesn't refetch it.
  const watchedCache = {};
  async function watched(lang, { fresh = false } = {}) {
    const hit = watchedCache[lang];
    if (!fresh && hit && Date.now() - hit.at < 60000) return hit.list;
    const list = (await get(`/api/watchedVideo?language=${encodeURIComponent(lang)}`, { auth: true })).watchedVideos || [];
    watchedCache[lang] = { at: Date.now(), list };
    return list;
  }

  // One video with its subtitles. Calls are queued: one at a time, SPACING_MS apart.
  function video(id) {
    const run = queue.then(async () => {
      const wait = lastVideoAt + SPACING_MS - Date.now();
      if (wait > 0) await sleep(wait);
      try {
        return (await get('/api/video?id=' + encodeURIComponent(id), { auth: true })).video;
      } finally {
        lastVideoAt = Date.now();
      }
    });
    queue = run.catch(() => {});
    return run;
  }

  // Builds a transcript document for these video ids, in order.
  // onProgress(done, total) is called before each video is fetched.
  // watchedList can be passed in when the caller already fetched it.
  async function buildDoc({ lang, ids, kind, title, onProgress, isCancelled, watchedList: known }) {
    const [cat, watchedList] = await Promise.all([catalog(lang), known || watched(lang)]);
    const byId = new Map(cat.videos.map((v) => [v._id, v]));
    const guideCountry = Object.fromEntries((cat.guides || []).map((g) => [g.name, g.country]));
    const positions = new Map(watchedList.map((w) => [w.videoId, w.watchPosition || 0]));
    const videos = [];
    for (const [i, id] of ids.entries()) {
      if (isCancelled?.()) throw new Error('CANCELLED');
      onProgress?.(i, ids.length);
      const fullVideo = await video(id);
      videos.push(DSTCore.buildVideo({
        catalogVideo: byId.get(id), fullVideo, startAt: positions.get(id), guideCountry, lang,
      }));
    }
    onProgress?.(ids.length, ids.length);
    return DSTCore.makeDoc({ lang, kind, title: title ?? videos[0]?.title ?? '', videos });
  }

  const loggedIn = () => !!token();

  return { catalog, watched, video, buildDoc, loggedIn };
})();
