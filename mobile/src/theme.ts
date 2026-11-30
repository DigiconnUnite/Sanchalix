import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

// The web app's accent (ADR-021): burnt orange keeps 4.5:1 under white text; dark mode uses a lighter step under dark text.
export const lightTheme: MD3Theme = {
  ...MD3LightTheme,
  colors: { ...MD3LightTheme.colors, primary: '#c2410c', onPrimary: '#ffffff', primaryContainer: '#ffedd5', onPrimaryContainer: '#431407' },
};

export const darkTheme: MD3Theme = {
  ...MD3DarkTheme,
  colors: { ...MD3DarkTheme.colors, primary: '#fb923c', onPrimary: '#431407', primaryContainer: '#7c2d12', onPrimaryContainer: '#ffedd5' },
};
