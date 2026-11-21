const fs = require('fs/promises');
const path = require('path');
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
} = require('expo/config-plugins');

const RESOURCE_NAME = 'streamline3_ubt_root';

function withSupabaseNetworkTrust(config, options = {}) {
  const hostname = options.hostname;
  const certificate = options.certificate;
  const trustManagedNetwork = options.trustManagedNetwork === true;
  const trustUserCertificatesForHostname = options.trustUserCertificatesForHostname === true;

  if (!hostname || !/^[a-z0-9.-]+$/i.test(hostname)) {
    throw new Error('withSupabaseNetworkTrust requires a valid hostname.');
  }
  if (!certificate) {
    throw new Error('withSupabaseNetworkTrust requires a certificate path.');
  }

  config = withAndroidManifest(config, (androidConfig) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(
      androidConfig.modResults,
    );
    application.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    return androidConfig;
  });

  return withDangerousMod(config, [
    'android',
    async (androidConfig) => {
      const resourceRoot = path.join(
        androidConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
      );
      const rawDirectory = path.join(resourceRoot, 'raw');
      const xmlDirectory = path.join(resourceRoot, 'xml');
      const sourceCertificate = path.resolve(
        androidConfig.modRequest.projectRoot,
        certificate,
      );
      const certificateContents = await fs.readFile(sourceCertificate, 'utf8');

      if (!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(certificateContents)) {
        throw new Error('The Android trust certificate must contain PEM data only.');
      }

      await fs.mkdir(rawDirectory, { recursive: true });
      await fs.mkdir(xmlDirectory, { recursive: true });
      await fs.writeFile(
        path.join(rawDirectory, `${RESOURCE_NAME}.pem`),
        certificateContents,
        'utf8',
      );
      const managedRoot = trustManagedNetwork
        ? `      <certificates src="@raw/${RESOURCE_NAME}" />\n`
        : '';
      const userCertificateStore = trustUserCertificatesForHostname
        ? '      <certificates src="user" />\n'
        : '';

      await fs.writeFile(
        path.join(xmlDirectory, 'network_security_config.xml'),
        `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors>
      <certificates src="system" />
${managedRoot}    </trust-anchors>
  </base-config>
  <domain-config cleartextTrafficPermitted="false">
    <domain includeSubdomains="false">${hostname}</domain>
    <trust-anchors>
      <certificates src="system" />
      <certificates src="@raw/${RESOURCE_NAME}" />
${userCertificateStore}    </trust-anchors>
  </domain-config>
</network-security-config>
`,
        'utf8',
      );

      // Local Metro is HTTP in development. Release resources stay HTTPS only.
      const debugXmlDirectory = path.join(androidConfig.modRequest.platformProjectRoot, 'app', 'src', 'debug', 'res', 'xml');
      await fs.mkdir(debugXmlDirectory, { recursive: true });
      const mainXml = await fs.readFile(path.join(xmlDirectory, 'network_security_config.xml'), 'utf8');
      await fs.writeFile(path.join(debugXmlDirectory, 'network_security_config.xml'), mainXml.replace('<base-config cleartextTrafficPermitted="false">', '<base-config cleartextTrafficPermitted="true">'), 'utf8');
      return androidConfig;
    },
  ]);
}

module.exports = withSupabaseNetworkTrust;
