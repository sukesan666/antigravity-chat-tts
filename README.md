# Antigravity Chat TTS

Google Antigravity のチャット返答を自動で読み上げる **Lifecycle Hook + MCP App 設定 GUI プラグイン** です（Windows 対応）。

返答が終わるたびに非同期で音声合成・再生するため、チャット操作をブロックせず、常駐プロセスも残りません。

## 主な機能

* **6種類の TTS エンジンに対応 & 自動フォールバック**
  * **AivisSpeech** (`http://127.0.0.1:10101`)
  * **VOICEVOX** (`http://127.0.0.1:50021`)
  * **SHAREVOX** (`http://127.0.0.1:50025`)
  * **COEIROINK (v2)** (`http://127.0.0.1:50032`)
  * **Style-Bert-VITS2** (`http://127.0.0.1:5000`)
  * **edge-tts**（ローカル TTS 未起動時のオンラインフォールバック）
* **Antigravity 内蔵の設定 GUI（MCP App）**
  * 自動読み上げ ON / OFF、音量調整（0〜150%）、テスト再生・停止・直前の返答の再再生
  * エンジンの起動状態チェック、個別 ON / OFF、優先順位の並び替え
  * 起動中のエンジンから話者・モデル・スタイル一覧を自動取得
  * 読み上げ辞書（置換ルール）の追加・削除
* **読み上げフィルタ**
  * コードブロック（`` ```...``` ``）・URL・長いファイルパス・Markdown 記号を自動除外
  * 長文は指定文字数（初期値 200 文字）以内の文の切れ目でカットして先頭のみ読み上げ
* **プラグイン一括管理**
  * フックと設定 GUI がひとつのプラグインにまとまっているため、Antigravity の Plugins 画面から ON / OFF するだけで一括制御できます。

## 動作環境

* **OS**: Windows 10 / 11（音声再生に標準の `winsound` / `winmm.dll` を使用）
* **Node.js**: 20 以上（MCP サーバーおよび UI ビルド用）
* **Python**: 3.10 以上（`Stop` フックおよび音声再生用）
* **edge-tts**（任意・フォールバック用）: `pip install edge-tts`

## インストール

Antigravity のグローバルプラグインフォルダにクローンしてビルドします。

```powershell
# 1. プラグインフォルダへクローン
git clone https://github.com/sukesan666/antigravity-chat-tts.git "$env:USERPROFILE\.gemini\config\plugins\chat-tts"

# 2. 依存関係のインストールと設定 UI のビルド
cd "$env:USERPROFILE\.gemini\config\plugins\chat-tts"
npm install
npm run build

# 3. （任意）edge-tts を使う場合
pip install edge-tts
```

Antigravity は `~/.gemini/config/plugins/` 配下のプラグインを自動で検出します。反映されない場合は Antigravity を再起動してください。

## 使い方

### 設定画面を開く
次のいずれかから **TTS Settings** 画面を開けます：

1. Antigravity 左サイドバーの **「TTS Settings」**
2. 右サイドペインの **「＋」メニュー → 「TTS Settings」**
3. チャットで「TTS設定を開いて」と指示

変更した設定は `~/.gemini/config/tts/config.json` に即座に自動保存されます。

### 仕組み
1. エージェントの返答が完了すると `hooks.json` の `Stop` フックが `scripts/hook.py` を実行します。
2. `scripts/hook.py` が会話ログ（`transcriptPath`）から最新のアシスタント返答を抽出し、コードブロック除去・先頭切り出しを行って `scripts/speak.py` をバックグラウンド起動します。
3. `scripts/speak.py` が優先順位順に有効な TTS エンジンへ接続し、再生が終わると自動終了します。

## 設定ファイル（`~/.gemini/config/tts/config.json`）

GUI からすべての項目を編集できますが、JSON を直接編集することも可能です。

```json
{
  "enabled": true,
  "volume": 1.0,
  "engine_order": [
    "aivisspeech",
    "voicevox",
    "sharevox",
    "coeiroink",
    "style_bert_vits2",
    "edge-tts"
  ],
  "max_chars": 200,
  "skip_code_blocks": true,
  "truncate_suffix": "。以下、省略します。",
  "pronunciation_dict": {
    "Antigravity": "アンチグラビティ",
    "MCP": "エムシーピー",
    "README": "リードミー",
    "API": "エーピーアイ",
    "JSON": "ジェイソン",
    "GUI": "ジーユーアイ",
    "TTS": "ティーティーエス"
  }
}
```

## ライセンス

[MIT](LICENSE)
