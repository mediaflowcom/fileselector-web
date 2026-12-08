/** True for SVG files (Mediaflow file type 230). */
export function isSvg(file) {
  return parseInt(file?.type?.id, 10) === 230;
}
