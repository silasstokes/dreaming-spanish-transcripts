// Video stills: a frame from the video above some paragraphs of a transcript.
//
// How: Dreaming's video files are served by a CDN that allows cross-origin reads, so a hidden
// <video> can seek to a time and a canvas can copy the frame. The browser fetches only the byte
// ranges it needs around each frame, not the whole video.
// Politeness: one video and one seek at a time, from the smaller 480p file when there is one.

const DSTStills = (() => {
  const WIDTH = 480;               // px; plenty for a still printed about 9 cm wide
  const QUALITY = 0.72;
  const TIMEOUT_MS = 20000;

  // "…/play_720p.mp4" -> try "…/play_480p.mp4" first (about half the bytes), then the original.
  function sources(src) {
    const small = src.replace(/play_\d+p\.mp4(\?|$)/, 'play_480p.mp4$1');
    return small !== src ? [small, src] : [src];
  }

  function waitFor(target, event, ms = TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      const done = (fn, value) => {
        clearTimeout(timer);
        target.removeEventListener(event, onOk);
        target.removeEventListener('error', onErr);
        fn(value);
      };
      const onOk = () => done(resolve);
      const onErr = () => done(reject, new Error('STILL_LOAD'));
      const timer = setTimeout(() => done(reject, new Error('STILL_TIMEOUT')), ms);
      target.addEventListener(event, onOk);
      target.addEventListener('error', onErr);
    });
  }

  function release(video) {
    video.removeAttribute('src');
    video.load();   // stops any further downloading
  }

  async function openVideo(src) {
    for (const url of sources(src)) {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';   // needed to read pixels from another origin
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.src = url;
      try {
        await waitFor(video, 'loadedmetadata');
        return video;
      } catch {
        release(video);
      }
    }
    return null;
  }

  async function frameAt(video, seconds) {
    video.currentTime = Math.min(Math.max(0, seconds), Math.max(0, video.duration - 0.25));
    await waitFor(video, 'seeked');
    const scale = Math.min(1, WIDTH / (video.videoWidth || WIDTH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((video.videoWidth || WIDTH) * scale);
    canvas.height = Math.round((video.videoHeight || WIDTH * 0.5625) * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', QUALITY);
  }

  // Adds `still` (a JPEG data URL) to some paragraphs of each video in `doc`, in place.
  // A video whose file can't be read just gets no stills; the transcript is still fine.
  // onProgress(done, total) counts stills; isCancelled() is checked before each one.
  async function add(doc, { gapSec = 30, onProgress, isCancelled } = {}) {
    const plan = doc.videos.map((v) => ({
      v,
      indexes: v.videoSrc ? DSTCore.stillIndexes(v.paragraphs, gapSec).filter((i) => !v.paragraphs[i].still) : [],
    }));
    const total = plan.reduce((sum, p) => sum + p.indexes.length, 0);
    let done = 0;
    onProgress?.(done, total);
    for (const { v, indexes } of plan) {
      if (!indexes.length) continue;
      if (isCancelled?.()) throw new Error('CANCELLED');
      const doneAfter = done + indexes.length;
      const video = await openVideo(v.videoSrc);
      try {
        for (const i of indexes) {
          if (isCancelled?.()) throw new Error('CANCELLED');
          if (video) {
            try {
              v.paragraphs[i].still = await frameAt(video, v.paragraphs[i].start + 0.5);
            } catch (e) {
              if (e?.name === 'SecurityError') break;   // the CDN stopped allowing reads: skip this video
            }
          }
          onProgress?.(++done, total);
        }
      } finally {
        if (video) release(video);
      }
      done = doneAfter;   // also counts stills skipped after a failure
      onProgress?.(done, total);
    }
  }

  return { add, sources };
})();
