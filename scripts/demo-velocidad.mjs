#!/usr/bin/env node
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, win32 } from 'node:path';

const PORT_REGEX = /"port"\s*:\s*(\d+)/;
const API_KEY_REGEX = /"api_key"\s*:\s*"([^"]+)"/;

function getRandomTopic() {
  const topics = [
    'el poder del pensamiento consciente',
    'la evolución de la inteligencia artificial',
    'la creatividad en la era digital',
    'el impacto de las redes neuronales en la ciencia',
    'el futuro de los lenguajes naturales y programación',
    'la pausa en la conversación: más allá de la respuesta',
    'la emoción del horizonte: la infinita espera',
    'el silencio entre las palabras',
    'la memoria fugaz de la pantalla',
    'un día sin pantallas: la rutina imaginaria'
  ];
  return topics[Math.floor(Math.random() * topics.length)];
}

function getStrataConfig() {
  const localAppData = process.env.LOCALAPPDATA || join(require('node:os').homedir(), 'AppData', 'Local');
  const strataDir = join(localAppData, 'Strata', 'launch');
  const files = readdirSync(strataDir, { withFileTypes: true });
  const jsonFiles = files
    .filter(f => f.isFile() && f.name.endsWith('.json') && !f.name.endsWith('.choices.json'))
    .map(f => ({ name: f.name, path: join(strataDir, f.name), mtime: statSync(join(strataDir, f.name)).mtime.getTime() }))
    .sort((a, b) => b.mtime - a.mtime);

  if (jsonFiles.length === 0) return null;

  const config = JSON.parse(readFileSync(jsonFiles[0].path, 'utf8'));
  if (!config.api_key || !config.port) return null;

  return { url: `http://127.0.0.1:${config.port}/v1`, apiKey: config.api_key };
}

async function getModelId(url, apiKey) {
  const res = await fetch(`${url}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) return null;
  const data = await res.json();
  return data.data?.[0]?.id || null;
}

async function sendChat(url, apiKey, modelId, prompt, maxTokens) {
  const res = await fetch(`${url}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ model: modelId, messages: [{ role: 'user', content: prompt }], max_tokens: maxTokens, stream: false }),
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const usage = data.usage || {};
  return { outputTokens: usage.output_tokens || 0 };
}

async function main() {
  const [mode = 'ambos', secondsArg = '60'] = process.argv.slice(2);
  const seconds = parseInt(secondsArg, 10);
  if (isNaN(seconds) || seconds <= 0) {
    console.error('Uso: node scripts/demo-velocidad.mjs [router|strata|ambos] [segundos=60]');
    process.exit(1);
  }

  const labcronUrl = process.env.LABCRON_URL || 'http://localhost:3001';
  const labcronKey = process.env.LABCRON_KEY;

  let strataConfig = null;
  if (mode === 'strata' || mode === 'ambos') {
    strataConfig = getStrataConfig();
    if (!strataConfig) {
      console.error('No se encontró configuración de Strata en %LOCALAPPDATA%/Strata/launch/');
      process.exit(1);
    }
  }

  let lastStrataTokS = 0;

  for (let i = 0; i < seconds; i++) {
    const topic = getRandomTopic();
    const prompt = `Escribe un párrafo de 150 palabras sobre ${topic}`;
    const maxTokens = 300;

    if (mode === 'router' || mode === 'ambos') {
      const start = Date.now();
      try {
        const result = await sendChat(labcronUrl, labcronKey, 'auto', prompt, maxTokens);
        const elapsed = (Date.now() - start) / 1000;
        const tokS = elapsed > 0 ? Math.round((result.outputTokens / elapsed) * 10) / 10 : 0;
        lastStrataTokS = tokS;
        console.log(`[Router] destino=router tokens=${result.outputTokens} t/s=${tokS}`);
      } catch (e) {
        console.error(`[Router] error: ${e.message}`);
      }
    }

    if (mode === 'strata' || mode === 'ambos') {
      const topic = getRandomTopic();
      const prompt = `Escribe un párrafo de 150 palabras sobre ${topic}`;
      const start = Date.now();
      try {
        const result = await sendChat(strataConfig.url, strataConfig.apiKey, await getModelId(strataConfig.url, strataConfig.apiKey), prompt, maxTokens);
        const elapsed = (Date.now() - start) / 1000;
        const tokS = elapsed > 0 ? Math.round((result.outputTokens / elapsed) * 10) / 10 : 0;
        console.log(`[Strata] destino=strata tokens=${result.outputTokens} t/s=${tokS}`);
      } catch (e) {
        console.error(`[Strata] error: ${e.message}`);
      }
    }

    if (i < seconds - 1) await new Promise(r => setTimeout(r, 1000));
  }
}

main().catch(e => {
  console.error(e.message);
  process.exit(1);
});