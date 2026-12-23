# iOS アラーム画面の回帰テスト

Xcode、Ruby と `xcodeproj`（CocoaPods 同梱）、日本語表示が可能な iOS Simulator を使う。テスト専用の iPhone SE（第3世代）と iPhone 17 Pro に `APP_VARIANT=preview` で対象のソースから作成した Release 構成のアプリを事前にインストールする。実機、日常利用中のシミュレータ、個人データを含む端末は対象外。実行前にソフトウェアキーボードと24時間表示を確認する。

リポジトリ直下で、起動済みの専用シミュレータの UDID を `UDID` に、そのとき使った .app の絶対パスを `CANDIDATE` に指定して実行する。インストール済みの実行ファイルと JS バンドルが一致しなければ中断し、一致すれば両方の SHA-256 を結果フォルダー内の `candidate.sha256` に残す。Homebrew の CocoaPods を使う場合は必要に応じて `export GEM_HOME="$(brew --prefix cocoapods)/libexec"` を設定する。

```sh
bash scripts/ios-ux/run.sh "$UDID" testAdd "$CANDIDATE"
bash scripts/ios-ux/run.sh "$UDID" testFooter "$CANDIDATE"
bash scripts/ios-ux/run.sh "$UDID" testFlow "$CANDIDATE"
```

- `testAdd` は追加画面のダイヤル・繰り返し・閉じる・追加ボタンを確認し、保存せず閉じる。
- `testFooter` はホームをスクロールして就寝案内の上下が収まり、充電と画面ロックの説明を読み上げられるラベルがあることを確認する。
- `testFlow` は初期状態で通知を利用できるテスト環境が必要。通知の許可ダイアログを操作しない。表示された場合は失敗とする。ダイヤルを8時へ変更し、数字で9時37分（8〜11時台の実行時は15時37分）を入力する。毎日・平日を切り替え、曜日指定で土曜日も選んで保存する。編集画面で時刻を1時間遅らせ、平日に変更し、再度開いて時刻と繰り返しが残ることを確認する。**テスト用アラーム1件とその予約が残る**ため、毎回空の専用環境を使う。

各機種で標準と最大文字サイズの両方を実行する。スクリーンショットは実行時に出力された一時フォルダーの `test.xcresult` に残る。アプリ本体の設定やビルドにテスト用の処理は組み込まない。通知音・歩数・VoiceOver は [実機テスト手順](../../docs/DEVICE_TEST.md) に従い別に確認する。
