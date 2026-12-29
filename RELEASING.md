# Releasing

## Every release

1. **Check Dreaming's terms** at <https://www.dreaming.com/termsofuse>. If the "Last updated" date changed since the one noted in [STORE.md](STORE.md#terms-of-use), read it again before shipping.
2. **Build the package:**
   ```sh
   python3 tools/release.py patch     # or minor / major; no argument rebuilds the current version
   ```
   The script:
   - bumps the version in `manifest.json`
   - regenerates `_locales`
   - runs the tests
   - checks the package (no missing files, no remote code, description ≤ 132 characters)
   - writes `dist/transcripts-for-dreaming-<version>-chrome.zip`, without the Firefox-only manifest keys
   - writes the Firefox zip too, once the gecko id is set
   - prints the commits since the last tag, to use as release notes

   It never commits, tags or uploads.
3. **Try the zip.** Unzip it somewhere, load it in `chrome://extensions` (Load unpacked), reload a Dreaming tab and check:
   - the transcript menu on a video
   - "Transcribe next" on Browse
   - the popup
4. **Upload.** Go to the [developer dashboard](https://chrome.google.com/webstore/devconsole), open the item, then **Package → Upload new package**.
   - If features changed, update the description and screenshots from [STORE.md](STORE.md).
   - If permissions changed, update the **Privacy practices** tab.
   - Then **Submit for review**. Reviews usually take a few days.
5. **Commit and tag:**
   ```sh
   git commit -am "Release X.Y.Z"
   git tag vX.Y.Z && git push && git push --tags
   ```
   The script refuses to rebuild a version that is already tagged, so a released version can't be uploaded twice by mistake.

## When the screenshots need redoing

1. Take 1–5 browser screenshots, roughly 1280 px wide.
2. Crop out your name, email and avatar.
3. Put them in `store/raw/`; that folder is ignored by git.
4. Run:
   ```sh
   python3 tools/store_images.py      # → store/screenshot-N.png (1280×800) and store/promo-440x280.png
   ```
   Pillow must be installed (`pip install pillow`).

## First release only

- Fill in the **Store listing** and **Privacy practices** tabs from [STORE.md](STORE.md).
- Put the privacy policy at a public URL. The GitHub repo is private, so a link to `PRIVACY.md` there won't open for reviewers. Use one of these:
  - make the repo public, or
  - paste `PRIVACY.md` into a public GitHub gist.
