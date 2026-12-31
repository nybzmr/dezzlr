const fs = require('node:fs/promises');
const path = require('node:path');
const { withAndroidStyles, withDangerousMod } = require('expo/config-plugins');

// The SDK template supplies an Expo bitmap even when the legacy splash field is set.
// Reference our own drawable on both sides of Android 12's system splash transition.
module.exports = function withAndroidBrand(config) {
  withDangerousMod(config, [
    'android',
    async (mod) => {
      const res = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res');
      const assets = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/assets');
      await fs.mkdir(assets, { recursive: true });
      await fs.copyFile(
        path.join(mod.modRequest.projectRoot, 'assets/LUCIDE-LICENSE.txt'),
        path.join(assets, 'LUCIDE-LICENSE.txt'),
      );
      await fs.mkdir(path.join(res, 'drawable-nodpi'), { recursive: true });
      await fs.copyFile(
        path.join(mod.modRequest.projectRoot, config.splash.image),
        path.join(res, 'drawable-nodpi/dezzlr_launch_logo.png'),
      );
      await fs.writeFile(
        path.join(res, 'drawable/dezzlr_launch.xml'),
        `<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item><shape><solid android:color="${config.splash.backgroundColor}"/></shape></item>
  <item android:width="180dp" android:height="180dp" android:gravity="center" android:drawable="@drawable/dezzlr_launch_logo"/>
</layer-list>`,
      );
      return mod;
    },
  ]);
  return withAndroidStyles(config, (mod) => {
    const splash = mod.modResults.resources.style.find(
      (style) => style.$.name === 'Theme.App.SplashScreen',
    );
    if (!splash) throw new Error('Android template lacks a launch theme');
    const colors = {
      'android:windowBackground': '@drawable/dezzlr_launch',
      'android:windowSplashScreenBackground': config.splash.backgroundColor,
      'android:windowSplashScreenAnimatedIcon': '@drawable/dezzlr_launch_logo',
    };
    splash.item = (splash.item || []).filter((item) => !(item.$.name in colors));
    for (const [name, value] of Object.entries(colors)) splash.item.push({ $: { name }, _: value });
    return mod;
  });
};
