#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Built-in local jevnovel 0.8B scoring service for Renge.

Adapted from aikexue170/rewrite/tools/serve_jev.py.
Binds the HTTP server first and emits a JSON listening event on stdout so the
Node parent process knows the port immediately while downloading/loading runs
in the background.
"""
import argparse
import importlib
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

REQUIRED_FILES = (
    "infer.py",
    "config.json",
    "inference_config.json",
    "model.safetensors",
    "head.safetensors",
    "tokenizer.json",
)

STATE = {
    "predictor": None,
    "status": "loading",  # downloading | loading | ready | error
    "error": "",
    "lock": threading.Lock(),
    "max_chars": 300,
    "threshold": 0.08,
    "model_dir": "",
    "repo_id": "beileng/jev-novel-3-0.8b-fp8",
    "device": "cuda:0",
    "started": 0.0,
}
READY_EVENT = threading.Event()


def _missing_files(model_dir: Path):
    return [name for name in REQUIRED_FILES if not (model_dir / name).is_file()]


def _load_worker(model_dir: Path, device: str, repo_id: str, auto_download: bool) -> None:
    try:
        missing = _missing_files(model_dir)
        if missing:
            if not auto_download:
                raise FileNotFoundError(
                    f"Missing model files in {model_dir}: {', '.join(missing)}"
                )
            STATE["status"] = "downloading"
            STATE["error"] = ""
            # Ensure HF_HUB_OFFLINE is not blocking snapshot_download before importing infer.py.
            prev_offline = os.environ.get("HF_HUB_OFFLINE")
            if prev_offline == "1":
                os.environ.pop("HF_HUB_OFFLINE", None)
            try:
                from huggingface_hub import snapshot_download

                model_dir.mkdir(parents=True, exist_ok=True)
                print(f"[jev] downloading {repo_id} -> {model_dir}", flush=True)
                snapshot_download(
                    repo_id=repo_id,
                    local_dir=str(model_dir),
                )
            finally:
                if prev_offline is not None:
                    os.environ["HF_HUB_OFFLINE"] = prev_offline

            missing = _missing_files(model_dir)
            if missing:
                raise FileNotFoundError(
                    f"Download incomplete in {model_dir}: {', '.join(missing)}"
                )

        STATE["status"] = "loading"
        STATE["error"] = ""
        model_dir_str = str(model_dir.resolve())
        if model_dir_str not in sys.path:
            sys.path.insert(0, model_dir_str)
        infer = importlib.import_module("infer")
        predictor = infer.Predictor(model_dir=model_dir_str, device=device)
        STATE["predictor"] = predictor
        STATE["status"] = "ready"
        print(f"[jev] ready on {device} ({model_dir.name})", flush=True)
    except Exception as exc:  # noqa: BLE001
        STATE["status"] = "error"
        STATE["error"] = str(exc)
        print(f"[jev] error: {exc}", file=sys.stderr, flush=True)
    finally:
        READY_EVENT.set()


def _score_unit(text: str):
    predictor = STATE["predictor"]
    max_chars = STATE["max_chars"]
    if len(text) <= max_chars:
        try:
            return float(predictor.scan(text)["p_bad"])
        except Exception:  # noqa: BLE001
            return None
    values = []
    for i in range(0, len(text), max_chars):
        try:
            values.append(float(predictor.scan(text[i:i + max_chars])["p_bad"]))
        except Exception:  # noqa: BLE001
            continue
    return max(values) if values else None


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass

    def _send(self, code: int, obj: dict) -> None:
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if not length:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_GET(self):  # noqa: N802
        if self.path == "/health":
            self._send(200, {
                "ok": STATE["status"] == "ready" and STATE["predictor"] is not None,
                "status": STATE["status"],
                "error": STATE["error"],
                "model_id": Path(STATE["model_dir"]).name,
                "device": STATE["device"],
                "uptime_s": round(time.time() - STATE["started"], 1),
                "max_chars": STATE["max_chars"],
                "threshold": STATE["threshold"],
            })
        elif self.path == "/v1/models":
            self._send(200, {"data": [{"id": "jevnovel-3-0.8b", "object": "model"}]})
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self):  # noqa: N802
        if self.path not in ("/v1/score_units", "/v1/score"):
            self._send(404, {"error": "not found"})
            return
        if not READY_EVENT.is_set():
            READY_EVENT.wait(timeout=300)
        if STATE["predictor"] is None:
            self._send(503, {"error": STATE["error"] or "jev model not ready"})
            return
        try:
            body = self._read_json()
        except Exception as exc:  # noqa: BLE001
            self._send(400, {"error": f"bad json: {exc}"})
            return
        units = body.get("units") or body.get("sentences") or []
        if not isinstance(units, list) or not units:
            self._send(400, {"error": "units 不能为空（本服务只打分，不负责切句）"})
            return
        items = []
        t0 = time.time()
        with STATE["lock"]:
            for i, unit in enumerate(units):
                text = str(unit)
                p_bad = _score_unit(text)
                if p_bad is None:
                    items.append({
                        "i": i,
                        "t": text,
                        "p": {},
                        "bad": None,
                        "pick": "跳过",
                        "heat": None,
                    })
                    continue
                p = round(min(1.0, max(0.0, p_bad)), 4)
                items.append({
                    "i": i,
                    "t": text,
                    "p": {"可以保留": round(1.0 - p, 4), "需要修改": p},
                    "bad": p,
                    "pick": "需要修改" if p >= STATE["threshold"] else "可以保留",
                    "heat": p,
                })
        self._send(200, {
            "model_id": Path(STATE["model_dir"]).name,
            "sentences": items,
            "items": items,
            "seconds": round(time.time() - t0, 2),
            "decision_threshold": STATE["threshold"],
        })


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--device", default="cuda:0")
    parser.add_argument("--max-chars", type=int, default=300)
    parser.add_argument("--threshold", type=float, default=0.08)
    parser.add_argument("--repo-id", default="beileng/jev-novel-3-0.8b-fp8")
    parser.add_argument("--no-auto-download", action="store_true")
    args = parser.parse_args()

    model_dir = Path(args.model_dir).resolve()
    STATE["model_dir"] = str(model_dir)
    STATE["repo_id"] = args.repo_id
    STATE["device"] = args.device
    STATE["max_chars"] = max(32, int(args.max_chars))
    STATE["threshold"] = float(args.threshold)
    STATE["started"] = time.time()

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    actual_host, actual_port = server.server_address[:2]
    print(json.dumps({
        "event": "listening",
        "host": actual_host,
        "port": actual_port,
    }), flush=True)

    loader = threading.Thread(
        target=_load_worker,
        args=(model_dir, args.device, args.repo_id, not args.no_auto_download),
        daemon=True,
    )
    loader.start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
