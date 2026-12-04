---
name: mini-app
description: 業務用の「ミニアプリ」を作る・直す・仕上げるときに使う。claude.ai のアーティファクト（1ファイルのHTMLアプリ）として作り、「UIcity 仕事ホーム」に登録し（サイドバーにもピン留め）、すぐ開ける状態まで持っていく。「ミニアプリにして」「アプリ化して」「使えるようにして」「〇〇のアプリを作って」「実務者として使い込んで不具合を直して」と言われたら必ず使う。
---

# ミニアプリの作り方（UIcity 標準）

ユーザーが「ミニアプリ」と言ったら、**claude.ai のアーティファクトとして公開し、「UIcity 仕事ホーム」に登録すること**を指す。聞き返さずに進める。
LINE（LIFF）や GitHub Pages など、別の公開先は聞かない（決定済み）。ユーザーから明示があった場合だけ別の方法を検討する。

## 完了の定義（全部やってから報告する）

1. 1ファイルの `index.html` を作る（CSS・JSはインライン、外部はGoogle Fontsのみ）。リポジトリ内の `<アプリ名>/index.html` に置く。
2. `mcp__claude-artifacts__guide`（intent と topic=pages / design）を読んでから公開する。
3. `publish_files` で公開する（新規は title と icon を付ける。更新は `get_artifact` で最新の version を取り、base_version に入れる）。
4. 保存・AIが要るなら capability を宣言する。
   - `db`: 利用者ごとの非公開パス `data/users/{self}` に `{json, at}` を保存する。localStorage にも保存する。
   - `user`: `id()` を取得する。
   - `sample`: AI 相談。使えない環境でもアプリ全体は動くようにする。
5. **「UIcity 仕事ホーム」に登録する**（これが「仕事ホームのミニアプリ」の意味。ピン留めだけでは足りない）。
   - 仕事ホームのアーティファクト: slug `49963e8a-5fed-4361-85c7-0bbf2917d03c`／https://claude.ai/artifact/A635ET1yEPAy9D4EDdtMNs
   - `get_artifact` で最新の version を取得し、`edit_version` で次の2か所に1件ずつ足す。ほかの部分は触らない。
     - **アプリ一覧（タイルになる所）**: index.html の `window.__SITE = {...,"apps":[...]}` の配列の最後（`}]};</script>` の直前）に足す。
       形: `{"id":"<id>","name":"<名前>","note":"<一言>","mark":"<2字>","does":"<短い説明…>","lines":[],"dept":"exec|sales|mkt|cs|acct|hr|ga|legal|all","act":"external","url":"https://claude.ai/artifact/<短いID>","site":"uicity","cat":"経営など","spec":["できること…"],"limits":"<注意>"}`
     - **アプリの管理の棚**: `<script type="application/json" id="snapshot">[` の直後に `{"id","category","name","note","order","status":"release","url"},` を足す。
   - 棚は実際には DB のコレクション `apps` が優先される。`db_write` で `apps/<id>` を set する（上の棚と同じ項目と `updatedAt` を入れる）。
   - `dept:"exec"` のアプリは、経営の担当の人のホーム棚に出る。全員が使うアプリは `dept:"all"` にする。
   - あわせて `mcp__claude-artifacts__pin_artifact` でサイドバーにもピン留めする。
6. Playwright で再テストする（下記）。
6.5. **ニュースに流す**: `app-news` スキルの決まりで記事を1本書き、仕事ホームのニュースに載せる（アプリの記事は `__SITE.news` の先頭、`"app":"<id>"` 付き）。
7. 開発ブランチにコミットしてプッシュする（PRはユーザーに頼まれたときだけ作る）。
8. 日本語で短く報告する（URL、直したこと、残った注意点）。

## 作りのルール（過去のQAで実際に問題になった点）

- **UI**: スマホを優先する。下部タブバー、44px以上のタップ領域、本文は13.5px以上。ダークモードでもボタン文字のコントラストを4.5:1以上にする（ボタンの背景色は固定の濃色にする）。`[hidden]{display:none!important}` を入れる。
- **入力**: 数値には min/max を付け、`change` で範囲内に丸める。空欄・0・負数・極端な値（1e308）でも固まらず、NaN を出さない。ループには上限を付ける。
- **保存データ**: 読み込み・復元・クラウド同期の時は必ず `sanitize()` を通す。
  - 列挙値は許可リストで検証する。
  - 配列はオブジェクトだけを残す。
  - `__proto__` を除外する。
  - 数値は clamp する。
- **XSS**: innerHTML に入れる値は、自分で検証した値も含めてすべて `esc()` を通す。
- **同期**:
  - 起動時、クラウドの get が終わるまで書き込まない。比較は起動時の `at` で行う。
  - 上書きの前には「控え」を残す。
  - 編集シートを開いている間はクラウドのデータを採用しない（閉じてから反映する）。
- **AI**:
  - 応答中は送信を止める（ボタンだけでなく、チップや Ctrl+Enter も）。
  - 書き込み先は参照で持つ。会話の消去は世代番号で無効化する。
  - エラーは履歴に入れず、「もう一度送る」ボタンを出す。
  - 個人名は伏せて送る。
  - 相談者の文章は `<q>` で囲む。
- **日付**: 月の加算は月末にそろえる（8/31 + 6ヶ月 = 2/28）。
- **編集シート**: `inert`、Tab の循環、閉じたら元の位置にフォーカスを戻す、画面遷移で閉じる。
- **制度の数値**: 確認できないものには「要確認」と書き、確認先を示す。断定しない。
- **2度押しの確認**: 4秒で解除する。

## 「実務者として使い込んで直して」と言われたら

1. 修正前のファイルを scratchpad にコピーして凍結する（QA担当が読む用）。
2. 立場の違う10人のQAペルソナを、Agent でバックグラウンドで並行起動する（ファイルは編集させない）。
   - 開業前の経営者
   - 運営中の管理者
   - 現場の専門職
   - 経理
   - 制度の専門家（社労士など）
   - 融資・税理士
   - ITが苦手な高齢者（アクセシビリティ、320px、ダーク）
   - 大規模の運営者
   - データ保存・移行
   - AI・セキュリティ
3. 報告が届くたびに `scratchpad/qa/fixlist.md` に追記する。全員分そろったら、重複をまとめて一括で直す。
4. 指摘の再現ケースを Playwright のテストにして全件流す。
   - 1280 / 390 / 320px とダークで全画面を回す。
   - pageerror、NaN、横はみ出しがゼロであることを確かめる。
   - AI・db は `window.claude` のモックで試す。
5. 再公開し、仕事ホームへの登録とピン留めを確認し、コミットとプッシュをして、表形式（担当 → 指摘 → 対応）で報告する。

## テストの雛形

- `require('playwright')`、`chromium.launch()`。フォントは `page.route(/fonts/, r=>r.abort())` で遮断する。
- `file:///.../index.html` を開いて操作する。
- 保存済みデータの再現は `addInitScript` で localStorage に入れる。
- モックの例: `window.claude={use:k=>Promise.resolve(k==='sample'?fn:k==='db'?{doc:()=>({get,set})}:k==='user'?{id:()=>Promise.resolve('u1')}:null)}`

## 既存のミニアプリ

| アプリ | ファイル | アーティファクト |
|---|---|---|
| A型経営ナビ | `a-gata-navi/index.html` | slug `9739a827-c35f-4da3-bddd-77d4cdfb4f3a`／https://claude.ai/artifact/Kg67qEE7gUqntCy1diunMo（仕事ホームに登録済み：id `a-gata-navi`、経営。ピン留め済み） |
