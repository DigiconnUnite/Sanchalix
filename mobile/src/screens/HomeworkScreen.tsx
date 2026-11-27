import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { PermissionsAndroid, RefreshControl, ScrollView, View } from 'react-native';
import { type Asset, launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { Button, Card, Chip, Divider, HelperText, List, Text, TextInput, useTheme } from 'react-native-paper';
import { api, ApiError } from '../api';
import type { Stack } from '../navigation';
import { strings } from '../strings';
import type { HomeworkDetail, Submission } from '../types';
import { day, Failed, Loading, mimeOf, openFile, StatusChip, styles, time, useLoad, when } from '../ui';

const t = strings.homework;
const MAX_FILES = 5;
// The phone shrinks each photo before upload, so work arrives at about 1.5 MB or less (US-7.2).
const PHOTO = { mediaType: 'photo', maxWidth: 2000, maxHeight: 2000, quality: 0.7 } as const;
type Props = NativeStackScreenProps<Stack, 'Homework'>;

export function HomeworkScreen({ route, navigation }: Props) {
  const { id, student } = route.params;
  const { data, error, refreshing, reload } = useLoad(
    () => api<HomeworkDetail>(`/api/v1/mobile/homework/${id}${student ? `?student=${student}` : ''}`),
    `${id}:${student ?? ''}`,
  );
  if (error && !data) return <Failed message={error} onRetry={() => void reload()} />;
  if (!data) return <Loading />;

  return (
    <ScrollView contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}>
      <View>
        <Text variant="headlineSmall" accessibilityRole="header">
          {data.title}
        </Text>
        <Text variant="bodyMedium">{t.setBy(data.subject, data.teacher)}</Text>
      </View>
      <Card mode="outlined">
        <Card.Content style={styles.stack8}>
          <Text variant="labelLarge">
            {t.due}: {day(data.dueOn)} · {data.graded ? t.outOf(data.maxMarks ?? 0) : t.notGraded}
          </Text>
          {data.instructions ? <Text variant="bodyMedium">{data.instructions}</Text> : null}
          {data.attachments.length > 0 && <Text variant="labelLarge">{t.files}</Text>}
          {data.attachments.map((file) => (
            <List.Item
              key={file.id}
              title={file.fileName}
              left={(props) => <List.Icon {...props} icon="download" />}
              onPress={() => void openFile(`/api/v1/homework/${data.id}/attachments/${file.id}`, file.fileName, mimeOf(file.fileName))}
              accessibilityRole="button"
            />
          ))}
        </Card.Content>
      </Card>
      {data.view.kind === 'family' ? (
        <FamilyWork homework={data} view={data.view} onDone={() => void reload()} />
      ) : (
        <Card mode="outlined">
          <Card.Title title={t.submissions} subtitle={strings.home.handedIn(data.view.roster.filter((row) => row.submission).length, data.view.roster.length)} />
          {data.view.roster.map((row, index) => (
            <View key={row.studentId}>
              {index > 0 && <Divider />}
              <List.Item
                title={`${row.rollNo}. ${row.name}`}
                description={row.section}
                right={() => <StatusChip status={row.status} />}
                {...(row.submission && {
                  onPress: () => navigation.navigate('Check', { homeworkId: data.id, studentId: row.studentId }),
                  accessibilityRole: 'button' as const,
                  accessibilityHint: t.check(row.name),
                })}
              />
            </View>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}

type Family = Extract<HomeworkDetail['view'], { kind: 'family' }>;

function Evaluation({ submission, max }: { submission: Submission; max: number | null }) {
  return (
    <View style={styles.stack4}>
      {max !== null && submission.marks !== null && (
        <Text variant="titleMedium">
          {t.marks}: {t.marksValue(submission.marks, max)}
        </Text>
      )}
      {submission.feedback ? (
        <Text variant="bodyMedium">
          {t.feedback}: {submission.feedback}
        </Text>
      ) : null}
    </View>
  );
}

function FamilyWork({ homework, view, onDone }: { homework: HomeworkDetail; view: Family; onDone: () => void }) {
  const theme = useTheme();
  const { submission } = view;
  const [text, setText] = useState(submission?.text ?? '');
  const [keep, setKeep] = useState(submission?.attachments ?? []);
  const [photos, setPhotos] = useState<Asset[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const room = MAX_FILES - keep.length - photos.length;
  const status = submission
    ? submission.status === 'evaluated'
      ? 'evaluated'
      : submission.isLate
        ? 'late'
        : 'submitted'
    : homework.isPastDue
      ? 'missing'
      : 'pending';

  const add = (assets: Asset[] | undefined) => setPhotos((current) => [...current, ...(assets ?? [])].slice(0, MAX_FILES - keep.length));

  async function takePhoto() {
    const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
    if (granted !== PermissionsAndroid.RESULTS.GRANTED) return setMessage({ error: true, text: t.cameraDenied });
    add((await launchCamera({ ...PHOTO, saveToPhotos: false })).assets);
  }

  async function handIn() {
    setBusy(true);
    setMessage(null);
    const form = new FormData();
    form.append('text', text);
    for (const file of keep) form.append('keep', file.id);
    photos.forEach((photo, index) =>
      form.append('files', { uri: photo.uri, name: photo.fileName ?? `photo-${index + 1}.jpg`, type: photo.type ?? 'image/jpeg' } as unknown as Blob),
    );
    try {
      const result = await api<{ isLate: boolean; teacher: string }>(`/api/v1/homework/${homework.id}/submission`, { form });
      setMessage({ error: false, text: (result.isLate ? t.sentLate : t.sent)(result.teacher, time(new Date())) });
      setPhotos([]);
      onDone();
    } catch (problem) {
      setMessage({ error: true, text: problem instanceof ApiError ? problem.message : String(problem) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card mode="outlined">
      <Card.Title title={t.yourWork(view.student.name)} right={() => <View style={styles.trailing}><StatusChip status={status} /></View>} />
      <Card.Content style={styles.stack12}>
        {message && (
          <HelperText type={message.error ? 'error' : 'info'} visible accessibilityLiveRegion="polite">
            {message.text}
          </HelperText>
        )}
        {submission && <Text variant="bodySmall">{t.handedIn(when(submission.submittedAt))}</Text>}
        {submission?.status === 'evaluated' && <Evaluation submission={submission} max={homework.graded ? homework.maxMarks : null} />}
        {homework.closed && !submission && <Text variant="bodyMedium">{t.closed(day(homework.dueOn))}</Text>}

        {view.canSubmit ? (
          <>
            {homework.isPastDue && <HelperText type="info" visible>{t.lateWarning}</HelperText>}
            <TextInput mode="outlined" label={t.answer} value={text} onChangeText={setText} multiline numberOfLines={4} maxLength={4000} />
            <HelperText type="info" visible>
              {t.answerHint}
            </HelperText>
            <View style={styles.row}>
              {keep.map((file) => (
                <Chip key={file.id} onClose={() => setKeep(keep.filter((other) => other.id !== file.id))} closeIconAccessibilityLabel={t.remove(file.fileName)}>
                  {file.fileName}
                </Chip>
              ))}
              {photos.map((photo, index) => (
                <Chip
                  key={photo.uri ?? index}
                  icon="camera"
                  onClose={() => setPhotos(photos.filter((other) => other !== photo))}
                  closeIconAccessibilityLabel={t.remove(photo.fileName ?? `photo ${index + 1}`)}
                >
                  {photo.fileName ?? `photo ${index + 1}`}
                </Chip>
              ))}
            </View>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t.photos(keep.length + photos.length, MAX_FILES)}
            </Text>
            <View style={styles.row}>
              <Button mode="outlined" icon="camera" disabled={room <= 0} onPress={() => void takePhoto()}>
                {t.takePhoto}
              </Button>
              <Button
                mode="outlined"
                icon="upload"
                disabled={room <= 0}
                onPress={async () => add((await launchImageLibrary({ ...PHOTO, selectionLimit: room })).assets)}
              >
                {t.choosePhoto}
              </Button>
            </View>
            <Button mode="contained" loading={busy} disabled={busy || (!text.trim() && keep.length + photos.length === 0)} onPress={() => void handIn()}>
              {submission ? t.resubmit : t.submit}
            </Button>
          </>
        ) : (
          submission && (
            <>
              {submission.text ? <Text variant="bodyMedium">{submission.text}</Text> : null}
              {submission.attachments.map((file) => (
                <List.Item
                  key={file.id}
                  title={file.fileName}
                  left={(props) => <List.Icon {...props} icon="view" />}
                  onPress={() => void openFile(`/api/v1/homework/submissions/${submission.id}/files/${file.id}`, file.fileName, mimeOf(file.fileName))}
                  accessibilityRole="button"
                />
              ))}
            </>
          )
        )}
      </Card.Content>
    </Card>
  );
}
