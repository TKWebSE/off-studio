#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/src"
git archive HEAD | tar -x -C "$work/src"
cp -r node_modules "$work/src/"
(
cd "$work/src"
npm run build:web
node --input-type=module <<'JS'
import fs from 'node:fs';
const path = 'capacitor.config.json';
const config = JSON.parse(fs.readFileSync(path));
if (config.appId !== 'io.github.tkwebse.offstudio' || config.server) throw Error('Review config');
config.android.adjustMarginsForEdgeToEdge = 'disable';
config.appId += '.trial';
config.appName += ' 試用版';
fs.writeFileSync(path, JSON.stringify(config));
JS
./node_modules/.bin/cap add android
./node_modules/.bin/cap sync android
f=android/app/src/main/java/io/github/tkwebse/offstudio/trial/MainActivity.java
cat > "$f" <<'JAVA'
package io.github.tkwebse.offstudio.trial;

import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onStart() {
        super.onStart();
        // Keys and pads are held for as long as a note should sound, so a long press must not
        // vibrate or start text selection. Touch events still reach the page.
        WebView web = getBridge().getWebView();
        android.view.View content = findViewById(android.R.id.content);
        content.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        content.requestApplyInsets();
        web.setHapticFeedbackEnabled(false);
        web.setLongClickable(false);
        web.setOnLongClickListener(v -> true);
    }
}
JAVA
res=android/app/src/main/res
rm -rf "$res/mipmap-anydpi-v26"
for d in "$res"/mipmap-*; do
  cp assets/icon-512.png "$d/ic_launcher.png"
  cp assets/icon-512.png "$d/ic_launcher_round.png"
  rm -f "$d/ic_launcher_foreground.png"
done

cd android
sed -i '/android.permission.INTERNET/d;s/android:allowBackup="true"/android:allowBackup="false"/' app/src/main/AndroidManifest.xml
sed -i 's/versionName ".*"/versionName "0.2.3-trial"/' app/build.gradle
# Unique trial key, even when a developer has a local debug keystore.
export TRIAL_STORE="$work/trial.p12"
export TRIAL_PASS=$(openssl rand -hex 24)
keytool -genkeypair -keystore "$TRIAL_STORE" -storepass:env TRIAL_PASS -alias trial \
  -dname "CN=Android Debug,O=Android,C=US" -keyalg RSA -keysize 2048 -validity 3650
cat >> app/build.gradle <<'GRADLE'

// Avoid v1 JAR metadata warnings. Require full APK signatures.
android.defaultConfig.minSdk = 26
android.signingConfigs.debug {
    enableV1Signing = false
    enableV2Signing = true
    enableV3Signing = true
    storeFile file(System.getenv("TRIAL_STORE"))
    storePassword System.getenv("TRIAL_PASS")
    keyAlias 'trial'
    keyPassword System.getenv("TRIAL_PASS")
}
GRADLE
bash gradlew assembleDebug --no-daemon
)
apk=OffStudio-0.2.3-trial.apk
cp "$work/src/android/app/build/outputs/apk/debug/app-debug.apk" "$apk"
apksigner verify --verbose --print-certs -Werr "$apk" | tee "$work/signature"
for v in 2 3; do grep -E "^Verified using v$v scheme .*: true$" "$work/signature"; done
aapt2 dump badging "$apk" > "$work/info"
grep "^package: name='io.github.tkwebse.offstudio.trial' versionCode='1' versionName='0.2.3-trial'" "$work/info"
grep '^application-debuggable' "$work/info"
if grep '^uses-permission' "$work/info" | grep -v 'io.github.tkwebse.offstudio.trial.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'; then exit 1; fi
sha256sum "$apk"
