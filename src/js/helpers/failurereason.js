/** Reasons in the selectedFileReady event's { status: 'failed', reason }; part of its public contract. */
export const FILE_NOT_FOUND = 'FILE_NOT_FOUND';
export const FILE_LOAD_FAILED = 'FILE_LOAD_FAILED';

/** The failure reason for a failed MFAPI request, from the info ({ status }) its error callback gets. */
export function failureReasonOf(info) {
  return info?.status === 404 ? FILE_NOT_FOUND : FILE_LOAD_FAILED;
}
