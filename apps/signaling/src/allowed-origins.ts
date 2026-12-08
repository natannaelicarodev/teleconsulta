/**
 * ALLOWED_ORIGINS: comma-separated browser origins allowed to call the REST
 * API and to open a Socket.IO connection. An entry is an exact origin
 * (`https://teleconsulta-8cv.pages.dev`, `http://localhost:4200`) or a
 * wildcard of exactly one leading label for Pages previews
 * (`https://*.teleconsulta-8cv.pages.dev`).
 *
 * Origins are compared after parsing (scheme and host, port included),
 * never by string prefix or suffix, so `teleconsulta-8cv.pages.dev.evil.com`
 * cannot match.
 */

export const DEV_ALLOWED_ORIGINS =
  'http://localhost:4200,http://localhost:4300';

interface OriginRule {
  protocol: 'http:' | 'https:';
  /** Host with port, lowercase. For wildcards, the part after "*.". */
  host: string;
  wildcard: boolean;
}

export type OriginMatcher = (origin: string) => boolean;

const RULE_PATTERN =
  /^(https?):\/\/(\*\.)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*)(:\d{1,5})?$/;

const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

function parseRule(entry: string): OriginRule {
  const match = RULE_PATTERN.exec(entry.toLowerCase());
  if (!match) {
    throw new Error(
      `Invalid ALLOWED_ORIGINS entry "${entry}": expected an origin like https://example.com or https://*.example.com.`,
    );
  }
  const [, scheme, wildcard, hostname, port] = match;
  if (wildcard && !hostname?.includes('.')) {
    throw new Error(
      `Invalid ALLOWED_ORIGINS entry "${entry}": a wildcard needs a domain with at least two labels after "*.".`,
    );
  }
  return {
    protocol: scheme === 'https' ? 'https:' : 'http:',
    host: `${hostname ?? ''}${port ?? ''}`,
    wildcard: Boolean(wildcard),
  };
}

function matches(rule: OriginRule, origin: string): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    // Not a parseable origin: never allowed.
    return false;
  }
  // An Origin header is scheme://host[:port] and nothing else.
  if (origin !== url.origin || url.protocol !== rule.protocol) {
    return false;
  }
  if (!rule.wildcard) {
    return url.host === rule.host;
  }
  const suffix = `.${rule.host}`;
  if (!url.host.endsWith(suffix)) {
    return false;
  }
  const label = url.host.slice(0, -suffix.length);
  return LABEL_PATTERN.test(label);
}

/**
 * Reads ALLOWED_ORIGINS. In production a missing or empty value stops the
 * server from starting; elsewhere it falls back to the local front ends.
 * An invalid entry always stops it.
 */
export function parseAllowedOrigins(
  value: string | undefined,
  options: { production: boolean },
): OriginMatcher {
  const raw = value?.trim() ?? '';
  if (raw === '') {
    if (options.production) {
      throw new Error(
        'ALLOWED_ORIGINS is required in production (comma-separated origins).',
      );
    }
    return parseAllowedOrigins(DEV_ALLOWED_ORIGINS, { production: false });
  }

  const rules = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
    .map(parseRule);

  return (origin) => rules.some((rule) => matches(rule, origin));
}
