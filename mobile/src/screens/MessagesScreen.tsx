import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, RefreshControl, ScrollView, View } from 'react-native';
import { Button, Chip, Divider, FAB, HelperText, List, RadioButton, Text, TextInput, useTheme } from 'react-native-paper';
import { api, ApiError } from '../api';
import { newKey } from '../outbox';
import type { Stack, Tabs } from '../navigation';
import { strings } from '../strings';
import type { Contact, ThreadDetail, ThreadRow } from '../types';
import { Empty, Failed, Loading, styles, time, useLoad, when } from '../ui';

const t = strings.messages;

/** "Class teacher, 7-B", "Mother" or the subjects someone teaches. */
const describe = (detail: string) =>
  detail
    .split(', ')
    .map((part) => (part.startsWith('class:') ? t.classTeacherOf(part.slice(6)) : part.startsWith('relation:') ? (t.relation[part.slice(9)] ?? '') : part))
    .join(', ');

type InboxProps = CompositeScreenProps<BottomTabScreenProps<Tabs, 'Messages'>, NativeStackScreenProps<Stack>>;

export function MessagesScreen({ navigation }: InboxProps) {
  const { data, error, refreshing, reload } = useLoad(() => api<ThreadRow[]>('/api/v1/mobile/messages'), '');
  useEffect(() => navigation.addListener('focus', () => void reload()), [navigation, reload]);
  if (error && !data) return <Failed message={error} onRetry={() => void reload()} />;
  if (!data) return <Loading />;
  return (
    <View style={styles.fill}>
      <FlatList
        data={data}
        keyExtractor={(item) => item.id}
        ItemSeparatorComponent={Divider}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}
        ListEmptyComponent={<Empty icon="messages" text={t.empty} />}
        renderItem={({ item }) => (
          <List.Item
            title={`${item.with} · ${item.subject}`}
            titleStyle={item.unread ? styles.unread : undefined}
            description={`${t.about(item.student)} · ${when(item.lastMessageAt)}\n${item.lastMessage}`}
            descriptionNumberOfLines={2}
            right={() => (item.unread ? <Chip compact>{t.unread(item.unread)}</Chip> : null)}
            onPress={() => navigation.navigate('Thread', { id: item.id })}
            accessibilityRole="button"
          />
        )}
      />
      <FAB icon="send" label={t.new} style={styles.fab} onPress={() => navigation.navigate('NewMessage')} />
    </View>
  );
}

