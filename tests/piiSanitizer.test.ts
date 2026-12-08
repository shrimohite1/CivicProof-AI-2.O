import { describe, expect, it } from 'vitest';
import { sanitizePii, stripHtmlAndCap } from '../src/utils/piiSanitizer';

describe('piiSanitizer', () => {
  it('masks Indian +91 and 10-digit mobile numbers deterministically', () => {
    const input = 'Call +91 98765 43210 or 9123456789 near Ward 4.';
    const output = sanitizePii(input);
    expect(output).toContain('[PHONE_1]');
    expect(output).toContain('[PHONE_2]');
    expect(output).not.toContain('98765');
    expect(output).not.toContain('9123456789');
  });

  it('masks 12-digit Aadhaar/ID numbers before external API dispatch', () => {
    const input = 'Resident ID 4512 8899 1234 witnessed broken water main.';
    const output = sanitizePii(input);
    expect(output).toContain('[ID_1]');
    expect(output).not.toContain('4512');
  });

  it('masks UPI handles and email addresses cleanly', () => {
    const input = 'Send update to ramesh.k@okaxis or ramesh.kumar@example.org immediately.';
    const output = sanitizePii(input);
    expect(output).toContain('[UPI_1]');
    expect(output).toContain('[EMAIL_1]');
    expect(output).not.toContain('@okaxis');
    expect(output).not.toContain('example.org');
  });

  it('strips HTML tags and caps input to 5000 characters', () => {
    const htmlInput = `<script>alert('xss')</script><b>Broken streetlight</b> ${'a'.repeat(5500)}`;
    const cleaned = stripHtmlAndCap(htmlInput);
    expect(cleaned).not.toContain('<script>');
    expect(cleaned).not.toContain('<b>');
    expect(cleaned.length).toBeLessThanOrEqual(5000);
  });
});
