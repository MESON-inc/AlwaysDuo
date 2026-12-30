# AlwaysDuo 接続ガイド / Connections

## 日本語

このガイドは「AIを接続」があるビルド向けです。クラウドの提供状況はリリースごとに異なります。旧版の「スキルを登録」はローカル接続です。

初回は「ゲストで始める」または「Googleでログイン」を選びます。クラウド共有はゲストが1日30分、ログイン後は1日60分です。本番版の MCP URL は `https://api.alwaysduo.workers.dev/play/mcp` です。DEV 版の登録は本番版と別に管理されます。後から右上の「ゲスト」→「Googleでログイン」で、ログインの確認コードを入力します。初めて引き継ぐときは、表示されたアドレスを確認してください。AI 登録・連携した PC・利用時間はゲストには戻せません。既存のアカウントにログインした場合、この PC のゲストデータは別に残ります。

初回はゲスト利用またはログイン後に接続方法を選びます。登録済みの AI が表示されたら直接選択できます。「このPCで接続」からはローカル MCP またはスキル・CLI を選べます。「あとで設定する」で共有画面に進み、後から「AIを接続」を開くこともできます。

1. 初回は「クラウドで接続」を押し、AI を選びます。共有画面から追加する場合は「AIを接続」→「クラウド対応のAIを表示」→「AIを追加」を開きます。URL を AI の MCP コネクター設定に追加し、同じ AI を選んでコードを発行します。5分以内に認証画面に入力し、接続先と範囲を確認して承認します。コードはチャットに送らないでください。
2. 登録済みの AI を選び、ゲームの窓とプレビューを確認して「共有を開始」を押します。登録や起動だけで共有は始まりません。登録の有効期限は未使用30日、最長90日です。
3. 追加 PC は、管理 PC で「PCの追加と管理」→「PCを招待」を選び、追加 PC で名前と12桁の招待コードを入力します。管理 PC の一覧を再確認し、追加 PC に表示された8桁の確認コードで承認します。招待時点の AI を使えます。共有できるのは一度に1台・1 AI です。
4. 「共有を停止」で以後の画面・履歴の取得を止めます。登録を消すときは管理 PC の「解除」を使います。送信済みの画像は AI 側に残る場合があります。

「このPCで接続（ローカル）」ではクラウドへの登録は不要です。ローカル MCP は AI ごとに名前を追加し、専用の設定をコピーして接続先の設定に貼り付けます。設定には秘密鍵が含まれます。スキルは「スキル設定」で登録し、「このPCのスキル・CLIを使う」を選択します。ターミナルの PATH への追加は任意です。どの接続方法でも、AI のオンラインサービスへ画像が送られる場合があります。

## English

This guide applies to builds with **Connect AI**. Check release notes for cloud availability. Older builds with **Register the skill** use local access.

Choose **Continue as guest** (30 minutes of cloud sharing per day) or **Sign in with Google** (60 minutes per day). The production MCP URL is `https://api.alwaysduo.workers.dev/play/mcp`. DEV registrations are separate. You can sign in later from **Guest** in the upper right. Review the email before moving guest connections, linked PCs and usage. This move cannot be undone. Signing in to an existing account keeps this PC’s guest data separate.

After choosing guest access or signing in for the first time, pick a connection method or an existing AI. **Connect on this PC** offers local MCP and skill / CLI options. You can also choose **Set up later**.

1. Choose **Connect via cloud** and pick your AI. From the sharing screen, use **Connect AI → Show cloud providers → Add an AI**. Add the displayed URL to the AI's MCP connectors. Choose that same provider and generate a code. Enter it on the authorization page within five minutes, verify the provider and scope, and approve. Never send the code in chat.
2. Select the registered AI, pick a game window, check the preview, then press **Start sharing**. Pairing and launching do not start sharing. Registration expires after 30 days of inactivity or 90 days in total.
3. For another PC, choose **Manage PCs → Invite PC** on the owner PC. Enter a name and the 12-character code on the second PC. Refresh the owner list, verify the name and approve with the second PC's 8-character proof. This grants the existing AI connections at invitation time. Only one PC and one AI can share at once.
4. **Stop sharing** cuts off new access to the current picture and replay. **Remove** on the owner PC revokes registration. Previously sent pictures may remain with your AI provider.

**Connect locally on this PC** needs no cloud registration. For local MCP, add a client name and paste its private configuration into your AI's MCP settings. Keep the key private. For the skill, use **Skill settings** and **Use skill / CLI on this PC**. Adding the CLI to PATH is optional. Your AI may send images to its online service on any route.

## Build configuration