export function ThreadScreen({ route, navigation }: NativeStackScreenProps<Stack, 'Thread'>) {
  const theme = useTheme();
  const { id } = route.params;
  const { data, error, reload } = useLoad(() => api<ThreadDetail>(`/api/v1/mobile/messages/${id}`), id);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (data) navigation.setOptions({ title: data.subject });
  }, [data, navigation]);
  // New replies appear while the conversation is open.
  useEffect(() => {
    const timer = setInterval(() => void reload(), 20_000);
    return () => clearInterval(timer);
  }, [reload]);

  if (error && !data) return <Failed message={error} onRetry={() => void reload()} />;
  if (!data) return <Loading />;

  async function send() {
    setBusy(true);
    setNote(null);
    try {
      const result = await api<{ notifyAt: string | null }>(`/api/v1/mobile/messages/${id}`, { body: { body, idempotencyKey: newKey() } });
      setBody('');
      if (result.notifyAt && data) setNote({ error: false, text: t.notifyAt(data.with.name, time(new Date(result.notifyAt))) });
      await reload();
    } catch (problem) {
      setNote({ error: true, text: problem instanceof ApiError ? problem.message : String(problem) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior="height" style={styles.fill}>
      <ScrollView ref={scroll} contentContainerStyle={styles.page} onContentSizeChange={() => scroll.current?.scrollToEnd()}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {`${data.with.name} (${describe(data.with.detail)}) · ${t.about(data.student)}`}
        </Text>
        {data.messages.map((message) => (
          <View
            key={message.id}
            style={[styles.bubble, { backgroundColor: message.mine ? theme.colors.primaryContainer : theme.colors.surfaceVariant }, message.mine ? styles.mine : styles.theirs]}
            accessible
            accessibilityLabel={`${message.mine ? t.you : message.sender}, ${when(message.sentAt)}: ${message.body}`}
          >
            <Text variant="labelMedium">
              {message.mine ? t.you : message.sender} · {when(message.sentAt)}
            </Text>
            {message.auto && <Text variant="labelSmall">{t.automatic}</Text>}
            <Text variant="bodyMedium">{message.body}</Text>
          </View>
        ))}
      </ScrollView>
      <View style={[styles.composer, { borderTopColor: theme.colors.outlineVariant }]}>
        {note && (
          <HelperText type={note.error ? 'error' : 'info'} visible accessibilityLiveRegion="polite">
            {note.text}
          </HelperText>
        )}
        <TextInput mode="outlined" label={t.message} value={body} onChangeText={setBody} multiline maxLength={2000} />
        <Button mode="contained" icon="send" loading={busy} disabled={busy || !body.trim()} onPress={() => void send()}>
          {t.send}
        </Button>
      </View>
    </KeyboardAvoidingView>
  );
}

export function NewMessageScreen({ navigation }: NativeStackScreenProps<Stack, 'NewMessage'>) {
  const [q, setQ] = useState('');
  const students = useLoad(
    () => api<{ students: { id: string; name: string; detail: string }[] }>(`/api/v1/messages/contacts?q=${encodeURIComponent(q)}`),
    q,
  );
  const [picked, setStudent] = useState<string | null>(null);
  const list = students.data?.students ?? [];
  // With one child or one teacher there is nothing to choose.
  const student = picked ?? (list.length === 1 ? (list[0]?.id ?? null) : null);
  const recipients = useLoad(
    () => (student ? api<{ recipients: Contact[] }>(`/api/v1/messages/contacts?student=${student}`) : Promise.resolve({ recipients: [] })),
    student ?? '',
  );
  const people = recipients.data?.recipients ?? [];
  const [chosen, setRecipient] = useState<string | null>(null);
  const recipient = chosen ?? (people.length === 1 ? (people[0]?.userId ?? null) : null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setProblem(null);
    try {
      const result = await api<{ threadId: string }>('/api/v1/mobile/messages', {
        body: { studentId: student, recipientId: recipient, subject, body, idempotencyKey: newKey() },
      });
      navigation.replace('Thread', { id: result.threadId });
    } catch (failure) {
      setProblem(failure instanceof ApiError ? failure.message : String(failure));
      setBusy(false);
    }
  }

  if (students.error && !students.data) return <Failed message={students.error} onRetry={() => void students.reload()} />;
  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      {problem && (
        <HelperText type="error" visible>
          {problem}
        </HelperText>
      )}
      <Text variant="titleMedium">{t.child}</Text>
      {list.length > 5 || q ? <TextInput mode="outlined" label={t.findChild} value={q} onChangeText={setQ} /> : null}
      <RadioButton.Group
        value={student ?? ''}
        onValueChange={(value) => {
          setStudent(value);
          setRecipient(null);
        }}
      >
        {list.map((option) => (
          <RadioButton.Item key={option.id} value={option.id} label={`${option.name} · ${option.detail}`} />
        ))}
      </RadioButton.Group>
      {student && recipients.data && people.length === 0 && <Text variant="bodyMedium">{t.noRecipients}</Text>}
      {people.length > 0 && (
        <>
          <Text variant="titleMedium">{t.to}</Text>
          <RadioButton.Group value={recipient ?? ''} onValueChange={setRecipient}>
            {people.map((person) => (
              <RadioButton.Item key={person.userId} value={person.userId} label={`${person.name} · ${describe(person.detail)}`} />
            ))}
          </RadioButton.Group>
        </>
      )}
      <TextInput mode="outlined" label={t.subject} value={subject} onChangeText={setSubject} maxLength={120} />
      <TextInput mode="outlined" label={t.message} value={body} onChangeText={setBody} multiline numberOfLines={5} maxLength={2000} />
      <Button mode="contained" icon="send" loading={busy} disabled={busy || !student || !recipient || !subject.trim() || !body.trim()} onPress={() => void send()}>
        {t.send}
      </Button>
    </ScrollView>
  );
}
