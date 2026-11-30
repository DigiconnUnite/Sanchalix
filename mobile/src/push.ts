import {
  getInitialNotification,
  getMessaging,
  getToken,
  onNotificationOpenedApp,
  onTokenRefresh,
  type RemoteMessage,
} from '@react-native-firebase/messaging';
import { PermissionsAndroid, Platform } from 'react-native';
import { api } from './api';

type Open = (link: string) => void;

// Push is optional: without the school's google-services.json Firebase isn't set up, and these calls fail quietly.
const messaging = () => {
  try {
    return getMessaging();
  } catch {
    return null;
  }
};

const register = (token: string) => api('/api/v1/mobile/devices', { body: { token } }).catch(() => undefined);

/** After sign-in: asks for permission (Android 13+), registers this phone, and opens what a tapped notification links to. */
export async function startPush(open: Open) {
  const instance = messaging();
  if (!instance) return () => undefined;
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }
  const follow = (message: RemoteMessage | null) => {
    const link = message?.data?.link;
    if (typeof link === 'string') open(link);
  };
  try {
    await register(await getToken(instance));
    follow(await getInitialNotification(instance));
  } catch {
    return () => undefined;
  }
  const stopRefresh = onTokenRefresh(instance, (token) => void register(token));
  const stopOpened = onNotificationOpenedApp(instance, follow);
  return () => {
    stopRefresh();
    stopOpened();
  };
}

/** Before sign-out, so a shared phone stops getting the last person's notifications. */
export async function stopPush() {
  const instance = messaging();
  if (!instance) return;
  const token = await getToken(instance).catch(() => null);
  if (token) await api('/api/v1/mobile/devices', { method: 'DELETE', body: { token } }).catch(() => undefined);
}
