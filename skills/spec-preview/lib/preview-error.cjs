/** @typedef {'InsideRepo' | 'NotConfirmed' | 'PreviewLockMismatch' | 'SpecBodyDrift' | 'WrongChannel' | 'MissingEvidence' | 'CopyLint' | 'BLOCKED'} ErrorCode */

class PreviewError extends Error {
  /** @param {ErrorCode} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

module.exports = { PreviewError };
