import dotenv from 'dotenv';
import express, { type Express, type RequestHandler } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { verifyDatabaseConnection } from './src/db/index.ts';
import { apiRouter } from './src/server/api';
import { initDurablePersistence } from './src/server/persistence/seed';
import { isDurablePersistenceActive } from './src/server/persistence/runtime';
import { apiRateLimiter } from './src/server/security';
import {
  createCspNonceMiddleware,
  createSecurityHeadersMiddleware,
} from './src/server/securityHeaders';
import { configureFrontendServing, type ServerServingMode } from './src/server/serverMode';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface CreateAppOptions {
  rootDir?: string;
  nodeEnv?: string;
  previewFrameAncestors?: string;
  createViteMiddleware?: () => Promise<RequestHandler>;
  /** Set false when mounting API/header tests without frontend asset serving. */
  mountFrontend?: boolean;
  /** Initialize PostgreSQL durable persistence during app creation. */
  initDatabase?: boolean;
  schemaName?: string;
  startMaintenanceLoop?: boolean;
}

export async function createApp(
  options: CreateAppOptions = {}
): Promise<{ app: Express; servingMode: ServerServingMode | 'none' }> {
  if (options.initDatabase) {
    await initDurablePersistence({
      schemaName: options.schemaName,
      startMaintenanceLoop: options.startMaintenanceLoop ?? false,
    });
  }

  const app = express();
  const rootDir = options.rootDir ?? __dirname;
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV;

  // Trust proxy for accurate rate-limiting behind cloud load balancers
  app.set('trust proxy', 1);

  // Environment-aware HTTP security headers (strict CSP & DENY framing by default outside explicit dev/allowlist)
  app.use(createCspNonceMiddleware());
  app.use(
    createSecurityHeadersMiddleware({
      nodeEnv,
      previewFrameAncestors: options.previewFrameAncestors,
    })
  );

  // Middleware for JSON & form parsing (preserve exact rawBody bytes for webhook HMAC/ITN verification)
  app.use(
    express.json({
      limit: '2mb',
      verify: (req: express.Request & { rawBody?: string }, _res, buf) => {
        if (buf && buf.length > 0) {
          req.rawBody = buf.toString('utf8');
        }
      },
    })
  );
  app.use(
    express.urlencoded({
      extended: true,
      limit: '2mb',
      verify: (req: express.Request & { rawBody?: string }, _res, buf) => {
        if (buf && buf.length > 0) {
          req.rawBody = buf.toString('utf8');
        }
      },
    })
  );

  // Health check (reports database readiness without leaking connection credentials)
  app.get('/health', async (_req, res) => {
    const dbCheck = isDurablePersistenceActive()
      ? await verifyDatabaseConnection()
      : { connected: false, error: 'Durable database not initialized' };

    const status = isDurablePersistenceActive() && !dbCheck.connected ? 503 : 200;
    res.status(status).json({
      status: status === 200 ? 'healthy' : 'degraded',
      securityHardened: true,
      persistence: isDurablePersistenceActive() ? 'postgresql' : 'memory_dev_fallback',
      databaseConnected: dbCheck.connected,
      timestamp: new Date().toISOString(),
    });
  });

  // Apply general API rate limiting
  app.use('/api', apiRateLimiter);

  // Mount API router
  app.use('/api', apiRouter);

  // OAuth popup callback endpoint (postMessage same-origin handshake with CSP nonce)
  app.get(['/auth/callback', '/auth/callback/'], (_req, res) => {
    const nonce = String(res.locals.cspNonce || '');
    res.send(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Authenticating with MEVO TECH...</title>
          <style nonce="${nonce}">
            body { background: #0c0a13; color: white; font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { background: #171322; border: 1px solid #3b2a59; padding: 32px; border-radius: 16px; text-align: center; max-width: 380px; box-shadow: 0 10px 40px rgba(0,0,0,0.6); }
            .spinner { width: 36px; height: 36px; border: 3px solid rgba(168,85,247,0.2); border-top-color: #a855f7; border-radius: 50%; animation: spin 0.8s linear infinite; margin: 0 auto 16px; }
            @keyframes spin { to { transform: rotate(360deg); } }
            h3 { margin: 0 0 8px; font-size: 18px; color: #f3e8ff; }
            p { margin: 0; font-size: 13px; color: #a1a1aa; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="spinner"></div>
            <h3>Authentication Successful</h3>
            <p>Connecting your account securely to MEVO TECH. This window will close automatically...</p>
          </div>
          <script nonce="${nonce}">
            try {
              if (window.opener) {
                var targetOrigin = window.location.origin;
                window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', provider: 'social' }, targetOrigin);
                setTimeout(function() { window.close(); }, 500);
              } else {
                window.location.href = '/';
              }
            } catch (e) {
              window.location.href = '/';
            }
          </script>
        </body>
      </html>
    `);
  });

  let servingMode: ServerServingMode | 'none' = 'none';
  if (options.mountFrontend !== false) {
    servingMode = await configureFrontendServing({
      app,
      rootDir,
      nodeEnv,
      createViteMiddleware: options.createViteMiddleware,
    });
  }

  return { app, servingMode };
}

export async function startServer() {
  dotenv.config({ quiet: true });
  const PORT = Number(process.env.PORT) || 3000;
  // Initialize durable PostgreSQL persistence and fail closed outside dev/test if DB is unconfigured or unreachable
  const dbStatus = await initDurablePersistence({ startMaintenanceLoop: true });
  const { app, servingMode } = await createApp();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Mevo Tech e-commerce server running on http://0.0.0.0:${PORT} (mode: ${servingMode}, persistence: ${dbStatus.durable ? 'postgresql' : 'dev_memory_fallback'})`
    );
  });
}

// Guard auto-start so importing createApp() in tests never launches a server or Vite middleware.
const isDirectExecution =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
