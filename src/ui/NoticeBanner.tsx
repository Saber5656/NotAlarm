import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  NOTICE_CLOSE_MIN_SIZE,
  NOTICE_OFFSCREEN_Y,
  clampNoticeSwipeOffset,
  shouldCaptureNoticeSwipe,
  shouldDismissNoticeSwipe,
} from '../noticeGesture';
import type { NoticeTone } from '../noticeTone';
import { isLargeText } from '../screenScroll';
import { GlassSurface } from './GlassSurface';
import { useText } from './I18nContext';
import { NOTICE_COLORS } from './tokens';
import { useReducedMotion } from './useReducedMotion';

export type { NoticeTone };

export interface AppNotice {
  text: string;
  tone: NoticeTone;
  /** Secondary detail for reports; the sentence in `text` stands on its own. */
  code?: string;
}

interface NoticeBannerProps {
  notice: AppNotice | null;
  onDismiss: () => void;
}

/** Share of the window a large-text notice may take before its text scrolls. */
const NOTICE_TEXT_MAX_HEIGHT_RATIO = 0.4;

const TINT_COLORS: Record<NoticeTone, string> = {
  neutral: '#E9EDFFB8',
  success: '#BDEFE1B8',
  warning: '#FFE7A8C4',
  danger: '#FFC7C2C4',
};

const SYMBOLS: Record<NoticeTone, string> = {
  neutral: 'i',
  success: '✓',
  warning: '!',
  danger: '!',
};

const NOTICE_SPRING_CONFIG = {
  damping: 20,
  mass: 0.82,
  stiffness: 230,
  useNativeDriver: true,
} as const;

