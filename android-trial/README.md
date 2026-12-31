# Off Studio Android 試用版

Android 15 のエミュレーターで起動したホーム、辞典のルートを D に変更した画面、Android の戻る操作でホームに戻り設定を開いた画面です。架空の初期状態で確認しました。

<img src="home.webp" width="30%" alt="ホーム"> <img src="changed.webp" width="30%" alt="Dメジャーの構成音"> <img src="settings.webp" width="30%" alt="端末内設定">

### Web 版との比較

#42 で撮影済みの PC ホームです。今回の変更は Android 試用版のみに適用します。

![Web版ホーム](../docs/home.png)

### 導入と制限

- Android 8 以上。試用専用 ID は `io.github.tkwebse.offstudio.trial`、0.2.3-trial（1）。既存の `io.github.tkwebse.offstudio` とデータを共有しません。ランチャーの「試用版」を確認してください。
- 信頼できるビルドの SHA-256 と証明書を照合し、標準インストーラーで承認します。毎回別の一時鍵で署名するため別ビルドの上書きはできません。試用版をアンインストールすると試用記録が消えます。実記録は入力しないでください。
- 通信権限なし、バックアップ無効。端末間の同期や正式配布には未対応です。実機での発音、遅延、演奏判定、長押し、機種ごとの画面配置は未検証です。

### 再現

Linux、Node 22、JDK 21、Android SDK 35 を使います。ANDROID_HOME を設定し、build-tools/35.0.0 と platform-tools に PATH を通してください。作業対象はコミット済み HEAD です。

```sh
npm ci --ignore-scripts
npm test
bash android-trial/build-trial.sh
adb install OffStudio-0.2.3-trial.apk
```

[検証実行](https://github.com/TKWebSE/off-studio/actions/runs/52896150653) では34テスト、assembleDebug、v2/v3署名、DeployDock 80aa015 の trialDebug 契約、Android 15 での辞典と設定の操作を確認しました。正式証明書の比較値は試験用の仮値です。通常の試用CIが保存するのは画面のみです。既存の main、タグ用ワークフローは別系統で、正式更新の署名互換性は未確認です。
