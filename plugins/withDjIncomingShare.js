const fs = require('node:fs');
const path = require('node:path');
const plist = require('@expo/plist').default;
const { withPlugins, withXcodeProject } = require('@expo/config-plugins');

function withShareLabel(config) {
  return withXcodeProject(config, config => {
    const file = path.join(config.modRequest.platformProjectRoot, 'expo-sharing-extension', 'Info.plist');
    if (!fs.existsSync(file)) return config;
    const info = plist.parse(fs.readFileSync(file, 'utf8'));
    info.CFBundleDisplayName = 'HolySic DJ';
    fs.writeFileSync(file, plist.build(info));
    return config;
  });
}

module.exports = config => {
  // The current TrollStore packaging signs only the app and the widget.
  // Opt in for iOS builds that can sign the share extension and its App Group.
  if (process.env.HOLYSIC_DJ_IOS_SHARE_EXTENSION !== '1') return config;
  return withPlugins(config, [
    ['expo-sharing', { ios: { enabled: true, appGroupId: 'group.com.holysic.music', activationRule: { supportsText: true } } }],
    withShareLabel,
  ]);
};
