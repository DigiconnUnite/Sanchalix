module.exports = {
  preset: '@react-native/jest-preset',
  // AsyncStorage ships its test double as an ES module, so it is transformed like React Native itself.
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-native-async-storage)/)'],
};
