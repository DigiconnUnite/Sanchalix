import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { Banner, Card, Chip, Divider, List, Text, useTheme } from 'react-native-paper';
import { api } from '../api';
import { Icon } from '../Icon';
import type { Stack, Tabs } from '../navigation';
import { strings } from '../strings';
import type { FamilyHome, PtmRow, TeacherHome } from '../types';
import { day, Empty, Failed, Loading, money, openFile, StatusChip, styles, useLoad } from '../ui';

const t = strings.home;
type Props = CompositeScreenProps<BottomTabScreenProps<Tabs, 'Home'>, NativeStackScreenProps<Stack>>;

export function HomeScreen({ navigation }: Props) {
  const [student, setStudent] = useState<string | undefined>();
  const { data, error, refreshing, reload } = useLoad(
    () => api<FamilyHome | TeacherHome>(`/api/v1/mobile/home${student ? `?student=${student}` : ''}`),
    student ?? '',
  );
  if (error && !data) return <Failed message={error} onRetry={() => void reload()} />;
  if (!data) return <Loading />;
  const openHomework = (id: string) => navigation.navigate('Homework', { id, ...(student && { student }) });

  return (
    <ScrollView
      contentContainerStyle={styles.page}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}
    >
      {data.kind === 'family' ? (
        <Family
          home={data}
          onChild={setStudent}
          onHomework={openHomework}
          onPtm={(id) => navigation.navigate('Ptm', { id, student: data.selected.id })}
        />
      ) : (
        <Teacher home={data} onHomework={openHomework} />
      )}
    </ScrollView>
  );
}

function Family({
  home,
  onChild,
  onHomework,
  onPtm,
}: {
  home: FamilyHome;
  onChild: (id: string) => void;
  onHomework: (id: string) => void;
  onPtm: (id: string) => void;
}) {
  const theme = useTheme();
  // Optional: a failure here hides the card rather than the whole home screen.
  const ptms = useLoad(() => api<PtmRow[]>('/api/v1/mobile/ptm').catch(() => []), home.selected.id);
  const due = home.fees.invoices.filter((invoice) => invoice.balanceMinor > 0 && invoice.status !== 'void');
  return (
    <>
      {home.children.length > 1 && (
        <View style={styles.row} accessibilityRole="radiogroup">
          {home.children.map((child) => (
            <Chip
              key={child.id}
              selected={child.id === home.selected.id}
              showSelectedCheck
              onPress={() => onChild(child.id)}
              accessibilityRole="radio"
              accessibilityState={{ checked: child.id === home.selected.id }}
            >
              {child.name}
            </Chip>
          ))}
        </View>
      )}
      <View>
        <Text variant="headlineSmall" accessibilityRole="header">
          {home.selected.name}
        </Text>
        {home.selected.classSection && <Text variant="bodyMedium">{home.selected.classSection}</Text>}
      </View>

      {home.reportCardId && (
        <Banner
          visible
          icon={({ size }) => <Icon name="reportCard" size={size} color={theme.colors.primary} />}
          actions={[
            {
              label: t.openReportCard,
              onPress: () => void openFile(`/api/v1/report-cards/${home.reportCardId}/pdf`, 'report-card.pdf', 'application/pdf'),
            },
          ]}
        >
          {t.reportCard}
        </Banner>
      )}

      {(ptms.data ?? []).length > 0 && (
        <Card mode="outlined">
          <Card.Title title={strings.ptm.title} left={({ size }) => <Icon name="ptm" size={size} color={theme.colors.onSurface} />} />
          {(ptms.data ?? []).map((ptm) => (
            <List.Item
              key={ptm.id}
              title={ptm.title}
              description={`${day(ptm.date)} · ${ptm.time}`}
              onPress={() => onPtm(ptm.id)}
              accessibilityRole="button"
            />
          ))}
        </Card>
      )}

      <Card mode="outlined">
        <Card.Title title={t.attendance} left={({ size }) => <Icon name="attendance" size={size} color={theme.colors.onSurface} />} />
        <Card.Content>
          <Text variant="displaySmall">{home.attendance.percent === null ? '—' : `${home.attendance.percent}%`}</Text>
        </Card.Content>
      </Card>

      <Card mode="outlined">
        <Card.Title title={t.homework} left={({ size }) => <Icon name="homework" size={size} color={theme.colors.onSurface} />} />
        {home.homework.length === 0 ? (
          <Empty icon="homework" text={t.noHomework} />
        ) : (
          home.homework.map((item, index) => (
            <View key={item.id}>
              {index > 0 && <Divider />}
              <List.Item
                title={item.title}
                description={`${item.subject} · ${t.due(day(item.dueOn))}`}
                onPress={() => onHomework(item.id)}
                accessibilityRole="button"
                right={() => <StatusChip status={item.status} />}
              />
            </View>
          ))
        )}
      </Card>

      <Card mode="outlined">
        <Card.Title title={t.today} left={({ size }) => <Icon name="timetable" size={size} color={theme.colors.onSurface} />} />
        {home.periods.length === 0 ? (
          <Empty icon="timetable" text={t.noClasses} />
        ) : (
          home.periods.map((period) => (
            <List.Item key={period.number} title={period.subject} description={`${t.period(period.number)} · ${period.time} · ${period.teacher}`} />
          ))
        )}
      </Card>

      {home.exams.length > 0 && (
        <Card mode="outlined">
          <Card.Title title={t.exams} left={({ size }) => <Icon name="exams" size={size} color={theme.colors.onSurface} />} />
          {home.exams.map((paper) => (
            <List.Item key={`${paper.exam}-${paper.subject}-${paper.date}`} title={paper.subject} description={`${day(paper.date)} · ${paper.exam}`} />
          ))}
        </Card>
      )}

      <Card mode="outlined">
        <Card.Title title={t.fees} left={({ size }) => <Icon name="fees" size={size} color={theme.colors.onSurface} />} />
        {due.length === 0 ? (
          <Empty icon="fees" text={t.noFees} />
        ) : (
          due.map((invoice) => (
            <List.Item key={invoice.id} title={invoice.installment} description={t.due(day(invoice.dueDate))} right={() => <Text>{money(invoice.balanceMinor)}</Text>} />
          ))
        )}
      </Card>

      {home.upcoming.length > 0 && (
        <Card mode="outlined">
          <Card.Title title={t.upcoming} left={({ size }) => <Icon name="calendar" size={size} color={theme.colors.onSurface} />} />
          {home.upcoming.map((event) => (
            <List.Item
              key={`${event.id}-${event.start}`}
              title={event.title}
              description={event.start === event.end ? day(event.start) : `${day(event.start)} – ${day(event.end)}`}
            />
          ))}
        </Card>
      )}
    </>
  );
}

