import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { addCleanedSvg } from '../src/js/services/svgcleaning.js';

const file = { id: 1, mediaId: 'm1' };
const originalFetch = globalThis.fetch;

beforeEach(() => {
  globalThis.window = new JSDOM('').window;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete globalThis.window;
});

function respondWith(status, body) {
  globalThis.fetch = async () => new Response(body, { status });
}

function selectorWithEvents() {
  const events = [];
  return { me: { config: { events: (name, data) => events.push(name) } }, events };
}

test('addCleanedSvg_RejectsWithoutCleanedContentWhenTheFileCannotBeRead', async () => {
  respondWith(404, 'not found');
  const { me, events } = selectorWithEvents();
  const fileResult = { url: 'https://example.com/a.svg' };

  await assert.rejects(addCleanedSvg(me, file, fileResult), { message: 'ERR:SVG,READ', status: 404 });
  assert.equal(fileResult.svgContent, undefined);
  assert.deepEqual(events, []);
});

test('addCleanedSvg_RejectsWithoutCleanedContentWhenTheFileIsNotAnSvg', async () => {
  respondWith(200, '<html><body>login page</body></html>');
  const { me, events } = selectorWithEvents();
  const fileResult = { url: 'https://example.com/a.svg' };

  await assert.rejects(addCleanedSvg(me, file, fileResult), /not an SVG document/);
  assert.equal(fileResult.svgContent, undefined);
  assert.deepEqual(events, []);
});
