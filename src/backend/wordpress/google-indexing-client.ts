/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';

/**
 * Minimal Google Indexing API client (urlNotifications:publish), used ONLY for pages that carry
 * JobPosting structured data (Google allows the API for JobPosting / BroadcastEvent pages only).
 * Admit cards, results, answer keys, syllabus etc. rely on the sitemap + IndexNow instead.
 *
 * Env:
 *   GOOGLE_INDEXING_ENABLED=true             opt-in (default off)
 *   GOOGLE_INDEXING_SA_JSON='{...}'          service-account key JSON, or
 *   GOOGLE_INDEXING_SA_FILE=/path/key.json   path to it, or
 *   GOOGLE_INDEXING_SA_FROM_WP=true          read the key the site's Instant Indexing plugin already holds,
 *                                            via GET /wp-json/omnihub/v1/indexing-key (OmniHub meta plugin
 *                                            >= 1.1.0, admin app password from OMNIHUB_WP_*). The key never
 *                                            has to be copied onto the server.
 *   GOOGLE_INDEXING_DAILY_CAP=100            per-process daily cap (Google default quota is 200/day)
 * No new dependency: the RS256 JWT is signed with node:crypto.
 */

const SCOPE = 'https://www.googleapis.com/auth/indexing';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const PUBLISH_URL = 'https://indexing.googleapis.com/v3/urlNotifications:publish';

export type IndexingNotificationType = 'URL_UPDATED' | 'URL_DELETED';

export interface IndexingResult {
  status: 'SENT' | 'DISABLED' | 'CAPPED' | 'FAILED';
  httpStatus?: number;
  error?: string;
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export interface GoogleIndexingClientOptions {
  enabled: boolean;
  serviceAccount: ServiceAccount | null;
  dailyCap: number;
  fetchImpl?: FetchLike;
  now?: () => Date;
  /** Lazy key source (e.g. WordPress) used when no serviceAccount was given. */
  loadServiceAccount?: () => Promise<ServiceAccount | null>;
}

function parseServiceAccount(raw: unknown): ServiceAccount | null {
  try {
    const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Partial<ServiceAccount> | null;
    if (parsed && typeof parsed.client_email === 'string' && typeof parsed.private_key === 'string' && parsed.client_email && parsed.private_key) {
      return { client_email: parsed.client_email, private_key: parsed.private_key };
    }
  } catch {
    /* fall through */
  }
  return null;
}

/** Fetch the service account from the OmniHub meta plugin's admin-only REST route. */
export function wordpressServiceAccountLoader(
  env: Record<string, string | undefined>,
  fetchImpl?: FetchLike,
): (() => Promise<ServiceAccount | null>) | undefined {
  const base = (env.OMNIHUB_WP_URL || '').trim().replace(/\/+$/, '');
  const user = (env.OMNIHUB_WP_USERNAME || '').trim();
  const pass = (env.OMNIHUB_WP_APP_PASSWORD || '').trim();
  if (!base || !user || !pass) return undefined;
  return async () => {
    const f = fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
    const res = await (f as unknown as (u: string, i: { method: string; headers: Record<string, string> }) => ReturnType<FetchLike>)(
      `${base}/wp-json/omnihub/v1/indexing-key`,
      { method: 'GET', headers: { Authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`, Accept: 'application/json' } },
    );
    if (!res.ok) throw new Error(`indexing-key fetch failed: HTTP ${res.status}`);
    return parseServiceAccount(await res.json());
  };
}

const KEY_RETRY_MS = 10 * 60 * 1000;

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function todayKey(now: Date): string {
  return new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

export class GoogleIndexingClient {
  private token: { value: string; expiresAt: number } | null = null;
  private day = '';
  private sentToday = 0;
  private keyLoadedAt = 0;

  private readonly opts: GoogleIndexingClientOptions;

  constructor(opts: GoogleIndexingClientOptions) {
    this.opts = opts;
  }

  static fromEnv(env: Record<string, string | undefined> = process.env): GoogleIndexingClient {
    const enabled = /^(1|true|yes|on)$/i.test(env.GOOGLE_INDEXING_ENABLED || '');
    let sa: ServiceAccount | null = null;
    try {
      const raw = env.GOOGLE_INDEXING_SA_JSON || (env.GOOGLE_INDEXING_SA_FILE ? fs.readFileSync(env.GOOGLE_INDEXING_SA_FILE, 'utf8') : '');
      if (raw) sa = parseServiceAccount(raw);
    } catch {
      sa = null;
    }
    const fromWp = /^(1|true|yes|on)$/i.test(env.GOOGLE_INDEXING_SA_FROM_WP || '');
    const cap = Number(env.GOOGLE_INDEXING_DAILY_CAP);
    return new GoogleIndexingClient({
      enabled,
      serviceAccount: sa,
      dailyCap: Number.isFinite(cap) && cap >= 0 ? cap : 100,
      loadServiceAccount: !sa && fromWp ? wordpressServiceAccountLoader(env) : undefined,
    });
  }

  /** Resolve a lazily-sourced key once; on failure retry at most every 10 minutes. */
  private async ensureServiceAccount(): Promise<void> {
    if (this.opts.serviceAccount || !this.opts.loadServiceAccount) return;
    const nowMs = this.now().getTime();
    if (this.keyLoadedAt && nowMs - this.keyLoadedAt < KEY_RETRY_MS) return;
    this.keyLoadedAt = nowMs;
    try {
      this.opts.serviceAccount = await this.opts.loadServiceAccount();
    } catch {
      this.opts.serviceAccount = null;
    }
  }

  get configured(): boolean {
    return this.opts.enabled && this.opts.serviceAccount !== null;
  }

  private now(): Date {
    return this.opts.now ? this.opts.now() : new Date();
  }

  private fetch(): FetchLike {
    return this.opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  }

  private async accessToken(): Promise<string> {
    const nowMs = this.now().getTime();
    if (this.token && this.token.expiresAt - 60_000 > nowMs) return this.token.value;
    const sa = this.opts.serviceAccount!;
    const iat = Math.floor(nowMs / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 }));
    const signature = b64url(crypto.sign('RSA-SHA256', Buffer.from(`${header}.${claims}`), sa.private_key));
    const res = await this.fetch()(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claims}.${signature}`,
      }).toString(),
    });
    if (!res.ok) throw new Error(`token exchange failed: HTTP ${res.status}`);
    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new Error('token exchange returned no access_token');
    this.token = { value: body.access_token, expiresAt: nowMs + (body.expires_in ?? 3600) * 1000 };
    return this.token.value;
  }

