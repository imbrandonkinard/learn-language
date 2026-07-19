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

const native = (text, badge) => ({ text, badge, lang: 'en', isNative: true, isTarget: false, side: 'native' });
const target = (text, badge) => ({ text, badge, lang: 'hw', isNative: false, isTarget: true, side: 'target' });

/** User-reported live Duolingo DOM order (badges 1–8 are grid positions, not pair ids). */
const DOM_ORDER = [
  native('thanks', 1),
  native('hello', 2),
  native('no', 3),
  native('yes', 4),
  target('ʻaʻole', 5),
  target('aloha', 6),
  target('ʻae', 7),
  target('mahalo', 8),
];

function matchedThrough(indexes) {
  return indexes.map((i) => ({ ...DOM_ORDER[i], domIndex: i }));
}

test('learnFromMatchedTokens alone does not invent pairs from DOM adjacency', () => {
  const session = H.createMatchPairSessionTracker();
  session.learnFromMatchedTokens(matchedThrough([0, 1]));
  assert.equal(session.pairCount(), 0, 'thanks+hello must not pair');
  session.learnFromMatchedTokens(matchedThrough([0, 7]));
  assert.equal(session.pairCount(), 0, 'thanks+mahalo without click must not pair');
});

test('click records thanks+mahalo (positions 1 and 8, non-adjacent)', () => {
  const session = H.createMatchPairSessionTracker();
  session.recordClickPair(native('thanks', null), target('mahalo', null));
  assert.equal(session.pairCount(), 1);
  assert.equal(session.getPairs()[0].front, 'thanks');
  assert.equal(session.getPairs()[0].back, 'mahalo');
  session.learnFromMatchedTokens(matchedThrough([0, 7, 4]));
  assert.equal(session.pairCount(), 1, 'ʻaʻole disabling must not steal thanks');
  assert.equal(session.getPairs()[0].back, 'mahalo');
});

test('staggered disable after click does not change recorded pair', () => {
  const session = H.createMatchPairSessionTracker();
  session.setPendingClick(native('thanks', null), target('mahalo', null));
  session.recordClickPair(native('thanks', null), target('mahalo', null));
  session.learnFromMatchedTokens(matchedThrough([0]));
  assert.equal(session.pairCount(), 1);
  session.learnFromMatchedTokens(matchedThrough([0, 7]));
  assert.equal(session.getPairs()[0].back, 'mahalo');
});

test('full exercise via clicks in user order (non-adjacent partners)', () => {
  const session = H.createMatchPairSessionTracker();
  const clicks = [
    [native('thanks', null), target('mahalo', null), [0, 7]],
    [native('hello', null), target('aloha', null), [0, 7, 1, 5]],
    [native('no', null), target('ʻaʻole', null), [0, 7, 1, 5, 2, 4]],
    [native('yes', null), target('ʻae', null), [0, 7, 1, 5, 2, 4, 3, 6]],
  ];

  for (const [a, b, indexes] of clicks) {
    session.recordClickPair(a, b);
    session.learnFromMatchedTokens(matchedThrough(indexes));
  }

  assert.equal(session.pairCount(), 4);
  const pairs = session.getPairs();
  assert.deepEqual(
    pairs.map((p) => `${p.front}→${p.back}`),
    ['thanks→mahalo', 'hello→aloha', 'no→ʻaʻole', 'yes→ʻae'],
  );
});

test('third click no+ʻaʻole does not pair thanks with ʻaʻole', () => {
  const session = H.createMatchPairSessionTracker();
  session.recordClickPair(native('thanks', null), target('mahalo', null));
  session.recordClickPair(native('hello', null), target('aloha', null));
  session.learnFromMatchedTokens(matchedThrough([0, 7, 1, 5]));
  session.recordClickPair(native('no', null), target('ʻaʻole', null));
  session.learnFromMatchedTokens(matchedThrough([0, 7, 1, 5, 2, 4]));
  assert.equal(session.pairCount(), 3);
  assert.equal(session.getPairs()[0].back, 'mahalo');
  assert.equal(session.getPairs()[2].front, 'no');
  assert.equal(session.getPairs()[2].back, 'ʻaʻole');
});

test('click intent pairs via resolvePendingClick when second token disables', () => {
  const session = H.createMatchPairSessionTracker();
  session.setPendingClick(native('thanks', null), target('mahalo', null));
  session.learnFromMatchedTokens(matchedThrough([0]));
  assert.equal(session.pairCount(), 0, 'wait for partner');
  session.learnFromMatchedTokens(matchedThrough([0, 7]));
  assert.equal(session.pairCount(), 1);
  assert.equal(session.getPairs()[0].back, 'mahalo');
});

test('mergeMatchPairProgressLists keeps incremental queue progress with wrong deck layout', () => {
  const deck = [
    { front: 'thanks', back: 'ʻaʻole' },
    { front: 'yes', back: 'mahalo' },
    { front: 'hello', back: 'ʻae' },
    { front: 'no', back: 'aloha' },
  ];
  const existing = [{ front: 'thanks', back: 'mahalo' }];
  const incoming = [
    { front: 'thanks', back: 'mahalo' },
    { front: 'hello', back: 'aloha' },
  ];
  const merged = H.mergeMatchPairProgressLists(existing, incoming, deck);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].front, 'thanks');
  assert.equal(merged[0].back, 'mahalo');
  assert.equal(merged[1].front, 'hello');
  assert.equal(merged[1].back, 'aloha');
});

test('mergeMatchPairProgressLists grows from one pair to four incrementally', () => {
  const deck = [
    { front: 'thanks', back: 'ʻaʻole' },
    { front: 'yes', back: 'mahalo' },
    { front: 'hello', back: 'ʻae' },
    { front: 'no', back: 'aloha' },
  ];
  let progress = [];
  const updates = [
    [{ front: 'thanks', back: 'mahalo' }],
    [
      { front: 'thanks', back: 'mahalo' },
      { front: 'hello', back: 'aloha' },
    ],
    [
      { front: 'thanks', back: 'mahalo' },
      { front: 'hello', back: 'aloha' },
      { front: 'no', back: 'ʻaʻole' },
    ],
    [
      { front: 'thanks', back: 'mahalo' },
      { front: 'hello', back: 'aloha' },
      { front: 'no', back: 'ʻaʻole' },
      { front: 'yes', back: 'ʻae' },
    ],
  ];

  updates.forEach((incoming, i) => {
    progress = H.mergeMatchPairProgressLists(progress, incoming, deck);
    assert.equal(progress.length, i + 1, `update ${i + 1} should have ${i + 1} pairs`);
  });
});

console.log('match-pairs-session tests passed');
