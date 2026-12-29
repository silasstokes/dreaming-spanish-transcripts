# Chrome Web Store listing

These are the answers for the developer dashboard. Keep them in step with the extension.

## Store listing tab

- **Name:** comes from the manifest ("Transcripts for Dreaming").
- **Summary:** comes from the manifest (`extDescription`).
- **Category:** Education.
- **Language:** English. The es and fr listings are filled from `_locales` automatically.
- **Images:**
  - Icon: 128×128, taken from the package.
  - Screenshots: 1280×800, made with `tools/store_images.py`.
  - Small promo tile: 440×280, `store/promo-440x280.png`.
- **Description:**

> An unofficial companion for Dreaming Spanish and Dreaming French. It is not made by, endorsed by or affiliated with Dreaming.
>
> TRANSCRIPTS
> • Read a video's subtitles as a clean transcript: paragraphs, with each one linked to that moment in the video.
> • Copy it, open it in a tab, print it, or save it as PDF, web page, plain text or Markdown.
> • Optional: add a still from the video every 15 s to 2 min.
>
> NEW AND RARE WORDS
> • The extension counts the words in the videos you've already watched. It then marks the words in a new video that you have never heard ("new") or have heard only a few times ("rare").
> • You can see them under the video, on the video cards on the Browse page, and in the transcript.
> • "Copy vocab" copies them as a plain list.
>
> PLAN AHEAD
> • On the Browse page, type a length of time ("1 hr", "45 min") to get the transcripts or the vocab list for your next videos. It uses the filters and sort order you've set.
>
> ALSO
> • Theater mode: a wider video, with the sidebar collapsed.
> • Copy with a prompt: paste a transcript into your AI chat with a quiz or conversation prompt.
>
> PRIVACY
> Everything stays in your browser. There is no server, no analytics and no tracking.

## Privacy practices tab

- **Single purpose:** Helps Dreaming Spanish/French learners study the videos they watch on app.dreaming.com, as transcripts and lists of new words.
- **Permission justifications:**
  - **storage:** Saves settings, the word counts from watched videos, and the last few transcripts so a transcript tab survives a reload.
  - **unlimitedStorage:** The word history grows with the number of videos watched (about 7 KB per 100 videos). This permission keeps it from hitting the default storage limit for heavy users.
  - **Host permission `https://app.dreaming.com/*`:** The extension adds its buttons to Dreaming's pages and reads subtitles and the watched list from the same endpoints the site uses, with the user's own login.
- **Remote code:** No. All code is in the package.
- **Data usage:**
  - Tick these categories:
    - **Authentication information:** the Dreaming login token, used only for requests to app.dreaming.com.
    - **Web history:** the Dreaming watched-videos list.
    - **Website content:** subtitles.
  - Nothing leaves the browser except those requests. Declaring more than strictly needed is safer than a reviewer finding something undeclared.
  - Tick all three certifications: no sale, no unrelated use, no creditworthiness.
- **Privacy policy URL:** <https://github.com/silasstokes/dreaming-spanish-transcripts/blob/main/PRIVACY.md>

## Notes for the reviewer (Distribution → test instructions)

> Needs a Dreaming account. A free account at app.dreaming.com works with the free videos.
> 1. Open any video → click "Transcript" above the video → "Copy transcript" or "Open transcript".
> 2. Browse page → "Transcribe next 1 hr" (under the filters) → Open.
> 3. Toolbar popup → "Build word history" to try the new/rare-words features (it fetches about 1 video every 2 s).

## Terms of use

Read on Dec 29, 2026; the terms were last updated Dec 28, 2026. Source: <https://www.dreaming.com/termsofuse>. Open questions are tracked in TODO.md.
