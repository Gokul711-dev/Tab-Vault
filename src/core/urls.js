// URL validation and normalisation. Only http(s) URLs are ever saved or restored.
export const MAX_URL_LENGTH = 4096;
const RESTORABLE_PROTOCOLS = new Set(['http:', 'https:']);
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Returns a URL object for restorable http(s) URLs, otherwise null. */
export function parseRestorableUrl(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value || value.length > MAX_URL_LENGTH || CONTROL_CHARS.test(value)) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!RESTORABLE_PROTOCOLS.has(url.protocol) || !url.hostname) return null;
  return url;
}

export function isRestorableUrl(raw) {
  return parseRestorableUrl(raw) !== null;
}

/** Normalised form used for duplicate detection: host case, default ports and trailing slash are ignored. */
export function normalizeUrl(raw) {
  const url = parseRestorableUrl(raw);
  if (!url) return null;
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url.href;
}

export function hostnameOf(raw) {
  const url = parseRestorableUrl(raw);
  return url ? url.hostname : '';
}

/** 'restricted' = a real non-web URL (chrome://, file:, etc.); 'invalid' = malformed/empty/too long. */
export function classifyTabUrl(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return { ok: false, reason: 'invalid' };
  if (parseRestorableUrl(raw)) return { ok: true };
  let protocol = null;
  try {
    protocol = new URL(raw.trim()).protocol;
  } catch {
    protocol = null;
  }
  const restricted = protocol !== null && !RESTORABLE_PROTOCOLS.has(protocol);
  return { ok: false, reason: restricted ? 'restricted' : 'invalid' };
}

/** Safe-to-log form: no query string, no fragment, truncated path. */
export function redactUrl(raw) {
  try {
    const url = new URL(String(raw).trim());
    if (!RESTORABLE_PROTOCOLS.has(url.protocol)) return `[${url.protocol.replace(':', '')} URL]`;
    const path = `${url.origin}${url.pathname}`.slice(0, 80);
    return url.search || url.hash ? `${path}?…` : path;
  } catch {
    return '[invalid URL]';
  }
}
