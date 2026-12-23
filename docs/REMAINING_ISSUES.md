# Remaining Issues

リリース候補版で意図的に残した作業を、GitHub Issue に転記できる粒度で管理する。

複数アラーム、今日だけ・毎日・平日・曜日指定の繰り返し、および 100 歩の起床判定は Issue #3 で実装した。以下は、本番アラームとして公開する前に追加検証または実装が必要な項目である。

## Priority の定義

| Priority | 意味 |
|---|---|
| P0 | 本番アラームとして使う前、または安全主張を検証するために必須 |
| P1 | 継続利用に必要 |
| P2 | 機能拡張・品質向上 |

## 一覧

コードとテストの対応・実行結果は [SAFETY_VERIFICATION.md](SAFETY_VERIFICATION.md) を参照（物理端末項目は pending）。

| ID | Priority | タイトル | 主なリスク |
|---|---|---|---|
| ALR-001 | P0 | Focus・消音を含む鳴動保証を設計する | アラームを残しても音が出ない |
| ALR-002 | P0 | terminated 状態の Watch action を確実に処理する | 起床確認済みでも鳴る |
| ALR-003 | P0 | 通知権限と設定フローを fail-closed にする | 設定済みに見えて通知が存在しない |
| ALR-004 | P0 | Xcode / CocoaPods / 実機で native E2E を実施する | 主要経路が未検証 |
| ALR-005 | P1 | Watch routing matrix を網羅検証する | Watch に確認 action が届かない |
| ALR-006 | P1 | 歩数監視のライフサイクルを定義する | 候補検知の欠落・誤解 |
| ALR-007 | P1 | アラーム周期の永続化・競合・冪等性を強化する | 古い応答で誤抑止 |
| ALR-008 | P1 | OS 時刻変更・再起動・通知削除に対応する | 表示状態と OS 状態がずれる |
| ALR-009 | P1 | 詳細なエラー状態と復旧 UX を実装する | 利用者が安全状態を判断できない |
| ALR-010 | P0 | 繰り返しの継続補充・編集・スヌーズを実装する | 数日後に通知予約が途切れる／実利用に不足 |
| ALR-011 | P1 | プライバシー・ログ・観測性を設計する | 不具合を再現できない／過剰収集 |
| ALR-012 | P2 | HealthKit / watchOS 専用アプリを評価する | 将来の精度・UX 改善余地 |
| ALR-013 | P2 | アクセシビリティと国際化を行う | 操作できない利用者が残る |
| ALR-014 | P1 | Expo / React Native の依存 advisory を解消する | 開発・bundle 処理時の既知脆弱性が残る |
| ALR-015 | P2 | App controller・sensor・UIを分割する | UI変更が安全中核へ波及しやすい |
| ALR-016 | P0 | 本番用アプリ識別子とストア素材を確定する | prototype 識別子のまま別アプリとして配布される |
| ALR-017 | P2 | 実地点の日の出・日の入りを任意反映する | 固定時刻の空が地域・季節とずれる |

### 統合時の到達状況（2026-10-15 時点）

「すべて完了」ではない。残りは性質の違う 4 種類に分かれる。

| 区分 | 内容 | 該当 |
|---|---|---|
| コード完了（自動テスト・typecheck・export 済み） | #13 予約照合、#15 編集、#16 画面上のスヌーズ（5 分 × 最大 3 回）、#19 リセット、#20 診断コード、#21 設定・データ削除、#22 国際化・アクセシビリティ（実装と自動/ブラウザ確認）、#23 controller 分割、#24 / #29 / #30 ほか | ALR-003 / 007〜011 / 013 / 015 / 017 など |
| コード未実装（ネイティブ化の承認待ち） | Native #26〜#28: background/native での継続補充、ロック画面・通知 action からのスヌーズ、terminated 時の Watch action、AlarmKit 等 | ALR-001 / 002 / 010（background 部分） |
| 物理端末での検証が残る | 実機（Expo Go）での鳴動・編集・スヌーズ・再起動復旧・VoiceOver・Dynamic Type・位置情報・Watch。自動テストと `expo export` / `expo-doctor` は実機動作の証明ではない | ALR-004 / 005 / 006 / 008 / 013 ほか（`docs/DEVICE_TEST.md`） |
| ストア・所有者の決定待ち | 本番 bundle identifier / package / URL / アイコン・素材 / 署名。既存の Expo Go 実機テストの前提ではない。ストア提出可能とは言えない | ALR-016 |

---

## ALR-001: Focus・消音を含む鳴動保証を設計する

**Priority:** P0

### 背景

通常の local notification は、消音、通知音量、Focus、通知権限、端末状態、OS の配送判断に影響される。「キャンセルしない」ことは「必ず聞こえる」ことを意味しない。

### スコープ

- 対象 OS バージョンで AlarmKit の適用可否を調査する
- Critical Alerts entitlement の要件・審査・代替策を調査する
- Expo config plugin / native module / development build の必要性を決定する
- サポートする Focus、消音、音量、電源・再起動条件を明文化する
- 保証できない条件を UI と利用規約上で明示する

### 2026-10-05 暫定決定（Expo Go 運用）

