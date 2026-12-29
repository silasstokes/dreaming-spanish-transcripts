// The transcript page: shows a transcript handed over by the content script or popup,
// with Copy, Export and Save as PDF. Opened with ?job=<id>, plus &print=1 to open the print dialog.

(async () => {
  const { t, fmt } = DST;
  const $ = (id) => document.getElementById(id);

  document.documentElement.lang = chrome.i18n.getUILanguage();
  document.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n); });

  const params = new URLSearchParams(location.search);
  const doc = await DST.loadJob(params.get('job'));
  const notice = (text) => {
    $('notice').textContent = text;
    $('notice').hidden = false;
  };

  if (!doc) {
    document.title = t('extName');
    $('summary').textContent = t('extName');
    notice(t('errJobMissing'));
    document.querySelectorAll('.tb-btn').forEach((b) => { b.disabled = true; });
    return;
  }

  // Rendered by core.renderBody, which escapes every value from the API.
  document.title = doc.title;
  $('doc-css').textContent = DSTCore.DOC_CSS;
  $('doc').innerHTML = DSTCore.renderBody(doc, t, fmt);
  $('summary').textContent = doc.title;

  const copyAs = (format, doneKey) => async () => {
    try {
      await DST.exportDoc(doc, format);
      notice(t(doneKey, fmt(doc.words)));
    } catch {
      notice(t('errCopyFailedPage'));
    }
  };
  $('copy').addEventListener('click', copyAs('copy', 'toastCopied'));
  $('copy-prompt').addEventListener('click', copyAs('prompt', 'toastCopiedPrompt'));
  $('copy-prompt').hidden = !(await DST.getSettings()).promptCopy;

  const menu = $('export-menu');
  const setMenu = (open) => {
    menu.hidden = !open;
    $('export').setAttribute('aria-expanded', String(open));
  };
  $('export').addEventListener('click', (e) => {
    e.stopPropagation();
    setMenu(menu.hidden);
  });
  document.addEventListener('click', () => setMenu(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
  menu.querySelectorAll('[data-format]').forEach((b) => b.addEventListener('click', async () => {
    setMenu(false);
    await DST.exportDoc(doc, b.dataset.format);
  }));

  // Save as PDF = the browser's print dialog. The page's print styles hide the toolbar.
  const printNow = () => {
    $('tip').hidden = false;
    window.print();
  };
  $('pdf').addEventListener('click', async () => {
    await DST.addHistory(doc, 'pdf');
    printNow();
  });
  if (params.get('print') === '1') {
    // The export was already recorded by whoever opened this tab.
    if (document.fonts?.ready) await document.fonts.ready;
    setTimeout(printNow, 300);
  }
})();
