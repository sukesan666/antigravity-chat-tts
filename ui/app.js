import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

const ENGINE_LABELS = {
  aivisspeech: "AivisSpeech",
  voicevox: "VOICEVOX",
  sharevox: "SHAREVOX",
  coeiroink: "COEIROINK",
  style_bert_vits2: "Style-Bert-VITS2",
  "edge-tts": "edge-tts",
};

const ENGINE_CONFIG_KEY = {
  aivisspeech: "aivisspeech",
  voicevox: "voicevox",
  sharevox: "sharevox",
  coeiroink: "coeiroink",
  style_bert_vits2: "style_bert_vits2",
  "edge-tts": "edge_tts",
};

let state = null;
let saveTimer = null;
let initializedDetails = false;

const app = new App({ name: "Chat TTS Settings", version: "1.2.0" }, {});
const $ = (id) => document.getElementById(id);

function setStatus(text, kind = "") {
  const el = $("status-msg");
  if (!el) return;
  el.textContent = text;
  el.className = kind ? `status-${kind}` : "";
}

function renderEngineList() {
  const list = $("engine-list");
  list.innerHTML = "";
  const order = state.config.engine_order || Object.keys(ENGINE_LABELS);

  order.forEach((key, idx) => {
    const engineInfo = state.engines?.[key] || {};
    const cfgKey = ENGINE_CONFIG_KEY[key] || key;
    const isEnabled = state.config[cfgKey]?.enabled !== false;
    const online = Boolean(engineInfo.running);

    const row = document.createElement("div");
    row.className = `engine-item${isEnabled ? "" : " disabled-row"}`;

    const left = document.createElement("div");
    left.className = "engine-left";

    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "engine-check";
    check.checked = isEnabled;
    check.title = `${ENGINE_LABELS[key] || key} を有効化`;
    check.addEventListener("change", (e) => {
      if (!state.config[cfgKey]) state.config[cfgKey] = {};
      state.config[cfgKey].enabled = e.target.checked;
      renderEngineList();
      scheduleSave(0);
    });

    const rank = document.createElement("span");
    rank.className = "rank";
    rank.textContent = String(idx + 1);

    const name = document.createElement("span");
    name.className = "engine-name";
    name.textContent = ENGINE_LABELS[key] || key;

    const badge = document.createElement("span");
    badge.className = `badge ${online ? "online" : "offline"}`;
    badge.textContent = key === "edge-tts" ? "利用可能" : online ? "起動中" : "未起動";

    left.append(check, rank, name, badge);

    const btns = document.createElement("div");
    btns.className = "btn-group";

    const up = document.createElement("button");
    up.className = "btn icon";
    up.textContent = "↑";
    up.disabled = idx === 0;
    up.onclick = () => moveEngine(idx, -1);

    const down = document.createElement("button");
    down.className = "btn icon";
    down.textContent = "↓";
    down.disabled = idx === order.length - 1;
    down.onclick = () => moveEngine(idx, 1);

    btns.append(up, down);
    row.append(left, btns);
    list.appendChild(row);
  });
}

function moveEngine(idx, delta) {
  const order = [...state.config.engine_order];
  const target = idx + delta;
  if (target < 0 || target >= order.length) return;
  [order[idx], order[target]] = [order[target], order[idx]];
  state.config.engine_order = order;
  renderEngineList();
  scheduleSave(0);
}

function renderPronunciationDict() {
  const dict = state.config.pronunciation_dict || {};
  const entries = Object.entries(dict);
  $("dict-count").textContent = `${entries.length}件`;

  const list = $("dict-list");
  list.innerHTML = "";
  if (entries.length === 0) {
    const empty = document.createElement("div");
    empty.className = "subtitle";
    empty.textContent = "登録されている置換ルールはありません";
    list.appendChild(empty);
    return;
  }

  for (const [src, dst] of entries) {
    const row = document.createElement("div");
    row.className = "dict-item";

    const pair = document.createElement("div");
    pair.className = "dict-pair";

    const s = document.createElement("span");
    s.className = "dict-src";
    s.textContent = src;

    const arrow = document.createElement("span");
    arrow.className = "dict-arrow";
    arrow.textContent = "→";

    const d = document.createElement("span");
    d.className = "dict-dst";
    d.textContent = dst;

    pair.append(s, arrow, d);

    const del = document.createElement("button");
    del.className = "btn icon danger";
    del.textContent = "削除";
    del.onclick = () => {
      delete state.config.pronunciation_dict[src];
      renderPronunciationDict();
      scheduleSave(0);
    };

    row.append(pair, del);
    list.appendChild(row);
  }
}