- owner 決定:「当面はアプリを画面に表示したまま充電して寝る運用を正式手順にし、監視中は画面を消さない。本番は自前ビルドへ移行」。
- 理由: Expo Go 配布では、アプリを閉じる・画面がロックされるとアラームは main 通知の通知音1回だけになり、アプリ内のループ音と100歩の確認は動かない。
- 実装済み: 鳴動中と、オンのアラームが24時間以内に監視周期を持つ間は、アプリ表示中に `expo-keep-awake` で画面を消さない（`src/bedsideMode.ts` の `shouldKeepScreenAwake`、docs/DESIGN.md 11.2）。ホームに「寝るときはアプリを画面に表示したまま充電してください」「画面ロック・アプリを閉じると通知音1回だけ・歩数確認なし」と表示し、追加フォームにも同じ案内を記載した。通常は下端に固定し、大きい文字では状態カードと一覧の間に配置する。2行目と keep-awake 失敗時の警告は通知の配送状態に従い、通知・通知音がオフまたは確認できない間は通知音を約束しない（「…鳴りません」「…音が出ません」「…鳴るか確認できません」。`getBedsideGuidance`）。README に就寝時の手順を記載した。
- 配布方式（Expo Go）と native config は変更していない。
- 未解決: これは本番の鳴動保証ではない。手動ロック、ほかのアプリへの切替、着信などの中断、充電忘れ、消音・Focus・音量は防げない。実機での keep-awake 動作（BED-05。dev server ではセッション中ずっと画面が点いたままになるため、`npx expo start --no-dev --minify` の production bundle で確認する）は未確認。iPhone SE の最大文字サイズで就寝案内が見切れた問題（BED-06）は Simulator で全文を確認した。実機では再確認が必要（[DEVICE_TEST.md](DEVICE_TEST.md)）。本番リリースには、アプリを閉じていても鳴り続ける native alarm（AlarmKit / Critical Alerts / development build の検討を含む上記スコープ）が引き続き必須である。

### 受け入れ条件

- [ ] サポート対象条件ごとに、使用 API と期待する鳴動動作が表になっている
- [ ] 消音、各 Focus、音量 0、ロック、Watch 装着有無、端末再起動の実機結果が記録されている
- [ ] 「必ず鳴る」と表示できる条件と、表示してはいけない条件が明確である
- [ ] 採用方式に対する自動テストまたは再現可能な手動テスト手順がある

---

## ALR-002: terminated 状態の Watch action を確実に処理する

**Priority:** P0

### 背景

現在の JavaScript listener だけでは、アプリプロセスが終了しているときに Watch の `confirm_awake` を処理してメイン通知をキャンセルできる保証がない。失敗時はアラームが残るので安全側だが、起床確認 UX として不完全である。

### スコープ

- foreground / background / suspended / terminated の各状態で action response を計測する
- Expo の background notification task、TaskManager、native AppDelegate 処理を比較する
- cold start の `getLastNotificationResponse` と重複処理を冪等にする
- action 時刻と期限が競合した場合はメインアラームを優先する

### 受け入れ条件

- [ ] iPhone アプリを terminated にした状態で、Watch の action が期限前に対象メイン通知だけをキャンセルする
- [ ] 同じ応答が listener と cold start の両方に届いても二重処理で壊れない
- [ ] 期限と同時または期限後の action は抑止しない
- [ ] 処理不能時はメインを残し、次回起動時に理由を確認できる

---

## ALR-003: 通知権限と設定フローを fail-closed にする

**Priority:** P0

### 背景

通知権限が拒否・制限・後から変更された状態で「アラーム設定済み」と表示すると、OS 上に有効なアラームがない事故につながる。

### 対応状況（2026-10-05）

- 通知権限から配送状態 `ok` / `off` / `silent` / `unknown` を判定する純粋関数を `src/notificationDelivery.ts` に実装し、単体テスト（`tests/notificationDelivery.test.ts`）で固定した。iOS の NOT_DETERMINED / DENIED は `off`、PROVISIONAL と通知音オフは `silent`、取得失敗・未知の値は `unknown` とし、`ok` とみなさない（[DESIGN.md 11.1](DESIGN.md)）。
- 起動時の読み込み完了後、`AppState` が `active` になるたび、アラームの追加・オン/オフ操作の後に `getPermissionsAsync()` で再確認する。
- `ok` 以外でオンのアラームがある間は、次回アラーム card を閉じられない danger card（「通知がオフです」など）に置き換え、各行の予約範囲（「…まで予約済み」）を配送できない理由に置き換える。設定済みに見える表示をしない。
- 通知なしで鳴るのはループ音だけで、ループ音はアプリが画面に表示されている間にしか鳴り始めない（閉じている・画面ロック中・ほかのアプリが前面だと鳴り始めない。鳴り始めた後は background でも継続する設定だが、Expo Go 実機では未確認。DESIGN BED-08）ため、`off` / `silent` は「アプリを画面に表示したままにしていないと鳴りません（音が出ません）」、行は「通知オフ・アプリ表示中のみ鳴ります」「通知音オフ・アプリ表示中のみ音が出ます」と表示する（「アプリを閉じていると」に限定しない。ALR-001 の就寝手順と一致）。
- danger card の `設定を開く` から `Linking.openSettings()` で設定へ移動でき、通知をオンにして戻ると自動で通常表示に戻る。
- 権限エラー文言から「AlreadyUp」を外した（Expo Go では設定の対象が Expo Go になるため）。

### スコープ

- ~~`undetermined` / `denied` / `provisional` / `granted` の扱いを定義する~~（2026-10-05 定義済み）
- メイン通知を OS へ登録し、ID を得た後だけ `armed` にする
- 設定後の権限変更と通知設定変更を再検査する（foreground 復帰時の再検査は実装済み。background 中は検知できない）
- 確認通知だけ失敗した場合と、メイン通知が失敗した場合を分ける
- Android の通知 channel 単位の検出（実装済み・自動テスト済み・実機未確認）: API 26 以上ではメインのアラーム channel の重要度・音を読み、オフ/無音/不明を警告する。API 24/25 には channel が存在しないため channel API を呼ばず権限のみで判定する。`Platform.Version` が数値の整数でない場合は 'unknown'（警告）に倒し、旧版扱いにしない。iOS は権限と通知音の設定で判定し、channel API は使わない。
- 残り: 実機（Expo Go / development build、iOS / Android）での検証（Android の channel 判定は実機未確認）、通知を再びオンにした時点での OS pending 一覧との照合（予約枠の補充は、通知が許可された状態でアプリへ戻った時点で行う。ALR-008 / ALR-010 と関連）、正確な時刻での配送の確認と、消音スイッチ・音量・Focus の扱い（ALR-001）

### 受け入れ条件

