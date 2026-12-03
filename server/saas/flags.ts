import { SaasError } from './types.ts';
export type SaasFlags = { readEnabled: boolean; writeEnabled: boolean; shadowWriteEnabled: boolean };
export function readSaasFlags(env: Record<string, unknown> = {}): SaasFlags {
  const read = (name: string) => {
    const value = env[name];
    if (value === undefined || value === 'false' || value === false) return false;
    if (value === 'true' || value === true) return true;
    throw new SaasError(503, 'FLAGS_INVALID', 'A configuração da fundação está indisponível. Preserve sua cópia local.');
  };
  const flags = { readEnabled: read('FOLEGO_SAAS_V2_READ_ENABLED'), writeEnabled: read('FOLEGO_SAAS_V2_WRITE_ENABLED'), shadowWriteEnabled: read('FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED') };
  if ((flags.writeEnabled && !flags.readEnabled) || (flags.shadowWriteEnabled && !flags.writeEnabled)) {
    throw new SaasError(503, 'FLAGS_INVALID', 'A configuração da fundação está indisponível. Preserve sua cópia local.');
  }
  return flags;
}
