import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localesDir = path.resolve(__dirname, '../client/src/i18n/locales');

const updates = {
  'en': {
    'claudeMissing': 'Use the "Connect Claude" button to set up the status line and see your limits. Then send a message in Claude Code (new session) and click Refresh.',
    'claudeConnectedNoData': 'Connected. Send a message in Claude Code (in a new session) and click Refresh.',
    'connectClaude': 'Connect Claude',
    'connectedOk': 'Claude connected.',
    'connectError': 'Could not connect Claude.',
    'connectedOther': 'You already have your own status line; it was not changed.',
    'claudeHasOtherStatusLine': 'You already have your own status line in Claude. Add Labcron’s command manually if you want to see limits:',
  }
};

for (const f of fs.readdirSync(localesDir)) {
  if (!f.endsWith('.json')) continue;
  const file = path.join(localesDir, f);
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!json.orquestador) continue;
  const isEn = f === 'en.json';
  if (isEn && updates.en) {
    Object.assign(json.orquestador, updates.en);
  } else {
    // Non-en: use English as fallback text
    json.orquestador.claudeMissing = updates.en.claudeMissing;
    json.orquestador.claudeConnectedNoData = updates.en.claudeConnectedNoData;
    json.orquestador.connectClaude = updates.en.connectClaude;
    json.orquestador.connectedOk = updates.en.connectedOk;
    json.orquestador.connectError = updates.en.connectError;
    json.orquestador.connectedOther = updates.en.connectedOther;
    json.orquestador.claudeHasOtherStatusLine = updates.en.claudeHasOtherStatusLine;
  }
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n', 'utf8');
  console.log('updated', f);
}
