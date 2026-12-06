import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = "ui://chat-tts/settings.html";
const APP_MIME = "text/html;profile=mcp-app";
const HTML_PATH = path.join(__dirname, "ui", "dist", "settings.html");

const TTS_DIR = path.join(os.homedir(), ".gemini", "config", "tts");
const CONFIG_PATH = path.join(TTS_DIR, "config.json");
const SPEAK_SCRIPT = path.join(__dirname, "scripts", "speak.py");
const LAST_SPOKEN_PATH = path.join(TTS_DIR, "last_spoken.txt");
const PID_PATH = path.join(TTS_DIR, "current.pid");

const ALL_ENGINES = [
  "aivisspeech",
  "voicevox",
  "sharevox",
  "coeiroink",
  "style_bert_vits2",
  "edge-tts",
];

const DEFAULT_CONFIG = {
  enabled: true,
  volume: 1.0,
  engine_order: [...ALL_ENGINES],
  max_chars: 200,
  skip_code_blocks: true,
  truncate_suffix: "。以下、省略します。",
  pronunciation_dict: {
    Antigravity: "アンチグラビティ",
    MCP: "エムシーピー",
    README: "リードミー",
    API: "エーピーアイ",
    JSON: "ジェイソン",
    GUI: "ジーユーアイ",
    TTS: "ティーティーエス",
  },
  aivisspeech: {
    enabled: true,
    url: "http://127.0.0.1:10101",
    speaker: null,
    speed_scale: 1.1,
  },
  voicevox: {
    enabled: true,
    url: "http://127.0.0.1:50021",
    speaker: 3,
    speed_scale: 1.1,
  },
  sharevox: {
    enabled: true,
    url: "http://127.0.0.1:50025",
    speaker: null,
    speed_scale: 1.1,
  },
  coeiroink: {
    enabled: true,
    url: "http://127.0.0.1:50032",
    speaker_uuid: null,
    style_id: 0,
    speed_scale: 1.1,
  },
  style_bert_vits2: {
    enabled: true,
    url: "http://127.0.0.1:5000",
    model_id: 0,
    speaker_id: 0,
    style: "Neutral",
    speed_scale: 1.0,
  },
  edge_tts: {
    enabled: true,
    voice: "ja-JP-NanamiNeural",
    rate: "+10%",
  },
};

function normalizeEngineOrder(order) {
  const list = Array.isArray(order) ? order.map(String) : [];
  const seen = new Set();
  const out = [];
  for (const e of list) {
    if (ALL_ENGINES.includes(e) && !seen.has(e)) {
      seen.add(e);
      out.push(e);
    }
  }
  for (const e of ALL_ENGINES) {
    if (!seen.has(e)) out.push(e);
  }
  return out;
}

function sanitizePronDict(dict, fallback) {
  if (!dict || typeof dict !== "object" || Array.isArray(dict)) {
    return { ...(fallback || {}) };
  }
  const out = {};
  for (const [k, v] of Object.entries(dict)) {
    const key = String(k).trim();
    const val = String(v ?? "").trim();
    if (key && val) out[key] = val;
  }
  return out;
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      volume: Number.isFinite(Number(parsed.volume))
        ? Math.max(0, Math.min(1.5, Number(parsed.volume)))
        : DEFAULT_CONFIG.volume,
      engine_order: normalizeEngineOrder(parsed.engine_order),
      pronunciation_dict:
        parsed.pronunciation_dict && typeof parsed.pronunciation_dict === "object"
          ? sanitizePronDict(parsed.pronunciation_dict, {})
          : { ...DEFAULT_CONFIG.pronunciation_dict },
      aivisspeech: { ...DEFAULT_CONFIG.aivisspeech, ...(parsed.aivisspeech || {}) },
      voicevox: { ...DEFAULT_CONFIG.voicevox, ...(parsed.voicevox || {}) },
      sharevox: { ...DEFAULT_CONFIG.sharevox, ...(parsed.sharevox || {}) },
      coeiroink: { ...DEFAULT_CONFIG.coeiroink, ...(parsed.coeiroink || {}) },
      style_bert_vits2: { ...DEFAULT_CONFIG.style_bert_vits2, ...(parsed.style_bert_vits2 || {}) },
      edge_tts: { ...DEFAULT_CONFIG.edge_tts, ...(parsed.edge_tts || {}) },
    };
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

