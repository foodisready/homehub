#!/usr/bin/env node
/**
 * Builds src/nlp/guide-sections.ts from docs/USER_GUIDE.md: the guide, cut at its headings, so Chat can
 * answer "how do I…?" from it (nlp/help.ts). The backend's Docker build only sees packages/backend, so
 * the sections are kept as a source file. Run it after changing the guide:
 *
 *   node scripts/build-guide.js
 *
 * guide-sections.test.ts fails while the two differ.
 */
const fs = require('fs');
const path = require('path');

const GUIDE = path.resolve(__dirname, '../../../docs/USER_GUIDE.md');
const OUT = path.resolve(__dirname, '../src/nlp/guide-sections.ts');

/** Each heading (## to ####) and the text under it, up to the next heading. The Contents list is left out. */
function sections(markdown) {
  const out = [];
  let current = null;
  for (const line of markdown.split('\n')) {
    const h = /^(#{2,4}) (.+)$/.exec(line);
    if (h) {
      current = { title: h[2].trim(), level: h[1].length, text: '' };
      out.push(current);
    } else if (current) current.text += `${line}\n`;
  }
  return out.filter((s) => s.title !== 'Contents').map((s) => ({ ...s, text: s.text.replace(/\n{3,}/g, '\n\n').trim() }));
}

function source(markdown) {
  const list = sections(markdown).map((s) => `  { title: ${JSON.stringify(s.title)}, level: ${s.level}, text: ${JSON.stringify(s.text)} },`);
  return `// Made by scripts/build-guide.js from docs/USER_GUIDE.md. Don't edit it: change the guide and run the script.

export interface GuideSection { title: string; level: number; text: string }

export const GUIDE_SECTIONS: GuideSection[] = [
${list.join('\n')}
];
`;
}

module.exports = { sections, source };

if (require.main === module) {
  fs.writeFileSync(OUT, source(fs.readFileSync(GUIDE, 'utf8')));
  console.log(`Wrote ${path.relative(process.cwd(), OUT)}`);
}
