#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Built-in local JEVnovel 4 BF16 scoring service for Renge.

Uses ModernBERT whole-passage single-forward scoring (pure CPU 0-VRAM default).
Binds the HTTP server first and emits a JSON listening event on stdout so the
Node parent process knows the port immediately while downloading/loading runs
in the background.
"""
import argparse
import importlib
import json
import math
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Optional

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

REQUIRED_FILES = (
    "infer.py",
    "config.json",
    "model.safetensors",
    "tokenizer.json",
    "tokenizer_config.json",
)

STATE = {
    "predictor": None,
    "status": "loading",  # downloading | loading | ready | error
    "error": "",
    "last_score_error": "",
    "precision": "",
    "lock": threading.Lock(),
    "threshold": 0.073,
    "model_dir": "",
    "repo_id": "beileng/jev-novel-4-bf16",
    "device": "cpu",
    "cpu_threads": 6,
    "started": 0.0,
}
READY_EVENT = threading.Event()
_LAST_LOG_TIME = 0.0


def _log_score_error(exc: Exception) -> None:
    global _LAST_LOG_TIME
    msg = str(exc)
    STATE["last_score_error"] = msg
    now = time.time()
    if now - _LAST_LOG_TIME >= 5.0:
        _LAST_LOG_TIME = now
        print(f"[jev4] score error: {msg}", file=sys.stderr, flush=True)


def _missing_files(model_dir: Path):
    return [name for name in REQUIRED_FILES if not (model_dir / name).is_file()]


def _load_worker(
    model_dir: Path,
    device: str,
    cpu_threads: int,
    repo_id: str,
    auto_download: bool,
    calibrate: Optional[bool],
) -> None:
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
                print(f"[jev4] downloading {repo_id} -> {model_dir}", flush=True)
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
        predictor = infer.Predictor(
            model_dir=model_dir_str,
            device=device,
            cpu_threads=cpu_threads,
            calibrate=calibrate,
        )

        probe_rows = predictor.score_units(
            ["她推开门，走进了房间。"],
            threshold=STATE["threshold"],
        )
        if not probe_rows:
            raise RuntimeError("Warmup score_units returned empty result")
        probe_val = float(probe_rows[0].get("p_bad", math.nan))
        if not math.isfinite(probe_val):
            raise RuntimeError(f"Warmup score_units returned non-finite p_bad: {probe_val!r}")

        STATE["predictor"] = predictor
        STATE["precision"] = "bf16"
        STATE["status"] = "ready"
        print(
            f"[jev4] ready on {device} ({model_dir.name}, precision=bf16, threads={cpu_threads}, warmup_p_bad={probe_val:.4f})",
            flush=True,
        )
    except Exception as exc:  # noqa: BLE001
        STATE["status"] = "error"
        STATE["error"] = str(exc)
        print(f"[jev4] error: {exc}", file=sys.stderr, flush=True)
    finally:
        READY_EVENT.set()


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
                "last_score_error": STATE["last_score_error"],
                "precision": STATE["precision"],
                "model_id": Path(STATE["model_dir"]).name,
                "repo_id": STATE["repo_id"],
                "device": STATE["device"],
                "cpu_threads": STATE["cpu_threads"],
                "uptime_s": round(time.time() - STATE["started"], 1),
                "threshold": STATE["threshold"],
            })
        elif self.path == "/v1/models":
            self._send(200, {"data": [{"id": "jevnovel-4-bf16", "object": "model"}]})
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

        str_units = [str(u) for u in units]
        thr = STATE["threshold"]
        t0 = time.time()
        try:
            with STATE["lock"]:
                STATE["last_score_error"] = ""
                scored = STATE["predictor"].score_units(str_units, threshold=thr)
        except Exception as exc:  # noqa: BLE001
            _log_score_error(exc)
            self._send(500, {"error": str(exc)})
            return

        items = []
        for i, (text, row) in enumerate(zip(str_units, scored)):
            p_bad = row.get("p_bad") if isinstance(row, dict) else None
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
            try:
                p_val = float(p_bad)
            except (TypeError, ValueError):
                p_val = math.nan
            if not math.isfinite(p_val):
                items.append({
                    "i": i,
                    "t": text,
                    "p": {},
                    "bad": None,
                    "pick": "跳过",
                    "heat": None,
                })
                continue
            p = round(min(1.0, max(0.0, p_val)), 4)
            raw_candidate = row.get("p_bad_raw", p)
            try:
                raw_val = float(raw_candidate)
                p_raw = round(min(1.0, max(0.0, raw_val)), 4) if math.isfinite(raw_val) else p
            except (TypeError, ValueError):
                p_raw = p
            items.append({
                "i": i,
                "t": text,
                "p": {"可以保留": round(1.0 - p, 4), "需要修改": p},
                "bad": p,
                "bad_raw": p_raw,
                "pick": "需要修改" if p >= thr else "可以保留",
                "heat": p,
                "tiers": row.get("tiers", {}),
            })

        self._send(200, {
            "model_id": Path(STATE["model_dir"]).name,
            "sentences": items,
            "items": items,
            "seconds": round(time.time() - t0, 4),
            "decision_threshold": thr,
        })


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--cpu-threads", "--threads", dest="cpu_threads", type=int, default=6)
    parser.add_argument("--threshold", type=float, default=0.073)
    parser.add_argument("--repo-id", default="beileng/jev-novel-4-bf16")
    parser.add_argument("--no-calibrate", action="store_true")
    parser.add_argument("--no-auto-download", action="store_true")
    args = parser.parse_args()

    model_dir = Path(args.model_dir).resolve()
    cpu_threads = max(1, int(args.cpu_threads))
    calibrate = False if args.no_calibrate else None

    STATE["model_dir"] = str(model_dir)
    STATE["repo_id"] = args.repo_id
    STATE["device"] = args.device
    STATE["cpu_threads"] = cpu_threads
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
        args=(
            model_dir,
            args.device,
            cpu_threads,
            args.repo_id,
            not args.no_auto_download,
            calibrate,
        ),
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
