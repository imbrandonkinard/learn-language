/**
 * Shared match-pairs helpers for Duolingo capture and regression tests.
 */
(function initMatchPairsHelpers(root) {
  const MATCH_GREEN_RE =
    /rgb\(\s*88,\s*204,\s*2|rgb\(\s*88,\s*167,\s*0|rgb\(\s*209,\s*240,\s*182|rgb\(\s*120,\s*219,\s*86|rgb\(\s*165,\s*237,\s*110|#58cc02|#58a700|#78c800|#a5ed6e/i;
  const MATCHED_CLASS_RE = /\b_2wryV\b/;

  function normalizeMatchToken(text) {
    return String(text ?? '')
      .trim()
      .toLowerCase()
      .replace(/[\u02bb\u2018\u2019`´]/g, "'")
      .replace(/\s+/g, ' ');
  }

  function canonicalLangCode(code) {
    const c = String(code || '').toLowerCase();
    if (!c) return '';
    if (c === 'hw' || c.startsWith('haw')) return 'haw';
    return c.length > 2 ? c.slice(0, 2) : c;
  }

  /** Duolingo uses lang="hw" on Hawaiian tokens while course metadata may say haw/hawaiian. */
  function isNativeLangCode(lang, meta) {
    const from = canonicalLangCode(meta?.language?.from || 'en');
    const code = canonicalLangCode(lang);
    if (!code) return true;
    if (from && (code === from || code.startsWith(from) || from.startsWith(code))) return true;
    return code === 'en' || code.startsWith('en');
  }

  function isTargetLangCode(lang, meta) {
    const code = canonicalLangCode(lang);
    if (!code) return false;
    if (isNativeLangCode(lang, meta)) return false;
    // Duolingo marks Hawaiian tokens with lang="hw" regardless of page metadata.
    if (code === 'haw' || code === 'hw') return true;
    const to = canonicalLangCode(meta?.learningLanguage || meta?.language?.to || '');
    if (!to || to === 'unknown') return true;
    // Page metadata can wrongly resolve to English; non-English token lang is the target.
    if (to === 'en' && code !== 'en') return true;
    if (code === to || code.startsWith(to) || to.startsWith(code)) return true;
    return false;
  }

  function tokenSideFromLang(lang, meta) {
    if (isNativeLangCode(lang, meta)) return 'native';
    if (isTargetLangCode(lang, meta)) return 'target';
    return 'unknown';
  }

  function readPairBadgeDigit(signals) {
    if (!signals) return null;
    const dataPair = signals.dataPair;
    if (dataPair != null && /^\d+$/.test(String(dataPair))) return Number(dataPair);

    const aria = String(signals.ariaLabel || '');
    const ariaNum = aria.match(/(?:pair|matched|match)\s*#?\s*(\d+)/i);
    if (ariaNum) return Number(ariaNum[1]);

    const digits = Array.isArray(signals.badgeDigits) ? signals.badgeDigits : [];
    if (digits.length === 1) return digits[0];
    return null;
  }

  function tokenLooksVisuallyMatched(signals) {
    if (!signals) return false;

    const aria = String(signals.ariaLabel || '');
    if (/(?:pair|matched)/i.test(aria)) return true;

    const testId = String(signals.testId || '');
    if (/matched|paired|correct/i.test(testId)) return true;

    if (MATCHED_CLASS_RE.test(String(signals.className || ''))) return true;

    if (MATCH_GREEN_RE.test(String(signals.colors || ''))) return true;

    const disabled = signals.disabled === true || signals.ariaDisabled === true;
    if (disabled && readPairBadgeDigit(signals) != null) return true;

    return false;
  }

  function tokenLooksDisabledMatched(signals) {
    if (!signals) return false;
    const disabled = signals.disabled === true || signals.ariaDisabled === true;
    if (!disabled) return false;
    return tokenLooksVisuallyMatched(signals);
  }

  function assignNativeTargetFromTokenPair(a, b) {
    if (!a?.text || !b?.text) return null;
    const aNative = a.isNative === true || a.side === 'native';
    const bNative = b.isNative === true || b.side === 'native';
    const aTarget = a.isTarget === true || a.side === 'target';
    const bTarget = b.isTarget === true || b.side === 'target';
    if (aNative && bTarget) return { front: String(a.text).trim(), back: String(b.text).trim() };
    if (bNative && aTarget) return { front: String(b.text).trim(), back: String(a.text).trim() };
    const aLang = canonicalLangCode(a.lang);
    const bLang = canonicalLangCode(b.lang);
    const aEn = !aLang || aLang === 'en';
    const bEn = !bLang || bLang === 'en';
    if (aEn && bLang && !bEn) return { front: String(a.text).trim(), back: String(b.text).trim() };
    if (bEn && aLang && !aEn) return { front: String(b.text).trim(), back: String(a.text).trim() };
    return null;
  }

  /** Pair tokens using badge links observed during this exercise (not a fixed numbering scheme). */
  function pairsFromBadgePartnerMap(badgedTokens, partnerMap) {
    if (!badgedTokens?.length || !partnerMap?.size) return [];

    const byBadge = new Map();
    for (const token of badgedTokens) {
      const badge = Number(token.badge ?? token.number);
      if (!Number.isFinite(badge) || badge < 1) continue;
      if (!byBadge.has(badge)) byBadge.set(badge, token);
    }

    const out = [];
    const usedBadges = new Set();
    for (const [badge, partner] of partnerMap.entries()) {
      const aBadge = Number(badge);
      const bBadge = Number(partner);
      if (!Number.isFinite(aBadge) || !Number.isFinite(bBadge) || aBadge === bBadge) continue;
      const pairKey = aBadge < bBadge ? `${aBadge}::${bBadge}` : `${bBadge}::${aBadge}`;
      if (usedBadges.has(pairKey)) continue;
      const a = byBadge.get(aBadge);
      const b = byBadge.get(bBadge);
      if (!a || !b) continue;
      const assigned = assignNativeTargetFromTokenPair(a, b);
      if (!assigned?.front || !assigned?.back) continue;
      usedBadges.add(pairKey);
      out.push({
        ...assigned,
        number: out.length + 1,
        badgeLow: Math.min(aBadge, bBadge),
        badgeHigh: Math.max(aBadge, bBadge),
      });
    }

    return out.sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
  }

  /** @deprecated Fixed complement math only matches some Duolingo layouts — prefer pairsFromBadgePartnerMap. */
  function complementPairBadge(num, totalPairs) {
    const n = Number(num);
    const tp = Number(totalPairs);
    if (!Number.isFinite(n) || n < 1 || !Number.isFinite(tp) || tp < 2) return null;
    const total = tp * 2;
    if (n > total) return null;
    if (n <= tp) {
      return n === tp ? tp + 1 : n + tp + 1;
    }
    return n === tp + 1 ? tp : n - tp - 1;
  }

  function pairsFromComplementBadges(badgedTokens, totalPairs, partnerMap) {
    if (partnerMap?.size) {
      return pairsFromBadgePartnerMap(badgedTokens, partnerMap);
    }
    const tp = Number(totalPairs);
    if (!badgedTokens?.length || !Number.isFinite(tp) || tp < 2) return [];

    const inferred = new Map();
    for (let n = 1; n <= tp; n++) {
      const partner = complementPairBadge(n, tp);
      if (partner != null) {
        inferred.set(n, partner);
        inferred.set(partner, n);
      }
    }
    return pairsFromBadgePartnerMap(badgedTokens, inferred);
  }

  function filterPairsToWordPool(pairs, wordPool) {
    if (!wordPool?.nativeTexts?.size && !wordPool?.targetTexts?.size) return pairs || [];
    const nativeTexts = wordPool.nativeTexts || new Set();
    const targetTexts = wordPool.targetTexts || new Set();
    const usedFronts = new Set();
    const usedBacks = new Set();
    const out = [];
    for (const p of pairs || []) {
      const f = normalizeMatchToken(p.front);
      const b = normalizeMatchToken(p.back);
      if (!f || !b) continue;
      if (nativeTexts.size && !nativeTexts.has(f)) continue;
      if (targetTexts.size && !targetTexts.has(b)) continue;
      if (usedFronts.has(f) || usedBacks.has(b)) continue;
      usedFronts.add(f);
      usedBacks.add(b);
      out.push({
        front: String(p.front).trim(),
        back: String(p.back).trim(),
        number: p.number,
        pairIndex: p.pairIndex,
        leftKey: p.leftKey,
        rightKey: p.rightKey,
      });
    }
    return out;
  }

  function pairsFromDeckByPresentTexts(tokens, deck) {
    if (!deck?.length || !tokens?.length) return [];
    const present = new Set(
      tokens.map((t) => normalizeMatchToken(typeof t === 'string' ? t : t.text)).filter(Boolean),
    );
    const out = [];
    for (const dp of deck) {
      const nf = normalizeMatchToken(dp.front);
      const nb = normalizeMatchToken(dp.back);
      if (!nf || !nb || !present.has(nf) || !present.has(nb)) continue;
      out.push({
        front: String(dp.front).trim(),
        back: String(dp.back).trim(),
        number: out.length + 1,
      });
    }
    return out;
  }

  function mergeMatchPairProgressLists(existingPairs, incomingPairs, deck) {
    const merged = mergeUniqueMatchPairs(existingPairs || [], incomingPairs || []);
    if (!deck?.length) return merged;
    const wordPool = {
      nativeTexts: new Set(deck.map((d) => normalizeMatchToken(d.front)).filter(Boolean)),
      targetTexts: new Set(deck.map((d) => normalizeMatchToken(d.back)).filter(Boolean)),
    };
    const pooled = filterPairsToWordPool(merged, wordPool);
    if (pooled.length) return pooled;
    // Keep click-recorded pairs even when the inferred column deck has wrong pairings.
    return merged;
  }

  function pairsFromDisabledMatchedTokens(matchedTokens, deck) {
    if (!matchedTokens?.length) return [];
    const natives = matchedTokens.filter((t) => t.side === 'native' || t.isNative);
    const targets = matchedTokens.filter((t) => t.side === 'target' || t.isTarget);
    if (!natives.length || !targets.length) return [];

    const out = [];
    const usedNative = new Set();
    const usedTarget = new Set();
    const sortByPosition = (a, b) =>
      (Number(a.top) || 0) - (Number(b.top) || 0) || (Number(a.left) || 0) - (Number(b.left) || 0);

    if (deck?.length) {
      for (const dp of deck) {
        const nf = normalizeMatchToken(dp.front);
        const nb = normalizeMatchToken(dp.back);
        const nativeIdx = natives.findIndex(
          (t, i) => !usedNative.has(i) && normalizeMatchToken(t.text) === nf,
        );
        const targetIdx = targets.findIndex(
          (t, i) => !usedTarget.has(i) && normalizeMatchToken(t.text) === nb,
        );
        if (nativeIdx < 0 || targetIdx < 0) continue;
        usedNative.add(nativeIdx);
        usedTarget.add(targetIdx);
        out.push({
          front: String(dp.front).trim(),
          back: String(dp.back).trim(),
          number: out.length + 1,
        });
      }
    }

    const orphanNatives = natives
      .map((t, i) => ({ ...t, idx: i }))
      .filter((t) => !usedNative.has(t.idx))
      .sort(sortByPosition);
    const orphanTargets = targets
      .map((t, i) => ({ ...t, idx: i }))
      .filter((t) => !usedTarget.has(t.idx))
      .sort(sortByPosition);
    const orphanCount = Math.min(orphanNatives.length, orphanTargets.length);
    for (let i = 0; i < orphanCount; i++) {
      out.push({
        front: String(orphanNatives[i].text).trim(),
        back: String(orphanTargets[i].text).trim(),
        number: out.length + 1,
      });
    }

    return out;
  }

  function pairNumberFromTokenSignals(_signals) {
    // Grid badges 1–8 are position labels on Duolingo, not partner pair ids.
    return null;
  }

  function filterPairsToDeckTokens(pairs, deck) {
    if (!deck?.length) return pairs || [];
    const usedFronts = new Set();
    const usedBacks = new Set();
    const out = [];
    for (const p of pairs || []) {
      const f = normalizeMatchToken(p.front);
      const b = normalizeMatchToken(p.back);
      if (
        !f ||
        !b ||
        !deck.some((d) => normalizeMatchToken(d.front) === f && normalizeMatchToken(d.back) === b)
      ) {
        continue;
      }
      if (usedFronts.has(f) || usedBacks.has(b)) continue;
      usedFronts.add(f);
      usedBacks.add(b);
      const deckMatch = deck.find(
        (d) => normalizeMatchToken(d.front) === f && normalizeMatchToken(d.back) === b,
      );
      out.push({
        front: String(deckMatch?.front ?? p.front).trim(),
        back: String(deckMatch?.back ?? p.back).trim(),
        pairIndex: p.pairIndex,
        leftKey: p.leftKey,
        rightKey: p.rightKey,
        number: p.number,
      });
    }
    return out;
  }

  function mergeUniqueMatchPairs(...lists) {
    const seen = new Set();
    const out = [];
    for (const list of lists) {
      for (const p of list || []) {
        const front = String(p?.front || '').trim();
        const back = String(p?.back || '').trim();
        if (!front || !back) continue;
        const key = `${normalizeMatchToken(front)}::${normalizeMatchToken(back)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ front, back });
      }
    }
    return out;
  }

  function matchPairsPoolFromItem(item) {
    if (item?.matchPairsDeck?.length >= 2) return item.matchPairsDeck;
    return item?.matchPairs || [];
  }

  function dedupeDeckByUniqueWords(deck) {
    const usedFronts = new Set();
    const usedBacks = new Set();
    const out = [];
    for (const p of deck || []) {
      const f = normalizeMatchToken(p.front);
      const b = normalizeMatchToken(p.back);
      if (!f || !b || usedFronts.has(f) || usedBacks.has(b)) continue;
      usedFronts.add(f);
      usedBacks.add(b);
      out.push({ front: String(p.front).trim(), back: String(p.back).trim() });
    }
    return out;
  }

  function buildMatchPairsExerciseKey(nativeTexts, targetTexts) {
    const n = [...(nativeTexts || [])].map(normalizeMatchToken).filter(Boolean).sort();
    const t = [...(targetTexts || [])].map(normalizeMatchToken).filter(Boolean).sort();
    if (n.length < 2 || t.length < 2) return '';
    return `${n.join('|')}~~${t.join('|')}`;
  }

  function matchPairsWordPoolKey(item) {
    if (item?.matchPairsExerciseKey) return item.matchPairsExerciseKey;
    const pool = matchPairsPoolFromItem(item);
    const fronts = new Set();
    const backs = new Set();
    for (const p of pool) {
      const f = normalizeMatchToken(p.front);
      const b = normalizeMatchToken(p.back);
      if (f) fronts.add(f);
      if (b) backs.add(b);
    }
    if (fronts.size < 2 && backs.size < 2) return '';
    return `${[...fronts].sort().join('|')}~~${[...backs].sort().join('|')}`;
  }

  function matchPairsLookupKey(item) {
    if (item?.matchPairsExerciseKey) {
      const front = normalizeMatchToken(item?.front);
      return `${item?.source || 'duolingo'}::match_pairs::${front}::${item.matchPairsExerciseKey}`;
    }
    const wordKey = matchPairsWordPoolKey(item);
    if (!wordKey) return '';
    const front = normalizeMatchToken(item?.front);
    return `${item?.source || 'duolingo'}::match_pairs::${front}::${wordKey}`;
  }

  function pairDeckKey(front, back) {
    return `${normalizeMatchToken(front)}::${normalizeMatchToken(back)}`;
  }

  function sortProgressPairs(pairs) {
    return [...(pairs || [])].sort((a, b) => {
      const an = Number(a.number);
      const bn = Number(b.number);
      if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
      return String(a.front || '').localeCompare(String(b.front || ''));
    });
  }

  /** Tracks pairs learned live from Duolingo match exercises (one session per challenge). */
  function createMatchPairSessionTracker() {
    const state = {
      pairs: [],
      badgePartners: new Map(),
      matchedTexts: new Set(),
      pendingClick: null,
    };

    function linkBadgePartners(a, b) {
      const na = Number(a);
      const nb = Number(b);
      if (!Number.isFinite(na) || !Number.isFinite(nb) || na === nb) return;
      state.badgePartners.set(na, nb);
      state.badgePartners.set(nb, na);
    }

    function tryPairTokens(a, b) {
      const assigned = assignNativeTargetFromTokenPair(a, b);
      if (!assigned?.front || !assigned?.back) return false;
      const key = pairDeckKey(assigned.front, assigned.back);
      if (state.pairs.some((p) => pairDeckKey(p.front, p.back) === key)) return false;
      state.pairs.push({
        front: assigned.front,
        back: assigned.back,
        number: state.pairs.length + 1,
      });
      state.matchedTexts.add(normalizeMatchToken(assigned.front));
      state.matchedTexts.add(normalizeMatchToken(assigned.back));
      return true;
    }

    function pairViaBadgeMap(matchedTokens) {
      const badged = (matchedTokens || []).filter((token) => token.badge != null);
      return pairsFromBadgePartnerMap(badged, state.badgePartners);
    }

    function syncPairsFromBadgeMap(matchedTokens) {
      const mapped = pairViaBadgeMap(matchedTokens);
      if (!mapped.length) return;
      const merged = mergeUniqueMatchPairs(state.pairs, mapped);
      state.pairs = merged.map((pair, index) => ({ ...pair, number: index + 1 }));
    }

    function pairNewTokensViaBadgeLinks(matchedTokens, newTokens) {
      for (const token of newTokens || []) {
        if (token.badge == null) continue;
        const partnerBadge = state.badgePartners.get(token.badge);
        if (partnerBadge == null) continue;
        const partner = (matchedTokens || []).find((candidate) => candidate.badge === partnerBadge);
        if (partner) tryPairTokens(token, partner);
      }
    }

    function linkBadgesForNewCrossLangPair(newTokens) {
      if ((newTokens || []).length !== 2) return false;
      const [a, b] = newTokens;
      if (a?.badge == null || b?.badge == null) return false;
      if (!assignNativeTargetFromTokenPair(a, b)) return false;
      linkBadgePartners(a.badge, b.badge);
      return tryPairTokens(a, b);
    }

    function tokenAlreadyPaired(token) {
      const text = normalizeMatchToken(token?.text);
      if (!text) return false;
      return state.pairs.some(
        (pair) => normalizeMatchToken(pair.front) === text || normalizeMatchToken(pair.back) === text,
      );
    }

    function pairSingleNewWithUnpairedOpposite(matchedTokens, newTokens) {
      if ((newTokens || []).length !== 1 || (matchedTokens || []).length < 2) return;
      const newTok = newTokens[0];
      if (tokenAlreadyPaired(newTok)) return;

      const partner = (matchedTokens || []).find((token) => {
        if (tokenAlreadyPaired(token)) return false;
        if (normalizeMatchToken(token.text) === normalizeMatchToken(newTok.text)) return false;
        return Boolean(assignNativeTargetFromTokenPair(token, newTok));
      });
      if (!partner) return;
      tryPairTokens(partner, newTok);
    }

    /** When exactly two cross-language tokens are newly disabled together, pair them (any grid position). */
    function pairExactlyTwoNewCrossLang(newTokens) {
      if ((newTokens || []).length !== 2) return;
      const crossLang = assignNativeTargetFromTokenPair(newTokens[0], newTokens[1]);
      if (!crossLang) return;
      if (newTokens[0].badge != null && newTokens[1].badge != null) {
        linkBadgesForNewCrossLangPair(newTokens);
        return;
      }
      tryPairTokens(newTokens[0], newTokens[1]);
    }

    /** Pair new tokens when only one valid partner exists on the other side. */
    function pairGreedyUniqueNewCrossLang(newTokens) {
      const fresh = (newTokens || []).filter((token) => !tokenAlreadyPaired(token));
      const natives = fresh.filter((token) => token.isNative === true || token.side === 'native');
      const targets = fresh.filter((token) => token.isTarget === true || token.side === 'target');
      if (!natives.length || !targets.length) return;

      for (const nativeToken of natives) {
        if (tokenAlreadyPaired(nativeToken)) continue;
        const partners = targets.filter(
          (targetToken) =>
            !tokenAlreadyPaired(targetToken) &&
            Boolean(assignNativeTargetFromTokenPair(nativeToken, targetToken)),
        );
        if (partners.length !== 1) continue;
        tryPairTokens(nativeToken, partners[0]);
      }
    }

    /** Pair consecutive cross-language tokens in matched DOM order when both are new. */
    function pairConsecutiveNewCrossLangInOrder(matchedTokens, newTokens) {
      const newTexts = new Set(
        (newTokens || []).map((token) => normalizeMatchToken(token.text)).filter(Boolean),
      );
      if (newTexts.size < 2) return;

      for (let i = 0; i < (matchedTokens || []).length - 1; i++) {
        const a = matchedTokens[i];
        const b = matchedTokens[i + 1];
        if (!newTexts.has(normalizeMatchToken(a.text)) || !newTexts.has(normalizeMatchToken(b.text))) {
          continue;
        }
        if (tokenAlreadyPaired(a) || tokenAlreadyPaired(b)) continue;
        if (tryPairTokens(a, b)) {
          if (a.badge != null && b.badge != null) {
            linkBadgePartners(a.badge, b.badge);
          }
          i += 1;
        }
      }
    }

    return {
      reset() {
        state.pairs = [];
        state.badgePartners = new Map();
        state.matchedTexts = new Set();
        state.pendingClick = null;
      },
      pairCount() {
        return state.pairs.length;
      },
      getPairs() {
        return state.pairs.map((pair, index) => ({ ...pair, number: index + 1 }));
      },
      getBadgePartnerMap() {
        return state.badgePartners;
      },
      setPendingClick(a, b) {
        if (!a?.text || !b?.text) return;
        state.pendingClick = { a, b };
      },
      clearPendingClick() {
        state.pendingClick = null;
      },
      recordClickPair(a, b) {
        state.pendingClick = null;
        return tryPairTokens(a, b);
      },
      resolvePendingClick(matchedTokens) {
        if (!state.pendingClick) return false;
        const { a, b } = state.pendingClick;
        const byText = new Map(
          (matchedTokens || []).map((token) => [normalizeMatchToken(token.text), token]),
        );
        const liveA = byText.get(normalizeMatchToken(a.text));
        const liveB = byText.get(normalizeMatchToken(b.text));
        if (!liveA || !liveB) return false;
        const ok = this.recordClickPair(
          { ...a, badge: liveA.badge ?? a.badge },
          { ...b, badge: liveB.badge ?? b.badge },
        );
        return ok;
      },
      learnFromMatchedTokens(matchedTokens) {
        // Pairs come from user clicks (recordClickPair), not DOM position or grid badge numbers.
        this.resolvePendingClick(matchedTokens);
        for (const pair of state.pairs) {
          state.matchedTexts.add(normalizeMatchToken(pair.front));
          state.matchedTexts.add(normalizeMatchToken(pair.back));
        }
        return this.getPairs();
      },
      pairsFromBadges(badgedTokens) {
        syncPairsFromBadgeMap(badgedTokens);
        return this.getPairs();
      },
    };
  }

  const api = {
    normalizeMatchToken,
    canonicalLangCode,
    isNativeLangCode,
    isTargetLangCode,
    tokenSideFromLang,
    readPairBadgeDigit,
    tokenLooksVisuallyMatched,
    tokenLooksDisabledMatched,
    pairNumberFromTokenSignals,
    complementPairBadge,
    assignNativeTargetFromTokenPair,
    pairsFromBadgePartnerMap,
    pairsFromComplementBadges,
    filterPairsToWordPool,
    filterPairsToDeckTokens,
    mergeUniqueMatchPairs,
    pairsFromDisabledMatchedTokens,
    pairsFromDeckByPresentTexts,
    mergeMatchPairProgressLists,
    dedupeDeckByUniqueWords,
    buildMatchPairsExerciseKey,
    matchPairsWordPoolKey,
    matchPairsPoolFromItem,
    matchPairsLookupKey,
    pairDeckKey,
    sortProgressPairs,
    createMatchPairSessionTracker,
  };

  root.LL_MATCH_PAIRS_HELPERS = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
