// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/core.js');

// A stand-in for chrome.i18n: returns "key(args)" so tests can see what was asked for.
const t = (key, subs) => (subs == null ? key : `${key}(${[].concat(subs).join('|')})`);

const VTT = [
  'WEBVTT',
  '',
  '1',
  '00:00.000 --> 00:02.000 align:start',
  'Este es el <i>hotel</i>.',
  '',
  '00:02.500 --> 00:04.000',
  'Esta es la habitación.',
  '',
  '00:10.000 --> 00:12.000',
  '¡Hola a todos!',
  '',
  '01:00:00.000 --> 01:00:01.000',
  '',
  '',
].join('\r\n');

test('timestamps', () => {
  assert.equal(C.toSeconds('01:02.500'), 62.5);
  assert.equal(C.toSeconds('1:01:02.000 line:90%'), 3662);
  assert.equal(C.mmss(62.9), '1:02');
  assert.equal(C.mmss(-3), '0:00');
});

test('parseVtt strips tags, handles CRLF and drops empty cues', () => {
  const cues = C.parseVtt(VTT);
  assert.deepEqual(cues.map((c) => c.text), ['Este es el hotel.', 'Esta es la habitación.', '¡Hola a todos!']);
  assert.equal(cues[1].start, 2.5);
  assert.deepEqual(C.parseVtt(''), []);
  assert.deepEqual(C.parseVtt(undefined), []);
});

test('toParagraphs splits on pauses and long text at sentence ends', () => {
  const paras = C.toParagraphs(C.parseVtt(VTT));
  assert.deepEqual(paras.map(({ start, text }) => ({ start, text })), [
    { start: 0, text: 'Este es el hotel. Esta es la habitación.' },   // 0.5s gap: same paragraph
    { start: 10, text: '¡Hola a todos!' },                              // 6s gap: new paragraph
  ]);
  // each subtitle line keeps its own start, so a word can link to the exact line
  assert.equal(C.timeAt(paras[0], paras[0].text.indexOf('habitación')), paras[0].lines[1][1]);
  assert.equal(C.timeAt(paras[0], 0), 0);
  const long = Array.from({ length: 6 }, (_, i) => ({ start: i, end: i + 1, text: 'x'.repeat(100) + (i % 2 ? '.' : '') }));
  const split = C.toParagraphs(long, 2, 350);
  assert.equal(split.length, 2);
  assert.equal(split[1].start, 4);   // over 350 chars after cue 3, and cue 3 ended a sentence
});

test('countWords counts tokens with letters only', () => {
  assert.equal(C.countWords('¿Qué tal? 4 — año, niño… 2026'), 4);
  assert.equal(C.countWords(''), 0);
});

const durations = new Map([['v1', 600], ['v2', 300], ['v3', 900], ['v4', 300], ['v5', 300]]);
const watched = [{ videoId: 'v2', watched: true }, { videoId: 'v3', watched: false, watchPosition: 600 }];

test('pickNext: keeps page order, skips finished videos, counts what is left', () => {
  const { picked, totalSec, enough } = C.pickNext(['v3', 'v2', 'v1', 'v5'], durations, watched, 60);
  assert.deepEqual(picked.map((p) => p.id), ['v3', 'v1', 'v5']);
  assert.equal(picked[0].startAt, 600);
  assert.equal(totalSec, 300 + 600 + 300);
  assert.equal(enough, false);
});

test('pickNext: stops once the minutes are covered; ignores ids missing from the catalog', () => {
  const { picked, enough } = C.pickNext(['zz', 'v1', 'v4', 'v5'], durations, [], 10);
  assert.deepEqual(picked.map((p) => p.id), ['v1']);
  assert.equal(enough, true);
});

test('stillIndexes: first paragraph, then one per gap', () => {
  const ps = [0, 5, 31, 40, 61, 95].map((start) => ({ start }));
  assert.deepEqual(C.stillIndexes(ps, 30), [0, 2, 4, 5]);
  assert.deepEqual(C.stillIndexes([], 30), []);
});

