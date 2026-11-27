import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect } from 'react';
import { useAuth } from './auth';
import { Icon } from './Icon';
import type { IconKey } from './icons';
import { startOutbox } from './outbox';
import { AttendanceSectionsScreen, AttendanceSheetScreen } from './screens/AttendanceScreen';
import { CheckScreen } from './screens/CheckScreen';
import { HomeScreen } from './screens/HomeScreen';
import { HomeworkScreen } from './screens/HomeworkScreen';
import { NotificationsScreen } from './screens/NotificationsScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { SignInScreen } from './screens/SignInScreen';
import { startPush } from './push';
import { strings } from './strings';

export type Tabs = { Home: undefined; Attendance: undefined; Notifications: undefined; Profile: undefined };
export type Stack = {
  SignIn: undefined;
  Tabs: undefined;
  Homework: { id: string; student?: string };
  Check: { homeworkId: string; studentId: string };
  AttendanceSheet: { sectionId: string; name: string };
};

const Tab = createBottomTabNavigator<Tabs>();
const Root = createNativeStackNavigator<Stack>();

const tabIcon =
  (name: IconKey) =>
  ({ color, size, focused }: { color: string; size: number; focused: boolean }) => <Icon name={name} size={size} color={color} filled={focused} />;

function TabsScreen() {
  const { me } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<Stack>>();

  useEffect(() => {
    let stop = () => undefined as void;
    void startPush((link) => {
      const homework = link.match(/^\/homework\/([0-9a-f]{24})/)?.[1];
      if (homework) navigation.navigate('Homework', { id: homework });
      else navigation.navigate('Tabs', { screen: 'Notifications' } as never);
    }).then((unsubscribe) => {
      stop = unsubscribe;
    });
    const stopOutbox = me?.role === 'teacher' ? startOutbox() : () => undefined;
    return () => {
      stop();
      stopOutbox();
    };
  }, [navigation, me?.role]);

  return (
    <Tab.Navigator>
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{ title: me?.role === 'parent' ? strings.tabs.home : strings.tabs.today, tabBarIcon: tabIcon('dashboard') }}
      />
      {me?.role === 'teacher' && (
        <Tab.Screen
          name="Attendance"
          component={AttendanceSectionsScreen}
          options={{ title: strings.attendance.tab, tabBarIcon: tabIcon('attendance') }}
        />
      )}
      <Tab.Screen name="Notifications" component={NotificationsScreen} options={{ title: strings.tabs.notifications, tabBarIcon: tabIcon('notifications') }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: strings.tabs.profile, tabBarIcon: tabIcon('profile') }} />
    </Tab.Navigator>
  );
}

export function Navigation() {
  const { me } = useAuth();
  return (
    <Root.Navigator>
      {me ? (
        <>
          <Root.Screen name="Tabs" component={TabsScreen} options={{ headerShown: false }} />
          <Root.Screen name="Homework" component={HomeworkScreen} options={{ title: strings.home.homework }} />
          <Root.Screen name="Check" component={CheckScreen} options={{ title: strings.homework.submissions }} />
          <Root.Screen
            name="AttendanceSheet"
            component={AttendanceSheetScreen}
            options={({ route }) => ({ title: route.params.name })}
          />
        </>
      ) : (
        <Root.Screen name="SignIn" component={SignInScreen} options={{ headerShown: false }} />
      )}
    </Root.Navigator>
  );
}