- [ ] メイン通知を登録できない場合、UI は `armed` を表示しない
- [ ] 確認通知だけ登録できない場合、メインを残しつつ明確な警告を表示する
- [x] 権限拒否から Settings へ移動して復旧する手順がある（`設定を開く` と foreground 復帰時の再確認。実機検証は未実施）
- [x] 設定後に権限を無効化した状態を検知できる（アプリへ戻った時点で検知し、設定済み表示を警告へ置き換える。background 中の検知と実機検証は未実施）

---

## ALR-004: Xcode / CocoaPods / 実機で native E2E を実施する

**Priority:** P0

### 背景

当初の環境には Xcode、CocoaPods、iOS Simulator、接続実機ツールがなかった。2026-12-14 の監査時点では Xcode 27.2 と CocoaPods 1.17.0 が利用できた。iPhone / Apple Watch の native E2E は未実施。Expo Go での観察結果と残る試験は [DEVICE_TEST.md](DEVICE_TEST.md) を参照。

### スコープ

- 候補検証時に Xcode と CocoaPods のバージョンを記録する
- 別途承認後に Expo development build を作成する
- iPhone と Apple Watch のペアを準備する
- 通知カテゴリ、action、Pedometer、永続化を端末上で検証する
- 検証ログ、OS / WatchOS / 端末モデルを記録する

### 受け入れ条件

- [ ] development build が clean install から起動する
- [ ] iPhone 上で通知権限とモーション権限を取得できる
- [ ] iPhone ロック中に Watch へ確認 action が届く
- [ ] 有効な確認または期限前の 100 歩では抑止し、99 歩以下・無応答・失敗時にはメインが残る
- [ ] 再現可能な E2E チェックリストと evidence が保存されている

---

## ALR-005: Watch routing matrix を網羅検証する

**Priority:** P1

### 背景

通知の配送先は、iPhone のロック状態、Watch の装着・ロック・接続、通知ミラーリング、Focus によって変わる。一般ルールだけではプロダクトの対応範囲を確定できない。

### スコープ

- iPhone / Watch の配送条件を routing matrix に整理し、各セルを実機検証する
- 通知ミラーリング無効、Bluetooth 切断、Watch 電源断、Focus 同期を含める
- action が iPhone / Watch のどちらから押されたか区別できるか確認する

### 受け入れ条件

- [ ] 全セルに OS / WatchOS バージョン付きの実測結果がある
- [ ] Watch に届かない条件をアプリ内で案内できる
- [ ] 配送先にかかわらず、同じ `confirm_awake` 契約で安全に処理される
- [ ] action origin を識別できない場合、その制約を仕様に明記する

---

## ALR-006: 歩数監視のライフサイクルを定義する

**Priority:** P1

### 背景

Expo Pedometer の live update は foreground 向けであり、iPhone ロック後やアプリ終了後の 100 歩を保証しない。歩数を取得できない場合は起床を確定せず、メインアラームを残す必要がある。

### 決定事項（2026-10-05）

- 歩数は各周期の `max(期限の60分前, 周期の予約時刻, 他周期を停止した最新時刻, 保存済みの数え始め)` から期限未満までだけ数える。前夜・日中の歩数と、別の周期の停止に使った歩数は数えない。
- window 開始前は Pedometer を購読しない。window の開始時刻が変わった場合、保存済み歩数は0から数え直す（`stepCountFromMs`）。`stepCountFromMs` は後ろへしか動かない。
- 周期を停止した時は、同じ保存処理で、窓が重なる他の監視周期（全設定）の `stepCountFromMs` を停止時刻へ進め歩数を0にする（`applySuppressionStepFloor`）。停止済み周期が後の補充で整理されても、同じ歩数で別の周期を止められない。
- 数えるのは、アプリ表示中に `watchStepCount` で観測した歩数と、同じ window の保存済み歩数だけとする。iOS の歩数履歴（`getStepCountAsync`）は合算しない（アプリを閉じたまま歩いてから再び寝た場合の誤停止を避けるため）。アプリが背面へ移ると購読を外し、前面へ戻ると保存済み歩数から続きを数える（`shouldWatchSteps`）。
- 強制箇所: 60分前と予約時刻の境界は `canSuppressAlarm`（`src/alarmPolicy.ts`、`STEP_COUNT_OUTSIDE_WINDOW`）が取消前に拒否する。保存済みの数え始め（停止時に書き込んだ床を含む）は `processStepThresholdFailSafe` が `canSuppressAlarm` へ渡して取消前に拒否する。App の数え始めは `getStepCountingStartMs`（`src/stepWindow.ts`）で、これらと保存中の停止時刻の最大値とする。いずれも単体テストで固定した。

### スコープ

- foreground / background / suspended / terminated の計測範囲を実測する
- `getStepCountAsync` と native `CMPedometer` の利用可否を評価する
- 再起動、日付跨ぎ、権限変更時の baseline を定義する
- ~~通常の日中歩行が翌朝の周期へ混入しない監視開始時刻とリセット条件を定義する~~（2026-10-05 決定済み）
- 100 歩到達時の停止処理と重複イベントの冪等性を定義する
- 残り: background / terminated 中の計測と判定（履歴を使う場合は、閉じている間の歩行による誤停止の扱いを決め直す）、実機での `watchStepCount` の購読解除・前面復帰時の再購読と歩数の続きの検証

### 受け入れ条件

- [ ] サポートする計測状態と非サポート状態が明文化されている
- [x] 前日の日中歩行や別周期の歩数が、次のアラーム停止根拠にならない（60分前・予約時刻は `canSuppressAlarm`、別周期の停止に使った歩数は停止時に書き込む `stepCountFromMs` を `processStepThresholdFailSafe` → `canSuppressAlarm` が取消前に拒否する。停止済み周期が整理された後の 06:30・06:40・07:00 の例を含め単体テストで確認。実機検証は未実施）
- [ ] 歩数欠落・99 歩以下・API 失敗がメイン通知の自動キャンセルにつながらない
- [ ] 1 周期につき 100 歩到達時の停止処理が重複実行されない
- [ ] 期限前の 100 歩だけが、OS キャンセル確認後にメインを停止するテストがある

---

