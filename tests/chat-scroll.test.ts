import { describe, expect, it } from 'vitest';
import {
  CHAT_BOTTOM_REARM_PX,
  didScrollUp,
  distanceFromBottom,
  isNearBottom,
  resolveScrollFollow,
} from '../src/app/chat-scroll.js';

function metrics(scrollHeight: number, scrollTop: number, clientHeight = 600) {
  return { scrollHeight, scrollTop, clientHeight };
}

describe('chat scroll follow rules', () => {
  it('measures bottom distance with clamping and the 24px rearm threshold', () => {
    expect(distanceFromBottom(metrics(2000, 1400))).toBe(0);
    expect(distanceFromBottom(metrics(2000, 1200))).toBe(200);
    expect(distanceFromBottom(metrics(2000, 1500))).toBe(0);
    expect(isNearBottom(metrics(2000, 2000 - 600 - CHAT_BOTTOM_REARM_PX))).toBe(true);
    expect(isNearBottom(metrics(2000, 2000 - 600 - CHAT_BOTTOM_REARM_PX - 1))).toBe(false);
  });

  it('detects upward movement beyond the epsilon and ignores tiny jitter', () => {
    expect(didScrollUp(500, 499)).toBe(false);
    expect(didScrollUp(500, 498)).toBe(true);
    expect(didScrollUp(500, 600)).toBe(false);
  });

  it('keeps following on its own programmatic scroll and never rearms a stationary paused view', () => {
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 1100),
        previousTop: 1000,
        programmatic: true,
        following: true,
        userUpIntent: false,
      }),
    ).toEqual({ following: true, away: false });
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 2400),
        previousTop: 2400,
        programmatic: true,
        following: false,
        userUpIntent: false,
      }),
    ).toEqual({ following: false, away: true });
  });

  it('pauses immediately when a following user scrolls up and stays paused above bottom', () => {
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 900),
        previousTop: 1000,
        programmatic: false,
        following: true,
        userUpIntent: false,
      }),
    ).toEqual({ following: false, away: true });
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 1100),
        previousTop: 1000,
        programmatic: false,
        following: false,
        userUpIntent: false,
      }),
    ).toEqual({ following: false, away: true });
  });

  it('pauses on upward user intent even at or before the position moves', () => {
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 1000),
        previousTop: 1000,
        programmatic: false,
        following: true,
        userUpIntent: true,
      }),
    ).toEqual({ following: false, away: true });
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 2400),
        previousTop: 2400,
        programmatic: false,
        following: true,
        userUpIntent: true,
      }),
    ).toEqual({ following: false, away: true });
  });

  it('pauses when a following scroll moves upward even if still inside the 24px bottom zone', () => {
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 2398),
        previousTop: 2400,
        programmatic: false,
        following: true,
        userUpIntent: false,
      }),
    ).toEqual({ following: false, away: true });
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 2398),
        previousTop: 2398,
        programmatic: false,
        following: false,
        userUpIntent: false,
      }),
    ).toEqual({ following: false, away: true });
  });

  it('resumes only when the position really moves back into the bottom threshold', () => {
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 2390),
        previousTop: 1800,
        programmatic: false,
        following: false,
        userUpIntent: false,
      }),
    ).toEqual({ following: true, away: false });
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 2390),
        previousTop: 2390,
        programmatic: false,
        following: false,
        userUpIntent: false,
      }),
    ).toEqual({ following: false, away: true });
  });

  it('resumes when the user scrolls back to the bottom over a stale programmatic marker', () => {
    expect(
      resolveScrollFollow({
        metrics: metrics(3000, 2400),
        previousTop: 1800,
        programmatic: true,
        following: false,
        userUpIntent: false,
      }),
    ).toEqual({ following: true, away: false });
  });

  it('never pauses on content growth when the position stays put', () => {
    expect(
      resolveScrollFollow({
        metrics: metrics(3200, 1000),
        previousTop: 1000,
        programmatic: false,
        following: true,
        userUpIntent: false,
      }),
    ).toEqual({ following: true, away: false });
  });
});