function sanitizeVoicevoxSection(nextSec, curSec) {
  return {
    enabled: typeof nextSec?.enabled === "boolean" ? nextSec.enabled : curSec.enabled,
    url: String(nextSec?.url || curSec.url).trim(),
    speaker:
      nextSec?.speaker === null || nextSec?.speaker === ""
        ? null
        : Number.isFinite(Number(nextSec?.speaker))
          ? Number(nextSec.speaker)
          : curSec.speaker,
    speed_scale: Number.isFinite(Number(nextSec?.speed_scale))
      ? Math.max(0.5, Math.min(2.0, Number(nextSec.speed_scale)))
      : curSec.speed_scale,
  };
}

function saveConfig(next) {
  const current = loadConfig();
  const merged = {
    enabled: typeof next.enabled === "boolean" ? next.enabled : current.enabled,
    volume: Number.isFinite(Number(next.volume))
      ? Math.max(0, Math.min(1.5, Number(next.volume)))
      : current.volume,
    engine_order: normalizeEngineOrder(next.engine_order || current.engine_order),
    max_chars: Number.isFinite(Number(next.max_chars))
      ? Math.max(0, Math.min(5000, Math.round(Number(next.max_chars))))
      : current.max_chars,
    skip_code_blocks:
      typeof next.skip_code_blocks === "boolean"
        ? next.skip_code_blocks
        : current.skip_code_blocks,
    truncate_suffix:
      typeof next.truncate_suffix === "string"
        ? next.truncate_suffix
        : current.truncate_suffix,
    pronunciation_dict:
      next.pronunciation_dict !== undefined
        ? sanitizePronDict(next.pronunciation_dict, {})
        : current.pronunciation_dict,
    aivisspeech: sanitizeVoicevoxSection(next.aivisspeech, current.aivisspeech),
    voicevox: sanitizeVoicevoxSection(next.voicevox, current.voicevox),
    sharevox: sanitizeVoicevoxSection(next.sharevox, current.sharevox),
    coeiroink: {
      enabled:
        typeof next.coeiroink?.enabled === "boolean"
          ? next.coeiroink.enabled
          : current.coeiroink.enabled,
      url: String(next.coeiroink?.url || current.coeiroink.url).trim(),
      speaker_uuid:
        next.coeiroink?.speaker_uuid === null || next.coeiroink?.speaker_uuid === ""
          ? null
          : String(next.coeiroink?.speaker_uuid ?? current.coeiroink.speaker_uuid ?? "").trim() ||
            null,
      style_id: Number.isFinite(Number(next.coeiroink?.style_id))
        ? Math.max(0, Math.round(Number(next.coeiroink.style_id)))
        : current.coeiroink.style_id,
      speed_scale: Number.isFinite(Number(next.coeiroink?.speed_scale))
        ? Math.max(0.5, Math.min(2.0, Number(next.coeiroink.speed_scale)))
        : current.coeiroink.speed_scale,
    },
    style_bert_vits2: {
      enabled:
        typeof next.style_bert_vits2?.enabled === "boolean"
          ? next.style_bert_vits2.enabled
          : current.style_bert_vits2.enabled,
      url: String(next.style_bert_vits2?.url || current.style_bert_vits2.url).trim(),
      model_id: Number.isFinite(Number(next.style_bert_vits2?.model_id))
        ? Math.max(0, Math.round(Number(next.style_bert_vits2.model_id)))
        : current.style_bert_vits2.model_id,
      speaker_id: Number.isFinite(Number(next.style_bert_vits2?.speaker_id))
        ? Math.max(0, Math.round(Number(next.style_bert_vits2.speaker_id)))
        : current.style_bert_vits2.speaker_id,
      style: String(
        next.style_bert_vits2?.style || current.style_bert_vits2.style || "Neutral",
      ).trim(),
      speed_scale: Number.isFinite(Number(next.style_bert_vits2?.speed_scale))
        ? Math.max(0.5, Math.min(2.0, Number(next.style_bert_vits2.speed_scale)))
        : current.style_bert_vits2.speed_scale,
    },
    edge_tts: {
      enabled:
        typeof next.edge_tts?.enabled === "boolean"
          ? next.edge_tts.enabled
          : current.edge_tts.enabled,
      voice: String(next.edge_tts?.voice || current.edge_tts.voice).trim(),
      rate: String(next.edge_tts?.rate || current.edge_tts.rate).trim(),
    },
  };

  fs.mkdirSync(TTS_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(merged, null, 2) + "\n", "utf-8");
  return merged;
}