## ALR-007: アラーム周期の永続化・競合・冪等性を強化する

**Priority:** P1

### 背景

古い action、複数 listener、再起動、素早い再設定、期限との競合で誤って現在のメイン通知を消さない保証が必要である。

### スコープ

- storage schema の versioning と破損時の扱いを定義する
- `cycleId` / `mainAlarmId` / `dueAtMs` の厳密な相関検証を行う
- listener、cold start、画面操作を冪等化する
- 設定し直し時の旧通知の扱いを定義する

### 受け入れ条件

- [ ] 古い周期・別 ID・期限外・重複 response が現在のメインを消さない
- [ ] storage が空・破損・旧 version でも通知を推測でキャンセルしない
- [ ] 期限競合ではアラームが優先される
- [ ] property-based または同等の境界値テストがある

---

## ALR-008: OS 時刻変更・再起動・通知削除に対応する

**Priority:** P1

### 背景

タイムゾーン変更、手動時刻変更、端末再起動、OS 設定からの通知削除で、保存済み状態と OS の scheduled notification がずれる可能性がある。

### 対応状況（2026-10-15、実装済み・実機は未検証）

- 起動時（`markDueCyclesRinging` の後）と `active` 復帰時に、保存した未来の周期と OS の保留通知を照合する（`src/scheduleReconciliation.ts`、`src/app/core/queueReconciler.ts` の `reconcileScheduleWithQueue`（実 IO の接続は `src/app/platform/coordinators.ts`）。順序・rollback は [DESIGN 6.1](DESIGN.md)）。main が無ければ同じ周期で再予約し、check-in だけ無ければ check-in だけ再予約する。権限が戻った後の次の照合で修復する。
- キューを読めない・権限がない場合は修復せず、行に「通知の予約状況を確認できません」「通知が端末に見つかりません」を表示して「予約済み」としない。
- 繰り返しの `HH:mm` はローカル壁時計、「今日だけ」は元のローカル日付に固定（[DESIGN 4.1](DESIGN.md)）。タイムゾーン変更で壁時計とずれた周期は、新規予約 → cancel の順で組み直し、組み直した旨を notice で示す。計画時のタイムゾーンを保存する。
- 未完了の cancel / suppression journal がある alarm、オフの alarm、`suppressed` / `dismissed` / `ringing` の周期、無関係な通知 ID には触れない。照合は suppression ロックと保存キューの内側で直列に実行し、同時実行は共有する。
- 64 件の共有キューを守る: 置換は古い周期 1 件ずつ、外部通知を含めて空きが無ければ予約せず `capacity_full` を表示。OS への登録は読み直して確認してから古い予約を cancel する。保存失敗で cancel できなかった ID は永続して次回 cancel する。途中失敗時は保存済みの最新 checkpoint を読み直す。
- 補充は `assessReconciledState` が許可したときだけ（保存済み状態を読めた・OS キューを読めた・中断なし・解除できない ID なし）。満たさなければ補充せず警告のまま次回再試行する。orphan 解放は保存済みの周期が参照する生きた ID を cancel しない。
- 自動テストで固定: 欠落 main / check-in、キュー不明、権限の変更、繰り返しの照合、suppressed、無関係な ID、タイムゾーン変更（`tests/scheduleReconciliation.test.ts`、`planningZone.test.ts`、`scheduleCoverage.test.ts`、`reconcileGate.test.ts`、`notificationTrigger.test.ts`、`queueInspection.test.ts`、`appWiring.test.ts`）。
- 未実施: 実機（Expo Go / iOS・Android）での再起動・通知削除・手動時刻・タイムゾーン変更。アプリが動いていない間の不整合は次の起動・前面復帰まで検知できない。通知は kind / alarmId / cycleId / mainAlarmId の内容と発火時刻で照合する。Android は DATE、iOS は絶対 UTC の CALENDAR トリガー（秒へ切り上げ）で予約し、読み戻した日時成分を検査する。旧ビルドの iOS 相対予約は移行する。同じタイムゾーンでの手動時計変更後に正しく鳴るかは物理端末で未確認のまま。

### スコープ

- absolute date と wall-clock time の仕様を決定する
- 起動・復帰時に scheduled notification と保存状態を照合する
- 端末再起動、DST、タイムゾーン変更を検証する
- 不整合時の fail-closed UI を定義する

### 受け入れ条件

- [ ] 各時刻変更シナリオの期待動作と実機結果がある
- [x] メイン通知が OS 上にないのに「設定済み」と表示しない（照合後。照合前の表示と実機検証は未実施）
- [x] 不整合解消のために無関係な通知をキャンセルしない（保存した ID のみ cancel。実機検証は未実施）
- [x] 再スケジュールが必要な場合は利用者に明示する（notice と行表示。実機検証は未実施）

---

## ALR-009: 詳細なエラー状態と復旧 UX を実装する

**Priority:** P1

### 背景

現状は fail-safe の核を優先し、細かなエラーハンドリングを後続に分離している。単なる `console.error` では、利用者がアラームの安全状態を判断できない。

### スコープ

- 通知権限、メイン登録、確認登録、Pedometer、storage、action 検証、キャンセルを別エラーとして扱う
- retry 可否と上限を定義する
- 「メインは残っている」「アラーム自体が未設定」を視覚的に区別する
- ユーザー向け文言と診断コードを分離する

### 受け入れ条件

- [ ] 各失敗点に一意な診断コードとユーザー向け説明がある
- [ ] メインの存在を確認できない場合に成功表示しない
- [ ] キャンセル失敗では `suppressed` と表示しない
- [ ] retry が重複通知や誤キャンセルを起こさない

### Issue #20 の現在の状況（2026-10-15、統合後）

