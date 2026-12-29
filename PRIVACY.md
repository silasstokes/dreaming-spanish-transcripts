# Privacy policy: Transcripts for Dreaming

_Last updated: December 29, 2026_

Transcripts for Dreaming does not collect, sell or share any personal data. There is no server, and there are no analytics or tracking.

## What the extension accesses

- **Your Dreaming login token.** The extension reads it from the Dreaming tab you are already logged into. It uses the token only to ask app.dreaming.com for your watched videos and for video subtitles, the same requests the Dreaming site makes. The token never leaves that tab, and the extension does not store or send it anywhere else.
- **Video information and subtitles from app.dreaming.com.** These are used to build the transcript you asked for.
- **Subtitles of videos you've watched, only if you build the word history.** They're read once each, slowly, to count which words you've heard. Only the counts are kept.
- **Video files, only if you turn on video stills.** The extension reads small parts of the video from Dreaming's video CDN to copy a few frames into your transcript. Nothing is sent to the CDN except the normal request for the video.

## What is stored, and where

Everything is stored only in your browser (`chrome.storage.local`):

- **Settings:** your choices in the popup (stills, theater mode, prompt, new/rare words) and the last lengths of time you typed.
- **Word history:** for each language, how many of your watched videos contained each word, plus which videos were counted. It never contains transcript text. You can delete it in the popup.
- **Export history:** the date, title, number of videos, minutes, word count and format of each export. It never contains transcript text. You can view it, download it or clear it from the popup.
- **Recent transcripts:** the last 5, kept so that reloading a transcript tab still works. Older ones are deleted automatically.

Uninstalling the extension removes all of this.

## Network requests

The extension contacts only `https://app.dreaming.com`, plus Dreaming's own video CDN when stills are on. Files you export are saved by your browser to your computer.

## Contact

Open an issue on the project's repository.
