// Which build this is. The iOS IPA workflow overwrites this file before compiling
// (scripts/ios/stamp-build.js) with the run number, commit and time, so the app can tell an
// update from a relaunch. Local / dev builds keep these values.

export const BUILD_INFO = {
  version: '1.0.0-beta.1',
  build: 'dev',
  commit: 'dev',
  builtAt: '',
};
