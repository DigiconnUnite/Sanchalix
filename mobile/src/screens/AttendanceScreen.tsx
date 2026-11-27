import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { Banner, Button, Divider, HelperText, List, Menu, Text, useTheme } from 'react-native-paper';
import { api, ApiError } from '../api';
import { Icon } from '../Icon';
import type { Stack, Tabs } from '../navigation';
import { cachedSections, cachedSheet, cacheSections, cacheSheet, discard, enqueue, flush, newKey, onQueue, type Queued, readQueue } from '../outbox';
import { strings } from '../strings';
import type { AttendanceSheet, AttendanceStatus } from '../types';
import { day, Empty, Failed, Loading, styles, useLoad } from '../ui';

const t = strings.attendance;
const STATUSES: AttendanceStatus[] = ['present', 'absent', 'late', 'half_day', 'leave'];

/** Unsent sheets and the ones the school refused, shown on both attendance screens. */
function useQueue() {
  const [queue, setQueue] = useState<Queued[]>([]);
  useEffect(() => {
    void readQueue().then(setQueue);
    return onQueue(setQueue);
  }, []);
  return queue;
}

function QueueBanner({ queue }: { queue: Queued[] }) {
  const theme = useTheme();
  const waiting = queue.filter((item) => !item.error);
  const refused = queue.filter((item) => item.error);
  return (
    <>
      {waiting.length > 0 && (
        <Banner
          visible
          icon={({ size }) => <Icon name="offline" size={size} color={theme.colors.onSurface} />}
          actions={[{ label: t.sendNow, onPress: () => void flush() }]}
        >
          {t.waiting(waiting.length)}
        </Banner>
      )}
      {refused.map((item) => (
        <Banner
          key={item.idempotencyKey}
          visible
          icon={({ size }) => <Icon name="error" size={size} color={theme.colors.error} />}
          actions={[{ label: t.discard, onPress: () => void discard(item.idempotencyKey) }]}
        >
          {`${t.refused(item.sectionName, day(item.date))}. ${item.error}`}
        </Banner>
      ))}
    </>
  );
}

type SectionsProps = CompositeScreenProps<BottomTabScreenProps<Tabs, 'Attendance'>, NativeStackScreenProps<Stack>>;

export function AttendanceSectionsScreen({ navigation }: SectionsProps) {
  const queue = useQueue();
  const { data, error, refreshing, reload } = useLoad(async () => {
    try {
      const sections = await api<{ id: string; name: string }[]>('/api/v1/mobile/attendance');
      await cacheSections(sections);
      return sections;
    } catch (problem) {
      const saved = problem instanceof ApiError && problem.code === 'OFFLINE' ? await cachedSections() : null;
      if (saved) return saved;
      throw problem;
    }
  }, '');
  if (error && !data) return <Failed message={error} onRetry={() => void reload()} />;
  if (!data) return <Loading />;
  return (
    <FlatList
      data={data}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={<QueueBanner queue={queue} />}
      ListEmptyComponent={<Empty icon="attendance" text={t.noSections} />}
      ItemSeparatorComponent={Divider}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}
      renderItem={({ item }) => (
        <List.Item
          title={item.name}
          left={(props) => <List.Icon {...props} icon="attendance" />}
          onPress={() => navigation.navigate('AttendanceSheet', { sectionId: item.id, name: item.name })}
          accessibilityRole="button"
        />
      )}
    />
  );
}

type SheetProps = NativeStackScreenProps<Stack, 'AttendanceSheet'>;

