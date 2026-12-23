/// <reference types="node" />

import assert from 'node:assert/strict';
import test from 'node:test';

import { HOME_COLORS, NOTICE_COLORS } from '../src/ui/tokens';
import { blockIn, read } from './support/source';

type Rgba = [number, number, number, number];

function parse(color: string): Rgba {
  if (color.startsWith('#')) {
    const hex = color.slice(1);
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      1,
    ];
  }
  const parts = color.match(/[\d.]+/g)!.map(Number);
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

function over(top: Rgba, bottom: [number, number, number]) {
  return [0, 1, 2].map(
    (i) => top[i] * top[3] + bottom[i] * (1 - top[3]),
  ) as [number, number, number];
}

function luminance([r, g, b]: [number, number, number]): number {
  const [lr, lg, lb] = [r, g, b].map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(
  foreground: string,
  background: string,
  photo: [number, number, number],
): number {
  const bg = over(parse(background), photo);
  const fgRgba = parse(foreground);
  const fg = over(fgRgba, bg);
  const [light, dark] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

const WHITE_PHOTO: [number, number, number] = [255, 255, 255];
const BLACK_PHOTO: [number, number, number] = [0, 0, 0];

test('summary card small text keeps 4.5:1 over a white or black photo', () => {
  for (const photo of [WHITE_PHOTO, BLACK_PHOTO]) {
    for (const [name, color] of Object.entries(HOME_COLORS.summaryText)) {
      assert.ok(
        contrast(color, HOME_COLORS.summaryBackdrop, photo) >= 4.5,
        `summary ${name} ${color}`,
      );
    }
    assert.ok(
      contrast(
        HOME_COLORS.progressFill,
        HOME_COLORS.progressTrack,
        photo,
      ) >= 3,
      'progress fill vs track',
    );
  }
});

test('list panel small text keeps 4.5:1 over a white or black photo', () => {
  for (const photo of [WHITE_PHOTO, BLACK_PHOTO]) {
    for (const [name, color] of Object.entries(HOME_COLORS.listText)) {
      assert.ok(
        contrast(color, HOME_COLORS.listBackdrop, photo) >= 4.5,
        `list ${name} ${color}`,
      );
    }
  }
});

test('summary card small text keeps 4.5:1 with Reduce Transparency on', () => {
  assert.match(HOME_COLORS.summarySolid, /^#[0-9A-F]{6}$/i, 'opaque surface');
  for (const [name, color] of Object.entries(HOME_COLORS.summaryText)) {
    assert.ok(
      contrast(color, HOME_COLORS.summarySolid, BLACK_PHOTO) >= 4.5,
      `summary ${name} ${color}`,
    );
  }
});

test('notice text and error code keep 4.5:1 in every tone, translucent or solid', () => {
  for (const tone of ['neutral', 'success', 'warning', 'danger'] as const) {
    for (const name of ['text', 'code'] as const) {
      const color = NOTICE_COLORS[name];
      for (const photo of [WHITE_PHOTO, BLACK_PHOTO]) {
        const ratio = contrast(color, NOTICE_COLORS.backdrop[tone], photo);
        assert.ok(ratio >= 4.5, `${tone} ${name} over ${photo}: ${ratio.toFixed(2)}`);
      }
      assert.match(NOTICE_COLORS.solid[tone], /^#[0-9A-F]{6}$/i, 'opaque surface');
      const solid = contrast(color, NOTICE_COLORS.solid[tone], BLACK_PHOTO);
      assert.ok(solid >= 4.5, `${tone} ${name} solid: ${solid.toFixed(2)}`);
    }
  }
});

test('the list device notice keeps 4.5:1', () => {
  for (const photo of [WHITE_PHOTO, BLACK_PHOTO]) {
    assert.ok(
      contrast(
        HOME_COLORS.deviceNotice.text,
        HOME_COLORS.deviceNotice.backdrop,
        photo,
      ) >= 4.5,
    );
  }
});

// The ratios above only hold on screen if the backdrop is really drawn. The
// system glass ignores `fallbackColor` and its tint guarantees no contrast.
test('native glass draws the contrast backdrop beneath its content', () => {
  const native = blockIn(
    'src/ui/GlassSurface.tsx',
    'if (nativeLiquidGlassAvailable) {',
    '</GlassView>',
  );
  assert.match(native, /\{contrastLayer\}\s*\{children\}/);
  const blur = blockIn('src/ui/GlassSurface.tsx', '<BlurView', '</BlurView>');
  assert.match(blur, /\{contrastLayer\}/);
});

test('every home surface that holds small text asks for the contrast backdrop', () => {
  for (const file of [
    'src/ui/screens/NextAlarmCard.tsx',
    'src/ui/screens/IdleCard.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /contrastBackdrop=\{HOME_COLORS\.summaryBackdrop\}/, file);
    assert.match(source, /reducedTransparencyColor=\{HOME_COLORS\.summarySolid\}/, file);
  }
  const notice = read('src/ui/NoticeBanner.tsx');
  assert.match(notice, /contrastBackdrop=\{NOTICE_COLORS\.backdrop\[notice\.tone\]\}/);
  assert.match(notice, /reducedTransparencyColor=\{NOTICE_COLORS\.solid\[notice\.tone\]\}/);
  assert.match(notice, /color: NOTICE_COLORS\.code/);
  // Translucent small text would fall below the checked token ratios.
  assert.match(
    blockIn('src/ui/screens/IdleCard.tsx', '  idleText: {', '  },'),
    /color: HOME_COLORS\.summaryText\.status/,
  );
  assert.doesNotMatch(
    blockIn('src/ui/screens/NextAlarmCard.tsx', '  errorCodeInline: {', '  },'),
    /opacity/,
  );
});
