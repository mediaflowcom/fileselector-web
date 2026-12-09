import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { sanitizeSvg } from '../src/js/helpers/svgsanitize.js';

const { window } = new JSDOM('');

function svg(body, rootAttributes = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"${rootAttributes}>${body}</svg>`;
}

function clean(markup) {
  return sanitizeSvg(markup, window);
}

test('sanitizeSvg_RemovesScriptElements', () => {
  const result = clean(svg('<script>alert(document.domain)</script><rect width="1" height="1"/>'));

  assert.doesNotMatch(result.svg, /script|alert/);
  assert.deepEqual(result.removed, [{ element: 'script' }]);
});

test('sanitizeSvg_RemovesEventAttributes', () => {
  const result = clean(svg('<rect width="1" height="1" onclick="x()" OnMouseOver="y()"/>', ' onload="z()"'));

  assert.doesNotMatch(result.svg, /on(load|click|mouseover)/i);
  assert.equal(result.removed.length, 3);
});

test('sanitizeSvg_RemovesJavascriptLinksIncludingObfuscatedOnes', () => {
  const result = clean(svg(
    '<a xlink:href="javascript:alert(1)"><text>a</text></a>' +
    '<a href="java&#x09;script:alert(1)"><text>b</text></a>'
  ));

  assert.doesNotMatch(result.svg, /script:/i);
  assert.equal(result.removed.length, 2);
});

test('sanitizeSvg_RemovesForeignObjectAndHtmlElements', () => {
  const result = clean(svg(
    '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>' +
    '<iframe xmlns="http://www.w3.org/1999/xhtml" src="javascript:alert(1)"/>'
  ));

  assert.doesNotMatch(result.svg, /foreignObject|iframe|div/);
  assert.deepEqual(result.removed, [{ element: 'foreignObject' }, { element: 'iframe' }]);
});

test('sanitizeSvg_RemovesAnimationThatSetsALink', () => {
  const result = clean(svg('<a><set attributeName="href" to="javascript:alert(1)"/><text>a</text></a>'));

  assert.doesNotMatch(result.svg, /<set|javascript/);
  assert.deepEqual(result.removed, [{ element: 'set' }]);
});

test('sanitizeSvg_RemovesExternalReferencesButKeepsInternalAndEmbeddedOnes', () => {
  const result = clean(svg(
    '<defs><path id="p" d="M0 0h1"/></defs>' +
    '<use xlink:href="#p"/>' +
    '<use href="https://example.com/sprite.svg#p"/>' +
    '<image xlink:href="https://example.com/tracker.png" width="1" height="1"/>' +
    '<image href="data:image/png;base64,iVBORw0KGgo=" width="1" height="1"/>' +
    '<image href="data:image/svg+xml;base64,PHN2Zz4=" width="1" height="1"/>' +
    '<filter id="f"><feImage href="data:image/png;base64,iVBORw0KGgo="/><feImage href="https://example.com/f.png"/></filter>'
  ));

  assert.match(result.svg, /<use xlink:href="#p"\/>/);
  assert.match(result.svg, /<image href="data:image\/png;base64,iVBORw0KGgo="/);
  assert.match(result.svg, /<feImage href="data:image\/png;base64,iVBORw0KGgo="/);
  assert.doesNotMatch(result.svg, /example\.com|image\/svg\+xml/);
  assert.equal(result.removed.length, 4);
});

test('sanitizeSvg_ReportsLinksUnderAnyXlinkPrefixAndAnimationsTargetingLinks', () => {
  const result = clean(svg(
    '<image XL:href="https://example.com/t.png" xmlns:XL="http://www.w3.org/1999/xlink" width="1" height="1"/>' +
    '<a><animateTransform attributeName="href" values="javascript:alert(1)"/><text>a</text></a>'
  ));

  assert.doesNotMatch(result.svg, /example\.com|javascript/);
  assert.ok(result.removed.some((r) => r.element === 'image' && r.attribute === 'XL:href'));
  assert.ok(result.removed.some((r) => r.element === 'animateTransform'));
});

test('sanitizeSvg_KeepsWhatAffectsHowTheImageLooks', () => {
  const markup = svg(
    '<defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient>' +
    '<style><![CDATA[ .a > rect { fill: url(#g); } ]]></style></defs>' +
    '<g class="a"><rect width="10" height="10" style="stroke: blue"/></g>' +
    '<text x="0" y="20" font-family="Arial">Hello</text>' +
    '<a href="https://www.mediaflow.com/"><circle r="2"/></a>',
    ' width="100" height="50" viewBox="0 0 100 50" preserveAspectRatio="xMidYMid meet"'
  );

  const result = clean(markup);

  const root = new window.DOMParser().parseFromString(result.svg, 'image/svg+xml').documentElement;
  assert.equal(root.getAttribute('width'), '100');
  assert.equal(root.getAttribute('height'), '50');
  assert.equal(root.getAttribute('viewBox'), '0 0 100 50');
  assert.equal(root.getAttribute('preserveAspectRatio'), 'xMidYMid meet');
  assert.equal(root.getElementsByTagName('linearGradient').length, 1);
  assert.match(root.getElementsByTagName('style')[0].textContent, /\.a > rect \{ fill: url\(#g\); \}/);
  assert.equal(root.getElementsByTagName('rect')[0].getAttribute('style'), 'stroke: blue');
  assert.equal(root.getElementsByTagName('text')[0].textContent, 'Hello');
  assert.equal(root.getElementsByTagName('a')[0].getAttribute('href'), 'https://www.mediaflow.com/');
  assert.deepEqual(result.removed, []);
});

test('sanitizeSvg_ReportsNothingWhenOnlyEditorMetadataOrFormattingChanged', () => {
  const markup = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!-- Generator: Adobe Illustrator -->\n' +
    svg(
      '<sodipodi:namedview xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" id="nv"/>' +
      '<rect inkscape:label="Layer 1" width="1" height="1"/>',
      ' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xml:space="preserve"'
    );

  const result = clean(markup);

  assert.doesNotMatch(result.svg, /sodipodi|inkscape/);
  assert.deepEqual(result.removed, []);
});

test('sanitizeSvg_RefusesMarkupThatIsNotAnSvgDocument', () => {
  assert.throws(() => clean('<svg><rect></svg>'));
  assert.throws(() => clean('<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>'));
});

test('sanitizeSvg_RefusesSvgElementsWrittenWithAPrefix', () => {
  assert.throws(() => clean(svg('<s:rect width="10" height="10"/>', ' xmlns:s="http://www.w3.org/2000/svg"')), /prefix/);
  assert.throws(() => clean('<s:svg xmlns:s="http://www.w3.org/2000/svg"><s:rect/></s:svg>'), /prefix/);
});
