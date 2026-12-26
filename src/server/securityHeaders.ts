import crypto from 'crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import helmet from 'helmet';

export const DEFAULT_DEV_PREVIEW_FRAME_ANCESTORS: readonly string[] = [
  'https://aistudio.google.com',
];

/**
 * Validates and parses a comma-separated list of explicit HTTPS origins allowed
 * for CSP `frame-ancestors`.
 *
 * Security invariants:
 * - Never accepts wildcards (`*` or `https://*.example.com`).
 * - Never accepts non-HTTPS schemes (e.g. `http://`, `javascript:`, `data:`).
 * - Never accepts paths, query strings, fragments, or embedded credentials.
 * - Never reads request `Origin` or `Referer` headers.
 */
export function parseTrustedFrameAncestors(rawValue?: string): string[] {
  if (!rawValue || !rawValue.trim()) {
    return [];
  }

  const seen = new Set<string>();
  for (const part of rawValue.split(',')) {
    const candidate = part.trim();
    if (!candidate) continue;
    if (candidate.includes('*')) continue;

    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:') continue;
      if (!parsed.hostname) continue;
      if (parsed.username || parsed.password) continue;
      if (parsed.pathname !== '/' || parsed.search || parsed.hash) continue;

      const normalizedOrigin = parsed.origin;
      if (candidate !== normalizedOrigin && candidate !== `${normalizedOrigin}/`) continue;
      seen.add(normalizedOrigin);
    } catch {
      continue;
    }
  }

  return Array.from(seen);
}

/**
 * Generates a fresh cryptographically random per-request CSP nonce.
 */
export function createCspNonceMiddleware(): RequestHandler {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.locals.cspNonce = crypto.randomBytes(16).toString('base64');
    next();
  };
}

export interface SecurityHeadersOptions {
  nodeEnv?: string;
  previewFrameAncestors?: string;
}

/**
 * Creates environment-aware Helmet HTTP security headers middleware.
 *
 * - In production, staging, unknown, unset, or test environments: enforces strict CSP
 *   with nonce-based `script-src` (no `unsafe-inline` or `unsafe-eval`), `object-src 'none'`,
 *   `base-uri 'self'`, `frame-ancestors 'none'`, and `X-Frame-Options: DENY` by default.
 * - Trusted iframe embedding is permitted ONLY when explicit exact HTTPS origins are
 *   configured via `PREVIEW_FRAME_ANCESTORS` (request `Origin`/`Referer` headers are ignored).
 * - In explicit `development` mode: relaxes `script-src` only for local Vite dev HMR
 *   and allows configured preview origins (defaulting to `https://aistudio.google.com`).
 */
export function createSecurityHeadersMiddleware(
  options: SecurityHeadersOptions = {}
): RequestHandler {
  const env = (options.nodeEnv ?? process.env.NODE_ENV ?? '').trim().toLowerCase();
  const isExplicitDev = env === 'development';
  const configuredAncestors = parseTrustedFrameAncestors(
    options.previewFrameAncestors ?? process.env.PREVIEW_FRAME_ANCESTORS
  );

  const effectiveAncestors = isExplicitDev && configuredAncestors.length === 0
    ? [...DEFAULT_DEV_PREVIEW_FRAME_ANCESTORS]
    : configuredAncestors;

  const allowTrustedFraming = effectiveAncestors.length > 0;
  const frameAncestorsDirective = allowTrustedFraming
    ? ["'self'", ...effectiveAncestors]
    : ["'none'"];

  const scriptSrcDirective: Array<string | ((req: Request, res: Response) => string)> = isExplicitDev
    ? ["'self'", "'unsafe-inline'", "'unsafe-eval'"]
    : [
        "'self'",
        (_req: Request, res: Response) => `'nonce-${String(res.locals.cspNonce || '')}'`,
      ];

  const connectSrcDirective = isExplicitDev
    ? [
        "'self'",
        'ws:',
        'wss:',
        'https://*.googleapis.com',
        'https://*.firebaseio.com',
        'https://identitytoolkit.googleapis.com',
        'https://securetoken.googleapis.com',
        'https://api.paystack.co',
      ]
    : [
        "'self'",
        'https://*.googleapis.com',
        'https://*.firebaseio.com',
        'https://identitytoolkit.googleapis.com',
        'https://securetoken.googleapis.com',
        'https://api.paystack.co',
      ];

  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        scriptSrc: scriptSrcDirective as string[],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: [
          "'self'",
          'data:',
          'blob:',
          'https://images.unsplash.com',
          'https://*.googleusercontent.com',
        ],
        connectSrc: connectSrcDirective,
        formAction: [
          "'self'",
          'https://www.payfast.co.za',
          'https://sandbox.payfast.co.za',
          'https://pay.ozow.com',
        ],
        frameSrc: ["'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com'],
        frameAncestors: frameAncestorsDirective,
        upgradeInsecureRequests: env === 'production' ? [] : null,
      },
    },
    // Emit X-Frame-Options: DENY whenever no explicit trusted frame-ancestors allowlist is active.
    // When explicit trusted HTTPS origins are configured, omit X-Frame-Options because DENY overrides CSP frame-ancestors.
    xFrameOptions: allowTrustedFraming ? false : { action: 'deny' },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginResourcePolicy: { policy: allowTrustedFraming ? 'cross-origin' : 'same-origin' },
  });
}
