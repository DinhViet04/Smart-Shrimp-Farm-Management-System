export interface TrustedSourceConfig {
  name: string;
  domain: string;
  baseUrl: string;
}

/**
 * Danh sách nguồn tri thức thủy sản tin cậy mặc định.
 * Có thể ghi đè qua biến môi trường TRUSTED_KNOWLEDGE_DOMAINS (phân tách bằng dấu phẩy).
 */
export const DEFAULT_TRUSTED_SOURCES: TrustedSourceConfig[] = [
  {
    name: 'Tép Bạc',
    domain: 'tepbac.com',
    baseUrl: 'https://tepbac.com',
  },
  {
    name: 'Thủy Sản Việt Nam',
    domain: 'thuysanvietnam.com.vn',
    baseUrl: 'https://thuysanvietnam.com.vn',
  },
];

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^0\./,
  /^\[?::1\]?$/,
  /\.local$/i,
  /\.internal$/i,
];

export function normalizeDomain(raw: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
}

export function getTrustedSources(
  envOverride = process.env.TRUSTED_KNOWLEDGE_DOMAINS,
): TrustedSourceConfig[] {
  if (!envOverride || !envOverride.trim()) {
    return DEFAULT_TRUSTED_SOURCES;
  }

  const byDomain = new Map(DEFAULT_TRUSTED_SOURCES.map((s) => [s.domain, s]));
  const parsed: TrustedSourceConfig[] = [];
  const seen = new Set<string>();

  for (const raw of envOverride.split(',')) {
    const domain = normalizeDomain(raw);
    if (!domain || seen.has(domain)) continue;
    seen.add(domain);
    const known = byDomain.get(domain);
    parsed.push(
      known ?? {
        name: domain,
        domain,
        baseUrl: `https://${domain}`,
      },
    );
  }

  return parsed.length > 0 ? parsed : DEFAULT_TRUSTED_SOURCES;
}

export function getTrustedDomains(
  envOverride = process.env.TRUSTED_KNOWLEDGE_DOMAINS,
): string[] {
  return getTrustedSources(envOverride).map((s) => s.domain);
}

/**
 * Kiểm tra URL có an toàn (https/http công khai) và thuộc đúng whitelist nguồn tin cậy không.
 * Chống SSRF và chặn AI trả về link ngoài danh sách nguồn cho phép.
 */
export function matchTrustedSource(
  rawUrl: string,
  sources: TrustedSourceConfig[] = getTrustedSources(),
): TrustedSourceConfig | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!host || PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
    return null;
  }

  for (const src of sources) {
    const allowed = normalizeDomain(src.domain);
    if (!allowed) continue;
    if (host === allowed || host.endsWith(`.${allowed}`)) {
      return src;
    }
  }

  return null;
}

export function isAllowedTrustedUrl(
  rawUrl: string,
  sources: TrustedSourceConfig[] = getTrustedSources(),
): boolean {
  return matchTrustedSource(rawUrl, sources) !== null;
}
