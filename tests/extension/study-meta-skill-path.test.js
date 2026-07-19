const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const studyMetaSrc = fs.readFileSync(
  path.join(__dirname, '../../chrome-extension/studyMeta.js'),
  'utf8',
);
const context = { globalThis: {} };
vm.createContext(context);
vm.runInContext(studyMetaSrc, context);

const {
  formatSkillPathLessonLabel,
  pickRicherLesson,
  mergeRicherStudyMetadata,
  lessonMetadataScore,
} = context;

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`fail - ${name}`);
    throw err;
  }
}

test('formatSkillPathLessonLabel builds unit and lesson label', () => {
  const label = formatSkillPathLessonLabel({
    unit: 10,
    unitTitle: 'Use numbers',
    levelLabel: 'Lesson 1 of 6',
  });
  assert.equal(label, 'Unit 10 · Use numbers · Lesson 1 of 6');
});

test('pickRicherLesson prefers skill-path lesson over page title', () => {
  const richer = pickRicherLesson('Duolingo', 'Unit 10 · Use numbers · Lesson 1 of 6');
  assert.equal(richer, 'Unit 10 · Use numbers · Lesson 1 of 6');
  assert.ok(lessonMetadataScore(richer) > lessonMetadataScore('Duolingo'));
});

test('mergeRicherStudyMetadata upgrades lesson tags on existing cards', () => {
  const existing = {
    source: 'duolingo',
    front: 'one',
    back: 'ʻekahi',
    lesson: 'Duolingo',
    study: { language: 'haw', lesson: 'Duolingo' },
    tags: ['source:duolingo', 'lesson:duolingo', 'lesson-order:0'],
  };
  const incoming = {
    source: 'duolingo',
    front: 'one',
    back: 'ʻekahi',
    lesson: 'Unit 10 · Use numbers · Lesson 1 of 6',
    study: {
      language: 'haw',
      lesson: 'Unit 10 · Use numbers · Lesson 1 of 6',
      unit: 10,
      unitTitle: 'Use numbers',
      level: 1,
      levelLabel: 'Lesson 1 of 6',
      lessonOrder: 10,
    },
    tags: ['source:duolingo', 'lesson:unit-10-·-use-numbers-·-lesson-1-of-6', 'lesson-order:10'],
  };
  const merged = mergeRicherStudyMetadata(existing, incoming);
  assert.equal(merged.study.unit, 10);
  assert.equal(merged.study.level, 1);
  assert.match(merged.study.lesson, /Unit 10/);
  assert.ok(merged.tags.some((t) => t.startsWith('lesson:unit-10')));
  assert.ok(merged.tags.some((t) => t === 'lesson-order:10'));
  assert.equal(merged.tags.filter((t) => t.startsWith('lesson:')).length, 1);
});