function readLastSpoken() {
  try {
    if (!fs.existsSync(LAST_SPOKEN_PATH)) return "";
    return fs.readFileSync(LAST_SPOKEN_PATH, "utf-8").trim();
  } catch {
    return "";
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function probeVoicevoxCompat(url) {
  const cleanUrl = String(url || "").replace(/\/+$/, "");
  if (!cleanUrl) return { running: false, speakers: [] };
  const data = await fetchJsonWithTimeout(`${cleanUrl}/speakers`);
  if (!Array.isArray(data)) return { running: false, speakers: [] };

  const speakers = [];
  for (const sp of data) {
    const baseName = sp.name || "Unknown";
    for (const st of sp.styles || []) {
      speakers.push({
        id: st.id,
        label: st.name ? `${baseName}（${st.name}）` : baseName,
      });
    }
  }
  return { running: true, speakers };
}

async function probeCoeiroink(url) {
  const cleanUrl = String(url || "").replace(/\/+$/, "");
  if (!cleanUrl) return { running: false, speakers: [] };
  const data = await fetchJsonWithTimeout(`${cleanUrl}/v1/speakers`);
  if (!Array.isArray(data)) return { running: false, speakers: [] };

  const speakers = [];
  for (const sp of data) {
    const baseName = sp.speakerName || "Unknown";
    const uuid = sp.speakerUuid;
    if (!uuid) continue;
    for (const st of sp.styles || []) {
      const styleId = st.styleId ?? 0;
      const styleName = st.styleName || "";
      speakers.push({
        value: `${uuid}:${styleId}`,
        speaker_uuid: uuid,
        style_id: styleId,
        label: styleName ? `${baseName}（${styleName}）` : baseName,
      });
    }
  }
  return { running: true, speakers };
}

async function probeStyleBertVits2(url) {
  const cleanUrl = String(url || "").replace(/\/+$/, "");
  if (!cleanUrl) return { running: false, models: [] };
  const data = await fetchJsonWithTimeout(`${cleanUrl}/models/info`);
  if (!data || typeof data !== "object") return { running: false, models: [] };

  const models = [];
  for (const [idStr, info] of Object.entries(data)) {
    const modelId = Number(idStr);
    if (!Number.isFinite(modelId) || !info || typeof info !== "object") continue;

    const id2spk = info.id2spk || {};
    const speakers = Object.entries(id2spk).map(([sid, name]) => ({
      id: Number(sid),
      name: String(name),
    }));
    const styles = Object.keys(info.style2id || { Neutral: 0 });
    const modelName = info.model_path
      ? path.basename(String(info.model_path))
      : speakers[0]?.name || `Model ${modelId}`;

    models.push({
      model_id: modelId,
      label: `[${modelId}] ${modelName}`,
      speakers,
      styles,
    });
  }
  return { running: true, models };
}

async function getFullState() {
  const config = loadConfig();
  const [aivisspeech, voicevox, sharevox, coeiroink, style_bert_vits2] = await Promise.all([
    probeVoicevoxCompat(config.aivisspeech.url),
    probeVoicevoxCompat(config.voicevox.url),
    probeVoicevoxCompat(config.sharevox.url),
    probeCoeiroink(config.coeiroink.url),
    probeStyleBertVits2(config.style_bert_vits2.url),
  ]);
  return {
    config,
    configPath: CONFIG_PATH,
    lastSpoken: readLastSpoken(),
    engines: {
      aivisspeech,
      voicevox,
      sharevox,
      coeiroink,
      style_bert_vits2,
      "edge-tts": {
        running: true,
        voices: [
          { id: "ja-JP-NanamiNeural", label: "Nanami（女性・標準）" },
          { id: "ja-JP-KeitaNeural", label: "Keita（男性・標準）" },
          { id: "en-US-AvaNeural", label: "Ava（英語・女性）" },
          { id: "en-US-AndrewNeural", label: "Andrew（英語・男性）" },
        ],
      },
    },
  };
}

function stopCurrentPlayback() {
  try {
    if (!fs.existsSync(PID_PATH)) return false;
    const pid = Number(fs.readFileSync(PID_PATH, "utf-8").trim());
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid);
      } catch {
        // Already exited
      }
    }
    try {
      fs.unlinkSync(PID_PATH);
    } catch {
      // Ignore
    }
    return true;
  } catch {
    return false;
  }
}

