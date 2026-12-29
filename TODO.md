# TODO

## Features

- [x] **New and rare words in this video.** Built Dec 28, 2026. Decisions:
  - **Baseline is the user's own watch history.** For each word, count how many of the user's watched videos contain it. *New* means 0 videos. *Rare* means fewer than N videos (a setting, default 3).
  - **Exact word forms; no grouping of verb forms** (knowing *hablo* doesn't mean knowing *hablaba*). Lowercase and strip punctuation, keep accents (*está* ≠ *esta*). Skip numbers and names capitalized mid-sentence.
  - **Where it shows:** a "New words / Rare words" section at the top of the transcript, with the word, the first sentence it appears in and a timestamp link, and those words underlined in the text. Also a count in the watch-page menu header ("· 14 new"). Browse-card badges ("12 new") come later because they need every visible card's subtitles.
  - **Sync, being polite to Dreaming's servers.** Measured: about 3 KB and 210 ms of server time per video, so 510 watched videos is about 1.5 MB in about 510 requests.
    - Fetch each video at most once and store only word counts, never transcripts.
    - Background sync at about 1 request every 2 s, resumable.
    - Count videos for free when they're exported anyway.
    - Back off on errors or 429.
    - Later: reuse the subtitles the site already loads on the watch page.
  - The data is rebuildable from the server-side watch history, so losing local storage only means a re-sync. A hand-kept known-words list was rejected because it would be lost for good.
  - Not now: a shared, precomputed word index (zero per-user load, but raises terms-of-service and ownership questions; ask Dreaming first).
- [ ] **Rare words by general frequency** (optional, separate from the above): rank by a Spanish word-frequency list instead of personal history. Needs a list we're allowed to ship.
- [ ] **Check vocab against a list:** let the user provide their own vocab list and show which of this video's words are on it and which are not.

- [x] **Vocab list for upcoming videos ("pre-study"):** built Dec 29, 2026 as "Vocab for next N min" on the browse page (copy or CSV). export the new words you'll meet in your next X hours or X videos, using the browse page's "Transcribe next N min" picker with longer ranges such as a week. Example: "I'm watching 10 hours this week" → a vocab list to review before watching, so those words are familiar when they come up.
  - Ideas: rank words by how often they appear in the upcoming videos and show an example sentence with a timestamp link. Leave out words seen in videos already watched (shares logic with "New words in this video"). Export as CSV or Anki for flashcards.
  - What the research suggests: keep the list short and high-value, meaning words that recur in the upcoming videos and that the learner probably doesn't know. Pair each word with its meaning. The benefit is learning the words; it doesn't clearly help comprehension (see the chat notes from Dec 28, 2026).

- [x] **Move "Export my next N minutes" onto the browse page, using the site's own filters.** The popup's version uses its own level/country settings, not the filters the user set on Dreaming, so the results can be surprising. Instead, add a control next to "Transcribe multiple videos" (under the filters): "Export transcripts for the next [slider] minutes", with the slider in 15-minute steps. Placing it there makes it clear that it follows the current filters and sort.
  - Take the visible cards in page order, skip watched ones, and add videos until the minutes are reached. Durations come from the catalog by video id.
  - The browse page loads more cards as you scroll. If the loaded cards run out before reaching the target, either scroll to load more or stop and say "only X min available with these filters."
  - Then simplify the popup: point it at the browse page, or keep it only as a shortcut that opens the browse page.

## Engineering

- [ ] **Check every feature on Dreaming French** (`app.dreaming.com/french/…`). The code was written to support both languages but has only been tested on Spanish.
  - Pages: the Transcript button and menu on `/french/watch`, plus "Transcribe next N min" and "Transcribe multiple videos" on `/french/browse`. Is the markup (data-testid hooks) the same as on the Spanish site?
  - Data: does the `fr` catalog (`/videos/prod/fr.json`) have the same fields? Do `watchedVideo?language=fr` and the subtitles behave the same way?
  - Theater mode on French watch pages, including the sidebar collapse.
  - Stills: are French videos on the same CDN, with a `play_480p.mp4`?
  - Popup: the word-history section follows the language of the most recent Dreaming tab. Check French, and decide whether to show both languages at once. "Go to the Browse page" defaults to `/spanish/` when no tab is open.
  - **Word splitting for French.** The tokenizer splits on apostrophes and hyphens:
    - *l'homme* → *l* + *homme* is fine.
    - *aujourd'hui* → *aujourd* + *hui* and *peut-être* → *peut* + *être* are wrong.
    - Probably keep known elisions (l', d', j', qu', n', s', c', m', t') as separate words and keep everything else whole.
  - French punctuation: there's a space before `? ! : ;`, and quotes are « ». Check that sentence detection, name detection and the sentence excerpts still work.
  - Word history is per language (`words:fr`). Confirm a French sync doesn't touch the Spanish one.

- [ ] Firefox build script: copy the folder and swap `background.service_worker` for `background.scripts`. Chrome warns about `scripts` in MV3 and Firefox doesn't support `service_worker`, so one manifest can't serve both cleanly.

## Before publishing

- [ ] Replace the placeholder Firefox (gecko) id in `manifest.json`.
- [ ] **Resolve Dreaming's terms of use before submitting** (<https://www.dreaming.com/termsofuse>, updated Dec 28, 2026). Read on Dec 29. Possible conflicts:
  - **"Collect it"** bans robots, scrapers or other automated tools that gather videos or subtitles. The word-history sync and "Transcribe next N min" fetch subtitles automatically.
  - **"Copy"** bans saving videos or their sound outside the app, including tools that download videos. Stills copy frames from the video files.
  - **"Build on it"** bans publishing transcripts or word lists. Exports are personal, and the terms allow "taking notes for your own learning", but a tool built around exports is grey.
  - **"Use it for artificial intelligence"** bans training AI or building AI products with the content. "Copy with a prompt" pastes a transcript into the user's own AI chat. That isn't training, but it's close.
  - **Names:** "for Dreaming" plus "Unofficial" shouldn't suggest endorsement. Keep it that way, and never use their logo.
  - Best path: ask Dreaming for written permission, or for their view, describing exactly what the extension does. Fall back to trimming features.
- [x] Host PRIVACY.md publicly (the repo is public).
- [ ] Take the store screenshots (see RELEASING.md).

## Later

- [x] Optional video stills in transcripts (popup setting; PDF, Web page and Open).
- [ ] Stills in Markdown exports? They would have to be separate image files or very large inline data, so they're skipped for now.