function Teacher({ home, onHomework }: { home: TeacherHome; onHomework: (id: string) => void }) {
  const theme = useTheme();
  return (
    <>
      {home.toCheck > 0 && (
        <Banner visible icon={({ size }) => <Icon name="evaluate" size={size} color={theme.colors.primary} />}>
          {t.toCheck(home.toCheck)}
        </Banner>
      )}
      <Card mode="outlined">
        <Card.Title title={t.today} left={({ size }) => <Icon name="timetable" size={size} color={theme.colors.onSurface} />} />
        {home.periods.length === 0 ? (
          <Empty icon="timetable" text={t.noClasses} />
        ) : (
          home.periods.map((period) => (
            <List.Item
              key={period.number}
              title={`${period.section} · ${period.subject}`}
              description={`${t.period(period.number)} · ${period.start}–${period.end}`}
            />
          ))
        )}
      </Card>
      <Card mode="outlined">
        <Card.Title title={t.myHomework} left={({ size }) => <Icon name="homework" size={size} color={theme.colors.onSurface} />} />
        {home.homework.length === 0 ? (
          <Empty icon="homework" text={t.noHomework} />
        ) : (
          home.homework.map((item, index) => (
            <View key={item.id}>
              {index > 0 && <Divider />}
              <List.Item
                title={item.title}
                description={`${item.sections} · ${t.due(day(item.dueOn))}\n${t.handedIn(item.submitted, item.students)}`}
                descriptionNumberOfLines={2}
                onPress={() => onHomework(item.id)}
                accessibilityRole="button"
              />
            </View>
          ))
        )}
      </Card>
    </>
  );
}
