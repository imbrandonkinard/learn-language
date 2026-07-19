(function () {
  if (window.__llPageCapture) return;
  window.__llPageCapture = true;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'LL_GET_PAGE_CAPTURE') {
      const source = message.source || detectSourceFromUrl(location.href);
      const result = captureForSource(source, message.field);
      sendResponse({ ok: true, ...result, source, pageUrl: location.href, pageTitle: document.title });
      return true;
    }
  });

  function captureForSource(source, field) {
    const selection = String(window.getSelection?.()?.toString() || '').trim();

    if (source === 'wehewehe') {
      return captureWehewehe(selection);
    }
    if (source === 'newspaper') {
      return captureNewspaper(selection, field);
    }
    return captureGeneric(selection, field);
  }

  function captureWehewehe(selection) {
    // Greenstone dictionary entry page (hdict)
    const headword =
      selection ||
      textOf('h2') ||
      textOf('.documentTitle') ||
      textOf('#title') ||
      textOf('b');

    let definition = '';
    const entry =
      document.querySelector('.documentContent') ||
      document.querySelector('#text') ||
      document.querySelector('.text') ||
      document.querySelector('blockquote');

    if (entry) {
      definition = entry.innerText.trim().split('\n').slice(0, 6).join(' ').slice(0, 500);
    }

    if (!definition) {
      const paras = [...document.querySelectorAll('p')]
        .map((p) => p.innerText.trim())
        .filter((t) => t.length > 20 && !t.startsWith('Copyright'));
      definition = paras[0] || '';
    }

    if (!headword && !definition) {
      return { front: selection, back: '', notes: 'Select a word or open a dictionary entry page.' };
    }

    return {
      front: headword || selection,
      back: definition || '',
      notes: `Wehewehe — ${location.href}`,
      language: { from: 'haw', to: 'en' },
      study: { language: 'haw', lesson: 'Wehewehe', activity: 'entry', words: [headword || selection].filter(Boolean) },
    };
  }

  function captureNewspaper(selection, field) {
    const headline =
      textOf('h1') ||
      textOf('[data-testid="headline"]') ||
      textOf('article h1') ||
      document.title;

    const clipNote = `${document.title} — ${location.href}`;

    if (field === 'front') {
      return { front: selection || headline, back: '', notes: clipNote };
    }
    if (field === 'back') {
      return { front: '', back: selection, notes: clipNote };
    }
    if (field === 'notes') {
      return { front: '', back: '', notes: selection || clipNote };
    }

    // Default: selection as front, headline as context in notes
    return {
      front: selection || headline,
      back: '',
      notes: clipNote,
      study: { lesson: headline, activity: 'clip' },
    };
  }

  function captureGeneric(selection, field) {
    if (field === 'back') return { back: selection };
    if (field === 'notes') return { notes: selection || `${document.title} — ${location.href}` };
    return {
      front: selection,
      back: '',
      notes: `${document.title} — ${location.href}`,
    };
  }

  function textOf(selector) {
    const el = document.querySelector(selector);
    return el?.innerText?.trim() || '';
  }
})();
