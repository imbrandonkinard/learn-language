/**
 * Shared MCQ grading helpers for Duolingo capture, background queue logic, and tests.
 */
(function initMcqHelpers(root) {
  function normalizeMcqToken(text) {
    return String(text ?? '')
      .trim()
      .toLowerCase()
      .replace(/[\u02bb\u2018\u2019`´]/g, "'")
      .replace(/\s+/g, ' ');
  }

  function normalizeMcqFront(text) {
    return normalizeMcqToken(text).replace(/[^\p{L}\p{N}\s']/gu, '').replace(/\s+/g, ' ').trim();
  }

  function cleanChoiceLabel(text) {
    return String(text ?? '')
      .replace(/\s+/g, ' ')
      .replace(/^\d+\s*/, '')
      .trim();
  }

  function mcqOptionsSignature(card) {
    const opts = card?.mcqOptions || [];
    if (opts.length < 2) return '';
    return opts
      .map((o) => normalizeMcqToken(o.text || o.label || ''))
      .filter(Boolean)
      .sort()
      .join('|');
  }

  function mcqSameExercise(a, b) {
    if (!a || !b) return false;
    const qtA = a.questionType;
    const qtB = b.questionType;
    if (qtA !== qtB) return false;
    if (qtA !== 'mcq_text' && qtA !== 'mcq_image') return false;
    if ((a.source || 'duolingo') !== (b.source || 'duolingo')) return false;
    const frontA = normalizeMcqFront(a.front);
    const frontB = normalizeMcqFront(b.front);
    if (!frontA || frontA !== frontB) return false;
    const sigA = mcqOptionsSignature(a);
    const sigB = mcqOptionsSignature(b);
    return Boolean(sigA && sigB && sigA === sigB);
  }

  function matchChoiceIndexByText(choices, text) {
    const target = cleanChoiceLabel(text);
    if (!target) return -1;
    const normalizedTarget = normalizeMcqToken(target);
    let idx = choices.findIndex((c) => normalizeMcqToken(c.text) === normalizedTarget);
    if (idx >= 0) return idx;
    return choices.findIndex((c) => {
      const choice = normalizeMcqToken(c.text);
      return choice && (normalizedTarget.includes(choice) || choice.includes(normalizedTarget));
    });
  }

  const CORRECT_COLOR_RE =
    /rgb\(\s*88,\s*204,\s*2|rgb\(\s*88,\s*167,\s*0|rgb\(\s*209,\s*240,\s*182|rgb\(\s*120,\s*219,\s*86|#58cc02|#58a700|#78c800/i;
  const INCORRECT_COLOR_RE =
    /rgb\(\s*255,\s*75,\s*75|rgb\(\s*234,\s*43,\s*43|rgb\(\s*255,\s*201,\s*201|#ff4b4b|#ea2b2b|#ffdfe0/i;

  function colorsLookCorrect(colors) {
    return CORRECT_COLOR_RE.test(String(colors || ''));
  }

  function colorsLookIncorrect(colors) {
    return INCORRECT_COLOR_RE.test(String(colors || ''));
  }

  function choiceStateLooksCorrect(choice) {
    if (!choice) return false;
    if (choice.hasCorrectMarker) return true;
    if (choice.dataCorrect === true) return true;
    if (colorsLookCorrect(choice.colors)) return true;
    const aria = String(choice.ariaLabel || '');
    if (/(?:^|\s)correct(?:\s|$)|right answer/i.test(aria)) return true;
    return false;
  }

  function choiceStateLooksIncorrect(choice) {
    if (!choice) return false;
    if (colorsLookIncorrect(choice.colors)) return true;
    const aria = String(choice.ariaLabel || '');
    return /incorrect|wrong answer/i.test(aria);
  }

  function mcqLooksGraded(choices, signals) {
    const s = signals || {};
    if (s.hasBlame) return true;
    if (s.hasSolutionEl) return true;
    if (s.blameSolutionText) return true;

    if (choices?.length) {
      const greens = choices.filter((c) => choiceStateLooksCorrect(c));
      const reds = choices.filter((c) => choiceStateLooksIncorrect(c));
      if (greens.length === 1) return true;
      if (greens.length >= 1 && reds.length >= 1) return true;
      if (choices.some((c) => c.ariaDisabled === true)) return true;
    }

    if (s.hasContinue && choices?.length) {
      const hasSelection = choices.some((c) => c.ariaChecked === true);
      const hasGradeColors =
        choices.some((c) => choiceStateLooksCorrect(c)) ||
        choices.some((c) => choiceStateLooksIncorrect(c));
      if (hasSelection && hasGradeColors) return true;
    }

    if (s.checkDisabled === true) return true;

    return false;
  }

  function findCorrectChoiceIndex(choices, signals) {
    if (!choices?.length) return -1;

    for (let i = 0; i < choices.length; i++) {
      const choice = choices[i];
      if (choice.hasCorrectMarker || choice.dataCorrect === true) return i;
    }

    if (signals?.blameSolutionText) {
      const idx = matchChoiceIndexByText(choices, signals.blameSolutionText);
      if (idx >= 0) return idx;
    }

    if (signals?.solutionText) {
      const idx = matchChoiceIndexByText(choices, signals.solutionText);
      if (idx >= 0) return idx;
    }

    if (!mcqLooksGraded(choices, signals)) return -1;

    const greens = choices.map((c, i) => (choiceStateLooksCorrect(c) ? i : -1)).filter((i) => i >= 0);
    if (greens.length === 1) return greens[0];

    const checkedIdx = choices.findIndex((c) => c.ariaChecked === true);
    if (checkedIdx >= 0 && choiceStateLooksCorrect(choices[checkedIdx])) {
      return checkedIdx;
    }

    return -1;
  }

  function inferMcqCorrectIndex(item) {
    if (item?.pendingCorrectAnswer) return null;
    if (item?.correctOptionIndex != null && item.correctOptionIndex >= 0) {
      return item.correctOptionIndex;
    }
    const back = normalizeMcqToken(item?.back);
    if (!back || back === '?') return null;
    const idx = (item?.mcqOptions || []).findIndex((o) => {
      const label = normalizeMcqToken(o?.text || o?.label || '');
      return label && label === back;
    });
    return idx >= 0 ? idx : null;
  }

  function isSaveableMcqCard(card) {
    const front = String(card?.front || '').trim();
    const options = card?.mcqOptions || [];
    if (!front || options.length < 2) return false;
    if (card.pendingCorrectAnswer) return true;
    const back = String(card?.back || '').trim();
    return Boolean(back && back !== '?');
  }

  const api = {
    normalizeMcqToken,
    normalizeMcqFront,
    cleanChoiceLabel,
    mcqOptionsSignature,
    mcqSameExercise,
    matchChoiceIndexByText,
    colorsLookCorrect,
    colorsLookIncorrect,
    choiceStateLooksCorrect,
    choiceStateLooksIncorrect,
    mcqLooksGraded,
    findCorrectChoiceIndex,
    inferMcqCorrectIndex,
    isSaveableMcqCard,
  };

  root.LL_MCQ_HELPERS = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
