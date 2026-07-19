const assert = require('node:assert/strict');
const H = require('../../chrome-extension/translate-input-helpers.js');

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`fail - ${name}`);
    throw err;
  }
}

const HARD_EXERCISE_HTML = `
<div data-test="challenge">
  <h1 data-test="challenge-header">Write this in Hawaiian</h1>
  <div class="_1tbN5 _44BHt">
    <div class="_1lWtm">
      <div class="_20npu" dir="ltr" lang="en">
        <span class="_5HFLU" lang="en">
          <span aria-hidden="true">O</span><span aria-hidden="true">n</span><span aria-hidden="true">e</span>
          <span aria-hidden="true"> </span><span aria-hidden="true">w</span><span aria-hidden="true">o</span>
          <span aria-hidden="true">m</span><span aria-hidden="true">a</span><span aria-hidden="true">n</span>
          <div data-test="hint-token" aria-label="One"></div>
          <div data-test="hint-token" aria-label="woman"></div>
        </span>
      </div>
    </div>
  </div>
  <textarea data-test="challenge-translate-input" placeholder="Type in Hawaiian"></textarea>
</div>
`;

function parseHtml(html) {
  if (typeof Document !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return doc.body.firstElementChild;
  }
  const { parseHTML } = require('linkedom');
  const { document } = parseHTML(html);
  return document.querySelector('[data-test="challenge"]');
}

test('isTranslateInputChallenge detects hard write-in-target exercise', () => {
  let scope;
  try {
    scope = parseHtml(HARD_EXERCISE_HTML);
  } catch {
    console.log('skip - isTranslateInputChallenge detects hard write-in-target exercise (no DOM parser)');
    return;
  }
  assert.equal(H.isTranslateInputChallenge(scope), true);
  assert.equal(H.isWriteInTargetHeader('Write this in Hawaiian'), true);
});

test('extractTranslateInputEnglishPrompt reads One woman from hint tokens', () => {
  let scope;
  try {
    scope = parseHtml(HARD_EXERCISE_HTML);
  } catch {
    console.log('skip - extractTranslateInputEnglishPrompt reads One woman from hint tokens (no DOM parser)');
    return;
  }
  assert.equal(H.extractTranslateInputEnglishPrompt(scope), 'One woman');
});

test('extractTranslateInputEnglishPrompt reads Four short dogs', () => {
  const html = HARD_EXERCISE_HTML.replace(/One woman/g, 'Four short dogs').replace(/aria-label="One"/g, 'aria-label="Four"').replace(/aria-label="woman"/g, 'aria-label="short"').replace(/<div data-test="hint-token" aria-label="woman"><\/div>/, '<div data-test="hint-token" aria-label="dogs"></div>');
  let scope;
  try {
    scope = parseHtml(html);
  } catch {
    console.log('skip - extractTranslateInputEnglishPrompt reads Four short dogs (no DOM parser)');
    return;
  }
  assert.equal(H.extractTranslateInputEnglishPrompt(scope), 'Four short dogs');
});

test('translateInputIdentityGrowing tracks progressive English hints', () => {
  assert.equal(
    H.translateInputIdentityGrowing(
      'Write this in Hawaiian::tw::Four',
      'Write this in Hawaiian::tw::Four short dogs',
    ),
    true,
  );
});

test('extractTranslateInputAnswer reads typed Hawaiian from textarea', () => {
  let scope;
  try {
    scope = parseHtml(HARD_EXERCISE_HTML);
  } catch {
    console.log('skip - extractTranslateInputAnswer reads typed Hawaiian from textarea (no DOM parser)');
    return;
  }
  const input = scope.querySelector('[data-test="challenge-translate-input"]');
  input.value = 'Hoʻokahi wahine';
  assert.equal(H.extractTranslateInputAnswer(scope), 'Hoʻokahi wahine');
});

test('extractTranslateInputAnswer prefers blame solution when graded', () => {
  const gradedHtml = `${HARD_EXERCISE_HTML}
<div data-test="blame-incorrect">
  <h2>Correct solution:</h2>
  <div class="_2jz5U" lang="hw">Hoʻokahi wahine</div>
</div>`;
  let scope;
  let prevDoc;
  let prevWin;
  try {
    if (typeof Document !== 'undefined') {
      const doc = new DOMParser().parseFromString(`<body>${gradedHtml}</body>`, 'text/html');
      prevDoc = globalThis.document;
      globalThis.document = doc;
      scope = doc.body.querySelector('[data-test="challenge"]');
    } else {
      const { parseHTML } = require('linkedom');
      const { document, window } = parseHTML(`<!DOCTYPE html><html><body>${gradedHtml}</body></html>`);
      prevDoc = globalThis.document;
      prevWin = globalThis.window;
      globalThis.document = document;
      globalThis.window = window;
      scope = document.querySelector('[data-test="challenge"]');
    }
  } catch {
    console.log('skip - extractTranslateInputAnswer prefers blame solution when graded (no DOM parser)');
    return;
  }
  try {
    const input = scope.querySelector('[data-test="challenge-translate-input"]');
    input.value = 'wrong answer';
    assert.equal(H.extractTranslateInputAnswer(scope), 'Hoʻokahi wahine');
  } finally {
    if (prevDoc !== undefined) globalThis.document = prevDoc;
    if (prevWin !== undefined) globalThis.window = prevWin;
  }
});
