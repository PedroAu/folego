import html from "./shell.ts";
import { CONTENT_SECURITY_POLICY } from "./content-security-policy.ts";
export const dynamic = "force-dynamic";
export function GET(){return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":CONTENT_SECURITY_POLICY}});}