test('renderBody shows only JPEG data-URL stills', () => {
  const doc = C.makeDoc({ lang: 'es', kind: 'video', title: 'T', videos: [{
    id: 'a', title: 'T', level: 'beginner', duration: 60, startAt: 0, guides: [], url: 'u', youtubeId: null, words: 2,
    paragraphs: [{ start: 0, text: 'Hola uno', still: 'data:image/jpeg;base64,AAAA' }, { start: 9, text: 'dos', still: 'javascript:alert(1)' }],
  }] });
  const html = C.renderBody(doc, (k) => k);
  assert.equal((html.match(/<img/g) || []).length, 1);
  assert.ok(html.includes('src="data:image/jpeg;base64,AAAA"'));
  assert.ok(!html.includes('javascript:'));
});

test('language from URL path', () => {
  assert.equal(C.langFromPath('/spanish/browse'), 'es');
  assert.equal(C.langFromPath('/french/watch'), 'fr');
  assert.equal(C.langFromPath('/settings'), null);
  assert.equal(C.watchUrl('fr', 'abc'), 'https://app.dreaming.com/french/watch?id=abc');
});

test('youtubeAt starts 1s early and never below 0', () => {
  assert.equal(C.youtubeAt('xyz', 14.6), 'https://www.youtube.com/watch?v=xyz&t=13s');
  assert.equal(C.youtubeAt('xyz', 0.4), 'https://www.youtube.com/watch?v=xyz&t=0s');
});

function sampleDoc(overrides = {}) {
  const video = C.buildVideo({
    catalogVideo: { _id: 'v1', title: ' El <b>hotel</b> ', level: 'beginner', duration: 213, guides: ['Pablo'] },
    fullVideo: { _id: 'v1', subtitles: VTT, sources: { youtube: 'yt1' } },
    startAt: 161, guideCountry: { Pablo: 'Spain' }, lang: 'es',
  });
  return C.makeDoc({ lang: 'es', kind: 'video', title: video.title, videos: [video], ...overrides });
}

test('buildVideo and makeDoc', () => {
  const doc = sampleDoc();
  const v = doc.videos[0];
  assert.equal(v.title, 'El <b>hotel</b>');
  assert.deepEqual(v.guides, ['Pablo (Spain)']);
  assert.equal(v.words, 11);   // 8 + 3
  assert.equal(doc.words, 11);
  assert.equal(doc.totalSec, 213, 'a single video reports its full length');
  const next = C.makeDoc({ lang: 'es', kind: 'next', title: 'n', videos: doc.videos });
  assert.equal(next.totalSec, 213 - 161, 'a next-N-minutes plan counts only what is left');
});

test('renderBody escapes API text and links timestamps to YouTube', () => {
  const html = C.renderBody(sampleDoc(), t);
  assert.ok(!html.includes('<b>hotel</b>'));
  assert.ok(html.includes('El &lt;b&gt;hotel&lt;/b&gt;'));
  assert.ok(html.includes('href="https://www.youtube.com/watch?v=yt1&amp;t=9s"'));   // paragraph at 0:10
  assert.ok(html.includes('docStoppedAt'));
  assert.ok(!html.includes('dst-toc'), 'one video: no table of contents');
  const two = sampleDoc();
  const multi = C.makeDoc({ lang: 'es', kind: 'selection', title: 'Sel', videos: [two.videos[0], two.videos[0]] });
  assert.ok(C.renderBody(multi, t).includes('dst-toc'));
});

test('a video without subtitles says so', () => {
  const video = C.buildVideo({ catalogVideo: { _id: 'x', title: 'T', duration: 60 }, fullVideo: { _id: 'x' }, lang: 'es' });
  const doc = C.makeDoc({ lang: 'es', kind: 'video', title: 'T', videos: [video] });
  assert.ok(C.renderBody(doc, t).includes('docNoSubtitles'));
  assert.ok(C.toPlainText(doc, t).includes('docNoSubtitles'));
});

test('plain text and markdown', () => {
  const doc = sampleDoc();
  const txt = C.toPlainText(doc, t);
  assert.ok(txt.startsWith('El <b>hotel</b>\nPablo (Spain) · level_beginner · 3:33\nhttps://app.dreaming.com/spanish/watch?id=v1'));
  assert.ok(txt.includes('0:10  ¡Hola a todos!'));
  const md = C.toMarkdown(doc, t);
  assert.ok(md.includes('# El \\<b\\>hotel\\</b\\>'));
  assert.ok(!md.includes('## '), 'one video: no second heading');
  assert.ok(md.includes('[0:10](https://www.youtube.com/watch?v=yt1&t=9s) ¡Hola a todos!'));
});