function triggerSpeak(text) {
  const safeText =
    String(text || "").trim() || "テストです。チャット読み上げの設定が正常に動作しています。";
  const tmpFile = path.join(os.tmpdir(), `agy_tts_test_${Date.now()}.txt`);
  fs.writeFileSync(tmpFile, safeText, "utf-8");

  const child = spawn("python", [SPEAK_SCRIPT, tmpFile], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  return safeText;
}

const server = new Server(
  { name: "chat-tts", version: "1.2.0" },
  { capabilities: { tools: {}, resources: {} } },
);

server.setRequestHandler(ListResourcesRequestSchema, async () => ({
  resources: [
    {
      uri: APP_URI,
      name: "Chat TTS Settings",
      description: "Interactive settings panel for Chat TTS auto read-aloud.",
      mimeType: APP_MIME,
      _meta: { ui: { prefersBorder: false } },
    },
  ],
}));

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  if (request.params.uri !== APP_URI) {
    throw new Error(`Unknown resource: ${request.params.uri}`);
  }
  const html = fs.readFileSync(HTML_PATH, "utf-8");
  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: html,
        _meta: { ui: { prefersBorder: false } },
      },
    ],
  };
});

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "open_tts_settings",
      title: "TTS Settings",
      description:
        "Open the Chat TTS settings UI to configure auto read-aloud (AivisSpeech, VOICEVOX, SHAREVOX, COEIROINK, Style-Bert-VITS2, edge-tts).",
      inputSchema: { type: "object", properties: {} },
      _meta: {
        ui: { resourceUri: APP_URI },
        "com.google.antigravity/ui": {
          entrypoints: [
            { type: "aux_pane", title: "TTS Settings" },
            { type: "global", title: "TTS Settings" },
          ],
        },
      },
    },
    {
      name: "app_get_state",
      title: "Get TTS state",
      description: "Fetch current TTS configuration, live engine status, and last spoken text.",
      inputSchema: { type: "object", properties: {} },
      _meta: { ui: { visibility: ["app"] } },
    },
    {
      name: "app_save_config",
      title: "Save TTS config",
      description: "Persist updated Chat TTS configuration to disk.",
      inputSchema: {
        type: "object",
        properties: { config: { type: "object" } },
        required: ["config"],
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    {
      name: "app_test_speak",
      title: "Test TTS playback",
      description: "Play a short sample phrase using the current TTS settings.",
      inputSchema: {
        type: "object",
        properties: { text: { type: "string" } },
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    {
      name: "app_replay_last",
      title: "Replay last reply",
      description: "Replay the most recently spoken chat reply.",
      inputSchema: { type: "object", properties: {} },
      _meta: { ui: { visibility: ["app"] } },
    },
    {
      name: "app_stop_speak",
      title: "Stop TTS playback",
      description: "Stop any currently playing TTS audio.",
      inputSchema: { type: "object", properties: {} },
      _meta: { ui: { visibility: ["app"] } },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;

  if (name === "open_tts_settings" || name === "app_get_state") {
    const state = await getFullState();
    const summary = `Chat TTS is ${state.config.enabled ? "enabled" : "disabled"} (volume: ${Math.round(state.config.volume * 100)}%, order: ${state.config.engine_order.join(" → ")}).`;
    return {
      content: [{ type: "text", text: summary }],
      structuredContent: state,
    };
  }

  if (name === "app_save_config") {
    const saved = saveConfig(args.config || {});
    return {
      content: [{ type: "text", text: "Saved Chat TTS configuration." }],
      structuredContent: { ok: true, config: saved },
    };
  }

  if (name === "app_test_speak") {
    const spoken = triggerSpeak(args.text);
    return {
      content: [{ type: "text", text: `Started test playback: ${spoken}` }],
      structuredContent: { ok: true, text: spoken },
    };
  }

  if (name === "app_replay_last") {
    const last = readLastSpoken();
    if (!last) {
      return {
        content: [{ type: "text", text: "No previous reply recorded yet." }],
        structuredContent: { ok: false, lastSpoken: "" },
      };
    }
    triggerSpeak(last);
    return {
      content: [{ type: "text", text: `Replaying last reply: ${last}` }],
      structuredContent: { ok: true, lastSpoken: last },
    };
  }

  if (name === "app_stop_speak") {
    const stopped = stopCurrentPlayback();
    return {
      content: [{ type: "text", text: stopped ? "Stopped playback." : "No active playback." }],
      structuredContent: { ok: true, stopped },
    };
  }

  throw new Error(`Unknown tool: ${name}`);
});

const transport = new StdioServerTransport();
await server.connect(transport);