Use Node 22.12+ and run `npm ci` in `app/`. A source launch reads only `ALWAYSDUO_DEV_ORIGIN`. DEV packages embed `ALWAYSDUO_DEV_ORIGIN`. Production packages embed `ALWAYSDUO_PROD_ORIGIN`. Set the origin to the operator-provided HTTPS origin with no path or trailing slash. The app appends `/play/mcp`. Explicit DEV and PROD builds require an origin. Source launches and legacy packaging without an origin are local-only. Never put server secrets in the desktop environment or the build. Different origins have separate registrations. There is no automatic transport fallback.

### DEV / PROD

Node.js 22.12 以降で app ディレクトリから実行します。URL は HTTPS のオリジンのみを指定します。末尾のスラッシュや /play/mcp は含めません。

| 設定先 | 必要な環境変数 | macOS (arm64) | Windows (x64) |
| --- | --- | --- | --- |
| AlwaysDuo DEV | ALWAYSDUO_DEV_ORIGIN | npm run build:dev:mac | npm run build:dev:win |
| AlwaysDuo | ALWAYSDUO_PROD_ORIGIN | npm run build:prod:mac | npm run build:prod:win |

DEV 版のアイコンには黄色の DEV と表示されます。DEV 版ではタイトル、ヘッダー、「AIを接続」とクラウド共有の開始ボタンにも DEV が表示されます。本番版は環境名を表示しません。ローカル MCP・CLI の共有にはクラウドの環境名は付きません。上記コマンドは接続先未設定時や既知の DEV / PROD Worker の取り違え時に停止します。DEV の接続先は `https://alwaysduo-server-dev.alwaysduo-server.workers.dev` です。本番は `https://api.<登録済みサブドメイン>.workers.dev` を使います。サブドメインが `alwaysduo` の場合、接続先は `https://api.alwaysduo.workers.dev` です。本番の URL に `prod` は付けません。従来の npm run package -- darwin または win32 は、PROD URL 未設定時にローカル専用版を作成します。

### macOS の画面収録ガイド

1. 本番版は `/Applications/AlwaysDuo.app`、DEV 版は `/Applications/AlwaysDuo DEV.app` から起動します。許可はそれぞれのアプリに必要です。
2. 共有画面の「画面収録の設定を開く」を押します。許可済みでも、本番版は Mac の「AlwaysDuo」メニュー、DEV 版は「DEV・開発」から「画面収録ガイドを開く」を選べます。
3. 本番版は「AlwaysDuo」のカード、DEV 版は黄色の DEV が付いたカードを「画面収録とシステムオーディオ録音」の一覧にドラッグします。一覧にある場合はスイッチをオンにします。ドラッグできない場合は「＋」から同じアプリを選んでください。
4. macOS が再起動を求めたら「終了して再度開く」を選びます。画面収録を許可しただけで共有が始まることはありません。

### DEV の固定インストール先

Run the matching DEV build on the target OS to update the installed app. Close the DEV app and its local MCP processes when prompted. Cross-builds and `--package-only` skip installation. PROD builds never use this installer.

| ビルドする OS | 通常の起動先 |
| --- | --- |
| macOS | `/Applications/AlwaysDuo DEV.app` |
| Windows | `%LOCALAPPDATA%\Programs\AlwaysDuo DEV\AlwaysDuo DEV.exe` |

- 対象 OS 上で上記の DEV コマンドを実行すると、ビルド後に固定先を更新します。macOS では ZIP も `app/dist/` に残ります。実行中の DEV 版は強制終了しません。終了を最大2分待ち、開いたままなら更新を中止します。
- 配布物だけ作る場合は `npm run build:dev:mac -- --package-only` または `npm run build:dev:win -- --package-only` を使います。別 OS 向けのビルドも自動配置を行いません。
- 初回の移行時は以前の DEV アプリを終了し、以降は固定先から起動します。ローカル MCP のコマンドや CLI が旧パスを参照していたら設定を更新します。

### macOS DEV の署名

- Mac 上でビルドします。Xcode またはキーチェーンで、各開発者の MESON チーム（9WD5876MRD）の Apple Development 証明書と対応する秘密鍵が使用できることを確認してください。Bundle ID は `tokyo.meson.alwaysduo.dev` です。
- 有効な候補が複数ある場合は、`security find-identity -v -p codesigning` で確認した証明書の SHA-1 フィンガープリント（40桁）を環境変数 `ALWAYSDUO_DEV_SIGN_IDENTITY` に指定してください。候補を特定できない場合や署名検証に失敗した場合は更新を中止します。
- 以前のアドホック署名からの移行時や署名者の変更時は、macOS が再許可を求める場合があります。起動後、共有先を選ぶ画面で DEV バッジを押すと、画面収録の許可状態を確認できます。
