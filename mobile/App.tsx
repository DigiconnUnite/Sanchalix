import { DarkTheme as NavigationDark, DefaultTheme as NavigationLight, NavigationContainer } from '@react-navigation/native';
import { StatusBar, useColorScheme } from 'react-native';
import { adaptNavigationTheme, PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/auth';
import { paperIcon } from './src/Icon';
import { Navigation } from './src/navigation';
import { darkTheme, lightTheme } from './src/theme';
import { Loading } from './src/ui';

const { LightTheme, DarkTheme } = adaptNavigationTheme({
  reactNavigationLight: NavigationLight,
  reactNavigationDark: NavigationDark,
  materialLight: lightTheme,
  materialDark: darkTheme,
});

function Root() {
  const { ready } = useAuth();
  return ready ? <Navigation /> : <Loading />;
}

export default function App() {
  const dark = useColorScheme() === 'dark';
  return (
    <SafeAreaProvider>
      <PaperProvider theme={dark ? darkTheme : lightTheme} settings={{ icon: paperIcon }}>
        <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
        <NavigationContainer theme={dark ? DarkTheme : LightTheme}>
          <AuthProvider>
            <Root />
          </AuthProvider>
        </NavigationContainer>
      </PaperProvider>
    </SafeAreaProvider>
  );
}
