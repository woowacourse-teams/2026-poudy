const CREDENTIAL_KEY =
  "(?:authorization|cookie|set-cookie|x-api-key|api[_ -]?key|api[_ -]?token|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|private[_ -]?key|token|password|secret|sig|signature|x-amz-signature)";

const URL_CREDENTIALS_RE = /(https?:\/\/)([^/\s@:]+:[^/\s@]+)@/gi;
const URL_QUERY_CRED_RE = new RegExp(`([?&#]${CREDENTIAL_KEY}=)([^&#\\s]+)`, "gi");
const KV_CRED_RE = new RegExp(`(\\b${CREDENTIAL_KEY}\\b\\s*[:=]\\s*["']?)(?!\\[redacted\\])([^"'\\s,;\\]}]+)`, "gi");
const POSTHOG_TOKEN_RE = /\bph[a-z]_[A-Za-z0-9_-]{20,}\b/g;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-])\d{3,4}[\s.-]\d{4}\b/g;
const IPV4_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const CARD_RE = /\b(?:\d[ -]*?){13,19}\b/g;

export const DEFAULT_MAX_TEXT_LENGTH = 2_048;

export const redactFreeText = (input: string, maxLength = DEFAULT_MAX_TEXT_LENGTH): string => {
  const redacted = input
    .replace(URL_CREDENTIALS_RE, "$1[redacted]@")
    .replace(URL_QUERY_CRED_RE, "$1[redacted]")
    .replace(KV_CRED_RE, "$1[redacted]")
    .replace(POSTHOG_TOKEN_RE, "[redacted]")
    .replace(EMAIL_RE, "[redacted]")
    .replace(PHONE_RE, "[redacted]")
    .replace(IPV4_RE, "[redacted]")
    .replace(CARD_RE, "[redacted]");

  return redacted.length > maxLength ? redacted.slice(0, maxLength) : redacted;
};
