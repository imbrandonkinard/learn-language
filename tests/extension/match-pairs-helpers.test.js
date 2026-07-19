const assert = require('node:assert/strict');
const H = require('../../chrome-extension/match-pairs-helpers.js');

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`fail - ${name}`);
    throw err;
  }
}

test('pairsFromBadgePartnerMap uses learned badge links from the exercise', () => {
  const partnerMap = new Map([
    [1, 6],
    [6, 1],
    [2, 7],
    [7, 2],
    [3, 8],
    [8, 3],
    [4, 5],
    [5, 4],
  ]);
  const badgedTokens = [
    { badge: 1, text: 'thanks', isNative: true, isTarget: false },
    { badge: 2, text: 'yes', isNative: true, isTarget: false },
    { badge: 3, text: 'hello', isNative: true, isTarget: false },
    { badge: 4, text: 'no', isNative: true, isTarget: false },
    { badge: 5, text: 'ʻaʻole', isNative: false, isTarget: true },
    { badge: 6, text: 'mahalo', isNative: false, isTarget: true },
    { badge: 7, text: 'ʻae', isNative: false, isTarget: true },
    { badge: 8, text: 'aloha', isNative: false, isTarget: true },
  ];
  const pairs = H.pairsFromBadgePartnerMap(badgedTokens, partnerMap);
  assert.equal(pairs.length, 4);
  assert.equal(pairs[0].front, 'thanks');
  assert.equal(pairs[0].back, 'mahalo');
  assert.equal(pairs[3].front, 'no');
  assert.equal(pairs[3].back, 'ʻaʻole');
});

test('pairsFromBadgePartnerMap supports non-sequential badge schemes', () => {
  const partnerMap = new Map([
    [2, 9],
    [9, 2],
    [4, 11],
    [11, 4],
  ]);
  const badgedTokens = [
    { badge: 2, text: 'thanks', isNative: true, isTarget: false },
    { badge: 9, text: 'mahalo', isNative: false, isTarget: true },
    { badge: 4, text: 'yes', isNative: true, isTarget: false },
    { badge: 11, text: 'ʻae', isNative: false, isTarget: true },
  ];
  const pairs = H.pairsFromBadgePartnerMap(badgedTokens, partnerMap);
  assert.equal(pairs.length, 2);
  assert.equal(pairs[0].front, 'thanks');
  assert.equal(pairs[0].back, 'mahalo');
  assert.equal(pairs[1].front, 'yes');
  assert.equal(pairs[1].back, 'ʻae');
});

test('pairsFromComplementBadges falls back only when no partner map exists', () => {
  const badgedTokens = [
    { badge: 1, text: 'thanks', isNative: true, isTarget: false },
    { badge: 6, text: 'mahalo', isNative: false, isTarget: true },
  ];
  const pairs = H.pairsFromComplementBadges(badgedTokens, 4);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].front, 'thanks');
  assert.equal(pairs[0].back, 'mahalo');
});

test('filterPairsToWordPool accepts correct pairs even when deck layout is wrong', () => {
  const rowNumberOnly = {
    ariaLabel: '',
    testId: 'challenge-tap-token',
    colors: 'rgb(255, 255, 255)',
    disabled: false,
    ariaDisabled: false,
    badgeDigits: [6],
  };
  assert.equal(H.tokenLooksVisuallyMatched(rowNumberOnly), false);
  assert.equal(H.pairNumberFromTokenSignals(rowNumberOnly), null);
});

test('ignores grid position badge digits (not partner pair ids)', () => {
  const matched = {
    ariaLabel: '',
    testId: 'challenge-tap-token',
    colors: 'rgb(88, 204, 2)',
    disabled: true,
    ariaDisabled: true,
    badgeDigits: [1],
  };
  assert.equal(H.tokenLooksVisuallyMatched(matched), true);
  assert.equal(H.pairNumberFromTokenSignals(matched), null);
});

test('detects Duolingo grid matched token via disabled + _2wryV class', () => {
  const matched = {
    ariaLabel: '',
    testId: 'thanks-challenge-tap-token',
    className: '_2wryV _3fmUm _2V6ug',
    colors: 'rgb(255, 255, 255)',
    disabled: false,
    ariaDisabled: true,
    badgeDigits: [1],
  };
  assert.equal(H.tokenLooksVisuallyMatched(matched), true);
  assert.equal(H.tokenLooksDisabledMatched(matched), true);
});

