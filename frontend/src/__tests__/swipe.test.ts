import { describe, expect, it } from 'vitest';
import { swipeDirection } from '../swipe';

const at = (x: number, y: number, time: number) => ({ x, y, time });

describe('swipeDirection', () => {
  const W = 390;
  it('reads a quick sideways move as a swipe', () => {
    expect(swipeDirection(at(300, 400, 0), at(150, 420, 250), W)).toBe('left');
    expect(swipeDirection(at(100, 400, 0), at(260, 380, 250), W)).toBe('right');
  });
  it('leaves scrolling, short moves and slow drags alone', () => {
    expect(swipeDirection(at(200, 600, 0), at(120, 300, 250), W)).toBeNull(); // mostly vertical
    expect(swipeDirection(at(200, 400, 0), at(160, 400, 100), W)).toBeNull(); // too short
    expect(swipeDirection(at(300, 400, 0), at(100, 400, 1500), W)).toBeNull(); // too slow
  });
  it('leaves the screen edges to the system back gesture', () => {
    expect(swipeDirection(at(10, 400, 0), at(200, 400, 200), W)).toBeNull();
    expect(swipeDirection(at(380, 400, 0), at(200, 400, 200), W)).toBeNull();
  });
});