function populateVoicevoxCompat(prefix, engineKey, cfgSection) {
  const info = state.engines?.[engineKey] || { running: false, speakers: [] };
  const badge = $(`${prefix}-badge`);
  badge.className = `badge ${info.running ? "online" : "offline"}`;
  badge.textContent = info.running ? `起動中 (${info.speakers.length}話者)` : "未起動";

  if (!initializedDetails && info.running) {
    $(`${prefix}-details`).open = true;
  }

  const selectEl = $(`${prefix}-speaker-select`);
  const manualEl = $(`${prefix}-speaker-manual`);

  if (info.running && info.speakers.length > 0) {
    selectEl.classList.remove("hidden");
    manualEl.classList.add("hidden");
    selectEl.innerHTML = "";

    const autoOpt = document.createElement("option");
    autoOpt.value = "";
    autoOpt.textContent = "自動（最初の話者）";
    selectEl.appendChild(autoOpt);

    for (const sp of info.speakers) {
      const opt = document.createElement("option");
      opt.value = String(sp.id);
      opt.textContent = `${sp.label} [${sp.id}]`;
      selectEl.appendChild(opt);
    }

    selectEl.value =
      cfgSection.speaker === null || cfgSection.speaker === undefined
        ? ""
        : String(cfgSection.speaker);
  } else {
    selectEl.classList.add("hidden");
    manualEl.classList.remove("hidden");
    manualEl.value =
      cfgSection.speaker === null || cfgSection.speaker === undefined
        ? ""
        : String(cfgSection.speaker);
  }

  const speedEl = $(`${prefix}-speed`);
  const speedVal = $(`${prefix}-speed-val`);
  speedEl.value = String(cfgSection.speed_scale ?? 1.1);
  speedVal.textContent = `${Number(speedEl.value).toFixed(2)}x`;
  $(`${prefix}-url`).value = cfgSection.url || "";
}

function populateCoeiroink(cfgSection) {
  const info = state.engines?.coeiroink || { running: false, speakers: [] };
  const badge = $("co-badge");
  badge.className = `badge ${info.running ? "online" : "offline"}`;
  badge.textContent = info.running ? `起動中 (${info.speakers.length}話者)` : "未起動";

  if (!initializedDetails && info.running) {
    $("co-details").open = true;
  }

  const selectEl = $("co-speaker-select");
  const uuidManual = $("co-uuid-manual");
  const styleWrap = $("co-style-manual-wrap");
  const styleManual = $("co-style-manual");

  if (info.running && info.speakers.length > 0) {
    selectEl.classList.remove("hidden");
    uuidManual.classList.add("hidden");
    styleWrap.classList.add("hidden");
    selectEl.innerHTML = "";

    const autoOpt = document.createElement("option");
    autoOpt.value = "";
    autoOpt.textContent = "自動（最初の話者）";
    selectEl.appendChild(autoOpt);

    for (const sp of info.speakers) {
      const opt = document.createElement("option");
      opt.value = sp.value;
      opt.textContent = sp.label;
      selectEl.appendChild(opt);
    }

    selectEl.value = cfgSection.speaker_uuid
      ? `${cfgSection.speaker_uuid}:${cfgSection.style_id ?? 0}`
      : "";
  } else {
    selectEl.classList.add("hidden");
    uuidManual.classList.remove("hidden");
    styleWrap.classList.remove("hidden");
    uuidManual.value = cfgSection.speaker_uuid || "";
    styleManual.value = String(cfgSection.style_id ?? 0);
  }

  const speedEl = $("co-speed");
  speedEl.value = String(cfgSection.speed_scale ?? 1.1);
  $("co-speed-val").textContent = `${Number(speedEl.value).toFixed(2)}x`;
  $("co-url").value = cfgSection.url || "";
}

function populateSbv2SubControls(models, cfgSection) {
  const model = models.find((m) => m.model_id === Number(cfgSection.model_id)) || models[0];
  const spkSelect = $("sbv2-speaker-select");
  const styleSelect = $("sbv2-style-select");

  spkSelect.innerHTML = "";
  const speakers = model?.speakers?.length ? model.speakers : [{ id: 0, name: "Speaker 0" }];
  for (const sp of speakers) {
    const opt = document.createElement("option");
    opt.value = String(sp.id);
    opt.textContent = `${sp.name} [${sp.id}]`;
    spkSelect.appendChild(opt);
  }
  spkSelect.value = String(cfgSection.speaker_id ?? speakers[0].id);

  styleSelect.innerHTML = "";
  const styles = model?.styles?.length ? model.styles : ["Neutral"];
  for (const st of styles) {
    const opt = document.createElement("option");
    opt.value = st;
    opt.textContent = st;
    styleSelect.appendChild(opt);
  }
  styleSelect.value = styles.includes(cfgSection.style) ? cfgSection.style : styles[0];
}

