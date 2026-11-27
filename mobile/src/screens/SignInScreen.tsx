import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, SegmentedButtons, Text, TextInput, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { Icon } from '../Icon';
import { strings } from '../strings';

const t = strings.signIn;

export function SignInScreen() {
  const theme = useTheme();
  const { signIn } = useAuth();
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [hidden, setHidden] = useState(true);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const e164 = `+91${phone}`;

  const attempt = async (run: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await run();
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.colors.background }]}>
      <KeyboardAvoidingView behavior="height" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <Icon name="school" size={48} color={theme.colors.primary} />
            <Text variant="headlineMedium" accessibilityRole="header">
              {t.title}
            </Text>
            <Text variant="bodyMedium" style={[styles.centred, { color: theme.colors.onSurfaceVariant }]}>
              {t.subtitle}
            </Text>
          </View>
          <SegmentedButtons
            value={mode}
            onValueChange={(value) => {
              setMode(value as 'password' | 'otp');
              setError(null);
            }}
            buttons={[
              { value: 'password', label: t.password, icon: 'password' },
              { value: 'otp', label: t.phoneCode, icon: 'phone' },
            ]}
          />
          {error && (
            <HelperText type="error" visible accessibilityLiveRegion="polite">
              {error}
            </HelperText>
          )}

          {mode === 'password' ? (
            <>
              <TextInput
                mode="outlined"
                label={t.email}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                textContentType="username"
              />
              <TextInput
                mode="outlined"
                label={t.password}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={hidden}
                autoComplete="password"
                right={
                  <TextInput.Icon
                    icon="view"
                    accessibilityLabel={hidden ? t.showPassword : t.hidePassword}
                    onPress={() => setHidden(!hidden)}
                  />
                }
                onSubmitEditing={() => void attempt(() => signIn({ email: email.trim(), password }))}
              />
              <Button
                mode="contained"
                loading={busy}
                disabled={busy || !email.trim() || !password}
                onPress={() => void attempt(() => signIn({ email: email.trim(), password }))}
              >
                {t.submit}
              </Button>
            </>
          ) : !codeSent ? (
            <>
              <TextInput
                mode="outlined"
                label={t.phone}
                value={phone}
                onChangeText={(value) => setPhone(value.replace(/\D/g, '').slice(0, 10))}
                keyboardType="phone-pad"
                autoComplete="tel"
                left={<TextInput.Affix text="+91" />}
              />
              <HelperText type={phone && phone.length !== 10 ? 'error' : 'info'} visible>
                {phone && phone.length !== 10 ? t.phoneInvalid : t.phoneHint}
              </HelperText>
              <Button
                mode="contained"
                loading={busy}
                disabled={busy || phone.length !== 10}
                onPress={() =>
                  void attempt(async () => {
                    await api('/api/v1/mobile/otp', { body: { phone: e164 } });
                    setCodeSent(true);
                  })
                }
              >
                {t.send}
              </Button>
            </>
          ) : (
            <>
              <Text variant="bodyMedium">{t.codeSent(e164)}</Text>
              <TextInput
                mode="outlined"
                label={t.code}
                value={code}
                onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
              />
              <Button
                mode="contained"
                loading={busy}
                disabled={busy || code.length !== 6}
                onPress={() => void attempt(() => signIn({ phone: e164, code }))}
              >
                {t.submit}
              </Button>
              <Button
                mode="text"
                onPress={() => {
                  setCodeSent(false);
                  setCode('');
                }}
              >
                {t.changeNumber}
              </Button>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' },
  brand: { alignItems: 'center', gap: 8, marginBottom: 8 },
  fill: { flex: 1 },
  centred: { textAlign: 'center' },
});
