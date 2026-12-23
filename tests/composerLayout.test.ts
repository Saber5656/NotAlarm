import assert from 'node:assert/strict';
import test from 'node:test';

import {
  doesComposerContentOverflow,
  getWeekdayColumnCount,
  shouldScrollAlarmComposer,
  shouldScrollComposerChrome,
} from '../src/composerLayout';
import { blockIn, read } from './support/source';

const COMPOSER = 'src/ui/AlarmComposerModal.tsx';

test('form enables scrolling when keyboard reduces its measured viewport', () => {
  assert.equal(doesComposerContentOverflow(220, 400), false);
  assert.equal(doesComposerContentOverflow(220, 150), true);
  assert.equal(doesComposerContentOverflow(220, 400), false);
});

test('content growth from input errors enables scrolling without viewport resize', () => {
  assert.equal(doesComposerContentOverflow(140, 160), false);
  assert.equal(doesComposerContentOverflow(190, 160), true);
  assert.equal(doesComposerContentOverflow(160.5, 160), false);
  assert.equal(doesComposerContentOverflow(190, 0), false);
});

test('weekdays fit seven 44pt targets or deliberately wrap four plus three', () => {
  assert.equal(getWeekdayColumnCount(332), 7);
  assert.equal(getWeekdayColumnCount(331), 4);
  assert.equal(getWeekdayColumnCount(317), 4);
});

test('standard phone layout keeps the alarm composer fixed', () => {
  assert.equal(shouldScrollAlarmComposer(844, 390, 1), false);
});

test('compact screens use scrolling as a safety fallback', () => {
  assert.equal(shouldScrollAlarmComposer(667, 375, 1), true);
  assert.equal(shouldScrollAlarmComposer(844, 320, 1), true);
});

test('large text uses scrolling so controls remain reachable', () => {
  assert.equal(shouldScrollAlarmComposer(844, 390, 1.31), true);
});

test('tabs and summary scroll with the form only when pinning them would starve it', () => {
  // iPhone SE and Pro at ordinary text sizes keep the familiar pinned layout.
  assert.equal(shouldScrollComposerChrome(667, 1), false);
  assert.equal(shouldScrollComposerChrome(844, 1.3), false);
  // Accessibility text on any phone, and a display-zoomed SE (320x568).
  assert.equal(shouldScrollComposerChrome(844, 1.31), true);
  assert.equal(shouldScrollComposerChrome(874, 3.12), true);
  assert.equal(shouldScrollComposerChrome(568, 1), true);
});

// Structural checks: tsx cannot run native layout. The rendered result is
// verified separately in the simulator.
test('the sheet has a definite height in every mode so the flex form cannot collapse', () => {
  // A flex: 1 ScrollView inside a sheet with only maxHeight resolves to 0pt.
  assert.match(
    read(COMPOSER),
    /usesScrollableFallback \? styles\.sheetCompact : styles\.sheetFixed/,
  );
  assert.match(blockIn(COMPOSER, '  sheetFixed: {', '\n  },'), /\bheight: '88%'/);
  const compact = blockIn(COMPOSER, '  sheetCompact: {', '\n  },');
  assert.match(compact, /\bheight: '100%'/);
  assert.match(compact, /\bmaxHeight: '100%'/);
});

test('large text moves subtitle, tabs, summary and errors into the scroll, never save or close', () => {
  // The newline skips the `useRef<ScrollView>` type argument.
  const scroll = blockIn(COMPOSER, '<ScrollView\n', '</ScrollView>');
  assert.match(scroll, /scrollsChrome \? \(\s*<>\s*\{subtitle\}\s*\{sectionTabs\}/);
  assert.match(scroll, /scrollsChrome \? statusContent : null/);
  assert.doesNotMatch(scroll, /onPress=\{onSubmit\}|onPress=\{closeIfIdle\}/);

  const source = read(COMPOSER);
  const pinnedTop = source.slice(
    source.indexOf('<View style={styles.sheetHeader}>'),
    source.indexOf('<ScrollView\n'),
  );
  assert.match(pinnedTop, /scrollsChrome \? null : subtitle/);
  assert.match(pinnedTop, /scrollsChrome \? null : sectionTabs/);
  assert.match(
    source.slice(source.indexOf('</ScrollView>')),
    /scrollsChrome \? null : statusContent/,
  );
});

test('direct entry and submit errors are scrolled into view', () => {
  const reveal = blockIn(COMPOSER, 'const revealTimeEditor', 'const revealNotice');
  assert.match(reveal, /scrollTo\(/);
  // Re-run when the keyboard resizes the viewport or an input error appears.
  assert.match(
    read(COMPOSER),
    /\[formViewportHeight, hasTimeInputError, isTimeEditing\]/,
  );
  assert.match(
    blockIn(COMPOSER, 'const revealNotice', 'const closeIfIdle'),
    /scrollToEnd\(/,
  );
});

test('large text gives repeat choices and weekdays room for their labels', () => {
  assert.match(read(COMPOSER), /stacked=\{usesLargeText\}/);
  assert.match(read(COMPOSER), /usesLargeText && styles\.weekdayButtonLargeText/);
  const weekday = blockIn(COMPOSER, '  weekdayButtonLargeText: {', '\n  },');
  assert.match(weekday, /width: 'auto'/);
  assert.match(weekday, /height: 'auto'/);
  assert.match(weekday, /minWidth: 44/);
  assert.match(weekday, /minHeight: 44/);
});
