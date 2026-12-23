import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { RepeatKind } from '../alarmSchedule';
import { segmentRadioSemantics } from './choiceSemantics';
import { GlassSurface } from './GlassSurface';
import { useText } from './I18nContext';
import { UI_COLORS } from './tokens';
import { useReducedMotion } from './useReducedMotion';

interface LiquidRepeatSelectorProps {
  disabled?: boolean;
  onChange: (kind: RepeatKind) => void;
  /** One choice per row, for text too large to share a single row. */
  stacked?: boolean;
  value: RepeatKind;
}

const KINDS: readonly RepeatKind[] = ['today', 'daily', 'weekdays', 'custom'];

export function LiquidRepeatSelector({
  disabled = false,
  onChange,
  stacked = false,
  value,
}: LiquidRepeatSelectorProps) {
  const reduceMotion = useReducedMotion();
  const { messages } = useText();
  const options = useMemo(
    () =>
      KINDS.map((kind) => ({ kind, label: messages.repeat[kind] })),
    [messages],
  );
  const selectedIndex = options.findIndex((option) => option.kind === value);
  const selection = useRef(new Animated.Value(selectedIndex)).current;
  const [trackSize, setTrackSize] = useState({ width: 0, height: 0 });
  // Length of one choice along the track: its width, or its height if stacked.
  const segmentLength = Math.max(
    ((stacked ? trackSize.height : trackSize.width) - 8) / options.length,
    0,
  );
  const lensOffset = useMemo(
    () =>
      selection.interpolate({
        inputRange: options.map((_, index) => index),
        outputRange: options.map((_, index) => index * segmentLength),
      }),
    [segmentLength, selection],
  );

  useEffect(() => {
    selection.stopAnimation();
    if (reduceMotion) {
      selection.setValue(selectedIndex);
      return;
    }

    Animated.spring(selection, {
      damping: 22,
      mass: 0.78,
      stiffness: 245,
      toValue: selectedIndex,
      useNativeDriver: true,
    }).start();
  }, [reduceMotion, selectedIndex, selection]);

  return (
    <View
      accessibilityLabel={messages.repeat.sectionLabel}
      accessibilityRole="radiogroup"
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setTrackSize({ width, height });
      }}
      style={[styles.track, stacked && styles.trackStacked]}
      testID="repeat-selector"
    >
      {segmentLength > 0 ? (
        <Animated.View
          key={stacked ? 'stacked' : 'row'}
          pointerEvents="none"
          style={
            stacked
              ? [
                  styles.selectionMotionStacked,
                  {
                    transform: [{ translateY: lensOffset }],
                    height: segmentLength,
                  },
                ]
              : [
                  styles.selectionMotion,
                  {
                    transform: [{ translateX: lensOffset }],
                    width: segmentLength,
                  },
                ]
          }
          testID="repeat-selection-lens"
        >
          <GlassSurface
            fallbackColor="rgba(255, 255, 255, 0.96)"
            glassEffectStyle="regular"
            intensity={90}
            reducedTransparencyColor="#FFFFFF"
            style={styles.selectionLens}
            tintColor="#FFFFFFD8"
          >
            <View style={styles.selectionHighlight} />
          </GlassSurface>
        </Animated.View>
      ) : null}

      {options.map((option) => {
        const selected = value === option.kind;
        return (
          <Pressable
            {...segmentRadioSemantics(selected, disabled)}
            disabled={disabled}
            key={option.kind}
            onPress={() => onChange(option.kind)}
            style={({ pressed }) => [
              stacked ? styles.segmentStacked : styles.segment,
              disabled && styles.segmentDisabled,
              pressed && styles.segmentPressed,
            ]}
            testID={`repeat-${option.kind}`}
          >
            <Text
              style={[styles.label, selected && styles.labelSelected]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    position: 'relative',
    minHeight: 52,
    flexDirection: 'row',
    padding: 4,
    borderWidth: 1,
    borderColor: 'rgba(49, 70, 108, 0.1)',
    borderRadius: 18,
    backgroundColor: '#E9ECF2',
  },
  trackStacked: {
    flexDirection: 'column',
  },
  selectionMotion: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    left: 4,
  },
  selectionMotionStacked: {
    position: 'absolute',
    top: 4,
    right: 4,
    left: 4,
  },
  selectionLens: {
    flex: 1,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    borderRadius: 14,
  },
  selectionHighlight: {
    position: 'absolute',
    top: 1,
    right: 8,
    left: 8,
    height: 1,
    borderRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
  segment: {
    zIndex: 1,
    minWidth: 0,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderRadius: 14,
  },
  segmentStacked: {
    zIndex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  segmentPressed: {
    transform: [{ scale: 0.96 }],
  },
  segmentDisabled: {
    opacity: 0.48,
  },
  label: {
    color: UI_COLORS.textMuted,
    fontSize: 11,
    fontWeight: '800',
    textAlign: 'center',
  },
  labelSelected: {
    color: '#2F5EDB',
    fontWeight: '900',
  },
});
