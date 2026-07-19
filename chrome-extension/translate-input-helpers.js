/**
 * Duolingo "Write this in [target language]" hard exercises (free typing).
 */
(function initTranslateInputHelpers(root) {
  function cleanChoiceLabel(text) {
    return String(text ?? '')
      .replace(/\s+/g, ' ')
      .replace(/^\d+\s*/, '')
      .trim();
  }

  function isWriteInEnglishHeader(header) {
    return /write this in english|write in english|translate this|type what you hear/i.test(
      String(header || '').trim(),
    );
  }

  function isWriteInTargetHeader(header) {
    const h = String(header || '').trim();
    return /^write this in\b/i.test(h) && !isWriteInEnglishHeader(h);
  }

  function isTranslateInputChallenge(scope, headerText) {
    if (!scope || typeof scope.querySelector !== 'function') {
      scope = document;
    }
    const header =
      String(headerText || scope.querySelector('[data-test="challenge-header"]')?.innerText || '').trim() ||
      String(document.querySelector('[data-test="challenge-header"]')?.innerText || '').trim();
    if (!isWriteInTargetHeader(header)) return false;
    const input =
      scope.querySelector('[data-test="challenge-translate-input"]') ||
      document.querySelector('[data-test="challenge-translate-input"]');
    return Boolean(input);
  }

  function exerciseScopeForTranslateInput(scope) {
    return findTranslateInputRoot(scope) || scope;
  }

  function extractTranslateInputEnglishPrompt(scope) {
    const searchScope = exerciseScopeForTranslateInput(scope);
    if (!searchScope || typeof searchScope.querySelector !== 'function') return '';
    if (root.LL_FILL_IN_HELPERS?.extractFillInEnglishPrompt) {
      const fromFillIn = root.LL_FILL_IN_HELPERS.extractFillInEnglishPrompt(searchScope);
      if (fromFillIn) return fromFillIn;
    }

    const hintTokens = [...searchScope.querySelectorAll('[data-test="hint-token"]')]
      .map((el) => el.getAttribute('aria-label')?.trim() || el.textContent?.trim())
      .filter(Boolean);
    if (hintTokens.length) return hintTokens.join(' ');

    const enBlock =
      searchScope.querySelector('._1lWtm ._20npu[lang="en"]') ||
      searchScope.querySelector('._20npu[lang="en"]') ||
      searchScope.querySelector('[lang="en"]._20npu');
    if (enBlock) {
      const charSpans = [...enBlock.querySelectorAll('span[aria-hidden="true"]')]
        .map((el) => el.textContent || '')
        .join('');
      const fromChars = cleanChoiceLabel(charSpans);
      if (fromChars && (/\s/.test(fromChars) || fromChars.length >= 4)) return fromChars;
    }
    return '';
  }

  function extractTranslateInputBlameSolution() {
    const blame = document.querySelector(
      '[data-test*="blame-incorrect"], [data-test*="blame-correct"], [data-test="blame"]',
    );
    if (!blame) return '';

    const headings = [...blame.querySelectorAll('h2, h3, [class*="_2U7Gm"]')];
    for (const heading of headings) {
      if (!/correct solution/i.test(heading.textContent || '')) continue;
      const block = heading.closest('div._1D3fo, div[class*="_1D3fo"]') || heading.parentElement;
      const answerEl =
        block?.querySelector('[lang="hw"], [lang="haw"], [lang]:not([lang^="en"])') ||
        block?.querySelector('div._2jz5U') ||
        block?.querySelector('div._1NM0v') ||
        block?.querySelector('[dir="ltr"]') ||
        heading.nextElementSibling;
      const text = cleanChoiceLabel(answerEl?.innerText || answerEl?.textContent);
      if (text && !/^correct solution/i.test(text)) return text;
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
    return best;
  }

  function extractTranslateInputSolutionText(scope) {
    const searchScope = exerciseScopeForTranslateInput(scope);
    for (const sel of [
      '[data-test="challenge-solution"]',
      '[data-test="challenge-correct-answer"]',
      '[data-test="challenge-translate-hint"]',
    ]) {
      const el =
        (searchScope && searchScope.querySelector?.(sel)) || document.querySelector(sel);
      const text = cleanChoiceLabel(el?.textContent);
      if (text && text.length > 1 && !isWriteInTargetHeader(text) && !isWriteInEnglishHeader(text)) {
        return text;
      }
    }
    return extractTranslateInputBlameSolution();
  }

  function extractTranslateInputAnswer(scope) {
    const searchScope = exerciseScopeForTranslateInput(scope);
    if (!searchScope || typeof searchScope.querySelector !== 'function') return '';
    const input =
      searchScope.querySelector('[data-test="challenge-translate-input"]') ||
      document.querySelector('[data-test="challenge-translate-input"]');
    const typed = input?.value?.trim();

    if (translateInputLooksGraded(scope)) {
      const fromSolution = extractTranslateInputSolutionText(scope);
      if (fromSolution) return fromSolution;
      if (typed) return typed;
      return '';
    }

    return typed || '';
  }

  function translateInputLooksGraded(scope) {
    const searchScope = exerciseScopeForTranslateInput(scope);
    if (!searchScope || typeof searchScope.querySelector !== 'function') return false;
    if (
      document.querySelector(
        '[data-test*="blame-incorrect"], [data-test*="blame-correct"], [data-test="blame"]',
      )
    ) {
      return true;
    }
    if (document.querySelector('[data-test="challenge-continue"], [data-test="continue"]')) {
      return true;
    }
    if (document.querySelector('[data-test="challenge-solution"], [data-test="challenge-correct-answer"]')) {
      return true;
    }
    const hint = document.querySelector('[data-test="challenge-translate-hint"]');
    if (hint) {
      const text = cleanChoiceLabel(hint.textContent);
      if (text.length > 2 && !/^write this in/i.test(text)) return true;
    }

    const input =
      searchScope.querySelector('[data-test="challenge-translate-input"]') ||
      document.querySelector('[data-test="challenge-translate-input"]');
    if (!input) return false;
    const wrap = input.closest('div, label, span') || input.parentElement;
    if (wrap) {
      const style = window.getComputedStyle(wrap);
      const colors = `${style.borderColor} ${style.backgroundColor} ${style.color}`;
      if (
        /rgb\(\s*88,\s*204,\s*2|rgb\(\s*88,\s*167,\s*0|rgb\(\s*209,\s*240,\s*182|rgb\(\s*255,\s*75,\s*75|rgb\(\s*234,\s*43,\s*43|#58cc02|#58a700|#ff4b4b|#ea2b2b/i.test(
          colors,
        )
      ) {
        return true;
      }
    }
    return false;
  }

  function parseTranslateInputIdentity(identity) {
    const parts = String(identity || '').split('::');
    if (parts.length < 3 || parts[1] !== 'tw') return null;
    return { header: parts[0], english: parts[2] || '' };
  }

  function translateInputIdentityGrowing(prev, next) {
    const a = parseTranslateInputIdentity(prev);
    const b = parseTranslateInputIdentity(next);
    if (!a || !b || a.header !== b.header) return false;
    if (!b.english || b.english.length <= a.english.length) return false;
    return b.english.startsWith(a.english);
  }

  function findTranslateInputRoot(scope) {
    const base = scope && typeof scope.querySelector === 'function' ? scope : document;
    const input =
      base.querySelector('[data-test="challenge-translate-input"]') ||
      document.querySelector('[data-test="challenge-translate-input"]');
    if (!input) return null;
    const header =
      base.querySelector('[data-test="challenge-header"]') ||
      document.querySelector('[data-test="challenge-header"]');
    if (header) {
      let node = header.parentElement;
      for (let i = 0; i < 12 && node && node !== document.body; i++) {
        if (node.contains(input)) return node;
        node = node.parentElement;
      }
    }
    return (
      input.closest('[data-test="challenge"]') ||
      input.closest('[class*="_2n5fx"]') ||
      input.parentElement
    );
  }

  const api = {
    cleanChoiceLabel,
    isWriteInTargetHeader,
    isTranslateInputChallenge,
    extractTranslateInputEnglishPrompt,
    extractTranslateInputAnswer,
    translateInputLooksGraded,
    parseTranslateInputIdentity,
    translateInputIdentityGrowing,
    findTranslateInputRoot,
    exerciseScopeForTranslateInput,
  };

  root.LL_TRANSLATE_INPUT_HELPERS = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this);
