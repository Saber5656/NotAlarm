import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import type { TextContext } from '../../i18n';
import type { getNotificationDeliveryWarningCopy } from '../../notificationDelivery';
import { isLargeText } from '../../screenScroll';
import { sharedStyles } from './sharedStyles';

interface DeliveryWarningCardProps {
  text: TextContext;
  deliveryWarningCopy: NonNullable<
    ReturnType<typeof getNotificationDeliveryWarningCopy>
  >;
  skipAction: ReactNode;
  openNotificationSettings(): void;
}

export function DeliveryWarningCard({
  text,
  deliveryWarningCopy,
  skipAction,
  openNotificationSettings,
}: DeliveryWarningCardProps) {
  const { messages } = text;
  const largeText = isLargeText(useWindowDimensions().fontScale);
  return (
      <View
        style={sharedStyles.deliveryWarningCard}
        testID="notification-delivery-warning"
      >
        <View
          style={[
            styles.deliveryWarningHeader,
            largeText && styles.deliveryWarningHeaderStacked,
          ]}
        >
          <Text
            accessibilityRole="header"
            style={[
              sharedStyles.deliveryWarningTitle,
              largeText && styles.deliveryWarningTitleStacked,
            ]}
          >
            {deliveryWarningCopy.title}
          </Text>
          <Pressable
            accessibilityHint={messages.delivery.openSettingsHint}
            accessibilityRole="button"
            hitSlop={4}
            onPress={openNotificationSettings}
            style={({ pressed }) => [
              styles.settingsButton,
              pressed && sharedStyles.buttonDimmed,
            ]}
          >
            <Text style={sharedStyles.settingsButtonText}>
              {messages.common.openSettings}
            </Text>
          </Pressable>
        </View>
        <Text style={sharedStyles.deliveryWarningBody}>
          {deliveryWarningCopy.body}
        </Text>
        {skipAction}
      </View>
  );
}

const styles = StyleSheet.create({
  deliveryWarningHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  deliveryWarningHeaderStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    flexWrap: 'nowrap',
    justifyContent: 'flex-start',
  },
  deliveryWarningTitleStacked: {
    flexBasis: 'auto',
    flexGrow: 0,
    flexShrink: 0,
  },
  settingsButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
});
