# リリースプロファイルと本番識別子の準備（ALR-016）

`app.config.ts` が `app.json` を基底に、環境変数 `APP_VARIANT` で識別子を切り替える。判定は `config/appIdentity.ts`（純粋関数、`tests/appIdentity.test.ts`）。署名・EAS・ストア申請・development build への移行は含まない。配布は引き続き Expo Go（SDK 57）。

## プロファイル

| APP_VARIANT | iOS bundle / Android package | 用途 |
|---|---|---|
| 未設定 / `development` | `app.alreadyup.prototype`（現状維持） | Expo Go での開発 |
| `preview` | `app.alreadyup.prototype.preview` | 内部確認用の分離。ストア配布不可 |
| `production` | 所有者が環境変数で与えた値のみ | 将来の本番。入力が不足・不正なら設定読み込み時に失敗する |

未知の `APP_VARIANT` は development へ戻さずエラーにする。

## production の必須入力（`.env.example` 参照、Git には空欄のみ）

`ALREADYUP_APP_NAME` / `ALREADYUP_IOS_BUNDLE_ID` / `ALREADYUP_ANDROID_PACKAGE` / `ALREADYUP_PRIVACY_URL` / `ALREADYUP_SUPPORT_URL` / `ALREADYUP_ASSETS_APPROVED=true`

任意: `ALREADYUP_EAS_OWNER`（ローカル production ビルドに EAS は不要。前後空白を除去し、設定されている場合のみ `owner` に入れる）。

拒否するもの: 未設定・空白、`prototype` を含む識別子、形式不正の識別子、https 以外・URL として不正・`example.com`/`localhost` 等のプレースホルダホストの URL（形式検証のみ。実在・到達性は確認しない）、`ALREADYUP_ASSETS_APPROVED` が `true` 以外。プライバシー/サポート URL は `extra.privacyPolicyUrl` / `extra.supportUrl` に入る。

確認: `APP_VARIANT=production npx expo config --type public`（入力なしでエラーになること）。

## 所有者の決定待ち（未決。エージェントは値を作らない）

- [ ] 所有主体（EAS owner / Apple・Google 開発者アカウント）
- [ ] 正式な bundle identifier / Android package / 表示名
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

**判定は保留。** 本番用の配布方法とビルドが承認されるまで、本番の新規インストール、上書き更新、識別子変更を伴う移行・切り戻しは検証できない。Expo Go の試験結果は別欄に記録し、本番候補の合格には含めない。識別子、公開情報、素材の権利、移行・切り戻し、実機試験、必須の検査に失敗・未確認が残る間は配布を止める。#26・#27・#28 はそれぞれ、今回の配布に必要か、対象外なら代替手順と利用者への説明をどうするか、所有者の決定を記録する。
