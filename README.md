# AIを、雇おう。｜AI社員採用設計 LP

UIcityグループ BtoB外販の無料オファー「AI社員採用設計」（審査制・無料）のランディングページ。
タグライン「AIを、雇おう。」（06正典 A2-1）・黒×赤ブランド（A2-3/Br5）準拠。

## 構成（静的1ページ・外部依存ほぼゼロ）

| ファイル | 内容 |
|---|---|
| `index.html` | LP本体（CSS/JSすべてインライン・1ファイル完結） |
| `privacy.html` | プライバシーポリシー（※弁護士確認前のたたき台＝Gv37） |
| `assets/favicon.svg` | ファビコン |
| `assets/ogp.png` | OGP画像 1200×630（生成元＝`assets/ogp.html`） |
| `assets/form_gas.gs` | 申込フォーム受信用 Google Apps Script（スプレッドシート記帳＋Slack通知） |
| `robots.txt` / `sitemap.xml` | SEO用 |

## 設計方針

- **表示速度**: 追加リクエストはGoogle FontsのCSS1本のみ（非同期・初回描画はシステムフォント）。画像はすべてインラインSVG。HTML転送 約94KB（gzip後 約20KB想定）。
- **動的表現**: ヒーローのネットワーク粒子Canvas／AI社員例のローテーション／スクロール出現／効果試算のカウントアップとバー。`prefers-reduced-motion` 対応・非表示タブでは描画停止。
- **SEO**: 一意なh1・16のh2・JSON-LD（Organization / Service / FAQPage）・OGP・canonical・sitemap。FAQはdetails要素でHTML内に全文（JS無効でも表示）。

## 公開前の差し替え（`差し替え` でgrep）

1. **ドメイン**: `https://ai.uicity.net/` を確定ドメインへ一括置換（index.html / robots.txt / sitemap.xml）。外販Web入口はUIcityドメイン配下＝Br11③。
2. **フォーム送信先**: `assets/form_gas.gs` をスプレッドシートにデプロイ → WebアプリURLを index.html 内 `FORM_ENDPOINT` に設定。
3. **GA4**: 測定ID発行後、head内のコメントを解除。

## 公開前チェック（人間ゲート）

- LP文言の広告表現チェック: Ma7 AI一次チェック → 原園蒼依 確認（20_無料診断_設計書 §7-4と同運用）
- privacy.html・フォーム同意文言: Gv37 弁護士スポットで確認（法務断定はしない）
- 公開承認: 梶本雅人／運用オーナー: 古田将人（BtoB）
- 申込への返信・営業連絡は人間が実施（対外送信ゲート＝Gv26）

---

# 名刺CRM（`meishi/`）

名刺の撮影・登録から、顧客管理・商談管理・フォローアップまでを1つで行うWebアプリ。LP本体からはリンクしていない独立ツール（`noindex`）。

**公開版（claude.ai Artifact）: https://claude.ai/artifact/LbzcPWM53r2VcyCtjsTSUB**
共有範囲は Artifact 画面右上の「共有」で設定する（初期状態は作成者のみ閲覧可）。

| ファイル | 内容 |
|---|---|
| `meishi/index.html` | アプリ本体（CSS/JSすべてインライン・1ファイル完結・ビルド不要） |
| `meishi/manifest.webmanifest` / `meishi/icon.svg` | スマホのホーム画面追加用 |
| `meishi/tools/build_artifact.py` | Artifact 公開用一式（外枠を外したページ＋端末内OCRエンジン・辞書の同梱版）を生成 |

## 機能

- **名刺登録**: スマホカメラで撮影／画像選択／ドラッグ＆ドロップ／貼り付け。表・裏の2面、回転補正。
  - **端末内OCR**（無料・画像の外部送信なし）: Tesseract.js（jpn+eng）で読み取り → 氏名・会社・部署・役職・電話/携帯/FAX・メール・住所・URLを自動振り分け。
  - **AI読み取り**（高精度）: 公開版では閲覧者自身の Claude アカウントで読み取る（APIキー不要・初回に許可確認）。自前ホスティング時は設定画面で Claude APIキーを登録すると有効（画像を Anthropic API に直接送信）。
  - 重複検知（メール一致 or 氏名＋会社一致）→「既存に統合」or「別人として登録」。「保存して次の名刺」で展示会後の連続登録に対応。
- **連絡先**: 検索・ステージ／タグ絞り込み・並び替え、一括（ステージ変更・タグ付け・CSV出力・削除）。詳細画面で活動履歴（商談/電話/メール/訪問/メモ）、次回アクション、vCard出力。
- **会社**: 名刺を会社単位で自動集約（人数・商談額・受注額・最終接触）。
- **商談**: カンバン（リード→初回商談→提案・見積→交渉→受注/失注）、ドラッグで移動。受注で連絡先を「顧客」に自動更新。
- **ダッシュボード**: 期限切れ・7日以内のフォロー、60日以上連絡していない商談中/顧客、パイプライン、最近の名刺・活動。
- **データ**: JSONバックアップ／復元（画像込み可）、CSV入出力（Excel向けBOM付き・Shift_JIS読込可）、vCard一括出力。

## 運用上の注意

- データは**各端末のブラウザ（IndexedDB）にのみ保存**。チーム共有・サーバー保存はしない。端末変更やブラウザのデータ削除に備え、定期的に JSON バックアップを取ること。
- AI読み取りを使う場合、名刺画像（個人情報）が Anthropic API に送信される。APIキーはブラウザの localStorage に保存されるため、共用端末では使わない。社内の個人情報取扱いルールに沿って利用すること（Gv37 等の確認対象）。
- 外部読み込みは OCR/AI ボタンを押したときのみ（jsDelivr から Tesseract.js・日本語辞書・Anthropic SDK を取得）。

## 公開版の更新手順

1. `meishi/index.html` を修正（通常のWebページとしても動く。`window.claude` があるときだけ公開版の機能に切り替わる）
2. `python3 meishi/tools/build_artifact.py <出力先>` で公開用一式を生成
3. 生成した `index.html` と `icon.svg`・`vendor/` 配下を同じ Artifact に再公開（capabilities: `sample`（画像あり）・`downloads`）

公開版の制約: ファイル保存は閲覧者の確認ダイアログ経由、メール/電話リンクは環境によって開かないため各項目に「コピー」ボタンあり、初回表示時は架空のサンプルデータを自動投入（バナーから一括削除）。
