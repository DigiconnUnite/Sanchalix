import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, Dialog, List, Portal, Text } from 'react-native-paper';
import { useAuth } from '../auth';
import { readQueue } from '../outbox';
import { strings } from '../strings';
import { styles } from '../ui';

const t = strings.profile;

export function ProfileScreen() {
  const { me, signOut } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [unsent, setUnsent] = useState(0);
  useEffect(() => {
    if (confirming) void readQueue().then((queue) => setUnsent(queue.length));
  }, [confirming]);
  if (!me) return null;
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text variant="headlineSmall" accessibilityRole="header">
        {me.name}
      </Text>
      <List.Item title={me.school.name} description={t.role[me.role]} left={(props) => <List.Icon {...props} icon="school" />} />
      {me.children.map((child) => (
        <List.Item key={child.id} title={child.name} left={(props) => <List.Icon {...props} icon="students" />} />
      ))}
      <Button mode="outlined" icon="signOut" onPress={() => setConfirming(true)}>
        {t.signOut}
      </Button>
      <Portal>
        <Dialog visible={confirming} onDismiss={() => setConfirming(false)}>
          <Dialog.Title>{t.signOutTitle}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{unsent > 0 ? t.unsent(unsent) : t.signOutBody}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirming(false)}>{t.cancel}</Button>
            <Button onPress={() => void signOut()}>{t.signOut}</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </ScrollView>
  );
}
