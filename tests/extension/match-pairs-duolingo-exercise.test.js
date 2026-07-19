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

const HAW_META = {
  learningLanguage: 'haw',
  language: { from: 'en', to: 'haw' },
};

/** Wrong page metadata (English course UI) — still must pair lang="hw" tokens. */
const WRONG_META = {
  learningLanguage: 'en',
  language: { from: 'en', to: 'en' },
};

/**
 * Exact user-reported Duolingo layout:
 * thanks(1), hello(2), no(3), yes(4) | ʻaʻole(5), aloha(6), ʻae(7), mahalo(8)
 */
const USER_TOKENS = [
  { text: 'thanks', badge: 1, lang: 'en' },
  { text: 'hello', badge: 2, lang: 'en' },
  { text: 'no', badge: 3, lang: 'en' },
  { text: 'yes', badge: 4, lang: 'en' },
  { text: 'ʻaʻole', badge: 5, lang: 'hw' },
  { text: 'aloha', badge: 6, lang: 'hw' },
  { text: 'ʻae', badge: 7, lang: 'hw' },
  { text: 'mahalo', badge: 8, lang: 'hw' },
];

function asMatchToken(entry, domIndex, meta = HAW_META) {
  const side = H.tokenSideFromLang(entry.lang, meta);
  return {
    text: entry.text,
    badge: entry.badge,
    lang: entry.lang,
    isNative: side === 'native',
    isTarget: side === 'target',
    side,
    domIndex,
  };
}

function tokensAt(indexes, meta = HAW_META) {
  return indexes.map((i) => asMatchToken(USER_TOKENS[i], i, meta));
}

test('recognizes Duolingo lang="hw" as Hawaiian target', () => {
  assert.equal(H.isNativeLangCode('en', HAW_META), true);
  assert.equal(H.isTargetLangCode('hw', HAW_META), true);
  assert.equal(H.isTargetLangCode('en', HAW_META), false);
  assert.equal(H.tokenSideFromLang('hw', HAW_META), 'target');
});

test('lang="hw" is target even when page metadata wrongly says English', () => {
  assert.equal(H.isTargetLangCode('hw', WRONG_META), true);
  assert.equal(H.tokenSideFromLang('hw', WRONG_META), 'target');
  const a = asMatchToken(USER_TOKENS[0], 0, WRONG_META);
  const b = asMatchToken(USER_TOKENS[7], 7, WRONG_META);
  const assigned = H.assignNativeTargetFromTokenPair(a, b);
  assert.equal(assigned.front, 'thanks');
  assert.equal(assigned.back, 'mahalo');
});

test('DOM observer alone does not pair thanks+mahalo without a click', () => {
  const session = H.createMatchPairSessionTracker();
  session.learnFromMatchedTokens(tokensAt([0, 7]));
  assert.equal(session.pairCount(), 0);
});

test('records pair immediately on click without waiting for disable state', () => {
  const session = H.createMatchPairSessionTracker();
  const thanks = asMatchToken(USER_TOKENS[0], 0);
  const mahalo = asMatchToken(USER_TOKENS[7], 7);
  session.recordClickPair(thanks, mahalo);
  assert.equal(session.pairCount(), 1);
  assert.equal(session.getPairs()[0].back, 'mahalo');
});

test('user walkthrough: four clicks in order, partners not adjacent', () => {
  const session = H.createMatchPairSessionTracker();
  const steps = [
    { click: [0, 7], matched: [0, 7], expect: ['thanks→mahalo'] },
    { click: [1, 5], matched: [0, 7, 1, 5], expect: ['thanks→mahalo', 'hello→aloha'] },
    { click: [2, 4], matched: [0, 7, 1, 5, 2, 4], expect: ['thanks→mahalo', 'hello→aloha', 'no→ʻaʻole'] },
    { click: [3, 6], matched: [0, 7, 1, 5, 2, 4, 3, 6], expect: ['thanks→mahalo', 'hello→aloha', 'no→ʻaʻole', 'yes→ʻae'] },
  ];

  for (const step of steps) {
    const [aIdx, bIdx] = step.click;
    const a = asMatchToken(USER_TOKENS[aIdx], aIdx);
    const b = asMatchToken(USER_TOKENS[bIdx], bIdx);
    session.recordClickPair(a, b);
    session.learnFromMatchedTokens(tokensAt(step.matched));
    assert.deepEqual(
      session.getPairs().map((p) => `${p.front}→${p.back}`),
      step.expect,
      `after ${a.text}+${b.text}`,
    );
  }
});