function populateStyleBertVits2(cfgSection) {
  const info = state.engines?.style_bert_vits2 || { running: false, models: [] };
  const badge = $("sbv2-badge");
  badge.className = `badge ${info.running ? "online" : "offline"}`;
  badge.textContent = info.running ? `起動中 (${info.models.length}モデル)` : "未起動";

  if (!initializedDetails && info.running) {
    $("sbv2-details").open = true;
  }

  const modelSel = $("sbv2-model-select");
  const modelMan = $("sbv2-model-manual");
  const spkSel = $("sbv2-speaker-select");
  const spkMan = $("sbv2-speaker-manual");
  const styleSel = $("sbv2-style-select");
  const styleMan = $("sbv2-style-manual");

  if (info.running && info.models.length > 0) {
    modelSel.classList.remove("hidden");
    spkSel.classList.remove("hidden");
    styleSel.classList.remove("hidden");
    modelMan.classList.add("hidden");
    spkMan.classList.add("hidden");
    styleMan.classList.add("hidden");

    modelSel.innerHTML = "";
    for (const m of info.models) {
      const opt = document.createElement("option");
      opt.value = String(m.model_id);
      opt.textContent = m.label;
      modelSel.appendChild(opt);
    }
    modelSel.value = String(cfgSection.model_id ?? info.models[0].model_id);
    populateSbv2SubControls(info.models, cfgSection);
  } else {
    modelSel.classList.add("hidden");
    spkSel.classList.add("hidden");
    styleSel.classList.add("hidden");
    modelMan.classList.remove("hidden");
    spkMan.classList.remove("hidden");
    styleMan.classList.remove("hidden");

    modelMan.value = String(cfgSection.model_id ?? 0);
    spkMan.value = String(cfgSection.speaker_id ?? 0);
    styleMan.value = cfgSection.style || "Neutral";
  }

  const speedEl = $("sbv2-speed");
  speedEl.value = String(cfgSection.speed_scale ?? 1.0);
  $("sbv2-speed-val").textContent = `${Number(speedEl.value).toFixed(2)}x`;
  $("sbv2-url").value = cfgSection.url || "";
}

function renderLastSpoken(text) {
  const box = $("last-spoken-box");
  if (text) {
    box.classList.remove("hidden");
    box.textContent = `直前の読み上げ: ${text}`;
    box.title = text;
  } else {
    box.classList.add("hidden");
  }
}

function render() {
  if (!state?.config) return;
  const cfg = state.config;

  $("loading").classList.add("hidden");
  $("app").classList.remove("hidden");

  $("enabled").checked = Boolean(cfg.enabled);
  $("enabled-label").textContent = cfg.enabled ? "ON" : "OFF";

  const vol = Number(cfg.volume ?? 1.0);
  $("volume").value = String(vol);
  $("volume-val").textContent = `${Math.round(vol * 100)}%`;

  renderLastSpoken(state.lastSpoken || "");
  renderEngineList();
  renderPronunciationDict();

  $("skip-code").checked = Boolean(cfg.skip_code_blocks);
  $("max-chars").value = String(cfg.max_chars ?? 200);
  $("max-chars-val").textContent = Number(cfg.max_chars) === 0 ? "無制限" : `${cfg.max_chars}文字`;
  $("truncate-suffix").value = cfg.truncate_suffix ?? "";

  populateVoicevoxCompat("aivis", "aivisspeech", cfg.aivisspeech);
  populateVoicevoxCompat("vv", "voicevox", cfg.voicevox);
  populateVoicevoxCompat("sv", "sharevox", cfg.sharevox);
  populateCoeiroink(cfg.coeiroink);
  populateStyleBertVits2(cfg.style_bert_vits2);

  const edgeVoice = $("edge-voice");
  const voices = state.engines?.["edge-tts"]?.voices || [];
  edgeVoice.innerHTML = "";
  let found = false;
  for (const v of voices) {
    const opt = document.createElement("option");
    opt.value = v.id;
    opt.textContent = v.label;
    if (v.id === cfg.edge_tts.voice) found = true;
    edgeVoice.appendChild(opt);
  }
  if (!found && cfg.edge_tts.voice) {
    const opt = document.createElement("option");
    opt.value = cfg.edge_tts.voice;
    opt.textContent = cfg.edge_tts.voice;
    edgeVoice.appendChild(opt);
  }
  edgeVoice.value = cfg.edge_tts.voice || "ja-JP-NanamiNeural";
  $("edge-rate").value = cfg.edge_tts.rate || "+10%";

  initializedDetails = true;
}

