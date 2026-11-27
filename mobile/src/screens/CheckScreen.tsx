import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, HelperText, List, Text, TextInput } from 'react-native-paper';
import { api, ApiError } from '../api';
import type { Stack } from '../navigation';
import { strings } from '../strings';
import type { HomeworkDetail } from '../types';
import { Failed, Loading, mimeOf, openFile, StatusChip, styles, useLoad, when } from '../ui';

const t = strings.homework;
type Props = NativeStackScreenProps<Stack, 'Check'>;

/** The teacher reads one student's work, gives marks and feedback, and moves on to the next unchecked piece. */
export function CheckScreen({ route, navigation }: Props) {
  const { homeworkId, studentId } = route.params;
  const { data, error, reload } = useLoad(() => api<HomeworkDetail>(`/api/v1/mobile/homework/${homeworkId}`), `${homeworkId}:${studentId}`);
  const roster = data?.view.kind === 'staff' ? data.view : null;
  const row = roster?.roster.find((candidate) => candidate.studentId === studentId);
  const [marks, setMarks] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; fields: Record<string, string> } | null>(null);

  useEffect(() => {
    setMarks(row?.submission?.marks == null ? '' : String(row.submission.marks));
    setFeedback(row?.submission?.feedback ?? '');
  }, [row]);

  if (error && !data) return <Failed message={error} onRetry={() => void reload()} />;
  if (!data || !roster || !row?.submission) return <Loading />;
  const submission = row.submission;
  const handedIn = roster.roster.filter((candidate) => candidate.submission);
  const next = handedIn.slice(handedIn.indexOf(row) + 1).find((candidate) => candidate.status !== 'evaluated');

  async function save(goNext: boolean) {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/api/v1/mobile/submissions/${submission.id}/evaluation`, { body: { marks, feedback } });
      if (goNext && next) navigation.replace('Check', { homeworkId, studentId: next.studentId });
      else navigation.goBack();
    } catch (failure) {
      setProblem(
        failure instanceof ApiError ? { message: failure.message, fields: failure.fieldErrors } : { message: String(failure), fields: {} },
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <View style={styles.row}>
        <Text variant="headlineSmall" accessibilityRole="header" style={styles.fill}>
          {row.name}
        </Text>
        <StatusChip status={row.status} />
      </View>
      <Text variant="bodySmall">{t.handedIn(when(submission.submittedAt))}</Text>
      {submission.text ? <Text variant="bodyLarge">{submission.text}</Text> : null}
      {submission.attachments.map((file) => (
        <List.Item
          key={file.id}
          title={file.fileName}
          left={(props) => <List.Icon {...props} icon="view" />}
          onPress={() => void openFile(`/api/v1/homework/submissions/${submission.id}/files/${file.id}`, file.fileName, mimeOf(file.fileName))}
          accessibilityRole="button"
        />
      ))}
      {problem && !Object.keys(problem.fields).length && (
        <HelperText type="error" visible>
          {problem.message}
        </HelperText>
      )}
      {roster.canEvaluate && (
        <>
          {data.graded && (
            <>
              <TextInput mode="outlined" label={t.marksOutOf(data.maxMarks ?? 0)} value={marks} onChangeText={setMarks} keyboardType="decimal-pad" />
              {problem?.fields.marks && (
                <HelperText type="error" visible>
                  {problem.fields.marks}
                </HelperText>
              )}
            </>
          )}
          <TextInput mode="outlined" label={t.feedback} value={feedback} onChangeText={setFeedback} multiline numberOfLines={3} maxLength={1000} />
          <View style={styles.row}>
            <Button mode="outlined" loading={busy} disabled={busy} onPress={() => void save(false)}>
              {t.save}
            </Button>
            {next && (
              <Button mode="contained" loading={busy} disabled={busy} onPress={() => void save(true)}>
                {t.saveNext}
              </Button>
            )}
          </View>
        </>
      )}
    </ScrollView>
  );
}
