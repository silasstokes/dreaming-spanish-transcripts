// Background worker: opens the transcript page in a new tab (content scripts can't open extension pages).

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'OPEN_TRANSCRIPT') return false;
  const url = chrome.runtime.getURL(`src/transcript.html?job=${encodeURIComponent(msg.job)}${msg.print ? '&print=1' : ''}`);
  const opts = { url };
  if (sender.tab) {
    opts.index = sender.tab.index + 1;
    opts.openerTabId = sender.tab.id;
  }
  chrome.tabs.create(opts).then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String(e) }));
  return true;
});
