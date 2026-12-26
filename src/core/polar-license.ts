// Local-first, fail-closed Polar.sh License Gate for VaultShield Pro.
// Uses zero Node-only APIs so the Obsidian plugin remains 100% mobile & desktop compatible (isDesktopOnly: false).

export const VERISTACK_POLAR_ORG_ID =
  'dec0b75b-9869-4367-b52f-c90953d40fde' as const;

export const POLAR_LICENSE_VALIDATE_ENDPOINT =
  'https://api.polar.sh/v1/customer-portal/license-keys/validate' as const;

export const SOLO_KEY_PREFIX = 'VSHIELD-' as const;
export const TEAM_KEY_PREFIX = 'VSHIELD-TEAM-' as const;

export type VaultShieldTier = 'free' | 'solo' | 'team';

export type FreeCoreFeature =
  | 'scan_note'
  | 'copy_clean_for_ai'
  | 'single_note_redact';

export type ProFeature =
  | 'custom_regex_ruleset'
  | 'vault_audit_export'
  | 'deterministic_pseudonym_map';

export type VaultShieldFeature = FreeCoreFeature | ProFeature;

export const FREE_CORE_FEATURES: readonly FreeCoreFeature[] = [
  'scan_note',
  'copy_clean_for_ai',
  'single_note_redact',
] as const;

export const PRO_FEATURES: readonly ProFeature[] = [
  'custom_regex_ruleset',
  'vault_audit_export',
  'deterministic_pseudonym_map',
] as const;

export type LicenseRejectionReason =
  | 'missing_key'
  | 'invalid_prefix'
  | 'invalid_format'
  | 'org_mismatch'
  | 'license_revoked'
  | 'license_expired'
  | 'usage_limit_exceeded'
  | 'polar_rejected'
  | 'network_error';

export interface LicenseValidationResult {
  valid: boolean;
  tier: VaultShieldTier;
  source: 'polar-online' | 'cache' | 'free-core' | 'rejected';
  organizationId: string;
  keyId?: string;
  expiresAt?: string | null;
  cachedUntilMs?: number;
  reason?: LicenseRejectionReason;
}

export interface HttpPostResponse {
  status: number;
  ok: boolean;
  json: () => Promise<unknown>;
}

export type HttpPostAdapter = (
  url: string,
  body: Record<string, unknown>,
  timeoutMs: number,
) => Promise<HttpPostResponse>;

export interface PolarLicenseGateOptions {
  organizationId?: string;
  endpoint?: string;
  cacheTtlMs?: number;
  timeoutMs?: number;
  httpPost?: HttpPostAdapter;
  nowMs?: () => number;
}

interface PolarApiResponse {
  id?: string;
  organization_id?: string;
  status?: string;
  key?: string;
  expires_at?: string | null;
  limit_usage?: number | null;
  usage?: number;
}

interface CacheEntry {
  result: LicenseValidationResult;
  expiresAtMs: number;
}

export class ProFeatureRequiredError extends Error {
  public readonly feature: ProFeature;

  constructor(feature: ProFeature, message?: string) {
    super(
      message ??
        `VaultShield Pro license required for feature "${feature}". Free Core remains available for scanning, AI copy, and single-note redaction.`,
    );
    this.name = 'ProFeatureRequiredError';
    this.feature = feature;
  }
}

export function isFreeCoreFeature(
  feature: VaultShieldFeature,
): feature is FreeCoreFeature {
  return (FREE_CORE_FEATURES as readonly string[]).includes(feature);
}

export function inferTierFromLicenseKey(rawKey: string): VaultShieldTier {
  const normalized = rawKey.trim().toUpperCase();
  if (normalized.startsWith(TEAM_KEY_PREFIX)) {
    return 'team';
  }
  if (normalized.startsWith(SOLO_KEY_PREFIX)) {
    return 'solo';
  }
  return 'free';
}

export function isValidKeyFormat(rawKey: string): boolean {
  const normalized = rawKey.trim().toUpperCase();
  if (normalized.startsWith(TEAM_KEY_PREFIX)) {
    const suffix = normalized.slice(TEAM_KEY_PREFIX.length);
    return /^[A-Z0-9-]{8,64}$/.test(suffix);
  }
  if (normalized.startsWith(SOLO_KEY_PREFIX)) {
    const suffix = normalized.slice(SOLO_KEY_PREFIX.length);
    return /^[A-Z0-9-]{8,64}$/.test(suffix);
  }
  return false;
}

export function isFeatureUnlocked(
  feature: VaultShieldFeature,
  status: LicenseValidationResult | null | undefined,
): boolean {
  if (isFreeCoreFeature(feature)) {
    return true;
  }
  // Fail-closed for all Pro features
  if (!status || !status.valid) {
    return false;
  }
  return status.tier === 'solo' || status.tier === 'team';
}

export function createFetchHttpPostAdapter(): HttpPostAdapter {
  return async (
    url: string,
    body: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<HttpPostResponse> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await globalThis.fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: controller.signal,
      });
      return {
        status: response.status,
        ok: response.ok,
        json: () => response.json(),
      };
    } finally {
      clearTimeout(timer);
    }
  };
}

