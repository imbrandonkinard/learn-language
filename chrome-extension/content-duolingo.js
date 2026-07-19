(function () {
  const LL_DUOLINGO_CAPTURE_BUILD = globalThis.LL_DUOLINGO_CAPTURE_BUILD || '1.6.60';

  function fillInH() {
    return globalThis.LL_FILL_IN_HELPERS || {};
  }

  function translateInputH() {
    return globalThis.LL_TRANSLATE_INPUT_HELPERS || {};
  }

  function teardownPreviousCapture() {
    if (typeof globalThis.__llDuolingoCaptureTeardown === 'function') {
      try {
        globalThis.__llDuolingoCaptureTeardown();
      } catch {
        // ignore
      }
    }
    if (globalThis.__llDuolingoOriginalFetch) {
      try {
        globalThis.fetch = globalThis.__llDuolingoOriginalFetch;
      } catch {
        // ignore
      }
      delete globalThis.__llDuolingoOriginalFetch;
    }
  }

  teardownPreviousCapture();

  globalThis.__llDuolingoCaptureBuild = LL_DUOLINGO_CAPTURE_BUILD;
  globalThis.__llSaveCardClickGen = (globalThis.__llSaveCardClickGen || 0) + 1;
  const SAVE_CARD_CLICK_GEN = String(globalThis.__llSaveCardClickGen);

  let sessionContext = {};
  const SKILL_PATH_STORAGE_KEY = 'll-skill-path-context';
  try {
    const rawSkillPath = sessionStorage.getItem(SKILL_PATH_STORAGE_KEY);
    if (rawSkillPath) sessionContext.skillPath = JSON.parse(rawSkillPath);
  } catch {
    // ignore
  }
  let extensionDisconnected = false;
  const activityDisposables = [];
  const lifecycleDisposables = [];
  const messageListenerGeneration =
    (globalThis.__llDuolingoListenerGen = (globalThis.__llDuolingoListenerGen || 0) + 1);
  let capturePort = null;

  function trackActivityDisposable(dispose) {
    activityDisposables.push(dispose);
  }

  function trackLifecycleDisposable(dispose) {
    lifecycleDisposables.push(dispose);
  }

  function removeCaptureButton() {
    document.getElementById('ll-capture-btn')?.remove();
  }

  function stopCaptureActivity() {
    extensionDisconnected = true;
    while (activityDisposables.length) {
      const dispose = activityDisposables.pop();
      try {
        dispose();
      } catch {
        // ignore
      }
    }
    capturePort = null;
    markCaptureButtonStale();
    showStaleBanner();
    mountCaptureButton();
  }

  function fullTeardown() {
    stopCaptureActivity();
    while (lifecycleDisposables.length) {
      const dispose = lifecycleDisposables.pop();
      try {
        dispose();
      } catch {
        // ignore
      }
    }
    removeCaptureButton();
    document.getElementById('ll-capture-stale-banner')?.remove();
  }

  function registerCaptureTeardown() {
    globalThis.__llDuolingoCaptureTeardown = () => {
      fullTeardown();
    };
  }

  registerCaptureTeardown();

  function runtimeContextValid() {
    try {
      return Boolean(chrome.runtime.id);
    } catch {
      return false;
    }
  }

  function markExtensionDisconnected() {
    if (extensionDisconnected) return;
    extensionDisconnected = true;
    while (activityDisposables.length) {
      const dispose = activityDisposables.pop();
      try {
        dispose();
      } catch {
        // ignore
      }
    }
    capturePort = null;
    markCaptureButtonStale();
    showStaleBanner();
    mountCaptureButton();
  }

  function connectCapturePort() {
    if (!runtimeContextValid()) {
      markExtensionDisconnected();
      return;
    }
    try {
      if (capturePort) {
        try {
          capturePort.disconnect();
        } catch {
          // ignore
        }
        capturePort = null;
      }
      capturePort = chrome.runtime.connect({ name: 'll-duolingo' });
      capturePort.onDisconnect.addListener(() => {
        capturePort = null;
        if (!runtimeContextValid()) {
          markExtensionDisconnected();
          return;
        }
        setTimeout(() => connectCapturePort(), 1200);
      });
      trackActivityDisposable(() => {
        try {
          capturePort?.disconnect();
        } catch {
          // ignore
        }
        capturePort = null;
      });
    } catch {
      if (!runtimeContextValid()) markExtensionDisconnected();
    }
  }

  function extensionContextValid() {
    return runtimeContextValid();
  }

  function isContextInvalidatedError(err) {
    return /extension context invalidated/i.test(String(err?.message || err || ''));
  }

  function isExtensionDisconnectError(err) {
    const msg = String(err?.message || err || '');
    return (
      isContextInvalidatedError(err) ||
      /receiving end does not exist/i.test(msg) ||
      /message port closed/i.test(msg)
    );
  }

  function extensionErrorMessage(err) {
    const msg = String(err?.message || err || '');
    if (isExtensionDisconnectError(err)) {
      return 'Extension was reloaded — refresh this Duolingo tab (F5)';
    }
    return msg || 'Extension unavailable';
  }

  function sendExtensionMessage(message) {
    if (!runtimeContextValid()) {
      markExtensionDisconnected();
      return Promise.resolve({
        ok: false,
        added: 0,
        error: 'Extension was reloaded — refresh this Duolingo tab (F5)',
      });
    }

    let pending;
    try {
      pending = chrome.runtime.sendMessage(message);
    } catch (err) {
      if (isContextInvalidatedError(err)) markExtensionDisconnected();
      return Promise.resolve({ ok: false, added: 0, error: extensionErrorMessage(err) });
    }

    return Promise.resolve(pending)
      .then((response) => {
        if (isContextInvalidatedError(response)) markExtensionDisconnected();
        return response || { ok: false, added: 0, error: 'Extension background did not respond' };
      })
      .catch((err) => {
        if (isContextInvalidatedError(err)) markExtensionDisconnected();
        return { ok: false, added: 0, error: extensionErrorMessage(err) };
      });
  }

  window.addEventListener(
    'unhandledrejection',
    (event) => {
      if (isContextInvalidatedError(event.reason)) {
        event.preventDefault();
        markExtensionDisconnected();
      }
    },
    true,
  );

  window.addEventListener(
    'error',
    (event) => {
      if (isExtensionDisconnectError(event.error)) {
        event.preventDefault();
        markExtensionDisconnected();
      }
    },
    true,
  );

  function safeLangCode(code) {
    try {
      if (typeof normalizeLangCode === 'function') return normalizeLangCode(code);
    } catch {
      // ignore
    }
    const c = String(code || '')
      .trim()
      .toLowerCase();
    if (!c || c === 'unknown') return '';
    return c === 'hw' ? 'haw' : c;
  }

  function markCaptureButtonStale() {
    const btn = document.getElementById('ll-capture-btn');
    if (!btn) return;
    btn.title = 'Extension was reloaded — refresh this Duolingo tab, then save again';
    btn.style.background = '#8a5b00';
  }

  function showStaleBanner() {
    if (document.getElementById('ll-capture-stale-banner')) return;
    const banner = document.createElement('div');
    banner.id = 'll-capture-stale-banner';
    banner.textContent = `Learn Languages extension updated (${LL_DUOLINGO_CAPTURE_BUILD}) — refresh this page (F5) to keep saving cards.`;
    Object.assign(banner.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      right: '0',
      zIndex: '2147483647',
      padding: '10px 16px',
      background: '#8a5b00',
      color: '#fff',
      fontWeight: '600',
      fontSize: '13px',
      textAlign: 'center',
      fontFamily: 'system-ui, sans-serif',
      boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
    });
    const mount = () => {
      if (!document.body) return;
      document.body.prepend(banner);
    };
    if (document.body) mount();
    else document.addEventListener('DOMContentLoaded', mount, { once: true });
  }

  function challengeHeaderEl() {
    return (
      document.querySelector('[data-test="challenge-header"]') ||
      document.querySelector('h1[data-test="challenge"]')
    );
  }

  function challengeHeaderText() {
    return challengeHeaderEl()?.innerText?.trim() || '';
  }

  function challengeChoiceElements(root) {
    const scope = challengeScope(root);
    if (!isQueryableScope(scope)) {
      return [...document.querySelectorAll('[data-test="challenge-choice"]')];
    }
    let els = [...scope.querySelectorAll('[data-test="challenge-choice"]')];
    if (els.length < 2) {
      els = [...document.querySelectorAll('[data-test="challenge-choice"]')];
    }
    return els;
  }

  function challengeRoot() {
    const translateRoot = translateInputH().findTranslateInputRoot?.(document);
    if (translateRoot) return translateRoot;

    const header = challengeHeaderEl();
    if (header) {
      let node = header.parentElement;
      for (let i = 0; i < 8 && node && node !== document.body; i++) {
        if (node.querySelectorAll('[data-test="challenge-choice"]').length >= 2) return node;
        node = node.parentElement;
      }
    }
    const marked = document.querySelector('[data-test="challenge"]');
    if (marked?.querySelectorAll('[data-test="challenge-choice"]').length >= 2) return marked;
    return marked || document.body || document.documentElement;
  }

  function challengeScope(root) {
    return root || challengeRoot();
  }

  function isQueryableScope(scope) {
    return Boolean(scope && typeof scope.querySelector === 'function');
  }

  function challengeWordsFromNode(obj) {
    const t =
      textFrom(obj.learningToken) ||
      textFrom(obj.lexeme) ||
      textFrom(obj.word) ||
      textFrom(obj.token);
    return t ? [t] : [];
  }

  function withStudy(card, meta, activity) {
    const activityId = activity || card.activity || card.questionType;
    const words = card.challengeWords || card.words || challengeWordsFromNode(card._challenge || {});
    return attachStudyToCard({ ...card, activity: activityId, challengeWords: words }, meta);
  }

  function updateSessionFromJson(data, depth) {
    if (!data || typeof data !== 'object' || (depth ?? 0) > 8) return;
    const d = depth ?? 0;

    const skill =
      data.skill_title ||
      data.skillTitle ||
      data.skill_name ||
      data.skillName ||
      (typeof data.skill === 'string' ? data.skill : data.skill?.name);
    if (skill) sessionContext.skill = String(skill);

    const order =
      data.skill_index ??
      data.skillIndex ??
      data.index ??
      data.skill_order ??
      data.skillOrder;
    if (order != null && !Number.isNaN(Number(order))) {
      sessionContext.lessonOrder = Number(order);
      if (skill) {
        sessionContext.skillOrderByName = sessionContext.skillOrderByName || {};
        sessionContext.skillOrderByName[String(skill)] = Number(order);
      }
    }

    const learning =
      data.learning_language ||
      data.learningLanguage ||
      data.target_language ||
      data.targetLanguage;
    if (learning) {
      const code = safeLangCode(String(learning));
      const pathLang = safeLangCode(guessLangFromPath(location.pathname));
      if (code === 'en' && pathLang && pathLang !== 'en') {
        if (!sessionContext.learningLanguage || sessionContext.learningLanguage === 'en') {
          sessionContext.learningLanguage = pathLang;
        }
      } else if (code !== 'en' || !sessionContext.learningLanguage) {
        sessionContext.learningLanguage = code;
      }
    }

    const from = data.from_language || data.fromLanguage || data.ui_language || data.uiLanguage;
    if (from) {
      sessionContext.fromLanguage = safeLangCode(String(from));
    }

    if (data.challenges?.length) sessionContext.sessionType = 'lesson';

    if (Array.isArray(data)) {
      data.forEach((item) => updateSessionFromJson(item, d + 1));
      return;
    }
    for (const value of Object.values(data)) {
      if (value && typeof value === 'object') updateSessionFromJson(value, d + 1);
    }
  }

  function extractCardsFromJson(data, url, meta) {
    const out = [];
    const visit = (node, depth) => {
      if (!node || depth > 12) return;
      if (Array.isArray(node)) {
        node.forEach((item) => visit(item, depth + 1));
        return;
      }
      if (typeof node !== 'object') return;

      const matchCards = matchCardsFromChallenge(node, meta);
      if (matchCards.length) out.push(...matchCards);

      const pair = pairFromChallenge(node, meta);
      if (pair) out.push(pair);

      for (const value of Object.values(node)) {
        if (value && typeof value === 'object') visit(value, depth + 1);
      }
    };

    visit(data, 0);

    if (url.includes('/dictionary/hints')) {
      for (const [token, hints] of Object.entries(data)) {
        if (!Array.isArray(hints) || !hints[0]) continue;
        out.push(
          withStudy(
            {
              source: 'duolingo',
              front: token,
              back: String(hints[0]),
              questionType: 'flashcard',
              activity: 'dictionary',
              notes: 'Duolingo dictionary hint',
            },
            meta,
            'dictionary',
          ),
        );
      }
    }

    return out;
  }

  function isNativeLang(lang, meta) {
    const fn = matchPairsHelper()?.isNativeLangCode;
    if (fn) return fn(lang, meta);
    const from = (meta.language?.from || 'en').toLowerCase();
    const code = String(lang || '').toLowerCase();
    return !code || code.startsWith(from) || code.startsWith('en');
  }

  function isTargetLang(lang, meta) {
    const fn = matchPairsHelper()?.isTargetLangCode;
    if (fn) return fn(lang, meta);
    const to = (meta.learningLanguage || meta.language?.to || '').toLowerCase();
    const code = String(lang || '').toLowerCase();
    if (!to || to === 'unknown') return !isNativeLang(code, meta);
    return code.startsWith(to) || code.startsWith(to.slice(0, 2));
  }

  function matchPairsHelper() {
    return globalThis.LL_MATCH_PAIRS_HELPERS;
  }

  function normalizeMatchToken(text) {
    const fn = matchPairsHelper()?.normalizeMatchToken;
    return fn ? fn(text) : String(text || '').trim().toLowerCase();
  }

  function tokenSignalsFromButton(btn) {
    const badgeDigits = [];
    for (const el of btn.querySelectorAll('span, div')) {
      const t = String(el.textContent || '').trim();
      if (/^[1-9]\d?$/.test(t) && t.length <= 2) {
        const rect = el.getBoundingClientRect?.();
        if (!rect || (rect.width <= 56 && rect.height <= 56)) badgeDigits.push(Number(t));
      }
    }
    const style = window.getComputedStyle(btn);
    return {
      dataPair:
        btn.getAttribute('data-pair') ||
        btn.getAttribute('data-pair-index') ||
        btn.closest('[data-pair-index]')?.getAttribute('data-pair-index'),
      ariaLabel: btn.getAttribute('aria-label') || '',
      testId: btn.getAttribute('data-test') || '',
      className: btn.className || '',
      colors: `${style.borderColor} ${style.backgroundColor} ${style.color}`,
      disabled: btn.disabled,
      ariaDisabled: btn.getAttribute('aria-disabled') === 'true',
      badgeDigits,
    };
  }

  function filterPairsToGridTokens(pairs, deck) {
    const fn = matchPairsHelper()?.filterPairsToDeckTokens;
    if (fn) return fn(pairs, deck);
    return pairs || [];
  }

  function tokenLooksMatchedConfirmed(btn) {
    const fn = matchPairsHelper()?.tokenLooksVisuallyMatched;
    if (fn) return fn(tokenSignalsFromButton(btn));
    return false;
  }

  function tokenLooksDisabledMatched(btn) {
    const fn = matchPairsHelper()?.tokenLooksDisabledMatched;
    if (fn) return fn(tokenSignalsFromButton(btn));
    const signals = tokenSignalsFromButton(btn);
    return signals.ariaDisabled && tokenLooksMatchedConfirmed(btn);
  }

  function tokenLooksPaired(btn) {
    return tokenLooksMatchedConfirmed(btn);
  }

  function mergeUniqueMatchPairs(...lists) {
    const fn = matchPairsHelper()?.mergeUniqueMatchPairs;
    if (fn) return fn(...lists);
    return lists.flat().filter(Boolean);
  }

  function tokenWithPosition(btn) {
    const tok = tokenFromTapButton(btn);
    const rect = btn.getBoundingClientRect?.();
    return {
      ...tok,
      top: rect?.top ?? 0,
      left: rect?.left ?? 0,
      cx: rect ? rect.left + rect.width / 2 : 0,
    };
  }

  function assignNativeTargetFromParts(parts, meta) {
    if (!parts?.length) return null;
    const m = meta || pageMeta();
    const items = parts.filter((p) => String(p.text || '').trim());
    if (items.length < 2) return null;

    const natives = items.filter((p) => isNativeLang(p.lang, m));
    const targets = items.filter((p) => isTargetLang(p.lang, m));
    if (natives.length && targets.length) {
      return { front: natives[0].text, back: targets[0].text };
    }

    const a = items[0];
    const b = items[1];
    if (isNativeLang(a.lang, m) && isTargetLang(b.lang, m)) {
      return { front: a.text, back: b.text };
    }
    if (isTargetLang(a.lang, m) && isNativeLang(b.lang, m)) {
      return { front: b.text, back: a.text };
    }

    const sorted = [...items].sort((x, y) => (x.cx ?? x.left ?? 0) - (y.cx ?? y.left ?? 0));
    const left = sorted[0];
    const right = sorted[sorted.length - 1];
    if (left.text && right.text && left.text !== right.text) {
      return { front: left.text, back: right.text };
    }
    return null;
  }

  function tokenFromTapButton(btn) {
    return {
      text: cleanChoiceLabel(
        btn.querySelector('[data-test="challenge-tap-token-text"]')?.textContent || btn.textContent,
      ),
      lang: (btn.getAttribute('lang') || '').toLowerCase(),
      el: btn,
    };
  }

  function extractTapTokenButtons(root) {
    const scope = challengeScope(root);
    if (!isQueryableScope(scope)) return [];
    return [...scope.querySelectorAll('button[data-test*="challenge-tap-token"]')]
      .map(tokenFromTapButton)
      .filter((t) => t.text);
  }

  function isMatchPairsChallenge(root) {
    const scope = challengeScope(root);
    if (!isQueryableScope(scope)) return false;
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    if (isWriteInEnglishHeader(header)) return false;
    if (scope.querySelector('[data-test="word-bank"]')) return false;
    if (findWordBankAnswerArea(scope)) return false;
    if (/select the matching pairs|tap the pairs|match the/i.test(header)) return true;
    if (scope.querySelector('[style*="--match-challenge-rows"]')) return true;
    const tokens = extractTapTokenButtons(scope);
    if (tokens.length < 4) return false;
    const native = tokens.filter((t) => isNativeLang(t.lang, pageMeta()));
    const target = tokens.filter((t) => isTargetLang(t.lang, pageMeta()));
    return native.length >= 2 && target.length >= 2 && native.length === target.length;
  }

  function challengeLooksMatchGraded(tokens) {
    if (document.querySelector('[data-test*="blame-incorrect"], [data-test*="blame-correct"]')) {
      return true;
    }
    if (tokens.length && tokens.every((t) => t.el.getAttribute('aria-disabled') === 'true')) return true;
    return false;
  }

  function countExpectedMatchPairs(root, meta) {
    const tokens = extractTapTokenButtons(root || challengeRoot());
    const natives = tokens.filter((t) => isNativeLang(t.lang, meta || pageMeta()));
    if (natives.length >= 2) return natives.length;
    const targets = tokens.filter((t) => isTargetLang(t.lang, meta || pageMeta()));
    return Math.max(natives.length, targets.length, 0);
  }

  function pairNumberFromTokenButton(btn) {
    if (!btn) return null;
    const fn = matchPairsHelper()?.pairNumberFromTokenSignals;
    if (fn) return fn(tokenSignalsFromButton(btn));

    const dataPair =
      btn.getAttribute('data-pair') ||
      btn.getAttribute('data-pair-index') ||
      btn.closest('[data-pair-index]')?.getAttribute('data-pair-index');
    if (dataPair && /^\d+$/.test(String(dataPair))) return Number(dataPair);
    return null;
  }

  let matchPairSession = null;
  let pendingMatchSelection = null;
  let lastMatchedTokenCountOnPage = 0;
  let matchExerciseVocab = null;

  function getMatchPairSession() {
    const factory = matchPairsHelper()?.createMatchPairSessionTracker;
    if (!factory) return null;
    if (!matchPairSession) matchPairSession = factory();
    return matchPairSession;
  }

  function resetMatchPairSession() {
    matchPairSession?.reset();
    matchPairSession = null;
    lastMatchedTokenCountOnPage = 0;
    matchExerciseVocab = null;
  }

  function extractMatchPairVocabulary(root, meta) {
    const m = meta || pageMeta();
    const tokens = extractTapTokenButtons(root);
    const nativeWords = [];
    const targetWords = [];
    for (const tok of tokens) {
      const text = String(tok.text || '').trim();
      if (!text) continue;
      if (isNativeLang(tok.lang, m)) nativeWords.push(text);
      else if (isTargetLang(tok.lang, m)) targetWords.push(text);
    }
    if (nativeWords.length < 2 || targetWords.length < 2) return null;
    const buildKey = matchPairsHelper()?.buildMatchPairsExerciseKey;
    const exerciseKey = buildKey ? buildKey(nativeWords, targetWords) : '';
    const expected =
      countExpectedMatchPairs(root, m) || Math.max(nativeWords.length, targetWords.length);
    return { nativeWords, targetWords, exerciseKey, expected };
  }

  function attachMatchPairVocabulary(card, vocab) {
    if (!card || !vocab) return card;
    card.matchPairsNativeWords = vocab.nativeWords;
    card.matchPairsTargetWords = vocab.targetWords;
    card.matchPairsExerciseKey = vocab.exerciseKey;
    card.matchPairsExpected = vocab.expected;
    return card;
  }

  function buildMatchPairsVocabularyCard(vocab, meta, instruction) {
    return withStudy(
      {
        source: 'duolingo',
        front: instruction || 'Select the matching pairs',
        back: '?',
        questionType: 'match_pairs',
        matchPairs: [],
        matchPairsDeck: [],
        matchPairsNativeWords: vocab.nativeWords,
        matchPairsTargetWords: vocab.targetWords,
        matchPairsExerciseKey: vocab.exerciseKey,
        matchPairsExpected: vocab.expected,
        matchPairsAnswersKnown: false,
        pendingCorrectAnswer: true,
        activity: 'match_pairs',
        notes: instruction ? `Duolingo: ${instruction}` : 'Duolingo: match pairs',
      },
      meta,
      'match_pairs',
    );
  }

  function captureMatchExerciseVocabulary(scope, meta) {
    if (matchExerciseVocab) return matchExerciseVocab;
    const vocab = extractMatchPairVocabulary(scope, meta);
    if (vocab) matchExerciseVocab = vocab;
    return vocab;
  }

  function tokenIsMatchedOnPage(btn) {
    if (tokenLooksMatchedConfirmed(btn) || tokenLooksDisabledMatched(btn)) return true;
    if (btn.getAttribute('aria-disabled') === 'true') {
      const tok = tokenFromTapButton(btn);
      return Boolean(String(tok.text || '').trim());
    }
    return false;
  }

  function tokenFromMatchButton(btn, meta) {
    const m = meta || pageMeta();
    const tok = tokenFromTapButton(btn);
    return {
      badge: pairNumberFromTokenButton(btn),
      text: tok.text,
      lang: tok.lang,
      isNative: isNativeLang(tok.lang, m),
      isTarget: isTargetLang(tok.lang, m),
      side: isNativeLang(tok.lang, m) ? 'native' : isTargetLang(tok.lang, m) ? 'target' : 'unknown',
    };
  }

  function collectMatchedTokens(scope, meta) {
    const m = meta || pageMeta();
    if (!isQueryableScope(scope)) return [];
    const buttons = [...scope.querySelectorAll('button[data-test*="challenge-tap-token"]')];
    const out = [];
    for (let domIndex = 0; domIndex < buttons.length; domIndex++) {
      const btn = buttons[domIndex];
      if (!tokenIsMatchedOnPage(btn)) continue;
      const tok = tokenFromMatchButton(btn, m);
      if (!tok.text) continue;
      out.push({ ...tok, domIndex });
    }
    return out;
  }

  function collectBadgedMatchedTokens(scope, meta) {
    return collectMatchedTokens(scope, meta).filter((token) => token.badge != null);
  }

  function resolvePendingClickMatch(scope, meta) {
    const session = getMatchPairSession();
    if (!session) return false;
    return session.resolvePendingClick(collectMatchedTokens(scope, meta));
  }

  function learnFromMatchedSnapshot(scope, meta) {
    const session = getMatchPairSession();
    if (!session) return [];
    resolvePendingClickMatch(scope, meta);
    return session.learnFromMatchedTokens(collectMatchedTokens(scope, meta));
  }

  function tryRecordPairFromClick(btnA, btnB, meta) {
    const session = getMatchPairSession();
    if (!session || !btnA || !btnB || btnA === btnB) return;
    const a = tokenFromMatchButton(btnA, meta);
    const b = tokenFromMatchButton(btnB, meta);
    const assign = matchPairsHelper()?.assignNativeTargetFromTokenPair?.(a, b);
    if (!assign?.front || !assign?.back) return;
    session.setPendingClick(a, b);
    session.recordClickPair(a, b);
  }

  function getLearnedMatchPairs(scope, meta) {
    const session = getMatchPairSession();
    if (!session) return [];
    learnFromMatchedSnapshot(scope, meta);
    return session.getPairs();
  }

  function extractMatchPairWordPool(root, meta) {
    const m = meta || pageMeta();
    const tokens = extractTapTokenButtons(root);
    const nativeTexts = new Set();
    const targetTexts = new Set();
    for (const tok of tokens) {
      const text = normalizeMatchToken(tok.text);
      if (!text) continue;
      if (isNativeLang(tok.lang, m)) nativeTexts.add(text);
      else if (isTargetLang(tok.lang, m)) targetTexts.add(text);
    }
    return { nativeTexts, targetTexts };
  }

  function scrapeConfirmedMatchPairs(root, meta) {
    const scope = root || challengeRoot();
    const m = meta || pageMeta();
    const deck = extractMatchPairTokensFromGrid(scope, m);
    const expected = deck.length >= 2 ? deck.length : countExpectedMatchPairs(scope, m);

    learnFromMatchedSnapshot(scope, meta);
    const sessionPairs = getMatchPairSession()?.getPairs() || [];
    const tokens = extractTapTokenButtons(scope);
    const allDisabled =
      tokens.length >= 4 && tokens.every((t) => t.el.getAttribute('aria-disabled') === 'true');
    const continueVisible = Boolean(
      document.querySelector('[data-test="challenge-continue"], [data-test="continue"]'),
    );
    const complete =
      matchPairsLooksGraded(scope, m) || allDisabled || continueVisible;

    if (sessionPairs.length && !complete) {
      return sessionPairs.slice(0, expected);
    }

    if (sessionPairs.length) {
      return sessionPairs.slice(0, expected);
    }

    const wordPool = extractMatchPairWordPool(scope, m);
    const presentPairs = findMatchedPairsFromAllDisabled(scope, m, deck);
    let pairs = mergeUniqueMatchPairs(presentPairs, pairFromInterleavedTokens(tokens, m));
    const fn = matchPairsHelper()?.filterPairsToWordPool;
    if (fn && (wordPool.nativeTexts?.size || wordPool.targetTexts?.size)) {
      pairs = fn(pairs, wordPool);
    }
    if (deck.length >= 2) {
      pairs = filterPairsToGridTokens(pairs, deck);
    }
    return pairs.slice(0, expected);
  }

  function scrapeAllMatchedPairs(root, meta) {
    return scrapeConfirmedMatchPairs(root, meta);
  }

  function matchPairsDeckFromPage(root, meta) {
    const grid = extractMatchPairTokensFromGrid(root, meta);
    if (grid.length >= 2) return grid.map((p) => ({ front: p.front, back: p.back }));
    return [];
  }

  function matchPairsCanPull(root, meta) {
    if (matchPairsLooksGraded(root, meta)) return true;
    const scope = root || challengeRoot();
    const pairs = scrapeAllMatchedPairs(scope, meta);
    const expected = countExpectedMatchPairs(scope, meta);
    if (pairs.length >= 2 && pairs.length >= expected) return true;
    if (
      pairs.length >= 2 &&
      document.querySelector('[data-test*="blame-incorrect"], [data-test*="blame-correct"]')
    ) {
      return true;
    }
    return false;
  }

  function findMatchedPairsFromBadges(root, meta) {
    const scope = root || challengeRoot();
    return getLearnedMatchPairs(scope, meta);
  }

  function findMatchedPairsFromAllDisabled(root, meta, deck) {
    const m = meta || pageMeta();
    if (!deck?.length) return [];
    const buttons = [...(root || challengeRoot()).querySelectorAll('button[data-test*="challenge-tap-token"]')];
    const disabledTokens = [];
    for (const btn of buttons) {
      const ariaDisabled = btn.getAttribute('aria-disabled') === 'true';
      if (!ariaDisabled && !btn.disabled) continue;
      const tok = tokenFromTapButton(btn);
      if (!tok.text) continue;
      const rect = btn.getBoundingClientRect?.();
      disabledTokens.push({
        text: tok.text,
        lang: tok.lang,
        isNative: isNativeLang(tok.lang, m),
        isTarget: isTargetLang(tok.lang, m),
        side: isNativeLang(tok.lang, m) ? 'native' : isTargetLang(tok.lang, m) ? 'target' : 'unknown',
        top: rect?.top ?? 0,
        left: rect?.left ?? 0,
      });
    }
    const helper = matchPairsHelper();
    const presentPairs = helper?.pairsFromDeckByPresentTexts?.(disabledTokens, deck) || [];
    return presentPairs;
  }

  function findMatchedPairsFromDisabledTokens(root, meta, deck) {
    const m = meta || pageMeta();
    if (!deck?.length) return [];
    const buttons = [...(root || challengeRoot()).querySelectorAll('button[data-test*="challenge-tap-token"]')];
    const matchedTokens = [];
    for (const btn of buttons) {
      if (!tokenLooksDisabledMatched(btn)) continue;
      const tok = tokenFromTapButton(btn);
      if (!tok.text) continue;
      const rect = btn.getBoundingClientRect?.();
      matchedTokens.push({
        text: tok.text,
        lang: tok.lang,
        isNative: isNativeLang(tok.lang, m),
        isTarget: isTargetLang(tok.lang, m),
        side: isNativeLang(tok.lang, m) ? 'native' : isTargetLang(tok.lang, m) ? 'target' : 'unknown',
        top: rect?.top ?? 0,
        left: rect?.left ?? 0,
      });
    }
    const fn = matchPairsHelper()?.pairsFromDisabledMatchedTokens;
    if (fn) return fn(matchedTokens, deck);
    return [];
  }

  function pairsFromTokenColumns(tokens, meta) {
    if (tokens.length < 4) return [];
    const withPos = tokens.map((t) => {
      const rect = t.el.getBoundingClientRect();
      return { ...t, rect, cx: rect.left + rect.width / 2 };
    });
    const minX = Math.min(...withPos.map((p) => p.cx));
    const maxX = Math.max(...withPos.map((p) => p.cx));
    const midX = (minX + maxX) / 2;
    const left = withPos.filter((p) => p.cx < midX).sort((a, b) => a.rect.top - b.rect.top);
    const right = withPos.filter((p) => p.cx >= midX).sort((a, b) => a.rect.top - b.rect.top);
    if (left.length < 2 || right.length < 2 || left.length !== right.length) return [];

    const pairs = [];
    for (let i = 0; i < left.length; i++) {
      const a = left[i];
      const b = right[i];
      let front = '';
      let back = '';
      if (isNativeLang(a.lang, meta) && isTargetLang(b.lang, meta)) {
        front = a.text;
        back = b.text;
      } else if (isTargetLang(a.lang, meta) && isNativeLang(b.lang, meta)) {
        front = b.text;
        back = a.text;
      } else if (isNativeLang(a.lang, meta)) {
        front = a.text;
        back = b.text;
      } else if (isNativeLang(b.lang, meta)) {
        front = b.text;
        back = a.text;
      }
      if (front?.trim() && back?.trim()) pairs.push({ front, back });
    }
    return pairs;
  }

  function pairsFromMatchGridRows(tokens, meta) {
    if (tokens.length < 4) return [];
    const m = meta || pageMeta();
    const withPos = tokens.map((t) => {
      const rect = t.el.getBoundingClientRect();
      return { ...t, top: rect.top, left: rect.left, rect };
    });
    const sorted = [...withPos].sort((a, b) => a.top - b.top || a.left - b.left);
    const rowThreshold = 14;
    const rows = [];
    for (const tok of sorted) {
      let row = rows.find((r) => Math.abs(r.top - tok.top) <= rowThreshold);
      if (!row) {
        row = { top: tok.top, items: [] };
        rows.push(row);
      }
      row.items.push(tok);
    }
    const pairs = [];
    for (const row of rows.sort((a, b) => a.top - b.top)) {
      if (row.items.length < 2) continue;
      const assigned = assignNativeTargetFromParts(row.items, m);
      if (assigned?.front && assigned?.back) {
        pairs.push({ front: assigned.front, back: assigned.back });
      }
    }
    return pairs;
  }

  function extractMatchPairTokensFromGrid(root, meta) {
    const tokens = extractTapTokenButtons(root);
    const columnPairs = pairsFromTokenColumns(tokens, meta);
    if (columnPairs.length >= 2) return columnPairs;

    const rowPairs = pairsFromMatchGridRows(tokens, meta);
    if (rowPairs.length >= 2) return rowPairs;

    const interleaved = pairFromInterleavedTokens(tokens, meta);
    if (interleaved.length >= 2) return interleaved;

    return [];
  }

  function findMatchedPairsFromDom(root, meta) {
    const scope = challengeScope(root);
    if (!isQueryableScope(scope)) return [];
    const pairs = [];
    const seen = new Set();
    const buttons = [...scope.querySelectorAll('button[data-test*="challenge-tap-token"]')];
    const markedParents = new Set();

    for (const btn of buttons) {
      let parent = btn.parentElement;
      for (let depth = 0; depth < 8 && parent; depth++) {
        const inParent = [...parent.querySelectorAll('button[data-test*="challenge-tap-token"]')];
        if (inParent.length === 2 && !markedParents.has(parent)) {
          if (!inParent.every(tokenLooksPaired)) {
            parent = parent.parentElement;
            continue;
          }
          markedParents.add(parent);
          const parts = inParent.map(tokenFromTapButton).filter((t) => t.text);
          const assigned = assignNativeTargetFromParts(parts, meta);
          if (assigned) {
            const key = `${assigned.front.toLowerCase()}::${assigned.back.toLowerCase()}`;
            if (!seen.has(key)) {
              seen.add(key);
              pairs.push(assigned);
            }
          }
          break;
        }
        parent = parent.parentElement;
      }
    }

    return pairs;
  }

  /** After all pairs matched, tokens often appear interleaved en → target in DOM order. */
  function pairFromInterleavedTokens(tokens, meta) {
    const pairs = [];
    const seen = new Set();
    for (let i = 0; i < tokens.length - 1; i++) {
      const a = tokens[i];
      const b = tokens[i + 1];
      let front = '';
      let back = '';
      if (isNativeLang(a.lang, meta) && isTargetLang(b.lang, meta)) {
        front = a.text;
        back = b.text;
      } else if (isTargetLang(a.lang, meta) && isNativeLang(b.lang, meta)) {
        front = b.text;
        back = a.text;
      }
      if (!front || !back) continue;
      const key = `${front.toLowerCase()}::${back.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ front, back });
      i += 1;
    }
    return pairs;
  }

  function matchCardsFromChallenge(obj, meta) {
    const type = obj.type || obj.challengeType || obj.challenge_type;
    if (type !== 'match' && type !== 'listen_match') return [];

    const rawPairs = [];

    if (Array.isArray(obj.pairs)) {
      for (const p of obj.pairs) {
        if (Array.isArray(p) && p.length >= 2) {
          rawPairs.push({ front: textFrom(p[0]), back: textFrom(p[1]) });
        } else if (p && typeof p === 'object') {
          rawPairs.push({
            front:
              textFrom(p.from) ||
              textFrom(p.prompt) ||
              textFrom(p.learningToken) ||
              textFrom(p.source),
            back:
              textFrom(p.to) ||
              textFrom(p.translation) ||
              textFrom(p.target) ||
              textFrom(p.learningToken),
          });
        }
      }
    }

    if (!rawPairs.length && Array.isArray(obj.correctSolutions)) {
      for (const p of obj.correctSolutions) {
        if (Array.isArray(p) && p.length >= 2) {
          rawPairs.push({ front: textFrom(p[0]), back: textFrom(p[1]) });
        }
      }
    }

    const learning = obj.learningTokens || obj.pairsLearning;
    const from = obj.fromTokens || obj.pairsFrom || obj.displayTokens;
    if (!rawPairs.length && Array.isArray(learning) && Array.isArray(from) && learning.length === from.length) {
      for (let i = 0; i < learning.length; i++) {
        rawPairs.push({ front: textFrom(from[i]), back: textFrom(learning[i]) });
      }
    }

    const out = [];
    if (!rawPairs.length) return [];

    const pairs = rawPairs.filter((p) => p.front?.trim() && p.back?.trim());
    if (pairs.length < 2) return [];

    return buildMatchPairsExerciseCard(pairs, meta, `Duolingo (${type})`);
  }

  function buildMatchPairsExerciseCard(pairs, meta, notes, { verified = true, deck = null } = {}) {
    const instruction = 'Select matching pairs';
    const summary = pairs.length
      ? pairs.map((p) => `${p.front} → ${p.back}`).join(', ')
      : '?';
    const words = pairs.map((p) => p.back);
    const matchPairsDeck =
      deck?.length >= 2
        ? deck.map((p) => ({ front: p.front, back: p.back }))
        : pairs.map((p) => ({ front: p.front, back: p.back }));
    return [
      withStudy(
        {
          source: 'duolingo',
          front: instruction,
          back: summary,
          questionType: 'match_pairs',
          matchPairs: pairs,
          matchPairsDeck,
          activity: 'match_pairs',
          notes,
          challengeWords: words,
          pendingCorrectAnswer: !verified,
          matchPairProgress: pairs.length
            ? {
              pairs: pairs.map((p, i) => ({
                number: i + 1,
                front: p.front,
                back: p.back,
                pairIndex: i,
              })),
            }
            : undefined,
        },
        meta,
        'match_pairs',
      ),
    ];
  }

  function buildMatchPairsDeckForProgress(scope, meta, sessionPairs) {
    const dedupe = matchPairsHelper()?.dedupeDeckByUniqueWords || ((d) => d);
    const expected = countExpectedMatchPairs(scope, meta);
    const fromSession = dedupe(
      (sessionPairs || []).map((p) => ({ front: p.front, back: p.back })),
    );
    if (fromSession.length) return fromSession;
    if (expected < 2) return [];
    const grid = dedupe(extractMatchPairTokensFromGrid(scope, meta));
    if (grid.length === expected) return grid;
    return [];
  }

  function buildMatchPairsDeckCard(deck, confirmedPairs, meta, instruction, root, expectedCount) {
    const scope = root || challengeRoot();
    const pairs = (confirmedPairs || []).filter((p) => p.front?.trim() && p.back?.trim());
    const expected =
      expectedCount >= 2 ? expectedCount : deck.length >= 2 ? deck.length : pairs.length;
    const complete =
      pairs.length >= expected &&
      expected >= 2 &&
      (matchPairsLooksGraded(scope, meta) ||
        Boolean(document.querySelector('[data-test="challenge-continue"], [data-test="continue"]')));
    const cards = buildMatchPairsExerciseCard(pairs, meta, instruction ? `Duolingo: ${instruction}` : 'Duolingo: match pairs', {
      verified: complete,
      deck,
    });
    const card = cards[0];
    if (!card) return null;
    card.front = instruction || card.front;
    return card;
  }

  function buildMatchPairFlashcards(pairs, meta, instruction, options = {}) {
    return buildMatchPairsExerciseCard(
      pairs,
      meta,
      instruction ? `Duolingo: ${instruction}` : 'Duolingo: match pairs',
      options,
    );
  }

  function matchPairsLooksGraded(root, meta) {
    const scope = challengeScope(root);
    if (!isQueryableScope(scope) || !isMatchPairsChallenge(scope)) return false;
    if (document.querySelector('[data-test*="blame-incorrect"], [data-test*="blame-correct"]')) {
      return true;
    }
    const m = meta || pageMeta();
    const tokens = extractTapTokenButtons(scope);
    const expected = countExpectedMatchPairs(scope, m);
    const domPairs = findMatchedPairsFromDom(scope, m);
    const badgePairs = findMatchedPairsFromBadges(scope, m);
    const pairedCount = Math.max(domPairs.length, badgePairs.length);

    if (document.querySelector('[data-test="challenge-solution"]') && pairedCount >= 2) {
      return true;
    }

    if (expected >= 2 && pairedCount >= expected && challengeLooksMatchGraded(tokens)) {
      return true;
    }

    if (challengeLooksMatchGraded(tokens)) {
      if (pairedCount >= 2) return true;
      if (pairFromInterleavedTokens(tokens, m).length >= 2) return true;
    }

    return false;
  }

  function scrapeGradedMatchPairsCard(meta) {
    const root = challengeRoot();
    if (!isMatchPairsChallenge(root)) return null;
    const pairs = scrapeAllMatchedPairs(root, meta);
    if (pairs.length < 2) return null;
    const deck = matchPairsDeckFromPage(root, meta, pairs);
    const header = root.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    const cards = buildMatchPairFlashcards(pairs, meta, header || 'Select the matching pairs', {
      verified: true,
    });
    const card = cards[0] || null;
    if (card && deck.length >= 2) {
      card.matchPairsDeck = deck;
    }
    return card;
  }

  function withMatchPairProgress(card) {
    if (!card?.matchPairs?.length) return card;
    return {
      ...card,
      matchPairProgress: {
        pairs: card.matchPairs.map((p, i) => ({
          number: i + 1,
          front: p.front,
          back: p.back,
          pairIndex: i,
        })),
      },
    };
  }

  function matchPairProgressSignature(card) {
    const pool = card?.matchPairsDeck?.length >= 2 ? card.matchPairsDeck : card?.matchPairs || [];
    const poolKey = pool.map((p) => `${String(p.front || '').trim().toLowerCase()}::${String(p.back || '').trim().toLowerCase()}`).join('|');
    const pairs = card?.matchPairProgress?.pairs?.length ? card.matchPairProgress.pairs : card?.matchPairs || [];
    const pairedKey = pairs
      .map((p) => `${String(p.front || '').trim().toLowerCase()}::${String(p.back || '').trim().toLowerCase()}`)
      .join('|');
    return `${poolKey}::${pairedKey}::${card?.pendingCorrectAnswer === false ? 'done' : 'pending'}`;
  }

  function buildMatchDeckFallback(scope, meta, sessionPairs) {
    if (sessionPairs?.length >= 1) {
      return sessionPairs.map((p) => ({ front: p.front, back: p.back }));
    }
    const tokens = extractTapTokenButtons(scope);
    const rowPairs = pairsFromMatchGridRows(tokens, meta);
    if (rowPairs.length >= 2) return rowPairs;
    const interleaved = pairFromInterleavedTokens(tokens, meta);
    if (interleaved.length >= 2) return interleaved;
    return [];
  }

  function captureMatchPairsProgress(meta, root) {
    const scope = root || challengeRoot();
    if (!isMatchPairsChallenge(scope)) return null;

    learnFromMatchedSnapshot(scope, meta);
    const sessionPairs = getMatchPairSession()?.getPairs() || [];
    if (sessionPairs.length < 1) return null;

    const vocab = captureMatchExerciseVocabulary(scope, meta);
    if (!vocab) return null;

    const pairs = sessionPairs;
    const expected = vocab.expected >= 2 ? vocab.expected : pairs.length;
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    const card = buildMatchPairsDeckCard(
      pairs,
      pairs,
      meta,
      header || 'Select the matching pairs',
      scope,
      expected,
    );
    if (!card) return null;

    const complete =
      matchPairsLooksGraded(scope, meta) ||
      (expected >= 2 && pairs.length >= expected) ||
      Boolean(document.querySelector('[data-test="challenge-continue"], [data-test="continue"]'));

    card.matchPairs = pairs;
    card.matchPairsDeck = pairs.map((p) => ({ front: p.front, back: p.back }));
    card.matchPairsExerciseKey = vocab.exerciseKey;
    card.matchPairsExpected = expected;
    card.matchPairsNativeWords = vocab.nativeWords;
    card.matchPairsTargetWords = vocab.targetWords;
    card.matchPairsAnswersKnown = complete;
    card.back = pairs.map((p) => `${p.front} → ${p.back}`).join(', ');
    card.pendingCorrectAnswer = !complete;
    card.matchPairProgress = {
      pairs: pairs.map((p, i) => ({
        number: i + 1,
        front: p.front,
        back: p.back,
        pairIndex: i,
      })),
    };
    return card;
  }

  function sendMatchPairQueueUpdate(meta, root) {
    if (!runtimeContextValid()) return false;
    learnFromMatchedSnapshot(root || challengeRoot(), meta);
    const progressCard = captureMatchPairsProgress(meta, root);
    if (!progressCard) return false;

    const pairedCount = progressCard.matchPairs?.length ?? 0;
    const sessionCount = getMatchPairSession()?.pairCount?.() ?? 0;
    const sig = `${matchPairProgressSignature(progressCard)}::${pairedCount}::s${sessionCount}`;
    if (!sig || sig === lastMatchPairProgressSig) return false;
    lastMatchPairProgressSig = sig;

    void sendExtensionMessage({ type: 'LL_UPDATE_MATCH_PAIR_PROGRESS', card: progressCard, meta })
      .then((res) => {
        if (!res?.ok && isContextInvalidatedError(res?.error)) {
          markExtensionDisconnected();
        }
      })
      .catch((err) => {
        if (isContextInvalidatedError(err)) markExtensionDisconnected();
      });
    return true;
  }

  /** @returns {null | { pending: true, instruction: string } | object[]} */
  function scrapeMatchPairsChallenge(meta) {
    const root = challengeRoot();
    if (!isMatchPairsChallenge(root)) return null;

    const header = root.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    const instruction = header || 'Select the matching pairs';
    const tokens = extractTapTokenButtons(root);
    const deck = extractMatchPairTokensFromGrid(root, meta);
    let pairs = scrapeConfirmedMatchPairs(root, meta);
    if (deck.length >= 2) {
      pairs = filterPairsToGridTokens(pairs, deck);
    }
    let verified = pairs.length >= 2;

    if (!pairs.length && challengeLooksMatchGraded(tokens)) {
      pairs = pairFromInterleavedTokens(tokens, meta);
      if (deck.length >= 2) pairs = filterPairsToGridTokens(pairs, deck);
      verified = pairs.length >= 2;
    }

    if (pairs.length >= 2) {
      const vocab = extractMatchPairVocabulary(root, meta);
      const cards = buildMatchPairFlashcards(pairs, meta, instruction, {
        verified,
        deck: deck.length >= 2 ? deck : null,
      });
      if (vocab && cards[0]) {
        attachMatchPairVocabulary(cards[0], vocab);
        cards[0].matchPairsAnswersKnown = verified;
        cards[0].matchPairsExpected = vocab.expected;
      }
      return cards;
    }

    const vocab = extractMatchPairVocabulary(root, meta);
    if (vocab) {
      return [buildMatchPairsVocabularyCard(vocab, meta, instruction)];
    }

    return { pending: true, instruction };
  }

  function pairFromChallenge(obj, meta) {
    const type = obj.type || obj.challengeType || obj.challenge_type;
    const questionType = duolingoQuestionType(type);
    const choices = extractChoices(obj);
    const correctIndex = obj.correctIndex ?? obj.correct_index ?? obj.correctSolutionIndex;

    const prompt =
      textFrom(obj.prompt) ||
      textFrom(obj.displayTokens) ||
      textFrom(obj.learningToken) ||
      textFrom(obj.lexeme);

    if (questionType === 'mcq_text' && choices.length >= 2 && prompt) {
      const texts = choices.slice(0, 4).map((c) => (typeof c === 'string' ? c : textFrom(c))).filter(Boolean);
      if (texts.length < 2) return null;
      const idx =
        typeof correctIndex === 'number' && correctIndex < texts.length
          ? correctIndex
          : texts.findIndex((t) => t === textFrom(obj.translation));
      const safeIdx = idx >= 0 ? idx : 0;
      const back = texts[safeIdx] || textFrom(obj.translation) || textFrom(obj.hint);
      if (back) {
        return withStudy(
          {
            source: 'duolingo',
            front: prompt,
            back,
            questionType: 'mcq_text',
            mcqOptions: texts.map((text) => ({ kind: 'text', text })),
            correctOptionIndex: safeIdx,
            notes: `Duolingo (${type})`,
            challengeWords: challengeWordsFromNode(obj),
            _challenge: obj,
          },
          meta,
          type,
        );
      }
    }

    if (questionType === 'mcq_image' && choices.length >= 2 && prompt) {
      const imageUrls = choices.slice(0, 4).map((c) => imageUrlFrom(c)).filter(Boolean);
      if (imageUrls.length >= 2 && imageUrls.length === Math.min(choices.length, 4)) {
        const labels = choices.slice(0, 4).map((c) => textFrom(c.label) || textFrom(c.text));
        const back = textFrom(obj.translation) || textFrom(obj.hint) || prompt;
        return withStudy(
          {
            source: 'duolingo',
            front: prompt,
            back,
            questionType: 'mcq_image',
            mcqImageUrls: imageUrls,
            mcqLabels: labels,
            correctOptionIndex: typeof correctIndex === 'number' ? correctIndex : 0,
            notes: `Duolingo (${type})`,
          },
          meta,
          type,
        );
      }
    }

    // translate: prompt in L1, correct answer in L2 (or vice versa)
    if (type === 'translate' || type === 'reverse_translate') {
      let back = '';
      if (typeof correctIndex === 'number' && choices[correctIndex]) {
        back = textFrom(choices[correctIndex]);
      } else if (obj.correctSolutions?.[0]) {
        back = textFrom(obj.correctSolutions[0]);
      } else if (obj.solution?.[0]) {
        back = textFrom(obj.solution[0]);
      }
      if (prompt && back) {
        return orientPair(prompt, back, meta, type, obj);
      }
    }

    // definition / select: native prompt with target-language choices
    if (type === 'definition' || type === 'select' || type === 'assist' || type === 'meaning') {
      const nativePrompt =
        textFrom(obj.displayTokens) ||
        textFrom(obj.prompt) ||
        textFrom(obj.hint) ||
        (obj.metadata && textFrom(obj.metadata.translation));
      const targetChoices = extractChoices(obj)
        .map((c) => (typeof c === 'string' ? c : textFrom(c)))
        .filter(Boolean);
      if (targetChoices.length >= 2 && nativePrompt) {
        const idx =
          typeof correctIndex === 'number' && correctIndex < targetChoices.length
            ? correctIndex
            : targetChoices.findIndex((t) => t === textFrom(obj.translation) || t === textFrom(obj.learningToken));
        const safeIdx = idx >= 0 ? idx : 0;
        const back = targetChoices[safeIdx] || textFrom(obj.translation) || textFrom(obj.learningToken);
        if (back) {
          return withStudy(
            {
              source: 'duolingo',
              front: nativePrompt,
              back,
              questionType: 'mcq_text',
              mcqOptions: targetChoices.slice(0, 4).map((text) => ({ kind: 'text', text })),
              correctOptionIndex: safeIdx,
              notes: `Duolingo (${type})`,
              challengeWords: challengeWordsFromNode(obj),
              _challenge: obj,
            },
            meta,
            type === 'select' ? 'select_meaning' : type,
          );
        }
      }
      const back =
        textFrom(obj.translation) ||
        textFrom(obj.hint) ||
        (obj.metadata && textFrom(obj.metadata.translation));
      if (prompt && back) return orientPair(prompt, back, meta, type, obj);
    }

    // Generic lexeme + translation shapes
    const lex = textFrom(obj.lexeme) || textFrom(obj.learningToken) || textFrom(obj.word);
    const trans = textFrom(obj.translation) || textFrom(obj.lemmaTranslation);
    if (lex && trans && lex !== trans) {
      return orientPair(lex, trans, meta, 'lexeme', obj);
    }

    return null;
  }

  function extractChoices(obj) {
    return obj.choices || obj.tokens || obj.wordBank || obj.options || [];
  }

  function imageUrlFrom(choice) {
    if (!choice || typeof choice !== 'object') return '';
    return (
      choice.imageUrl ||
      choice.image_url ||
      choice.image ||
      choice.picture ||
      choice.url ||
      (choice.image && choice.image.url) ||
      ''
    );
  }

  function orientPair(a, b, meta, type, obj) {
    const base = {
      source: 'duolingo',
      questionType: duolingoQuestionType(type),
      notes: `Duolingo (${type || 'challenge'})`,
      challengeWords: challengeWordsFromNode(obj || {}),
      _challenge: obj,
    };
    if (type === 'reverse_translate') {
      return withStudy({ ...base, front: b, back: a }, meta, type);
    }
    return withStudy({ ...base, front: a, back: b }, meta, type);
  }

  function textFrom(value) {
    if (!value) return '';
    if (typeof value === 'string') return value.trim();
    if (Array.isArray(value)) return value.map(textFrom).filter(Boolean).join(' ').trim();
    if (typeof value === 'object') {
      return (
        textFrom(value.text) ||
        textFrom(value.lemma) ||
        textFrom(value.word) ||
        textFrom(value.value) ||
        ''
      );
    }
    return '';
  }

  function loadPersistedSkillPath() {
    if (sessionContext.skillPath) return sessionContext.skillPath;
    try {
      const raw = sessionStorage.getItem(SKILL_PATH_STORAGE_KEY);
      if (!raw) return null;
      sessionContext.skillPath = JSON.parse(raw);
      return sessionContext.skillPath;
    } catch {
      return null;
    }
  }

  function persistSkillPathContext(ctx) {
    sessionContext.skillPath = ctx;
    try {
      sessionStorage.setItem(SKILL_PATH_STORAGE_KEY, JSON.stringify(ctx));
    } catch {
      // ignore
    }
  }

  function getSkillPathContext() {
    return sessionContext.skillPath || loadPersistedSkillPath() || null;
  }

  function mergeSkillPathContext(patch) {
    const prev = getSkillPathContext() || {};
    const next = { ...prev, ...patch, capturedAt: Date.now() };
    persistSkillPathContext(next);
    return next;
  }

  function parseSkillPathUnitSection(section) {
    const dt = section?.getAttribute?.('data-test') || '';
    const m = dt.match(/skill-path-unit-(\d+)/i);
    if (!m) return null;
    const unit = parseInt(m[1], 10);
    if (Number.isNaN(unit)) return null;
    const titleEl = section.querySelector('header h2, h2');
    const unitTitle = titleEl?.textContent?.trim() || '';
    return { unit, unitTitle };
  }

  function parseSkillPathLevelButton(el) {
    const btn =
      el?.closest?.('button[data-test*="skill-path-level"]') ||
      el?.closest?.('[data-test*="skill-path-level"]')?.querySelector?.('button') ||
      el;
    if (!btn) return null;
    const dt = btn.getAttribute('data-test') || '';
    const levelMatch = dt.match(/skill-path-level-(\d+)/i);
    const levelIndex = levelMatch ? parseInt(levelMatch[1], 10) : null;
    let levelType = 'skill';
    if (dt.includes('unit_review')) levelType = 'unit_review';
    else if (dt.includes('practice')) levelType = 'practice';
    else if (dt.includes('skill')) levelType = 'skill';
    const levelLabel = btn.getAttribute('aria-label')?.trim() || '';
    return { levelIndex, levelType, levelLabel };
  }

  function captureSkillPathFromLessonClick(event) {
    if (!location.pathname.includes('/learn')) return;
    const btn = event.target.closest(
      'button[data-test*="skill-path-level"], [data-test*="skill-path-level"] button, [role="button"][data-test*="skill-path-level"]',
    );
    if (!btn) return;
    const section = btn.closest('section[data-test^="skill-path-unit-"]');
    const unit = section ? parseSkillPathUnitSection(section) : null;
    const level = parseSkillPathLevelButton(btn);
    const patch = {};
    if (unit) {
      patch.unit = unit.unit;
      patch.unitTitle = unit.unitTitle;
    }
    if (level) {
      patch.levelIndex = level.levelIndex;
      patch.levelType = level.levelType;
      patch.levelLabel = level.levelLabel;
    }
    if (Object.keys(patch).length) mergeSkillPathContext(patch);
  }

  function scanVisibleSkillPathUnits() {
    if (!location.pathname.includes('/learn')) return;
    for (const section of document.querySelectorAll('section[data-test^="skill-path-unit-"]')) {
      const rect = section.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
      const unit = parseSkillPathUnitSection(section);
      if (!unit) continue;
      const current = getSkillPathContext();
      if (current?.unit === unit.unit && current?.unitTitle === unit.unitTitle) return;
      mergeSkillPathContext({ unit: unit.unit, unitTitle: unit.unitTitle });
      return;
    }
  }

  function parseUnitLevelPath(path) {
    const m = path.match(/\/lesson\/unit\/(\d+)\/level\/(\d+)/i);
    if (!m) return null;
    const unit = parseInt(m[1], 10);
    const level = parseInt(m[2], 10);
    if (Number.isNaN(unit) || Number.isNaN(level)) return null;
    return {
      lessonLabel: `Unit ${unit} · Level ${level}`,
      lessonOrder: unit,
      unit,
      level,
    };
  }

  /** Target language from choice tokens (e.g. lang="hw" on Hawaiian options). */
  function inferLangFromChoices() {
    const selectors = [
      '[data-test="challenge-judge-text"][lang]',
      '[data-test="challenge-choice"] ._1NM0v[lang]',
      '[data-test="challenge-choice"] [lang]',
    ];
    const counts = new Map();
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        const lang = safeLangCode(el.getAttribute('lang'));
        if (!lang || lang === 'en') continue;
        counts.set(lang, (counts.get(lang) || 0) + 1);
      }
    }
    if (!counts.size) return '';
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }

  function resolveLearningLanguage(path) {
    const fromSession = safeLangCode(sessionContext.learningLanguage);
    const fromMeta = safeLangCode(readMeta('learning-language'));
    const fromDom = safeLangCode(readLangFromDom());
    const fromChoices = inferLangFromChoices();
    const fromPath = safeLangCode(guessLangFromPath(path));

    const candidates = [fromChoices, fromSession, fromMeta, fromDom, fromPath].filter(Boolean);
    const target = candidates.find((code) => code !== 'en');
    return target || candidates[0] || '';
  }

  function pageMeta() {
    const path = location.pathname;
    const unitLevel = parseUnitLevelPath(path);
    const skillPath = getSkillPathContext();
    const skillPathLesson =
      typeof formatSkillPathLessonLabel === 'function' ? formatSkillPathLessonLabel(skillPath) : '';
    const skillMatch = path.match(/\/skill\/([^/]+)/);
    const lessonMatch = path.match(/\/lesson\/([^/]+)/);
    const practiceMatch = path.match(/\/practice\/([^/]+)/);

    const learningLanguage = resolveLearningLanguage(path);
    const courseLang =
      typeof resolveDuolingoCourseLang === 'function'
        ? resolveDuolingoCourseLang({}, { learningLanguage, language: { to: learningLanguage } })
        : learningLanguage;

    const fromLanguage =
      safeLangCode(sessionContext.fromLanguage) ||
      safeLangCode(readMeta('from-language')) ||
      'en';

    let sessionType = 'lesson';
    if (practiceMatch) sessionType = 'practice';
    else if (path.includes('/story')) sessionType = 'story';
    else if (path.includes('/review')) sessionType = 'review';
    else if (skillPath?.levelType === 'practice') sessionType = 'practice';
    else if (skillPath?.levelType === 'unit_review') sessionType = 'review';

    const skillName = sessionContext.skill
      || (skillMatch ? decodeURIComponent(skillMatch[1]).replace(/-/g, ' ') : undefined);

    const lessonLabel =
      (typeof pickRicherLesson === 'function'
        ? pickRicherLesson(skillName, unitLevel?.lessonLabel, skillPathLesson)
        : skillName || unitLevel?.lessonLabel || skillPathLesson) ||
      (lessonMatch ? decodeURIComponent(lessonMatch[1]).replace(/-/g, ' ') : undefined) ||
      (practiceMatch ? decodeURIComponent(practiceMatch[1]).replace(/-/g, ' ') : undefined);

    const lessonOrder =
      sessionContext.lessonOrder ??
      unitLevel?.lessonOrder ??
      skillPath?.unit ??
      (skillName && sessionContext.skillOrderByName?.[skillName]) ??
      undefined;

    return {
      deckName: courseLang ? `Duolingo — ${languageLabel(courseLang)}` : 'Duolingo',
      language: { from: fromLanguage, to: courseLang || learningLanguage || 'unknown' },
      learningLanguage: courseLang || learningLanguage,
      skill: skillName || skillPathLesson || unitLevel?.lessonLabel,
      lesson: lessonLabel || document.title,
      sessionType,
      activity: sessionType,
      lessonOrder,
      unit: unitLevel?.unit ?? skillPath?.unit,
      unitTitle: skillPath?.unitTitle,
      level: unitLevel?.level ?? skillPath?.levelIndex,
      skillPath,
      skillPathLevelLabel: skillPath?.levelLabel,
      skillPathLevelType: skillPath?.levelType,
      pageUrl: location.href,
    };
  }

  function readLangFromDom() {
    const html = document.documentElement;
    const explicit = html.getAttribute('data-learning-language');
    if (explicit) return safeLangCode(explicit);
    return '';
  }

  function readMeta(name) {
    const el = document.querySelector(`meta[name="${name}"]`);
    const value = el?.getAttribute('content') || '';
    return name.includes('language') ? safeLangCode(value) : value;
  }

  function guessLangFromPath(path) {
    const learn = path.match(/\/learn\/([a-z]{2,8})(?:\/|$)/i);
    if (learn) return safeLangCode(learn[1]);
    const course = path.match(/\/course\/([a-z]{2,8})(?:\/|$)/i);
    if (course) return safeLangCode(course[1]);
    return '';
  }

  function queueCards(cards, meta, options = {}) {
    try {
      if (!runtimeContextValid()) {
        markExtensionDisconnected();
        return Promise.resolve({
          ok: false,
          added: 0,
          error: 'Extension was reloaded — refresh this Duolingo tab (F5)',
        });
      }
      extensionDisconnected = false;

      const enriched = cards.map((card) =>
        card.study ? card : withStudy(card, meta, card.activity),
      );
      if (!enriched.length) return Promise.resolve({ ok: false, added: 0, error: 'No cards' });

      return sendExtensionMessage({
        type: 'LL_QUEUE_CARD',
        cards: enriched,
        meta: { ...meta, source: 'duolingo' },
        upsert: options.upsert === true,
        manualSave: options.manualSave === true,
      });
    } catch (err) {
      if (isContextInvalidatedError(err)) markExtensionDisconnected();
      return Promise.resolve({ ok: false, added: 0, error: extensionErrorMessage(err) });
    }
  }

  // --- Active capture: floating button scrapes visible challenge ---
  function captureButtonMountTarget() {
    return document.body || document.documentElement;
  }

  function flashQueueSaveResult(btn, result, successLabel) {
    if (!result?.ok) {
      setCaptureButtonIndicator(btn, 'error');
      flashButton(btn, result?.error || 'Queue failed', '#b35c00');
      return;
    }
    // Manual button UX: clearly indicate whether this was newly added vs already known.
    if (result.added) {
      setCaptureButtonIndicator(btn, 'saved');
      flashButton(btn, 'New card added', '#2f9e44');
      return;
    }
    if (result.alreadySynced || result.previouslySeen || result.skipped || result.moved) {
      setCaptureButtonIndicator(btn, 'existing');
      flashButton(btn, 'Existing card', '#5c7cfa');
      return;
    }
    if (result.alreadySynced || result.previouslySeen) {
      const deck = result.deckName ? ` — ${result.deckName}` : '';
      setCaptureButtonIndicator(btn, 'existing');
      flashButton(btn, `Already in app${deck}`, '#5c7cfa');
      return;
    }
    if (result.moved && !result.added) {
      flashButton(btn, 'Moved to top of queue', '#2f9e44');
      return;
    }
    if (!result.added && !result.moved && result.skipped) {
      flashButton(btn, 'Already in queue', '#2f9e44');
      return;
    }
    if (!result.added && !result.moved) {
      const rejectedCount = Number(result.rejected) || 0;
      const msg = rejectedCount
        ? result?.rejectReason
          ? `Could not save: ${result.rejectReason}`
          : `Could not save card (${rejectedCount} rejected)`
        : result?.error || 'Nothing changed — try refreshing Duolingo (F5)';
      flashButton(btn, msg, '#b35c00');
      return;
    }
    flashButton(
      btn,
      successLabel || `Saved ${result.added} (${result.queueLength ?? result.added} in queue)`,
      '#2f9e44',
    );
    setCaptureButtonIndicator(btn, result.added ? 'saved' : 'existing');
  }

  async function onSaveCardClick(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    const btn = event.currentTarget;
    setCaptureButtonIndicator(btn, 'saving');
    flashButton(btn, 'Saving…', '#1c6fb8');
    try {
      if (!runtimeContextValid()) {
        setCaptureButtonIndicator(btn, 'error');
        flashButton(btn, 'Reload tab (extension updated)', '#b35c00');
        markExtensionDisconnected();
        return;
      }
      extensionDisconnected = false;

      const meta = pageMeta();
      const root = challengeRoot();
      const header =
        challengeHeaderText() || root.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';

      if (isMatchPairsChallenge(root)) {
        const matchCards = scrapeMatchPairsChallenge(meta);
        if (matchCards?.pending) {
          flashButton(btn, 'Could not read match pairs on page', '#b35c00');
          return;
        }
        if (Array.isArray(matchCards) && matchCards.length) {
          const result = await queueCards(matchCards, meta, { upsert: true, manualSave: true });
          if (result.alreadySynced) {
            setCaptureButtonIndicator(btn, 'existing');
            flashButton(btn, 'Already saved to app', '#2f9e44');
            return;
          }
          if (result.moved && !result.added) {
            setCaptureButtonIndicator(btn, 'existing');
            flashButton(btn, 'Moved to top of queue', '#2f9e44');
            return;
          }
          if (!result?.ok || (!result.added && !result.moved)) {
            if (result?.skipped) {
              flashButton(btn, 'Already in queue', '#2f9e44');
              return;
            }
            flashQueueSaveResult(btn, result);
            return;
          }
          flashButton(btn, `Saved match (${matchCards[0].matchPairs?.length ?? result.added} pairs)`, '#2f9e44');
          setCaptureButtonIndicator(btn, 'saved');
          sendMatchPairQueueUpdate(meta, root);
          return;
        }
      }

      if (isWriteInEnglishHeader(header) || isWordBankTranslateChallenge(root)) {
        const wbCards = scrapeWordBankChallenge(meta);
        if (wbCards?.length) {
          const result = await queueCards(wbCards, meta, { upsert: true, manualSave: true });
          flashQueueSaveResult(btn, result);
          return;
        }
      }

      if (isMcqRadiogroupChallenge(root)) {
        const mcqCards = scrapeMcqRadiogroupChallenge(meta, root);
        if (mcqCards?.length) {
          const result = await queueCards(mcqCards, meta, { upsert: true, manualSave: true });
          flashQueueSaveResult(btn, result);
          return;
        }
      }

      if (isFillInMissingWordChallenge(root)) {
        const fillInCards = scrapeFillInChallenge(meta, root);
        if (fillInCards.length) {
          const result = await queueCards(fillInCards, meta, { upsert: true, manualSave: true });
          flashQueueSaveResult(btn, result);
          return;
        }
        setCaptureButtonIndicator(btn, 'error');
        flashButton(btn, 'Could not read fill-in prompt', '#b35c00');
        return;
      }

      if (isTranslateInputChallenge(root)) {
        const translateCards = scrapeTranslateInputChallenge(meta, root);
        if (translateCards.length) {
          const result = await queueCards(translateCards, meta, { upsert: true, manualSave: true });
          flashQueueSaveResult(btn, result);
          return;
        }
        setCaptureButtonIndicator(btn, 'error');
        flashButton(btn, 'Could not read sentence to translate', '#b35c00');
        return;
      }

      const cards = scrapeVisibleChallenge(meta);
      if (!cards.length) {
        if (isWriteInEnglishHeader(header) || isWordBankTranslateChallenge(root) || isTranslateInputChallenge(root)) {
          setCaptureButtonIndicator(btn, 'error');
          flashButton(btn, 'Could not read sentence or word bank', '#b35c00');
          return;
        }
        setCaptureButtonIndicator(btn, 'error');
        flashButton(btn, 'Nothing found on this page', '#b35c00');
        return;
      }
      const result = await queueCards(cards, meta, { upsert: true, manualSave: true });
      flashQueueSaveResult(btn, result);
    } catch (err) {
      if (isContextInvalidatedError(err)) markExtensionDisconnected();
      setCaptureButtonIndicator(btn, 'error');
      flashButton(btn, extensionErrorMessage(err), '#b35c00');
    }
  }

  function setCaptureButtonIndicator(btn, status) {
    if (!btn) return;
    const s = status || '';
    const baseBg = btn.dataset.llBaseBg || btn.style.background || '#2e78b7';
    const outline =
      s === 'saved'
        ? '0 0 0 3px rgba(47,158,68,0.65), 0 4px 16px rgba(0,0,0,0.25)'
        : s === 'existing'
          ? '0 0 0 3px rgba(92,124,250,0.65), 0 4px 16px rgba(0,0,0,0.25)'
          : s === 'error'
            ? '0 0 0 3px rgba(179,92,0,0.65), 0 4px 16px rgba(0,0,0,0.25)'
            : s === 'saving'
              ? '0 0 0 3px rgba(28,111,184,0.65), 0 4px 16px rgba(0,0,0,0.25)'
              : '0 4px 16px rgba(0,0,0,0.25)';
    btn.style.boxShadow = outline;

    const label =
      s === 'saved'
        ? 'Saved / new card added'
        : s === 'answer_added'
          ? 'Answer added'
          : s === 'existing'
            ? 'Existing card'
            : s === 'error'
              ? 'Error'
              : s === 'saving'
                ? 'Saving…'
                : '📚 Save card';

    // If nothing actually changed, do nothing to avoid DOM-mutation loops.
    const nextBg = s === 'saving' ? '#4dabf7' : s === 'error' ? '#b35c00' : baseBg;
    const alreadyStatus = btn.dataset.llSaveStatus === s;
    const alreadyLabel = btn.textContent === label && btn.dataset.llDefaultLabel === label;
    const alreadyBg = btn.style.background === nextBg;
    const alreadyShadow = btn.style.boxShadow === outline;
    if (alreadyStatus && alreadyLabel && alreadyBg && alreadyShadow) return;

    btn.dataset.llSaveStatus = s;
    // `flashButton()` uses `llDefaultLabel` as the "revert to" label.
    btn.dataset.llDefaultLabel = label;
    if (btn.textContent !== label) btn.textContent = label;

    // Keep default background most of the time, but make "Saving…" more visible.
    btn.style.background = nextBg;

    if (s === 'saved' || s === 'existing' || s === 'answer_added') {
      lastQueueSaveButtonStatus = s;
    } else if (s === '') {
      lastQueueSaveButtonStatus = '';
    }
  }

  function reapplyCaptureButtonStatus(btn) {
    if (!btn || !lastQueueSaveButtonStatus) return;
    const current = btn.dataset.llSaveStatus || '';
    if (!current || current === 'saving') {
      setCaptureButtonIndicator(btn, lastQueueSaveButtonStatus);
    }
  }

  function reflectQueueSaveOnButton(btn, res) {
    if (!btn || !res?.ok) return;
    if (res.added) {
      setCaptureButtonIndicator(btn, 'saved');
      return;
    }
    if (res.moved || res.skipped || res.previouslySeen || res.alreadySynced) {
      setCaptureButtonIndicator(btn, 'existing');
      return;
    }
  }

  function ensureSaveCardButton() {
    const target = captureButtonMountTarget();
    if (!target) return null;

    let btn = document.getElementById('ll-capture-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'll-capture-btn';
      btn.type = 'button';
      btn.textContent = '📚 Save card';
      Object.assign(btn.style, {
        position: 'fixed',
        bottom: '20px',
        right: '20px',
        zIndex: '2147483646',
        padding: '10px 14px',
        borderRadius: '999px',
        border: 'none',
        background: '#2e78b7',
        color: '#fff',
        fontWeight: '700',
        fontSize: '13px',
        cursor: 'pointer',
        boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
        fontFamily: 'system-ui, sans-serif',
        pointerEvents: 'auto',
      });
      target.appendChild(btn);
    }

    btn.title = `Save current Duolingo challenge (extension ${LL_DUOLINGO_CAPTURE_BUILD})`;
    btn.dataset.llBuild = LL_DUOLINGO_CAPTURE_BUILD;
    btn.dataset.llDefaultLabel = btn.dataset.llDefaultLabel || '📚 Save card';
    btn.dataset.llBaseBg = btn.dataset.llBaseBg || btn.style.background || '#2e78b7';
    // IMPORTANT: `llSaveStatus` may be an empty string (meaning "no status").
    // Only initialize the indicator once; otherwise we'd update DOM on every mutation and can freeze Duolingo.
    if (btn.dataset.llSaveStatus == null) setCaptureButtonIndicator(btn, '');
    if (btn.dataset.llClickGen !== SAVE_CARD_CLICK_GEN) {
      btn.dataset.llClickGen = SAVE_CARD_CLICK_GEN;
      btn.addEventListener('click', onSaveCardClick, true);
    }
    return btn;
  }

  function mountCaptureButton() {
    const target = captureButtonMountTarget();
    if (!target) {
      document.addEventListener('DOMContentLoaded', mountCaptureButton, { once: true });
      return;
    }
    const btn = ensureSaveCardButton();
    if (btn && extensionDisconnected) markCaptureButtonStale();
  }

  function flashButton(btn, text, color) {
    const prev = btn.dataset.llDefaultLabel || btn.textContent;
    const prevBg = btn.style.background;
    btn.textContent = text;
    btn.style.background = color;
    setTimeout(() => {
      btn.textContent = prev;
      btn.style.background = prevBg;
    }, 1400);
  }

  function cleanChoiceLabel(text) {
    return String(text || '')
      .replace(/^\d+\s*/, '')
      .replace(/\s*\d+\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function directTextFromEl(el) {
    if (!el) return '';
    let out = '';
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) out += node.textContent || '';
    }
    const trimmed = out.replace(/\s+/g, ' ').trim();
    if (trimmed) return trimmed;
    return cleanChoiceLabel(el.innerText || el.textContent);
  }

  function isMcqRadiogroupChallenge(root) {
    const scope = root || challengeRoot();
    if (isMatchPairsChallenge(scope)) return false;
    const header = challengeHeaderText();
    const choices = challengeChoiceElements(scope);
    if (choices.length < 2) return false;
    if (scope.querySelector('[role="radiogroup"]')) return true;
    return /select the correct meaning|which one of these|choose the correct|select the image|what does this/i.test(
      header,
    );
  }

  function imageUrlFromStyle(el) {
    if (!el) return '';
    const inline = el.style?.backgroundImage || '';
    const computed = inline || window.getComputedStyle(el).backgroundImage || '';
    const m = computed.match(/url\(["']?([^"')]+)["']?\)/i);
    return m ? m[1].replace(/&quot;/g, '') : '';
  }

  function imageUrlFromChoiceEl(el) {
    if (!isQueryableScope(el)) return '';
    const imgEl =
      el.querySelector('.fRsqg') ||
      el.querySelector('[class*="fRsqg"]') ||
      el.querySelector('[style*="background-image"]');
    return imageUrlFromStyle(imgEl);
  }

  function choiceLabelFromEl(el) {
    if (!isQueryableScope(el)) return '';
    const judge = el.querySelector('[data-test="challenge-judge-text"]');
    if (judge) {
      let t = directTextFromEl(judge);
      if (!t) t = cleanChoiceLabel(judge.innerText || judge.textContent);
      if (t && !/^\d+$/.test(t)) return t;
    }
    const tapText = el.querySelector('[data-test="challenge-tap-token-text"]');
    if (tapText) {
      const t = cleanChoiceLabel(tapText.innerText || tapText.textContent);
      if (t && !/^\d+$/.test(t)) return t;
    }
    const aria = cleanChoiceLabel(el.getAttribute('aria-label') || '');
    if (aria && !/^\d+$/.test(aria) && !/^choice$/i.test(aria)) return aria;
    const labelEl =
      el.querySelector('._1NM0v') ||
      el.querySelector('[lang="hw"] span') ||
      el.querySelector('[lang="hw"]') ||
      el.querySelector('[lang]:not([lang^="en"]) span') ||
      el.querySelector('[lang]:not([lang^="en"])');
    if (labelEl) {
      const t = directTextFromEl(labelEl) || cleanChoiceLabel(labelEl.innerText || labelEl.textContent);
      if (t && !/^\d+$/.test(t)) return t;
    }
    const raw = cleanChoiceLabel(el.innerText || el.textContent);
    return raw && !/^\d+$/.test(raw) ? raw : '';
  }

  function buildImageMcqOptions(imageUrls, labels) {
    return imageUrls.map((url, i) => ({
      kind: 'image',
      label: labels[i] || `Option ${i + 1}`,
      sourceUrl: url,
      assetKey: String(url || '')
        .replace(/\?.*$/, '')
        .split('/')
        .pop(),
    }));
  }

  function choiceTextFromEl(el) {
    return choiceLabelFromEl(el);
  }

  function mcqOptionBackFromScraped(mcq, index) {
    const opt = mcq.mcqOptions?.[index];
    if (opt?.kind === 'text') return opt.text?.trim() || '';
    if (opt?.kind === 'image') return opt.label?.trim() || '';
    return mcq.mcqLabels?.[index]?.trim() || '';
  }

  function isInstructionHeader(text) {
    return /^(select the correct|select the matching|tap the pairs|match the|tap the|choose the|which one|what is|pick the|write what|write this in|write in|translate|fill in|listen and|listen to|type what|type the missing|speak|read and)/i.test(
      String(text || '').trim(),
    );
  }

  function validPrompt(text, header) {
    const t = cleanChoiceLabel(text);
    return Boolean(t && t !== header && !isInstructionHeader(t) && t.length < 120);
  }

  function englishPromptNearChoices(root) {
    const scope = challengeScope(root);
    if (!isQueryableScope(scope)) return '';
    const group =
      scope.querySelector('[role="radiogroup"]') ||
      scope.querySelector('[data-test="challenge-choice"]')?.closest('[role="radiogroup"]');
    if (!group) return '';

    let container = group.parentElement;
    for (let i = 0; i < 4 && container; i++) {
      const candidates = container.querySelectorAll(
        '[data-test="challenge-translate-prompt"], [data-test="hint-token"], ._20npu[lang^="en"], [lang^="en"], div[dir="ltr"]',
      );
      for (const el of candidates) {
        if (el.closest('[data-test="challenge-choice"]')) continue;
        if (el.closest('[data-test="challenge-header"]')) continue;
        const t = cleanChoiceLabel(el.innerText || el.textContent);
        if (validPrompt(t, '')) return t;
      }
      container = container.parentElement;
    }
    return '';
  }

  function extractMcqEnglishPrompt(root) {
    const header = challengeHeaderText();
    const scopes = [];
    if (root) scopes.push(root);
    const cr = challengeRoot();
    if (cr && !scopes.includes(cr)) scopes.push(cr);
    if (!scopes.includes(document.body)) scopes.push(document.body);

    const selectors = [
      '[data-test="challenge-translate-prompt"]',
      '._1lWtm ._20npu[lang^="en"]',
      '._1tbN5 ._20npu[lang^="en"]',
      '._1tbN5 ._20npu',
      '._20npu[lang^="en"]',
      'div._20npu[dir="ltr"]',
      '[data-test="challenge-prompt"]',
    ];

    for (const scope of scopes) {
      for (const sel of selectors) {
        const nodes = scope.querySelectorAll(sel);
        for (const el of nodes) {
          if (el.closest('[data-test="challenge-choice"]')) continue;
          const t = cleanChoiceLabel(el.innerText || el.textContent);
          if (validPrompt(t, header)) return t;
        }
      }
    }
    return englishPromptNearChoices(root || challengeRoot()) || englishPromptNearChoices(document.body);
  }

  function extractPromptAndActivity() {
    const root = challengeRoot();
    if (!isQueryableScope(root)) {
      return { prompt: '', activity: null, instruction: '' };
    }
    const header =
      root.querySelector('[data-test="challenge-header"]')?.innerText?.trim() ||
      document.querySelector('h1[data-test="challenge"]')?.innerText?.trim() ||
      '';

    const l1Prompt =
      extractMcqEnglishPrompt(root) ||
      root.querySelector('[data-test="challenge-translate-prompt"]')?.innerText?.trim() ||
      root.querySelector('[data-test="hint-token"]')?.innerText?.trim() ||
      root.querySelector('[data-test="challenge-prompt"]')?.innerText?.trim();

    const l2Prompt = (() => {
      const selectors = [
        '[data-test="challenge-translate-caption"]',
        '._20npu:not([lang^="en"])',
        '[lang^="hw"]',
        '[lang^="haw"]',
      ];
      for (const sel of selectors) {
        for (const el of root.querySelectorAll(sel)) {
          if (el.closest('[data-test="challenge-choice"]')) continue;
          const t = cleanChoiceLabel(el.innerText || el.textContent);
          if (t && !isInstructionHeader(t)) return t;
        }
      }
      return '';
    })();

    if (isInstructionHeader(header)) {
      if (/select the matching pairs/i.test(header)) {
        return { prompt: '', activity: 'match_pairs', instruction: header };
      }
      if (/which one of these is/i.test(header)) {
        return { prompt: header, activity: 'definition', instruction: header };
      }
      if (/write this in english|write in english|translate this/i.test(header)) {
        return { prompt: '', activity: 'reverse_translate', instruction: header };
      }
      if (translateInputH().isWriteInTargetHeader?.(header)) {
        const english =
          translateInputH().extractTranslateInputEnglishPrompt?.(root) ||
          extractNativeHintSentence(root, pageMeta()) ||
          '';
        if (english) return { prompt: english, activity: 'reverse_translate', instruction: header };
      }
      if (fillInH().isFillInMissingWordHeader?.(header)) {
        const english = fillInH().extractFillInEnglishPrompt?.(root) || '';
        return { prompt: english, activity: 'fill_in', instruction: header };
      }
      if (/select the correct meaning/i.test(header)) {
        let meaningPrompt = l1Prompt;
        if (!validPrompt(meaningPrompt, header)) {
          meaningPrompt =
            extractMcqEnglishPrompt(document.body) ||
            englishPromptNearChoices(document.body) ||
            meaningPrompt;
        }
        if (validPrompt(meaningPrompt, header)) {
          return { prompt: meaningPrompt, activity: 'select_meaning', instruction: header };
        }
      }
      if (validPrompt(l1Prompt, header)) return { prompt: l1Prompt, activity: 'select', instruction: header };
      if (validPrompt(l2Prompt, header)) return { prompt: l2Prompt, activity: 'select', instruction: header };
    }

    if (header && validPrompt(header, '')) {
      return { prompt: header, activity: null, instruction: header };
    }

    const fallback = validPrompt(l1Prompt, header)
      ? l1Prompt
      : validPrompt(l2Prompt, header)
        ? l2Prompt
        : '';
    return { prompt: fallback, activity: null, instruction: header };
  }

  function extractBlameSolutionText() {
    const blame = document.querySelector(
      '[data-test*="blame-incorrect"], [data-test*="blame-correct"], [data-test="blame"]',
    );
    if (!blame) return '';

    const headings = [...blame.querySelectorAll('h2, h3, [class*="_2U7Gm"]')];
    for (const heading of headings) {
      if (!/correct solution/i.test(heading.textContent || '')) continue;
      const block = heading.closest('div._1D3fo, div[class*="_1D3fo"]') || heading.parentElement;
      const answerEl =
        block?.querySelector('div._2jz5U') ||
        block?.querySelector('div._1NM0v') ||
        block?.querySelector('[lang]') ||
        block?.querySelector('[dir="ltr"]') ||
        heading.nextElementSibling;
      const text = cleanChoiceLabel(answerEl?.innerText || answerEl?.textContent);
      if (text && !/^correct solution/i.test(text)) return text;
    }

    const fallback = [...blame.querySelectorAll('div._2jz5U, div._1NM0v, [lang][dir], [dir="ltr"]')]
      .map((el) => cleanChoiceLabel(el.innerText || el.textContent))
      .filter((t) => t && t.length > 0 && !/^correct solution|^report$/i.test(t));
    return fallback.length ? fallback[fallback.length - 1] : '';
  }

  function extractWordBankBlameSolutionText(scope) {
    const blame = document.querySelector(
      '[data-test*="blame-incorrect"], [data-test*="blame-correct"], [data-test="blame"]',
    );
    if (!blame) return '';

    const searchScope = scope && typeof scope.querySelector === 'function' ? scope : challengeRoot();
    const meta = pageMeta();
    const header =
      searchScope?.querySelector?.('[data-test="challenge-header"]')?.innerText?.trim() ||
      challengeHeaderText() ||
      '';
    const preferTarget = isWriteInTargetHeader(header);
    const preferEnglish = isWriteInEnglishHeader(header);

    if (preferEnglish) {
      const headings = [...blame.querySelectorAll('h2, h3, [class*="_2U7Gm"]')];
      for (const heading of headings) {
        if (!/correct solution/i.test(heading.textContent || '')) continue;
        const block = heading.closest('div._1D3fo, div[class*="_1D3fo"]') || heading.parentElement;
        const answerEl =
          block?.querySelector('[lang="en"], [lang="en-US"]') ||
          block?.querySelector('div._2jz5U[lang="en"]') ||
          block?.querySelector('div._2jz5U') ||
          block?.querySelector('div._1NM0v') ||
          block?.querySelector('[dir="ltr"]') ||
          heading.nextElementSibling;
        const text = cleanChoiceLabel(answerEl?.innerText || answerEl?.textContent);
        if (text && text.length > 1 && !wordBankAnswerRejectsPrompt(text, searchScope, meta, true)) {
          return text;
        }
      }

      for (const node of blame.querySelectorAll('[lang="en"], [lang="en-US"]')) {
        const text = cleanChoiceLabel(node.innerText || node.textContent);
        if (text && text.length > 1 && !wordBankAnswerRejectsPrompt(text, searchScope, meta, true)) {
          return text;
        }
      }

      let best = '';
      for (const node of blame.querySelectorAll('div._2jz5U, div._1NM0v, [dir="ltr"]')) {
        const lang = (node.getAttribute('lang') || '').toLowerCase();
        if (lang && !lang.startsWith('en')) continue;
        const text = cleanChoiceLabel(node.innerText || node.textContent);
        if (!text || text.length < 2) continue;
        if (/^correct solution|^report$|^you$|^another correct/i.test(text)) continue;
        if (wordBankAnswerRejectsPrompt(text, searchScope, meta, true)) continue;
        if (text.split(/\s+/).length >= 2 && text.length > best.length) best = text;
      }
      if (best) return best;
    }

    if (preferTarget) {
      const targetNodes = [...blame.querySelectorAll('[lang="hw"], [lang="haw"], [lang]:not([lang^="en"])')];
      for (const node of targetNodes) {
        const lang = (node.getAttribute('lang') || '').toLowerCase();
        if (lang.startsWith('en')) continue;
        const text = cleanChoiceLabel(node.innerText || node.textContent);
        if (text && text.length > 1 && !/^correct solution/i.test(text)) return text;
      }
      const blocks = [...blame.querySelectorAll('div._2jz5U, div._1NM0v, [dir="ltr"], [lang]')];
      let best = '';
      for (const node of blocks) {
        const lang = (node.getAttribute('lang') || '').toLowerCase();
        if (lang.startsWith('en')) continue;
        const text = cleanChoiceLabel(node.innerText || node.textContent);
        if (!text || text.length < 2) continue;
        if (/^correct solution|^report$|^you$|^another correct/i.test(text)) continue;
        if (text.length > best.length) best = text;
      }
      if (best) return best;
    }

    const enNodes = [...blame.querySelectorAll('[lang="en"][dir="ltr"], [lang="en"].o-3Ru, div._2jz5U[lang="en"]')];
    for (const node of enNodes) {
      const text = cleanChoiceLabel(node.innerText || node.textContent);
      if (text && text.length > 1 && !/^correct solution/i.test(text)) return text;
    }

    const blocks = [...blame.querySelectorAll('div._2jz5U, div._1NM0v, [dir="ltr"]')];
    let best = '';
    for (const node of blocks) {
      const text = cleanChoiceLabel(node.innerText || node.textContent);
      if (!text || text.length < 2) continue;
      if (/^correct solution|^report$|^you$/i.test(text)) continue;
      if (text.split(/\s+/).length >= 2 && text.length > best.length) best = text;
    }
    if (best) return best;

    return extractBlameSolutionText();
  }

  function matchChoiceIndexByText(choiceEls, text) {
    const target = cleanChoiceLabel(text);
    if (!target) return -1;
    let idx = choiceEls.findIndex((el) => choiceTextFromEl(el) === target);
    if (idx >= 0) return idx;
    return choiceEls.findIndex((el) => {
      const choice = choiceTextFromEl(el);
      return choice && (target.includes(choice) || choice.includes(target));
    });
  }

  function choiceLooksCorrect(el) {
    if (!el) return false;
    const H = globalThis.LL_MCQ_HELPERS;
    if (H?.choiceStateLooksCorrect) {
      return H.choiceStateLooksCorrect(choiceSignalsFromEl(el));
    }
    if (el.querySelector('[data-test="challenge-correct"]')) return true;
    const style = window.getComputedStyle(el);
    const colors = `${style.borderColor} ${style.backgroundColor} ${style.color}`;
    return /rgb\(\s*88,\s*204,\s*2|rgb\(\s*88,\s*167,\s*0|rgb\(\s*209,\s*240,\s*182|#58cc02|#58a700/i.test(colors);
  }

  function choiceLooksIncorrect(el) {
    if (!el) return false;
    const H = globalThis.LL_MCQ_HELPERS;
    if (H?.choiceStateLooksIncorrect) {
      return H.choiceStateLooksIncorrect(choiceSignalsFromEl(el));
    }
    const style = window.getComputedStyle(el);
    const colors = `${style.borderColor} ${style.backgroundColor} ${style.color}`;
    return /rgb\(\s*255,\s*75,\s*75|rgb\(\s*234,\s*43,\s*43|#ff4b4b|#ea2b2b/i.test(colors);
  }

  function choiceSignalsFromEl(el) {
    const style = window.getComputedStyle(el);
    const colors = `${style.borderColor} ${style.backgroundColor} ${style.color}`;
    return {
      text: choiceLabelFromEl(el),
      hasCorrectMarker: Boolean(el.querySelector('[data-test="challenge-correct"]')),
      dataCorrect: el.getAttribute('data-correct') === 'true',
      colors,
      ariaLabel: el.getAttribute('aria-label') || '',
      ariaChecked: el.getAttribute('aria-checked') === 'true',
      ariaDisabled: el.getAttribute('aria-disabled') === 'true',
    };
  }

  function gradedSignalsFromPage() {
    const blame = document.querySelector(
      '[data-test*="blame-incorrect"], [data-test*="blame-correct"], [data-test="blame"]',
    );
    const solutionEl =
      document.querySelector('[data-test="challenge-solution"]') ||
      document.querySelector('[data-test="challenge-translate-hint"]') ||
      document.querySelector('[data-test="challenge-correct-answer"]');
    const checkBtn = document.querySelector('[data-test="challenge-check"]');
    const continueBtn = document.querySelector('[data-test="player-next"]');
    return {
      hasBlame: Boolean(blame),
      blameSolutionText: extractBlameSolutionText(),
      solutionText: cleanChoiceLabel(solutionEl?.textContent),
      hasSolutionEl: Boolean(solutionEl),
      checkDisabled: checkBtn
        ? checkBtn.disabled ||
        checkBtn.getAttribute('aria-disabled') === 'true' ||
        checkBtn.getAttribute('disabled') != null
        : undefined,
      hasContinue: Boolean(continueBtn),
    };
  }

  function mcqLooksGraded(choiceEls) {
    const H = globalThis.LL_MCQ_HELPERS;
    if (H?.mcqLooksGraded) {
      return H.mcqLooksGraded(
        (choiceEls || []).map((el) => choiceSignalsFromEl(el)),
        gradedSignalsFromPage(),
      );
    }
    if (document.querySelector('[data-test*="blame-incorrect"], [data-test*="blame-correct"]')) {
      return true;
    }
    if (document.querySelector('[data-test="challenge-solution"]')) return true;
    if (document.querySelector('[data-test="challenge-correct-answer"]')) return true;
    if (extractBlameSolutionText()) return true;

    if (choiceEls?.length) {
      const greens = choiceEls.filter((el) => choiceLooksCorrect(el));
      const reds = choiceEls.filter((el) => choiceLooksIncorrect(el));
      if (greens.length === 1) return true;
      if (greens.length >= 1 && reds.length >= 1) return true;
      if (choiceEls.some((el) => el.getAttribute('aria-disabled') === 'true')) return true;
    }

    const checkBtn = document.querySelector('[data-test="challenge-check"]');
    if (checkBtn) {
      const disabled =
        checkBtn.disabled ||
        checkBtn.getAttribute('aria-disabled') === 'true' ||
        checkBtn.getAttribute('disabled') != null;
      if (!disabled) return false;
    }

    return false;
  }

  function findCorrectChoiceIndex(choiceEls) {
    const H = globalThis.LL_MCQ_HELPERS;
    if (H?.findCorrectChoiceIndex) {
      return H.findCorrectChoiceIndex(
        (choiceEls || []).map((el) => choiceSignalsFromEl(el)),
        gradedSignalsFromPage(),
      );
    }
    if (!choiceEls.length) return -1;

    for (let i = 0; i < choiceEls.length; i++) {
      const el = choiceEls[i];
      if (el.querySelector('[data-test="challenge-correct"]')) return i;
      if (el.getAttribute('data-correct') === 'true') return i;
    }

    const blameText = extractBlameSolutionText();
    if (blameText) {
      const idx = matchChoiceIndexByText(choiceEls, blameText);
      if (idx >= 0) return idx;
    }

    const solutionEl =
      document.querySelector('[data-test="challenge-solution"]') ||
      document.querySelector('[data-test="challenge-translate-hint"]') ||
      document.querySelector('[data-test="challenge-correct-answer"]');
    const solutionText = cleanChoiceLabel(solutionEl?.textContent);
    if (solutionText) {
      const idx = matchChoiceIndexByText(choiceEls, solutionText);
      if (idx >= 0) return idx;
    }

    if (!mcqLooksGraded(choiceEls)) return -1;

    const greens = choiceEls
      .map((el, i) => (choiceLooksCorrect(el) ? i : -1))
      .filter((i) => i >= 0);
    if (greens.length === 1) return greens[0];

    const checked = choiceEls.find((el) => el.getAttribute('aria-checked') === 'true');
    if (checked && choiceLooksCorrect(checked)) {
      return choiceEls.indexOf(checked);
    }

    return -1;
  }

  function challengeLooksGraded(choiceEls) {
    return mcqLooksGraded(choiceEls);
  }

  function isWriteInEnglishHeader(header) {
    return /write this in english|write in english|translate this|type what you hear/i.test(
      String(header || '').trim(),
    );
  }

  function normalizeComparable(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[\u02bb\u2018\u2019`´]/g, "'")
      .replace(/[^\p{L}\p{N}\s']/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function looksLikeTargetLanguagePrompt(text, meta) {
    const t = cleanChoiceLabel(text);
    if (!t) return false;
    if (/[\u02bb\u0301\u0300]|ʻ|ā|ē|ī|ō|ū/i.test(t)) return true;
    const to = (meta?.learningLanguage || meta?.language?.to || 'hw').toLowerCase();
    if (to.startsWith('hw') || to.startsWith('haw')) {
      return /\b(hua|ʻai|nā|ke|ka|he)\b/i.test(t);
    }
    return false;
  }

  function wordBankPromptText(scope, meta) {
    return cleanChoiceLabel(extractHintSentence(scope, meta) || '');
  }

  function wordBankAnswerRejectsPrompt(text, scope, meta, preferEnglish) {
    const t = cleanChoiceLabel(text);
    if (!t || t === '?') return true;
    if (/^write this in/i.test(t)) return true;
    const prompt = wordBankPromptText(scope, meta);
    if (prompt && normalizeComparable(t) === normalizeComparable(prompt)) return true;
    if (preferEnglish && looksLikeTargetLanguagePrompt(t, meta)) return true;
    return false;
  }

  function wordBankMinSlotTokens(scope) {
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    return isWriteInEnglishHeader(header) ? 1 : 2;
  }

  function isWriteInTargetHeader(header) {
    const h = String(header || '').trim();
    return /^write this in\b/i.test(h) && !isWriteInEnglishHeader(h);
  }

  function extractNativeHintSentence(scope, meta) {
    const s = scope || challengeRoot();
    const m = meta || pageMeta();
    const hintTokens = [...s.querySelectorAll('[data-test="hint-token"]')]
      .map((el) => el.getAttribute('aria-label')?.trim() || el.textContent?.trim())
      .filter(Boolean);
    if (hintTokens.length) return hintTokens.join(' ');

    const nativeEl = [...s.querySelectorAll('[lang]')].find((el) => isNativeLang(el.getAttribute('lang'), m));
    const t = nativeEl ? cleanChoiceLabel(nativeEl.innerText || nativeEl.textContent) : '';
    return t || '';
  }

  function isWordBankTranslateChallenge(root) {
    const scope = root || challengeRoot();
    if (isMcqRadiogroupChallenge(scope)) return false;
    const header = challengeHeaderText() || scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    if (translateInputH().isTranslateInputChallenge?.(scope, header)) return false;
    if (isWriteInEnglishHeader(header)) return true;
    if (isWriteInTargetHeader(header)) {
      const nativePrompt = extractNativeHintSentence(scope);
      const tokens = extractWordBankTokens(scope);
      if (nativePrompt && tokens.length >= 2) return true;
    }
    return Boolean(
      (scope.querySelector('[data-test="word-bank"]') || findWordBankAnswerArea(scope)) &&
      extractHintSentence(scope),
    );
  }

  function findWordBankTokenContainer(scope) {
    const selectors = ['[data-test="word-bank"]', '[data-test="challenge-tap-token-list"]'];
    for (const sel of selectors) {
      const el = scope.querySelector(sel);
      if (el) return el;
    }
    const challenge = scope.querySelector('[data-test="challenge"]') || scope;
    const groups = [...challenge.querySelectorAll('div')].filter((el) => {
      const btns = el.querySelectorAll(
        'button[data-test*="challenge-tap-token"], button[lang="en"], button[lang="en-US"]',
      );
      return btns.length >= 3 && el.querySelectorAll('button').length >= btns.length;
    });
    groups.sort(
      (a, b) =>
        b.querySelectorAll('button[data-test*="challenge-tap-token"], button[lang="en"]').length -
        a.querySelectorAll('button[data-test*="challenge-tap-token"], button[lang="en"]').length,
    );
    return groups[0] || null;
  }

  function collectEnglishTapTokens(scope, meta) {
    const arte = findWordBankAnswerArea(scope);
    const bank = findWordBankTokenContainer(scope);
    const pool = bank
      ? [...bank.querySelectorAll('button[data-test*="challenge-tap-token"], button')]
      : tapTokenButtons(scope);
    const seen = new Set();
    const out = [];
    for (const btn of pool) {
      if (arte?.contains(btn)) continue;
      if (btn.closest('[data-test="challenge-choice"]')) continue;
      const lang = (btn.getAttribute('lang') || '').toLowerCase();
      if (lang && !isNativeLang(lang, meta)) continue;
      const text = tapTokenTextFromButton(btn);
      if (!text) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(text);
    }
    return out;
  }

  function extractHintSentenceFromPrompt(scope, meta) {
    const m = meta || pageMeta();
    if (!isQueryableScope(scope)) return '';
    const prompt = scope.querySelector('[data-test="challenge-translate-prompt"]');
    if (!prompt) return '';

    const targetParts = [...prompt.querySelectorAll('[lang]')]
      .filter((el) => !isNativeLang(el.getAttribute('lang'), m))
      .map((el) => cleanChoiceLabel(el.innerText || el.textContent))
      .filter((t) => t && t.length > 1 && !isWriteInEnglishHeader(t));
    if (targetParts.length) {
      const sentence = targetParts.join(' ');
      return /[?.!]$/.test(sentence) ? sentence : `${sentence}?`;
    }

    const full = cleanChoiceLabel(prompt.innerText || prompt.textContent);
    if (full && !isWriteInEnglishHeader(full)) {
      return /[?.!]$/.test(full) ? full : `${full}?`;
    }
    return '';
  }

  function extractHintSentenceFromChallengeBody(scope, meta) {
    const m = meta || pageMeta();
    if (!isQueryableScope(scope)) return '';
    const arte = findWordBankAnswerArea(scope);
    const bank = scope.querySelector('[data-test="word-bank"]');
    const parts = [];
    for (const el of scope.querySelectorAll(
      '[data-test="challenge-translate-prompt"] span, [data-test="challenge-prompt"] span, span[lang], p[lang]',
    )) {
      if (arte?.contains(el) || bank?.contains(el)) continue;
      if (el.closest('button[data-test*="challenge-tap-token"]')) continue;
      if (el.closest('[data-test="word-bank"]')) continue;
      const lang = el.getAttribute('lang');
      if (lang && isNativeLang(lang, m)) continue;
      const t = cleanChoiceLabel(el.innerText || el.textContent);
      if (!t || t.length < 2 || isWriteInEnglishHeader(t)) continue;
      parts.push(t);
    }
    if (!parts.length) return '';
    const sentence = parts.join(' ');
    return /[?.!]$/.test(sentence) ? sentence : `${sentence}?`;
  }

  function extractWordBankTokens(root) {
    const scope = root || challengeRoot();
    const meta = pageMeta();
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    const bank = scope.querySelector('[data-test="word-bank"]') || findWordBankTokenContainer(scope);
    if (bank) {
      const fromBank = tapTokenButtons(bank).map(tapTokenTextFromButton).filter(Boolean);
      if (fromBank.length >= 2) return fromBank;
      const fromBankButtons = [...bank.querySelectorAll('button')]
        .map(tapTokenTextFromButton)
        .filter(Boolean);
      if (fromBankButtons.length >= 2) return fromBankButtons;
    }

    if (isWriteInEnglishHeader(header)) {
      const english = collectEnglishTapTokens(scope, meta);
      if (english.length >= 2) return english;
    }

    const arte = findWordBankAnswerArea(scope);
    const fromChallenge = tapTokenButtons(scope)
      .filter((btn) => {
        if (arte?.contains(btn)) return false;
        if (btn.closest('[data-test="challenge-choice"]')) return false;
        if (isWriteInEnglishHeader(header)) {
          const lang = (btn.getAttribute('lang') || '').toLowerCase();
          return !lang || isNativeLang(lang, meta);
        }
        return true;
      })
      .map(tapTokenTextFromButton)
      .filter(Boolean);
    if (fromChallenge.length >= 2) return fromChallenge;

    return [];
  }

  function tapTokenTextFromButton(btn) {
    return (
      btn.querySelector('[data-test="challenge-tap-token-text"]')?.textContent?.trim() ||
      cleanChoiceLabel(btn.textContent)
    );
  }

  function tapTokenButtons(scope) {
    if (!scope) return [];
    const tap = [...scope.querySelectorAll('button[data-test*="challenge-tap-token"]')];
    if (tap.length) return tap;
    const bank = scope.querySelector('[data-test="word-bank"]');
    if (bank) return [...bank.querySelectorAll('button')];
    return [];
  }

  function wordBankSlotText(slot) {
    if (!slot) return '';
    const btn = slot.querySelector('button[data-test*="challenge-tap-token"]');
    if (btn) return tapTokenTextFromButton(btn);
    const nested = slot.querySelector('[data-test="challenge-tap-token-text"]');
    if (nested) return cleanChoiceLabel(nested.textContent);
    const label = slot.getAttribute('aria-label');
    if (label) return cleanChoiceLabel(label);
    return cleanChoiceLabel(slot.innerText || slot.textContent);
  }

  function findWordBankAnswerArea(root) {
    const scope = challengeScope(root);
    if (!isQueryableScope(scope)) return null;
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    const hasWordBank =
      isWriteInEnglishHeader(header) ||
      isWriteInTargetHeader(header) ||
      Boolean(scope.querySelector('[data-test="word-bank"]'));
    if (!hasWordBank) return null;

    const local =
      scope.querySelector('._1arte') ||
      scope.querySelector('[class*="_1arte"]') ||
      scope.querySelector('[data-test="challenge-translate-prompt"]')?.parentElement?.querySelector(
        '._1arte, [class*="_1arte"]',
      );
    if (local) return local;

    const prompt = scope.querySelector('[data-test="challenge-translate-prompt"]');
    if (prompt) {
      const near =
        prompt.closest('[class*="_2w0y3"], [class*="_1dtTU"], [class*="_35mGI"]')?.querySelector(
          '._1arte, [class*="_1arte"]',
        ) || prompt.parentElement?.querySelector('._1arte, [class*="_1arte"]');
      if (near) return near;
    }

    if (isWriteInEnglishHeader(header)) {
      const challenge = scope.querySelector('[data-test="challenge"]') || scope;
      const bank = scope.querySelector('[data-test="word-bank"]') || findWordBankTokenContainer(scope);
      if (bank?.parentElement) {
        const siblings = [...bank.parentElement.children];
        const bankIdx = siblings.indexOf(bank);
        for (let i = bankIdx - 1; i >= 0 && i >= bankIdx - 5; i--) {
          const sib = siblings[i];
          if (
            sib?.querySelector?.(
              'button[data-test*="challenge-tap-token"], ._3gJ3o, [class*="_3gJ3o"]',
            )
          ) {
            return sib;
          }
        }
      }

      const candidates = [...challenge.querySelectorAll('div')].filter((el) => {
        if (bank?.contains(el)) return false;
        if (el.querySelector('[data-test="word-bank"]')) return false;
        const tokens = el.querySelectorAll('button[data-test*="challenge-tap-token"]');
        return tokens.length >= 1 && tokens.length <= 12;
      });
      if (candidates.length) {
        candidates.sort(
          (a, b) =>
            a.querySelectorAll('button[data-test*="challenge-tap-token"]').length -
            b.querySelectorAll('button[data-test*="challenge-tap-token"]').length,
        );
        return candidates[0];
      }

      if (prompt?.parentElement?.querySelector('button[data-test*="challenge-tap-token"], ._3gJ3o, [class*="_3gJ3o"]')) {
        return prompt.parentElement;
      }
    }

    return null;
  }

  function wordBankSlotsHaveAnswer(root) {
    const scope = root || challengeRoot();
    const arte = findWordBankAnswerArea(scope);
    if (!arte) return false;
    const minTokens = wordBankMinSlotTokens(scope);
    const parts = [...arte.querySelectorAll(':scope > ._3gJ3o, :scope > [class*="_3gJ3o"]')]
      .map(wordBankSlotText)
      .filter(Boolean);
    if (parts.length >= minTokens) return true;
    return tapTokenButtons(arte).map(tapTokenTextFromButton).filter(Boolean).length >= minTokens;
  }

  function extractHintSentence(root, meta) {
    const scope = root || challengeRoot();
    const m = meta || pageMeta();
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';

    const fromPrompt = extractHintSentenceFromPrompt(scope, m);
    // Some Duolingo prompts are a single token (e.g. "ʻOno!") even though the word-bank exercise
    // is for a full sentence. Prefer the full sentence when available.
    if (fromPrompt) {
      const t = String(fromPrompt || '').trim();
      const looksLikeSentence = /\s/.test(t) || t.length >= 16;
      if (looksLikeSentence) return fromPrompt;
    }

    const hw = scope.querySelector('span._5HFLU[lang="hw"], span[lang="hw"]');
    if (hw) {
      const full = cleanChoiceLabel(hw.innerText || hw.textContent);
      if (full) {
        const t = String(full || '').trim();
        const looksLikeSentence = /\s/.test(t) || t.length >= 16;
        if (looksLikeSentence) return full;
      }
    }

    const caption =
      scope.querySelector('[data-test="challenge-translate-caption"]')?.innerText?.trim() ||
      scope.querySelector('[data-test="challenge-prompt"]')?.innerText?.trim() ||
      scope.querySelector('[data-test="challenge-translate-prompt"]')?.innerText?.trim();
    if (caption && !isWriteInEnglishHeader(caption)) {
      const cleaned = cleanChoiceLabel(caption);
      if (cleaned) return /[?.!]$/.test(cleaned) ? cleaned : `${cleaned}?`;
    }

    const hintTokens = [...scope.querySelectorAll('[data-test="hint-token"]')]
      .map((el) => el.getAttribute('aria-label')?.trim() || el.textContent?.trim())
      .filter(Boolean);
    if (hintTokens.length) {
      let sentence = hintTokens.join(' ');
      if (!/[?.!]$/.test(sentence)) sentence += '?';
      return sentence;
    }

    const anyTarget = [...scope.querySelectorAll('[lang^="hw"], [lang^="haw"]')].find(
      (el) => !el.closest('[data-test="challenge-choice"]'),
    );
    if (anyTarget) {
      const full = cleanChoiceLabel(anyTarget.innerText || anyTarget.textContent);
      if (full && !isWriteInEnglishHeader(full)) {
        return /[?.!]$/.test(full) ? full : `${full}?`;
      }
    }

    if (isWriteInEnglishHeader(header)) {
      const fromBody = extractHintSentenceFromChallengeBody(scope, m);
      if (fromBody) return fromBody;

      const arte = findWordBankAnswerArea(scope);
      const bank = scope.querySelector('[data-test="word-bank"]');
      const parts = [];
      for (const el of scope.querySelectorAll('[lang]')) {
        if (arte?.contains(el) || bank?.contains(el)) continue;
        if (el.closest('button[data-test*="challenge-tap-token"]')) continue;
        if (el.closest('[data-test="word-bank"]')) continue;
        const lang = el.getAttribute('lang');
        if (isNativeLang(lang, m)) continue;
        const t = cleanChoiceLabel(el.innerText || el.textContent);
        if (t && t.length > 1 && !isWriteInEnglishHeader(t)) parts.push(t);
      }
      if (parts.length) {
        const sentence = parts.join(' ');
        return /[?.!]$/.test(sentence) ? sentence : `${sentence}?`;
      }
    }
    return '';
  }

  function isWordBankExerciseOnPage(root) {
    const scope = root || challengeRoot();
    const header =
      scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || challengeHeaderText();
    if (translateInputH().isTranslateInputChallenge?.(scope, header)) return false;
    if (isWordBankTranslateChallenge(scope)) return true;
    if (findWordBankAnswerArea(scope)) return true;
    if (
      document.querySelector('[data-test*="blame-incorrect"], [data-test*="blame-correct"]') &&
      (findWordBankAnswerArea(scope) || scope.querySelector('[data-test="word-bank"]'))
    ) {
      return true;
    }
    return false;
  }

  function wordBankLooksGraded(root) {
    const scope = root || challengeRoot();

    if (document.querySelector('[data-test*="blame-incorrect"], [data-test*="blame-correct"]')) {
      return true;
    }

    if (
      document.querySelector(
        '[data-test="challenge-continue"], [data-test="continue"], [data-test="challenge-skip"]',
      )
    ) {
      return true;
    }

    if (document.querySelector('[data-test="challenge-solution"]')) return true;
    if (document.querySelector('[data-test="challenge-correct-answer"]')) return true;

    const translateHint = document.querySelector('[data-test="challenge-translate-hint"]');
    if (translateHint) {
      const text = cleanChoiceLabel(translateHint.innerText || translateHint.textContent);
      if (text.length > 2 && !/^(write this|translate)/i.test(text)) return true;
    }

    if (extractWordBankBlameSolutionText(scope)) return true;

    const arte = findWordBankAnswerArea(scope);
    if (arte) {
      const slots = [...arte.querySelectorAll('._3gJ3o, [class*="_3gJ3o"]')];
      for (const slot of slots) {
        if (slot.querySelector('[data-test="challenge-correct"]')) return true;
        const style = window.getComputedStyle(slot);
        const colors = `${style.borderColor} ${style.backgroundColor} ${style.color}`;
        if (
          /rgb\(\s*88,\s*204,\s*2|rgb\(\s*88,\s*167,\s*0|rgb\(\s*209,\s*240,\s*182|rgb\(\s*255,\s*75,\s*75|rgb\(\s*234,\s*43,\s*43|#58cc02|#58a700|#ff4b4b|#ea2b2b/i.test(
            colors,
          )
        ) {
          return true;
        }
      }
    }

    const checkBtn = document.querySelector('[data-test="challenge-check"]');
    if (checkBtn) {
      const disabled =
        checkBtn.disabled ||
        checkBtn.getAttribute('aria-disabled') === 'true' ||
        checkBtn.getAttribute('disabled') != null;
      if (disabled && wordBankSlotsHaveAnswer(scope)) return true;
      if (!disabled) return false;
    }

    return false;
  }

  function extractWordBankSolutionText(root) {
    const scope = root || challengeRoot();
    const meta = pageMeta();
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    const preferEnglish = isWriteInEnglishHeader(header);

    const blameSolution = extractWordBankBlameSolutionText(scope);
    if (blameSolution && !wordBankAnswerRejectsPrompt(blameSolution, scope, meta, preferEnglish)) {
      return blameSolution;
    }

    for (const sel of [
      '[data-test="challenge-solution"]',
      '[data-test="challenge-correct-answer"]',
      '[data-test="challenge-translate-hint"]',
    ]) {
      const el = scope.querySelector(sel) || document.querySelector(sel);
      const text = cleanChoiceLabel(el?.innerText || el?.textContent);
      if (
        text &&
        text.length > 2 &&
        !/^write this/i.test(text) &&
        !/^correct solution/i.test(text) &&
        !wordBankAnswerRejectsPrompt(text, scope, meta, preferEnglish)
      ) {
        return text;
      }
    }
    return '';
  }

  function extractWordBankAnswerFromSlots(root) {
    const scope = root || challengeRoot();
    const meta = pageMeta();
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    const preferEnglish = isWriteInEnglishHeader(header);
    const minTokens = wordBankMinSlotTokens(scope);
    let arte = findWordBankAnswerArea(scope);
    if (!arte) {
      arte =
        scope.querySelector('._1VxfZ') ||
        scope.querySelector('._32DLo') ||
        scope.querySelector('[data-test="challenge-translate-prompt"]')?.parentElement;
    }
    if (!arte) return '';

    const joinTokens = (parts) => {
      const joined = parts.join(' ').trim();
      if (!joined || wordBankAnswerRejectsPrompt(joined, scope, meta, preferEnglish)) return '';
      return joined;
    };

    const directSlots = [...arte.querySelectorAll(':scope > ._3gJ3o, :scope > [class*="_3gJ3o"]')];
    if (directSlots.length) {
      const fromDirect = directSlots.map(wordBankSlotText).filter(Boolean);
      if (fromDirect.length >= minTokens) {
        const joined = joinTokens(fromDirect);
        if (joined) return joined;
      }
    }

    const fromButtons = tapTokenButtons(arte).map(tapTokenTextFromButton).filter(Boolean);
    if (fromButtons.length >= minTokens) {
      const joined = joinTokens(fromButtons);
      if (joined) return joined;
    }

    const fromSlots = [...arte.querySelectorAll('._3gJ3o, [class*="_3gJ3o"]')]
      .map(wordBankSlotText)
      .filter(Boolean);
    if (fromSlots.length >= minTokens) {
      const joined = joinTokens(fromSlots);
      if (joined) return joined;
    }

    const fromEnglishButtons = [...arte.querySelectorAll('button[lang="en"], button[lang="en-US"]')]
      .map(tapTokenTextFromButton)
      .filter(Boolean);
    if (fromEnglishButtons.length >= minTokens) {
      const joined = joinTokens(fromEnglishButtons);
      if (joined) return joined;
    }

    return '';
  }

  function extractWordBankAnswer(root) {
    const scope = root || challengeRoot();
    if (!wordBankLooksGraded(scope)) return '';

    const meta = pageMeta();
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    const preferEnglish = isWriteInEnglishHeader(header);

    const acceptAnswer = (text) => {
      const t = cleanChoiceLabel(text);
      if (!t || t === '?') return '';
      if (wordBankAnswerRejectsPrompt(t, scope, meta, preferEnglish)) return '';
      return t;
    };

    const solution = acceptAnswer(extractWordBankSolutionText(scope));
    if (solution) return solution;

    const fromSlots = acceptAnswer(extractWordBankAnswerFromSlots(scope));
    if (fromSlots) return fromSlots;

    const answerArea =
      scope.querySelector('._1VxfZ') ||
      scope.querySelector('._32DLo') ||
      scope.querySelector('[data-test="challenge-translate-prompt"]')?.parentElement;
    if (answerArea) {
      const fromButtons = tapTokenButtons(answerArea).map(tapTokenTextFromButton).filter(Boolean);
      if (fromButtons.length) {
        const joined = acceptAnswer(fromButtons.join(' '));
        if (joined) return joined;
      }
    }
    return '';
  }

  function buildWordBankCard(meta, root) {
    const scope = root || challengeRoot();
    const instruction =
      scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() ||
      'Write this in English';
    let sentence = extractHintSentence(scope, meta);
    let wordBank = extractWordBankTokens(scope);

    if (isWriteInEnglishHeader(instruction)) {
      if (!sentence) sentence = extractHintSentenceFromChallengeBody(scope, meta);
      if (!wordBank.length) wordBank = collectEnglishTapTokens(scope, meta);
    } else if (isWriteInTargetHeader(instruction)) {
      // e.g. "Write this in Hawaiian" (hard exercise): prompt is native language, word bank is target.
      const nativePrompt = extractNativeHintSentence(scope, meta);
      if (nativePrompt) sentence = nativePrompt;
    }

    if (!sentence || wordBank.length < 2) return null;

    const answer = wordBankLooksGraded(scope) ? extractWordBankAnswer(scope) : '';
    const hasAnswer = Boolean(answer && answer !== '?');

    return withStudy(
      {
        source: 'duolingo',
        front: sentence,
        back: hasAnswer ? answer : '',
        questionType: 'word_bank',
        wordBank,
        activity: 'reverse_translate',
        pendingCorrectAnswer: !hasAnswer,
        notes: `Duolingo: ${instruction}`,
      },
      meta,
      'reverse_translate',
    );
  }

  function captureGradedWordBankCard(meta, root) {
    const scope = root || challengeRoot();
    const header =
      scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || challengeHeaderText();
    if (translateInputH().isTranslateInputChallenge?.(scope, header)) return null;
    if (!isWordBankExerciseOnPage(scope) && !isWordBankTranslateChallenge(scope)) return null;
    if (!wordBankLooksGraded(scope)) return null;

    const answer = extractWordBankAnswer(scope);
    if (!answer || answer === '?') return null;

    let base = buildWordBankCard(meta, scope);
    if (!base) {
      const instruction =
        scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() ||
        'Write this in English';
      const sentence = extractHintSentence(scope, meta);
      const wordBank = extractWordBankTokens(scope);
      if (!sentence || wordBank.length < 2) return null;
      base = withStudy(
        {
          source: 'duolingo',
          front: sentence,
          back: '',
          questionType: 'word_bank',
          wordBank,
          activity: 'reverse_translate',
          pendingCorrectAnswer: true,
          notes: `Duolingo: ${instruction}`,
        },
        meta,
        'reverse_translate',
      );
    }

    return { ...base, back: answer, pendingCorrectAnswer: false };
  }

  function scrapeWordBankChallenge(meta) {
    const root = challengeRoot();
    if (!isWordBankExerciseOnPage(root) && !isWordBankTranslateChallenge(root)) return null;
    const card = buildWordBankCard(meta, root);
    return card ? [card] : null;
  }

  function isFillInMissingWordChallenge(root) {
    const H = fillInH();
    return Boolean(H.isFillInMissingWordChallenge?.(challengeScope(root)));
  }

  function resetFillInTypedSession() {
    fillInTypedSession = { key: '', maxTyped: '' };
    fillInCheckPressed = false;
  }

  function fillInSessionKey(root, meta) {
    return challengeIdentitySignature(root, meta) || challengeSignature(root, meta) || '';
  }

  function noteFillInTypedWord(root, meta, value) {
    const typed = String(value ?? '').trim();
    if (!typed) return;
    const scope = root || challengeRoot();
    const m = meta || pageMeta();
    const key = fillInSessionKey(scope, m);
    if (!key) return;
    if (key !== fillInTypedSession.key) {
      fillInTypedSession = { key, maxTyped: typed };
      return;
    }
    fillInTypedSession.maxTyped = fillInH().pickLongerFillInWord?.(fillInTypedSession.maxTyped, typed) || typed;
  }

  function getFillInTypedWord(scope, meta) {
    const root = challengeRoot();
    const m = meta || pageMeta();
    const searchScope = scope || challengeScope(root);
    const input = searchScope?.querySelector?.('[data-test="challenge-text-input"]');
    const current = String(input?.value ?? '').trim();
    if (current) noteFillInTypedWord(root, m, current);
    const key = fillInSessionKey(root, m);
    const remembered = key && key === fillInTypedSession.key ? fillInTypedSession.maxTyped : '';
    return fillInH().pickLongerFillInWord?.(remembered, current) || remembered || current;
  }

  function buildFillInCard(meta, root) {
    const scope = challengeScope(root);
    const H = fillInH();
    if (!H.isFillInMissingWordChallenge?.(scope)) return null;

    const instruction =
      scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() ||
      'Type the missing word';
    const english = H.extractFillInEnglishPrompt?.(scope) || '';
    const template = H.extractFillInTemplate?.(scope) || H.extractFillInTargetPhrase?.(scope, '') || '';
    if (!english || !template) return null;

    const graded = H.fillInLooksGraded?.(scope);
    const typed = getFillInTypedWord(scope, meta);
    let solutionWord = graded ? H.extractFillInSolutionWord?.(scope) || '' : '';
    if (graded && typed) {
      solutionWord = H.pickLongerFillInWord?.(solutionWord, typed) || typed;
    }
    const fullAnswer = solutionWord ? H.extractFillInTargetPhrase?.(scope, solutionWord) || '' : '';
    const hasAnswer = Boolean(graded && fullAnswer && fullAnswer !== template);

    return withStudy(
      {
        source: 'duolingo',
        front: english,
        back: hasAnswer ? fullAnswer : template,
        questionType: 'fill_in',
        fillInTemplate: template,
        fillInTypedWord: !hasAnswer && typed ? typed : undefined,
        activity: 'fill_in',
        pendingCorrectAnswer: !hasAnswer,
        notes: `Duolingo: ${instruction}`,
      },
      meta,
      'fill_in',
    );
  }

  function scrapeFillInChallenge(meta, root) {
    const card = buildFillInCard(meta, root || challengeRoot());
    return card ? [card] : [];
  }

  function isTranslateInputChallenge(root) {
    const scope = challengeScope(root);
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    return Boolean(translateInputH().isTranslateInputChallenge?.(scope, header));
  }

  function buildTranslateInputCard(meta, root) {
    const scope = challengeScope(root);
    const header = scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    if (!translateInputH().isTranslateInputChallenge?.(scope, header)) return null;

    const instruction = header || 'Write this in Hawaiian';
    const english =
      translateInputH().extractTranslateInputEnglishPrompt?.(scope) ||
      extractNativeHintSentence(scope, meta) ||
      '';
    if (!english) return null;

    const graded = translateInputH().translateInputLooksGraded?.(scope);
    const answer = graded ? translateInputH().extractTranslateInputAnswer?.(scope) || '' : '';
    const hasAnswer = Boolean(answer && answer !== '?');

    return withStudy(
      {
        source: 'duolingo',
        front: english,
        back: hasAnswer ? answer : '',
        questionType: 'free_write',
        activity: 'reverse_translate',
        pendingCorrectAnswer: !hasAnswer,
        notes: `Duolingo: ${instruction}`,
      },
      meta,
      'reverse_translate',
    );
  }

  function scrapeTranslateInputChallenge(meta, root) {
    const card = buildTranslateInputCard(meta, root || challengeRoot());
    return card ? [card] : [];
  }

  function captureGradedTranslateInputCard(meta, root) {
    const scope = challengeScope(root);
    const header =
      scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() ||
      document.querySelector('[data-test="challenge-header"]')?.innerText?.trim() ||
      challengeHeaderText() ||
      '';
    if (!translateInputH().isTranslateInputChallenge?.(scope, header)) return null;
    if (!translateInputH().translateInputLooksGraded?.(scope)) return null;

    const answer = translateInputH().extractTranslateInputAnswer?.(scope) || '';
    if (!answer || answer === '?') return null;

    const english =
      translateInputH().extractTranslateInputEnglishPrompt?.(scope) ||
      translateInputH().extractTranslateInputEnglishPrompt?.(document) ||
      extractNativeHintSentence(scope, meta) ||
      '';

    let base = buildTranslateInputCard(meta, scope);
    if (!base) {
      if (!english) return null;
      base = withStudy(
        {
          source: 'duolingo',
          front: english,
          back: '',
          questionType: 'free_write',
          activity: 'reverse_translate',
          pendingCorrectAnswer: true,
          notes: `Duolingo: ${header || 'Write this in Hawaiian'}`,
        },
        meta,
        'reverse_translate',
      );
    } else if (english && String(base.front || '').trim().length < english.length) {
      base = { ...base, front: english };
    }

    return { ...base, back: answer, pendingCorrectAnswer: false };
  }

  function captureGradedFillInCard(meta, root) {
    const scope = challengeScope(root);
    const H = fillInH();
    if (!H.isFillInMissingWordChallenge?.(scope)) return null;

    const graded = H.fillInLooksGraded?.(scope);
    const typed = getFillInTypedWord(scope, meta);
    if (!graded && !fillInCheckPressed) return null;
    if (!graded && !typed) return null;

    let solutionWord = graded ? H.extractFillInSolutionWord?.(scope) || '' : '';
    solutionWord = H.pickLongerFillInWord?.(solutionWord, typed) || typed;
    if (!solutionWord) return null;

    const blankTemplate =
      H.extractFillInTemplate?.(scope) || H.extractFillInTargetPhrase?.(scope, '') || '';
    let base = buildFillInCard(meta, scope);
    if (!base) {
      const english = H.extractFillInEnglishPrompt?.(scope) || '';
      const template = blankTemplate;
      if (!english || !template) return null;
      base = withStudy(
        {
          source: 'duolingo',
          front: english,
          back: template,
          questionType: 'fill_in',
          fillInTemplate: template,
          activity: 'fill_in',
          pendingCorrectAnswer: true,
          notes: 'Duolingo: Type the missing word',
        },
        meta,
        'fill_in',
      );
    }

    const template = base.fillInTemplate || blankTemplate;
    const fullAnswer = H.extractFillInTargetPhrase?.(scope, solutionWord) || solutionWord;
    return {
      ...base,
      fillInTemplate: template,
      back: fullAnswer,
      fillInTypedWord: undefined,
      pendingCorrectAnswer: false,
    };
  }

  function buildFinalFillInFromTypedSession(meta, root) {
    if (!fillInCheckPressed) return null;
    const H = fillInH();
    const scope = challengeScope(root);
    const typed = fillInTypedSession.maxTyped || getFillInTypedWord(scope, meta);
    if (!typed) return null;

    let base = buildFillInCard(meta, scope);
    if (!base && lastFillInPendingCapture?.card?.fillInTemplate) {
      base = lastFillInPendingCapture.card;
    }
    if (!base) return null;

    const template = base.fillInTemplate || H.extractFillInTemplate?.(scope) || '';
    if (!template) return null;
    const fullAnswer =
      H.extractFillInTargetPhrase?.(scope, typed) || H.composeFillInAnswer?.(template, typed) || typed;
    if (!fullAnswer || fullAnswer === template) return null;

    return {
      ...base,
      fillInTemplate: template,
      back: fullAnswer,
      fillInTypedWord: undefined,
      pendingCorrectAnswer: false,
    };
  }

  function rememberFillInPendingCapture(meta, root) {
    let gradedFillIn = captureGradedFillInCard(meta, root);
    if (!gradedFillIn?.back) {
      gradedFillIn = buildFinalFillInFromTypedSession(meta, root);
    }
    if (!gradedFillIn?.back) return false;
    const sig = fillInGradedSignature(gradedFillIn);
    if (!sig) return false;
    lastFillInPendingCapture = { card: gradedFillIn, sig, meta };
    return true;
  }

  function flushFillInPendingCapture() {
    if (!lastFillInPendingCapture) return false;
    const { card, sig, meta } = lastFillInPendingCapture;
    if (!card?.back || !sig || sig === lastFillInGradedSig) return false;
    lastFillInGradedSig = sig;
    void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card, meta: meta || pageMeta() })
      .then((res) => handleGradedQueueResponse(meta || pageMeta(), challengeRoot(), card, res))
      .catch(() => {
        lastFillInGradedSig = '';
        markExtensionDisconnected();
      });
    return true;
  }

  function resolvedMcqAnswer(correctIdx, graded, answerText) {
    const pending = !graded || correctIdx < 0;
    return {
      correctOptionIndex: pending ? undefined : correctIdx,
      back: pending ? '?' : answerText || '?',
      pendingCorrectAnswer: pending,
    };
  }

  function scrapeMcqRadiogroupChallenge(meta, root) {
    const scope = root || challengeRoot();
    if (!isMcqRadiogroupChallenge(scope)) return null;

    const choiceEls = challengeChoiceElements(scope);
    if (choiceEls.length < 2) return null;

    const header = challengeHeaderText();
    let { prompt, activity, instruction } = extractPromptAndActivity();
    if (!prompt || !validPrompt(prompt, header)) {
      prompt =
        extractMcqEnglishPrompt(scope) ||
        extractMcqEnglishPrompt(document.body) ||
        englishPromptNearChoices(scope) ||
        englishPromptNearChoices(document.body);
    }
    if (!prompt || !validPrompt(prompt, header)) return null;

    const rawLabels = choiceEls.map((el) => choiceLabelFromEl(el) || '');
    const labels = rawLabels.filter((t) => t && !/^\d+$/.test(t));
    const imageUrls = choiceEls.map(imageUrlFromChoiceEl);
    const isImageMcq = imageUrls.filter(Boolean).length >= 2;

    if (isImageMcq) {
      const graded = challengeLooksGraded(choiceEls);
      const correctIdx = findCorrectChoiceIndex(choiceEls);
      const mcqOptions = buildImageMcqOptions(imageUrls, rawLabels);
      const answer = resolvedMcqAnswer(
        correctIdx,
        graded,
        rawLabels[correctIdx] || mcqOptions[correctIdx]?.label,
      );
      return [
        withStudy(
          {
            source: 'duolingo',
            front: prompt,
            back: answer.back,
            questionType: 'mcq_image',
            mcqOptions,
            mcqImageUrls: imageUrls,
            mcqLabels: rawLabels,
            correctOptionIndex: answer.correctOptionIndex,
            activity: activity || 'select_meaning',
            pendingCorrectAnswer: answer.pendingCorrectAnswer,
            notes: instruction ? `Duolingo: ${instruction}` : 'Duolingo (picture choice)',
          },
          meta,
          activity || 'select_meaning',
        ),
      ];
    }

    const texts = labels.length >= 2 ? labels : rawLabels.map((t) => cleanChoiceLabel(t)).filter((t) => t && !/^\d+$/.test(t));
    if (texts.length < 2) return null;

    const graded = challengeLooksGraded(choiceEls);
    const correctIdx = findCorrectChoiceIndex(choiceEls);
    const answer = resolvedMcqAnswer(correctIdx, graded, texts[correctIdx]);
    return [
      withStudy(
        {
          source: 'duolingo',
          front: prompt,
          back: answer.back,
          questionType: 'mcq_text',
          mcqOptions: texts.map((text) => ({ kind: 'text', text })),
          correctOptionIndex: answer.correctOptionIndex,
          activity: activity || 'select_meaning',
          pendingCorrectAnswer: answer.pendingCorrectAnswer,
          notes: instruction ? `Duolingo: ${instruction}` : 'Duolingo (manual capture)',
        },
        meta,
        activity || 'select_meaning',
      ),
    ];
  }

  function scrapeVisibleChallenge(meta) {
    const root = challengeRoot();

    const fillInCards = scrapeFillInChallenge(meta, root);
    if (fillInCards.length) return fillInCards;

    const translateInputCards = scrapeTranslateInputChallenge(meta, root);
    if (translateInputCards.length) return translateInputCards;

    const mcqCards = scrapeMcqRadiogroupChallenge(meta, root);
    if (mcqCards?.length) return mcqCards;

    const wordBankCards = scrapeWordBankChallenge(meta);
    if (wordBankCards?.length) return wordBankCards;

    const header = root.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    if (isWriteInEnglishHeader(header)) {
      const card = buildWordBankCard(meta, root);
      return card ? [card] : [];
    }
    if (isWordBankTranslateChallenge(root)) {
      const card = buildWordBankCard(meta, root);
      if (card) return [card];
      if (!isMcqRadiogroupChallenge(root)) return [];
    }

    const matchCards = scrapeMatchPairsChallenge(meta);
    if (Array.isArray(matchCards) && matchCards.length) {
      return matchCards;
    }

    const cards = [];
    let { prompt, activity, instruction } = extractPromptAndActivity();
    let choiceEls = [...root.querySelectorAll('[data-test="challenge-choice"]')];
    if (!choiceEls.length) {
      choiceEls = [...document.querySelectorAll('[data-test="challenge-choice"]')];
    }

    if (!prompt) {
      const header =
        root.querySelector('[data-test="challenge-header"]')?.innerText?.trim() ||
        document.querySelector('[data-test="challenge-header"]')?.innerText?.trim() ||
        '';
      if (header) prompt = header;
    }

    if (!prompt && choiceEls.length >= 2) {
      const header =
        root.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
      const fallbackEl = [...document.querySelectorAll('[lang^="en"], [data-test="hint-token"]')].find(
        (el) => !el.closest('[data-test="challenge-choice"]') && validPrompt(el.textContent, header),
      );
      if (fallbackEl) prompt = cleanChoiceLabel(fallbackEl.textContent);
    }

    if (choiceEls.length >= 2 && prompt) {
      const rawLabels = choiceEls.map((el) => choiceLabelFromEl(el) || '');
      const labels = rawLabels.filter(Boolean);
      const imageUrls = choiceEls.map(imageUrlFromChoiceEl);
      const imageCount = imageUrls.filter(Boolean).length;
      const isImageMcq = imageCount >= 2;

      if (isImageMcq) {
        const graded = challengeLooksGraded(choiceEls);
        const correctIdx = findCorrectChoiceIndex(choiceEls);
        const mcqOptions = buildImageMcqOptions(imageUrls, rawLabels);
        const answer = resolvedMcqAnswer(
          correctIdx,
          graded,
          rawLabels[correctIdx] || mcqOptions[correctIdx]?.label,
        );
        cards.push(
          withStudy(
            {
              source: 'duolingo',
              front: prompt,
              back: answer.back,
              questionType: 'mcq_image',
              mcqOptions,
              mcqImageUrls: imageUrls,
              mcqLabels: rawLabels,
              correctOptionIndex: answer.correctOptionIndex,
              activity: activity || 'definition',
              pendingCorrectAnswer: answer.pendingCorrectAnswer,
              notes: instruction ? `Duolingo: ${instruction}` : 'Duolingo (picture choice)',
            },
            meta,
            activity || 'definition',
          ),
        );
        return cards;
      }

      const texts = labels.length >= 2 ? labels : choiceEls.map(choiceTextFromEl).filter(Boolean);
      if (texts.length >= 2) {
        const graded = challengeLooksGraded(choiceEls);
        const correctIdx = findCorrectChoiceIndex(choiceEls);
        const answer = resolvedMcqAnswer(correctIdx, graded, texts[correctIdx]);
        cards.push(
          withStudy(
            {
              source: 'duolingo',
              front: prompt,
              back: answer.back,
              questionType: 'mcq_text',
              mcqOptions: texts.map((text) => ({ kind: 'text', text })),
              correctOptionIndex: answer.correctOptionIndex,
              activity: activity || 'select',
              pendingCorrectAnswer: answer.pendingCorrectAnswer,
              notes: instruction ? `Duolingo: ${instruction}` : 'Duolingo (manual capture)',
            },
            meta,
            activity || 'select',
          ),
        );
        return cards;
      }
    }

    const selected =
      document.querySelector('[data-test="challenge-choice"][aria-checked="true"] [data-test="challenge-judge-text"]') ||
      document.querySelector('[data-test="challenge-choice"][aria-checked="true"]');

    let back = selected ? choiceTextFromEl(selected) : '';

    // Word bank / token rows
    if (!back) {
      const tokens = [...document.querySelectorAll('[data-test="challenge-tap-token"], [data-test="word-bank-token"]')]
        .map((el) => el.innerText?.trim())
        .filter(Boolean);
      if (tokens.length === 1) back = tokens[0];
      if (tokens.length > 1 && !prompt) {
        cards.push({
          source: 'duolingo',
          questionType: 'flashcard',
          front: tokens.join(' '),
          back: meta.skill || 'phrase',
          notes: 'Duolingo word bank (manual capture)',
        });
        return cards;
      }
    }

    if (!back) {
      const caption = document.querySelector('[data-test="challenge-translate-caption"]');
      back = caption?.innerText?.trim() || '';
    }

    if (prompt && back && prompt !== back) {
      cards.push({
        source: 'duolingo',
        questionType: 'flashcard',
        front: prompt,
        back,
        notes: instruction ? `Duolingo: ${instruction}` : 'Duolingo (manual capture)',
      });
    } else if (prompt) {
      cards.push({
        source: 'duolingo',
        questionType: 'flashcard',
        front: prompt,
        back: prompt,
        notes: 'Duolingo (prompt only — edit in extension popup)',
      });
    }

    return cards;
  }

  let gradeObserverTimer = null;
  let matchPairDomTimer = null;
  let lastMatchPairProgressSig = '';
  let lastWordBankGradedSig = '';
  let lastMcqGradedSig = '';
  let lastFillInGradedSig = '';
  let lastFillInPendingCapture = null;
  let fillInTypedSession = { key: '', maxTyped: '' };
  let fillInCheckPressed = false;
  let lastTranslateInputGradedSig = '';
  let lastChallengeHeader = '';
  let lastChallengeSig = '';
  let lastChallengeIdentity = '';
  let lastPathname = location?.pathname || '';
  let autoSaveTimer = null;
  let lastAutoSaveSig = '';
  let lastAutoSaveIdentity = '';
  let lastQueueSaveButtonStatus = '';

  function parseWordBankIdentity(identity) {
    const parts = String(identity || '').split('::');
    if (parts.length < 3 || parts[1] !== 'wb') return null;
    return {
      header: parts[0],
      tokens: new Set((parts[2] || '').split('|').filter(Boolean)),
    };
  }

  /** True when the next identity is the same word-bank exercise with more tokens loaded. */
  function wordBankIdentityGrowing(prev, next) {
    const a = parseWordBankIdentity(prev);
    const b = parseWordBankIdentity(next);
    if (!a || !b || a.header !== b.header) return false;
    if (b.tokens.size <= a.tokens.size) return false;
    for (const t of a.tokens) if (!b.tokens.has(t)) return false;
    return true;
  }

  function mutationIsLayoutNoise(mutation) {
    const nodes = [];
    if (mutation.target instanceof Element) nodes.push(mutation.target);
    for (const node of mutation.addedNodes || []) {
      if (node instanceof Element) nodes.push(node);
    }
    for (const node of nodes) {
      if (
        mutation.type === 'attributes' &&
        (mutation.attributeName === 'style' || mutation.attributeName === 'class')
      ) {
        if (node.matches?.('[data-test="hint-token"]')) return true;
        if (
          node.closest?.(
            'svg, canvas, [class*="speaker"], [class*="animated-speaker"], [class*="lottie"], button[class*="_1GJVt"]',
          )
        ) {
          return true;
        }
      }
    }
    return false;
  }

  function cardAutosaveSignature(card) {
    const qt = String(card?.questionType || 'flashcard');
    const front = String(card?.front || '').trim();
    const back = String(card?.back || '').trim();
    if (qt === 'fill_in') {
      const template = String(card?.fillInTemplate || back || '').trim();
      const typed = String(card?.fillInTypedWord || '').trim();
      const answerSig =
        card?.pendingCorrectAnswer === false && back && !/\[___\]|___/.test(back) ? back : '';
      return [qt, front, template, typed, answerSig].join('::');
    }
    if (qt === 'free_write') {
      const answerSig = back && back !== '?' ? back : '';
      return [qt, front, answerSig].join('::');
    }
    const wb = Array.isArray(card?.wordBank) ? card.wordBank.join('|') : '';
    const labels = Array.isArray(card?.mcqLabels) ? card.mcqLabels.join('|') : '';
    const opts = Array.isArray(card?.mcqOptions)
      ? card.mcqOptions
        .map((o) => (o?.kind === 'text' ? o.text : o?.sourceUrl || o?.assetKey || o?.label || ''))
        .join('|')
      : '';
    const pairs = Array.isArray(card?.matchPairsDeck || card?.matchPairs)
      ? (card.matchPairsDeck || card.matchPairs)
        .map((p) => `${String(p?.front || '').trim()}=>${String(p?.back || '').trim()}`)
        .join('|')
      : '';
    const exerciseKey = String(card?.matchPairsExerciseKey || '');
    return [qt, front, back, wb, labels, opts, pairs, exerciseKey].join('::');
  }

  function challengeSignature(root, meta) {
    const scope = root || challengeRoot();
    if (!isQueryableScope(scope)) return '';
    const header = cleanChoiceLabel(scope.querySelector('[data-test="challenge-header"]')?.innerText || '');
    const prompt = cleanChoiceLabel(extractMcqEnglishPrompt(scope) || '');
    const choices = challengeChoiceElements(scope)
      .map((el) => cleanChoiceLabel(choiceLabelFromEl(el) || ''))
      .filter(Boolean)
      .join('|');
    const hint = cleanChoiceLabel(extractHintSentence(scope, meta) || '');
    const hasWordBank = Boolean(scope.querySelector('[data-test="word-bank"]') || findWordBankAnswerArea(scope));
    // Header is often constant ("Select the correct meaning"), so include prompt/choices/hint.
    return [header, prompt, choices, hasWordBank ? hint : ''].filter(Boolean).join('::');
  }

  /** Stable per-card identity — ignores progressive hint-token loading and layout-only DOM churn. */
  function challengeIdentitySignature(root, meta) {
    const scope = root || challengeRoot();
    if (!isQueryableScope(scope)) return '';
    const header = cleanChoiceLabel(scope.querySelector('[data-test="challenge-header"]')?.innerText || '');
    if (isMatchPairsChallenge(scope)) {
      const cards = scrapeMatchPairsChallenge(meta);
      const key =
        Array.isArray(cards) && cards[0]?.matchPairsExerciseKey
          ? String(cards[0].matchPairsExerciseKey)
          : '';
      if (key) return [header, 'mp', key].join('::');
    }
    const wb = extractWordBankTokens(scope)
      .map((w) => String(w || '').trim())
      .filter(Boolean)
      .sort()
      .join('|');
    if (wb) return [header, 'wb', wb].join('::');
    if (fillInH().isFillInMissingWordChallenge?.(scope)) {
      const english = fillInH().extractFillInEnglishPrompt?.(scope) || '';
      const template = fillInH().extractFillInTargetPhrase?.(scope, '') || '';
      if (english && template) return [header, 'fill_in', english, template].join('::');
    }
    if (translateInputH().isTranslateInputChallenge?.(scope, header)) {
      const english =
        translateInputH().extractTranslateInputEnglishPrompt?.(scope) ||
        extractNativeHintSentence(scope, meta) ||
        '';
      if (english) return [header, 'tw', english].join('::');
    }
    const choices = challengeChoiceElements(scope)
      .map((el) => cleanChoiceLabel(choiceLabelFromEl(el) || ''))
      .filter(Boolean)
      .sort()
      .join('|');
    if (choices) return [header, 'mcq', choices].join('::');
    const prompt = cleanChoiceLabel(extractMcqEnglishPrompt(scope) || extractHintSentence(scope, meta) || '');
    return [header, prompt].filter(Boolean).join('::');
  }

  function scheduleAutoSaveCurrentCard(meta, root) {
    if (!runtimeContextValid()) return;
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = null;
      try {
        if (!runtimeContextValid()) return;
        const m = meta || pageMeta();
        const r = root || challengeRoot();
        if (!isQueryableScope(r)) return;

        let cards = [];
        if (isMatchPairsChallenge(r)) {
          const matchCards = scrapeMatchPairsChallenge(m);
          if (matchCards?.pending) return;
          if (Array.isArray(matchCards) && matchCards.length) cards = matchCards;
        } else if (isTranslateInputChallenge(r)) {
          const tw = scrapeTranslateInputChallenge(m, r);
          if (tw.length) cards = tw;
        } else if (
          isWordBankExerciseOnPage(r) ||
          isWriteInEnglishHeader(challengeHeaderText()) ||
          isWordBankTranslateChallenge(r)
        ) {
          const wb = scrapeWordBankChallenge(m);
          if (Array.isArray(wb) && wb.length) cards = wb;
        } else if (isFillInMissingWordChallenge(r)) {
          const fi = scrapeFillInChallenge(m, r);
          if (fi.length) cards = fi;
        } else if (isMcqRadiogroupChallenge(r)) {
          const mcq = scrapeMcqRadiogroupChallenge(m, r);
          if (Array.isArray(mcq) && mcq.length) cards = mcq;
        } else {
          const scraped = scrapeVisibleChallenge(m);
          if (Array.isArray(scraped) && scraped.length) cards = scraped;
        }

        if (!cards.length) {
          const shouldRetryFillIn = isFillInMissingWordChallenge(r);
          const shouldRetryTranslateInput = isTranslateInputChallenge(r);
          const shouldRetryWordBank =
            isWordBankExerciseOnPage(r) ||
            isWriteInEnglishHeader(challengeHeaderText()) ||
            isWordBankTranslateChallenge(r);
          if (shouldRetryFillIn || shouldRetryTranslateInput || shouldRetryWordBank) {
            setTimeout(() => scheduleAutoSaveCurrentCard(m, r), 220);
            setTimeout(() => scheduleAutoSaveCurrentCard(m, r), 520);
            setTimeout(() => scheduleAutoSaveCurrentCard(m, r), 1000);
          }
          return;
        }
        const sig = cards.map(cardAutosaveSignature).filter(Boolean).join('||');
        if (!sig) return;
        const identitySig = challengeIdentitySignature(r, m);
        const btn = document.getElementById('ll-capture-btn');
        if (sig === lastAutoSaveSig) {
          reapplyCaptureButtonStatus(btn);
          return;
        }
        if (
          identitySig &&
          identitySig === lastAutoSaveIdentity &&
          !wordBankIdentityGrowing(lastAutoSaveIdentity, identitySig) &&
          !(fillInH().fillInIdentityGrowing?.(lastAutoSaveIdentity, identitySig)) &&
          !(translateInputH().translateInputIdentityGrowing?.(lastAutoSaveIdentity, identitySig))
        ) {
          reapplyCaptureButtonStatus(btn);
        }
        if (btn && !['saved', 'existing', 'answer_added'].includes(btn.dataset.llSaveStatus || '')) {
          setCaptureButtonIndicator(btn, 'saving');
        }

        void queueCards(cards, m, { upsert: true, manualSave: false })
          .then((res) => {
            const saveBtn = document.getElementById('ll-capture-btn');
            reflectQueueSaveOnButton(saveBtn, res);
            if (res?.ok) {
              lastAutoSaveSig = sig;
              if (identitySig) lastAutoSaveIdentity = identitySig;
            }
          })
          .catch(() => { });
      } catch (_err) {
        // Auto-save should never interrupt the session UI.
      }
    }, 180);
  }

  function wordBankGradedSignature(card) {
    const front = String(card?.front || '')
      .toLowerCase()
      .replace(/[\u02bb\u2018\u2019`´]/g, "'")
      .replace(/[^\p{L}\p{N}\s']/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
    const back = String(card?.back || '').trim().toLowerCase();
    return `${front}::${back}`;
  }

  function markGradedCardAutosaved(card) {
    const sig = cardAutosaveSignature(card);
    if (sig) lastAutoSaveSig = sig;
  }

  function handleGradedQueueResponse(meta, root, gradedCard, res) {
    if (!res?.ok) {
      if (/refresh this Duolingo tab/i.test(res?.error || '')) markExtensionDisconnected();
      return;
    }
    markGradedCardAutosaved(gradedCard);
    const btn = document.getElementById('ll-capture-btn');
    if (res.enqueued) {
      setCaptureButtonIndicator(btn, 'saved');
      return;
    }
    if (res.updated || res.previouslySeen || res.skipped || res.alreadySynced) {
      setCaptureButtonIndicator(btn, 'existing');
      return;
    }
    persistGradedAnswerToQueue(meta, root, gradedCard);
  }

  function handleMcqGradedResponse(gradedCard, res) {
    if (!res?.ok) {
      if (/refresh this Duolingo tab/i.test(res?.error || '')) markExtensionDisconnected();
      return;
    }
    markGradedCardAutosaved(gradedCard);
    const btn = document.getElementById('ll-capture-btn');
    setCaptureButtonIndicator(btn, res.enqueued ? 'saved' : 'existing');
  }

  function sendWordBankGradedUpdate(meta, root) {
    const gradedWordBank = captureGradedWordBankCard(meta, root);
    if (!gradedWordBank?.back) return false;
    const sig = wordBankGradedSignature(gradedWordBank);
    if (!sig || sig === lastWordBankGradedSig) return false;
    lastWordBankGradedSig = sig;
    void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card: gradedWordBank, meta })
      .then((res) => handleGradedQueueResponse(meta, root, gradedWordBank, res))
      .catch(() => {
        markExtensionDisconnected();
      });
    return true;
  }

  function fillInGradedSignature(card) {
    const front = String(card?.front || '').trim().toLowerCase();
    const back = String(card?.back || '').trim().toLowerCase();
    return `${front}::${back}`;
  }

  function persistGradedAnswerToQueue(meta, root, gradedCard) {
    if (!gradedCard?.back) return;
    void queueCards([gradedCard], meta, { upsert: true, manualSave: true }).then((res) => {
      if (res?.ok) {
        markGradedCardAutosaved(gradedCard);
        reflectQueueSaveOnButton(document.getElementById('ll-capture-btn'), res);
      }
    });
  }

  function sendFillInGradedUpdate(meta, root) {
    rememberFillInPendingCapture(meta, root);
    const gradedFillIn = lastFillInPendingCapture?.card;
    if (!gradedFillIn?.back) return false;
    const sig = fillInGradedSignature(gradedFillIn);
    if (!sig || sig === lastFillInGradedSig) return false;
    lastFillInGradedSig = sig;
    void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card: gradedFillIn, meta })
      .then((res) => handleGradedQueueResponse(meta, root, gradedFillIn, res))
      .catch(() => {
        lastFillInGradedSig = '';
        markExtensionDisconnected();
      });
    return true;
  }

  function sendTranslateInputGradedUpdate(meta, root) {
    const graded = captureGradedTranslateInputCard(meta, root);
    if (!graded?.back) return false;
    const sig = `${String(graded.front || '').trim().toLowerCase()}::${String(graded.back || '').trim().toLowerCase()}`;
    if (!sig || sig === lastTranslateInputGradedSig) return false;
    lastTranslateInputGradedSig = sig;
    void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card: graded, meta })
      .then((res) => handleGradedQueueResponse(meta, root, graded, res))
      .catch(() => {
        lastTranslateInputGradedSig = '';
        markExtensionDisconnected();
      });
    return true;
  }

  function countMatchedTokensOnPage(root, meta) {
    return collectMatchedTokens(root || challengeRoot(), meta).length;
  }

  function mutationSignalsNewMatchedPair(mutation) {
    const el = mutation.target;
    if (!(el instanceof Element)) return false;
    const btn =
      el.matches?.('button[data-test*="challenge-tap-token"]') ?
        el
        : el.closest?.('button[data-test*="challenge-tap-token"]');
    if (!btn) return false;

    if (mutation.type === 'attributes') {
      const attr = mutation.attributeName;
      if (attr === 'aria-disabled' && btn.getAttribute('aria-disabled') === 'true') return true;
      if (attr === 'disabled' && btn.disabled) return true;
      if (attr === 'class' && tokenIsMatchedOnPage(btn)) return true;
    }

    if (mutation.type === 'childList') {
      for (const node of mutation.addedNodes) {
        if (!(node instanceof Element)) continue;
        const host =
          node.matches?.('button[data-test*="challenge-tap-token"]') ?
            node
            : node.closest?.('button[data-test*="challenge-tap-token"]') ||
            node.querySelector?.('button[data-test*="challenge-tap-token"]');
        if (host && tokenIsMatchedOnPage(host)) return true;
      }
    }

    return false;
  }

  function runMatchPairDomCapture(meta, root, { followUp = false } = {}) {
    if (!runtimeContextValid()) return;
    if (!isMatchPairsChallenge(root)) return;
    const matchedCount = countMatchedTokensOnPage(root, meta);
    if (matchedCount < 2) return;

    learnFromMatchedSnapshot(root, meta);
    sendMatchPairQueueUpdate(meta, root);

    const gainedPair = matchedCount >= lastMatchedTokenCountOnPage + 2;
    if (gainedPair || followUp) {
      for (const ms of [150, 350, 700, 1200]) {
        setTimeout(() => {
          if (!runtimeContextValid()) return;
          const scope = challengeRoot();
          if (!isMatchPairsChallenge(scope)) return;
          const m = pageMeta();
          learnFromMatchedSnapshot(scope, m);
          sendMatchPairQueueUpdate(m, scope);
        }, ms);
      }
    }
    lastMatchedTokenCountOnPage = matchedCount;
  }

  function scheduleMatchPairDomCapture() {
    if (!runtimeContextValid()) return;
    if (matchPairDomTimer) clearTimeout(matchPairDomTimer);
    matchPairDomTimer = setTimeout(() => {
      matchPairDomTimer = null;
      if (!runtimeContextValid()) return;
      const root = challengeRoot();
      if (!isMatchPairsChallenge(root)) return;
      runMatchPairDomCapture(pageMeta(), root);
    }, 80);
  }

  function scheduleGradeCapture() {
    if (!runtimeContextValid()) return;
    extensionDisconnected = false;
    if (gradeObserverTimer) clearTimeout(gradeObserverTimer);
    gradeObserverTimer = setTimeout(() => {
      if (!runtimeContextValid()) return;
      extensionDisconnected = false;
      try {
        const meta = pageMeta();
        const root = challengeRoot();
        if (!isQueryableScope(root)) return;
        const sig = challengeSignature(root, meta);
        const identity = challengeIdentitySignature(root, meta);
        const btn = document.getElementById('ll-capture-btn');
        if (identity && identity !== lastChallengeIdentity) {
          if (wordBankIdentityGrowing(lastChallengeIdentity, identity)) {
            lastChallengeIdentity = identity;
            lastChallengeSig = sig || lastChallengeSig;
            scheduleAutoSaveCurrentCard(meta, root);
          } else if (fillInH().fillInIdentityGrowing?.(lastChallengeIdentity, identity)) {
            lastChallengeIdentity = identity;
            lastChallengeSig = sig || lastChallengeSig;
            scheduleAutoSaveCurrentCard(meta, root);
          } else if (translateInputH().translateInputIdentityGrowing?.(lastChallengeIdentity, identity)) {
            lastChallengeIdentity = identity;
            lastChallengeSig = sig || lastChallengeSig;
            scheduleAutoSaveCurrentCard(meta, root);
          } else {
            flushFillInPendingCapture();
            lastChallengeIdentity = identity;
            lastChallengeSig = sig || '';
            lastAutoSaveSig = '';
            lastAutoSaveIdentity = '';
            lastMatchPairProgressSig = '';
            lastWordBankGradedSig = '';
            lastMcqGradedSig = '';
            lastFillInGradedSig = '';
            lastFillInPendingCapture = null;
            resetFillInTypedSession();
            lastTranslateInputGradedSig = '';
            resetMatchPairSession();
            setCaptureButtonIndicator(btn, '');
            scheduleAutoSaveCurrentCard(meta, root);
          }
        } else if (sig && sig !== lastChallengeSig) {
          // Same exercise (e.g. "Previous mistake" word bank) — hint tokens/layout may still be loading.
          lastChallengeSig = sig;
          if (!lastAutoSaveSig) scheduleAutoSaveCurrentCard(meta, root);
          else reapplyCaptureButtonStatus(btn);
        }
        const pathNow = location?.pathname || '';
        if (pathNow && pathNow !== lastPathname) {
          flushFillInPendingCapture();
          lastPathname = pathNow;
          lastChallengeHeader = '';
          lastChallengeSig = '';
          lastChallengeIdentity = '';
          lastAutoSaveSig = '';
          lastAutoSaveIdentity = '';
          lastMatchPairProgressSig = '';
          lastWordBankGradedSig = '';
          lastMcqGradedSig = '';
          lastFillInGradedSig = '';
          lastFillInPendingCapture = null;
          resetFillInTypedSession();
          lastTranslateInputGradedSig = '';
          resetMatchPairSession();
          setCaptureButtonIndicator(document.getElementById('ll-capture-btn'), '');
          scheduleAutoSaveCurrentCard(meta, root);
        }
        const header = root.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
        if (header !== lastChallengeHeader) {
          flushFillInPendingCapture();
          lastChallengeHeader = header;
          lastChallengeSig = '';
          lastChallengeIdentity = '';
          lastAutoSaveSig = '';
          lastAutoSaveIdentity = '';
          lastMatchPairProgressSig = '';
          lastWordBankGradedSig = '';
          lastMcqGradedSig = '';
          lastFillInGradedSig = '';
          lastFillInPendingCapture = null;
          resetFillInTypedSession();
          lastTranslateInputGradedSig = '';
          resetMatchPairSession();
          setCaptureButtonIndicator(document.getElementById('ll-capture-btn'), '');
          scheduleAutoSaveCurrentCard(meta, root);
        }

        if (isMatchPairsChallenge(root)) {
          learnFromMatchedSnapshot(root, meta);
          sendMatchPairQueueUpdate(meta, root);
          return;
        }

        if (isTranslateInputChallenge(root)) {
          if (sendTranslateInputGradedUpdate(meta, root)) return;
        }
        if (sendWordBankGradedUpdate(meta, root)) return;
        if (sendFillInGradedUpdate(meta, root)) return;

        const choiceEls = [...document.querySelectorAll('[data-test="challenge-choice"]')];
        if (choiceEls.length < 2 || !mcqLooksGraded(choiceEls)) return;

        const correctIdx = findCorrectChoiceIndex(choiceEls);
        if (correctIdx < 0) return;

        const cards = scrapeVisibleChallenge(meta);
        const mcq = cards.find(
          (c) =>
            (c.questionType === 'mcq_text' || c.questionType === 'mcq_image') &&
            (c.mcqOptions?.length >= 2 || c.mcqLabels?.length >= 2),
        );
        if (!mcq) return;

        mcq.correctOptionIndex = correctIdx;
        mcq.back = mcqOptionBackFromScraped(mcq, correctIdx);
        mcq.pendingCorrectAnswer = false;
        const mcqSig = `${mcq.front}:${mcq.correctOptionIndex}:${mcq.back}`;
        if (mcqSig === lastMcqGradedSig) return;
        lastMcqGradedSig = mcqSig;
        void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card: mcq, meta })
          .then((res) => handleMcqGradedResponse(mcq, res))
          .catch(() => {
            markExtensionDisconnected();
          });
      } catch (err) {
        console.warn('[Learn Languages] grade capture failed:', err);
      }
    }, 400);
  }

  function mountGradeObserver() {
    const gradeObserver = new MutationObserver((mutations) => {
      if (!runtimeContextValid()) return;
      if (
        isMatchPairsChallenge(challengeRoot()) &&
        mutations.some((mutation) => mutationSignalsNewMatchedPair(mutation))
      ) {
        scheduleMatchPairDomCapture();
      }
      const meaningful = mutations.some((mutation) => !mutationIsLayoutNoise(mutation));
      if (!meaningful) {
        reapplyCaptureButtonStatus(document.getElementById('ll-capture-btn'));
        return;
      }
      scheduleGradeCapture();
    });
    gradeObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-checked', 'aria-disabled', 'aria-pressed', 'aria-label', 'disabled', 'class', 'style'],
    });
    trackActivityDisposable(() => gradeObserver.disconnect());

    const onFillInInputEvent = (event) => {
      if (extensionDisconnected) return;
      const input = event.target;
      if (!input?.matches?.('[data-test="challenge-text-input"]')) return;
      if (event.type === 'input' && event.isComposing) return;
      const root = challengeRoot();
      if (!isFillInMissingWordChallenge(root)) return;
      noteFillInTypedWord(root, pageMeta(), input.value);
      scheduleAutoSaveCurrentCard(pageMeta(), root);
    };
    document.addEventListener('input', onFillInInputEvent, true);
    document.addEventListener('compositionend', onFillInInputEvent, true);
    trackActivityDisposable(() => {
      document.removeEventListener('input', onFillInInputEvent, true);
      document.removeEventListener('compositionend', onFillInInputEvent, true);
    });

    const tryCaptureGradedNow = () => {
      try {
        if (!runtimeContextValid()) return;
        const meta = pageMeta();
        const root = challengeRoot();
        if (!isQueryableScope(root)) return;
        if (isFillInMissingWordChallenge(root)) {
          rememberFillInPendingCapture(meta, root);
        }
        if (isTranslateInputChallenge(root)) {
          sendTranslateInputGradedUpdate(meta, root);
        }
        sendWordBankGradedUpdate(meta, root);
        sendFillInGradedUpdate(meta, root);
        flushFillInPendingCapture();
        // MCQ
        const choiceEls = [...document.querySelectorAll('[data-test="challenge-choice"]')];
        if (choiceEls.length >= 2 && mcqLooksGraded(choiceEls)) {
          const correctIdx = findCorrectChoiceIndex(choiceEls);
          if (correctIdx >= 0) {
            const cards = scrapeVisibleChallenge(meta);
            const mcq = cards.find(
              (c) =>
                (c.questionType === 'mcq_text' || c.questionType === 'mcq_image') &&
                (c.mcqOptions?.length >= 2 || c.mcqLabels?.length >= 2),
            );
            if (mcq) {
              mcq.correctOptionIndex = correctIdx;
              mcq.back = mcqOptionBackFromScraped(mcq, correctIdx);
              mcq.pendingCorrectAnswer = false;
              void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card: mcq, meta }).then((res) => {
                handleMcqGradedResponse(mcq, res);
              });
            }
          }
        }
      } catch {
        // ignore
      }
    };

    const onCheckClick = (event) => {
      if (extensionDisconnected) return;
      // Never interfere with Duolingo audio playback controls.
      if (
        event?.target?.closest?.(
          '[data-test*="audio"], [data-test*="sound"], [aria-label*="Listen"], [aria-label*="Sound"], [aria-label*="audio"], [aria-label*="sound"]',
        )
      ) {
        return;
      }
      const check = event.target.closest('[data-test="challenge-check"]');
      if (!check) return;
      const root = challengeRoot();
      const isMatch = isMatchPairsChallenge(root);
      const isWordBank =
        isWordBankExerciseOnPage(root) || isWordBankTranslateChallenge(root);
      const isFillIn = isFillInMissingWordChallenge(root);
      const isTranslateInput = isTranslateInputChallenge(root);
      const isMcq = isMcqRadiogroupChallenge(root);
      if (!isMatch && !isWordBank && !isFillIn && !isTranslateInput && !isMcq) return;
      if (isFillIn) {
        const input = root.querySelector('[data-test="challenge-text-input"]');
        if (input) noteFillInTypedWord(root, pageMeta(), input.value);
        fillInCheckPressed = true;
      }
      // Capture as early as possible before the UI transitions away.
      tryCaptureGradedNow();
      if (isFillIn) {
        for (const ms of [80, 200, 400, 800, 1500, 2800]) {
          setTimeout(() => {
            if (!runtimeContextValid()) return;
            const m = pageMeta();
            const r = challengeRoot();
            rememberFillInPendingCapture(m, r);
            sendFillInGradedUpdate(m, r);
            flushFillInPendingCapture();
          }, ms);
        }
      }
      for (const ms of [400, 700, 1200, 1800, 2800, 4000, 5500]) {
        setTimeout(() => scheduleGradeCapture(), ms);
      }
    };

    const onContinueClick = (event) => {
      if (extensionDisconnected) return;
      const cont = event.target.closest('[data-test="challenge-continue"], [data-test="continue"]');
      if (!cont) return;
      // If the user taps through quickly, grab graded state immediately.
      tryCaptureGradedNow();
      // And once more on next tick, in case grading animates in.
      setTimeout(() => tryCaptureGradedNow(), 80);
      for (const ms of [150, 350, 700]) {
        setTimeout(() => {
          if (!runtimeContextValid()) return;
          flushFillInPendingCapture();
        }, ms);
      }
    };

    const onMcqChoiceClick = (event) => {
      if (extensionDisconnected) return;
      if (
        event?.target?.closest?.(
          '[data-test*="audio"], [data-test*="sound"], [aria-label*="Listen"], [aria-label*="Sound"], [aria-label*="audio"], [aria-label*="sound"]',
        )
      ) {
        return;
      }
      const choice = event.target.closest('[data-test="challenge-choice"], [role="radio"]');
      if (!choice) return;
      const root = challengeRoot();
      if (!isMcqRadiogroupChallenge(root)) return;
      for (const ms of [250, 600, 1100, 1800, 2800]) {
        setTimeout(() => scheduleGradeCapture(), ms);
      }
    };
    document.addEventListener('click', onMcqChoiceClick, true);
    trackActivityDisposable(() => document.removeEventListener('click', onMcqChoiceClick, true));

    const onWordBankTokenClick = (event) => {
      if (extensionDisconnected) return;
      if (
        event?.target?.closest?.(
          '[data-test*="audio"], [data-test*="sound"], [aria-label*="Listen"], [aria-label*="Sound"], [aria-label*="audio"], [aria-label*="sound"]',
        )
      ) {
        return;
      }
      const token = event.target.closest('button[data-test*="challenge-tap-token"]');
      if (!token) return;
      const root = challengeRoot();
      if (!isWordBankExerciseOnPage(root) && !isWordBankTranslateChallenge(root)) return;
      for (const ms of [200, 500, 900, 1500, 2500]) {
        setTimeout(() => sendWordBankGradedUpdate(pageMeta(), challengeRoot()), ms);
      }
    };
    document.addEventListener('click', onWordBankTokenClick, true);
    trackActivityDisposable(() => document.removeEventListener('click', onWordBankTokenClick, true));

    const onMatchTokenClick = (event) => {
      if (!runtimeContextValid()) return;
      if (
        event?.target?.closest?.(
          '[data-test*="audio"], [data-test*="sound"], [aria-label*="Listen"], [aria-label*="Sound"], [aria-label*="audio"], [aria-label*="sound"]',
        )
      ) {
        return;
      }
      const token = event.target.closest('button[data-test*="challenge-tap-token"]');
      if (!token || !isMatchPairsChallenge(challengeRoot())) return;
      const meta = pageMeta();
      const root = challengeRoot();
      const previousSelection = pendingMatchSelection;
      pendingMatchSelection = { el: token, meta };

      if (previousSelection?.el && previousSelection.el !== token) {
        const first = previousSelection.el;
        const second = token;
        pendingMatchSelection = null;
        tryRecordPairFromClick(first, second, meta);
        for (const ms of [0, 100, 250, 500, 900, 1600, 2800]) {
          setTimeout(() => {
            learnFromMatchedSnapshot(root, meta);
            sendMatchPairQueueUpdate(meta, root);
            scheduleGradeCapture();
          }, ms);
        }
        return;
      }

      for (const ms of [80, 200, 450, 900, 1600, 2800, 4200, 6000]) {
        setTimeout(() => {
          learnFromMatchedSnapshot(root, meta);
          sendMatchPairQueueUpdate(meta, root);
          scheduleGradeCapture();
        }, ms);
      }
    };
    document.addEventListener('click', onMatchTokenClick, true);
    trackActivityDisposable(() => document.removeEventListener('click', onMatchTokenClick, true));
    document.addEventListener('click', onCheckClick, true);
    trackActivityDisposable(() => document.removeEventListener('click', onCheckClick, true));
    document.addEventListener('click', onContinueClick, true);
    trackActivityDisposable(() => document.removeEventListener('click', onContinueClick, true));

    const onSkillPathClick = (event) => {
      if (extensionDisconnected) return;
      captureSkillPathFromLessonClick(event);
    };
    document.addEventListener('click', onSkillPathClick, true);
    trackActivityDisposable(() => document.removeEventListener('click', onSkillPathClick, true));
  }

  const captureButtonObserver = new MutationObserver(() => {
    mountCaptureButton();
  });
  trackLifecycleDisposable(() => captureButtonObserver.disconnect());
  trackActivityDisposable(() => {
    if (gradeObserverTimer) clearTimeout(gradeObserverTimer);
    if (matchPairDomTimer) clearTimeout(matchPairDomTimer);
  });

  function bootCaptureUi() {
    extensionDisconnected = false;
    mountCaptureButton();
    captureButtonObserver.observe(document.documentElement, { childList: true, subtree: true });
    const keepAliveId = setInterval(() => {
      if (!document.getElementById('ll-capture-btn')) mountCaptureButton();
    }, 2500);
    trackLifecycleDisposable(() => clearInterval(keepAliveId));

    if (!extensionContextValid()) {
      markExtensionDisconnected();
      return;
    }
    connectCapturePort();
    mountGradeObserver();

    // Some Duolingo screens (especially "New word" at the start of a lesson) can render without
    // triggering a meaningful mutation after our observers attach. Do a one-shot capture attempt
    // shortly after boot so auto-save reliably queues the first visible card.
    setTimeout(() => {
      try {
        if (!runtimeContextValid()) return;
        scanVisibleSkillPathUnits();
        scheduleGradeCapture();
        scheduleAutoSaveCurrentCard(pageMeta(), challengeRoot());
      } catch {
        // ignore
      }
    }, 350);

    // SPA navigation can change the pathname without a full reload. Watch for it and trigger
    // a capture attempt even if Duolingo reuses DOM nodes.
    const pathWatchId = setInterval(() => {
      try {
        if (!runtimeContextValid()) return;
        const p = location?.pathname || '';
        if (p && p !== lastPathname) {
          lastPathname = p;
          scanVisibleSkillPathUnits();
          scheduleGradeCapture();
          scheduleAutoSaveCurrentCard(pageMeta(), challengeRoot());
        }
      } catch {
        // ignore
      }
    }, 650);
    trackLifecycleDisposable(() => clearInterval(pathWatchId));
  }

  if (document.documentElement) {
    bootCaptureUi();
  } else {
    document.addEventListener('DOMContentLoaded', bootCaptureUi, { once: true });
  }

  console.info(`[Learn Languages] Duolingo capture ${LL_DUOLINGO_CAPTURE_BUILD} active`);

  try {
    if (extensionContextValid()) {
      chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (messageListenerGeneration !== globalThis.__llDuolingoListenerGen) return;
        if (extensionDisconnected || !extensionContextValid()) return;
        if (message?.type === 'LL_CAPTURE_NOW') {
          const meta = pageMeta();
          const matchCards = scrapeMatchPairsChallenge(meta);
          if (matchCards?.pending) {
            sendResponse({ ok: false, error: 'Match all pairs on Duolingo first', pending: true });
            return true;
          }
          const cards = Array.isArray(matchCards) && matchCards.length ? matchCards : scrapeVisibleChallenge(meta);
          void queueCards(cards, meta, { upsert: true })
            .then((result) => {
              sendResponse({ ok: true, count: cards.length, queued: result?.added ?? 0, error: result?.error });
            })
            .catch((err) => {
              sendResponse({ ok: false, error: extensionErrorMessage(err) });
            });
          return true;
        }

        if (message?.type === 'LL_REFRESH_GRADED_ON_PAGE') {
          const meta = pageMeta();
          const root = challengeRoot();

          if (isMatchPairsChallenge(root)) {
            const progress = captureMatchPairsProgress(meta, root);
            if (!progress?.matchPairs?.length) {
              sendResponse({
                ok: false,
                error: 'Match pairs on Duolingo first (click each pair to record it)',
                pending: true,
              });
              return true;
            }
            void sendExtensionMessage({ type: 'LL_UPDATE_MATCH_PAIR_PROGRESS', card: progress, meta })
              .then((result) => {
                sendResponse({
                  ok: true,
                  graded: !progress.pendingCorrectAnswer,
                  matchPairs: progress.matchPairs.length,
                  queued: result?.updated || result?.created ? 1 : 0,
                  error: result?.error,
                });
              })
              .catch((err) => {
                sendResponse({ ok: false, error: extensionErrorMessage(err) });
              });
            return true;
          }

          if (isFillInMissingWordChallenge(root)) {
            if (!fillInH().fillInLooksGraded?.(root)) {
              sendResponse({
                ok: false,
                error: 'Check your answer on Duolingo first (wait for green/red), then try again',
                pending: true,
              });
              return true;
            }
            const gradedFillIn = captureGradedFillInCard(meta, root);
            if (gradedFillIn) {
              void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card: gradedFillIn, meta })
                .then((result) => {
                  sendResponse({
                    ok: true,
                    graded: true,
                    back: gradedFillIn.back,
                    queued: result?.updated ? 1 : 0,
                    error: result?.error,
                  });
                })
                .catch((err) => {
                  sendResponse({ ok: false, error: extensionErrorMessage(err) });
                });
              return true;
            }
            sendResponse({
              ok: false,
              error: 'Could not read the graded fill-in answer on this page',
              pending: true,
            });
            return true;
          }

          if (isTranslateInputChallenge(root)) {
            if (!translateInputH().translateInputLooksGraded?.(root)) {
              sendResponse({
                ok: false,
                error: 'Check your answer on Duolingo first (wait for green/red), then try again',
                pending: true,
              });
              return true;
            }
            const gradedTranslate = captureGradedTranslateInputCard(meta, root);
            if (gradedTranslate) {
              void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card: gradedTranslate, meta })
                .then((result) => {
                  sendResponse({
                    ok: true,
                    graded: true,
                    back: gradedTranslate.back,
                    queued: result?.updated ? 1 : 0,
                    error: result?.error,
                  });
                })
                .catch((err) => {
                  sendResponse({ ok: false, error: extensionErrorMessage(err) });
                });
              return true;
            }
            sendResponse({
              ok: false,
              error: 'Could not read the graded translation on this page',
              pending: true,
            });
            return true;
          }

          if (!isWordBankExerciseOnPage(root)) {
            // not a word bank exercise — fall through to MCQ handling below
          } else if (!wordBankLooksGraded(root)) {
            sendResponse({
              ok: false,
              error: 'Check your answer on Duolingo first (wait for green/red), then try again',
              pending: true,
            });
            return true;
          } else {
            const gradedWb = captureGradedWordBankCard(meta, root);
            if (gradedWb) {
              void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card: gradedWb, meta })
                .then((result) => {
                  sendResponse({
                    ok: true,
                    graded: true,
                    back: gradedWb.back,
                    queued: result?.updated ? 1 : 0,
                    error: result?.error,
                  });
                })
                .catch((err) => {
                  sendResponse({ ok: false, error: extensionErrorMessage(err) });
                });
              return true;
            }

            const answer = extractWordBankAnswer(root);
            if (answer && answer !== '?') {
              const wordBankCards = scrapeWordBankChallenge(meta);
              let wb = wordBankCards?.[0];
              if (!wb) {
                const sentence = extractHintSentence(root, meta);
                const wordBank = extractWordBankTokens(root);
                wb = {
                  source: 'duolingo',
                  front: sentence || '',
                  back: answer,
                  questionType: 'word_bank',
                  wordBank,
                  pendingCorrectAnswer: false,
                  notes: 'Duolingo: Write this in English',
                };
              } else {
                wb = { ...wb, back: answer, pendingCorrectAnswer: false };
              }
              void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card: wb, meta })
                .then((result) => {
                  sendResponse({
                    ok: true,
                    graded: true,
                    back: wb.back,
                    queued: result?.updated ? 1 : 0,
                    error: result?.error,
                  });
                })
                .catch((err) => {
                  sendResponse({ ok: false, error: extensionErrorMessage(err) });
                });
              return true;
            }
            sendResponse({
              ok: false,
              error: 'Could not read the graded answer on this page',
              pending: true,
            });
            return true;
          }

          const choiceEls = [...document.querySelectorAll('[data-test="challenge-choice"]')];
          const cards = scrapeVisibleChallenge(meta);
          const mcq = cards.find(
            (c) =>
              (c.questionType === 'mcq_text' || c.questionType === 'mcq_image') &&
              (c.mcqOptions?.length >= 2 || c.mcqLabels?.length >= 2),
          );
          if (!mcq) {
            sendResponse({ ok: false, error: 'No multiple-choice question visible on this page' });
            return true;
          }
          if (!mcqLooksGraded(choiceEls)) {
            sendResponse({
              ok: false,
              error: 'Check your answer on Duolingo first (wait for green/red), then try again',
              pending: true,
            });
            return true;
          }
          const correctIdx = findCorrectChoiceIndex(choiceEls);
          if (correctIdx < 0) {
            sendResponse({
              ok: false,
              error: 'Could not read the correct answer on this page',
              pending: true,
            });
            return true;
          }
          mcq.correctOptionIndex = correctIdx;
          mcq.back = mcqOptionBackFromScraped(mcq, correctIdx);
          mcq.pendingCorrectAnswer = false;
          void sendExtensionMessage({ type: 'LL_UPDATE_GRADED_CARD', card: mcq, meta })
            .then((result) => {
              sendResponse({
                ok: true,
                graded: true,
                correctOptionIndex: mcq.correctOptionIndex,
                back: mcq.back,
                queued: result?.updated ? 1 : 0,
                error: result?.error,
              });
            })
            .catch((err) => {
              sendResponse({ ok: false, error: extensionErrorMessage(err) });
            });
          return true;
        }
      });
    }
  } catch {
    markCaptureButtonStale();
  }
})();
