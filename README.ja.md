<p align="center"><img src="docs/img/hero.webp" alt="AlwaysDuoの画面。ゲームのウィンドウをAIに共有している"></p>

# AlwaysDuo

[English](README.md) | [紹介ページ](https://meson-inc.github.io/AlwaysDuo/) | [ダウンロード](https://github.com/MESON-inc/AlwaysDuo/releases/latest)

AlwaysDuo は、遊んでいるゲームの画面を AI に見せて、話しながら一緒に遊ぶためのアプリです。ウィンドウを 1 つ選び、プレビューを確かめて、「ゲーム一緒にやろ！」と話しかけます。

- ウィンドウ表示かボーダーレス表示の、普通のゲームで使えます。ゲームには何も追加しません。
- AI は今の画面を見るほか、細かい文字を高画質で見直し、最大 15 秒前まで振り返れます。
- AI は見て話すだけです。ゲームの操作や音声の取得はしません。

| | |
| --- | --- |
| 対応している AI | dots（OpenAI） |
| 対応している OS | Windows x64、macOS（Apple Silicon） |

## はじめかた

dots をゲーム用の PC につなぎ、この PC の操作を許可します。[OpenAI の dots の案内（英語）](https://openai.com/index/introducing-dots/)をご覧ください。つないだら、こう伝えます。

> このゲーム用PCにAlwaysDuoをセットアップしてください。手順は https://meson-inc.github.io/AlwaysDuo/setup.md に書いてあります。始める前に作業内容を簡単に説明して、私の返事を待ってください。終わったら私がやることも教えてください。

AI が読む手順は [docs/setup.md](docs/setup.md) にあります。

### 自分で導入する

1. [Releases](https://github.com/MESON-inc/AlwaysDuo/releases/latest) から AlwaysDuo をダウンロードし、リリースノートの SHA-256 と照らし合わせます。
   - **Windows**: ZIP をすべて展開して、残しておける場所に置き、`AlwaysDuo.exe` を開きます。「Windows によって PC が保護されました」と出たら「詳細情報」→「実行」を選びます。
   - **Mac**: 先に `AlwaysDuo.app` を「アプリケーション」へ移してから開きます。止められたら「システム設定」→「プライバシーとセキュリティ」で「このまま開く」を選びます。画面収録も許可してください。
2. 「スキルを登録」を押します。このあとはアプリの場所を変えないでください。
3. ゲームのウィンドウを選んで「プレビューを開く」を押し、映るものを確かめてから「共有を開始」を押します。
4. dots に「ゲーム一緒にやろ！」と話しかけます。

警告が出ることがあるのは、Windows 版に発行元の署名がなく、Mac 版が Apple の公証を受けていないためです。

## 共有されるもの

選んだウィンドウの映像と、入力したゲーム名だけです。AI が開いた画像は会話に含まれ、AI のオンラインサービス（dots なら OpenAI）に送られます。通知やチャット、個人情報が映っていないかをプレビューで確かめてください。AlwaysDuo のサーバーはなく、アプリからスキルへは PC の中（`127.0.0.1`）で画像を渡します。同じユーザーで動くほかのプログラムは信頼する前提です。

AI が開くための画像は `~/.alwaysduo/sessions/.client/images` に保存されます。15 分を過ぎたものは次の取得時に消えます。残った分は手で消せます。

排他フルスクリーンのゲームや、画面の撮影を防いでいるゲームは、黒い画面になることがあります。

## リポジトリの構成

| フォルダ | 内容 |
| --- | --- |
| [`app/`](app) | デスクトップアプリ（Electron） |
| [`skill/`](skill) | AI が使うスキルと CLI。[アプリとの通信の仕様（英語）](skill/PROTOCOL.md) |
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

不具合の報告や提案は [Issues](https://github.com/MESON-inc/AlwaysDuo/issues) へお寄せください。自分で作ったゲームの出来事を AI に伝えられる Unity SDK を準備しています。

## ライセンス

[MIT](LICENSE) © 2026 MESON, Inc.

AlwaysDuo は OpenAI の製品ではなく、OpenAI との提携や承認を示すものではありません。ChatGPT と dots は OpenAI のサービスです。
