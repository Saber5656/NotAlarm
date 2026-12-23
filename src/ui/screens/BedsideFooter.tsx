import { StyleSheet, Text, View } from 'react-native';

import type { BedsideGuidance } from '../../bedsideMode';
import type { TextContext } from '../../i18n';
import { BEDSIDE_FOOTER_COLORS } from '../tokens';

interface BedsideFooterProps {
  text: TextContext;
  bedsideGuidance: BedsideGuidance;
  /** Part of the scrolling content (large text) instead of pinned below it. */
  inline: boolean;
}

/**
 * At standard text sizes it is pinned outside the frame: visible on first view
 * and, as a flex sibling, taking its height from the content instead of
 * covering it. At large text the caller places it inside the scrolling frame,
 * where it follows Dynamic Type without a cap and can always be read in full.
 */

export function BedsideFooter({
  text,
  bedsideGuidance,
  inline,
}: BedsideFooterProps) {
  const { messages } = text;
  return (
    <View style={inline ? styles.footerInline : styles.footerDock}>
      <View
        accessible
        accessibilityLabel={messages.composer.bedsideNote(
          bedsideGuidance.title,
          bedsideGuidance.detail,
        )}
        style={styles.footerNote}
        testID="bedside-guidance"
      >
        <View style={styles.footerDot} />
        <View style={inline ? styles.footerCopyInline : styles.footerCopy}>
          <Text style={styles.footerTitle}>{bedsideGuidance.title}</Text>
          <Text style={styles.footerText}>{bedsideGuidance.detail}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footerDock: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingBottom: 5,
  },
  footerInline: {
    // The frame already supplies the width limit and side padding.
    marginTop: 10,
  },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: BEDSIDE_FOOTER_COLORS.backdrop,
  },
  footerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#91D8CC',
  },
  footerCopy: {
    flexShrink: 1,
  },
  footerCopyInline: {
    // A definite width, so the wrapped height is measured at that width.
    flex: 1,
  },
  footerTitle: {
    color: BEDSIDE_FOOTER_COLORS.title,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  footerText: {
    color: BEDSIDE_FOOTER_COLORS.detail,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
});
