import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import type { Express, RequestHandler } from 'express';
import { createApp } from '../../server';
import {
  isViteDevMiddlewareAllowed,
  resolveServerMode,
} from './serverMode';

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mevo-server-mode-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function writeFakeBuild(rootDir: string, html = '<!doctype html><html><body>MEVO STATIC BUILD</body></html>'): void {
  const distDir = path.join(rootDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, 'index.html'), html, 'utf8');
}

async function withServer(app: Express, fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
}

test('Server Mode Unit: only explicit development allows Vite dev middleware', () => {
  assert.equal(resolveServerMode('development'), 'development');
  assert.equal(resolveServerMode(' DEVELOPMENT '), 'development');
  assert.equal(isViteDevMiddlewareAllowed('development'), true);

  for (const env of ['production', 'staging', 'preview', 'test', 'qa', 'canary', '']) {
    assert.equal(resolveServerMode(env), 'static', `expected static mode for NODE_ENV="${env}"`);
    assert.equal(isViteDevMiddlewareAllowed(env), false);
  }

  const prevNodeEnv = process.env.NODE_ENV;
  try {
    delete process.env.NODE_ENV;
    assert.equal(resolveServerMode(undefined), 'static', 'unset NODE_ENV must default to static');
    assert.equal(isViteDevMiddlewareAllowed(undefined), false);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});

test('Server Mode Integration: explicit development mounts Vite middleware without breaking preview headers', async () => {
  await withTempDir(async (rootDir) => {
    let viteCalls = 0;
    const fakeViteMiddleware: RequestHandler = (_req, res) => {
      res.status(200).send('<!doctype html><html><body>DEV MIDDLEWARE</body></html>');
    };

    const { app, servingMode } = await createApp({
      rootDir,
      nodeEnv: 'development',
      createViteMiddleware: async () => {
        viteCalls += 1;
        return fakeViteMiddleware;
      },
    });

    assert.equal(servingMode, 'development');
    assert.equal(viteCalls, 1);

    await withServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/`, {
        headers: {
          Origin: 'https://evil.example',
          Referer: 'https://evil.example/page',
        },
      });
      assert.equal(res.status, 200);
      assert.match(await res.text(), /DEV MIDDLEWARE/);
      const csp = res.headers.get('content-security-policy') || '';
      assert.ok(csp.includes("frame-ancestors 'self' https://aistudio.google.com"));
      assert.ok(!csp.includes('evil.example'));
      assert.ok(!csp.includes('frame-ancestors *'));
    });
  });
});

test('Server Mode Integration: production, staging, preview, unknown, empty, and unset envs serve static build with strict CSP', async () => {
  await withTempDir(async (rootDir) => {
    writeFakeBuild(rootDir);
    const prevNodeEnv = process.env.NODE_ENV;

    try {
      const cases: Array<string | undefined> = [
        'production',
        'staging',
        'preview',
        'qa',
        '',
        undefined,
      ];

      for (const env of cases) {
        if (env === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = env;

        let viteCalls = 0;
        const { app, servingMode } = await createApp({
          rootDir,
          nodeEnv: env,
          previewFrameAncestors: '',
          createViteMiddleware: async () => {
            viteCalls += 1;
            throw new Error(`Vite middleware must NOT be called for NODE_ENV="${String(env)}"`);
          },
        });

        assert.equal(servingMode, 'static', `env=${String(env)} must use static mode`);
        assert.equal(viteCalls, 0, `env=${String(env)} must never invoke Vite middleware`);

        await withServer(app, async (baseUrl) => {
          // SPA fallback serves built index.html with strict CSP and DENY framing
          const res1 = await fetch(`${baseUrl}/catalog/laptops`, {
            headers: {
              Origin: 'https://evil.example',
              Referer: 'https://evil.example/attack',
            },
          });
          assert.equal(res1.status, 200);
          assert.match(await res1.text(), /MEVO STATIC BUILD/);

          const csp1 = res1.headers.get('content-security-policy') || '';
          const xfo1 = res1.headers.get('x-frame-options');
          assert.ok(csp1.includes("default-src 'self'"), `env=${String(env)} missing default-src`);
          assert.ok(csp1.includes("object-src 'none'"), `env=${String(env)} missing object-src none`);
          assert.ok(csp1.includes("base-uri 'self'"), `env=${String(env)} missing base-uri self`);
          assert.ok(csp1.includes("frame-ancestors 'none'"), `env=${String(env)} must deny framing`);
          assert.ok(!csp1.match(/script-src[^;]*'unsafe-inline'/), `env=${String(env)} must forbid unsafe-inline script`);
          assert.ok(!csp1.match(/script-src[^;]*'unsafe-eval'/), `env=${String(env)} must forbid unsafe-eval script`);
          assert.ok(!csp1.includes('evil.example'), `env=${String(env)} must ignore Origin/Referer`);
          assert.equal(xfo1, 'DENY', `env=${String(env)} must emit X-Frame-Options: DENY`);

          const nonceMatch1 = csp1.match(/'nonce-([^']+)'/);
          assert.ok(nonceMatch1?.[1], `env=${String(env)} must emit per-request script nonce`);

          // /auth/callback inline tags carry matching nonce
          const cbRes = await fetch(`${baseUrl}/auth/callback`);
          assert.equal(cbRes.status, 200);
          const cbCsp = cbRes.headers.get('content-security-policy') || '';
          const cbNonce = cbCsp.match(/'nonce-([^']+)'/)?.[1];
          assert.ok(cbNonce, 'callback response must carry CSP nonce');
          assert.notEqual(cbNonce, nonceMatch1?.[1], 'CSP nonce must rotate per request');
          const cbHtml = await cbRes.text();
          assert.ok(cbHtml.includes(`<style nonce="${cbNonce}">`), 'callback style must use CSP nonce');
          assert.ok(cbHtml.includes(`<script nonce="${cbNonce}">`), 'callback script must use CSP nonce');
        });
      }
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });
});

test('Server Mode Integration: explicit HTTPS PREVIEW_FRAME_ANCESTORS works in staging/preview without weakening script CSP', async () => {
  await withTempDir(async (rootDir) => {
    writeFakeBuild(rootDir);

    const { app, servingMode } = await createApp({
      rootDir,
      nodeEnv: 'staging',
      previewFrameAncestors: 'https://aistudio.google.com, http://insecure.example, *, https://evil.example/sub',
      createViteMiddleware: async () => {
        throw new Error('Vite middleware must NOT start in staging');
      },
    });

    assert.equal(servingMode, 'static');

    await withServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/`, {
        headers: { Origin: 'https://spoofed.example' },
      });
      assert.equal(res.status, 200);
      const csp = res.headers.get('content-security-policy') || '';
      assert.ok(csp.includes("frame-ancestors 'self' https://aistudio.google.com"));
      assert.ok(!csp.includes('insecure.example'));
      assert.ok(!csp.includes('evil.example'));
      assert.ok(!csp.includes('spoofed.example'));
      assert.ok(!csp.match(/script-src[^;]*'unsafe-inline'/));
      assert.ok(!csp.match(/script-src[^;]*'unsafe-eval'/));
      assert.equal(res.headers.get('x-frame-options'), null);
    });
  });
});

test('Server Mode Integration: missing production build fails loudly and never falls back to Vite middleware', async () => {
  await withTempDir(async (emptyRootDir) => {
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      for (const env of ['production', 'staging', 'preview', 'unknown', undefined]) {
        if (env === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = env;

        let viteCalls = 0;
        await assert.rejects(
          () =>
            createApp({
              rootDir: emptyRootDir,
              nodeEnv: env,
              createViteMiddleware: async () => {
                viteCalls += 1;
                throw new Error('Must never fall back to Vite middleware');
              },
            }),
          /\[STARTUP\] Production build missing/
        );
        assert.equal(viteCalls, 0, `Vite must not be called when build is missing for env=${String(env)}`);
      }
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });
});
