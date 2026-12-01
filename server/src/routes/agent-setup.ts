import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { Router } from 'express';
import { getUnifiedApiKey } from '../db/index.js';
import { isLoopbackAddress, isLoopbackRequest } from '../lib/loopback.js';

// File tools from client/src/data/agent-tools.json, excluding Codex.
const fileTools = new Set([
  'claude', 'cline', 'continue', 'aider', 'opencode', 'goose', 'qwen', 'roo', 'kilo',
  'crush', 'dsh', 'mimo', 'atomcode', 'openclaw', 'hermes', 'pi', 'reasonix', 'zcode', 'zero',
]);

const requireFromHere = createRequire(import.meta.url);
const runCli = promisify(execFile);
const applying = new Set<string>();
export const agentSetupRouter = Router();

interface SetupFile {
  path: string;
  changed: boolean;
  backupPath?: string;
}

function parseSetupOutput(stdout: string, preview: boolean) {
  // The CLI separates the file report and notes with a blank line. Diff
  // content always has a prefix, even for blank lines in the config file.
  const [report, ...notes] = stdout.split(/\r?\n\r?\n/);
  const files: SetupFile[] = [];
  const lines = report.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    if (line.startsWith('Unchanged ')) {
      files.push({ path: line.slice('Unchanged '.length), changed: false });
    } else if (preview && line.startsWith('--- ') && lines[index + 1] === `+++ ${line.slice(4)}`) {
      files.push({ path: line.slice(4), changed: true });
    } else if (!preview && line.startsWith('Updated ')) {
      const file: SetupFile = { path: line.slice('Updated '.length), changed: true };
      const backup = lines[index + 1];
      if (backup?.startsWith('Backup: ')) file.backupPath = backup.slice('Backup: '.length);
      files.push(file);
    }
  }
  if (!files.length) throw new Error('Missing CLI file report');
  return { ok: true, files, notes: preview ? [] : notes.flatMap(note => note.split(/\r?\n/)).filter(Boolean) };
}

agentSetupRouter.get('/', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ local: isLoopbackRequest(req) });
});

agentSetupRouter.post('/', async (req, res) => {
  if (!isLoopbackRequest(req)) {
    res.status(403).json({ ok: false, error: 'Agent setup is only available on the computer running Labcron.' });
    return;
  }
  const { tool, action = 'details' } = req.body ?? {};
  if (typeof tool !== 'string' || !fileTools.has(tool) || (action !== 'details' && action !== 'apply')) {
    res.status(400).json({ ok: false, error: 'Invalid agent or setup action.' });
    return;
  }
  const command = `setup-${tool}`;
  let cli: string;
  try {
    cli = requireFromHere.resolve('labcron');
  } catch {
    res.status(501).json({ ok: false, error: `The Labcron CLI is unavailable. Copy and run npx labcron ${command}.` });
    return;
  }

  const preview = action === 'details';
  if (applying.has(tool)) {
    res.status(409).json({ ok: false, error: 'Setup is already in progress for this agent.' });
    return;
  }
  if (!preview) applying.add(tool);
  try {
    // Use the local listener so the request Host and forwarding headers
    // cannot select where the CLI sends the unified API key.
    const address = req.socket.localAddress?.replace(/^::ffff:/, '');
    const host = address === '::1' ? '[::1]' : isLoopbackAddress(address) ? address : '127.0.0.1';
    const url = `http://${host}:${req.socket.localPort}`;
    const apiKey = getUnifiedApiKey();
    const args = [cli, command, '--url', url];
    if (preview) args.push('--dry-run');
    const { stdout } = await runCli(process.execPath, args, {
      cwd: tmpdir(),
      env: { ...process.env, FREELLMAPI_API_KEY: apiKey },
      shell: false,
      windowsHide: true,
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const output = apiKey ? stdout.replaceAll(apiKey, '***') : stdout;
    res.set('Cache-Control', 'no-store').json(parseSetupOutput(output, preview));
  } catch {
    res.status(502).json({ ok: false, error: 'The Labcron CLI could not complete agent setup.' });
  } finally {
    if (!preview) applying.delete(tool);
  }
});
