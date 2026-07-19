const assert = require('node:assert/strict');
const H = require('../../chrome-extension/fill-in-helpers.js');

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`fail - ${name}`);
    throw err;
  }
}

const USER_HTML = `
<div data-test="challenge">
  <h1 data-test="challenge-header">Type the missing word</h1>
  <div class="_20npu" dir="ltr" lang="en">
    <span class="_5HFLU" lang="en">
      <span aria-hidden="true">O</span><span aria-hidden="true">n</span><span aria-hidden="true">e</span>
      <span aria-hidden="true"> </span><span aria-hidden="true">b</span><span aria-hidden="true">o</span><span aria-hidden="true">y</span>
      <div data-test="hint-token" aria-label="One"></div>
      <div data-test="hint-token" aria-label="boy"></div>
    </span>
  </div>
  <label dir="ltr" lang="hw">
    <span class="_36cPx"><div class="zlazS">_Hoʻokahi_</div><input data-test="challenge-text-input" type="text" value=""></span>
    <span> </span><span>keiki</span><span> </span><span>kāne</span>
  </label>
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

test('isFillInMissingWordHeader recognizes instruction', () => {
  assert.equal(H.isFillInMissingWordHeader('Type the missing word'), true);
});

test('parseFillInIdentity and fillInIdentityGrowing track progressive English hints', () => {
  const a = H.parseFillInIdentity('Type the missing word::fill_in::One::[___] keiki kāne');
  const b = H.parseFillInIdentity('Type the missing word::fill_in::One boy::[___] keiki kāne');
  assert.ok(a && b);
  assert.equal(H.fillInIdentityGrowing(
    'Type the missing word::fill_in::One::[___] keiki kāne',
    'Type the missing word::fill_in::One boy::[___] keiki kāne',
  ), true);
});

test('composeFillInAnswer and fillInTemplateKey support queue dedupe', () => {
  const card = {
    questionType: 'fill_in',
    front: 'One boy',
    fillInTemplate: '[___] keiki kāne',
    back: '[___] keiki kāne',
  };
  assert.equal(H.composeFillInAnswer('[___] keiki kāne', 'Hoʻokahi'), 'Hoʻokahi keiki kāne');
  assert.equal(H.fillInTemplateKey(card), '[___] keiki kāne');
  const split = H.splitFillInTemplate('[___] keiki kāne');
  assert.equal(split.before, '');
  assert.equal(split.after, 'keiki kāne');
  assert.equal(split.hasBlank, true);
});

test('fillInTemplateKey ignores completed back without explicit template', () => {
  assert.equal(
    H.fillInTemplateKey({
      questionType: 'fill_in',
      front: 'One boy',
      fillInTemplate: '[___] keiki kāne',
      back: 'Hoʻokahi keiki kāne',
    }),
    '[___] keiki kāne',
  );
  assert.equal(
    H.fillInTemplateKey({
      questionType: 'fill_in',
      front: 'One boy',
      back: 'Hoʻokahi keiki kāne',
    }),
    '',
  );
});

test('pickLongerFillInWord keeps the fuller typed word', () => {
  assert.equal(H.pickLongerFillInWord('p', 'pāpale'), 'pāpale');
  assert.equal(H.pickLongerFillInWord('pāpale', 'p'), 'pāpale');
});

test('blankWordFromComposedAnswer extracts missing word from full phrase', () => {
  assert.equal(
    H.blankWordFromComposedAnswer('ʻEhia [___] o kēlā wahine ?', 'ʻEhia pāpale o kēlā wahine ?'),
    'pāpale',
  );
});

test('blankWordFromFullPhrase extracts missing word from blame solution', () => {
  const html = `
<div data-test="challenge">
  <label dir="ltr" lang="hw">
    <span class="_36cPx"><div class="zlazS">_Hoʻokahi_</div><input data-test="challenge-text-input" type="text" value=""></span>
    <span> </span><span>keiki</span><span> </span><span>kāne</span>
  </label>
</div>`;
  let scope;
  try {
    scope = parseHtml(html);
  } catch {
    console.log('skip - blankWordFromFullPhrase (no DOM parser)');
    return;
  }
  assert.equal(H.blankWordFromFullPhrase(scope, 'Hoʻokahi keiki kāne'), 'Hoʻokahi');
  assert.equal(H.composeFillInAnswer('[___] keiki kāne', 'Hoʻokahi'), 'Hoʻokahi keiki kāne');
});

test('extractFillInTemplate and target phrase from Duolingo layout', () => {
  let scope;
  try {
    scope = parseHtml(USER_HTML);
  } catch {
    console.log('skip - extractFillInEnglishPrompt and target phrase from Duolingo layout (no DOM parser)');
    return;
  }
  assert.equal(H.extractFillInEnglishPrompt(scope), 'One boy');
  assert.equal(H.extractFillInTemplate(scope), '[___] keiki kāne');
  assert.equal(H.extractFillInTargetPhrase(scope, ''), '[___] keiki kāne');
  assert.equal(H.extractFillInTargetPhrase(scope, 'Hoʻokahi'), 'Hoʻokahi keiki kāne');
  assert.equal(H.isFillInMissingWordChallenge(scope), true);
});
