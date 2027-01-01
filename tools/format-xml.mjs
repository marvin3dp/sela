// Format Android XML resources with Prettier + @prettier/plugin-xml.
// oxfmt does not support Prettier plugins, so XML resources use this small
// cross-platform Prettier entry point instead of a shell glob.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import * as prettier from 'prettier';
import xml from '@prettier/plugin-xml';

const check = process.argv.includes('--check');
const root = resolve(import.meta.dirname, '..');
const base = resolve(root, 'desktop/src-tauri/icons/android');
if (!existsSync(base)) {
  console.error(`Android resource directory not found: ${base}`);
  process.exit(1);
}
const files = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(resolve(dir, entry.name));
    else if (entry.name.endsWith('.xml')) files.push(resolve(dir, entry.name));
  }
};
walk(base);
const options = { plugins: [xml], parser: 'xml' };
let changed = 0;
for (const file of files.sort()) {
  const input = readFileSync(file, 'utf8');
  const output = await prettier.format(input, { ...options, filepath: file });
  if (output !== input) {
    changed++;
    if (check) console.log(relative(root, file));
    else writeFileSync(file, output);
  }
}
if (check && changed) {
  console.error(`${changed} file(s) are not formatted. Run npm run format:xml.`);
  process.exit(1);
}
console.log(
  check
    ? `XML formatting OK (${files.length} file(s))`
    : `Formatted ${files.length} XML file(s), ${changed} changed`,
);