function scheduleSave(delayMs = 250) {
  if (saveTimer) clearTimeout(saveTimer);
  setStatus("保存中...");
  saveTimer = setTimeout(async () => {
    try {
      const res = await app.callServerTool({
        name: "app_save_config",
        arguments: { config: state.config },
      });
      if (res?.structuredContent?.config) {
        state.config = res.structuredContent.config;
      }
      setStatus("保存しました", "saved");
    } catch (err) {
      setStatus(`保存エラー: ${err?.message || err}`, "error");
    }
  }, delayMs);
}

async function refreshState() {
  setStatus("エンジンを再検出中...");
  try {
    const res = await app.callServerTool({
      name: "app_get_state",
      arguments: {},
    });
    if (res?.structuredContent) {
      state = res.structuredContent;
      render();
      setStatus("最新の状態を反映しました", "saved");
    }
  } catch (err) {
    setStatus(`再検出エラー: ${err?.message || err}`, "error");
  }
}

function bindVoicevoxCompat(prefix, sectionKey) {
  $(`${prefix}-speaker-select`).addEventListener("change", (e) => {
    state.config[sectionKey].speaker = e.target.value === "" ? null : Number(e.target.value);
    scheduleSave(0);
  });
  $(`${prefix}-speaker-manual`).addEventListener("input", (e) => {
    state.config[sectionKey].speaker =
      e.target.value.trim() === "" ? null : Number(e.target.value);
    scheduleSave(300);
  });
  $(`${prefix}-speed`).addEventListener("input", (e) => {
    const v = Number(e.target.value);
    state.config[sectionKey].speed_scale = v;
    $(`${prefix}-speed-val`).textContent = `${v.toFixed(2)}x`;
    scheduleSave(200);
  });
  $(`${prefix}-url`).addEventListener("input", (e) => {
    state.config[sectionKey].url = e.target.value.trim();
    scheduleSave(400);
  });
}

function addDictEntry() {
  const srcInput = $("dict-src-input");
  const dstInput = $("dict-dst-input");
  const src = srcInput.value.trim();
  const dst = dstInput.value.trim();
  if (!src || !dst) return;
  if (!state.config.pronunciation_dict) state.config.pronunciation_dict = {};
  state.config.pronunciation_dict[src] = dst;
  srcInput.value = "";
  dstInput.value = "";
  renderPronunciationDict();
  scheduleSave(0);
}

