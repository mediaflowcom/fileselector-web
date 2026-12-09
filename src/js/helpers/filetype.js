/** True for SVG files (Mediaflow file type 230). */
export function isSvg(file) {
  return parseInt(file?.type?.id, 10) === 230;
}

export function isGif(file) {
  return (file?.type?.extension ?? '').toLowerCase() === 'gif';
}