- コード完了（実機は未確認）。#13 / #15 / #16 / #22 / #30 は統合済みで、下の「他 Issue のマージ後に統合が必要」は **履歴**（当時の引き継ぎメモ）であり、現在は未完了ではない。
- `MAIN_UNVERIFIED` の孤児通知について、下の制限（「ID が不明なため自動では解除しない」）は **履歴**。現在は main の ID を予約前に耐久記録（事前割り当て、scoped provisional ownership）し、失敗時もその ID で解除・照合できる。判別不能な旧形式の通知だけは従来どおり残り得る（ALR-009 の #19 の項）。
- 残り: 実機での表示確認（`docs/DEVICE_TEST.md` 項目 18）、`console` 診断ログ・共有機能は ALR-011 の方針により意図的に未実装。

### Issue #20 の状況（診断コードと事実ベースの復旧 UI、2026-10-15・当時の記録）

- コード完了（物理端末は未確認）: `src/errorCatalog.ts` に一意な診断コード・事実だけの日本語文言・回復手順・retry 区分・翻訳キーを集約し、通知権限／メイン登録・確認／起床確認のみ／歩数センサー（利用可否・許可・読み取り）／保存（破損・読み出し・保存）／無効な操作・期限／取り消し不明を別コードにした（docs/DESIGN.md 11.5）。メインは予約後に OS の予約一覧で確認し、確認できなければ `MAIN_UNVERIFIED` として保存せず成功表示しない。起床確認だけの失敗はメインを残して警告する。UI は例外の `message` を表示しない。破壊的操作は自動再試行せず、再開するのは既存の耐久ジャーナルのみ。
- 受け入れ条件との対応: 一意なコード・説明＝カタログと `tests/errorCatalog.test.ts`／メイン未確認で成功表示しない＝`tests/diagnostics.test.ts`／取り消し失敗で suppressed と表示しない＝既存テスト＋`CANCEL_UNKNOWN`／retry が重複・誤キャンセルを起こさない＝取り消しを再実行しないことを回数で検証。「メインは残っている」と「アラーム未設定」の視覚的な区別は、tone（warning／danger）と文言のみ。専用の図記号は追加していない。
- 制限: `MAIN_UNVERIFIED` のうち一覧の読み取り失敗では通知が実在する場合があり、その孤児通知は ID が不明なため自動では解除しない（文言で別の目覚ましの併用を案内するのみ）。`console` への診断ログ・共有機能は未実装（ALR-011）。
- 他 Issue のマージ後に統合が必要（本ブランチは該当ツリーを編集していない）:
  - Issue #13（予約 reconcile）: キュー障害を `AlarmScheduleIssue.code` かカタログの新コードで表す。`kind` が `main_schedule_failed` なら `getAlarmScheduleIssueKey` の重複抑止をコード単位にするか決める。`describeScheduleIssues` を使う。
  - Issue #15（編集）: 型付きの編集エラーを `AppError` + カタログ追加（追加のみ）にし、`prepareAlarmEnable` と同様に `message` ではなく `code` を返す。
  - Issue #16（スヌーズ）: 結果型を `AwakeResponseResult` と同じく reason→`getAlarmRemainsCode` に対応づけ、未知の reason は `ACTION_STALE`（維持）に落ちることを確認する。
  - Issue #30（今回だけ抑止）: 抑止結果の `alarm_remains` 理由を `getAlarmRemainsCode` に追加し、保存失敗は `SUPPRESSION_SAVE_FAILED` を再利用する。
  - Issue #22（i18n）: `messageKey` / `recoveryKey` を翻訳キーとして使う。`homeStatus.ts` の `STORAGE_*_COPY` / `SUPPRESSION_WARNING_COPY` など、カタログ未移行の固定文言が残る。
  - Issue #22（i18n）: 見逃し告知は `homeStatus.ts` の `planMissedAnnouncement`（告知済み cycleId 集合を保持し、鳴動中は保留、確認済み・削除済み ID は prune）を使い、告知文は `messages.missed.cardAnnouncement`（日英）。#22 で翻訳キー化済み。
  - ネイティブ移行（#26〜#28）: 新コードはネイティブ API に依存しない。通知・センサーの gateway 実装だけを差し替える。
- 未実行: 実機での表示（docs/DEVICE_TEST.md 項目18）。

### Issue #19 の状況（保存データを読めない場合のリセット）

- コード完了: 失敗カードからの2段階確認リセット（本アプリの予約通知だけを ID/payload 検証で解除 → 確認後に保存キー削除、耐久 intent による再試行）。自動テスト・typecheck・iOS export は成功。
- 2026-10-15 レビュー反映: 通知 payload に固定マーカー `owner: 'already-up/v1'` を追加し、マーカー＋kind別必須IDが揃う通知だけを解除対象にした。マーカーなしの旧形式は、保存済みの正確な ID がある場合だけ解除し、それ以外は判別不能として残す（他の Expo Go プロジェクトの通知を誤って解除しないため）。残った場合は警告を表示し再起動後も再確認する。制限: 判別不能な旧通知は鳴る場合がある。テスト273件超・typecheck・iOS export 成功。
- 未実行: 実機・Simulator での表示（最大文字・小画面・`Alert` 2連続）と、Expo Go で他プロジェクトの通知が残ることの確認。docs/DEVICE_TEST.md 項目15。

---

## ALR-010: 繰り返しの継続補充・編集・スヌーズを実装する

**Priority:** P0

### 背景

複数アラームと曜日繰り返しは実装済みで、通知上限を守るため各アラームの直近 3 回分を one-shot 通知として予約する。アプリを長期間起動しない場合の継続補充は未実装（当時の記述。編集と画面上のスヌーズは実装済み、background 補充とロック画面操作は #26〜#28 待ち）。

### 現在の状況（2026-10-15）

- 実装済み（コード完了・実機未検証）: 画面上のスヌーズ（5 分 × 最大 3 回、元の期限は変えず、失敗時は鳴動を維持）と、時刻・繰り返しの編集。
- 未実装（Native #26〜#28 の承認待ち）: background/native での継続補充、ロック画面・通知 action からのスヌーズ。アプリを前面に戻さない利用者は 3 周期後に止まる点は変わらない。
- 下の「対応状況（2026-10-05）」は当時の記録（履歴）で、そこにある「スヌーズは未実装」は現在は当てはまらない。

### 対応状況（2026-10-05・履歴）

