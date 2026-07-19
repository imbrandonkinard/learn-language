(function () {
  const SOURCE = 'learn-languages-extension';
  let appHydrated = false;

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (data?.source === SOURCE && data.type === 'LL_APP_READY' && data.hydrated) {
      appHydrated = true;
    }
  });

  function requestAppReady(timeoutMs) {
    return new Promise((resolve) => {
      if (appHydrated) {
        resolve(true);
        return;
      }

      const onReady = (event) => {
        if (event.source !== window) return;
        const data = event.data;
        if (data?.source === SOURCE && data.type === 'LL_APP_READY' && data.hydrated) {
          appHydrated = true;
          cleanup();
          resolve(true);
        }
      };

      const timer = setTimeout(() => {
        cleanup();
        resolve(appHydrated);
      }, timeoutMs);

      function cleanup() {
        window.removeEventListener('message', onReady);
        clearTimeout(timer);
      }

      window.addEventListener('message', onReady);
      window.postMessage({ source: SOURCE, type: 'LL_EXTENSION_READY_CHECK' }, '*');
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'LL_EXTENSION_PING') {
      requestAppReady(500).then((ready) => {
        sendResponse({ ok: true, ready });
      });
      return true;
    }

    if (message?.type !== 'LL_EXTENSION_IMPORT') return;

    const payload = message.payload;
    if (!payload?.cards?.length) {
      sendResponse({ ok: false, error: 'No cards in payload' });
      return;
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      sendResponse(result);
    };

    const onReply = (event) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== SOURCE || data.type !== 'LL_IMPORT_RESULT') return;
      window.removeEventListener('message', onReply);
      finish({ ok: true, result: data.result });
    };

    window.addEventListener('message', onReply);

    (async () => {
      await requestAppReady(45000);

      window.postMessage(
        {
          source: SOURCE,
          type: 'LL_IMPORT_CARDS',
          payload,
        },
        '*',
      );
    })();

    setTimeout(() => {
      window.removeEventListener('message', onReply);
      finish({
        ok: false,
        error: 'Timed out waiting for app. Open Learn Languages (npm run web) and try again.',
      });
    }, 60000);

    return true;
  });
})();
