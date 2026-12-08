import { describe, expect, it } from 'vitest';
import {
  calculateSlaHours,
  classifyComplaintOffline,
  detectDuplicatesOffline,
} from '../src/utils/civicTriage';

describe('civicTriage offline engine', () => {
  it('classifies road pothole hazards and assigns High priority', () => {
    const res = classifyComplaintOffline({
      title: 'Deep pothole hazard on arterial road near Oak Ave',
      description: 'Vehicles swerve around deep asphalt crater near Oak Avenue.',
      location: '412 Oak Avenue',
    });
    expect(res.category).toBe('Potholes & Roads');
    expect(res.suggestedPriority).toBe('High');
    expect(res.recommendedDepartment).toBe('Public Works & Roads');
    expect(res.slaHours).toBe(24);
    expect(res.triageSource).toBe('offline-fallback');
  });

  it('escalates school or live wire emergencies to Critical 4h SLA', () => {
    const res = classifyComplaintOffline({
      title: 'Sparking streetlight pole with live wire outside school gate',
      description: 'Exposed sparking electrical pole beside elementary school crosswalk.',
      location: 'Maple Street School Gate',
    });
    expect(res.suggestedPriority).toBe('Critical');
    expect(res.slaHours).toBe(4);
    expect(calculateSlaHours('Medium')).toBe(72);
    expect(calculateSlaHours('Low')).toBe(168);
  });

  it('flags repetitive gibberish submissions as suspicious', () => {
    const res = classifyComplaintOffline({
      title: 'asdfasdf test aaaaaa',
      description: 'qwerty spam report with repetitive characters aaaaaaa.',
      location: 'Downtown',
    });
    expect(res.isSuspicious).toBe(true);
    expect(res.suspiciousReason.length).toBeGreaterThan(10);
  });

  it('detects high-overlap active duplicate complaints deterministically', () => {
    const result = detectDuplicatesOffline(
      {
        title: 'Water pipe leak near 118 Cedar Street sidewalk',
        description: 'Water pooling out of sunken meter vault at 118 Cedar Street.',
        location: '118 Cedar Street',
        category: 'Water Leakage',
      },
      [
        {
          id: 'cmp_water_1',
          title: 'Pressurized water leak from 118 Cedar Street sidewalk meter',
          category: 'Water Leakage',
          location: '118 Cedar Street',
          description: 'Water pooling from sunken meter vault across sidewalk.',
        },
      ]
    );
    expect(result.isDuplicate).toBe(true);
    expect(result.matchedComplaintId).toBe('cmp_water_1');
    expect(result.similarityScore).toBeGreaterThanOrEqual(55);
  });
});
