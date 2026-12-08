import { describe, expect, it } from 'vitest';
import { containsPii, sanitizePii } from '../src/utils/piiSanitizer';

describe('piiSanitizer', () => {
  it('masks Indian phone numbers including +91 and spaced formats', () => {
    const raw = 'Call +91 98765 43210 or 9123456789 for gate delivery';
    const clean = sanitizePii(raw);
    expect(clean).not.toContain('98765');
    expect(clean).not.toContain('9123456789');
    expect(clean).toContain('[PHONE_REDACTED]');
  });

  it('masks UPI handles across @okaxis, @ybl, and @upi providers', () => {
    const raw = 'Pay via ramesh@okaxis or priya.sharma@ybl or farmer@upi';
    const clean = sanitizePii(raw);
    expect(clean).not.toContain('@okaxis');
    expect(clean).not.toContain('@ybl');
    expect(clean).not.toContain('@upi');
    expect(clean).toBe(
      'Pay via [UPI_REDACTED] or [UPI_REDACTED] or [UPI_REDACTED]'
    );
  });

  it('masks email addresses while preserving dietary instructions', () => {
    const raw = 'Organic palak for household; contact buyer.one@example.com';
    const clean = sanitizePii(raw);
    expect(clean).toContain('[EMAIL_REDACTED]');
    expect(clean).toContain('Organic palak');
    expect(clean).not.toContain('buyer.one@example.com');
  });

  it('strips HTML tags and enforces maximum input length caps', () => {
    const raw =
      '<script>alert(1)</script><b>Fresh</b> ' + 'tomato '.repeat(120);
    const clean = sanitizePii(raw, 120);
    expect(clean).not.toContain('<script>');
    expect(clean).not.toContain('<b>');
    expect(clean.length).toBeLessThanOrEqual(120);
    expect(containsPii('user@okaxis')).toBe(true);
    expect(containsPii('Fresh greens only')).toBe(false);
  });
});
