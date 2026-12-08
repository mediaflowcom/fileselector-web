/* Mediaflow File Selector - SVG cleaning
 *
 * An SVG is delivered as a URL that serves the file exactly as it is stored in Mediaflow,
 * scripts included. Before the file object reaches the integration, the delivered SVG is read
 * back, cleaned, and added to the file object as svgContent. url itself is unchanged and still
 * serves the original: integrations must store or embed svgContent.
 */

import { sanitizeSvg } from '../helpers/svgsanitize';
import { translateOrFallback } from '../helpers/translatefallback';
import { waitForReady } from './cdn';

const FALLBACK_TEXTS = {
  CROPPER_SVG_CLEANED: 'Content that could run code or load files from elsewhere was removed from this SVG. The cleaned file is used.',
  CROPPER_SVG_CLEANING_FAILED: 'The SVG file could not be checked for unsafe content, so it cannot be used. Please try again or contact your administrator.'
};

/** Text for an SVG cleaning key, in English while the key is missing in the dictionary. */
export function translateSvgCleaning(me, key) {
  return translateOrFallback(me, key, FALLBACK_TEXTS[key]);
}

/**
 * Read the SVG that fileResult.url serves, clean it, and add svgContent and svgSanitized to
 * fileResult. A CDN resource is waited for first, as its URL serves nothing until it is completed.
 * Fires the svgSanitized event when something was removed.
 * @returns {Promise<object>} fileResult
 * @throws when the SVG cannot be read or is not an SVG document; nothing may then be delivered
 */
export async function addCleanedSvg(me, fileResult) {
  if (fileResult.cdn && fileResult.cdn.status !== 'completed') {
    const resource = await waitForReady(me, fileResult.cdn);
    fileResult.cdn.status = resource.status;
  }
  const response = await fetch(fileResult.url, { credentials: 'omit' });
  if (!response.ok) {
    throw { message: 'ERR:SVG,READ', status: response.status };
  }
  const { svg, removed } = sanitizeSvg(await response.text());
  fileResult.svgContent = svg;
  fileResult.svgSanitized = removed.length > 0;
  if (fileResult.svgSanitized && typeof me.config.events === 'function') {
    me.config.events('svgSanitized', { id: me.file.id, mediaId: me.file.mediaId, removed: removed });
  }
  return fileResult;
}

/** Report an SVG that could not be cleaned: alert, console and a 'svgCleaningFailed' event. */
export function showSvgCleaningError(me, error) {
  console.error('SVG cleaning failed', error);
  if (typeof me.config.events === 'function') {
    me.config.events('svgCleaningFailed', { id: me.file?.id, mediaId: me.file?.mediaId, error: error?.message ?? String(error) });
  }
  alert(translateSvgCleaning(me, 'CROPPER_SVG_CLEANING_FAILED'));
}
