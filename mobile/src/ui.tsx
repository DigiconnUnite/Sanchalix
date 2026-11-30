import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { ActivityIndicator, Button, Chip, Text, useTheme } from 'react-native-paper';
import { ApiError, authHeader, fileUrl } from './api';
import { Icon } from './Icon';
import type { IconKey } from './icons';
import { strings } from './strings';
import type { Status } from './types';

/** Loads a screen's data again whenever `key` changes, and keeps the loading, error and refreshing states. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(load);
  latest.current = load;
  const reload = useCallback(async () => {
    setRefreshing(true);
    try {
      setData(await latest.current());
      setError(null);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : String(problem));
    } finally {
      setRefreshing(false);
    }
  }, []);
  useEffect(() => {
    setData(null);
    void reload();
  }, [key, reload]);
  return { data, error, refreshing, reload };
}

export function Loading() {
  return (
    <View style={styles.centre}>
      <ActivityIndicator accessibilityLabel="Loading" />
    </View>
  );
}

export function Failed({ message, onRetry }: { message: string; onRetry: () => void }) {
  const theme = useTheme();
  return (
    <View style={styles.centre} accessibilityRole="alert">
      <Icon name="error" size={32} color={theme.colors.error} />
      <Text variant="bodyLarge" style={styles.text}>
        {message}
      </Text>
      <Button mode="contained" onPress={onRetry}>
        {strings.retry}
      </Button>
    </View>
  );
}

export function Empty({ icon, text }: { icon: IconKey; text: string }) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={32} color={theme.colors.onSurfaceVariant} />
      <Text variant="bodyMedium" style={[styles.text, { color: theme.colors.onSurfaceVariant }]}>
        {text}
      </Text>
    </View>
  );
}

const STATUS_ICON: Record<Status, IconKey> = {
  pending: 'info',
  missing: 'error',
  submitted: 'success',
  late: 'warning',
  evaluated: 'success',
};

/** Status always shows an icon and words, never colour alone (Docs/11-accessibility.md). */
export function StatusChip({ status }: { status: Status }) {
  const theme = useTheme();
  const color = status === 'missing' ? theme.colors.error : theme.colors.onSurfaceVariant;
  return (
    <Chip compact icon={() => <Icon name={STATUS_ICON[status]} size={16} color={color} filled={status === 'evaluated'} />}>
      {strings.status[status]}
    </Chip>
  );
}

export const day = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export const time = (date: Date) => date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export const money = (minor: number) =>
  (minor / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });

/** Files need the session token, so they are downloaded first and then handed to the phone's viewer. */
export async function openFile(path: string, fileName: string, mime: string) {
  const target = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${Date.now()}-${fileName.replace(/[^\w.-]/g, '_')}`;
  const response = await ReactNativeBlobUtil.config({ path: target }).fetch('GET', fileUrl(path), authHeader());
  if (response.info().status !== 200) throw new ApiError('NOT_FOUND', "We couldn't open that file.");
  await ReactNativeBlobUtil.android.actionViewIntent(target, mime);
}

export const mimeOf = (fileName: string) =>
  /\.pdf$/i.test(fileName) ? 'application/pdf' : /\.png$/i.test(fileName) ? 'image/png' : /\.webp$/i.test(fileName) ? 'image/webp' : 'image/jpeg';

export const styles = StyleSheet.create({
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  empty: { alignItems: 'center', padding: 24, gap: 8 },
  text: { textAlign: 'center' },
  page: { padding: 16, gap: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  fill: { flex: 1 },
  stack4: { gap: 4 },
  stack8: { gap: 8 },
  stack12: { gap: 12 },
  trailing: { marginRight: 12 },
  end: { alignSelf: 'flex-end', margin: 8 },
  unread: { fontWeight: 'bold' },
  fab: { position: 'absolute', right: 16, bottom: 16 },
  bubble: { padding: 12, borderRadius: 12, gap: 4, maxWidth: '90%' },
  mine: { alignSelf: 'flex-end' },
  theirs: { alignSelf: 'flex-start' },
  composer: { padding: 12, gap: 8, borderTopWidth: StyleSheet.hairlineWidth },
});
