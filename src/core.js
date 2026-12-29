// Transcripts for Dreaming: pure logic shared by the content script, popup and transcript page.
// No DOM access and no chrome.* calls, so tests can load it in Node.
// Text that users see comes in through `t(key, substitutions)`, the extension's i18n lookup.

const DSTCore = (() => {
  // Dreaming's URL segment -> catalog language code. Add a row when Dreaming adds a language.
  const LANGUAGES = { spanish: 'es', french: 'fr' };
  const LANGUAGE_PATHS = Object.fromEntries(Object.entries(LANGUAGES).map(([path, code]) => [code, path]));
  const LEVELS = ['superbeginner', 'beginner', 'intermediate', 'advanced'];
  const ORIGIN = 'https://app.dreaming.com';

  function langFromPath(pathname) {
    return LANGUAGES[(pathname.split('/')[1] || '').toLowerCase()] || null;
  }

  // ---------- subtitles -> paragraphs ----------

  // "01:02.500" or "1:01:02.500" (plus optional cue settings) -> seconds
  function toSeconds(stamp) {
    const parts = stamp.trim().split(/\s+/)[0].split(':').map(Number);
    return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
  }

  function mmss(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function parseVtt(vtt) {
    return String(vtt || '').replace(/\r/g, '').split(/\n{2,}/).flatMap((block) => {
      const lines = block.split('\n');
      const i = lines.findIndex((l) => l.includes('-->'));
      if (i < 0) return [];
      const [start, end] = lines[i].split('-->').map(toSeconds);
      const text = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      return text ? [{ start, end, text }] : [];
    });
  }

  // A new paragraph starts after a pause longer than gapSec, or once a paragraph is longer
  // than maxChars and the previous cue ended a sentence.
  function toParagraphs(cues, gapSec = 2, maxChars = 350) {
    const out = [];
    let current = null;
    let length = 0;
    cues.forEach((cue, i) => {
      const gap = i ? cue.start - cues[i - 1].end : Infinity;
      const sentenceEnded = i > 0 && /[.!?…]["»”']?$/.test(cues[i - 1].text);
      if (!current || gap > gapSec || (length > maxChars && sentenceEnded)) {
        current = { start: cue.start, parts: [], lines: [] };
        out.push(current);
        length = 0;
      }
      current.lines.push([length, cue.start]);   // where this subtitle line starts in the text, and when
      current.parts.push(cue.text);
      length += cue.text.length + 1;
    });
    return out.map((p) => ({ start: p.start, text: p.parts.join(' '), lines: p.lines }));
  }

  // When the character at `index` of a paragraph is said: the start of its subtitle line.
  function timeAt(p, index) {
    let at = p.start;
    for (const [offset, start] of p.lines || []) {
      if (offset > index) break;
      at = start;
    }
    return at;
  }

  // A word is any whitespace-separated token containing a letter ("4" and "—" don't count).
  function countWords(text) {
    return (String(text).match(/\S+/g) || []).filter((w) => /\p{L}/u.test(w)).length;
  }

  // ---------- words: new and rare ----------
  // A word is a run of letters, lowercased, accents kept (está ≠ esta). Forms are not merged
  // (hablo ≠ hablaba): knowing one form doesn't mean knowing the other. Names are skipped:
  // a capitalized word that doesn't start a sentence, or an all-caps word like "TV".

  const LETTERS = /[\p{L}\p{M}]+/gu;
  const OPENS_SENTENCE = /[.!?…¿¡"“«—–]/u;

  // [{ word, index, length, name }] with positions in `text`, so callers can highlight.
  function tokens(text) {
    const s = String(text);
    const out = [];
    for (const m of s.matchAll(LETTERS)) {
      const raw = m[0];
      let i = m.index - 1;
      while (i >= 0 && /\s/.test(s[i])) i--;
      const sentenceStart = i < 0 || OPENS_SENTENCE.test(s[i]);
      const capital = raw[0] !== raw[0].toLowerCase();
      const allCaps = raw.length > 1 && raw === raw.toUpperCase() && raw !== raw.toLowerCase();
      out.push({ word: raw.toLowerCase(), index: m.index, length: raw.length, name: allCaps || (capital && !sentenceStart) });
    }
    return out;
  }

  // The distinct words of a video (names left out). Used to build the word history.
  function videoWords(paragraphs) {
    const names = new Set();
    const words = new Set();
    for (const p of paragraphs) {
      for (const tk of tokens(p.text)) (tk.name ? names : words).add(tk.word);
    }
    for (const n of names) words.delete(n);   // "Pablo" mid-sentence -> also skip "pablo" at a sentence start
    return [...words];
  }

  // The sentence around position `index` of a paragraph, shortened to about `max` characters.
  function sentenceAround(text, index, max = 140) {
    const ends = /[.!?…]/u;
    let a = index;
    while (a > 0 && !ends.test(text[a - 1])) a--;
    let b = index;
    while (b < text.length && !ends.test(text[b])) b++;
    let sentence = text.slice(a, Math.min(text.length, b + 1)).trim();
    if (sentence.length > max) {
      const at = index - a;
      const from = Math.max(0, Math.min(at - Math.floor(max / 2), sentence.length - max));
      sentence = (from > 0 ? '…' : '') + sentence.slice(from, from + max).trim() + (from + max < sentence.length ? '…' : '');
    }
    return sentence;
  }

  // history: { counts: { word: number of watched videos it was heard in }, ids: [counted video ids] }.
  // This video's own words never count as heard, even if it was watched already.
  // New = heard in no other watched video; rare = heard in fewer than `rareBelow` videos.
  // Lists are in order of first appearance, with that moment's time and sentence.
  function analyzeVideo(v, history, rareBelow) {
    const self = (history.ids || []).includes(v.id) ? 1 : 0;
    const names = new Set();
    const first = new Map();
    v.paragraphs.forEach((p) => {
      for (const tk of tokens(p.text)) {
        if (tk.name) {
          names.add(tk.word);
          continue;
        }
        const e = first.get(tk.word);
        if (e) e.times++;
        else first.set(tk.word, { word: tk.word, times: 1, start: timeAt(p, tk.index), sentence: sentenceAround(p.text, tk.index) });
      }
    });
    const newWords = [];
    const rareWords = [];
    for (const e of first.values()) {
      if (names.has(e.word)) continue;
      const heard = Math.max(0, (history.counts?.[e.word] || 0) - self);
      if (heard === 0) newWords.push(e);
      else if (heard < rareBelow) rareWords.push({ ...e, heard });
    }
    return { newWords, rareWords, rareBelow, historyVideos: (history.ids || []).length - self };
  }

  // word -> 'new' | 'rare' for highlighting.
  function vocabMarks(vocab) {
    if (!vocab) return null;
    return new Map([...vocab.newWords.map((w) => [w.word, 'new']), ...vocab.rareWords.map((w) => [w.word, 'rare'])]);
  }

  // One new/rare list for several videos (or one): a row per word, with how many of the videos
  // use it and where it first appears. Words used in more videos come first, then by appearance.
  function mergeVocab(videos) {
    const rows = new Map();
    let order = 0;
    videos.forEach((v, video) => {
      if (!v.vocab) return;
      for (const [kind, list] of [['new', v.vocab.newWords], ['rare', v.vocab.rareWords]]) {
        for (const w of list) {
          const row = rows.get(w.word);
          if (row) {
            row.videos++;
            row.times += w.times;
          } else {
            rows.set(w.word, { ...w, kind, heard: w.heard || 0, videos: 1, video, order: order++ });
          }
        }
      }
    });
    const sorted = [...rows.values()].sort((a, b) => b.videos - a.videos || a.order - b.order);
    return { newWords: sorted.filter((r) => r.kind === 'new'), rareWords: sorted.filter((r) => r.kind === 'rare') };
  }

  // "New\nword\nword\n\nRare\nword" for pasting into flashcard apps and notes.
  function vocabText(vocab, t) {
    const block = (key, list) => (list.length ? [t(key), ...list.map((w) => w.word)].join('\n') : '');
    return [block('vocabCopyNew', vocab.newWords), block('vocabCopyRare', vocab.rareWords)].filter(Boolean).join('\n\n') + '\n';
  }

  // A spreadsheet / Anki-friendly list. `type` stays "new"/"rare" in every language.
  function vocabCsv(doc, vocab) {
    const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const cols = ['word', 'type', 'heard_in_watched_videos', 'videos_with_word', 'times_said', 'sentence', 'video', 'link'];
    const rows = [...vocab.newWords, ...vocab.rareWords].map((w) => {
      const v = doc.videos[w.video];
      const link = v.youtubeId ? youtubeAt(v.youtubeId, w.start) : v.url;
      return [w.word, w.kind, w.heard, w.videos, w.times, w.sentence, v.title, link].map(cell).join(',');
    });
    return [cols.join(','), ...rows].join('\n') + '\n';
  }

  const vocabSize = (vocab) => vocab.newWords.length + vocab.rareWords.length;

  // ---------- typed lengths of time ("1 hr", "1.5h", "1hr 30min", "45", "1:30") ----------

  const HOUR_UNITS = ['h', 'hr', 'hrs', 'hs', 'hour', 'hours', 'hora', 'horas', 'heure', 'heures'];
  const MINUTE_UNITS = ['m', 'mn', 'min', 'mins', 'minute', 'minutes', 'minuto', 'minutos'];
  const MAX_MINUTES = 12 * 60;
  const PART = /(\d+(?:\.\d+)?)\s*([a-zà-ÿ]*)\.?/g;

  // Minutes, or null if the text isn't a length of time. A bare number means minutes;
  // "1h30" means 1 h 30 min. English, Spanish and French units; "1,5 h" works too.
  function parseDuration(text) {
    const s = String(text ?? '').toLowerCase().replace(/(\d),(\d)/g, '$1.$2').trim();
    if (!s) return null;
    let total = 0;
    const clock = s.match(/^(\d+):([0-5]\d)$/);
    if (clock) total = Number(clock[1]) * 60 + Number(clock[2]);
    else if (/^\d+(\.\d+)?$/.test(s)) total = Number(s);
    else {
      const parts = [...s.matchAll(PART)];
      const leftover = s.replace(PART, ' ').replace(/(^|\s)(and|y|et|&)(?=\s|$)/g, ' ').trim();
      if (!parts.length || leftover) return null;
      let afterHours = false;
      for (const [, num, unit] of parts) {
        if (HOUR_UNITS.includes(unit)) {
          total += Number(num) * 60;
          afterHours = true;
        } else if (MINUTE_UNITS.includes(unit) || (unit === '' && afterHours)) {
          total += Number(num);
          afterHours = false;
        } else return null;
      }
    }
    total = Math.round(total);
    return total > 0 ? Math.min(total, MAX_MINUTES) : null;
  }

  // 90 -> "1 hr 30 min" (in the UI language).
  function formatDuration(minutes, t, fmt = String) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return [h ? t('durHours', fmt(h)) : '', m || !h ? t('docMinutes', fmt(m)) : ''].filter(Boolean).join(' ');
  }

  // ---------- "the next N minutes" on the browse page ----------

  // ids: the browse list's video ids in page order (the site already applied the user's filters
  // and sort). durations: Map id -> seconds. Skips finished videos; a partly watched one counts
  // only what's left. Stops once the minutes are covered.
  function pickNext(ids, durations, watchedList, minutes) {
    const watched = new Map((watchedList || []).map((w) => [w.videoId, w]));
    const picked = [];
    let totalSec = 0;
    for (const id of ids) {
      if (totalSec >= minutes * 60) break;
      const w = watched.get(id);
      if (w?.watched || !durations.has(id)) continue;
      const startAt = w?.watchPosition || 0;
      const left = Math.max(0, durations.get(id) - startAt);
      if (!left) continue;
      picked.push({ id, startAt });
      totalSec += left;
    }
    return { picked, totalSec, enough: totalSec >= minutes * 60 };
  }

  // ---------- video stills ----------

  // Which paragraphs get a still: the first one, then the next paragraph at least gapSec later.
  function stillIndexes(paragraphs, gapSec) {
    const out = [];
    let last = -Infinity;
    paragraphs.forEach((p, i) => {
      if (p.start - last >= gapSec) {
        out.push(i);
        last = p.start;
      }
    });
    return out;
  }

  // Stills are only ever JPEG data URLs made by the extension; anything else is dropped.
  const isStill = (s) => typeof s === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s);

  // ---------- the transcript document ----------

  function watchUrl(lang, id) {
    return `${ORIGIN}/${LANGUAGE_PATHS[lang] || 'spanish'}/watch?id=${encodeURIComponent(id)}`;
  }

  // Dreaming's player can't start at a time, YouTube can. Start 1s early so the line isn't clipped.
  function youtubeAt(youtubeId, seconds) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(youtubeId)}&t=${Math.max(0, Math.floor(seconds) - 1)}s`;
  }

  // catalogVideo: entry from /videos/prod/<lang>.json; fullVideo: /api/video's `video`.
  function buildVideo({ catalogVideo, fullVideo, startAt = 0, guideCountry = {}, lang }) {
    const v = { ...(catalogVideo || {}), ...(fullVideo || {}) };
    const paragraphs = toParagraphs(parseVtt(fullVideo?.subtitles));
    return {
      id: v._id,
      title: String(v.title || '').trim(),
      level: v.level || '',
      duration: v.duration || 0,
      startAt: startAt || 0,
      guides: (v.guides || []).map((g) => (guideCountry[g] ? `${g} (${guideCountry[g]})` : g)),
      url: watchUrl(lang, v._id),
      youtubeId: fullVideo?.sources?.youtube || null,
      videoSrc: fullVideo?.videoDownload || null,   // MP4, used only to grab stills
      paragraphs,
      words: paragraphs.reduce((sum, p) => sum + countWords(p.text), 0),
    };
  }

  // kind: 'video' (one video's menu), 'selection' (picked on the browse page), 'next' (browse page "next N minutes")
  function makeDoc({ lang, kind, title, videos, createdAt = new Date().toISOString() }) {
    return {
      lang, kind, title, createdAt, videos,
      words: videos.reduce((sum, v) => sum + v.words, 0),
      totalSec: videos.reduce((sum, v) => sum + videoSeconds(kind, v), 0),
    };
  }

  // "Next N minutes" plans count only what's left of partly watched videos (like the browse page).
  // Any other transcript reports each video's full length.
  function videoSeconds(kind, v) {
    return kind === 'next' ? Math.max(0, v.duration - v.startAt) : v.duration;
  }

  const roundMinutes = (sec) => Math.max(sec > 0 ? 1 : 0, Math.round(sec / 60));

  // chrome.i18n has no plural rules: keys with a singular form have a "<key>One" variant.
  const count = (t, fmt, key, n) => t(n === 1 ? key + 'One' : key, fmt(n));

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function summaryLine(doc, t, fmt) {
    const parts = [count(t, fmt, 'docWords', doc.words)];
    if (doc.videos.length > 1) parts.push(count(t, fmt, 'docVideos', doc.videos.length));
    parts.push(t('docMinutes', fmt(roundMinutes(doc.totalSec))));
    return parts.join(' · ');
  }

  function videoMeta(v, t) {
    const level = LEVELS.includes(v.level) ? t('level_' + v.level) : v.level;
    return [v.guides.join(', '), level, mmss(v.duration)].filter(Boolean).join(' · ');
  }

  // The new/rare word lists of one video, ready to print: [{ title, items }]. Empty without data.
  function vocabLists(v, t, fmt) {
    if (!v.vocab) return [];
    const heardText = (w) => count(t, fmt, 'wordsHeardIn', w.heard);
    return [
      { title: t('wordsNewTitle', fmt(v.vocab.newWords.length)), items: v.vocab.newWords },
      { title: t('wordsRareTitle', fmt(v.vocab.rareWords.length)), items: v.vocab.rareWords.map((w) => ({ ...w, heardText: heardText(w) })) },
    ].filter((l) => l.items.length);
  }

  function toPlainText(doc, t, fmt = String) {
    const blocks = doc.videos.map((v) => {
      const head = [v.title, videoMeta(v, t), v.url].join('\n');
      const body = v.paragraphs.length
        ? v.paragraphs.map((p) => `${mmss(p.start)}  ${p.text}`).join('\n\n')
        : t('docNoSubtitles');
      const words = vocabLists(v, t, fmt).map(({ title, items }) => [title, ...items.map((w) => `  ${mmss(w.start)}  ${w.word}${w.heard ? ` (${w.heardText})` : ''} — ${w.sentence}`)].join('\n'));
      return [head, ...words, body].join('\n\n');
    });
    const header = doc.videos.length > 1 ? `${doc.title}\n${summaryLine(doc, t, fmt)}\n\n\n` : '';
    return header + blocks.join('\n\n\n') + '\n';
  }

  function toMarkdown(doc, t, fmt = String) {
    const mdEsc = (s) => String(s).replace(/([\\`*_[\]#<>])/g, '\\$1');
    const single = doc.videos.length === 1;
    const blocks = doc.videos.map((v) => {
      const links = [`[${t('docOpenOnDreaming')}](${v.url})`];
      if (v.youtubeId) links.push(`[YouTube](${youtubeAt(v.youtubeId, 0)})`);
      const body = v.paragraphs.length
        ? v.paragraphs.map((p) => {
          const stamp = v.youtubeId ? `[${mmss(p.start)}](${youtubeAt(v.youtubeId, p.start)})` : `\`${mmss(p.start)}\``;
          return `${stamp} ${mdEsc(p.text)}`;
        }).join('\n\n')
        : `_${t('docNoSubtitles')}_`;
      const heading = single ? '' : `## ${mdEsc(v.title)}\n\n`;
      const words = vocabLists(v, t, fmt).map(({ title, items }) => [`**${mdEsc(title)}**`, '', ...items.map((w) => {
        const at = v.youtubeId ? `[${mmss(w.start)}](${youtubeAt(v.youtubeId, w.start)})` : `\`${mmss(w.start)}\``;
        return `- ${at} **${mdEsc(w.word)}**${w.heard ? ` _(${mdEsc(w.heardText)})_` : ''} — ${mdEsc(w.sentence)}`;
      })].join('\n'));
      return [`${heading}${mdEsc(videoMeta(v, t))} · ${links.join(' · ')}`, ...words, body].join('\n\n');
    });
    return `# ${mdEsc(doc.title)}\n\n${summaryLine(doc, t, fmt)}\n\n${blocks.join('\n\n')}\n`;
  }

  // Styles for the transcript, on screen and printed (Letter, wide right margin for notes).
  const DOC_CSS = `
.dst-doc{--bg:#fbfaf7;--fg:#1d1d1f;--muted:#6e6e73;--rule:#e3e1dc;--accent:#c2410c;background:var(--bg);color:var(--fg);font:19px/1.65 Georgia,"Iowan Old Style",serif;max-width:40rem;margin:0 auto;padding:2rem 1.25rem 5rem}
@media screen and (prefers-color-scheme:dark){.dst-doc{--bg:#161616;--fg:#ececec;--muted:#a1a1a6;--rule:#2c2c2c;--accent:#fb923c}}
@page{size:letter;margin:18mm 40mm 18mm 18mm}
@media print{.dst-doc{--bg:#fff;--fg:#1d1d1f;--muted:#6e6e73;--accent:#c2410c;font-size:13pt;max-width:none;padding:0}.dst-doc h2{break-after:avoid}.dst-doc p{orphans:3;widows:3}}
.dst-doc h1{font:600 1.5rem/1.3 system-ui,-apple-system,sans-serif;margin:0 0 .25rem}
.dst-doc h2{font:600 1.25rem/1.3 system-ui,-apple-system,sans-serif;margin:3rem 0 .25rem;padding-top:1.5rem;border-top:1px solid var(--rule)}
.dst-doc h1+.dst-meta+h2,.dst-doc .dst-single h2{margin-top:1.5rem;border-top:0;padding-top:0}
.dst-doc .dst-meta,.dst-doc .dst-toc,.dst-doc .dst-ts,.dst-doc .dst-resume{font-family:system-ui,-apple-system,sans-serif;color:var(--muted)}
.dst-doc .dst-meta{font-size:.85rem;margin-bottom:1.25rem}
.dst-doc a{color:var(--accent)}
.dst-doc .dst-toc{font-size:.95rem;padding-left:1.4rem}.dst-doc .dst-toc a{color:var(--fg)}
.dst-doc p{margin:0 0 1rem}
.dst-doc .dst-ts{font-size:.75rem;margin-right:.4rem;font-variant-numeric:tabular-nums;text-decoration:none}
.dst-doc a.dst-ts{color:var(--accent);border-bottom:1px dotted var(--accent)}
.dst-doc .dst-resume{font-size:.8rem;color:var(--accent);margin:0 0 .75rem}
.dst-doc .dst-still{display:block;width:100%;max-width:24rem;border-radius:6px;margin:.25rem 0 .5rem;break-inside:avoid}
@media print{.dst-doc .dst-still{max-width:9cm}}
.dst-doc mark{background:none;color:inherit}
.dst-doc mark.dst-w-new,.dst-doc b.dst-w-new{text-decoration:underline 2px var(--accent);text-underline-offset:3px}
.dst-doc mark.dst-w-rare,.dst-doc b.dst-w-rare{text-decoration:underline dotted 2px var(--accent);text-underline-offset:3px}
.dst-doc .dst-vocab{margin:0 0 2rem;padding:1rem 1.25rem;border:1px solid var(--rule);border-radius:10px;break-inside:auto}
.dst-doc .dst-vocab h3{font:600 1rem/1.3 system-ui,-apple-system,sans-serif;margin:.25rem 0 .5rem}
.dst-doc .dst-vocab h3+ul+h3{margin-top:1rem}
.dst-doc .dst-words{list-style:none;margin:0;padding:0;font-size:.9rem;line-height:1.5}
.dst-doc .dst-words li{margin:0 0 .35rem;break-inside:avoid}
.dst-doc .dst-words b{font-weight:600}
.dst-doc .dst-heard,.dst-doc .dst-vocab-note{font-family:system-ui,-apple-system,sans-serif;font-size:.75rem;color:var(--muted)}
.dst-doc .dst-ex{color:var(--muted)}
.dst-doc .dst-vocab-note{margin:.75rem 0 0}
`;

  // Escapes `text`, wrapping words found in `marks` (word -> 'new' | 'rare') in <mark>.
  function markWords(text, marks) {
    if (!marks?.size) return esc(text);
    let out = '';
    let last = 0;
    for (const tk of tokens(text)) {
      const kind = !tk.name && marks.get(tk.word);
      if (!kind) continue;
      out += esc(text.slice(last, tk.index)) + `<mark class="dst-w-${kind}">${esc(text.slice(tk.index, tk.index + tk.length))}</mark>`;
      last = tk.index + tk.length;
    }
    return out + esc(text.slice(last));
  }

  // The document body as an HTML string. Every value from the API is escaped.
  function renderBody(doc, t, fmt = String) {
    const single = doc.videos.length === 1;
    const stamp = (v, sec) => (v.youtubeId
      ? `<a class="dst-ts" href="${esc(youtubeAt(v.youtubeId, sec))}">${mmss(sec)}</a>`
      : `<span class="dst-ts">${mmss(sec)}</span>`);
    const vocabHtml = (v) => {
      if (!v.vocab) return '';
      const lists = vocabLists(v, t, fmt);
      const note = `<p class="dst-vocab-note">${esc(t('wordsBasis', [fmt(v.vocab.historyVideos), fmt(v.vocab.rareBelow)]))}</p>`;
      if (!lists.length) return `<div class="dst-vocab"><p class="dst-vocab-note">${esc(t('wordsNone'))}</p>${note}</div>`;
      const item = (w, kind) => `<li>${stamp(v, w.start)}<b class="dst-w-${kind}">${esc(w.word)}</b>${w.heard ? ` <span class="dst-heard">${esc(w.heardText)}</span>` : ''} <span class="dst-ex">— ${markWords(w.sentence, new Map([[w.word, kind]]))}</span></li>`;
      return `<div class="dst-vocab">${lists.map(({ title, items }) => {
        const kind = items[0].heard ? 'rare' : 'new';
        return `<h3>${esc(title)}</h3><ul class="dst-words">${items.map((w) => item(w, kind)).join('')}</ul>`;
      }).join('')}${note}</div>`;
    };
    const toc = single ? '' : `<ol class="dst-toc">${doc.videos.map((v, i) => `<li><a href="#v${i}">${esc(v.title)}</a> — ${esc(t('docMinutes', fmt(roundMinutes(videoSeconds(doc.kind, v)))))} · ${esc(count(t, fmt, 'docWords', v.words))}</li>`).join('')}</ol>`;
    const sections = doc.videos.map((v, i) => {
      const links = [`<a href="${esc(v.url)}">${esc(t('docOpenOnDreaming'))}</a>`];
      if (v.youtubeId) links.push(`<a href="${esc(youtubeAt(v.youtubeId, 0))}">YouTube</a>`);
      const resume = v.startAt > 0
        ? `<div class="dst-resume">${esc(t('docStoppedAt'))} ${v.youtubeId ? `<a href="${esc(youtubeAt(v.youtubeId, v.startAt))}">${mmss(v.startAt)}</a>` : mmss(v.startAt)}</div>`
        : '';
      const marks = vocabMarks(v.vocab);
      const body = v.paragraphs.length
        ? v.paragraphs.map((p) => `${isStill(p.still) ? `<img class="dst-still" alt="" src="${p.still}">` : ''}<p>${stamp(v, p.start)}${markWords(p.text, marks)}</p>`).join('\n')
        : `<p class="dst-meta">${esc(t('docNoSubtitles'))}</p>`;
      const heading = single ? '' : `<h2 id="v${i}">${i + 1}. ${esc(v.title)}</h2>`;
      return `${heading}
<div class="dst-meta">${esc(videoMeta(v, t))} · ${links.join(' · ')}</div>
${resume}
${vocabHtml(v)}
${body}`;
    }).join('\n');
    return `<article class="dst-doc${single ? ' dst-single' : ''}" lang="${esc(doc.lang)}">
<h1>${esc(doc.title)}</h1>
<div class="dst-meta">${esc(summaryLine(doc, t, fmt))}</div>
${toc}
${sections}
</article>`;
  }

  // A complete, self-contained HTML file (the "Web page" export).
  function renderDocument(doc, t, fmt = String) {
    return `<!doctype html>
<html lang="${esc(doc.lang)}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(doc.title)}</title>
<style>body{margin:0;background:#fbfaf7}@media (prefers-color-scheme:dark){body{background:#161616}}@media print{body{background:#fff}}${DOC_CSS}</style>
</head><body>
${renderBody(doc, t, fmt)}
</body></html>
`;
  }

  // ---------- copy with a prompt (to paste into ChatGPT, Claude, …) ----------

  // Built-in prompts; their text is the translated string 'prompt_<id>' with $1 = the video's language.
  const PROMPT_PRESETS = ['quiz', 'chat', 'vocab', 'summary'];

  function withPrompt(prompt, transcript) {
    const p = String(prompt || '').trim();
    return p ? `${p}\n\n---\n\n${transcript}` : transcript;
  }

  // ---------- files and history ----------

  function fileName(doc, ext) {
    const base = String(doc.title).normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 60) || 'transcript';
    return `${base}.${ext}`;
  }

  function historyEntry(doc, format) {
    return {
      at: new Date().toISOString(), kind: doc.kind, title: doc.title, lang: doc.lang,
      videos: doc.videos.length, minutes: roundMinutes(doc.totalSec), words: doc.words, format,
    };
  }

  function historyToCsv(rows) {
    const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const cols = ['at', 'kind', 'title', 'lang', 'videos', 'minutes', 'words', 'format'];
    return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c] ?? '')).join(','))].join('\n') + '\n';
  }

  return {
    LANGUAGES, LANGUAGE_PATHS, LEVELS, ORIGIN,
    langFromPath, toSeconds, mmss, parseVtt, toParagraphs, timeAt, countWords,
    pickNext, stillIndexes, isStill, tokens, videoWords, sentenceAround, analyzeVideo, vocabMarks, markWords,
    mergeVocab, vocabText, vocabCsv, vocabSize, parseDuration, formatDuration, MAX_MINUTES, watchUrl, youtubeAt, buildVideo, makeDoc, roundMinutes, count,
    PROMPT_PRESETS, withPrompt, esc, toPlainText, toMarkdown, DOC_CSS, renderBody, renderDocument,
    fileName, historyEntry, historyToCsv,
  };
})();

if (typeof module !== 'undefined') module.exports = DSTCore;
