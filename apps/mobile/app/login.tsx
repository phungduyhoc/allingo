import * as React from 'react';
import { Linking, StyleSheet, TextInput, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useTranslations } from 'use-intl';
import { ApiError } from '@allingo/api-client';
import { formatDueDate } from '@/account-deletion';
import { webPage } from '@/config';
import { useSession } from '@/session';
import { Body, Button, Card, colors, ErrorText, Screen, Title } from '@/ui';

/**
 * Đăng nhập email/mật khẩu (API `X-Client: mobile` → access + refresh token trong body). Đăng ký làm trên web (ADR-0018).
 * v1.2 – R4: liên kết web theo ngôn ngữ app (`/<locale>/register`); "Quên mật khẩu?" mở web đăng nhập bằng mã email
 * (`/<locale>/login?method=otp` – hệ thống chưa có đặt lại mật khẩu, A490); vừa xoá tài khoản → thông báo hạn xoá.
 */
export default function LoginScreen() {
  const t = useTranslations('mobile.login');
  const { status, login, locale, deletionNotice } = useSession();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (status === 'signedIn') return <Redirect href="/" />;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(err instanceof ApiError && (err.status === 401 || err.status === 400) ? t('failed') : t('network'));
    } finally {
      setBusy(false);
    }
  };
  const due = deletionNotice !== null ? (formatDueDate(deletionNotice, locale) ?? '72h') : null;

  return (
    <Screen>
      <Title>{t('title')}</Title>
      {due ? (
        <View testID="deletion-notice">
          <Card style={{ borderColor: colors.gold, borderWidth: 1 }}>
            <Body>{t('deletionScheduled', { date: due })}</Body>
          </Card>
        </View>
      ) : null}
      <Body muted>{t('subtitle')}</Body>
      <Card>
        <TextInput
          style={s.input}
          value={email}
          onChangeText={setEmail}
          placeholder={t('email')}
          accessibilityLabel={t('email')}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
          testID="login-email"
        />
        <TextInput
          style={s.input}
          value={password}
          onChangeText={setPassword}
          placeholder={t('password')}
          accessibilityLabel={t('password')}
          secureTextEntry
          autoComplete="password"
          textContentType="password"
          testID="login-password"
          onSubmitEditing={() => void submit()}
        />
        {error ? <ErrorText>{error}</ErrorText> : null}
        <Button
          label={t('submit')}
          busy={busy}
          disabled={!email || !password}
          onPress={() => void submit()}
          testID="login-submit"
        />
        <Button
          variant="outline"
          label={t('forgot')}
          accessibilityHint={t('forgotHint')}
          onPress={() => void Linking.openURL(webPage(locale, '/login?method=otp'))}
          testID="login-forgot"
        />
      </Card>
      <Body muted>{t('noAccount')}</Body>
      <Button variant="outline" label={t('register')} onPress={() => void Linking.openURL(webPage(locale, '/register'))} testID="login-register" />
    </Screen>
  );
}

const s = StyleSheet.create({
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 16,
    color: colors.text,
  },
});
