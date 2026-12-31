import { PropsWithChildren, useEffect, useState } from 'react';
import {
  ActivityIndicator, DeviceEventEmitter, Image, Pressable, ScrollView, StyleSheet, Text, TextInput,
} from 'react-native';
import { ASSET_BASE_URL, isGatedPreview } from '../lib/api';

export function StagingAccess({ children }: PropsWithChildren) {
  if (!isGatedPreview) return children;
  return <TesterGate>{children}</TesterGate>;
}

function TesterGate({ children }: PropsWithChildren) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(true);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  async function unlock(value?: string) {
    setBusy(true);
    setCode('');
    setError('');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const options = { credentials: 'include', signal: controller.signal } as const;
    try {
      if (value) {
        const login = await fetch(ASSET_BASE_URL + '/__access', {
          ...options,
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'code=' + encodeURIComponent(value),
        });
        if (login.status === 401) {
          setError('Access denied. Check the tester code.');
          return;
        }
      }
      // Verify cookie persistence independently of the form redirect.
      const response = await fetch(ASSET_BASE_URL + '/api/v1/config/public', options);
      if (response.status === 401 && !value) return;
      if (!response.ok || !(await response.json()).feeRule) throw new Error();
      setOpen(true);
    } catch {
      setError('Unable to reach staging. Check your connection and testing window.');
    } finally {
      clearTimeout(timeout);
      setBusy(false);
    }
  }

  useEffect(() => {
    void unlock();
    const subscription = DeviceEventEmitter.addListener('dezzlr.staging.lock', () => {
      setOpen(false);
      setError('Your tester session expired. Enter the code again.');
    });
    return () => subscription.remove();
  }, []);

  if (open) return children;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>
      <Image source={require('../../assets/icon.png')} style={{width:64,height:64,borderRadius:24}} />
      <Text style={styles.title}>Dezzlr staging</Text>
      <Text style={styles.copy}>Invited testers only. Use the staging access code here, then sign in with a test account. Never use real payment details.</Text>
      <TextInput
        accessibilityLabel="Staging access code" placeholder="Staging access code"
        placeholderTextColor="#52635c" style={styles.field} editable={!busy}
        secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off"
        maxLength={256} value={code} onChangeText={setCode} returnKeyType="go"
        onSubmitEditing={() => { if (code.trim() && !busy) void unlock(code.trim()); }}
      />
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <Pressable accessibilityRole="button" disabled={busy || !code.trim()}
        style={[styles.button, !code.trim() && { opacity: 0.65 }]}
        onPress={() => void unlock(code.trim())}>
        {busy ? <ActivityIndicator color="white" /> : <Text style={styles.action}>Enter staging</Text>}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', padding: 28, gap: 18, backgroundColor: '#f7fbf8' },
  title: { fontSize: 30, fontWeight: '700', color: '#064e3b' },
  copy: { color: '#304c42', fontSize: 16, lineHeight: 24 },
  field: { borderColor: '#739a87', borderWidth: 1, borderRadius: 10, padding: 16, color: '#16382a' },
  button: { backgroundColor: '#065f46', borderRadius: 10, padding: 16, alignItems: 'center' },
  action: { fontSize: 17, fontWeight: '600', color: 'white' },
  error: { color: '#9f2525', fontSize: 15 },
});
