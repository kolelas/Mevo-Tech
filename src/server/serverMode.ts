import fs from 'fs';
import path from 'path';
import express, { type Express, type RequestHandler } from 'express';

export type ServerServingMode = 'development' | 'static';

export interface ProductionBuildPaths {
  distDir: string;
  indexHtmlPath: string;
  publicAssetsDir: string;
  srcImagesDir: string;
}

/**
 * Resolves whether the Express server may mount Vite development middleware.
 *
 * Security invariant:
 * - Returns 'development' ONLY when NODE_ENV is explicitly "development".
 * - Production, staging, preview, test, empty, unset, and ALL unknown environments
 *   fail closed to 'static' serving and must never launch Vite dev middleware.
 */
export function resolveServerMode(nodeEnv?: string): ServerServingMode {
  const normalized = (nodeEnv ?? process.env.NODE_ENV ?? '').trim().toLowerCase();
  return normalized === 'development' ? 'development' : 'static';
}

export function isViteDevMiddlewareAllowed(nodeEnv?: string): boolean {
  return resolveServerMode(nodeEnv) === 'development';
}

export function resolveProductionBuildPaths(rootDir: string): ProductionBuildPaths {
  const distDir = path.resolve(rootDir, 'dist');
  return {
    distDir,
    indexHtmlPath: path.join(distDir, 'index.html'),
    publicAssetsDir: path.resolve(rootDir, 'public', 'assets'),
    srcImagesDir: path.resolve(rootDir, 'src', 'assets', 'images'),
  };
}

/**
 * Verifies that the production build output exists before serving static assets.
 * Fails loudly with a clear startup error instead of falling back to Vite dev middleware.
 */
export function assertProductionBuildExists(rootDir: string, nodeEnv?: string): ProductionBuildPaths {
  const paths = resolveProductionBuildPaths(rootDir);
  if (!fs.existsSync(paths.distDir) || !fs.existsSync(paths.indexHtmlPath)) {
    const label = (nodeEnv ?? process.env.NODE_ENV ?? '').trim() || '<unset>';
    throw new Error(
      `[STARTUP] Production build missing: expected "${paths.indexHtmlPath}". ` +
        `Refusing to start Vite dev middleware for NODE_ENV="${label}". Run "npm run build" first.`
    );
  }
  return paths;
}

export interface ConfigureFrontendServingOptions {
  app: Express;
  rootDir: string;
  nodeEnv?: string;
  /** Optional injectable factory used by tests so Vite is never actually launched in tests. */
  createViteMiddleware?: () => Promise<RequestHandler>;
}

/**
 * Configures frontend asset serving on the Express app strictly by environment mode.
 *
 * - Explicit NODE_ENV="development": dynamically imports Vite and mounts dev middleware.
 * - All other environments (production, staging, preview, unknown, unset, test):
 *   requires a built `dist/index.html` and serves static assets with SPA fallback.
 */
export async function configureFrontendServing(
  options: ConfigureFrontendServingOptions
): Promise<ServerServingMode> {
  const mode = resolveServerMode(options.nodeEnv);

  if (mode === 'development') {
    if (options.createViteMiddleware) {
      const middleware = await options.createViteMiddleware();
      options.app.use(middleware);
      return mode;
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, host: '0.0.0.0' },
      appType: 'spa',
    });
    options.app.use(vite.middlewares);
    return mode;
  }

  const paths = assertProductionBuildExists(options.rootDir, options.nodeEnv);
  if (fs.existsSync(paths.srcImagesDir)) {
    options.app.use('/src/assets/images', express.static(paths.srcImagesDir));
  }
  if (fs.existsSync(paths.publicAssetsDir)) {
    options.app.use('/assets', express.static(paths.publicAssetsDir));
  }
  options.app.use(express.static(paths.distDir));
  options.app.get('*', (_req, res) => {
    res.sendFile(paths.indexHtmlPath);
  });
  return mode;
}
