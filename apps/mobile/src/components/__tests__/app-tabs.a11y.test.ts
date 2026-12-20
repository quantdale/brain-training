import { describe, expect, it } from '@jest/globals';

import { nativeTabLabelFontSize } from '@/components/app-tabs';

describe('native tab label sizing', () => {
  it('uses the game-world dock label size at normal text settings', () => {
    expect(nativeTabLabelFontSize(1)).toBe(11);
    expect(nativeTabLabelFontSize(1.4)).toBe(11);
  });

  it('uses the compact five-item dock label size at large system text', () => {
    expect(nativeTabLabelFontSize(1.5)).toBe(10);
    expect(nativeTabLabelFontSize(2)).toBe(10);
  });
});
