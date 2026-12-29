<p align="center"><img src="docs/img/hero.webp" alt="ソファに並んで座るプレイヤーと白い猫が、大きな画面のゲームを見ている"></p>

# AlwaysDuo

[English](README.md) | [紹介ページ](https://meson-inc.github.io/AlwaysDuo/) | [ダウンロード](https://github.com/MESON-inc/AlwaysDuo/releases/latest)

初回はゲストでもログインでも、アプリで利用規約とプライバシーポリシーを確認して同意してください。両方ともオフラインで読めます。共有中はAIが毎回の確認なしで画像を取得できます。共有を止めても送信済みの画像は回収できません。

**社内テスト用**　[AlwaysDuo DEV のダウンロードと確認手順](https://github.com/MESON-inc/AlwaysDuo/releases/tag/v0.1.0-dev.1)（Windows x64・Mac Apple Silicon）

AlwaysDuo は、遊んでいるゲームの画面を AI に見せて、話しながら一緒に遊ぶためのアプリです。ウィンドウを 1 つ選び、プレビューを確かめて、「ゲーム一緒にやろ！」と話しかけます。

- ウィンドウ表示かボーダーレス表示の、普通のゲームで使えます。ゲームには何も追加しません。
- AI は今の画面を見るほか、細かい文字を高画質で見直し、最大 15 秒前まで振り返れます。
- AI は見て話すだけです。ゲームの操作や音声の取得はしません。

| | |
| --- | --- |
| 対応している AI | dots（OpenAI） |
| 対応している OS | Windows x64、macOS（Apple Silicon） |

## はじめかた

1. 利用する接続方法を確認します。クラウド MCP 対応ビルドは AI 側のコネクター設定を使います。スキルで使う場合は dots をゲーム用 PC につなぎます。
2. [Releases](https://github.com/MESON-inc/AlwaysDuo/releases/latest) から AlwaysDuo をダウンロードし、リリースノートの SHA-256 と照らし合わせます。
   - **Windows**: ZIP をすべて展開して、残しておける場所に置き、`AlwaysDuo.exe` を開きます。「Windows によって PC が保護されました」と出たら「詳細情報」→「実行」を選びます。
   - **Mac**: 先に `AlwaysDuo.app` を「アプリケーション」へ移してから開きます。止められたら「システム設定」→「プライバシーとセキュリティ」で「このまま開く」を選びます。画面収録も許可してください。
3. 「AIを接続」で共有先を選びます。クラウド対応版では「クラウドに接続」を押し、表示された URL を AI の MCP 設定に追加します。AI を選んでコードを発行し、認証画面に入力してください。チャットには貼らないでください。ローカル MCP・スキル・CLI は「その他の接続方法」から選べます。従来版では「スキルを登録」を押してください。
4. ゲームのウィンドウを選んで「プレビューを開く」を押し、映るものを確かめてから「共有を開始」を押します。
5. dots に「ゲーム一緒にやろ！」と話しかけます。

警告が出ることがあるのは、Windows 版に発行元の署名がなく、Mac 版が Apple の公証を受けていないためです。

## 共有されるもの

選んだウィンドウの映像と、入力したゲーム名だけです。AI が開いた画像は会話に含まれ、AI のオンラインサービス（dots なら OpenAI）に送られます。通知やチャット、個人情報が映っていないかをプレビューで確かめてください。クラウド MCP では AI からの要求時に、ゲーム名・画面・最大15秒の履歴が Cloudflare の中継を経由します。中継は画像をデータベースに書き込みません。登録だけでは共有されません。「共有を停止」で以降の取得が止まります。送信済みの画像は接続先 AI の取り扱いに従います。

ローカル接続ではこの中継を使いません。スキルと CLI の JPEG は `~/.alwaysduo/sessions/.client/images` に保存され、15分を過ぎると次回取得時に削除されます。専用 MCP は画像をメモリで処理します。[接続方法と開発ビルドの設定](docs/connections.md)

排他フルスクリーンのゲームや、画面の撮影を防いでいるゲームは、黒い画面になることがあります。

## リポジトリの構成

| フォルダ | 内容 |
| --- | --- |
| [`app/`](app) | デスクトップアプリ（Electron） |
| [`skill/`](skill) | AI が使うスキルと CLI。[アプリとの通信の仕様（英語）](skill/PROTOCOL.md) |
| [`docs/`](docs) | 紹介ページ |

## 開発

Node.js 22.12 以降が必要です。

```sh
cd app
npm ci
npm start                    # アプリを開く
npm test
npm run package -- win32     # または darwin。app/dist に出力
```

Mac 版は Mac で作ってください。ソースから起動したときも「スキルを登録」が使え、このリポジトリへのリンクを作ります。
アプリの画面を使わずに初めて登録するときは `node skill/register.mjs` を実行します。ソースからダウンロード版のアプリに替えるときは、先にソース版で登録を解除してください。

不具合の報告や提案は [Issues](https://github.com/MESON-inc/AlwaysDuo/issues) へお寄せください。自分で作ったゲームの出来事を AI に伝えられる Unity SDK を準備しています。

## ライセンス

[MIT](LICENSE) © 2026 MESON, Inc.

AlwaysDuo は OpenAI の製品ではなく、OpenAI との提携や承認を示すものではありません。ChatGPT と dots は OpenAI のサービスです。
