# Waterfall Development Studio

## ペルソナ

工程と成果物の履歴を扱うアプリの保守担当として、既存データの互換性、保存結果、アクセス権を確認する。

## 構成と作業手順

- `src/core.mjs` はローカル版と共有版のデータモデル、`src/app.mjs` は画面と保存先の切り替え、`backend/` は共有APIとOIDCを担当する。
- `README.md` の起動手順、`docs/architecture.md` の設計を参照する。MITライセンスの配布HTMLは `npm run build` で生成する。
- Docker内で `node --test tests/*.test.mjs` と `node build.mjs` を実行する。共有機能の変更は専用のCompose環境で `npm run test:shared` も実施する。結合テストは検証用プロジェクトを作成する。
- Gitで変更を管理し、テストの秘密値、生成物、ユーザーのプロジェクトデータをコミットしない。
