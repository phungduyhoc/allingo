import * as React from 'react';
import { View } from 'react-native';
import Constants from 'expo-constants';
import { useTranslations } from 'use-intl';
import { LOCALES, type AppLocale } from '@allingo/i18n';
import { PROGRAM_CODES, type ProgramCode } from '@allingo/schemas';
import { LaunchNotice, useLaunchInfo } from '@/launch';
import { isPushRegistered, pushPermission } from '@/push';
import { useSession } from '@/session';
import { Body, Button, Card, Screen, Title } from '@/ui';

/**
 * Tài khoản: chương trình đang học, ngôn ngữ giao diện, đồng bộ ngoại tuyến, đăng xuất. v1.2 – R1 (ADR-0055): bỏ nút "Mua gói"
 * (trước mở trang giá trên web – store không cho dẫn ra ngoài mua nội dung số) → thông báo năm ra mắt "miễn phí đến <ngày>".
 */
export default function AccountScreen() {
  const t = useTranslations('mobile.account');
  const tl = useTranslations('settings.locales');
  const { user, program, setProgram, locale, setLocale, logout, pending, queue, refreshPending, api, enablePush } =
    useSession();
  const launch = useLaunchInfo(api, program);
  const [busy, setBusy] = React.useState(false);
  const tp = useTranslations('mobile.push');
  const [push, setPush] = React.useState<'on' | 'off' | 'denied' | 'unsupported' | 'no_project' | 'failed'>('off');
  const [pushBusy, setPushBusy] = React.useState(false);
  React.useEffect(() => {
    void (async () => {
      if (await isPushRegistered()) setPush('on');
      else if ((await pushPermission()) === 'denied') setPush('denied');
    })();
  }, []);
  const turnOnPush = async () => {
    setPushBusy(true);
    const r = await enablePush().finally(() => setPushBusy(false));
    setPush(r === 'registered' ? 'on' : r);
  };

  const chooseLocale = async (l: AppLocale) => {
    setLocale(l);
    await api.PATCH('/me', { body: { ui_locale: l } as never }).catch(() => undefined);
  };

  return (
    <Screen>
      <Title>{t('title')}</Title>
      <Card>
        <Body style={{ fontWeight: '600' }}>{user?.display_name}</Body>
        {user?.email ? <Body muted>{user.email}</Body> : null}
      </Card>
      <Card>
        <Body style={{ fontWeight: '600' }}>{t('program')}</Body>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {PROGRAM_CODES.map((p: ProgramCode) => (
            <Button
              key={p}
              variant={program === p ? 'primary' : 'outline'}
              label={p.toUpperCase()}
              onPress={() => setProgram(p)}
              accessibilityState={{ selected: program === p }}
            />
          ))}
        </View>
      </Card>
      <Card>
        <Body style={{ fontWeight: '600' }}>{t('language')}</Body>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {LOCALES.map((l) => (
            <Button
              key={l}
              variant={locale === l ? 'primary' : 'outline'}
              label={tl(l)}
              onPress={() => void chooseLocale(l)}
              accessibilityState={{ selected: locale === l }}
            />
          ))}
        </View>
      </Card>
      <Card>
        <Body style={{ fontWeight: '600' }}>{tp('title')}</Body>
        <Body muted>{tp(`status.${push}`)}</Body>
        {push === 'off' || push === 'failed' ? (
          <Button
            variant="outline"
            label={tp('enable')}
            busy={pushBusy}
            onPress={() => void turnOnPush()}
            testID="push-enable"
          />
        ) : null}
      </Card>
      <Card>
        <Body>{pending > 0 ? t('pending', { count: pending }) : t('synced')}</Body>
        {pending > 0 ? (
          <Button variant="outline" label={t('syncNow')} onPress={() => void queue.flush().then(refreshPending)} />
        ) : null}
      </Card>
      {/* v1.2 – R1: không có nút mua/liên kết thanh toán trong app (chưa IAP) – chỉ thông báo miễn phí đến <ngày> */}
      <LaunchNotice info={launch} locale={locale} />
      <Button
        variant="danger"
        label={t('logout')}
        busy={busy}
        onPress={() => {
          setBusy(true);
          void logout().finally(() => setBusy(false));
        }}
        testID="logout"
      />
      <Body muted>{t('version', { version: Constants.expoConfig?.version ?? '0.1.0' })}</Body>
    </Screen>
  );
}
