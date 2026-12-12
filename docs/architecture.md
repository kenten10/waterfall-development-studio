# Architecture / v0.1

ProjectはPhase / Task / Artifactの集合。Phaseは工程ガイドを持ち、Taskは工程に所属し、Artifactは工程および任意のTaskに紐づく。IDは表示順と独立。Phase.depends と Task.depends はDAG、Phase.verifiesは独立した検証関係、Artifact.relatedは成果物間の参照。削除時は関連参照を整理する。

ローカル版は schema version 1 の JSON を localStorage に保存する。保存前に読み込み時の値と照合し、Web Locks 対応環境ではタブ間で照合と書き込みを直列化する。共有版は PostgreSQL に保存し、更新番号で同時更新を検出する。両方で保存・インポート時にデータを検証する。

共有版の保存は、編集権限を確認してからプロジェクトの行ロックを待機せずに取得する。保存や共有設定の変更が進行中なら HTTP 409 を返す。ロック取得後に編集権限と更新番号を再確認し、合致したデータを保存する。

共有権限はプロジェクトごとのメンバー情報で保持する。所有者は管理者・編集者・閲覧者を管理し、管理者は編集者・閲覧者を管理する。招待や権限変更では、プロジェクト行をロックしたうえで操作する人の権限と対象者の現在の権限を照合する。

進捗は完了タスク件数 / 全件数。工程完了は1件以上のタスクが全完了し、全登録成果物が承認済み、標準成果物指定時は成果物が1件以上あること。依存違反は警告であり工程をロックしない。成果物の厳密な照合・レビュー項目の自動判定は未実装。

外部連携は現在HTTP(S)参照URLのみ。将来はプロバイダごとに認証・ファイル選択・作成・取得・バージョン確認などの能力を定義する。OAuthトークンをエクスポートJSONやlocalStorageに保存しない。秘密情報は暗号化・最小権限・セッション保護を別途設計。外部編集の競合を検出し無断上書きしない。外部成果物の権限はプロバイダ側に従う。

## Shared project data (v0.1.3)

`projectInfo` stores common project settings. `records` contains schema-driven record collections defined by `recordDefs`; references store stable IDs, not display labels. `validateKnowledge` migrates older v1 JSON and validates required references, date fields and unique IDs/codes. `reportDefs` maps document types to categories and default standard phase IDs independently of phase ordering. `generateDocument` renders Markdown on demand from source data; saved artifacts remain snapshots. Mermaid code is exported, not executed in-app. Existing local drafts can be explicitly replaced, while approved and in-review documents remain unchanged.