function bindEvents() {
  $("enabled").addEventListener("change", (e) => {
    state.config.enabled = e.target.checked;
    $("enabled-label").textContent = state.config.enabled ? "ON" : "OFF";
    scheduleSave(0);
  });

  $("volume").addEventListener("input", (e) => {
    const v = Number(e.target.value);
    state.config.volume = v;
    $("volume-val").textContent = `${Math.round(v * 100)}%`;
    scheduleSave(200);
  });

  $("refresh-btn").addEventListener("click", refreshState);

  $("skip-code").addEventListener("change", (e) => {
    state.config.skip_code_blocks = e.target.checked;
    scheduleSave(0);
  });

  $("max-chars").addEventListener("input", (e) => {
    const val = Number(e.target.value);
    state.config.max_chars = val;
    $("max-chars-val").textContent = val === 0 ? "無制限" : `${val}文字`;
    scheduleSave(250);
  });

  $("truncate-suffix").addEventListener("input", (e) => {
    state.config.truncate_suffix = e.target.value;
    scheduleSave(300);
  });

  $("dict-add-btn").addEventListener("click", addDictEntry);
  $("dict-dst-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") addDictEntry();
  });

  bindVoicevoxCompat("aivis", "aivisspeech");
  bindVoicevoxCompat("vv", "voicevox");
  bindVoicevoxCompat("sv", "sharevox");

  // COEIROINK
  $("co-speaker-select").addEventListener("change", (e) => {
    const val = e.target.value;
    if (!val) {
      state.config.coeiroink.speaker_uuid = null;
      state.config.coeiroink.style_id = 0;
    } else {
      const idx = val.lastIndexOf(":");
      state.config.coeiroink.speaker_uuid = val.slice(0, idx);
      state.config.coeiroink.style_id = Number(val.slice(idx + 1)) || 0;
    }
    scheduleSave(0);
  });
  $("co-uuid-manual").addEventListener("input", (e) => {
    state.config.coeiroink.speaker_uuid = e.target.value.trim() || null;
    scheduleSave(300);
  });
  $("co-style-manual").addEventListener("input", (e) => {
    state.config.coeiroink.style_id = Number(e.target.value) || 0;
    scheduleSave(300);
  });
  $("co-speed").addEventListener("input", (e) => {
    const v = Number(e.target.value);
    state.config.coeiroink.speed_scale = v;
    $("co-speed-val").textContent = `${v.toFixed(2)}x`;
    scheduleSave(200);
  });
  $("co-url").addEventListener("input", (e) => {
    state.config.coeiroink.url = e.target.value.trim();
    scheduleSave(400);
  });

  // Style-Bert-VITS2
  $("sbv2-model-select").addEventListener("change", (e) => {
    state.config.style_bert_vits2.model_id = Number(e.target.value) || 0;
    const models = state.engines?.style_bert_vits2?.models || [];
    populateSbv2SubControls(models, state.config.style_bert_vits2);
    state.config.style_bert_vits2.speaker_id = Number($("sbv2-speaker-select").value) || 0;
    state.config.style_bert_vits2.style = $("sbv2-style-select").value || "Neutral";
    scheduleSave(0);
  });
  $("sbv2-model-manual").addEventListener("input", (e) => {
    state.config.style_bert_vits2.model_id = Number(e.target.value) || 0;
    scheduleSave(300);
  });
  $("sbv2-speaker-select").addEventListener("change", (e) => {
    state.config.style_bert_vits2.speaker_id = Number(e.target.value) || 0;
    scheduleSave(0);
  });
  $("sbv2-speaker-manual").addEventListener("input", (e) => {
    state.config.style_bert_vits2.speaker_id = Number(e.target.value) || 0;
    scheduleSave(300);
  });
  $("sbv2-style-select").addEventListener("change", (e) => {
    state.config.style_bert_vits2.style = e.target.value || "Neutral";
    scheduleSave(0);
  });
  $("sbv2-style-manual").addEventListener("input", (e) => {
    state.config.style_bert_vits2.style = e.target.value.trim() || "Neutral";
    scheduleSave(300);
  });
  $("sbv2-speed").addEventListener("input", (e) => {
    const v = Number(e.target.value);
    state.config.style_bert_vits2.speed_scale = v;
    $("sbv2-speed-val").textContent = `${v.toFixed(2)}x`;
    scheduleSave(200);
  });
  $("sbv2-url").addEventListener("input", (e) => {
    state.config.style_bert_vits2.url = e.target.value.trim();
    scheduleSave(400);
  });

  // edge-tts
  $("edge-voice").addEventListener("change", (e) => {
    state.config.edge_tts.voice = e.target.value;
    scheduleSave(0);
  });
  $("edge-rate").addEventListener("input", (e) => {
    state.config.edge_tts.rate = e.target.value.trim() || "+0%";
    scheduleSave(300);
  });

  // Playback buttons
  $("test-play-btn").addEventListener("click", async () => {
    setStatus("テスト再生中...");
    try {
      await app.callServerTool({
        name: "app_test_speak",
        arguments: { text: $("test-text").value },
      });
      setStatus("テスト再生を開始しました", "saved");
    } catch (err) {
      setStatus(`再生エラー: ${err?.message || err}`, "error");
    }
  });

  $("replay-btn").addEventListener("click", async () => {
    setStatus("直前の返答を再生中...");
    try {
      const res = await app.callServerTool({ name: "app_replay_last", arguments: {} });
      if (res?.structuredContent?.ok) {
        state.lastSpoken = res.structuredContent.lastSpoken;
        renderLastSpoken(state.lastSpoken);
        setStatus("直前の返答を再生しています", "saved");
      } else {
        setStatus("まだ直前の読み上げ履歴がありません");
      }
    } catch (err) {
      setStatus(`再再生エラー: ${err?.message || err}`, "error");
    }
  });

  $("test-stop-btn").addEventListener("click", async () => {
    try {
      await app.callServerTool({ name: "app_stop_speak", arguments: {} });
      setStatus("再生を停止しました");
    } catch (err) {
      setStatus(`停止エラー: ${err?.message || err}`, "error");
    }
  });
}

app.ontoolresult = (result) => {
  if (result?.structuredContent) {
    state = result.structuredContent;
    render();
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

bindEvents();

(async () => {
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

  if (!state) {
    await refreshState();
  }
})();