暫定対策のみ。本番リリース前の native/background 再予約は引き続き必須である。

- 起動時に加え、アプリが前面に戻るたび（`AppState` が `active`）に予約枠を3周期まで補充する。通知が許可されている場合だけ行い、権限 prompt は出さない。停止・オフの処理が終わっていないアラームは補充しない。同じ予約失敗は1回だけ notice する。アプリ内の抑止・停止の後や、追加・オンの操作でも対象アラームの予約枠を補う（[DESIGN.md 5章](DESIGN.md)）。
- 一覧の各行に「10/7(水)まで予約済み」と予約の終わりを表示する。繰り返しアラームが残り1周期になると「…まで予約済み・アプリを開くと先の分を予約します」、未来の予約がないと「予約がありません」を警告色で表示する（`describeScheduleCoverage`、`tests/scheduleCoverage.test.ts`）。
- そのアラームの直近の補充が予約に失敗した・停止処理が終わっていないため補充しなかった場合は、アプリを開いていても補充できないため「…まで予約済み・先の分を予約できませんでした」と表示する（`recordRefillAttempt`、`getScheduleCoverageLine` の `refillFailed`）。
- 繰り返しアラームの main 通知の本文に「アプリを開くと次回以降の予約を続けます。」を添えた。「今日だけ」には添えない（`getMainAlarmNotificationBody`）。
- 終了した「今日だけ」は元の日付と「終了」を行に表示し、オン・日付の付け替えを拒否する（コード・自動テスト済み）。実機での表示・VoiceOver 読み上げ・大きい文字サイズでの確認は未実施。
- 編集（2026-10-15, Issue #15）: コードとして実装済み。一覧の「編集」から時刻・繰り返しを変更でき、新 main を先に予約（ID は journal に事前記録）→自分の旧 main・check-in だけを確認付きで取り消す→空いた枠に check-in を追加→保存する。各段階を耐久 journal に記録し、失敗時は旧アラームを維持（旧 main を消した後の失敗のみ前進して注意表示）。待機中に期限へ達した旧周期は取り消さず保持する。鳴動中は開始も保存も拒否。予約数は実際の OS 予約数で数え、main が収まらない場合のみ変更せず拒否する（10件満杯でも編集可）（[DESIGN.md 9章](DESIGN.md)）。**実機（Expo Go）での編集・再起動復旧・VoiceOver・最大文字サイズ・小画面の確認は未実施**で、自動テストと `expo export` は実機動作の証拠ではない。スヌーズは未実装のまま（当時。2026-10-15 に画面上のスヌーズは実装済み、上の「現在の状況」参照）。
- 残り: 通知だけで使い、アプリを前面に戻さない利用者は3周期後にアラームが止まる。下のスコープの background/native 補充と、前面復帰時の補充の実機検証が必要。

### スコープ

- background/native 経路で直近 3 回分を期限前に継続補充する
- 端末再起動・タイムゾーン変更・通知削除時に保存状態と OS 通知を照合する
- 時刻・繰り返し条件を安全に編集する
- スヌーズの通知 ID、回数、期限、起床確認との優先順位を定義する

### 受け入れ条件

- [ ] アプリを 30 日間起動しなくても、有効な繰り返しアラームの通知が途切れない
- [x] 編集前の不要な通知だけを削除し、編集後の直近周期が再予約される（自動テストで確認済み。実機確認は未実施）
- [ ] スヌーズ後も「不明なら鳴る」が維持される（実装済み: 画面ボタンのスヌーズは失敗時に鳴動を維持。ロック画面からの操作と実機確認は未実施）
- [ ] 予約通知数が iOS の上限内に保たれ、上限超過時は成功表示しない

---

## ALR-011: プライバシー・ログ・観測性を設計する

**Priority:** P1

### 背景

権限・通知・ライフサイクル不具合の解析には evidence が必要だが、睡眠や行動時刻はセンシティブである。

### 現在の状況（2026-10-15）

プライバシー方針により、ログ収集・外部送信・export は **意図的に実装していない**（コード不足ではない、`docs/PRIVACY.md`）。fail-safe 判定はログに依存しない。下の最後の受け入れ条件は、この設計どおりであることの自動テスト上の確認が主で、実機確認は未実施。

### スコープ

- 保存するイベントと保持期間を最小化する
- 歩数・起床確認・通知配送のログ方針を定義する
- export / delete と同意 UI を設計する
- secrets や不要な個人情報をログに含めない

### 受け入れ条件

- [x] 収集項目、目的、保存先、保持期間が文書化されている（`docs/PRIVACY.md`。Issue #21）
- [x] 診断に不要な raw motion / Health データを保存しない（保存対象に含まれないことを文書化。Issue #21）
- [x] 利用者がローカルデータを削除できる（設定シートから2段階確認。実機未確認。Issue #21）
- [ ] ログなしでも fail-safe 判定が動作する

---

## ALR-012: HealthKit / watchOS 専用アプリを評価する

**Priority:** P2

### 背景

HealthKit の sleep analysis や watchOS app は追加の起床証拠・UX 改善になり得るが、Watch 未装着時やデータ遅延を理由にアラームを止めてはならない。

### 現在の状況（2026-10-15）

将来の評価項目であり、追加で作ると約束した別アプリではない。未着手（物理 Watch・HealthKit の実測が前提）。

### スコープ

- HealthKit の awake / asleep sample の更新遅延と権限を実測する
- WatchConnectivity と Watch 単独 action の利点を比較する
- Watch 未装着・低電力・充電中の fallback を定義する
- 追加証拠を fail-safe policy に統合する方法を設計する

### 受け入れ条件

- [ ] HealthKit の「データなし」を起床扱いしない
- [ ] 古い sleep sample で現在のアラームを抑止しない
- [ ] Watch 未装着でもメインアラームが残る
- [ ] 導入可否の ADR と実測 evidence がある

---

## ALR-013: アクセシビリティと国際化を行う

**Priority:** P2

### 背景

起床直後の短い確認操作は、VoiceOver、Dynamic Type、色覚、運動機能、言語設定にかかわらず誤操作しにくい必要がある。

