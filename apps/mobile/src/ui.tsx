import * as React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

/** Màu thương hiệu (khớp web: navy + gold) */
export const colors = {
  navy: '#0B1F4B',
  gold: '#F5B800',
  bg: '#F7F8FB',
  card: '#FFFFFF',
  text: '#111827',
  muted: '#6B7280',
  border: '#E5E7EB',
  danger: '#B91C1C',
  success: '#15803D',
};

export function Screen({ children, scroll = true }: { children: React.ReactNode; scroll?: boolean }) {
  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      {scroll ? (
        <ScrollView contentContainerStyle={s.content}>{children}</ScrollView>
      ) : (
        <View style={[s.content, { flex: 1 }]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Title({ children }: { children: React.ReactNode }) {
  return (
    <Text style={s.title} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function Body({
  children,
  muted,
  style,
  numberOfLines,
}: {
  children: React.ReactNode;
  muted?: boolean;
  style?: object;
  numberOfLines?: number;
}) {
  return (
    <Text style={[s.body, muted ? s.muted : null, style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  testID,
  ...rest
}: { label: string; variant?: 'primary' | 'outline' | 'danger' | 'gold'; busy?: boolean; testID?: string } & Omit<
  PressableProps,
  'children'
>) {
  const bg =
    variant === 'primary'
      ? colors.navy
      : variant === 'danger'
        ? colors.danger
        : variant === 'gold'
          ? colors.gold
          : 'transparent';
  const fg = variant === 'outline' ? colors.navy : variant === 'gold' ? colors.navy : '#FFFFFF';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      testID={testID}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.btn,
        {
          backgroundColor: bg,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
          borderWidth: variant === 'outline' ? 1 : 0,
        },
      ]}
      {...rest}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

export function Loading() {
  return (
    <View style={s.center} accessibilityRole="progressbar">
      <ActivityIndicator color={colors.navy} />
    </View>
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  return (
    <Text style={s.error} accessibilityRole="alert">
      {children}
    </Text>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  body: { fontSize: 15, lineHeight: 22, color: colors.text },
  muted: { color: colors.muted },
  card: {
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 8,
  },
  btn: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderColor: colors.navy,
  },
  btnText: { fontSize: 16, fontWeight: '600' },
  center: { padding: 24, alignItems: 'center', justifyContent: 'center' },
  error: { color: colors.danger, fontSize: 14 },
});
