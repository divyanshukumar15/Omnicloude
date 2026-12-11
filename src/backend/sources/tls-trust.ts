/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Per-host TLS trust for official portals that serve an incomplete certificate chain
 * (leaf only, intermediate missing). We NEVER disable verification: for the listed hosts only,
 * the missing public intermediate is added to Node's bundled root store so the full chain
 * (leaf -> intermediate -> trusted root) is verified as usual. All other hosts keep the default
 * dispatcher and trust store.
 */

import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import { getBiharSources } from './bihar-registry.ts';

/** Bundled intermediates, keyed by the registry's `tlsExtraCa` id. */
const CA_FILES: Record<string, string> = {
  // Sectigo Public Server Authentication CA DV R36 (issuer: Sectigo Public Server Authentication Root R46)
  // SHA-256 8C:54:C3:34:B6:6B:A4:E4:26:77:2A:F4:A3:F9:13:6C:19:A1:AE:C7:29:FD:B2:8C:53:5C:07:A5:A4:EF:22:E0
  'sectigo-dv-r36': 'sectigo-public-server-authentication-ca-dv-r36.pem',
};

const hostCa = new Map<string, string>();
for (const src of getBiharSources()) {
  if (!src.tlsExtraCa) continue;
  for (const entry of src.allowedHosts) {
    hostCa.set(entry.split('/')[0].toLowerCase(), src.tlsExtraCa);
  }
}

const pemCache = new Map<string, string | null>();
function loadPem(caId: string): string | null {
  if (pemCache.has(caId)) return pemCache.get(caId)!;
  const file = CA_FILES[caId];
  let pem: string | null = null;
  if (file) {
    for (const dir of [
      path.resolve(import.meta.dirname ?? '.', 'certs'),
      path.resolve(process.cwd(), 'src/backend/sources/certs'),
    ]) {
      try {
        pem = fs.readFileSync(path.join(dir, file), 'utf8');
        break;
      } catch {
        // try next location
      }
    }
  }
  pemCache.set(caId, pem);
  return pem;
}

/** Returns the bundled-CA id for a host, or null when the host uses the default trust store. */
export function getExtraCaIdForHost(hostname: string): string | null {
  return hostCa.get(hostname.toLowerCase()) ?? null;
}

type AgentCtor = new (opts: Record<string, unknown>) => object;
const agentCache = new Map<string, object>();

function resolveAgentCtor(fallback?: object): AgentCtor | null {
  const globalDispatcher = (globalThis as Record<symbol, unknown>)[Symbol.for('undici.globalDispatcher.1')];
  const candidate = (fallback ?? globalDispatcher) as { constructor?: { name?: string } } | undefined;
  if (candidate && typeof candidate.constructor === 'function' && candidate.constructor.name === 'Agent') {
    return candidate.constructor as unknown as AgentCtor;
  }
  return null;
}

/**
 * Returns a dispatcher for `targetUrl`: an Agent whose CA list is Node's roots + the bundled
 * intermediate when the host is listed, else `defaultDispatcher` unchanged.
 */
export function dispatcherForUrl<T>(
  targetUrl: string,
  defaultDispatcher: T,
  timeouts: { requestTimeoutMs: number; connectionTimeoutMs: number }
): T | object {
  let host = '';
  try {
    host = new URL(targetUrl).hostname.toLowerCase();
  } catch {
    return defaultDispatcher;
  }
  const caId = hostCa.get(host);
  if (!caId) return defaultDispatcher;
  const pem = loadPem(caId);
  const Ctor = resolveAgentCtor(defaultDispatcher as unknown as object);
  if (!pem || !Ctor) return defaultDispatcher;
  const key = `${caId}:${timeouts.connectionTimeoutMs}:${timeouts.requestTimeoutMs}`;
  let agent = agentCache.get(key);
  if (!agent) {
    agent = new Ctor({
      connectTimeout: timeouts.connectionTimeoutMs,
      headersTimeout: timeouts.requestTimeoutMs,
      bodyTimeout: timeouts.requestTimeoutMs,
      connect: {
        timeout: timeouts.connectionTimeoutMs,
        ca: [...tls.rootCertificates, pem],
        rejectUnauthorized: true,
      },
    });
    agentCache.set(key, agent);
  }
  return agent;
}