### 現在の状況（2026-10-15）

- 実装と自動／ブラウザ確認は完了（Issue #22: 日英の文言・日時表記、locale 変更時の通知の再生成、アクセシビリティ label / 状態の公開、composer 検証メッセージ）。
- **ネイティブの VoiceOver・Dynamic Type・最大文字サイズ・実機の locale 切替は未検証**。下の受け入れ条件は物理確認が要るため、意図的にチェックしていない。

### スコープ

- VoiceOver label / hint と focus order を整備する
- Dynamic Type、大きな文字、コントラスト、触覚を検証する
- 通知 action の短く誤解しにくい文言を検証する
- 日時・言語・12/24 時間表記を locale 対応する

### 受け入れ条件

- [ ] VoiceOver だけでアラーム設定と明示確認ができる
- [ ] 最大文字サイズで主要操作が欠けない
- [ ] 色だけに依存せず armed / warning / suppressed を区別できる
- [ ] 対応 locale ごとに日時と通知文言の QA がある

---

## ALR-014: Expo / React Native の依存 advisory を解消する

**Priority:** P1

### 背景

Expo SDK 57 / React Native 0.86.3 の root のまま、2026-10-15 に `npm ci` 直後の `npm audit` は 23 件（moderate 7 / high 16、critical 0）を報告した。原因 advisory は 3 件で、残りは依存関係の伝播である。自動修正候補は `expo@44.0.6` などへの downgrade で、`--force` は使わない。

### 対応状況（2026-11-06）

- Expo SDK 57 を維持して互換パッチ版へ更新。`node-forge@1.4.3` を含む新しい lockfile からの `npm ci` と `npm audit` で脆弱性 0 件を確認した。
- `@expo/fingerprint` の `glob@14.0.3` / `minimatch@11.0.4` に限定した npm override を設定。実際のファイル走査、ignore pattern、再計算の安定性、ソース変更の検出をテストする。
- braces の advisory は 2026-10-23 に撤回された。旧例外を削除し、`security/advisory-exceptions.json` は空。期限延長や新しい例外の追加はしていない。
- 現在の `security:check` は新しい audit finding を重大度にかかわらず拒否し、旧非到達性例外に頼らない。旧検査関数の回帰テストは CI で維持し、版・ソース hash・依存配置の整合性を検査する。詳細と出典は `docs/DEPENDENCY_SECURITY.md`。

以下の 2026-10-15 の評価は過去の記録であり、現在の依存・例外の状態ではない。

### 対応状況（2026-10-15・履歴）

- 解消: `uuid` GHSA-w5hq-g745-h8pq（moderate）。`xcode@3.0.1`（`@expo/config-plugins` 経由）が固定する `uuid@7.0.3` を `overrides.xcode.uuid = ^11.1.1`（解決 11.1.1）へ更新した。`xcode` は `uuid.v4()` のみ使用し、11.x は CJS `require('uuid')` を維持する。`generateUuid()` の動作、`expo install --check`、expo-doctor 1.20.4（21/21）、export 全 platform で確認した。
- 残存（修正版なし）: `braces@3.0.3` GHSA-vfj7-8cjw-p6xm（high、`<=3.0.3`。npm の最新も 3.0.3）。経路は `expo > @expo/metro > metro-file-map > micromatch > braces`。
- 残存（修正版なし）: `node-forge@1.4.0` GHSA-86w9-cpqp-85rv（high、`<=1.4.0`。npm の最新も 1.4.0）。経路は `expo > @expo/cli > node-forge` と `@expo/code-signing-certificates`。
- 上記 2 件の伝播として high 16 件が残る（`npm audit` は 23 → 16、moderate 0）。修正済みとは扱わない。
- 到達可能性評価（2026-10-15）: インストール済みソース、export 済み sourcemap、dev server の実行時トレースで、脆弱な入力が届く経路を確認できなかった（根拠と仮定は `docs/DEPENDENCY_SECURITY.md`）。緩和コードは追加していない。
- 期限付き例外 `security/advisory-exceptions.json`（期限 2026-11-14）。`npm run security:check` は期限切れ、不正な `expires`、版の変化、例外外の finding、呼び出し経路の仮定の変化で fail する。CI は export（`--source-maps`、`dist-ci`）の後に `npm run security:check -- --dist dist-ci` を実時計で実行する。
- 再開条件: braces / node-forge の修正版公開、または Expo が依存を更新した時点で `npm audit` を再実行し、例外を削除する。期限までに修正されなければ再評価する。

### スコープ

- 各 advisory の到達可能性を mobile runtime / Metro・CLI・asset 処理に分けて評価する
- untrusted asset や入力を Metro / CLI に渡す開発フローを制限する
- 強制 downgrade や `--force` を使わず lockfile を更新する

### 受け入れ条件

- [x] high / critical advisory が 0、または非到達性と期限付き risk acceptance が記録されている（2026-11-06: 全重大度で audit 0 件、例外なし）
- [x] `npx expo-doctor` が全チェックを通過する（1.20.4、21/21）
- [x] `npm test` / `npm run typecheck` / `npx expo export --platform all` が更新後も通る
- [x] Expo SDK 57 のまま維持し、SDK 変更はない

---

## ALR-015: App controller・sensor・UIを分割する

**Priority:** P2

### 背景

安全判定と通知順序は純粋な policy / orchestrator に分離済みで、追加モーダルとGlass surfaceも `src/ui/` へ分離した。（分割前は `App.tsx` に通知listener、Pedometer lifecycle、画面状態、ホーム画面renderingとstylesが同居していた。Issue 23 で `App.tsx` は composition のみとなり、`src/app/`（controller・責務別 hook・RN 非依存 core・platform edge）と `src/ui/screens/`（状態別 screen）へ分割した。）即時の安全欠陥ではないが、将来のUI変更とライフサイクル変更の影響範囲がまだ広い。

### 現在の状況（2026-10-15）

