import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { Express } from 'express';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUpdateRouter } from '../../routes/update.js';

const LOCAL_SHA = '0123456789abcdef0123456789abcdef01234567';
const REMOTE_SHA = '89abcdef0123456789abcdef0123456789abcdef';
const NOW = Date.parse('2026-07-28T14:00:00.000Z');
const VERSION = '0.6.8';

function httpGet(app: Express, path: string): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') return reject(new Error('No test server address'));
      const req = http.request(
        { hostname: '127.0.0.1', port: address.port, path, method: 'GET' },
        (res) => {
          let data = '';
          res.on('data', chunk => { data += chunk; });
          res.on('end', () => {
            server.close();
            resolve({ status: res.statusCode!, body: JSON.parse(data) });
          });
        },
      );
      req.on('error', (error) => { server.close(); reject(error); });
      req.end();
    });
  });
}

function httpPost(app: Express, path: string): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') return reject(new Error('No test server address'));
      const req = http.request({ hostname: '127.0.0.1', port: address.port, path, method: 'POST' }, (res) => {
        let data = '';
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => {
          server.close();
          resolve({ status: res.statusCode!, body: JSON.parse(data) });
        });
      });
      req.on('error', (error) => { server.close(); reject(error); });
      req.end();
    });
  });
}

