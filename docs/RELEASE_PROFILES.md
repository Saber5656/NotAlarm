# リリースプロファイルと本番識別子の準備（ALR-016）

`app.config.ts` が `app.json` を基底に、環境変数 `APP_VARIANT` で識別子を切り替える。判定は `config/appIdentity.ts`（純粋関数、`tests/appIdentity.test.ts`）。この設定自体は署名・アップロード・審査送信を行わない。日常の開発確認には引き続き Expo Go（SDK 57）を使う。

## 2026-12-23 の iOS 初回申請に向けた決定（#78）

SDK 57 のまま、無料・アプリ内課金なしで、iOS 配布用ビルドの作成、署名、App Store Connect への登録まで準備する。今回に限った所有者の承認で、追加費用、契約同意、審査送信、一般公開は含まない。SDK メジャー変更、Android 配布、開発環境全体の移行にも適用しない。

2026-12-24 に正式名称を **AlreadyUp** に決定した。本番ビルドでは `ALREADYUP_APP_NAME=AlreadyUp` を指定する。検証用の表示名は引き続き `AlreadyUp Preview` とする。Apple 側での名称の利用可否は登録前に確認する。

2026-12-24 に UX の確認が完了し、本人の iPhone でのテストに限り `app.alreadyup.devicetest` の Apple Developer 登録と既存の開発用証明書での署名が承認された。正式な Bundle ID と SKU は未決定。審査送信には改めて本人の確認が必要。

