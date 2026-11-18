import * as React from 'react';
import { Linking, StyleSheet, TextInput } from 'react-native';
import { Redirect } from 'expo-router';
import { useTranslations } from 'use-intl';
import { ApiError } from '@allingo/api-client';
import { WEB_URL } from '@/config';
import { useSession } from '@/session';
import { Body, Button, Card, colors, ErrorText, Screen, Title } from '@/ui';

/** Đăng nhập email/mật khẩu (API `X-Client: mobile` → access + refresh token trong body). Đăng ký/mua gói làm trên web (ADR-0018). */
export default function LoginScreen() {
  const t = useTranslations('mobile.login');
  const { status, login } = useSession();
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

  return (
    <Screen>
      <Title>{t('title')}</Title>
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
      </Card>
      <Body muted>{t('noAccount')}</Body>
      <Button variant="outline" label={t('register')} onPress={() => void Linking.openURL(`${WEB_URL}/register`)} />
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
