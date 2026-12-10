import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNative, scanFailure } from '@/client/native';

describe('native bridge helpers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is absent outside the Android app', () => {
    expect(getNative()).toBeNull();
    vi.stubGlobal('window', {});
    expect(getNative()).toBeNull();
  });

  it('only accepts the Android bridge object', () => {
    vi.stubGlobal('window', { MafiaNative: { platform: 'ios' } });
    expect(getNative()).toBeNull();
    const bridge = { platform: 'android', capabilities: {} };
    vi.stubGlobal('window', { MafiaNative: bridge });
    expect(getNative()).toBe(bridge);
  });

  it('maps scanner rejections to reasons the UI explains', () => {
    expect(scanFailure(Object.assign(new Error('permission_denied'), { code: 'permission_denied' }))).toBe('permission_denied');
    expect(scanFailure({ code: 'no_camera' })).toBe('no_camera');
    expect(scanFailure({ code: 'busy' })).toBe('busy');
    expect(scanFailure({ code: 'something_else' })).toBe('unknown');
    expect(scanFailure(new Error('x'))).toBe('unknown');
    expect(scanFailure(null)).toBe('unknown');
  });
});