test('pairs disabled tokens with different grid badges using deck', () => {
  const deck = [
    { front: 'thanks', back: 'mahalo' },
    { front: 'no', back: 'ʻae' },
    { front: 'hello', back: 'aloha' },
    { front: 'yes', back: 'ʻaʻole' },
  ];
  const matchedTokens = [
    { text: 'thanks', isNative: true, isTarget: false, side: 'native', top: 10, left: 10 },
    { text: 'mahalo', isNative: false, isTarget: true, side: 'target', top: 10, left: 200 },
  ];
  const pairs = H.pairsFromDisabledMatchedTokens(matchedTokens, deck);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].front, 'thanks');
  assert.equal(pairs[0].back, 'mahalo');
});

test('pairs disabled orphans by row when deck target is still enabled', () => {
  const deck = [
    { front: 'thanks', back: 'mahalo' },
    { front: 'no', back: 'ʻae' },
    { front: 'hello', back: 'aloha' },
    { front: 'yes', back: 'ʻaʻole' },
  ];
  const matchedTokens = [
    { text: 'thanks', isNative: true, side: 'native', top: 10, left: 10 },
    { text: 'mahalo', isTarget: true, side: 'target', top: 10, left: 200 },
    { text: 'no', isNative: true, side: 'native', top: 50, left: 10 },
    { text: 'ʻaʻole', isTarget: true, side: 'target', top: 50, left: 200 },
  ];
  const pairs = H.pairsFromDisabledMatchedTokens(matchedTokens, deck);
  assert.equal(pairs.length, 2);
  assert.equal(pairs[0].front, 'thanks');
  assert.equal(pairs[1].front, 'no');
  assert.equal(pairs[1].back, 'ʻaʻole');
});

test('pairs multiple disabled tokens incrementally', () => {
  const deck = [
    { front: 'thanks', back: 'mahalo' },
    { front: 'no', back: 'ʻae' },
    { front: 'hello', back: 'aloha' },
    { front: 'yes', back: 'ʻaʻole' },
  ];
  const matchedTokens = [
    { text: 'thanks', isNative: true, side: 'native', top: 10, left: 10 },
    { text: 'mahalo', isTarget: true, side: 'target', top: 10, left: 200 },
    { text: 'no', isNative: true, side: 'native', top: 50, left: 10 },
    { text: 'ʻaʻole', isTarget: true, side: 'target', top: 50, left: 200 },
    { text: 'hello', isNative: true, side: 'native', top: 90, left: 10 },
    { text: 'aloha', isTarget: true, side: 'target', top: 90, left: 200 },
  ];
  const pairs = H.pairsFromDisabledMatchedTokens(matchedTokens, deck);
  assert.equal(pairs.length, 3);
  assert.equal(pairs[0].front, 'thanks');
  assert.equal(pairs[1].front, 'hello');
  assert.equal(pairs[2].front, 'no');
  assert.equal(pairs[2].back, 'ʻaʻole');
});

test('pairsFromDeckByPresentTexts tracks incremental disabled pairs without green styling', () => {
  const deck = [
    { front: 'thanks', back: 'mahalo' },
    { front: 'no', back: 'ʻae' },
    { front: 'hello', back: 'aloha' },
    { front: 'yes', back: 'ʻaʻole' },
  ];
  const twoPairs = [
    { text: 'thanks' },
    { text: 'mahalo' },
    { text: 'no' },
    { text: 'ʻae' },
  ];
  assert.equal(H.pairsFromDeckByPresentTexts(twoPairs, deck).length, 2);

  const threePairs = [
    ...twoPairs,
    { text: 'hello' },
    { text: 'aloha' },
  ];
  const partial = H.pairsFromDeckByPresentTexts(threePairs, deck);
  assert.equal(partial.length, 3);
  assert.equal(partial[2].front, 'hello');
  assert.equal(partial[2].back, 'aloha');
});

