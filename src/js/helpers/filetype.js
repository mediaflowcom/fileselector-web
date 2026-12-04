/**
 * True for SVG files, the only vector type that gets the edit view (no cropping). EPS and AI keep the plain file flow.
 */
export function isSvg(file) {
  return file?.type?.type === 'vector' && file.type.extension?.toLowerCase() === 'svg';
}
