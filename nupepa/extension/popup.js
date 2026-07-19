const statusEl = document.getElementById('status');
const fetchBtn = document.getElementById('fetch');
const fetchAllBtn = document.getElementById('fetchAll');
const openBtn = document.getElementById('open');

function setStatus(text) {
  statusEl.textContent = text;
}

fetchBtn.addEventListener('click', () => {
  const now = new Date();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  setStatus(`Fetching ${month}/${day} across years… (this can take a while)`);
  fetchBtn.disabled = true;
  fetchAllBtn.disabled = true;
  chrome.runtime.sendMessage(
    { type: 'NUPEPA_FETCH_THIS_DAY', month, day, useCachedMonths: true },
    (response) => {
      fetchBtn.disabled = false;
      fetchAllBtn.disabled = false;
      if (chrome.runtime.lastError) {
        setStatus(chrome.runtime.lastError.message);
        return;
      }
      if (!response?.ok) {
        setStatus(response?.error || 'Fetch failed');
        return;
      }
      const r = response.result;
      const n = r?.issues?.length ?? 0;
      const cached = r?.yearsFromCache ?? 0;
      const scraped = r?.yearsNewlyScraped ?? 0;
      setStatus(
        `Done: ${n} issue(s) · ${cached} from cache · ${scraped} newly scraped. Open the app Nupepa tab.`,
      );
    },
  );
});

fetchAllBtn.addEventListener('click', () => {
  setStatus('Fetch all started — scraping every missing year/month once. Leave Chrome open.');
  fetchBtn.disabled = true;
  fetchAllBtn.disabled = true;
  chrome.runtime.sendMessage({ type: 'NUPEPA_FETCH_ALL' }, (response) => {
    fetchBtn.disabled = false;
    fetchAllBtn.disabled = false;
    if (chrome.runtime.lastError) {
      setStatus(chrome.runtime.lastError.message);
      return;
    }
    if (!response?.ok) {
      setStatus(response?.error || 'Fetch all failed');
      return;
    }
    const r = response.result;
    setStatus(
      `Fetch all done: ${r.monthsFromCache} cached · ${r.monthsNewlyScraped} new · ${r.issueCount} issue(s)` +
        (r.errors?.length ? ` · ${r.errors.length} error(s)` : ''),
    );
  });
});

openBtn.addEventListener('click', () => {
  chrome.tabs.create({
    url: 'https://www.nupepa.org/?a=cl&cl=CL2&e=-------en-20--1--txt-txIN%7CtxNU%7CtxTR%7CtxTI---------',
  });
});

chrome.storage.local.get(['nupepaLastThisDay', 'nupepaLastFetchAll', 'nupepaFetchProgress'], (data) => {
  const progress = data.nupepaFetchProgress;
  if (progress && !progress.done) {
    setStatus(
      `In progress: ${progress.completed}/${progress.total}` +
        (progress.currentYear
          ? ` (${progress.currentYear}-${String(progress.currentMonth || '').padStart(2, '0')})`
          : ''),
    );
  } else if (data.nupepaLastFetchAll) {
    const last = data.nupepaLastFetchAll;
    setStatus(
      `Last fetch all: ${last.monthsNewlyScraped} new · ${last.issueCount} issue(s)`,
    );
  } else if (data.nupepaLastThisDay?.issues) {
    const last = data.nupepaLastThisDay;
    setStatus(`Last fetch: ${last.month}/${last.day} → ${last.issues.length} issue(s)`);
  }
});

// Live progress while popup is open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.nupepaFetchProgress) return;
  const progress = changes.nupepaFetchProgress.newValue;
  if (!progress || progress.done) return;
  setStatus(
    `In progress: ${progress.completed}/${progress.total}` +
      (progress.currentYear
        ? ` (${progress.currentYear}-${String(progress.currentMonth || '').padStart(2, '0')})`
        : ''),
  );
});