test('pairsFromDeckByPresentTexts catches final pair without green matched styling', () => {
  const deck = [
    { front: 'thanks', back: 'mahalo' },
    { front: 'no', back: 'ʻae' },
    { front: 'hello', back: 'aloha' },
    { front: 'yes', back: 'ʻaʻole' },
  ];
  const disabledTexts = [
    { text: 'thanks' },
    { text: 'mahalo' },
    { text: 'no' },
    { text: 'ʻaʻole' },
    { text: 'hello' },
    { text: 'aloha' },
    { text: 'yes' },
    { text: 'ʻae' },
  ];
  const pairs = H.pairsFromDeckByPresentTexts(disabledTexts, deck);
  assert.equal(pairs.length, 4);
  assert.equal(pairs[3].front, 'yes');
  assert.equal(pairs[3].back, 'ʻaʻole');
});

test('filterPairsToDeckTokens keeps only exact deck pairs', () => {
  const deck = [
    { front: 'big', back: 'nui' },
    { front: 'tasty', back: 'ʻono' },
  ];
  const pairs = [
    { front: 'big', back: 'a me' },
    { front: 'tasty', back: 'ʻono' },
  ];
  const filtered = H.filterPairsToDeckTokens(pairs, deck);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].front, 'tasty');
});

test('dedupeDeckByUniqueWords keeps one pairing per word', () => {
  const bloated = [
    { front: 'thanks', back: 'ʻaʻole' },
    { front: 'thanks', back: 'mahalo' },
    { front: 'hello', back: 'mahalo' },
    { front: 'hello', back: 'aloha' },
    { front: 'no', back: 'aloha' },
    { front: 'no', back: 'ʻaʻole' },
    { front: 'yes', back: 'ʻae' },
  ];
  const deduped = H.dedupeDeckByUniqueWords(bloated);
  assert.equal(deduped.length, 4);
  assert.equal(deduped[0].front, 'thanks');
  assert.equal(deduped[0].back, 'ʻaʻole');
});

test('matchPairsLookupKey is stable when wrong pairings share the same vocabulary', () => {
  const vocab = {
    source: 'duolingo',
    front: 'Select matching pairs',
    matchPairsDeck: [
      { front: 'thanks', back: 'ʻaʻole' },
      { front: 'hello', back: 'mahalo' },
      { front: 'no', back: 'aloha' },
      { front: 'yes', back: 'ʻae' },
      { front: 'thanks', back: 'mahalo' },
      { front: 'hello', back: 'aloha' },
      { front: 'no', back: 'ʻaʻole' },
    ],
  };
  const confirmed = {
    ...vocab,
    matchPairs: [
      { front: 'thanks', back: 'mahalo' },
      { front: 'hello', back: 'aloha' },
      { front: 'no', back: 'ʻaʻole' },
      { front: 'yes', back: 'ʻae' },
    ],
  };
  assert.equal(H.matchPairsLookupKey(vocab), H.matchPairsLookupKey(confirmed));
});

test('matchPairsLookupKey is stable for the same exercise pool', () => {
  const item = {
    source: 'duolingo',
    front: 'Select matching pairs',
    matchPairsDeck: [
      { front: 'big', back: 'nui' },
      { front: 'tasty', back: 'ʻono' },
    ],
  };
  const key = H.matchPairsLookupKey(item);
  assert.match(key, /^duolingo::match_pairs::/);
  assert.equal(H.matchPairsLookupKey({ ...item, matchPairs: item.matchPairsDeck }), key);
});

test('mergeMatchPairProgressLists keeps longer progress when scrape regresses', () => {
  const deck = [
    { front: 'thanks', back: 'mahalo' },
    { front: 'no', back: 'ʻaʻole' },
    { front: 'hello', back: 'aloha' },
    { front: 'yes', back: 'ʻae' },
  ];
  const existing = [
    { front: 'thanks', back: 'mahalo' },
    { front: 'no', back: 'ʻaʻole' },
    { front: 'hello', back: 'aloha' },
  ];
  const incoming = [
    { front: 'thanks', back: 'mahalo' },
    { front: 'no', back: 'ʻaʻole' },
  ];
  const merged = H.mergeMatchPairProgressLists(existing, incoming, deck);
  assert.equal(merged.length, 3);
  assert.equal(merged[2].front, 'hello');
});

console.log('match-pairs-helpers tests passed');
