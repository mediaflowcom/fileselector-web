import createDOMPurify from 'dompurify';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const XHTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink';
const HREF_ATTRIBUTES = ['href', 'xlink:href'];
const EMBEDDED_IMAGE_ELEMENTS = ['image', 'feimage'];
const EMBEDDED_RASTER_IMAGE = /^data:image\/(png|jpeg|gif|webp)[;,]/i;
const CODE_ELEMENTS = ['script', 'foreignobject', 'set', 'animate', 'animatemotion', 'animatetransform', 'iframe', 'embed', 'object'];

/**
 * Removes everything from an SVG document that can run code, and href's that load files from
 * outside it: scripts, event attributes, javascript: links, foreignObject, and href's that are not
 * an internal #reference or (on image/feImage) an embedded raster image. CSS url() is left as is.
 * @param {string} markup the SVG document as text
 * @param {Window} win the window whose DOM parses and serializes the document
 * @returns {{svg: string, removed: Array<{element?: string, attribute?: string}>}} the cleaned
 *   document and what was removed that could run code or was an outside href. Editor metadata
 *   that is removed as well (Inkscape, Illustrator) is not listed.
 * @throws {Error} when the markup is not an SVG document, or writes its SVG elements with a prefix
 */
export function sanitizeSvg(markup, win = window) {
  const doc = new win.DOMParser().parseFromString(markup, 'image/svg+xml');
  const root = doc.documentElement;
  if (doc.getElementsByTagName('parsererror').length > 0 || root.namespaceURI !== SVG_NAMESPACE || root.localName !== 'svg') {
    throw new Error('not an SVG document');
  }
  // DOMPurify matches tag names with their prefix, so <s:rect> would be dropped without being reported.
  if (hasPrefixedSvgElement(doc)) {
    throw new Error('SVG elements written with a prefix are not supported');
  }
  // DOMPurify drops CDATA sections, and with them the CSS that <style> often wraps in one.
  replaceCdataWithText(doc);

  const purify = createDOMPurify(win);
  if (!purify.isSupported) {
    throw new Error('this browser cannot clean SVG files');
  }
  purify.addHook('uponSanitizeAttribute', function(element, data) {
    if (HREF_ATTRIBUTES.includes(data.attrName) && isOutsideReference(element, data.attrValue)) {
      data.keepAttr = false;
    }
  });
  purify.sanitize(root, {
    IN_PLACE: true,
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['use'],
    ADD_DATA_URI_TAGS: ['feimage'],
    FORBID_TAGS: ['font']
  });

  return {
    svg: new win.XMLSerializer().serializeToString(root),
    removed: purify.removed.filter(couldRunCodeOrLoadContent).map(describeRemoval)
  };
}

function hasPrefixedSvgElement(doc) {
  return Array.from(doc.getElementsByTagNameNS(SVG_NAMESPACE, '*')).some(function(element) {
    return element.prefix !== null;
  });
}

function replaceCdataWithText(doc) {
  const walker = doc.createTreeWalker(doc.documentElement, 0xFFFFFFFF);
  const cdataSections = [];
  while (walker.nextNode()) {
    if (walker.currentNode.nodeType === walker.currentNode.CDATA_SECTION_NODE) {
      cdataSections.push(walker.currentNode);
    }
  }
  cdataSections.forEach(function(cdata) {
    cdata.parentNode.replaceChild(doc.createTextNode(cdata.data), cdata);
  });
}

// <a> keeps ordinary web links; DOMPurify itself removes javascript: and other unsafe ones.
function isOutsideReference(element, value) {
  const tag = element.localName.toLowerCase();
  if (tag === 'a') {
    return false;
  }
  const reference = value.trim();
  if (reference.startsWith('#')) {
    return false;
  }
  return !(EMBEDDED_IMAGE_ELEMENTS.includes(tag) && EMBEDDED_RASTER_IMAGE.test(reference));
}

function couldRunCodeOrLoadContent(removal) {
  if (removal.element) {
    const element = removal.element;
    return element.namespaceURI === XHTML_NAMESPACE
      || (element.namespaceURI === SVG_NAMESPACE && CODE_ELEMENTS.includes(element.localName.toLowerCase()));
  }
  const attribute = removal.attribute;
  const isLink = attribute.localName === 'href' && (attribute.namespaceURI === null || attribute.namespaceURI === XLINK_NAMESPACE);
  return attribute.localName.toLowerCase().startsWith('on')
    || isLink
    || CODE_ELEMENTS.includes(removal.from.localName.toLowerCase());
}

function describeRemoval(removal) {
  if (removal.element) {
    return { element: removal.element.localName };
  }
  return { element: removal.from.localName, attribute: removal.attribute.name };
}
