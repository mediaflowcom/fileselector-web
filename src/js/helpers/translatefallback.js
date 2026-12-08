/**
 * Translate a key, falling back to the given text while the key is missing in the dictionary.
 * (A missing key is returned by the translation service as "[fileSelector.section.key]".)
 */
export function translateOrFallback(me, key, fallback) {
  const text = me.lang.translate(key);
  if (typeof text !== 'string' || text.length === 0 || text.startsWith('[')) {
    return fallback;
  }
  return text;
}
