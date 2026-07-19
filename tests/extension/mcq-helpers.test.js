const assert = require('node:assert/strict');
const H = require('../../chrome-extension/mcq-helpers.js');

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`fail - ${name}`);
    throw err;
  }
}

const chocolateChoices = [
  { text: 'hīmeni' },
  { text: 'kuki kokoleka' },
  { text: 'lumi kuke' },
];

test('mcqSameExercise matches front and option set regardless of deck name', () => {
  const a = {
    source: 'duolingo',
    questionType: 'mcq_text',
    front: 'chocolate cookie',
    mcqOptions: chocolateChoices.map((c) => ({ kind: 'text', text: c.text })),
  };
  const b = {
    ...a,
    deckName: 'Duolingo — Hawaiian',
    pendingCorrectAnswer: true,
  };
  assert.equal(H.mcqSameExercise(a, b), true);
});

test('mcqLooksGraded accepts a single green choice after check', () => {
  const graded = [
    { text: 'hīmeni', colors: 'rgb(255, 75, 75)' },
    { text: 'kuki kokoleka', colors: 'rgb(88, 204, 2)' },
    { text: 'lumi kuke', colors: 'rgb(255, 255, 255)' },
  ];
  assert.equal(H.mcqLooksGraded(graded, {}), true);
});

test('findCorrectChoiceIndex picks the green choice', () => {
  const graded = [
    { text: 'hīmeni', colors: 'rgb(255, 75, 75)' },
    { text: 'kuki kokoleka', colors: 'rgb(88, 204, 2)' },
    { text: 'lumi kuke' },
  ];
  assert.equal(H.findCorrectChoiceIndex(graded, {}), 1);
});

test('findCorrectChoiceIndex uses blame solution text', () => {
  const choices = chocolateChoices.map((c) => ({ text: c.text }));
  assert.equal(
    H.findCorrectChoiceIndex(choices, {
      hasBlame: true,
      blameSolutionText: 'kuki kokoleka',
    }),
    1,
  );
});

test('inferMcqCorrectIndex stays null while answer is pending', () => {
  const item = {
    pendingCorrectAnswer: true,
    back: 'hīmeni',
    correctOptionIndex: 0,
    mcqOptions: chocolateChoices.map((c) => ({ kind: 'text', text: c.text })),
  };
  assert.equal(H.inferMcqCorrectIndex(item), null);
});

test('inferMcqCorrectIndex resolves from back when complete', () => {
  const item = {
    pendingCorrectAnswer: false,
    back: 'kuki kokoleka',
    mcqOptions: chocolateChoices.map((c) => ({ kind: 'text', text: c.text })),
  };
  assert.equal(H.inferMcqCorrectIndex(item), 1);
});

test('isSaveableMcqCard accepts pending MCQ exercises', () => {
  assert.equal(
    H.isSaveableMcqCard({
      front: 'chocolate cookie',
      pendingCorrectAnswer: true,
      back: '?',
      mcqOptions: chocolateChoices.map((c) => ({ kind: 'text', text: c.text })),
    }),
    true,
  );
});

test('isSaveableMcqCard rejects MCQ without front or options', () => {
  assert.equal(H.isSaveableMcqCard({ front: '', mcqOptions: [] }), false);
});

console.log('mcq-helpers tests passed');
