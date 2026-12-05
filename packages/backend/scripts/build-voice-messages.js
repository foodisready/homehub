#!/usr/bin/env node
/**
 * Writes packages/voice-bridge/homehub_voice/messages.json from the message catalog: what a voice speaker
 * says on its own (src/messages/voice-messages.ts). The bridge's Docker build only sees its own package, so
 * the copy is kept there. Run after changing those messages, once the backend is built:
 *
 *   node_modules/.bin/tsc && node scripts/build-voice-messages.js
 *
 * voice-messages.test.ts fails while the two differ.
 */
const fs = require('fs');
const path = require('path');

const OUT = path.resolve(__dirname, '../../voice-bridge/homehub_voice/messages.json');

function source() {
  const { voiceMessages } = require('../dist/messages/voice-messages');
  // HomeHub's own words only: a household's wording reaches its bridge from HomeHub.
  return `${JSON.stringify(voiceMessages(false), null, 2)}\n`;
}

module.exports = { source, OUT };

if (require.main === module) {
  fs.writeFileSync(OUT, source());
  console.log(`Wrote ${path.relative(process.cwd(), OUT)}`);
}