export function NoticeBanner({ notice, onDismiss }: NoticeBannerProps) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { messages } = useText();
  const { fontScale, height: windowHeight } = useWindowDimensions();
  // A long warning at the largest sizes is taller than a small screen.
  const scrollsText = isLargeText(fontScale);
  const translateY = useRef(
    new Animated.Value(NOTICE_OFFSCREEN_Y),
  ).current;
  const gestureStartY = useRef(0);
  const noticeScrollRef = useRef<ScrollView>(null);

  // A repeated failure may publish a new notice with identical text and code.
  // A clock tick keeps the same object and must not interrupt reading.
  useLayoutEffect(() => {
    noticeScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [notice]);

  useEffect(() => {
    if (!notice || Platform.OS !== 'ios') {
      return;
    }

    AccessibilityInfo.announceForAccessibilityWithOptions(notice.text, {
      queue: notice.tone !== 'danger',
    });
  }, [notice?.text, notice?.tone]);

  useEffect(() => {
    if (!notice) {
      return;
    }

    translateY.stopAnimation();
    if (reduceMotion) {
      translateY.setValue(0);
      return;
    }

    translateY.setValue(NOTICE_OFFSCREEN_Y);
    Animated.spring(translateY, {
      ...NOTICE_SPRING_CONFIG,
      toValue: 0,
    }).start();
  }, [notice?.text, notice?.tone, reduceMotion, translateY]);

  const dismiss = useCallback(() => {
    translateY.stopAnimation();
    if (reduceMotion) {
      onDismiss();
      return;
    }

    Animated.timing(translateY, {
      duration: 180,
      toValue: NOTICE_OFFSCREEN_Y,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        onDismiss();
      }
    });
  }, [onDismiss, reduceMotion, translateY]);

  const restorePosition = useCallback(() => {
    translateY.stopAnimation();
    if (reduceMotion) {
      translateY.setValue(0);
      return;
    }

    Animated.spring(translateY, {
      ...NOTICE_SPRING_CONFIG,
      toValue: 0,
    }).start();
  }, [reduceMotion, translateY]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gestureState) =>
          notice !== null &&
          // An upward drag scrolls the text then; the close button dismisses.
          !scrollsText &&
          shouldCaptureNoticeSwipe(gestureState.dx, gestureState.dy),
        onPanResponderGrant: () => {
          translateY.stopAnimation((currentValue) => {
            gestureStartY.current = currentValue;
          });
        },
        onPanResponderMove: (_, gestureState) => {
          translateY.setValue(
            clampNoticeSwipeOffset(
              gestureStartY.current + gestureState.dy,
            ),
          );
        },
        onPanResponderRelease: (_, gestureState) => {
          if (
            shouldDismissNoticeSwipe(gestureState.dy, gestureState.vy)
          ) {
            dismiss();
            return;
          }
          restorePosition();
        },
        onPanResponderTerminate: restorePosition,
        onPanResponderTerminationRequest: () => true,
      }),
    [dismiss, notice, restorePosition, scrollsText, translateY],
  );

  if (!notice) {
    return null;
  }

  const copy = (
    <>
      <Text style={styles.text}>{notice.text}</Text>
      {notice.code ? (
        <Text
          accessibilityLabel={`${messages.common.errorCode} ${notice.code}`}
          selectable
          style={styles.code}
          testID="notice-error-code"
        >
          {notice.code}
        </Text>
      ) : null}
    </>
  );

  return (
    <View
      pointerEvents="box-none"
      style={[styles.host, { top: insets.top + 6 }]}
    >
      <Animated.View
        {...panResponder.panHandlers}
        style={[styles.motion, { transform: [{ translateY }] }]}
        testID="notice-banner-motion"
      >
        <GlassSurface
          accessibilityLiveRegion={
            notice.tone === 'danger' ? 'assertive' : 'polite'
          }
          accessibilityRole={notice.tone === 'danger' ? 'alert' : undefined}
          contrastBackdrop={NOTICE_COLORS.backdrop[notice.tone]}
          glassEffectStyle="regular"
          intensity={92}
          reducedTransparencyColor={NOTICE_COLORS.solid[notice.tone]}
          style={[styles.banner, styles[`banner_${notice.tone}`]]}
          tintColor={TINT_COLORS[notice.tone]}
        >
          {!scrollsText && (
            <View
              accessible={false}
              pointerEvents="none"
              style={styles.swipeCue}
            />
          )}
          <View style={[styles.symbol, styles[`symbol_${notice.tone}`]]}>
            <Text
              accessibilityElementsHidden
              allowFontScaling={false}
              importantForAccessibility="no"
              style={styles.symbolText}
            >
              {SYMBOLS[notice.tone]}
            </Text>
          </View>
          {scrollsText ? (
            <ScrollView
              ref={noticeScrollRef}
              alwaysBounceVertical={false}
              contentContainerStyle={styles.textScrollContent}
              style={[
                styles.textScroll,
                {
                  maxHeight: Math.round(
                    windowHeight * NOTICE_TEXT_MAX_HEIGHT_RATIO,
                  ),
                },
              ]}
              testID="notice-text-scroll"
            >
              {copy}
            </ScrollView>
          ) : (
            <View style={styles.textColumn}>{copy}</View>
          )}
          <Pressable
            accessibilityHint={scrollsText ? undefined : messages.notice.dismissHint}
            accessibilityLabel={messages.notice.dismiss}
            accessibilityRole="button"
            hitSlop={4}
            onPress={dismiss}
            style={({ pressed }) => [
              styles.close,
              pressed && styles.closePressed,
            ]}
          >
            <Text allowFontScaling={false} style={styles.closeText}>
              ×
            </Text>
          </Pressable>
        </GlassSurface>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    right: 12,
    left: 12,
    zIndex: 40,
    alignItems: 'center',
  },
  motion: {
    width: '100%',
    maxWidth: 560,
  },
  banner: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingLeft: 10,
    paddingRight: 8,
    paddingTop: 10,
    paddingBottom: 8,
    borderWidth: 1,
    borderRadius: 20,
    ...Platform.select({
      web: { boxShadow: '0 12px 26px rgba(40, 54, 94, 0.24)' },
      default: {
        shadowColor: '#28365E',
        shadowOpacity: 0.24,
        shadowRadius: 26,
        shadowOffset: { width: 0, height: 12 },
        elevation: 14,
      },
    }),
  },
  swipeCue: {
    position: 'absolute',
    top: 4,
    left: '50%',
    width: 26,
    height: 3,
    marginLeft: -13,
    borderRadius: 999,
    backgroundColor: 'rgba(75, 88, 125, 0.34)',
  },
  banner_neutral: {
    borderColor: 'rgba(121, 135, 176, 0.34)',
  },
  banner_success: {
    borderColor: 'rgba(54, 139, 119, 0.42)',
  },
  banner_warning: {
    borderColor: 'rgba(177, 121, 24, 0.42)',
  },
  banner_danger: {
    borderColor: 'rgba(180, 65, 57, 0.42)',
  },
  symbol: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  symbol_neutral: {
    backgroundColor: '#6675B8',
  },
  symbol_success: {
    backgroundColor: '#28796D',
  },
  symbol_warning: {
    backgroundColor: '#9A6800',
  },
  symbol_danger: {
    backgroundColor: '#AA3E36',
  },
  symbolText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '900',
  },
  textColumn: {
    flex: 1,
    gap: 3,
  },
  textScroll: {
    flex: 1,
  },
  textScrollContent: {
    gap: 3,
  },
  code: {
    color: NOTICE_COLORS.code,
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 14,
  },
  text: {
    color: NOTICE_COLORS.text,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  close: {
    width: NOTICE_CLOSE_MIN_SIZE,
    height: NOTICE_CLOSE_MIN_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.72)',
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.46)',
  },
  closePressed: {
    transform: [{ scale: 0.94 }],
  },
  closeText: {
    marginTop: -1,
    color: NOTICE_COLORS.code,
    fontSize: 21,
    lineHeight: 23,
  },
});
