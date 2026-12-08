const DEFAULT_MAX_INPUT_LENGTH = 500;

const HTML_TAG_REGEX = /<[^>]*>/g;
const UPI_HANDLE_REGEX =
  /\b[a-zA-Z0-9._-]+@(?:okaxis|okicici|oksbi|okhdfcbank|ybl|upi|paytm|ibl|axl|apl)\b/gi;
const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
const INDIAN_PHONE_REGEX =
  /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g;
const COLLAPSE_SPACES_REGEX = /\s+/g;

/**
 * Strips HTML markup, normalizes whitespace, and caps input string length.
 */
export function stripHtmlAndCap(
  input: string,
  maxLength = DEFAULT_MAX_INPUT_LENGTH
): string {
  const safeLimit = Math.max(1, Math.floor(maxLength));
  const withoutTags = input.replace(HTML_TAG_REGEX, ' ');
  return withoutTags
    .replace(COLLAPSE_SPACES_REGEX, ' ')
    .trim()
    .slice(0, safeLimit);
}

/**
 * Sanitizes user-supplied text before it leaves the client or reaches AI models
 * by stripping HTML tags and redacting Indian mobile numbers, UPI IDs, and emails.
 */
export function sanitizePii(
  input: string,
  maxLength = DEFAULT_MAX_INPUT_LENGTH
): string {
  if (!input) {
    return '';
  }

  const cleaned = stripHtmlAndCap(input, maxLength);
  return cleaned
    .replace(UPI_HANDLE_REGEX, '[UPI_REDACTED]')
    .replace(EMAIL_REGEX, '[EMAIL_REDACTED]')
    .replace(INDIAN_PHONE_REGEX, '[PHONE_REDACTED]')
    .slice(0, Math.max(1, Math.floor(maxLength)));
}

const UPI_CHECK_REGEX =
  /\b[a-zA-Z0-9._-]+@(?:okaxis|okicici|oksbi|okhdfcbank|ybl|upi|paytm|ibl|axl|apl)\b/i;
const EMAIL_CHECK_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/;
const INDIAN_PHONE_CHECK_REGEX = /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/;

/**
 * Checks whether a raw string contains detectable PII patterns prior to masking.
 */
export function containsPii(input: string): boolean {
  if (!input) {
    return false;
  }
  return (
    UPI_CHECK_REGEX.test(input) ||
    EMAIL_CHECK_REGEX.test(input) ||
    INDIAN_PHONE_CHECK_REGEX.test(input)
  );
}