export class PolarLicenseGate {
  private readonly organizationId: string;
  private readonly endpoint: string;
  private readonly cacheTtlMs: number;
  private readonly timeoutMs: number;
  private readonly httpPost: HttpPostAdapter | null;
  private readonly nowMs: () => number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(options: PolarLicenseGateOptions = {}) {
    this.organizationId = options.organizationId ?? VERISTACK_POLAR_ORG_ID;
    this.endpoint = options.endpoint ?? POLAR_LICENSE_VALIDATE_ENDPOINT;
    this.cacheTtlMs = options.cacheTtlMs ?? 15 * 60 * 1000;
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.httpPost = options.httpPost ?? null;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  getOrganizationId(): string {
    return this.organizationId;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async validate(
    rawLicenseKey: string | null | undefined,
    activationId?: string,
  ): Promise<LicenseValidationResult> {
    const key = rawLicenseKey?.trim() ?? '';
    if (key.length === 0) {
      return {
        valid: false,
        tier: 'free',
        source: 'free-core',
        organizationId: this.organizationId,
        reason: 'missing_key',
      };
    }

    const inferredTier = inferTierFromLicenseKey(key);
    if (inferredTier === 'free') {
      return {
        valid: false,
        tier: 'free',
        source: 'rejected',
        organizationId: this.organizationId,
        reason: 'invalid_prefix',
      };
    }

    if (!isValidKeyFormat(key)) {
      return {
        valid: false,
        tier: 'free',
        source: 'rejected',
        organizationId: this.organizationId,
        reason: 'invalid_format',
      };
    }

    const now = this.nowMs();
    const cacheKey = activationId ? `${key}::${activationId}` : key;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAtMs > now) {
      return {
        ...cached.result,
        source: 'cache',
        cachedUntilMs: cached.expiresAtMs,
      };
    }

    const payload: Record<string, unknown> = {
      key,
      organization_id: this.organizationId,
    };
    if (activationId && activationId.trim().length > 0) {
      payload.activation_id = activationId.trim();
    }

    if (!this.httpPost) {
      return {
        valid: false,
        tier: 'free',
        source: 'rejected',
        organizationId: this.organizationId,
        reason: 'network_error',
      };
    }

    let response: HttpPostResponse;
    try {
      response = await this.httpPost(this.endpoint, payload, this.timeoutMs);
    } catch {
      // Fail-closed on network or timeout failure
      return {
        valid: false,
        tier: 'free',
        source: 'rejected',
        organizationId: this.organizationId,
        reason: 'network_error',
      };
    }

    if (!response.ok) {
      return {
        valid: false,
        tier: 'free',
        source: 'rejected',
        organizationId: this.organizationId,
        reason: 'polar_rejected',
      };
    }

    let data: PolarApiResponse;
    try {
      const parsed = await response.json();
      if (typeof parsed !== 'object' || parsed === null) {
        return {
          valid: false,
          tier: 'free',
          source: 'rejected',
          organizationId: this.organizationId,
          reason: 'polar_rejected',
        };
      }
      data = parsed as PolarApiResponse;
    } catch {
      return {
        valid: false,
        tier: 'free',
        source: 'rejected',
        organizationId: this.organizationId,
        reason: 'polar_rejected',
      };
    }

    if (
      !data.organization_id ||
      data.organization_id !== this.organizationId
    ) {
      return {
        valid: false,
        tier: 'free',
        source: 'rejected',
        organizationId: this.organizationId,
        keyId: data.id,
        reason: 'org_mismatch',
      };
    }

    if (data.status !== 'granted') {
      return {
        valid: false,
        tier: 'free',
        source: 'rejected',
        organizationId: this.organizationId,
        keyId: data.id,
        reason:
          data.status === 'revoked' || data.status === 'disabled'
            ? 'license_revoked'
            : 'polar_rejected',
      };
    }

    if (data.expires_at) {
      const expMs = Date.parse(data.expires_at);
      if (Number.isFinite(expMs) && now >= expMs) {
        return {
          valid: false,
          tier: 'free',
          source: 'rejected',
          organizationId: this.organizationId,
          keyId: data.id,
          expiresAt: data.expires_at,
          reason: 'license_expired',
        };
      }
    }

    if (
      typeof data.limit_usage === 'number' &&
      typeof data.usage === 'number' &&
      data.usage > data.limit_usage
    ) {
      return {
        valid: false,
        tier: 'free',
        source: 'rejected',
        organizationId: this.organizationId,
        keyId: data.id,
        reason: 'usage_limit_exceeded',
      };
    }

    const result: LicenseValidationResult = {
      valid: true,
      tier: inferredTier,
      source: 'polar-online',
      organizationId: this.organizationId,
      keyId: data.id,
      expiresAt: data.expires_at ?? null,
    };

    this.putCache(cacheKey, result, now);
    return result;
  }

  private putCache(
    cacheKey: string,
    result: LicenseValidationResult,
    now: number,
  ): void {
    let expiresAtMs = now + this.cacheTtlMs;
    if (result.expiresAt) {
      const expMs = Date.parse(result.expiresAt);
      if (Number.isFinite(expMs)) {
        expiresAtMs = Math.min(expiresAtMs, expMs);
      }
    }
    if (expiresAtMs > now) {
      this.cache.set(cacheKey, { result, expiresAtMs });
    }
  }
}