1. 署名前の検証には `preview` を使う。署名なしの Release アーカイブでネイティブのコンパイル、同梱アセット、権限の目的文、プライバシーマニフェストを検査できる。`app.alreadyup.prototype.preview` は Apple に登録しない。実機専用 ID で本人が試す場合は `device-test` を指定する。
2. 検証用アーカイブと申請資料の準備後に、所有者が修正後の UI と機能を確認し、識別子・SKU を決定する。承認した素材と公開 URL をそろえ、アプリ内からプライバシーポリシーにアクセスできることを確認する。
3. 所有者の確認後に、登録と本番ビルドへ進む。[Apple の登録手順](https://developer.apple.com/jp/help/app-store-connect/create-an-app-record/add-a-new-app/)に沿い、対象チームと App ID を照合する。承認済みの値で `production` を生成し、署名済みの候補を検証する。価格と課金設定を再確認し、[手動リリース](https://developer.apple.com/jp/help/app-store-connect/manage-your-apps-availability/select-an-app-store-version-release-option/)に設定する。
4. 同じ候補の実機受け入れ記録を残し、対象バージョンとビルド番号を所有者に提示する。その候補の審査送信について所有者から明示的な承認を得るまで送信しない。審査通過後も公開には別の指示が必要。

## プロファイル

| APP_VARIANT | iOS bundle / Android package | 用途 |
|---|---|---|
| 未設定 / `development` | `app.alreadyup.prototype`（現状維持） | Expo Go での開発 |
| `preview` | `app.alreadyup.prototype.preview` | 内部確認用の分離。ストア配布不可 |
| `device-test` | iOS は `app.alreadyup.devicetest`。Android の設定値は `preview` と同じ | 本人の実機確認用。表示名は AlreadyUp Preview。一般公開には使わない |
| `production` | 所有者が環境変数で与えた値のみ | 本番候補。入力が不足・不正なら設定読み込み時に失敗する |

未知の `APP_VARIANT` は development へ戻さずエラーにする。

## iPhone 専用の実機テスト

2026-12-24 に、外出先でもインストールや更新ができるよう、本人の iPhone でのテスト方法を TestFlight の内部テストに変更した。日常の Expo Go 開発と本番申請の方針は維持する。

実機専用 ID の候補を作るときは、新しい作業コピーで `npm ci` の後に以下を実行する。

```sh
export APP_VARIANT=device-test
npx expo config --type public
npx expo prebuild --platform ios
```

アーカイブ作成時にも同じ環境変数を指定する。生成後のアプリと同梱の Expo 設定の両方で `app.alreadyup.devicetest` を確認する。開発署名した IPA は直接インストール用。TestFlight には以下の手順で配布署名する。チーム、端末識別子、署名用のファイルや配布物を Git に保存しない。

### TestFlight で本人だけに配布する

1. 初回は Apple のチームと既存アプリを確認する。所有者が App Store Connect の登録先、Bundle ID、SKU を確定するまで、新規登録やアップロードは行わない。[Apple の仕様](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/)では、SKU は登録後、Bundle ID は初回アップロード後に変更できない。実機専用 ID を正式版の登録に流用しない。本番用 ID でのテストは所有者がその用途を明示的に承認した場合に限り、承認済みの値で `production` を別途生成する。
2. Xcode の Release アーカイブから **TestFlight Internal Only** を選ぶ。`xcodebuild -exportArchive` を使う場合は `method=app-store-connect` と真偽値 `testFlightInternalTestingOnly=true` を指定する。ローカル検証時は `destination=export` で書き出し、署名、プロファイル、内部限定の設定、バージョンとビルド番号を確認する。次の更新時には同じバージョンで使用済みのビルド番号を再利用しない。
3. 対象アプリの TestFlight で全内部グループのメンバーと自動配布設定を確認する。本人以外に届く可能性がある場合はアップロードせず、ほかのグループの設定にも手を加えない。登録先が一致したら、同じ内部限定設定で `destination=upload` を使い、App Store Connect で処理結果を確認する。通信が途切れた場合も、再送前にビルド番号と受信状況を照合する。
4. [内部テスターの追加手順](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)に従い、本人だけの内部グループにのみ対象ビルドを割り当て、配布先を再確認する。外部テスト、公開リンク、審査送信、一般公開は行わない。内部限定のビルドは本番提出には使えない。
5. 配布可能になったら [実機の確認手順](DEVICE_TEST.md) を本人に案内する。配布処理の成功と、iPhone 上の起動・操作の結果を個別に記録する。

## production の必須入力（`.env.example` 参照、Git には空欄のみ）

`ALREADYUP_APP_NAME` / `ALREADYUP_IOS_BUNDLE_ID` / `ALREADYUP_ANDROID_PACKAGE` / `ALREADYUP_PRIVACY_URL` / `ALREADYUP_SUPPORT_URL` / `ALREADYUP_ASSETS_APPROVED=true`

任意: `ALREADYUP_EAS_OWNER`（ローカル production ビルドに EAS は不要。前後空白を除去し、設定されている場合のみ `owner` に入れる）。

拒否するもの: 未設定・空白、`prototype` を含む識別子、iOS の実機専用 ID（大文字小文字を区別しない）、形式不正の識別子、https 以外・URL として不正・`example.com`/`localhost` 等のプレースホルダホストの URL（形式検証のみ。実在・到達性は確認しない）、`ALREADYUP_ASSETS_APPROVED` が `true` 以外。プライバシー/サポート URL は `extra.privacyPolicyUrl` / `extra.supportUrl` に入る。

確認: `APP_VARIANT=production npx expo config --type public`（入力なしでエラーになること）。

## 所有者の決定待ち（未決。エージェントは値を作らない）

- [ ] 所有主体（EAS owner / Apple・Google 開発者アカウント）
- [ ] 正式な bundle identifier / Android package
- [ ] 公開プライバシーポリシー URL、サポート URL（公開状態・到達性は未確認）
- [ ] ストア説明文・スクリーンショット・年齢区分
- [ ] 識別子変更時の既存データ・通知・権限の移行方針
- [ ] 本番アイコン類の承認（`ALREADYUP_ASSETS_APPROVED`）
- [ ] development build / native alarm への移行判断（別途）

## 既存アセットの確認（出自は未確認）

| ファイル | サイズ | 状態 |
|---|---|---|
| `assets/icon.png` | 1024×1024 | Expo テンプレート由来の暫定アイコンの可能性。最終品ではない |
| `assets/splash-icon.png` | 1024×1024 | 同上 |
| `assets/android-icon-*.png` | 512×512 | 同上（adaptive icon 背景色 `#E6F4FE` も暫定） |
| `assets/favicon.png` | 48×48 | 同上 |
| `assets/backgrounds/circadian-*.jpg` | — | 実写風背景。ライセンス・生成元の記録が repo にない。出自の確認が必要 |

新しいブランドは別の視覚デザイン工程で作る。上記の出自記録が揃うまで、production アイコンとして承認しない。

## 実機確認（未実行）

clean install / upgrade の通知・モーション権限確認は未実施。設定の実装完了とは別に、所有者の識別子決定後に実施する。

## リリース候補の受け入れ記録（#78）

候補のコミット、ビルド番号、配布方法、OS、端末機種、実施日、各項目の結果と証拠を同じ記録に残す。個人のアラーム時刻、位置、端末識別子、認証情報は記録しない。未実施の項目を合格に含めない。

1. **識別子・公開情報**　所有者が正式に決めた値で設定を評価し、ビルドの識別子と表示名を照合する。プライバシーポリシーとサポートの各 URL はログアウトした状態で開き、公開先と内容を確認する。アイコン、背景、音源ごとに出自と利用許諾を確認する。
2. **配布方法**　Expo Go で確認できた範囲を明記する。ロック中の鳴動（#26）、未起動時の予約補充（#27）、終了中の Watch 操作（#28）について、対象 OS、保証する動作、未対応時の案内と検証結果を個別に記録する。配布方法を変更する場合は別途承認を得る。
3. **新規インストール**　テスト用の端末で許可・拒否・設定からの変更を試し、[実機試験](DEVICE_TEST.md) に沿って追加、編集、停止、スヌーズ、再起動、ロック中の挙動を確認する。OS に残った予約とアプリの表示も照合する。
4. **更新と移行**　テスト用データで、旧版の繰り返し、日付指定、停止済み、スヌーズ中の状態を用意する。同じ識別子での上書き更新と、識別子を変更する移行を分けて検証する。旧版の予約・設定・許可が自動で移ると仮定しない。移行対象、旧予約を解除する条件、失敗時の復旧手順を事前に決め、移行後に欠落・二重鳴動がないことを確認する。
5. **切り戻し**　旧版で新しい保存形式が読めるかをテスト用の環境で確認する。読めない場合は旧版へ戻す前に互換性を回復する修正版を用意する。移行中断後の再試行と復旧後の最初の鳴動まで試し、予約の所有元を確認できない場合は自動で消さない。
6. **最終確認**　候補に対して [依存関係と配布物の検査](DEPENDENCY_SECURITY.md) と [安全性の検証](SAFETY_VERIFICATION.md) を実施し、失敗や未確認の項目は理由・影響とともに残す。実機での起動と鳴動は同じ候補で確認する。

**判定は保留。** 署名済みの本番候補を用意してから、新規インストール、上書き更新、識別子変更を伴う移行・切り戻しを検証する。Expo Go の試験結果は別欄に記録し、本番候補の合格には含めない。識別子、公開情報、素材の権利、移行・切り戻し、実機試験、必須の検査に失敗・未確認が残る間は配布を止める。#26・#27・#28 はそれぞれ、今回の配布に必要か、対象外なら代替手順と利用者への説明をどうするか、所有者の決定を記録する。
