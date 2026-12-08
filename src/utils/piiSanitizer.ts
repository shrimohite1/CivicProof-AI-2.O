const MAX_COMPLAINT_TEXT_LENGTH = 5000;

const HTML_TAG_REGEX = /<[^>]*>/g;
const COLLAPSE_WHITESPACE_REGEX = /\s+/g;
const AADHAAR_ID_REGEX = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g;
const INDIAN_PHONE_REGEX = /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g;
const UPI_HANDLE_REGEX =
  /\b[a-zA-Z0-9._-]+@(?:okaxis|okicici|oksbi|okhdfcbank|ybl|upi|paytm|ibl|axl|apl)\b/gi;
const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;

/**
 * Strips HTML markup, normalizes whitespace, and enforces a maximum character cap.
 */
export function stripHtmlAndCap(
  input: string,
  maxLength = MAX_COMPLAINT_TEXT_LENGTH
): string {
  if (!input) return '';
  const limit = Math.max(1, Math.min(MAX_COMPLAINT_TEXT_LENGTH, Math.floor(maxLength)));
  return input
    .replace(HTML_TAG_REGEX, ' ')
    .replace(COLLAPSE_WHITESPACE_REGEX, ' ')
    .trim()
    .slice(0, limit);
}

function replaceWithIndexedToken(
  text: string,
  pattern: RegExp,
  prefix: string
): string {
  let index = 0;
  return text.replace(pattern, () => {
    index += 1;
    return `[${prefix}_${index}]`;
  });
}

/**
 * Masks Indian mobile numbers, 12-digit Aadhaar/ID patterns, UPI handles,
 * and email addresses with indexed placeholders before external API calls.
 */
export function sanitizePii(
  input: string,
  maxLength = MAX_COMPLAINT_TEXT_LENGTH
): string {
  if (!input) return '';
  const stripped = stripHtmlAndCap(input, maxLength);
  const withoutIds = replaceWithIndexedToken(stripped, AADHAAR_ID_REGEX, 'ID');
  const withoutPhones = replaceWithIndexedToken(withoutIds, INDIAN_PHONE_REGEX, 'PHONE');
  const withoutUpi = replaceWithIndexedToken(withoutPhones, UPI_HANDLE_REGEX, 'UPI');
  const withoutEmails = replaceWithIndexedToken(withoutUpi, EMAIL_REGEX, 'EMAIL');
  return withoutEmails.slice(0, Math.max(1, Math.floor(maxLength)));
}
