export type { CloudDatabase, CloudStatement, CloudResult } from '../cloud.ts';
export type SqlValue = string | number | null;
export type Row = Record<string, unknown>;
export type VerifiedIdentity = {
  provider: string;
  subject: string;
  email?: string;
  emailVerified?: boolean;
  authenticatedAt?: string;
};
export type AccountContext = {
  accountId: string;
  status: 'active' | 'suspended' | 'deletion_pending';
  identityId: string;
  provider: string;
  authenticatedAt?: string;
  locale: string;
  currency: string;
  timezone: string;
  emailVerified: boolean;
};
export interface IdentityProvider { verify(request: Request): Promise<VerifiedIdentity | null> }
export const MIGRATION_NAME = 'saas-account-identity-v1';
export const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
export class SaasError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message); this.name = 'SaasError'; this.status = status; this.code = code;
  }
}