test('user walkthrough with wrong English metadata still records all four pairs', () => {
  const session = H.createMatchPairSessionTracker();
  const clicks = [
    [0, 7],
    [1, 5],
    [2, 4],
    [3, 6],
  ];
  let matched = [];
  for (const [aIdx, bIdx] of clicks) {
    matched = [...new Set([...matched, aIdx, bIdx])].sort((x, y) => x - y);
    const a = asMatchToken(USER_TOKENS[aIdx], aIdx, WRONG_META);
    const b = asMatchToken(USER_TOKENS[bIdx], bIdx, WRONG_META);
    session.recordClickPair(a, b);
    session.learnFromMatchedTokens(tokensAt(matched, WRONG_META));
  }
  assert.equal(session.pairCount(), 4);
  assert.deepEqual(session.getPairs().map((p) => `${p.front}→${p.back}`), [
    'thanks→mahalo',
    'hello→aloha',
    'no→ʻaʻole',
    'yes→ʻae',
  ]);
});

test('step 3 does not create thanks+ʻaʻole when thanks already paired', () => {
  const session = H.createMatchPairSessionTracker();
  session.recordClickPair(asMatchToken(USER_TOKENS[0], 0), asMatchToken(USER_TOKENS[7], 7));
  session.recordClickPair(asMatchToken(USER_TOKENS[1], 1), asMatchToken(USER_TOKENS[5], 5));
  session.learnFromMatchedTokens(tokensAt([0, 7, 1, 5]));
  session.recordClickPair(asMatchToken(USER_TOKENS[2], 2), asMatchToken(USER_TOKENS[4], 4));
  session.learnFromMatchedTokens(tokensAt([0, 7, 1, 5, 2, 4]));
  assert.equal(session.pairCount(), 3);
  assert.ok(!session.getPairs().some((p) => p.front === 'thanks' && p.back === 'ʻaʻole'));
  assert.equal(session.getPairs()[2].front, 'no');
  assert.equal(session.getPairs()[2].back, 'ʻaʻole');
});

test('buildMatchPairsExerciseKey is stable across incremental pair updates', () => {
  const natives = ['thanks', 'hello', 'no', 'yes'];
  const targets = ['ʻaʻole', 'aloha', 'ʻae', 'mahalo'];
  const fullKey = H.buildMatchPairsExerciseKey(natives, targets);
  assert.ok(fullKey.includes('thanks'));
  assert.ok(fullKey.includes('mahalo'));

  const onePairItem = {
    source: 'duolingo',
    front: 'Select the matching pairs',
    questionType: 'match_pairs',
    matchPairsExerciseKey: fullKey,
    matchPairs: [{ front: 'thanks', back: 'mahalo' }],
    matchPairsDeck: [{ front: 'thanks', back: 'mahalo' }],
  };
  const fourPairs = [
    { front: 'thanks', back: 'mahalo' },
    { front: 'hello', back: 'aloha' },
    { front: 'no', back: 'ʻaʻole' },
    { front: 'yes', back: 'ʻae' },
  ];
  const fourPairItem = {
    ...onePairItem,
    matchPairs: fourPairs,
    matchPairsDeck: fourPairs,
  };

  assert.equal(H.matchPairsLookupKey(onePairItem), H.matchPairsLookupKey(fourPairItem));
});

console.log('match-pairs-duolingo-exercise tests passed');
