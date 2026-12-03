// Shared by the HOSTED document and the exact offline release contract.
// Style attributes support application rendering; executable inline content stays forbidden.
export const CONTENT_SECURITY_POLICY = "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; style-src-elem 'self'; style-src-attr 'unsafe-inline'; connect-src 'self'; img-src 'self'; font-src 'none'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-src 'none'";

// The legacy standalone widget is confined to its frame. Parent scripts and
// connections retain the exact HOSTED restrictions; real-token compatibility
// requires its own validation. HOSTED embedding remains a separate decision.
export const STANDALONE_CONTENT_SECURITY_POLICY = CONTENT_SECURITY_POLICY
  .replace("frame-src 'none'", "frame-src 'self' https://connect.pluggy.ai")
  + "; frame-ancestors 'none'";
