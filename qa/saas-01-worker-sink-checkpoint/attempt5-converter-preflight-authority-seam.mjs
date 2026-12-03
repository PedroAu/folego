// Static, import-inert authority projection boundary.
//
// Gate A deliberately has no installed verifier, pinned trust root, parser,
// issuer or signer. Installation/pinning is a later independently reviewed
// boundary. Until it exists, no caller-controlled configuration or envelope
// can produce a runner input.

export const ATTEMPT5_PREFLIGHT_AUTHORITY_SEAM_PORTS = Object.freeze([
  'sha256AuthorityBytes',
  'validateAuthorityFileFacts',
  'verifyPinnedExternalCommitment',
  'observeAuthorityWindow',
  'observeBoundIdentities',
  'observeReceiptAndProofAbsence',
]);

const BLOCKED_RESULT = Object.freeze({
  recordType: 'ATTEMPT_5_PREFLIGHT_AUTHORITY_SEAM_RESULT',
  schemaVersion: 1,
  attemptId: 'attempt-5',
  status: 'BLOCKED',
  reasonCode: 'AUTHENTICITY_SEAM_ABSENT',
  runInput: null,
  staticImplementationAuthorized: false,
  converterPreflightAuthorized: false,
  converterGateAuthorized: false,
  executionAuthorized: false,
  committedPass: false,
  automaticRerunAllowed: false,
});

export function createAttempt5ConverterPreflightAuthoritySeam(configuration) {
  if (configuration !== undefined) {
    throw new TypeError('ATTEMPT5_PREFLIGHT_AUTHORITY_SEAM_INSTALLATION_UNAVAILABLE');
  }
  return Object.freeze({
    async projectRunInput(_untrustedEnvelope) {
      return BLOCKED_RESULT;
    },
  });
}