test('renderDocument is a complete page', () => {
  const html = C.renderDocument(sampleDoc(), t);
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('<html lang="es">'));
  assert.ok(html.includes('@page{size:letter'));
});

test('singular forms', () => {
  const tt = (key, n) => `${key}:${n}`;
  assert.equal(C.count(tt, String, 'docWords', 1), 'docWordsOne:1');
  assert.equal(C.count(tt, String, 'docWords', 2), 'docWords:2');
});

test('file names and history CSV', () => {
  assert.equal(C.fileName({ title: 'Próximos 60 minutos · 28 dic 2026' }, 'md'), 'proximos-60-minutos-28-dic-2026.md');
  assert.equal(C.fileName({ title: '???' }, 'txt'), 'transcript.txt');
  const row = C.historyEntry(sampleDoc(), 'pdf');
  assert.equal(row.minutes, 4);
  const csv = C.historyToCsv([{ ...row, title: 'Say "hola", amigo' }]);
  assert.ok(csv.startsWith('at,kind,title,lang,videos,minutes,words,format\n'));
  assert.ok(csv.includes('"Say ""hola"", amigo"'));
});

// ---------- new and rare words ----------

test('tokens: lowercase, accents kept, forms not merged, names flagged', () => {
  const words = C.tokens('¿Está Pablo aquí? Esta casa. Hablo y hablaba con la TV.').map((x) => (x.name ? `*${x.word}` : x.word));
  assert.deepEqual(words, ['está', '*pablo', 'aquí', 'esta', 'casa', 'hablo', 'y', 'hablaba', 'con', 'la', '*tv']);
});

test('videoWords: distinct words, and a name is skipped even at a sentence start', () => {
  const ws = C.videoWords([{ text: 'Pablo come. Luego Pablo come pan 3 veces.' }]);
  assert.deepEqual(ws.sort(), ['come', 'luego', 'pan', 'veces']);
});

const vocabVideo = {
  id: 'vid', title: 'T', level: 'beginner', duration: 120, startAt: 0, guides: [], url: 'u', youtubeId: 'yt', words: 9,
  paragraphs: [
    { start: 0, text: 'Hola amigos. Hoy cocinamos paella.' },
    { start: 40, text: 'La paella lleva azafrán. Hola otra vez.' },
  ],
};

test('analyzeVideo: new = never heard, rare = heard in fewer than N; own video excluded', () => {
  const history = { ids: ['a', 'b', 'c', 'vid'], counts: { hola: 4, amigos: 4, hoy: 4, la: 4, lleva: 4, otra: 4, vez: 4, paella: 2, cocinamos: 1 } };
  const r = C.analyzeVideo(vocabVideo, history, 3);
  assert.deepEqual(r.newWords.map((w) => w.word), ['cocinamos', 'azafrán']);   // cocinamos: only in this video
  assert.deepEqual(r.rareWords.map((w) => [w.word, w.heard, w.times]), [['paella', 1, 2]]);
  assert.equal(r.newWords[1].start, 40);
  assert.equal(r.newWords[1].sentence, 'La paella lleva azafrán.');
  assert.equal(r.historyVideos, 3);
});

test('vocab appears in HTML (lists + highlights), text and Markdown', () => {
  const v = { ...vocabVideo, vocab: C.analyzeVideo(vocabVideo, { ids: ['a'], counts: { paella: 1, hola: 9, amigos: 9, hoy: 9, la: 9, lleva: 9, otra: 9, vez: 9, cocinamos: 9 } }, 3) };
  const doc = C.makeDoc({ lang: 'es', kind: 'video', title: 'T', videos: [v] });
  const t = (k, subs) => [k, ...[].concat(subs ?? [])].join(':');
  const html = C.renderBody(doc, t);
  assert.ok(html.includes('<h3>wordsNewTitle:1</h3>'));
  assert.ok(html.includes('<mark class="dst-w-new">azafrán</mark>'));
  assert.ok(html.includes('<mark class="dst-w-rare">paella</mark>'));
  assert.ok(html.includes('wordsHeardInOne:1'));
  const txt = C.toPlainText(doc, t);
  assert.match(txt, /wordsNewTitle:1\n {2}0:40 {2}azafrán — La paella lleva azafrán\./);
  const md = C.toMarkdown(doc, t);
  assert.match(md, /- \[0:40\]\(https:\/\/www\.youtube\.com\/watch\?v=yt&t=39s\) \*\*azafrán\*\* — La paella lleva azafrán\./);
});

