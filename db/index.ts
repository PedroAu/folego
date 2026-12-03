import { env } from 'cloudflare:workers';
import type { CloudDatabase } from '../server/cloud.ts';

export function getCloudDatabase(): CloudDatabase | null {
  return env.DB ?? null;
}
