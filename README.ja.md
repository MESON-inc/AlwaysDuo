<p align="center"><img src="docs/img/hero.webp" alt="AlwaysDuoの画面。ゲームのウィンドウをAIに共有している"></p>

# AlwaysDuo

[English](README.md) | [紹介ページ](https://meson-inc.github.io/AlwaysDuo/) | [ダウンロード](https://github.com/MESON-inc/AlwaysDuo/releases/latest)

初回はゲストでもログインでも、アプリで利用規約とプライバシーポリシーを確認して同意してください。両方ともオフラインで読めます。共有中はAIが毎回の確認なしで画像を取得できます。共有を止めても送信済みの画像は回収できません。

AlwaysDuo は、遊んでいるゲームの画面を AI に見せて、話しながら一緒に遊ぶためのアプリです。ウィンドウを 1 つ選び、プレビューを確かめて、「ゲーム一緒にやろ！」と話しかけます。

- ウィンドウ表示かボーダーレス表示の、普通のゲームで使えます。ゲームには何も追加しません。
- AI は今の画面を見るほか、細かい文字を高画質で見直し、最大 15 秒前まで振り返れます。
- AI は見て話すだけです。普通のゲームの操作や、音声の取得はしません。開発者が [Unity SDK](sdk/unity/README.md)（英語）を入れたゲームだけが、AI に操作を渡せます。

| | |
| --- | --- |
| 対応している AI | ChatGPT、Claude、Meta Muse など（クラウド接続）、dots などのスキル対応 AI、ローカル MCP |
| 対応している OS | Windows x64、macOS（Apple Silicon） |

## はじめかた

dots をゲーム用の PC につなぎ、この PC の操作を許可します。[OpenAI の dots の案内（英語）](https://openai.com/index/introducing-dots/)をご覧ください。つないだら、こう伝えます。

> このゲーム用PCにAlwaysDuoをセットアップしてください。手順は https://meson-inc.github.io/AlwaysDuo/setup.md に書いてあります。始める前に作業内容を簡単に説明して、私の返事を待ってください。終わったら私がやることも教えてください。

AI が読む手順は [docs/setup.md](docs/setup.md) にあります。

### 自分で導入する

1. [Releases](https://github.com/MESON-inc/AlwaysDuo/releases/latest) から AlwaysDuo をダウンロードし、添付の `SHA256SUMS.txt` にある SHA-256 と照らし合わせます。
   - **Windows**: ZIP をすべて展開して、残しておける場所に置き、`AlwaysDuo.exe` を開きます。「Windows によって PC が保護されました」と出たら「詳細情報」→「実行」を選びます。
   - **Mac**: 先に `AlwaysDuo.app` を「アプリケーション」へ移してから開きます。止められたら「システム設定」→「プライバシーとセキュリティ」で「このまま開く」を選びます。画面収録も許可してください。
2. 利用規約とプライバシーポリシーに同意し、「ゲストで始める」か「Googleでログイン」を選びます。
3. 「クラウドで接続」から AI を選び、表示された URL を AI の MCP 設定に追加します。発行したコードは認証画面だけに入力し、チャットには貼らないでください。dots のスキルやローカル MCP を使う場合は「このPCで接続」を選びます。詳しくは[接続ガイド](docs/connections.md)をご覧ください。
4. ゲームのウィンドウを選んで「プレビューを開く」を押し、映るものを確かめてから「共有を開始」を押します。
5. AI に「ゲーム一緒にやろ！」と話しかけます。

警告が出ることがあるのは、Windows 版に発行元の署名がなく、Mac 版が Apple の公証を受けていないためです。

## 共有されるもの

選んだウィンドウの映像と、入力したゲーム名だけです。AI が開いた画像は会話に含まれ、AI のオンラインサービス（dots なら OpenAI）に送られます。通知やチャット、個人情報が映っていないかをプレビューで確かめてください。クラウド MCP では AI からの要求時に、ゲーム名・画面・最大15秒の履歴が Cloudflare の中継を経由します。中継は画像をデータベースに書き込みません。登録だけでは共有されません。「共有を停止」で以降の取得が止まります。送信済みの画像は接続先 AI の取り扱いに従います。

SDK を入れたゲームでは、操作の結果としてゲームが返した内容も AI に渡ります。この PC の中でやり取りし、中継は使いません。

ローカル接続ではこの中継を使いません。スキルと CLI の JPEG は `~/.alwaysduo/sessions/.client/images` に保存され、15分を過ぎると次回取得時に削除されます。専用 MCP は画像をメモリで処理します。[接続方法と開発ビルドの設定](docs/connections.md)

排他フルスクリーンのゲームや、画面の撮影を防いでいるゲームは、黒い画面になることがあります。

## リポジトリの構成

| フォルダ | 内容 |
| --- | --- |
| [`app/`](app) | デスクトップアプリ（Electron） |
| [`skill/`](skill) | AI が使うスキルと CLI。[アプリとの通信の仕様（英語）](skill/PROTOCOL.md) |
| [`sdk/unity/`](sdk/unity) | AI に操作を渡すゲームのための Unity SDK |
| [`docs/`](docs) | 紹介ページと、AI 向けの導入手順 |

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

不具合の報告や提案は [Issues](https://github.com/MESON-inc/AlwaysDuo/issues) へお寄せください。

## ライセンス

[MIT](LICENSE) © 2026 MESON, Inc.

AlwaysDuo は OpenAI の製品ではなく、OpenAI との提携や承認を示すものではありません。ChatGPT と dots は OpenAI のサービスです。
