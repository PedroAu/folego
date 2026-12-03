// Inert literal wrapper. These paths are design constants, never read here.
import { attempt5Result } from './attempt5-preflight-darwin-file-identity.mjs';
export const ATTEMPT5_TRUST_ROOT_PATH = '/Library/Application Support/Folego/SAAS-01/attempt5/trust-root-v1.json';
export const ATTEMPT5_INSTALLATION_MANIFEST_PATH = '/Library/Application Support/Folego/SAAS-01/attempt5/installation-manifest-v1.json';
export function createAttempt5DarwinTrustRootWrapper(...args) {
  if (args.length) throw new TypeError('TRUST_ROOT_CONFIGURATION_FORBIDDEN');
  return Object.freeze({ validateInstallation: () => attempt5Result('BLOCKED_NOT_AUTHORIZED', 'CAPABILITY_UNAVAILABLE') });
}
