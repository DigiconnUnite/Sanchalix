import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';
import { Button, Card, Chip, HelperText, Text } from 'react-native-paper';
import { api, ApiError } from '../api';
import type { Stack } from '../navigation';
import { strings } from '../strings';
import type { PtmDetail } from '../types';
import { day, Failed, Loading, styles, time, useLoad } from '../ui';

const t = strings.ptm;
const span = (start: string, end: string) => `${time(new Date(start))}–${time(new Date(end))}`;

/** A family picks a time with each of their child's teachers. */
export function PtmScreen({ route, navigation }: NativeStackScreenProps<Stack, 'Ptm'>) {
  const [student, setStudent] = useState(route.params.student);
  const { data, error, refreshing, reload } = useLoad(
    () => api<PtmDetail>(`/api/v1/mobile/ptm/${route.params.id}${student ? `?student=${student}` : ''}`),
    `${route.params.id}:${student ?? ''}`,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);

  useEffect(() => {
    if (data) navigation.setOptions({ title: data.title });
  }, [data, navigation]);
  if (error && !data) return <Failed message={error} onRetry={() => void reload()} />;
  if (!data) return <Loading />;

  async function act(slotId: string, run: () => Promise<string>) {
    setBusy(slotId);
    setNote(null);
    try {
      setNote({ error: false, text: await run() });
    } catch (problem) {
      setNote({ error: true, text: problem instanceof ApiError ? problem.message : String(problem) });
    } finally {
      setBusy(null);
      void reload();
    }
  }

  const online = data.mode === 'online' && /^https?:\/\//.test(data.venue);
  return (
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}>
      <Text variant="bodyMedium">{`${day(data.date)} · ${data.time}`}</Text>
      {data.venue ? (
        online ? (
          <Button mode="outlined" icon="view" onPress={() => void Linking.openURL(data.venue)}>
            {t.join}
          </Button>
        ) : (
          <Text variant="bodyMedium">{`${t.where}: ${data.venue}`}</Text>
        )
      ) : null}
      {data.children.length > 1 && (
        <View style={styles.row}>
          {data.children.map((child) => (
            <Chip key={child.id} selected={child.id === data.student?.id} showSelectedCheck onPress={() => setStudent(child.id)}>
              {child.name}
            </Chip>
          ))}
        </View>
      )}
      {data.student && <Text variant="bodyMedium">{t.intro(data.student.name)}</Text>}
      {!data.open && <HelperText type="info" visible>{t.closed}</HelperText>}
      {note && (
        <HelperText type={note.error ? 'error' : 'info'} visible accessibilityLiveRegion="polite">
          {note.text}
        </HelperText>
      )}
      {data.teachers.map((teacher) => {
        const mine = teacher.slots.find((slot) => slot.mine);
        const free = teacher.slots.filter((slot) => !slot.booked);
        return (
          <Card key={teacher.id} mode="outlined">
            <Card.Title title={teacher.name} />
            <Card.Content style={styles.stack8}>
              {mine ? (
                <View style={styles.row}>
                  <Chip icon="success">{t.yourSlot(span(mine.start, mine.end))}</Chip>
                  {data.open && (
                    <Button
                      compact
                      loading={busy === mine.id}
                      onPress={() =>
                        void act(mine.id, async () => {
                          await api('/api/v1/mobile/ptm/cancel', { body: { slotId: mine.id } });
                          return t.cancelled;
                        })
                      }
                    >
                      {t.cancel}
                    </Button>
                  )}
                </View>
              ) : free.length === 0 || !data.open ? (
                <Text variant="bodyMedium">{t.noFree}</Text>
              ) : (
                <View style={styles.row}>
                  {free.map((slot) => (
                    <Button
                      key={slot.id}
                      mode="outlined"
                      compact
                      loading={busy === slot.id}
                      disabled={Boolean(busy)}
                      accessibilityLabel={t.book(span(slot.start, slot.end), teacher.name)}
                      onPress={() =>
                        void act(slot.id, async () => {
                          await api('/api/v1/mobile/ptm/book', { body: { slotId: slot.id, studentId: data.student?.id } });
                          return t.booked(teacher.name, span(slot.start, slot.end));
                        })
                      }
                    >
                      {time(new Date(slot.start))}
                    </Button>
                  ))}
                </View>
              )}
            </Card.Content>
          </Card>
        );
      })}
    </ScrollView>
  );
}