- コード完了。`App.tsx` は `SafeAreaProvider` と `AlarmApp` だけを組み立てる。責務は `src/app/useAlarmController.ts`（alarm list・loading・busy・notice の単一所有者）、責務別 hook（`useAlarmLifecycle` / `useAlarmMutations` / `useRingingActions` / `useSuppressionResponses` / `useStepCandidate` / `useNotificationEvents` / `useLocalDataDeletion` / `useDeviceText` ほか）、RN 非依存の `src/app/core/`（`refillCoordinator` / `queueReconciler` / `suppressionReconciler` / `homeView` / `formatters`）、`src/app/platform/`（gateway・coordinator・native edge）、`src/ui/screens/`（状態別 screen）に置く。行数での制限は設けていない（責務と import の依存方向だけを検査する）。
- 配線テスト `tests/appWiring.test.ts` は `tests/support/source.ts` の `OWNER` で担当モジュールを 1 つ指定し、その中でだけアンカーを解決する。locale 追従（`tests/noticeLocalization.test.ts`、`tests/noticeProducersLocale.test.ts`、`tests/refillCoordinator.test.ts`）も同じ担当モジュールを読む。
- 実行結果（最終統合後）: `npm test` 1179 / 1179 pass、`npm run typecheck`・`npm run security:check` exit 0、`expo install --check` up to date、`expo-doctor` 21/21、iOS / Web export 成功（記録: Agents Vault の issue23-final-integration-result.md）。
- 未確認: 実機・Simulator での画面回帰（描画テストは無く、tsx では RN を描画できない）。下の最後の受け入れ条件は、画面別の目視確認が要るため未チェック。

### スコープ

- `useAlarmController` と `useStepCandidate` を抽出する
- 状態別画面と共通componentを分離する
- orchestratorの純粋契約を維持し、React hooksから安全判定を逆流させない
- 分割前後で通知・storage統合テストを維持する

### 受け入れ条件

- [x] 通知response、Pedometer、UI renderingの責務が別moduleになっている（`tests/appBoundaries.test.ts`、`tests/appImportGraph.test.ts`）
- [x] `alarmPolicy` / `alarmOrchestrator` にReact Native依存が入らない（`tests/i18n.test.ts`、`tests/appBoundaries.test.ts`）
- [x] 分割前（旧記述の 60 テスト相当、実際の baseline は 1124）以上が通過する（最終統合後の実行結果は下の「現在の状況」）
- [ ] armed / step candidate / suppressed / ringingの画面回帰を確認できる

---

## ALR-016: 本番用アプリ識別子とストア素材を確定する

**Priority:** P0

### 背景

現行の iOS bundle identifier と Android package は `app.alreadyup.prototype` である。既存インストールとの同一性、署名、ストア登録、deep link、通知権限の引き継ぎに影響するため、本 task では自己判断で変更していない。

### 現在の状況（2026-10-15）

本番の識別子・URL・アイコンなどの素材・署名は **未決定（所有者の判断待ち）**。既存の Expo Go での実機テストの前提ではない。ストア提出可能とは言えない。

### スコープ

- 正式な bundle identifier / Android package / display name / slug を確定する
- production icon、adaptive icon、splash、privacy policy、support URL、ストア説明を用意する
- development / preview / production の識別子と配布経路を分離する
- identifier 変更時の既存ローカルデータ・通知・権限の移行方針を決める

### 受け入れ条件

- [ ] 人間が本番識別子と所有主体を承認している
- [ ] iOS / Android の署名・ストア登録と一致する
- [ ] prototype 識別子や仮素材が production build に含まれない
- [ ] clean install と upgrade の両経路で通知・モーション権限を確認できる

### 進捗（2026-10-15）

- 実装済み（コード・自動テスト）: `app.config.ts` の development / preview / production 切替と、production で prototype 識別子・未設定/不正な所有者入力を拒否する検証。[docs/RELEASE_PROFILES.md](RELEASE_PROFILES.md) に記載。
- 未完了: 上の受け入れ条件は所有者の識別子・URL・アイコン承認待ちのため未チェック。clean install / upgrade の実機確認は未実行。署名・ストア登録・native 移行は対象外。

---

## ALR-017: 実地点の日の出・日の入りを任意反映する

**Priority:** P2

### 背景

現行の背景は位置情報権限なしで即時利用できるよう、端末local timeの06:00 / 18:00を日の出・日の入りの基準にしている。実際の太陽状態は緯度・経度・日付で変化し、国籍からは決定できない。

### スコープ

- 「端末の位置情報を使う」「地域を手動選択」「基準時刻のまま」の選択肢を設計する
- opt-in時だけ緯度・経度を取得し、端末内で日の出・日の入りを算出する
- precise locationを不要にできるか評価し、保存期間と削除方法を明示する
- 権限拒否、timezone変更、極昼・極夜でも固定基準へ安全にfallbackする

### 受け入れ条件

- [ ] 初回起動で位置情報権限を要求しない
- [ ] 背景カスタマイズを有効にした利用者にだけ、目的を説明して権限を求める
- [ ] 国籍を位置・日照のproxyとして使用しない
- [ ] networkなしでも背景計算が継続し、アラーム予約ロジックへ影響しない

---

## 2026-09-05: Expo Go SDK 57 互換性更新

ユーザー承認により SDK 54 固定を解除し、SDK 55・56 を経由して Expo 57.0.20 / React Native 0.86.3 へ更新した。上記の過去の SDK 54 検証記録は当時の証跡として残す。

- Expo Go による実機確認を継続する。署名・配布方式・アラーム保存形式・権限の追加は行わない。
- iOS 16.4 以降と SDK 57 対応 Expo Go が必要。Tunnel の manifest / bundle 検証は実機起動成功を意味しない。通知・音・歩数・native Liquid Glass・時刻ダイヤルは実機検証が必要。
- `npm audit` は moderate 11 / high 0 / critical 0。起点はビルド設定用 `xcode` が使う `uuid` の [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq)。audit の自動修正案は Expo 46 への降格を含むため適用しない。Expo 対応版の更新を追跡する。警告なし・本番リリース可能とは扱わない。