export function AttendanceSheetScreen({ route }: SheetProps) {
  const theme = useTheme();
  const queue = useQueue();
  const { sectionId } = route.params;
  const [period, setPeriod] = useState<number | null | undefined>(undefined);
  const [offline, setOffline] = useState(false);
  const { data, error, reload } = useLoad(async () => {
    try {
      const sheet = await api<AttendanceSheet>(`/api/v1/mobile/attendance/${sectionId}${period ? `?period=${period}` : ''}`);
      await cacheSheet(sheet);
      setOffline(false);
      return sheet;
    } catch (problem) {
      // The copy from earlier today still has the right students; a copy from another day would be the wrong sheet.
      const saved = problem instanceof ApiError && problem.code === 'OFFLINE' ? await cachedSheet(sectionId, period ?? null) : null;
      if (saved) {
        setOffline(true);
        return saved;
      }
      throw problem;
    }
  }, `${sectionId}:${period ?? ''}`);
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  useEffect(() => {
    if (data) setMarks(Object.fromEntries(data.students.map((student) => [student.id, student.status])));
  }, [data]);

  if (error && !data) return <Failed message={error} onRetry={() => void reload()} />;
  if (!data) return <Loading />;

  const sheet = data;
  const waiting = queue.find((item) => item.sectionId === sheet.section.id && item.date === sheet.date && item.period === sheet.period && !item.error);
  const counts = Object.values(marks).reduce(
    (sum, status) => ({ ...sum, [status === 'present' ? 'present' : status === 'absent' ? 'absent' : 'other']: sum[status === 'present' ? 'present' : status === 'absent' ? 'absent' : 'other'] + 1 }),
    { present: 0, absent: 0, other: 0 },
  );
  const blocked =
    sheet.state === 'open'
      ? null
      : sheet.state === 'holiday'
        ? t.state.holiday(sheet.holidayName ?? '')
        : t.state[sheet.state];

  async function submit() {
    setBusy(true);
    setMessage(null);
    const entries = sheet.students.map((student) => ({ studentId: student.id, status: marks[student.id] ?? 'present' }));
    await enqueue({
      idempotencyKey: newKey(),
      sectionId: sheet.section.id,
      sectionName: sheet.section.name,
      date: sheet.date,
      period: sheet.period,
      entries,
      savedAt: new Date().toISOString(),
    });
    const left = (await readQueue()).find((item) => item.sectionId === sheet.section.id && item.date === sheet.date && item.period === sheet.period);
    setBusy(false);
    if (!left) {
      setMessage({ error: false, text: t.submitted(sheet.section.name, counts.present, counts.absent) });
      void reload();
    } else setMessage(left.error ? { error: true, text: left.error } : { error: false, text: t.savedOffline });
  }

  return (
    <FlatList
      data={sheet.students}
      keyExtractor={(student) => student.id}
      ItemSeparatorComponent={Divider}
      ListHeaderComponent={
        <View style={styles.page}>
          <QueueBanner queue={queue} />
          <View>
            <Text variant="headlineSmall" accessibilityRole="header">
              {sheet.section.name}
            </Text>
            <Text variant="bodyMedium">{day(sheet.date)}</Text>
          </View>
          {(sheet.canDaily ? sheet.periods.length > 0 : sheet.periods.length > 1) && (
            <View style={styles.row}>
              {sheet.canDaily && (
                <Button mode={sheet.period === null ? 'contained-tonal' : 'outlined'} compact onPress={() => setPeriod(null)}>
                  {t.wholeDay}
                </Button>
              )}
              {sheet.periods.map((option) => (
                <Button key={option.number} mode={sheet.period === option.number ? 'contained-tonal' : 'outlined'} compact onPress={() => setPeriod(option.number)}>
                  {t.period(option.number, option.subject)}
                </Button>
              ))}
            </View>
          )}
          {offline && <HelperText type="info" visible>{t.fromPhone}</HelperText>}
          {blocked && <HelperText type="info" visible>{blocked}</HelperText>}
          {!blocked && sheet.submitted && !waiting && <HelperText type="info" visible>{t.alreadySubmitted}</HelperText>}
          {message && (
            <HelperText type={message.error ? 'error' : 'info'} visible accessibilityLiveRegion="polite">
              {message.text}
            </HelperText>
          )}
          {sheet.students.length === 0 && <Empty icon="students" text={strings.home.noClasses} />}
          {!blocked && sheet.students.length > 0 && (
            <View style={styles.row}>
              <Text variant="titleSmall" style={styles.fill}>
                {t.counts(counts.present, counts.absent, counts.other)}
              </Text>
              <Button compact onPress={() => setMarks(Object.fromEntries(sheet.students.map((student) => [student.id, 'present'])))}>
                {t.markAllPresent}
              </Button>
            </View>
          )}
        </View>
      }
      renderItem={({ item: student }) => {
        const status = marks[student.id] ?? 'present';
        return (
          <List.Item
            title={`${student.rollNo}. ${student.name}`}
            right={() => (
              <Menu
                visible={open === student.id}
                onDismiss={() => setOpen(null)}
                anchor={
                  <Button
                    mode={status === 'present' ? 'text' : 'contained-tonal'}
                    disabled={Boolean(blocked)}
                    onPress={() => setOpen(student.id)}
                    accessibilityLabel={t.statusFor(student.name, t.status[status])}
                    textColor={status === 'absent' ? theme.colors.error : undefined}
                  >
                    {t.status[status]}
                  </Button>
                }
              >
                {STATUSES.map((option) => (
                  <Menu.Item
                    key={option}
                    title={t.status[option]}
                    onPress={() => {
                      setMarks({ ...marks, [student.id]: option });
                      setOpen(null);
                    }}
                  />
                ))}
              </Menu>
            )}
            // A tap marks the usual exception, absent, and a second tap puts the child back to present.
            onPress={() => !blocked && setMarks({ ...marks, [student.id]: status === 'present' ? 'absent' : 'present' })}
            accessibilityRole="button"
            accessibilityHint={t.statusFor(student.name, t.status[status])}
          />
        );
      }}
      ListFooterComponent={
        !blocked && sheet.students.length > 0 ? (
          <View style={styles.page}>
            <Button mode="contained" loading={busy} disabled={busy} onPress={() => void submit()}>
              {sheet.submitted ? t.update : t.submit}
            </Button>
          </View>
        ) : undefined
      }
    />
  );
}
