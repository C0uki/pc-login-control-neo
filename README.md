# PC Login Control System

PC起動時に個人認証を必須とし、未認証時の操作をブロック、利用時間をスプレッドシートに記録するWindowsデスクトップアプリです。

## 概要

```
┌─────────────────────┐      HTTPS POST      ┌─────────────────────┐
│   Electron App      │ ──────────────────▶  │  Google Apps Script │
│   (Windows PC)      │ ◀── JSON response ── │  (認証 / ログ記録)  │
│                     │                      └──────────┬──────────┘
│  ・全画面キオスク   │                                 │ 読み書き
│  ・ショートカット   │                      ┌──────────▼──────────┐
│    ブロック         │                      │  Google Spreadsheet │
│  ・自動アップデート │                      │  ユーザーマスター   │
└─────────────────────┘                      │  利用ログ           │
                                             └─────────────────────┘
```

## 機能

- PC起動時に全画面ログイン画面を強制表示（キオスクモード）
- Alt+F4 / Alt+Tab / Windowsキー などのショートカットをブロック
- タスクマネージャーの無効化
- ID・パスワードによる個人認証（Google Apps Script 経由）
- マスターパスワードによる緊急解除（オフライン対応・ローカル照合）
- ログイン・ログアウト時刻をスプレッドシートに自動記録
- Windowsイベントログ（ID: 1074）を使った正確なシャットダウン時刻の取得
- GitHub Releases を使った自動アップデート

## 構成

```
pc-login-control/
├── README.md
├── gas/
│   └── Code.gs               # Google Apps Script（認証・ログ記録）
└── electron/
    ├── package.json
    ├── main.js               # メインプロセス（ウィンドウ・起動制御）
    ├── preload.js            # セキュアなAPIブリッジ・認証ロジック
    ├── build_and_publish.bat # ビルド・GitHub公開用バッチ
    └── renderer/
        ├── index.html        # ログイン画面UI
        └── login.js          # ログイン画面のロジック
```

## セットアップ

### 必要なもの

- Windows 10 / 11
- Node.js（LTS版）: https://nodejs.org
- Googleアカウント
- GitHubアカウント（自動アップデートを使う場合）

---

### STEP 1: Google スプレッドシートの準備

1. [Google スプレッドシート](https://sheets.google.com) を新規作成
2. URLから **スプレッドシートID** をコピー
   ```
   https://docs.google.com/spreadsheets/d/【ここがID】/edit
   ```
3. `gas/Code.gs` の `SPREADSHEET_ID` に貼り付け

---

### STEP 2: Google Apps Script の設定

1. スプレッドシートの「拡張機能」→「Apps Script」を開く
2. `gas/Code.gs` の内容を全て貼り付けて保存
3. 関数 `setupSpreadsheet` を選択して実行（シートを自動作成）
4. マスターパスワードの SHA-256 ハッシュを取得して設定

   ```powershell
   # PowerShellで実行
   (Get-FileHash -Algorithm SHA256 -InputStream ([IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes("あなたのパスワード")))).Hash.ToLower()
   ```

   取得したハッシュを `Code.gs` の `MASTER_PASS_HASH` に設定

5. Webアプリとしてデプロイ
   - 「デプロイ」→「新しいデプロイ」→「Webアプリ」
   - 実行ユーザー: **自分**
   - アクセスできるユーザー: **全員**
   - デプロイして表示される **URL** をコピー

---

### STEP 3: Google フォームの設定（ユーザー登録用）

1. [Google フォーム](https://forms.google.com) を新規作成（以下の3項目を追加）
   - `ユーザーID`（記述式・短答）
   - `ユーザー名`（記述式・短答）
   - `パスワード`（記述式・短答）
2. 回答先スプレッドシートを STEP 1 のスプレッドシートに設定
3. Apps Script でトリガーを設定
   - 「トリガー」→「＋トリガーを追加」
   - 関数: `onFormSubmit` / イベント: **フォーム送信時**

---

### STEP 4: Electron アプリの設定

1. `electron/preload.js` の `GAS_URL` に STEP 2 の URL を設定

   ```js
   const GAS_URL = 'https://script.google.com/macros/s/YOUR_ID/exec';
   ```

2. `electron/preload.js` の `MASTER_HASH` に STEP 2 のハッシュを設定

   ```js
   const MASTER_HASH = 'your_sha256_hash_here';
   ```

3. `electron/package.json` の GitHub リポジトリ情報を設定

   ```json
   "publish": {
     "provider": "github",
     "owner": "あなたのGitHubユーザー名",
     "repo": "リポジトリ名"
   }
   ```

---

### STEP 5: ビルドとインストール

```bash
cd electron
npm install
```

動作確認（開発モード）:
```bash
npm start
```

インストーラーのビルドと GitHub への公開:
```bat
# electron/build_and_publish.bat をダブルクリック
# GitHub Token を入力して実行
```

生成された `dist/PC Login Control Setup x.x.x.exe` を対象PCで **管理者として実行** してインストール。

---

### STEP 6: アップデート方法

1. `electron/package.json` の `version` を上げる（例: `1.0.0` → `1.0.1`）
2. `build_and_publish.bat` をダブルクリックして実行
3. GitHub Token を入力

各PCは次回ログイン時に自動でアップデートされます。

---

## 注意事項

| 項目 | 内容 |
|------|------|
| 管理者権限 | インストール・タスクマネージャー無効化に必要 |
| Ctrl+Alt+Del | OSレベルのため完全ブロック不可 |
| 強制終了時 | ログアウト記録はWindowsイベントログから次回起動時に取得 |
| オフライン時 | マスターパスワードのみ使用可能（通常ユーザーはログイン不可） |
| スリープ | スリープ移行・復帰時は何もしない（OS標準動作に依存） |

## ライセンス

MIT

## 特記事項

このプログラムはClaud Sonnet 4.6を使用して作成しました
