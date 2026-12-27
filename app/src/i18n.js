// Every visible string, in both languages. A key holds text or a function that
// builds it. Elements remember their key, so switching updates what is shown.
const strings = {
  ja: {
    switchLanguage: "English",
    connection: "AI連携", firstSetup: "初期設定", previewTitle: "プレビュー",
    welcome: "AIと一緒に遊ぼう",
    welcomeBody: "ゲーム画面を見ながら、AIと話せます。\nまずは、AIが使う見守りスキルをこのPCに登録しましょう。",
    checking: "登録状態を確認しています…", later: "あとで設定する",
    shareTitle: "ゲーム画面の共有", windowLabel: "共有するウィンドウ", reload: "ウィンドウを再読み込み",
    gameName: "AIに伝えるゲーム名", gameNameHint: "ウィンドウ名から自動入力",
    watchSettings: "見守り設定", details: "詳細設定", speed: "速度優先", balanced: "バランス", quality: "画質優先",
    context: "直近5秒の流れを添える", pickAgain: "選び直す",
    onlyWindow: "選んだウィンドウのみ", noAudio: "音声なし", aiOnly: "あなたのAIだけに共有", close: "閉じる",
    detailsTitle: "見守りの詳細設定",
    detailsBody: "設定はすぐに反映されます。AIの反応までの時間は、会話や画像の読み取り状況によって変わります。",
    longEdge: "画像の長辺上限", frameRate: "撮影フレームレート", interval: "AIへの推奨取得間隔", intervalRange: "1–30 秒",
    contextBody: "「直近5秒の流れ」をオンにすると、現在の画像の上に過去の場面を最大3コマ添えます。リプレイ用の履歴は最大15秒間メモリに残ります。",
    defaults: "標準に戻す", recheck: "再確認",

    phasePick: "未共有", phaseLoading: "準備中", phasePreview: "プレビュー中", phaseLive: "共有中",
    openPreview: "プレビューを開く", startSharing: "共有を開始", stopSharing: "共有を停止",
    choose: "ゲームを選択…",
    profile: ({custom, edge, fps, seconds}) => `${custom ? "カスタム　" : ""}${edge} px · ${fps} fps · 推奨 ${seconds}秒`,
    lastCapture: at => at ? "最終取得　" + new Date(at).toLocaleTimeString("ja-JP", {hour12: false}) : "AIからの取得待ち",
    measured: ms => "取得間隔　" + (ms > 0 ? (ms / 1000).toFixed(2) + "秒" : "未計測"),

    fpsFixed: "映像元のFPSは変更できないため、取り込み後に間引きます。",
    settingsFailed: "設定を反映できませんでした。",
    listing: "起動中のウィンドウを確認しています…",
    pickAfterInstall: "スキルを登録しました。ゲームのウィンドウを選んでください。",
    pickWindow: "ウィンドウを選ぶと、共有前にここで画面を確認できます。",
    noWindows: "ゲームをウィンドウ表示で起動し、再読み込みしてください。",
    listFailed: "ウィンドウ一覧を取得できません。画面キャプチャの許可を確認してください。",
    opening: "選択したウィンドウの映像を確認しています…",
    trackEnded: "ゲーム画面の取得が終了しました。再開するには選び直してください。",
    paused: "映像が一時停止しました。同じウィンドウの復帰を待っています。",
    resumedPreview: "映像が復帰しました。共有前に画面を確認してください。",
    previewReady: "この画面とゲーム名をAIに共有します。AIが開いた画像は会話に含まれ、AIのオンラインサービスに送られます。通知や個人情報が映っていないか確認してください。",
    previewFailed: "映像を開けません。ゲームをウィンドウ表示またはボーダーレスにして再読み込みしてください。",
    live: "AIに「ゲーム一緒にやろ！」と話しかけてください。ウィンドウを閉じると共有は終了します。",
    ended: "画面共有が終了しました。", resumed: "同じウィンドウの映像が復帰しました。",
    windowGone: "選択したウィンドウが見つかりません。",
    gaveUp: "映像が復帰しないため共有を停止しました。再度選択してください。",
    retrying: ({reason, failures}) => `同じウィンドウで再試行中 (${reason} / ${failures})`,
    startFailed: "共有を開始できません。ローカル接続とアクセス権を確認してください。",
    titleReady: "プレビュー中はAIに共有されません。ゲーム名は自由に変更できます。",
    titleEmpty: "共有したいウィンドウを選んでください。",
    stopped: "共有を停止しました。", pickAnother: "ゲームを選び直してください。",

    registered: "スキル登録済み", configure: "AI連携を設定",
    missing: "未登録", missingAction: "スキルを登録",
    missingHint: "このPCのユーザー用フォルダにスキルへのリンクを作ります。登録だけで画面が共有されることはありません。",
    previous: "別のバージョンを使用中", previousAction: "このバージョンに切り替える",
    previousHint: "以前のAlwaysDuoへのリンクを、このアプリのスキルに切り替えます。旧版のファイルは残ります。",
    repair: "起動ファイルの更新が必要です", repairAction: "スキルを修復",
    repairHint: "このアプリの場所に合わせて、AIが使う起動ファイルを更新します。",
    ready: "見守りスキルを登録済み", readyAction: "登録を解除",
    readyHint: "共有を開始してから、AIに「ゲーム一緒にやろ！」と話しかけてください。認識されない場合は、新しい会話でお試しください。",
    conflict: "別の登録があります",
    conflictHint: "同じ名前のフォルダか別のリンクがあります。既存の登録は変更していません。登録先を確認してください。",
    incomplete: "ファイルが不足しています", incompleteHint: "アプリのZIPをフォルダごと展開し、もう一度お試しください。",
    error: "登録状態を確認できません", errorHint: "アプリとユーザーフォルダの書き込み権限を確認してください。",
    confirmRemove: "このPCのスキルへのリンクを解除します。ゲームやアプリのファイルは残ります。",
    confirmRemoveAction: "解除を確定",
  },
  en: {
    switchLanguage: "日本語",
    connection: "AI connection", firstSetup: "First setup", previewTitle: "Preview",
    welcome: "Play together with your AI",
    welcomeBody: "Your AI can watch your game and talk with you while you play.\nFirst, register the skill your AI will use on this PC.",
    checking: "Checking the registration…", later: "Set up later",
    shareTitle: "Share your game", windowLabel: "Window to share", reload: "Reload windows",
    gameName: "Game name for the AI", gameNameHint: "Filled in from the window title",
    watchSettings: "Watch settings", details: "Details", speed: "Speed", balanced: "Balanced", quality: "Quality",
    context: "Add the last 5 seconds", pickAgain: "Choose again",
    onlyWindow: "Only the window you choose", noAudio: "No audio", aiOnly: "Shared only with your AI", close: "Close",
    detailsTitle: "Watch details",
    detailsBody: "Changes apply right away. How fast the AI reacts also depends on the conversation and on how long it takes to read the picture.",
    longEdge: "Longest side of the picture", frameRate: "Capture frame rate", interval: "Suggested interval for the AI", intervalRange: "1–30 s",
    contextBody: "With the last 5 seconds on, up to 3 earlier moments are placed above the current picture. History for replays stays in memory for up to 15 seconds.",
    defaults: "Reset to default", recheck: "Check again",

    phasePick: "Not shared", phaseLoading: "Getting ready", phasePreview: "Previewing", phaseLive: "Sharing",
    openPreview: "Open preview", startSharing: "Start sharing", stopSharing: "Stop sharing",
    choose: "Choose a game…",
    profile: ({custom, edge, fps, seconds}) => `${custom ? "Custom · " : ""}${edge} px · ${fps} fps · every ${seconds} s`,
    lastCapture: at => at ? "Last seen " + new Date(at).toLocaleTimeString("en-US", {hour12: false}) : "Waiting for the AI to look",
    measured: ms => "Interval " + (ms > 0 ? (ms / 1000).toFixed(2) + " s" : "not measured yet"),

    fpsFixed: "This source has a fixed frame rate, so extra frames are skipped after capture.",
    settingsFailed: "Could not apply the settings.",
    listing: "Looking for open windows…",
    pickAfterInstall: "The skill is registered. Now choose your game window.",
    pickWindow: "Choose a window to check it here before you share it.",
    noWindows: "Start your game in a window, then reload.",
    listFailed: "Could not list the windows. Check that screen recording is allowed.",
    opening: "Opening the window you chose…",
    trackEnded: "The game window is no longer available. Choose it again to continue.",
    paused: "The picture is paused. Waiting for the same window to come back.",
    resumedPreview: "The picture is back. Check it before you share.",
    previewReady: "This window and the game name will be shared with your AI. Pictures it opens become part of your conversation and are sent to its online service. Check that no notifications or personal details are visible.",
    previewFailed: "Could not open the picture. Switch the game to windowed or borderless mode, then reload.",
    live: "Say “Let’s play a game together!” to your AI. Closing this window stops sharing.",
    ended: "Sharing has ended.", resumed: "The picture from the same window is back.",
    windowGone: "The window you chose is gone.",
    gaveUp: "The picture did not come back, so sharing has stopped. Choose the window again.",
    retrying: ({reason, failures}) => `Trying the same window again (${reason} / ${failures})`,
    startFailed: "Could not start sharing. Check local connections and folder permissions.",
    titleReady: "Nothing is shared with the AI during the preview. You can edit the game name.",
    titleEmpty: "Choose the window you want to share.",
    stopped: "Sharing has stopped.", pickAnother: "Choose a game.",

    registered: "Skill registered", configure: "Connect your AI",
    missing: "Not registered", missingAction: "Register the skill",
    missingHint: "This creates a link to the skill in your user folder. Registering does not share your screen.",
    previous: "Another version is in use", previousAction: "Switch to this version",
    previousHint: "The link will point to the skill in this app instead of an earlier AlwaysDuo. The earlier files stay in place.",
    repair: "The launcher needs an update", repairAction: "Repair the skill",
    repairHint: "This updates the launcher your AI uses, to match where the app is now.",
    ready: "The skill is registered", readyAction: "Unregister",
    readyHint: "Start sharing, then say “Let’s play a game together!” to your AI. If it does not recognize the skill, try a new conversation.",
    conflict: "Something else is registered",
    conflictHint: "A folder or another link with the same name already exists. It was not changed. Please check that location.",
    incomplete: "Some files are missing", incompleteHint: "Extract the whole ZIP folder and try again.",
    error: "Could not check the registration", errorHint: "Check that the app can write to its own folder and your user folder.",
    confirmRemove: "This removes the link to the skill on this PC. Your game and the app files stay in place.",
    confirmRemoveAction: "Confirm",
  },
};

const shown = new Map();
let language = "en";

export function text(key, value) {
  const entry = strings[language][key];
  return typeof entry === "function" ? entry(value) : entry;
}

export function put(element, key, value) {
  shown.set(element, [key, value]);
  const next = text(key, value);
  if (element.textContent !== next) element.textContent = next;
}

export function setLanguage(next) {
  language = next === "ja" ? "ja" : "en";
  document.documentElement.lang = language;
  for (const [element, [key, value]] of shown) put(element, key, value);
  for (const element of document.querySelectorAll("[data-i18n-label]"))
    element.title = element.ariaLabel = text(element.dataset.i18nLabel);
  for (const element of document.querySelectorAll("[data-i18n-placeholder]"))
    element.placeholder = text(element.dataset.i18nPlaceholder);
  return language;
}

// The system language first, then whatever the player picked last time.
export function startLanguage(button) {
  for (const element of document.querySelectorAll("[data-i18n]")) shown.set(element, [element.dataset.i18n]);
  put(button, "switchLanguage");
  setLanguage(localStorage.getItem("language") ?? (navigator.language.startsWith("ja") ? "ja" : "en"));
  button.onclick = () => localStorage.setItem("language", setLanguage(language === "ja" ? "en" : "ja"));
}

export { strings };
