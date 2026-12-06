"""Antigravity Stop hook: extracts the latest assistant reply and speaks it asynchronously."""

import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

TTS_DIR = Path.home() / ".gemini" / "config" / "tts"
CONFIG_PATH = TTS_DIR / "config.json"
SPEAK_SCRIPT = Path(__file__).resolve().parent / "speak.py"
LAST_SPOKEN_PATH = TTS_DIR / "last_spoken.txt"
LOG_PATH = TTS_DIR / "tts.log"


def log_error(msg: str) -> None:
    try:
        with LOG_PATH.open("a", encoding="utf-8") as f:
            f.write(f"[hook] {msg}\n")
    except Exception:
        pass


def load_config() -> dict:
    try:
        return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def extract_latest_reply(transcript_path: str) -> str:
    path = Path(transcript_path)
    if not path.is_file():
        return ""

    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    for line in reversed(lines):
        line = line.strip()
        if not line:
            continue
        try:
            entry = json.loads(line)
        except Exception:
            continue

        entry_type = entry.get("type", "")
        if entry_type == "USER_INPUT":
            break

        if entry_type == "PLANNER_RESPONSE":
            content = entry.get("content", "")
            if isinstance(content, str) and content.strip():
                return content.strip()

    return ""


def clean_for_tts(text: str, config: dict) -> str:
    skip_code = config.get("skip_code_blocks", True)
    max_chars = int(config.get("max_chars", 200))
    truncate_suffix = config.get("truncate_suffix", "")

    if skip_code:
        text = re.sub(r"```[\s\S]*?```", "", text)
        text = re.sub(r"```[\s\S]*$", "", text)

    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"(?:https?|file)://\S+", "", text)

    def _replace_inline_code(match: re.Match) -> str:
        inner = match.group(1).strip()
        if skip_code and (len(inner) > 25 or "\\" in inner or "/" in inner):
            return ""
        return inner

    text = re.sub(r"`([^`]+)`", _replace_inline_code, text)

    cleaned_lines = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if re.fullmatch(r"[-*_=\s|:]+", line):
            continue
        line = re.sub(r"^#{1,6}\s+", "", line)
        line = re.sub(r"^>+\s*", "", line)
        line = re.sub(r"^[-*+]\s+", "", line)
        line = re.sub(r"^\d+\.\s+", "", line)
        line = line.replace("|", " ")
        line = re.sub(r"[*_~]+", "", line)
        line = re.sub(r"\s+", " ", line).strip()
        if line:
            cleaned_lines.append(line)

    result = "。".join(
        line[:-1] if line.endswith("。") else line for line in cleaned_lines
    )
    result = re.sub(r"([。！？!?])\s*[。]+", r"\1", result)
    result = re.sub(r"\s+", " ", result).strip()

    if not result:
        return ""

    if max_chars > 0 and len(result) > max_chars:
        head = result[:max_chars]
        cut_pos = -1
        for sep in ("。", "！", "？", "!", "?"):
            pos = head.rfind(sep)
            if pos > cut_pos:
                cut_pos = pos
        if cut_pos >= int(max_chars * 0.35):
            result = head[: cut_pos + 1]
        else:
            result = head.rstrip("、,・ ")
        if truncate_suffix:
            if result.endswith(("。", "！", "？")) and truncate_suffix.startswith("。"):
                result = result + truncate_suffix[1:]
            else:
                result = result + truncate_suffix

    return result


def spawn_speaker(text: str) -> None:
    try:
        TTS_DIR.mkdir(parents=True, exist_ok=True)
        LAST_SPOKEN_PATH.write_text(text, encoding="utf-8")
    except Exception:
        pass

    fd, tmp_path = tempfile.mkstemp(prefix="agy_tts_", suffix=".txt")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)

    exe = Path(sys.executable)
    pythonw = exe.with_name("pythonw.exe")
    runner = str(pythonw if pythonw.is_file() else exe)

    creationflags = 0
    if sys.platform == "win32":
        creationflags = (
            getattr(subprocess, "CREATE_NO_WINDOW", 0)
            | getattr(subprocess, "DETACHED_PROCESS", 0)
            | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        )

    subprocess.Popen(
        [runner, str(SPEAK_SCRIPT), tmp_path],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        close_fds=True,
        creationflags=creationflags,
    )


def main() -> None:
    try:
        raw_stdin = sys.stdin.read()
        payload = json.loads(raw_stdin) if raw_stdin.strip() else {}

        config = load_config()
        if not config.get("enabled", True):
            return

        reason = payload.get("terminationReason", "")
        if reason in ("USER_CANCELED", "ERROR"):
            return

        transcript_path = payload.get("transcriptPath", "")
        if not transcript_path:
            return

        reply = extract_latest_reply(transcript_path)
        if not reply:
            return

        speech_text = clean_for_tts(reply, config)
        if speech_text:
            spawn_speaker(speech_text)
    except Exception as exc:
        log_error(f"Unexpected error: {exc!r}")
    finally:
        print(json.dumps({"decision": "allow"}))


if __name__ == "__main__":
    main()
