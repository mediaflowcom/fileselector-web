/** True when an MFAPI file/{id}/downloads reply carries a download URL to deliver. */
export function hasDownloadURL(reply) {
  return Array.isArray(reply) && typeof reply[0]?.downloadURL === 'string' && reply[0].downloadURL !== '';
}