test('markWords escapes everything and only wraps whole words', () => {
  assert.equal(C.markWords('<b>paella</b> paellas', new Map([['paella', 'new']])), '&lt;b&gt;<mark class="dst-w-new">paella</mark>&lt;/b&gt; paellas');
});

test('withPrompt puts the prompt first, then a rule, then the transcript', () => {
  assert.equal(C.withPrompt('  Quiz me.  ', 'Hola.'), 'Quiz me.\n\n---\n\nHola.');
  assert.equal(C.withPrompt('', 'Hola.'), 'Hola.');
});

test('mergeVocab: one row per word, most-shared words first; vocabText and vocabCsv', () => {
  const a = { ...vocabVideo, id: 'a', title: 'A', vocab: { newWords: [{ word: 'azafrán', times: 1, start: 40, sentence: 's1' }, { word: 'olla', times: 1, start: 50, sentence: 's2' }], rareWords: [{ word: 'paella', times: 2, start: 3, sentence: 's3', heard: 1 }] } };
  const b = { ...vocabVideo, id: 'b', title: 'B', youtubeId: null, url: 'https://x/b', vocab: { newWords: [{ word: 'olla', times: 3, start: 7, sentence: 's4' }], rareWords: [] } };
  const m = C.mergeVocab([a, b]);
  assert.deepEqual(m.newWords.map((w) => [w.word, w.videos, w.times]), [['olla', 2, 4], ['azafrán', 1, 1]]);
  assert.deepEqual(m.rareWords.map((w) => w.word), ['paella']);
  const t = (k) => ({ vocabCopyNew: 'New', vocabCopyRare: 'Rare' }[k]);
  assert.equal(C.vocabText(m, t), 'New\nolla\nazafrán\n\nRare\npaella\n');
  assert.equal(C.vocabText({ newWords: [], rareWords: m.rareWords }, t), 'Rare\npaella\n');
  const csv = C.vocabCsv({ videos: [a, b] }, m).split('\n');
  assert.equal(csv[0], 'word,type,heard_in_watched_videos,videos_with_word,times_said,sentence,video,link');
  assert.equal(csv[1], 'olla,new,0,2,4,s2,A,https://www.youtube.com/watch?v=yt&t=49s');
  assert.equal(C.vocabSize(m), 3);
});

test('parseDuration reads typed lengths of time', () => {
  const cases = {
    '15min': 15, '15 min': 15, '15m': 15, '45': 45, '1hr': 60, '1 hr': 60, '1h': 60, '1.5h': 90, '1,5 h': 90,
    '1hr 30min': 90, '1h30': 90, '1h 30m': 90, '1:30': 90, '1 hour and 30 minutes': 90, '2 hours': 120,
    '1 hora y 15 minutos': 75, '2 heures': 120, '90 Minutes': 90, ' 30 mins ': 30, '100h': C.MAX_MINUTES,
  };
  for (const [text, minutes] of Object.entries(cases)) assert.equal(C.parseDuration(text), minutes, text);
  for (const bad of ['', 'abc', '0', '1 week', '1h banana', '15 sec', '-5']) assert.equal(C.parseDuration(bad), null, bad);
});

test('formatDuration', () => {
  const t = (k, n) => ({ durHours: `${n} hr`, docMinutes: `${n} min` }[k]);
  assert.equal(C.formatDuration(60, t), '1 hr');
  assert.equal(C.formatDuration(90, t), '1 hr 30 min');
  assert.equal(C.formatDuration(45, t), '45 min');
});
