// INVARIANT: Exclude files/SQLite and the Android database domain from cloud backup and device transfer across API <=30 and API 31+ so wiped progression cannot resurrect on restore; generated XML comments must never contain `--`.
const { createRunOncePlugin, withAndroidManifest, withDangerousMod } =
  require("@expo/config-plugins");

const fs = require("node:fs");
const path = require("node:path");

const DATA_EXTRACTION_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<!--
  Data extraction rules for API 31+ (android:dataExtractionRules).
  Auto-backup policy (campaign 010 audit B7, codified by the local config
  plugin plugins/with-android-backup-rules.js): exclude files/SQLite and the
  database domain from cloud backup and device-to-device transfer so wiped
  progression data cannot be resurrected by a restore. SharedPreferences
  remain eligible. Generated file: edit the plugin, not this copy.
-->
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="database" path="." />
        <exclude domain="file" path="SQLite" />
    </cloud-backup>
    <device-transfer>
        <exclude domain="database" path="." />
        <exclude domain="file" path="SQLite" />
    </device-transfer>
</data-extraction-rules>
`;

const BACKUP_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<!--
  Auto-backup rules for API 30 and below (android:fullBackupContent).
  Campaign 010 audit B7: exclude files/SQLite and the database domain so wiped
  progression data cannot be resurrected by a cloud restore. API 31+ devices
  use data_extraction_rules.xml instead. Generated file: edit the plugin
  (plugins/with-android-backup-rules.js), not this copy.
-->
<full-backup-content>
    <exclude domain="database" path="." />
    <exclude domain="file" path="SQLite" />
</full-backup-content>
`;

function writeRuleFiles(androidRoot) {
  const resXmlDir = path.join(androidRoot, "app", "src", "main", "res", "xml");
  fs.mkdirSync(resXmlDir, { recursive: true });
  fs.writeFileSync(
    path.join(resXmlDir, "data_extraction_rules.xml"),
    DATA_EXTRACTION_RULES_XML,
  );
  fs.writeFileSync(path.join(resXmlDir, "backup_rules.xml"), BACKUP_RULES_XML);
}

const withBackupRuleFiles = (config) =>
  withDangerousMod(config, [
    "android",
    (modConfig) => {
      writeRuleFiles(modConfig.modRequest.platformProjectRoot);
      return modConfig;
    },
  ]);

const withBackupManifestAttributes = (config) =>
  withAndroidManifest(config, (modConfig) => {
    const application = modConfig.modResults.manifest.application?.[0];
    if (!application) {
      throw new Error(
        "withAndroidBackupRules: no <application/> node in AndroidManifest",
      );
    }
    application.$["android:dataExtractionRules"] = "@xml/data_extraction_rules";
    application.$["android:fullBackupContent"] = "@xml/backup_rules";
    return modConfig;
  });

module.exports = createRunOncePlugin(
  (config) => withBackupManifestAttributes(withBackupRuleFiles(config)),
  "with-android-backup-rules",
  "1.0.0",
);

module.exports.DATA_EXTRACTION_RULES_XML = DATA_EXTRACTION_RULES_XML;
module.exports.BACKUP_RULES_XML = BACKUP_RULES_XML;