  async notify(url: string, type: IndexingNotificationType = 'URL_UPDATED'): Promise<IndexingResult> {
    if (this.opts.enabled) await this.ensureServiceAccount();
    if (!this.configured) {
      if (this.opts.enabled && this.opts.loadServiceAccount) return { status: 'FAILED', error: 'service account key not available from WordPress' };
      return { status: 'DISABLED' };
    }
    const day = todayKey(this.now());
    if (day !== this.day) {
      this.day = day;
      this.sentToday = 0;
    }
    if (this.sentToday >= this.opts.dailyCap) return { status: 'CAPPED' };
    try {
      const token = await this.accessToken();
      const res = await this.fetch()(PUBLISH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ url, type }),
      });
      this.sentToday += 1;
      if (!res.ok) {
        const text = (await res.text()).slice(0, 300);
        if (res.status === 429) this.sentToday = this.opts.dailyCap; // quota hit: stop for the day
        return { status: 'FAILED', httpStatus: res.status, error: text };
      }
      return { status: 'SENT', httpStatus: res.status };
    } catch (err) {
      return { status: 'FAILED', error: err instanceof Error ? err.message : String(err) };
    }
  }
}

let shared: GoogleIndexingClient | null = null;
export function getGoogleIndexingClient(): GoogleIndexingClient {
  if (!shared) shared = GoogleIndexingClient.fromEnv();
  return shared;
}
/** Tests only. */
export function setGoogleIndexingClientForTests(client: GoogleIndexingClient | null): void {
  shared = client;
}
