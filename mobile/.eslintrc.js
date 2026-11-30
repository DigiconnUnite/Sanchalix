module.exports = {
  root: true,
  extends: '@react-native',
  rules: {
    // `void promise` marks a promise deliberately not awaited, as in the web app.
    'no-void': 'off',
    // React Native Paper takes icons and list adornments as render props.
    'react/no-unstable-nested-components': ['warn', { allowAsProps: true }],
  },
};
