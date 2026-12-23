import { BlurView, type BlurTint } from 'expo-blur';
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
  type GlassStyle,
} from 'expo-glass-effect';
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';

interface GlassSurfaceProps extends ViewProps {
  blurTint?: BlurTint;
  /**
   * Drawn beneath the content on native glass as well as on the blur
   * fallback. Set it on any surface that holds small text: neither the system
   * glass nor its tint guarantees a contrast over the photo behind it.
   */
  contrastBackdrop?: string;
  /** Drawn on the blur fallback only; native glass ignores it. */
  fallbackColor?: string;
  glassEffectStyle?: GlassStyle;
  intensity?: number;
  isInteractive?: boolean;
  reducedTransparencyColor?: string;
  style?: StyleProp<ViewStyle>;
  tintColor?: string;
}

function supportsNativeLiquidGlass(): boolean {
  if (Platform.OS !== 'ios') {
    return false;
  }

  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
}

const nativeLiquidGlassAvailable = supportsNativeLiquidGlass();

export function GlassSurface({
  blurTint = 'systemUltraThinMaterialLight',
  children,
  contrastBackdrop,
  fallbackColor,
  glassEffectStyle = 'regular',
  intensity = 62,
  isInteractive = false,
  reducedTransparencyColor = 'rgba(248, 250, 255, 0.96)',
  style,
  tintColor = '#FFFFFF66',
  ...viewProps
}: GlassSurfaceProps) {
  const [reduceTransparency, setReduceTransparency] = useState(false);

  useEffect(() => {
    if (
      Platform.OS !== 'ios' ||
      typeof AccessibilityInfo.isReduceTransparencyEnabled !== 'function'
    ) {
      return;
    }

    let mounted = true;
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        if (mounted) {
          setReduceTransparency(enabled);
        }
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      setReduceTransparency,
    );

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  if (reduceTransparency) {
    return (
      <View
        {...viewProps}
        style={[
          styles.surface,
          style,
          { backgroundColor: reducedTransparencyColor },
        ]}
      >
        {children}
      </View>
    );
  }

  const contrastLayer = contrastBackdrop ? (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: contrastBackdrop,
          // The native glass rounds its effect, not necessarily its children.
          borderRadius: StyleSheet.flatten(style)?.borderRadius,
        },
      ]}
    />
  ) : null;

  if (nativeLiquidGlassAvailable) {
    return (
      <GlassView
        {...viewProps}
        glassEffectStyle={glassEffectStyle}
        isInteractive={isInteractive}
        style={[styles.surface, style]}
        tintColor={tintColor}
      >
        {contrastLayer}
        {children}
      </GlassView>
    );
  }

  return (
    <BlurView
      {...viewProps}
      blurMethod="none"
      intensity={intensity}
      style={[styles.surface, style]}
      tint={blurTint}
    >
      {fallbackColor ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: fallbackColor }]}
        />
      ) : null}
      {contrastLayer}
      {children}
    </BlurView>
  );
}

export function isNativeLiquidGlassActive(): boolean {
  return nativeLiquidGlassAvailable;
}

const styles = StyleSheet.create({
  surface: {
    overflow: 'hidden',
  },
});
