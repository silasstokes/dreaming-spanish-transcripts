# Transcripts for Dreaming

An unofficial browser extension that turns Dreaming Spanish and Dreaming French videos into readable transcripts. You can copy them, open them in a tab, or export them as PDF, HTML, plain text or Markdown. Every paragraph links to that moment in the video.

It is not made by or affiliated with Dreaming.

## What it adds

- **Video page:** a **Transcript** button next to the video actions, with the menu items Copy transcript, Open transcript, and Export transcript ▸ PDF / Web page / Plain text / Markdown.
- **Browse page, "Transcribe next [1 hr]":** type any length of time (`45`, `15m`, `1.5h`, `1hr 30min`, `1:30`, also Spanish and French units, up to 12 hours). The last value is remembered. It takes the next unwatched videos in the list exactly as you've filtered and sorted it on Dreaming, outlines them on the page, and offers Copy, Open or Export.
- **Browse page, "Transcribe multiple videos":** a selection mode like the iOS Photos one. Tap cards to select them, then use the bar at the bottom to Copy, Open or Export. Press Esc or ✕ to leave.
- **Theater mode (optional):** the left menu shrinks to its icons, the video fills the width of the page, and the playlist moves below it. Switch it on with the **Theater mode** button next to the video or in the popup; both stay in sync.
- **New and rare words:** transcripts list the words you've never heard in a video you've watched (new) and words heard in fewer than N watched videos (rare). Each comes with the sentence and a link to the exact moment, and is underlined in the text. The watch menu shows "14 new · 9 rare". Word forms are not merged: *hablo* and *hablaba* are separate words. Build the word history once from the popup.
  - **Under the video:** a "New and rare words" panel. Click a word to jump to where it's said; collapsing it is remembered.
  - **On browse cards:** a small words button opens that video's new and rare words without leaving the page.
  - **Copy vocab** (in the Transcript menu and the panels): copies `New`, the words, a blank line, `Rare`, the words.
  - **"Vocab for next [1 hr]"**, with its own remembered length, on the browse page: the words to know for your upcoming videos, merged and sorted by how many of the videos use them. Copy them, or download a CSV (word, type, counts, sentence, video, timestamp link) for Anki or a spreadsheet.
- **Copy with a prompt (optional):** adds "Copy transcript with prompt" next to every Copy. It copies a prompt, a `---` divider and the transcript, ready to paste into ChatGPT, Claude or another AI chat. Built-in prompts: Quiz me, Talk with me about it, Key vocabulary and Simple summary, in the interface language with the video's language filled in. You can also write your own in the popup.
- **Video stills (optional):** a frame from the video above a paragraph every 15 seconds, 30 seconds, 1 minute or 2 minutes. Stills appear in PDF, Web page and Open. Turn them on in the popup.
- **Toolbar popup:** settings (theater mode, copy with a prompt, stills), a shortcut to the Browse page, and the export history, which you can download as CSV.
- **Transcript tab:** Copy, Export and Save as PDF (the browser's print dialog).
- **Interface languages:** English, Spanish and French. The extension follows the browser's language.

## Install for development (Chrome / Edge / Brave)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder (the one containing `manifest.json`).
3. Reload any Dreaming tab that was already open.
4. After you edit code, click the reload icon on the extension card, then reload the Dreaming tab.

### Firefox (121+)

Firefox doesn't support `background.service_worker`. Before loading, change the `background` entry in `manifest.json` to `"scripts": ["src/background.js"]`; a Firefox build script that does this automatically is on the TODO list. Then open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and pick `manifest.json`. Before you publish to Firefox, replace the placeholder `browser_specific_settings.gecko.id` in `manifest.json`.

## Project layout

```
manifest.json
_locales/{en,es,fr}/messages.json   generated, do not edit by hand
src/core.js         pure logic: VTT parsing, picking videos, rendering text/MD/HTML (unit-tested)
src/shared.js       translation helpers, history, export actions
src/api.js          calls to app.dreaming.com using the logged-in tab's token
src/content.js/.css buttons, menus, selection mode and "next N min" injected into Dreaming
src/stills.js       grabs video frames with a hidden <video> + canvas
src/words.js        word history: slow background sync of watched videos' word counts
src/background.js   opens the transcript tab
src/popup.*         toolbar popup
src/transcript.*    the transcript / print page
tools/build_locales.py   source of truth for every UI string
tests/              node --test
```

## Common tasks

```sh
node --test tests/*.test.js          # run the tests (the folder form fails on Node 25)
python3 tools/build_locales.py       # regenerate _locales after editing strings
```

**Adding a language.** Add its code to `LANGS` in `tools/build_locales.py`, add a translation to every row, and run the script. The tests check that every locale has the same keys and placeholders.

**Adding a site language** (for example, if Dreaming launches another course). Add it to `LANGUAGES` in `src/core.js`, plus a `lang_xx` string.

## How it works

- The extension runs inside your logged-in Dreaming tab. It reads the same login token the site uses and calls the same endpoints the site calls: the public video catalog, your watched list, and each video's subtitles.
- Per-video requests go one at a time, at least 300 ms apart.
- "Transcribe next N min" reads the browse list in page order. The list is virtualized, meaning only cards near the screen exist, so the extension scrolls from the top until it has enough videos, then puts your scroll position back.
- Word history: for each watched video, the extension fetches the subtitles once, ever, and adds 1 to each distinct word's count. Only `{ word: count }` and the list of counted video ids are stored, not transcripts.
  - It runs one request every 2 seconds, so 500 videos take about 20 minutes.
  - On a server error or rate limit it waits 10 minutes.
  - It checks for newly watched videos at most hourly.
  - It's coordinated through `wordSync:<lang>` in storage: the popup sets `queued`/`paused`, and one Dreaming tab claims the sync with a heartbeat.
  - Measured cost: about 3 KB and 210 ms of server time per video.
- Stills: Dreaming's video files are on a CDN that allows cross-origin reads. A hidden `<video>` loads the 480p file, seeks to each chosen paragraph, and a canvas copies the frame as a roughly 20 KB JPEG. The browser fetches only the byte ranges around each frame. In testing, 16 stills across 3 videos took 7 seconds.
- Transcripts are built in the tab and handed to the transcript page through `chrome.storage.local`. Only the last 5 are kept.

See [PRIVACY.md](PRIVACY.md).

## Publishing checklist

- [ ] Replace the gecko id placeholder (Firefox only).
- [ ] Take store screenshots (1280×800): the video menu, browse selection mode, the popup, and the transcript page.
- [ ] Host PRIVACY.md somewhere public and link it in the store listing.
- [ ] Zip the folder contents, excluding `tests/` and `tools/`: `zip -r ../transcripts.zip manifest.json _locales icons src`
