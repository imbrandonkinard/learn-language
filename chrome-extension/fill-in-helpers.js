/**
 * Duolingo "Type the missing word" exercise helpers.
 */
(function initFillInHelpers(root) {
  function cleanChoiceLabel(text) {
    return String(text ?? '')
      .replace(/\s+/g, ' ')
      .replace(/^\d+\s*/, '')
      .trim();
  }

  function isFillInMissingWordHeader(header) {
    return /type the missing word/i.test(String(header || '').trim());
  }

  function isFillInMissingWordChallenge(scope) {
    if (!scope || typeof scope.querySelector !== 'function') return false;
    const header =
      scope.querySelector('[data-test="challenge-header"]')?.innerText?.trim() || '';
    if (isFillInMissingWordHeader(header)) return true;
    return Boolean(
      scope.querySelector('[data-test="challenge-text-input"]') &&
        (scope.querySelector('[data-test="hint-token"]') ||
          scope.querySelector('._20npu[lang="en"], [lang="en"]._20npu')),
    );
  }

  function extractFillInEnglishPrompt(scope) {
    if (!scope || typeof scope.querySelector !== 'function') return '';

    const enBlock =
      scope.querySelector('._1lWtm ._20npu[lang="en"]') ||
      scope.querySelector('._20npu[lang="en"]') ||
      scope.querySelector('[lang="en"]._20npu') ||
      scope.querySelector('div._20npu[dir="ltr"][lang="en"]');

    if (enBlock) {
      const charSpans = [...enBlock.querySelectorAll('span[aria-hidden="true"]')]
        .map((el) => el.textContent || '')
        .join('');
      const fromChars = cleanChoiceLabel(charSpans);
      if (fromChars && (/\s/.test(fromChars) || fromChars.length >= 4)) return fromChars;

      const hintTokens = [...enBlock.querySelectorAll('[data-test="hint-token"]')]
        .map((el) => el.getAttribute('aria-label')?.trim())
        .filter(Boolean);
      if (hintTokens.length >= 2) return hintTokens.join(' ');
      if (hintTokens.length === 1 && fromChars.length > hintTokens[0].length) return fromChars;
      if (hintTokens.length === 1) return hintTokens[0];
    }

    const rootHints = [...scope.querySelectorAll('[data-test="hint-token"]')]
      .map((el) => el.getAttribute('aria-label')?.trim())
      .filter(Boolean);
    if (rootHints.length >= 2) return rootHints.join(' ');
    if (rootHints.length === 1) return rootHints[0];

    return '';
  }

  function extractFillInTargetPhrase(scope, blankWord) {
    if (!scope || typeof scope.querySelector !== 'function') return '';
    const input = scope.querySelector('[data-test="challenge-text-input"]');
    const label = input?.closest('label') || scope.querySelector('label[lang]');
    if (!label) return '';

    const forceBlank = blankWord === '';
    const parts = [];
    for (const node of label.childNodes) {
      if (node.nodeType === 3) {
        const t = cleanChoiceLabel(node.textContent);
        if (t) parts.push(t);
        continue;
      }
      if (!node.querySelector) continue;
      if (
        node.querySelector('[data-test="challenge-text-input"]') ||
        node.querySelector('.zlazS, [class*="zlazS"]')
      ) {
        const val = forceBlank ? '' : String(blankWord ?? input?.value ?? '').trim();
        parts.push(val || '[___]');
        continue;
      }
      const t = cleanChoiceLabel(node.innerText || node.textContent);
      if (t) parts.push(t);
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  function extractFillInTemplate(scope) {
    return extractFillInTargetPhrase(scope, '');
  }

  function readGradedBlankFromLabel(label) {
    if (!label) return '';
    for (const node of label.childNodes) {
      if (!node.querySelector) continue;
      const input = node.querySelector('[data-test="challenge-text-input"]');
      if (input?.value?.trim()) return input.value.trim();
      const slot = node.querySelector('._36cPx, .zlazS, [class*="zlazS"]');
      if (!slot) continue;
      const t = cleanChoiceLabel(slot.textContent).replace(/^_+|_+$/g, '').trim();
      if (t && !/^[_\s]+$/.test(t)) return t;
    }
    return '';
  }

  function extractFillInBlameSolutionText(scope) {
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

  function blankWordFromFullPhrase(scope, fullPhrase) {
    const phrase = cleanChoiceLabel(fullPhrase);
    if (!phrase) return '';
    const template = extractFillInTemplate(scope);
    const split = splitFillInTemplate(template);
    if (!split.hasBlank) return cleanChoiceLabel(phrase.split(/\s+/)[0] || '');

    const after = split.after;
    if (after && phrase.endsWith(after)) {
      const beforePart = phrase.slice(0, phrase.length - after.length).trim();
      const beforePrefix = split.before;
      if (beforePrefix && beforePart.startsWith(beforePrefix)) {
        const word = beforePart.slice(beforePrefix.length).trim();
        if (word) return word;
      }
      if (beforePart && !beforePrefix) return beforePart;
    }

    const templateWords = template.replace(/\[___\]|___/g, ' ').split(/\s+/).filter(Boolean);
    const phraseWords = phrase.split(/\s+/).filter(Boolean);
    if (templateWords.length >= 2 && phraseWords.length >= templateWords.length) {
      const tail = templateWords.slice(1).join(' ');
      if (tail && phrase.endsWith(tail)) {
        const head = phrase.slice(0, phrase.length - tail.length).trim();
        if (head) return head.split(/\s+/).pop() || head;
      }
    }

    return cleanChoiceLabel(phrase.split(/\s+/)[0] || '');
  }

  function extractFillInSolutionWord(scope) {
    if (!scope || typeof scope.querySelector !== 'function') return '';
    const input = scope.querySelector('[data-test="challenge-text-input"]');
    const inputVal = input?.value?.trim();
    if (inputVal) return inputVal;

    const label = input?.closest('label') || scope.querySelector('label[lang]');
    const fromLabel = readGradedBlankFromLabel(label);
    if (fromLabel) return fromLabel;

    if (!fillInLooksGraded(scope)) return '';

    const blamePhrase = extractFillInBlameSolutionText(scope);
    if (blamePhrase) {
      const fromBlame = blankWordFromFullPhrase(scope, blamePhrase);
      if (fromBlame) return fromBlame;
    }

    const solution =
      scope.querySelector('[data-test="challenge-solution"]')?.textContent?.trim() ||
      scope.querySelector('[data-test="challenge-correct-answer"]')?.textContent?.trim() ||
      document.querySelector('[data-test="challenge-solution"]')?.textContent?.trim() ||
      document.querySelector('[data-test="challenge-correct-answer"]')?.textContent?.trim();
    if (solution) {
      const fromSolution = blankWordFromFullPhrase(scope, solution);
      if (fromSolution) return fromSolution;
      const first = cleanChoiceLabel(solution.split(/\s+/)[0] || '');
      if (first) return first;
    }

    const placeholder =
      scope.querySelector('.zlazS')?.textContent?.trim() ||
      label?.querySelector('.zlazS, [class*="zlazS"]')?.textContent?.trim();
    if (placeholder) {
      const word = placeholder.replace(/^_+|_+$/g, '').trim();
      if (word && !/^[_\s]+$/.test(word)) return word;
    }
    return '';
  }

  function pickLongerFillInWord(a, b) {
    const x = String(a || '').trim();
    const y = String(b || '').trim();
    if (!x) return y;
    if (!y) return x;
    return y.length >= x.length ? y : x;
  }

  function blankWordFromComposedAnswer(template, composedBack) {
    const tpl = String(template || '').trim();
    const back = String(composedBack || '').trim();
    if (!tpl || !back || /\[___\]|___/.test(back)) return '';
    const split = splitFillInTemplate(tpl);
    if (!split.hasBlank) return back;
    if (split.after && back.endsWith(split.after)) {
      let head = back.slice(0, back.length - split.after.length).trim();
      if (split.before && head.startsWith(split.before)) {
        head = head.slice(split.before.length).trim();
      }
      return head;
    }
    return '';
  }

  function fillInLooksGraded(scope) {
    if (!scope || typeof scope.querySelector !== 'function') return false;
    if (
      document.querySelector(
        '[data-test*="blame-incorrect"], [data-test*="blame-correct"], [data-test="blame"]',
      )
    ) {
      return true;
    }
    if (
      document.querySelector('[data-test="challenge-continue"], [data-test="continue"]')
    ) {
      return true;
    }
    if (document.querySelector('[data-test="challenge-solution"], [data-test="challenge-correct-answer"]')) {
      return true;
    }
    const input = scope.querySelector('[data-test="challenge-text-input"]');
    if (!input) return false;
    const wrap = input.closest('span, label, div');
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

  function parseFillInIdentity(identity) {
    const parts = String(identity || '').split('::');
    if (parts.length < 3 || parts[1] !== 'fill_in') return null;
    return {
      header: parts[0],
      english: parts[2] || '',
      template: parts[3] || '',
    };
  }

  function fillInIdentityGrowing(prev, next) {
    const a = parseFillInIdentity(prev);
    const b = parseFillInIdentity(next);
    if (!a || !b || a.header !== b.header) return false;
    if (a.template && b.template && a.template !== b.template) return false;
    if (!b.english || b.english.length <= a.english.length) return false;
    return b.english.startsWith(a.english);
  }

  function fillInTemplateKey(card) {
    const explicit = String(card?.fillInTemplate || '').trim().toLowerCase();
    if (explicit) return explicit.replace(/\s+/g, ' ');
    const back = String(card?.back || '').trim().toLowerCase();
    if (back && /\[___\]|___/.test(back)) return back.replace(/\s+/g, ' ');
    return '';
  }

  function splitFillInTemplate(template) {
    const text = String(template || '').trim();
    const match = text.match(/^(.*?)(\[___\]|___)(.*)$/);
    if (!match) return { before: '', after: text, hasBlank: false };
    return {
      before: match[1].trim(),
      after: match[3].trim(),
      hasBlank: true,
    };
  }

  function composeFillInAnswer(template, word) {
    const blank = String(word || '').trim();
    if (!blank) return '';
    return String(template || '')
      .replace(/\[___\]|___/g, blank)
      .replace(/\s+/g, ' ')
      .trim();
  }

  function fillInNeedsBlank(template) {
    return /\[___\]|___/.test(String(template || ''));
  }

  const api = {
    cleanChoiceLabel,
    isFillInMissingWordHeader,
    isFillInMissingWordChallenge,
    extractFillInEnglishPrompt,
    extractFillInTargetPhrase,
    extractFillInTemplate,
    blankWordFromComposedAnswer,
    pickLongerFillInWord,
    extractFillInBlameSolutionText,
    blankWordFromFullPhrase,
    extractFillInSolutionWord,
    fillInLooksGraded,
    parseFillInIdentity,
    fillInIdentityGrowing,
    fillInTemplateKey,
    splitFillInTemplate,
    composeFillInAnswer,
    fillInNeedsBlank,
  };

  root.LL_FILL_IN_HELPERS = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this);
