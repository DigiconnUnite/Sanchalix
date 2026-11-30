// The Android emulator reaches the developer's machine at 10.0.2.2. A phone on the same Wi-Fi needs the machine's
// LAN address here instead.
export const API_URL = __DEV__ ? 'http://10.0.2.2:3000' : 'https://app.sanchalix.app';
