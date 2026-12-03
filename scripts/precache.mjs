import { CONTENT_SECURITY_POLICY, STANDALONE_CONTENT_SECURITY_POLICY } from '../app/content-security-policy.ts';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const mode = process.argv[3];
if (mode !== 'hosted' && mode !== 'standalone') throw new Error('Explicit precache mode required: hosted|standalone.');
const documentCsp = mode === 'hosted' ? CONTENT_SECURITY_POLICY : STANDALONE_CONTENT_SECURITY_POLICY;
const directory = resolve(process.argv[2] || 'dist');
await rename(join(directory, 'browser.html'), join(directory, 'index.html')).catch(error => { if (error.code !== 'ENOENT') throw error; });
async function assetsWithin(folder, prefix = '/assets') {
  const entries = await readdir(folder, { withFileTypes: true });
  const paths = [];
  for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    if (entry.name.includes('%') || entry.name.includes('\\')) throw new Error('Build asset names must not contain percent or backslash characters.');
    // Match Request.url/URL.pathname: path punctuation stays literal; query/fragment delimiters become bytes of the path.
    const url = new URL('https://build.invalid');
    url.pathname = `${prefix}/${entry.name}`;
    const path = url.pathname;
    if (entry.isSymbolicLink()) throw new Error('Build assets must not be symbolic links.');
    if (entry.isDirectory()) paths.push(...await assetsWithin(join(folder, entry.name), path));
    else if (entry.isFile()) paths.push({ path, filename: join(folder, entry.name) });
    else throw new Error('Build assets must be regular files.');
  }
  return paths;
}
const resources = [
  { path: '/', filename: join(directory, 'index.html') },
  ...['icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'].map(name => ({ path: `/${name}`, filename: join(directory, name) })),
  ...await assetsWithin(join(directory, 'assets')),
].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const source = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const release = createHash('sha256').update(source).update(JSON.stringify(['Content-Security-Policy', mode, documentCsp]));
const hashes = {};
for (const { path, filename } of resources) {
  const bytes = await readFile(filename);
  if (path === '/') new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  hashes[path] = createHash('sha256').update(bytes).digest('hex');
  release.update(JSON.stringify([path, bytes.length, hashes[path]]));
}
const identifier = release.digest('hex');
const replacements = [
  ["const DOCUMENT_CSP='unbuilt';", `const DOCUMENT_CSP=${JSON.stringify(documentCsp)};`],
  ["const RELEASE='unbuilt';", `const RELEASE=${JSON.stringify(identifier)};`],
  ['const PRECACHE=[];', `const PRECACHE=${JSON.stringify(resources.map(resource => resource.path))};`],
  ['const HASHES={};', `const HASHES=${JSON.stringify(hashes)};`],
];
let output = source;
for (const [placeholder, replacement] of replacements) {
  if (output.split(placeholder).length !== 2) throw new Error('Service worker template marker must occur exactly once.');
  // Asset names may contain replacement tokens such as $&; insert generated JSON literally.
  output = output.replace(placeholder, () => replacement);
}
const temporary = join(directory, 'sw.js.building');
await writeFile(temporary, output);
await rename(temporary, join(directory, 'sw.js'));