function response(body: unknown, status = 200): Response {
  return new Response(body === undefined ? undefined : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function atomResponse(commits: Array<{ sha: string; message: string; date?: string }>, status = 200): Response {
  const entries = commits.map(commit => `
  <entry>
    <id>tag:github.com,2008:Grit::Commit/${commit.sha}</id>
    <title>${commit.message}</title>
    ${commit.date ? `<updated>${commit.date}</updated>` : ''}
  </entry>`).join('');
  return new Response(`<?xml version="1.0"?><feed>${entries}</feed>`, {
    status,
    headers: { 'Content-Type': 'application/atom+xml' },
  });
}

function compareBody(status: 'identical' | 'ahead' | 'behind' | 'diverged', message = 'remote commit') {
  const commit = {
    sha: status === 'identical' ? LOCAL_SHA : REMOTE_SHA,
    commit: {
      message,
      committer: { date: '2026-07-28T10:00:00Z' },
    },
  };
  return {
    status,
    commits: status === 'identical' || status === 'behind' ? [] : [commit],
    base_commit: commit,
    merge_base_commit: commit,
  };
}

function createTestApp(
  overrides: Parameters<typeof createUpdateRouter>[0] = {},
  network: { remoteAddress?: string; realDiscovery?: boolean } = {},
) {
  const app = express();
  if (network.remoteAddress) {
    app.use((req, _res, next) => {
      Object.defineProperty(req.socket, 'remoteAddress', { value: network.remoteAddress, configurable: true });
      next();
    });
  }
  const fetchMock = overrides.fetch ?? vi.fn(async () => response(compareBody('identical')));
  const execMock = overrides.execFile ?? vi.fn(async () => ({ stdout: `${LOCAL_SHA}\n` }));
  const logger = overrides.logger ?? { error: vi.fn(), log: vi.fn() };
  const spawnMock = overrides.spawn ?? vi.fn(() => ({ unref: vi.fn() }));
  app.use('/api/update', createUpdateRouter({
    env: {},
    cwd: '/worktree/server',
    now: () => NOW,
    version: () => VERSION,
    findLabcronScript: network.realDiscovery ? undefined : () => null,
    findBash: network.realDiscovery ? undefined : () => null,
    ...overrides,
    fetch: fetchMock,
    execFile: execMock,
    logger,
    spawn: spawnMock,
  }));
  return { app, fetchMock, execMock, logger, spawnMock };
}

describe('Update API', () => {
  describe('GET /api/update/check', () => {
    it.each([
      ['identical', 'current'],
      ['ahead', 'available'],
      ['behind', 'ahead'],
      ['diverged', 'diverged'],
    ] as const)('maps GitHub %s to %s', async (githubStatus, expectedStatus) => {
      const fetchMock = vi.fn(async () => response(compareBody(githubStatus)));
      const { app } = createTestApp({ fetch: fetchMock });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(200);
      expect(result.body).toMatchObject({
        status: expectedStatus,
        installation: 'source',
        localSha: LOCAL_SHA.slice(0, 7),
        remoteSha: (githubStatus === 'identical' ? LOCAL_SHA : REMOTE_SHA).slice(0, 7),
        remoteMessage: 'remote commit',
        remoteDate: '2026-07-28T10:00:00Z',
        checkedAt: '2026-07-28T14:00:00.000Z',
      });
      expect(fetchMock).toHaveBeenCalledWith(
        `https://api.github.com/repos/Labcron-x/labcron-llmapi/compare/${LOCAL_SHA}...main`,
        expect.any(Object),
      );
    });

    it('uses the configured repository override, trimming whitespace', async () => {
      const fetchMock = vi.fn(async () => response(compareBody('identical')));
      const { app } = createTestApp({
        env: { LABCRON_UPDATE_REPOSITORY: '  Otro-org/otro-repo  ' },
        fetch: fetchMock,
      });

      await httpGet(app, '/api/update/check');

      expect(fetchMock).toHaveBeenCalledWith(
        `https://api.github.com/repos/Otro-org/otro-repo/compare/${LOCAL_SHA}...main`,
        expect.any(Object),
      );
    });

    it('prefers a validated packaged-build identity and truncates commit messages', async () => {
      const longMessage = 'x'.repeat(250);
      const fetchMock = vi.fn(async (url: string | URL | RequestInfo) => (String(url).includes('/releases/latest')
        ? response({ tag_name: 'v0.12.0', html_url: 'https://github.com/Labcron-x/labcron-llmapi/releases/tag/v0.12.0' })
        : response(compareBody('ahead', longMessage))));
      const execMock = vi.fn(async () => ({ stdout: `${REMOTE_SHA}\n` }));
      const { app } = createTestApp({
        env: {
          FREELLMAPI_COMMIT_SHA: LOCAL_SHA.toUpperCase(),
          FREELLMAPI_INSTALL_METHOD: 'docker',
        },
        fetch: fetchMock,
        execFile: execMock,
      });

      const result = await httpGet(app, '/api/update/check');

      expect(result.body.installation).toBe('docker');
      expect(result.body.remoteMessage).toHaveLength(200);
      expect(execMock).not.toHaveBeenCalled();
    });

    it('uses an explicitly configured update-check token for authenticated rate limits', async () => {
      const fetchMock = vi.fn(async () => response(compareBody('identical')));
      const { app } = createTestApp({
        env: { FREELLMAPI_UPDATE_GITHUB_TOKEN: 'test-token' },
        fetch: fetchMock,
      });

      await httpGet(app, '/api/update/check');

      expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
      }));
    });

    it('does not borrow an ambient GitHub token', async () => {
      const fetchMock = vi.fn(async () => response(compareBody('identical')));
      const { app } = createTestApp({
        env: { GITHUB_TOKEN: 'ambient-token' },
        fetch: fetchMock,
      });

      await httpGet(app, '/api/update/check');

      const request = fetchMock.mock.calls[0][1];
      expect(request?.headers).not.toHaveProperty('Authorization');
    });

    // Both install a published release — an installer or the :latest image —
    // so both compare against the newest tag; untagged main commits have
    // nothing to install.
    describe.each(['desktop', 'docker'] as const)('%s installs', (installation) => {
      it('compares against the latest release tag, not main', async () => {
        const fetchMock = vi.fn(async (url: string | URL | RequestInfo) => {
          if (String(url).includes('/releases/latest')) {
            return response({
              tag_name: 'v0.11.0',
              html_url: 'https://github.com/Labcron-x/labcron-llmapi/releases/tag/v0.11.0',
            });
          }
          return response(compareBody('identical'));
        });
        const { app } = createTestApp({
          env: { FREELLMAPI_INSTALL_METHOD: installation, FREELLMAPI_COMMIT_SHA: LOCAL_SHA },
          fetch: fetchMock,
        });

        const result = await httpGet(app, '/api/update/check');

        expect(result.body).toMatchObject({ status: 'current', installation });
        expect(fetchMock).toHaveBeenCalledWith(
          `https://api.github.com/repos/Labcron-x/labcron-llmapi/compare/${LOCAL_SHA}...v0.11.0`,
          expect.any(Object),
        );
        // 'identical' against the tag: no update offered for untagged main commits.
        expect(result.body.remoteSha).toBe(LOCAL_SHA.slice(0, 7));
      });

      it('reports an update when the install trails the latest tag', async () => {
        const fetchMock = vi.fn(async (url: string | URL | RequestInfo) => {
          if (String(url).includes('/releases/latest')) {
            return response({
              tag_name: 'v0.12.0',
              html_url: 'https://github.com/Labcron-x/labcron-llmapi/releases/tag/v0.12.0',
            });
          }
          return response(compareBody('ahead'));
        });
        const { app } = createTestApp({
          env: { FREELLMAPI_INSTALL_METHOD: installation, FREELLMAPI_COMMIT_SHA: LOCAL_SHA },
          fetch: fetchMock,
        });

        const result = await httpGet(app, '/api/update/check');

        expect(result.body).toMatchObject({ status: 'available', installation });
      });

      it('reports unknown when no release tag can be resolved', async () => {
        const fetchMock = vi.fn(async (url: string | URL | RequestInfo) => {
          if (String(url).includes('/releases/latest')) return response({ message: 'no releases' }, 404);
          return response(compareBody('ahead'));
        });
        const { app } = createTestApp({
          env: { FREELLMAPI_INSTALL_METHOD: installation, FREELLMAPI_COMMIT_SHA: LOCAL_SHA },
          fetch: fetchMock,
        });

        const result = await httpGet(app, '/api/update/check');

        expect(result.body).toMatchObject({ status: 'unknown', installation });
        // Without a tag to compare against, main must not be dialed at all.
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      it('never falls back to the main-branch Atom feed', async () => {
        const fetchMock = vi.fn(async (url: string | URL | RequestInfo) => {
          if (String(url).includes('/releases/latest')) {
            return response({
              tag_name: 'v0.11.0',
              html_url: 'https://github.com/Labcron-x/labcron-llmapi/releases/tag/v0.11.0',
            });
          }
          return response({ message: 'rate limited' }, 403);
        });
        const { app } = createTestApp({
          env: { FREELLMAPI_INSTALL_METHOD: installation, FREELLMAPI_COMMIT_SHA: LOCAL_SHA },
          fetch: fetchMock,
        });

        const result = await httpGet(app, '/api/update/check');

        // The Atom feed only tracks main; falling back to it would re-offer
        // untagged commits, so the request must surface as an upstream error.
        expect(result.status).toBe(502);
        expect(fetchMock).toHaveBeenCalledTimes(2);
      });
    });

    it('reports disabled without resolving Git identity or making a network request', async () => {
      const fetchMock = vi.fn();
      const execMock = vi.fn(async () => ({ stdout: `${LOCAL_SHA}\n` }));
      const { app, logger } = createTestApp({
        env: { FREELLMAPI_UPDATE_CHECK: ' OFF ' },
        fetch: fetchMock,
        execFile: execMock,
      });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(200);
      expect(result.body).toEqual({
        status: 'disabled',
        installation: 'unknown',
        localSha: null,
        checkedAt: '2026-07-28T14:00:00.000Z',
        version: null,
      });
      expect(execMock).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(logger.error).not.toHaveBeenCalled();
    });

    it('falls back to the public Atom feed when the anonymous API limit is exhausted', async () => {
      const newestSha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
      const middleSha = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(response({ message: 'API rate limit exceeded' }, 403))
        .mockResolvedValueOnce(atomResponse([
          { sha: newestSha, message: 'Newest &amp; safest', date: '2026-07-28T13:00:00Z' },
          { sha: middleSha, message: 'Middle commit', date: '2026-07-28T12:00:00Z' },
          { sha: LOCAL_SHA, message: 'Installed commit', date: '2026-07-28T11:00:00Z' },
        ]));
      const { app } = createTestApp({ fetch: fetchMock });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(200);
      expect(result.body).toMatchObject({
        status: 'available',
        remoteSha: newestSha.slice(0, 7),
        remoteMessage: 'Newest & safest',
        remoteDate: '2026-07-28T13:00:00Z',
        changes: [
          { sha: newestSha.slice(0, 7), message: 'Newest & safest', date: '2026-07-28T13:00:00Z' },
          { sha: middleSha.slice(0, 7), message: 'Middle commit', date: '2026-07-28T12:00:00Z' },
        ],
      });
      expect(fetchMock).toHaveBeenNthCalledWith(
        2,
        'https://github.com/Labcron-x/labcron-llmapi/commits/main.atom',
        expect.any(Object),
      );
    });

    it('survives out-of-range numeric XML entities in Atom titles', async () => {
      // String.fromCodePoint throws RangeError on code points beyond
      // 0x10FFFF; the old decoder let a remote <title> like "&#1114112;" crash
      // the entire update check. It must degrade to leaving the entity as
      // literal text instead.
      const newestSha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(response({ message: 'API rate limit exceeded' }, 403))
        .mockResolvedValueOnce(atomResponse([
          { sha: newestSha, message: 'Fix &#1114112; and &#x110000; and &#xD800; but keep &#65;', date: '2026-07-28T13:00:00Z' },
          { sha: LOCAL_SHA, message: 'Installed commit', date: '2026-07-28T11:00:00Z' },
        ]));
      const { app } = createTestApp({ fetch: fetchMock });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(200);
      expect(result.body).toMatchObject({
        status: 'available',
        remoteMessage: 'Fix &#1114112; and &#x110000; and &#xD800; but keep A',
      });
    });

    it('uses the Atom fallback to recognize the current build', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(response(undefined, 401))
        .mockResolvedValueOnce(atomResponse([
          { sha: LOCAL_SHA, message: 'Current commit', date: '2026-07-28T13:00:00Z' },
        ]));
      const { app } = createTestApp({ fetch: fetchMock });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(200);
      expect(result.body.status).toBe('current');
      expect(result.body.changes).toBeUndefined();
    });

    it('returns at most eight changes in newest-first order with optional dates', async () => {
      const commits = Array.from({ length: 10 }, (_, index) => {
        const number = index + 1;
        return {
          sha: number.toString(16).padStart(40, '0'),
          commit: {
            message: `subject ${number}\nignored body`,
            ...(number === 9 ? {} : { committer: { date: `2026-07-${number.toString().padStart(2, '0')}T10:00:00Z` } }),
          },
        };
      });
      const fetchMock = vi.fn(async () => response({
        ...compareBody('ahead'),
        commits,
      }));
      const { app } = createTestApp({ fetch: fetchMock });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(200);
      expect(result.body.changes).toHaveLength(8);
      expect(result.body.changes.map((change: { message: string }) => change.message)).toEqual([
        'subject 10',
        'subject 9',
        'subject 8',
        'subject 7',
        'subject 6',
        'subject 5',
        'subject 4',
        'subject 3',
      ]);
      expect(result.body.changes[0]).toEqual({
        sha: commits[9].sha.slice(0, 7),
        message: 'subject 10',
        date: '2026-07-10T10:00:00Z',
      });
      expect(result.body.changes[1]).toEqual({
        sha: commits[8].sha.slice(0, 7),
        message: 'subject 9',
      });
    });

    it('caps change subjects at 160 characters', async () => {
      const fetchMock = vi.fn(async () => response(compareBody(
        'ahead',
        `${'x'.repeat(200)}\nignored body`,
      )));
      const { app } = createTestApp({ fetch: fetchMock });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(200);
      expect(result.body.changes).toEqual([{
        sha: REMOTE_SHA.slice(0, 7),
        message: 'x'.repeat(160),
        date: '2026-07-28T10:00:00Z',
      }]);
    });

    it('rejects malformed commits selected for the changelog', async () => {
      const validCommit = compareBody('ahead').commits[0];
      const fetchMock = vi.fn(async () => response({
        ...compareBody('ahead'),
        commits: [
          { sha: LOCAL_SHA, commit: { message: 42 } },
          validCommit,
        ],
      }));
      const logger = { error: vi.fn() };
      const { app } = createTestApp({ fetch: fetchMock, logger });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(502);
      expect(result.body).toEqual({
        error: { message: 'Unable to check for updates', type: 'upstream_error' },
      });
      expect(logger.error).toHaveBeenCalledOnce();
    });

    it('resolves Git identity lazily from the current working directory', async () => {
      const execMock = vi.fn(async () => ({ stdout: `${LOCAL_SHA}\n` }));
      const { app } = createTestApp({
        env: { FREELLMAPI_COMMIT_SHA: 'invalid' },
        execFile: execMock,
      });
      expect(execMock).not.toHaveBeenCalled();

      await httpGet(app, '/api/update/status');

      expect(execMock).toHaveBeenCalledWith('git', ['rev-parse', 'HEAD'], {
        cwd: '/worktree/server',
        encoding: 'utf8',
        timeout: 5_000,
      });
    });

    it('returns unknown for an unrecognized commit without parsing the 404 body', async () => {
      const fetchMock = vi.fn(async () => response({ private: 'upstream detail' }, 404));
      const { app } = createTestApp({ fetch: fetchMock });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(200);
      expect(result.body).toEqual({
        status: 'unknown',
        installation: 'source',
        localSha: LOCAL_SHA.slice(0, 7),
        checkedAt: '2026-07-28T14:00:00.000Z',
        version: VERSION,
      });
    });

    it('returns unsupported without a network request when no identity is available', async () => {
      const fetchMock = vi.fn();
      const execMock = vi.fn(async () => { throw new Error('not a repository'); });
      const { app } = createTestApp({ fetch: fetchMock, execFile: execMock });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(200);
      expect(result.body).toEqual({
        status: 'unsupported',
        installation: 'unknown',
        localSha: null,
        checkedAt: '2026-07-28T14:00:00.000Z',
        version: VERSION,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('preserves the install method for a self-built Docker image without Git metadata', async () => {
      const fetchMock = vi.fn();
      const execMock = vi.fn(async () => ({ stdout: `${LOCAL_SHA}\n` }));
      const { app } = createTestApp({
        env: { FREELLMAPI_INSTALL_METHOD: 'docker' },
        fetch: fetchMock,
        execFile: execMock,
      });

      const result = await httpGet(app, '/api/update/check');

      expect(result.body).toMatchObject({
        status: 'unsupported',
        installation: 'docker',
        localSha: null,
      });
      expect(execMock).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
      ['network failure', vi.fn(async () => { throw new Error('secret network detail'); })],
      ['non-2xx response', vi.fn(async () => response({ message: 'upstream detail' }, 500))],
      ['malformed response', vi.fn(async () => response({ status: 'ahead', commits: [{ sha: 'not-a-sha' }] }))],
    ])('returns a stable 502 for %s and logs details', async (_name, fetchMock) => {
      const logger = { error: vi.fn() };
      const { app } = createTestApp({ fetch: fetchMock, logger });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(502);
      expect(result.body).toEqual({
        error: { message: 'Unable to check for updates', type: 'upstream_error' },
      });
      expect(JSON.stringify(result.body)).not.toMatch(/secret|upstream detail|not-a-sha/);
      expect(logger.error).toHaveBeenCalledOnce();
    });

    it('caches successful semantic results for five minutes, and failures only briefly', async () => {
      let currentTime = NOW;
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(response(compareBody('ahead')))
        .mockRejectedValueOnce(new Error('temporary failure'))
        .mockResolvedValueOnce(response(compareBody('identical')));
      const { app } = createTestApp({ fetch: fetchMock, now: () => currentTime });

      expect((await httpGet(app, '/api/update/check')).body.status).toBe('available');
      currentTime += 299_999;
      expect((await httpGet(app, '/api/update/check')).body.status).toBe('available');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      currentTime += 1;
      expect((await httpGet(app, '/api/update/check')).status).toBe(502);
      // A failure is never cached as a result, only suppressed for its short
      // negative TTL — so the retry happens, just not on the very next click.
      currentTime += 45_000;
      expect((await httpGet(app, '/api/update/check')).body.status).toBe('current');
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('coalesces concurrent in-flight checks', async () => {
      let resolveFetch!: (value: Response) => void;
      const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve; }));
      const { app } = createTestApp({ fetch: fetchMock });

      const first = httpGet(app, '/api/update/check');
      const second = httpGet(app, '/api/update/check');
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
      resolveFetch(response(compareBody('ahead')));

      expect((await first).body.status).toBe('available');
      expect((await second).body.status).toBe('available');
      expect(fetchMock).toHaveBeenCalledOnce();
    });
  });

  describe('GET /api/update/status', () => {
    it('reports disabled without resolving Git identity or making a network request', async () => {
      const fetchMock = vi.fn();
      const execMock = vi.fn(async () => ({ stdout: `${LOCAL_SHA}\n` }));
      const { app } = createTestApp({
        env: { FREELLMAPI_UPDATE_CHECK: 'off' },
        fetch: fetchMock,
        execFile: execMock,
      });

      expect((await httpGet(app, '/api/update/status')).body).toEqual({
        status: 'disabled',
        installation: 'unknown',
        localSha: null,
        lastChecked: null,
        version: null,
      });
      expect(execMock).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns idle before a supported installation has checked', async () => {
      const { app } = createTestApp();

      expect((await httpGet(app, '/api/update/status')).body).toEqual({
        status: 'idle',
        installation: 'source',
        localSha: LOCAL_SHA.slice(0, 7),
        lastChecked: null,
        version: VERSION,
      });
    });

    it('returns unsupported for an unknown installation', async () => {
      const { app } = createTestApp({ execFile: vi.fn(async () => ({ stdout: 'invalid' })) });

      expect((await httpGet(app, '/api/update/status')).body).toEqual({
        status: 'unsupported',
        installation: 'unknown',
        localSha: null,
        lastChecked: null,
        version: VERSION,
      });
    });

    it('returns the cached semantic state and last checked time without fetching', async () => {
      const fetchMock = vi.fn(async () => response(compareBody('diverged')));
      const { app } = createTestApp({ fetch: fetchMock });
      await httpGet(app, '/api/update/check');

      expect((await httpGet(app, '/api/update/status')).body).toEqual({
        status: 'diverged',
        installation: 'source',
        localSha: LOCAL_SHA.slice(0, 7),
        lastChecked: '2026-07-28T14:00:00.000Z',
        version: VERSION,
      });
      expect(fetchMock).toHaveBeenCalledOnce();
    });
  });

  describe('release version', () => {
    it('serves the release version alongside the commit comparison', async () => {
      const { app } = createTestApp();

      const check = await httpGet(app, '/api/update/check');
      const status = await httpGet(app, '/api/update/status');

      expect(check.body.version).toBe(VERSION);
      expect(status.body.version).toBe(VERSION);
    });

    it('reports a null version rather than a number that is not the release', async () => {
      const { app } = createTestApp({ version: () => null });

      expect((await httpGet(app, '/api/update/check')).body.version).toBeNull();
      expect((await httpGet(app, '/api/update/status')).body.version).toBeNull();
    });
  });

  describe('failure caching', () => {
    it('does not re-dial GitHub for every click while a failure is fresh', async () => {
      const fetchMock = vi.fn(async () => { throw new Error('unreachable'); });
      const { app, logger } = createTestApp({ fetch: fetchMock });

      const first = await httpGet(app, '/api/update/check');
      const second = await httpGet(app, '/api/update/check');

      expect(first.status).toBe(502);
      expect(second.status).toBe(502);
      // The second click is answered from the negative cache: one attempt total.
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(logger.error).toHaveBeenCalledOnce();
    });

    it('retries once the negative TTL has elapsed', async () => {
      const fetchMock = vi.fn()
        .mockRejectedValueOnce(new Error('unreachable'))
        .mockResolvedValueOnce(response(compareBody('identical')));
      let clock = NOW;
      const { app } = createTestApp({ fetch: fetchMock, now: () => clock });

      expect((await httpGet(app, '/api/update/check')).status).toBe(502);
      clock = NOW + 46_000;
      const retry = await httpGet(app, '/api/update/check');

      expect(retry.status).toBe(200);
      expect(retry.body.status).toBe('current');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('serves a successful result from cache and clears the failure state', async () => {
      const fetchMock = vi.fn()
        .mockRejectedValueOnce(new Error('unreachable'))
        .mockResolvedValueOnce(response(compareBody('ahead')));
      let clock = NOW;
      const { app } = createTestApp({ fetch: fetchMock, now: () => clock });

      await httpGet(app, '/api/update/check');
      clock = NOW + 46_000;
      await httpGet(app, '/api/update/check');
      const cached = await httpGet(app, '/api/update/check');

      expect(cached.status).toBe(200);
      expect(cached.body.status).toBe('available');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('Atom feed ceiling', () => {
    it('refuses an oversized feed on the declared length, before reading it', async () => {
      const oversized = new Response('<feed/>', {
        status: 200,
        headers: { 'Content-Type': 'application/atom+xml', 'Content-Length': String(2_000_000) },
      });
      const textSpy = vi.spyOn(oversized, 'text');
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(response({ message: 'API rate limit exceeded' }, 403))
        .mockResolvedValueOnce(oversized);
      const { app } = createTestApp({ fetch: fetchMock });

      const result = await httpGet(app, '/api/update/check');

      expect(result.status).toBe(502);
      expect(textSpy).not.toHaveBeenCalled();
    });

    it('refuses a feed that exceeds the ceiling mid-stream', async () => {
      const body = `<?xml version="1.0"?><feed>${'<!-- padding -->'.repeat(70_000)}</feed>`;
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(response({ message: 'API rate limit exceeded' }, 403))
        .mockResolvedValueOnce(new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'application/atom+xml' },
        }));
      const { app } = createTestApp({ fetch: fetchMock });

      expect((await httpGet(app, '/api/update/check')).status).toBe(502);
    });
  });

  describe('POST /api/update/apply (Docker self-update)', () => {
    const sidecar = {
      FREELLMAPI_INSTALL_METHOD: 'docker',
      FREELLMAPI_COMMIT_SHA: LOCAL_SHA,
      FREELLMAPI_SELF_UPDATE_URL: 'http://watchtower:8080/',
      FREELLMAPI_SELF_UPDATE_TOKEN: 'wt-token',
    };

    it.each([
      ['a source install', { FREELLMAPI_SELF_UPDATE_URL: 'http://watchtower:8080', FREELLMAPI_SELF_UPDATE_TOKEN: 'wt-token' }],
      ['a container without the sidecar', { FREELLMAPI_INSTALL_METHOD: 'docker', FREELLMAPI_COMMIT_SHA: LOCAL_SHA }],
      ['a container with a URL but no token', { FREELLMAPI_INSTALL_METHOD: 'docker', FREELLMAPI_SELF_UPDATE_URL: 'http://watchtower:8080' }],
    ])('refuses %s without calling anything', async (_label, env) => {
      const fetchMock = vi.fn(async () => response({}, 202));
      const { app } = createTestApp({ env, fetch: fetchMock });

      const result = await httpPost(app, '/api/update/apply');

      expect(result.status).toBe(409);
      expect(result.body.error.type).toBe('not_configured');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('asks the sidecar for an async update with its token', async () => {
      const fetchMock = vi.fn(async () => new Response(null, { status: 202 }));
      const { app } = createTestApp({ env: sidecar, fetch: fetchMock });

      const result = await httpPost(app, '/api/update/apply');

      expect(result).toEqual({ status: 202, body: { started: true } });
      expect(fetchMock).toHaveBeenCalledWith('http://watchtower:8080/v1/update?async=true', expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer wt-token' },
      }));
    });

    it('reports a sidecar that refuses the request', async () => {
      const fetchMock = vi.fn(async () => response({ error: 'unauthorized' }, 401));
      const { app, logger } = createTestApp({ env: sidecar, fetch: fetchMock });

      const result = await httpPost(app, '/api/update/apply');

      expect(result.status).toBe(502);
      expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('HTTP 401'));
    });

    it('tells the dashboard the install can update itself', async () => {
      const { app } = createTestApp({ env: sidecar });
      expect((await httpGet(app, '/api/update/status')).body.selfUpdate).toBe(true);

      const { app: plain } = createTestApp({ env: { FREELLMAPI_INSTALL_METHOD: 'docker', FREELLMAPI_COMMIT_SHA: LOCAL_SHA } });
      expect((await httpGet(plain, '/api/update/status')).body).not.toHaveProperty('selfUpdate');
    });
  });

  describe('source self-update capability', () => {
    const script = '/home/labcron/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh';
    const bash = 'C:\\Program Files\\Git\\bin\\bash.exe';

    it('advertises selfUpdate on /status and /check when script and bash are found', async () => {
      const { app } = createTestApp({ findLabcronScript: () => script, findBash: () => bash });

      expect((await httpGet(app, '/api/update/status')).body.selfUpdate).toBe(true);
      expect((await httpGet(app, '/api/update/check')).body.selfUpdate).toBe(true);
    });

    it('does not advertise selfUpdate without bash', async () => {
      const { app } = createTestApp({ findLabcronScript: () => script, findBash: () => null });

      expect((await httpGet(app, '/api/update/status')).body).not.toHaveProperty('selfUpdate');
      expect((await httpGet(app, '/api/update/check')).body).not.toHaveProperty('selfUpdate');
    });
  });

  describe('Git Bash discovery', () => {
    const script = '/home/labcron/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh';

    it.each([
      ['Program Files', { ProgramFiles: 'C:\\Program Files' }, 'C:\\Program Files\\Git\\bin\\bash.exe'],
      ['Program Files (x86)', { 'ProgramFiles(x86)': 'C:\\Program Files (x86)' }, 'C:\\Program Files (x86)\\Git\\bin\\bash.exe'],
      ['Local AppData', { LOCALAPPDATA: 'C:\\Users\\labcron\\AppData\\Local' }, 'C:\\Users\\labcron\\AppData\\Local\\Programs\\Git\\bin\\bash.exe'],
    ])('prefers the %s Git Bash without consulting git.exe', async (_label, env, bash) => {
      const whichGit = vi.fn(() => 'D:/Tools/Git/cmd/git.exe');
      const { app } = createTestApp({
        env,
        platform: 'win32',
        exists: file => file === bash,
        whichGit,
        findLabcronScript: () => script,
      }, { realDiscovery: true });

      expect((await httpGet(app, '/api/update/status')).body.selfUpdate).toBe(true);
      expect(whichGit).not.toHaveBeenCalled();
    });

    it('uses the git.exe sibling but never WSL bash', async () => {
      const gitExe = 'D:/Tools/Git/cmd/git.exe';
      const gitBash = 'D:\\Tools\\Git\\bin\\bash.exe';
      const exists = vi.fn((file: string) => (
        file === gitBash || file.replace(/\//g, '\\').toLowerCase() === 'c:\\windows\\system32\\bash.exe'
      ));
      const { app } = createTestApp({
        env: { ProgramFiles: 'C:\\Windows' },
        platform: 'win32',
        exists,
        whichGit: () => gitExe,
        findLabcronScript: () => script,
      }, { realDiscovery: true });

      expect((await httpGet(app, '/api/update/status')).body.selfUpdate).toBe(true);
      expect(exists).toHaveBeenCalledWith(gitBash);
      expect(exists).not.toHaveBeenCalledWith('c:\\windows\\system32\\bash.exe');
    });
  });

  describe('POST /api/update/apply (source self-update)', () => {
    const script = '/home/labcron/.codex/skills/orquestar-codex/scripts/labcron-llm.sh';
    const bash = 'C:\\Program Files\\Git\\bin\\bash.exe';
    let repoRoot: string;

    beforeEach(async () => {
      repoRoot = await mkdtemp(join(tmpdir(), 'labcron-update-'));
      await mkdir(join(repoRoot, 'server'));
    });

    afterEach(async () => {
      await rm(repoRoot, { recursive: true, force: true });
    });

    it('starts the orchestrator script from loopback with no client data in the command', async () => {
      const unref = vi.fn();
      const spawnMock = vi.fn((_command: string, _args: string[], _options: unknown) => ({ unref }));
      const { app } = createTestApp({
        cwd: join(repoRoot, 'server'),
        findLabcronScript: () => script,
        findBash: () => bash,
        spawn: spawnMock,
      });

      const result = await httpPost(app, '/api/update/apply?script=malicious&args=evil');

      expect(result).toEqual({ status: 202, body: { started: true } });
      expect(spawnMock).toHaveBeenCalledOnce();
      const [command, args, options] = spawnMock.mock.calls[0];
      expect(command).toBe(bash);
      expect(args).toEqual([script, 'actualizar']);
      expect(options.cwd).toBe(repoRoot);
      expect(options.detached).toBe(true);
      expect(options.windowsHide).toBe(true);
      expect(options.stdio[0]).toBe('ignore');
      expect(options.stdio[1]).toBe(options.stdio[2]);
      expect(typeof options.stdio[1]).toBe('number');
      expect(unref).toHaveBeenCalledOnce();
      expect(await readFile(join(repoRoot, 'actualizacion.log'), 'utf8')).toBe('');
    });

    it('uses the repo root itself when started from the repository root', async () => {
      const spawnMock = vi.fn((_command: string, _args: string[], options: { cwd: string }) => ({ unref: vi.fn(), options }));
      const { app } = createTestApp({
        cwd: repoRoot,
        findLabcronScript: () => script,
        findBash: () => bash,
        spawn: spawnMock,
      });

      const result = await httpPost(app, '/api/update/apply');

      expect(result.status).toBe(202);
      expect(spawnMock.mock.calls[0][2].cwd).toBe(repoRoot);
      expect(await readFile(join(repoRoot, 'actualizacion.log'), 'utf8')).toBe('');
    });

    it('accepts an IPv4-mapped IPv6 loopback address', async () => {
      const spawnMock = vi.fn((_command: string, _args: string[], _options: unknown) => ({ unref: vi.fn() }));
      const { app } = createTestApp({
        cwd: join(repoRoot, 'server'),
        findLabcronScript: () => script,
        findBash: () => bash,
        spawn: spawnMock,
      }, { remoteAddress: '::ffff:127.0.0.1' });

      const result = await httpPost(app, '/api/update/apply');

      expect(result).toEqual({ status: 202, body: { started: true } });
      expect(spawnMock).toHaveBeenCalledOnce();
    });

    it('refuses a source install without script or bash', async () => {
      const { app, spawnMock } = createTestApp({ cwd: join(repoRoot, 'server') });

      const result = await httpPost(app, '/api/update/apply');

      expect(result.status).toBe(409);
      expect(result.body.error.type).toBe('not_configured');
      expect(spawnMock).not.toHaveBeenCalled();
    });

    it('refuses a source update from a non-loopback address', async () => {
      const spawnMock = vi.fn((_command: string, _args: string[], _options: unknown) => ({ unref: vi.fn() }));
      const { app } = createTestApp({
        repoRoot,
        findLabcronScript: () => script,
        findBash: () => bash,
        spawn: spawnMock,
      }, { remoteAddress: '192.168.1.20' });

      const result = await httpPost(app, '/api/update/apply');

      expect(result.status).toBe(403);
      expect(result.body.error.type).toBe('local_only');
      expect(spawnMock).not.toHaveBeenCalled();
    });

    it('returns a stable 502 when spawning fails', async () => {
      const { app } = createTestApp({
        repoRoot,
        findLabcronScript: () => script,
        findBash: () => bash,
        spawn: vi.fn(() => { throw new Error('detalle interno'); }),
      });

      const result = await httpPost(app, '/api/update/apply');

      expect(result.status).toBe(502);
      expect(result.body).toEqual({
        error: { message: 'The update could not be started', type: 'upstream_error' },
      });
      expect(JSON.stringify(result.body)).not.toContain('detalle interno');
    });
  });
});
