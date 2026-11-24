const fs = require('node:fs/promises');
const path = require('node:path');
const { withMainApplication, withDangerousMod } = require('expo/config-plugins');

/** Lets a screen switch off Android's navigation-bar contrast strip (see Drink2SystemBarsPackage.kt). */
module.exports = (config) => {
  config = withMainApplication(config, (mod) => {
    if (!mod.modResults.contents.includes('add(Drink2SystemBarsPackage())')) {
      const next = mod.modResults.contents.replace(/PackageList\(this\)\.packages\.apply\s*\{/, '$&\n              add(Drink2SystemBarsPackage())');
      if (next === mod.modResults.contents) throw new Error('Could not register the system bars native package.');
      mod.modResults.contents = next;
    }
    return mod;
  });
  return withDangerousMod(config, ['android', async (mod) => {
    const java = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/java', ...mod.android.package.split('.'));
    await fs.mkdir(java, { recursive: true });
    const kotlin = await fs.readFile(path.join(__dirname, 'system/Drink2SystemBarsPackage.kt'), 'utf8');
    await fs.writeFile(path.join(java, 'Drink2SystemBarsPackage.kt'), kotlin.replaceAll('__PACKAGE__', mod.android.package));
    return mod;
  }]);
};
