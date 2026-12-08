import type { Clock } from '../rooms/consultation-store';
import {
  CredentialLimits,
  GLOBAL_LIMIT,
  GLOBAL_WINDOW_MS,
  PER_CONSULTATION_LIMIT,
  PER_CONSULTATION_WINDOW_MS,
} from './credential-limits';

class FakeClock implements Clock {
  time = 1_000_000;
  now(): number {
    return this.time;
  }
  advance(ms: number): void {
    this.time += ms;
  }
}

describe('CredentialLimits', () => {
  it('uses the limits of decision D1', () => {
    expect(PER_CONSULTATION_LIMIT).toBe(10);
    expect(PER_CONSULTATION_WINDOW_MS).toBe(60_000);
    expect(GLOBAL_LIMIT).toBe(30);
    expect(GLOBAL_WINDOW_MS).toBe(3_600_000);
  });

  it('allows 10 per minute per consultation, then frees the window', () => {
    const clock = new FakeClock();
    const limits = new CredentialLimits(clock);
    for (let i = 0; i < 10; i++) {
      expect(limits.take('a').ok).toBe(true);
    }
    expect(limits.take('a')).toEqual({ ok: false, retryAfterSeconds: 60 });
    // Another consultation is not affected.
    expect(limits.take('b').ok).toBe(true);

    clock.advance(59_999);
    expect(limits.take('a').ok).toBe(false);
    clock.advance(1);
    expect(limits.take('a').ok).toBe(true);
  });

  it('allows 30 per hour in total, across consultations', () => {
    const clock = new FakeClock();
    const limits = new CredentialLimits(clock);
    for (let i = 0; i < 30; i++) {
      expect(limits.take(`consultation-${i}`).ok).toBe(true);
    }
    const refused = limits.take('consultation-new');
    expect(refused).toEqual({ ok: false, retryAfterSeconds: 3_600 });

    clock.advance(GLOBAL_WINDOW_MS - 1);
    expect(limits.take('consultation-new').ok).toBe(false);
    clock.advance(1);
    expect(limits.take('consultation-new').ok).toBe(true);
  });

  it('a refused request does not count', () => {
    const clock = new FakeClock();
    const limits = new CredentialLimits(clock, {
      perConsultation: 1,
      perConsultationWindowMs: 1_000,
      global: 2,
      globalWindowMs: 10_000,
    });
    expect(limits.take('a').ok).toBe(true);
    expect(limits.take('a').ok).toBe(false);
    expect(limits.take('a').ok).toBe(false);
    // Only one was counted globally, so another consultation still gets one.
    expect(limits.take('b').ok).toBe(true);
    expect(limits.take('c').ok).toBe(false);
  });
});
