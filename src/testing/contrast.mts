/** The contrast ratio WCAG gives two `#rrggbb` colours, written out here rather than imported from what tests check. */
export function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
      const c = parseInt(hex.slice(at, at + 2), 16) / 255;

      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });

    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };

  const [lo, hi] = [lum(a), lum(b)].sort((x, y) => x - y);

  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}
