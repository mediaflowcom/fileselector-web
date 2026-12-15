import { test, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { JSDOM } from 'jsdom';

register('./support/hooks.mjs', import.meta.url);

const svgA = { id: 1, mediaId: 'mediaid-a1', name: 'a', filename: 'a.svg', type: { id: 230, type: 'image', extension: 'svg' } };
const pngB = { id: 2, mediaId: 'mediaid-b2', name: 'b', filename: 'b.png', type: { id: 101, type: 'image', extension: 'png' } };
const originalFetch = globalThis.fetch;
let FileSelector;
let cropperview;

before(async () => {
  const dom = new JSDOM('');
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  FileSelector = (await import('../src/js/fileselector.js')).default;
  cropperview = (await import('../src/js/modules/cropperview.js')).default;
});

beforeEach(() => {
  globalThis.fetch = async () => new Response('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/><script>alert(1)</script></svg>', { status: 200 });
  globalThis.alert = () => {};
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete globalThis.alert;
  delete globalThis.XMLHttpRequest;
});

function cdnSelector(success) {
  return {
    file: svgA,
    selectedFolderId: 10,
    isDownloading: false,
    cdn: { enabled: true, cdnId: 'cdn' },
    lang: { translate: (key) => key },
    config: { downloadFormat: 'original', showDoneButton: false, success: success },
    api: { post: (endpoint, body, ok) => ok({ url: 'https://cdn.example/a.svg', resourceId: 'r1', status: 'completed' }) }
  };
}

function rejectingCdn(me) {
  me.api.post = (endpoint, body, ok, fail) => fail('failed', { status: 500 });
  return me;
}

function settled() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function editView(me) {
  return Object.assign(me, {
    filenameInput: { value: 'name-a' },
    altInput: { value: 'alt a' },
    fileDescription: { value: 'description a' },
    formatSelector: Object.assign([{ value: '-1' }], { selectedIndex: 0 }),
    widthInput: { value: '' },
    heightInput: { value: '' },
    cropperWarning: { style: {} },
    cropperviewSession: {}
  });
}

function downloadsWithoutCdn(me) {
  me.cdn = { enabled: false };
  me.api.get = (endpoint, ok) => ok([{ downloadURL: 'https://dl.example/a' }]);
  globalThis.XMLHttpRequest = class {
    open() {}
    send() {
      this.readyState = 4;
      this.status = 200;
      this.responseText = JSON.stringify({ url: 'https://files.example/a.svg' });
      this.onload();
    }
  };
  return me;
}

// Resolves to 'nothing' when success is not called, instead of hanging the test.
function deliveredOrNothing(delivered) {
  return Promise.race([delivered, new Promise((resolve) => setTimeout(() => resolve('nothing'), 50))]);
}

function successPromise() {
  let deliver;
  const delivered = new Promise((resolve) => { deliver = resolve; });
  return { delivered, success: deliver };
}

test('clickDone_DeliversTheChosenFileWhenAnotherIsOpenedDuringTheCdnWait', async () => {
  const { delivered, success } = successPromise();
  const me = Object.assign(Object.create(FileSelector.prototype), cdnSelector(success));

  assert.equal(me.clickDone(), true);
  me.file = pngB;
  me.selectedFolderId = 20;
  const fileResult = await delivered;

  assert.equal(fileResult.id, 1);
  assert.equal(fileResult.name, 'a');
  assert.equal(fileResult.folderId, 10);
  assert.equal(fileResult.url, 'https://cdn.example/a.svg');
  assert.ok(fileResult.svgContent.includes('<rect'));
});

test('clickDone_ReportsACdnErrorForTheChosenFileWhenAnotherIsOpenedDuringTheRequest', async () => {
  const errors = [];
  const me = rejectingCdn(Object.assign(Object.create(FileSelector.prototype), cdnSelector(() => assert.fail('delivered'))));
  me.config.events = (name, data) => errors.push({ name, data });

  me.clickDone();
  me.file = pngB;
  await settled();

  assert.deepEqual(errors.map((e) => [e.name, e.data.id, e.data.reason]), [['cdnError', 1, 'CDN_CREATE_FAILED']]);
});

test('cropperviewClickDone_DeliversTheChosenFileAndFormWhenAnotherIsOpenedDuringTheCdnWait', async () => {
  const { delivered, success } = successPromise();
  const me = editView(cdnSelector(success));
  const noticeOfA = me.cropperWarning;

  assert.equal(cropperview.clickDone(me), true);
  me.file = pngB;
  me.cropperWarning = { style: {} };
  me.selectedFolderId = 20;
  me.filenameInput.value = 'name-b';
  me.altInput.value = 'alt b';
  me.fileDescription.value = 'description b';
  const successObject = await delivered;

  assert.equal(successObject.id, 1);
  assert.equal(successObject.name, 'a');
  assert.equal(successObject.folderId, 10);
  assert.equal(successObject.filename, 'name-a.svg');
  assert.equal(successObject.altText, 'alt a');
  assert.equal(successObject.description, 'description a');
  assert.ok(successObject.svgContent.includes('<rect'));
  assert.equal(noticeOfA.style.display, 'block');
  assert.equal(me.cropperWarning.style.display, undefined);
});

test('cropperviewClickDone_DropsTheCleanedSvgWhenTheUserLeavesTheEditViewDuringCleaning', async () => {
  const delivered = [];
  const me = editView(cdnSelector((fileResult) => delivered.push(fileResult)));
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  globalThis.fetch = async () => {
    me.cropperviewSession = {};
    return new Response(svg, { status: 200 });
  };

  assert.equal(cropperview.clickDone(me), true);
  await settled();

  assert.deepEqual(delivered, []);
  assert.equal(me.isDownloading, false);
  assert.equal(me.cropperWarning.style.display, undefined);
});

test('cropperviewClickDone_DeliversTheCleanedSvgWithoutCdn', async () => {
  const { delivered, success } = successPromise();
  const me = downloadsWithoutCdn(editView(cdnSelector(success)));

  assert.equal(cropperview.clickDone(me), true);
  const successObject = await deliveredOrNothing(delivered);

  assert.notEqual(successObject, 'nothing');
  assert.equal(successObject.id, 1);
  assert.equal(successObject.url, 'https://files.example/a.svg');
  assert.ok(!successObject.svgContent.includes('<script'));
  assert.equal(me.cropperWarning.style.display, 'block');
});
