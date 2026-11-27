import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FlatList, RefreshControl } from 'react-native';
import { Button, Divider, List, useTheme } from 'react-native-paper';
import { api } from '../api';
import { Icon } from '../Icon';
import type { Stack, Tabs } from '../navigation';
import { strings } from '../strings';
import type { Notice } from '../types';
import { Empty, Failed, Loading, styles, useLoad, when } from '../ui';

type Props = CompositeScreenProps<BottomTabScreenProps<Tabs, 'Notifications'>, NativeStackScreenProps<Stack>>;

export function NotificationsScreen({ navigation }: Props) {
  const theme = useTheme();
  const { data, error, refreshing, reload } = useLoad(() => api<{ items: Notice[]; unread: number }>('/api/v1/mobile/notifications'), '');
  if (error && !data) return <Failed message={error} onRetry={() => void reload()} />;
  if (!data) return <Loading />;

  const open = async (notice: Notice) => {
    if (!notice.read) await api('/api/v1/mobile/notifications/read', { body: [notice.id] }).catch(() => undefined);
    const homework = notice.link?.match(/^\/homework\/([0-9a-f]{24})/)?.[1];
    if (homework) navigation.navigate('Homework', { id: homework });
    else void reload();
  };

  return (
    <FlatList
      data={data.items}
      keyExtractor={(item) => item.id}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}
      ItemSeparatorComponent={Divider}
      ListHeaderComponent={
        data.unread > 0 ? (
          <Button
            style={styles.end}
            onPress={async () => {
              await api('/api/v1/mobile/notifications/read', { body: 'all' });
              void reload();
            }}
          >
            {strings.notifications.markAll}
          </Button>
        ) : undefined
      }
      ListEmptyComponent={<Empty icon="notifications" text={strings.notifications.empty} />}
      contentContainerStyle={data.items.length ? undefined : styles.page}
      renderItem={({ item }) => (
        <List.Item
          title={item.title}
          titleStyle={item.read ? undefined : styles.unread}
          description={[item.body, when(item.createdAt)].filter(Boolean).join('\n')}
          descriptionNumberOfLines={3}
          left={() => <Icon name="notifications" size={24} color={theme.colors.onSurfaceVariant} filled={!item.read} />}
          onPress={() => void open(item)}
          accessibilityRole="button"
          accessibilityState={{ selected: !item.read }}
        />
      )}
    />
  );
}
