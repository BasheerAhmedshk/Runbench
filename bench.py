"""Run a repeatable local inference workload against Ollama or llama-server."""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import math
import os
import platform
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Callable

import httpx
import psutil

PROMPTS = (
    "A browser cannot resolve a hostname. Give two diagnostic steps.",
    "Explain why a laptop can slow down when memory is full.",
    "What does a default gateway do? Answer in two sentences.",
    "Explain how to check a printer queue to a new Windows user.",
    "Write a short ticket summary for an intermittent Wi-Fi issue.",
    "Explain the difference between an incident and a service request.",
)
DEFAULTS = {"ollama":"http://127.0.0.1:11434", "llama.cpp":"http://127.0.0.1:8080"}
CSV_FIELDS = ["configuration", "prompt", "trial", "tokens", "tps", "ttft_ms", "total_ms",
              "memory_bytes", "cpu_percent", "vram_bytes", "match", "output"]


def utc():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def client(engine):
    # Endpoints come from the operator, never from the HTTP request.
    key = "OLLAMA_URL" if engine == "ollama" else "LLAMA_URL"
    return httpx.Client(base_url=os.getenv(key, DEFAULTS[engine]), trust_env=False,
                        timeout=httpx.Timeout(240.0, connect=5))


def inventory(http, engine):
    res = http.get("/api/tags" if engine == "ollama" else "/v1/models")
    res.raise_for_status()
    if engine == "ollama":
        return {m["name"]:m for m in res.json()["models"]
                if not m.get("remote_host") and not m["name"].endswith((":cloud","-cloud"))}
    return {m["id"]:m for m in res.json()["data"]}


@contextmanager
def resources():
    """Observe this runner host. RSS of a remote model is never inferred."""
    stop = threading.Event()
    values = []
    def sample():
        while not stop.is_set():
            vm = psutil.virtual_memory()
            values.append(vm.total - vm.available)
            stop.wait(.05)
    psutil.cpu_percent()
    t = threading.Thread(target=sample, daemon=True)
    stats = {}
    t.start()
    try:
        yield stats
    finally:
        stop.set()
        t.join()
        vm = psutil.virtual_memory()
        stats.update(memory_bytes=max(values + [vm.total-vm.available]),
                     cpu_percent=psutil.cpu_percent())


def generate(http, engine, model, prompt, tokens, threads=None, context=2048):
    ollama = engine == "ollama"
    if ollama:
        opts = dict(temperature=0, seed=42, num_predict=tokens, num_ctx=context)
        if threads:
            opts["num_thread"] = threads
        body = dict(model=model, prompt=prompt, stream=True, options=opts)
    else:
        body = dict(prompt=prompt, n_predict=tokens, temperature=0, seed=42,
                    cache_prompt=False, stream=True)
    path = "/api/generate" if ollama else "/completion"
    output, first, last = [], None, None
    with resources() as metrics:
        start = time.perf_counter()
        with http.stream("POST",path,json=body) as response:
            response.raise_for_status()
            for line in response.iter_lines():
                if not line or line.startswith(":"):
                    continue
                payload = line.removeprefix("data:").strip()
                if payload == "[DONE]":
                    break
                item = json.loads(payload)
                if item.get("error"):
                    raise ValueError(str(item["error"])[:250])
                text = item.get("response","") if ollama else item.get("content","")
                if text or item.get("thinking"):
                    first = first or time.perf_counter()
                    output.append(text or "")
                if item.get("done" if ollama else "stop"):
                    last = item
                    break
        end = time.perf_counter()
    if not last or first is None:
        raise ValueError("Incomplete generation or no streamed token. Check the model and token limit.")
    if ollama:
        n, seconds = last.get("eval_count",0), last.get("eval_duration",0)/1e9
        metrics["load_ms"] = last.get("load_duration",0)/1e6
    else:
        timing = last.get("timings",{})
        n, seconds = timing.get("predicted_n",0), timing.get("predicted_ms",0)/1000
    if n < 1 or not seconds > 0 or not math.isfinite(seconds):
        raise ValueError("Runtime did not return usable decoding counters.")
    metrics.update(prompt=prompt, output="".join(output), tokens=n, tps=round(n/seconds,5),
                   ttft_ms=round((first-start)*1000,5), total_ms=round((end-start)*1000,5),
                   decode_ms=round(seconds*1000,5))
    return metrics


def benchmark(engine: str, models: list[str], repeats=2, tokens=64,
              threads=(None,), context=2048, progress: Callable=lambda *_: None):
    if engine not in DEFAULTS or not 1 <= repeats <= 10 or not 8 <= tokens <= 512:
        raise ValueError("Choose a supported runtime, 1–10 trials, and 8–512 tokens.")
    if not models or not threads or len(models)*len(threads)>8:
        raise ValueError("Choose between one and eight configurations.")
    if len(set(models)) != len(models) or len(set(threads)) != len(threads):
        raise ValueError("Remove duplicate models or thread counts.")
    if any(n is not None and not 1<=n<=256 for n in threads) or not 256<=context<=32768:
        raise ValueError("Invalid thread or context setting.")
    if engine=="llama.cpp" and (len(models)!=1 or tuple(threads)!=(None,)):
        raise ValueError("Use one llama-server model. Set threads and context at server startup.")
    data = dict(schema=1, source="Local runtime", engine=engine, model=", ".join(models),
                workload="6 fixed IT support prompts", created=utc(), repeats=repeats,
                memory="Peak host use", hardware=f"{platform.system()} / {platform.machine()} · "
                f"{psutil.cpu_count()} logical CPUs · {psutil.virtual_memory().total/2**30:.1f} GiB",
                configs=[])
    done, total = 0,len(PROMPTS)*repeats*len(models)*len(threads)
    with client(engine) as http:
        tags = inventory(http,engine)
        if not all(m in tags for m in models):
            raise ValueError("Selected model missing. Load a local model and refresh the inventory.")
        for model in models:
            for n in threads:
                name = model + (f" · {n} threads" if n else "")
                settings = dict(model=model)
                if engine=="ollama":
                    settings.update(threads=n or "auto",context=context,
                        quantization=tags[model].get("details",{}).get("quantization_level","unknown"),
                        digest=tags[model].get("digest","unknown"))
                else:
                    settings["runtime_options"]="configured on llama-server"
                settings.update(max_tokens=tokens, temperature=0, seed=42)
                runs = []
                progress(done,total,"Warming up "+name)
                generate(http,engine,model,"What is a CPU?",8,n,context)
                for trial in range(repeats):
                    for prompt in PROMPTS:
                        row = generate(http,engine,model,prompt,tokens,n,context)
                        if engine=="ollama":
                            try:
                                loaded = http.get("/api/ps", timeout=5).raise_for_status().json()["models"]
                                m = next((m for m in loaded if m.get("name")==model),{})
                                row["vram_bytes"]=m.get("size_vram")
                                row["model_bytes"]=m.get("size")
                            except (httpx.HTTPError, ValueError, KeyError):
                                pass
                        runs.append(dict(row,trial=trial+1))
                        done += 1
                        progress(done,total,name)
                data["configs"].append(dict(name=name,settings=settings,runs=runs))
    return data


def csv_safe(value):
    if isinstance(value,str) and value.lstrip().startswith(("=","+","-","@")):
        return "'"+value
    return value


def save(data, target):
    target = Path(target)
    target.parent.mkdir(parents=True,exist_ok=True)
    target.with_suffix(".json").write_text(json.dumps(data,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
    with target.with_suffix(".csv").open("w",newline="",encoding="utf-8") as f:
        writer=csv.writer(f)
        writer.writerow(CSV_FIELDS)
        for config in data["configs"]:
            for r in config["runs"]:
                writer.writerow([csv_safe(config["name"]),*[csv_safe(r.get(k)) for k in CSV_FIELDS[1:]]])


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--engine",choices=DEFAULTS,default="ollama")
    p.add_argument("--model",action="append",help="Exact installed model name. May be repeated for Ollama.")
    p.add_argument("--threads",type=int,action="append",help="Repeat for an Ollama thread sweep.")
    p.add_argument("--context",type=int,default=2048,help="Ollama context length")
    p.add_argument("--tokens",type=int,default=64)
    p.add_argument("--repeats",type=int,default=2)
    p.add_argument("--out",default="results/benchmark")
    p.add_argument("--list",action="store_true")
    args=p.parse_args()
    try:
        if args.list:
            with client(args.engine) as conn:
                print(*inventory(conn,args.engine),sep="\n")
        else:
            if not args.model:
                p.error("Select a model with --model. Use --list for names.")
            data=benchmark(args.engine,args.model,args.repeats,args.tokens,args.threads or (None,),
                           args.context,lambda d,t,n:print(f"{d}/{t}  {n}",flush=True))
            save(data,args.out)
            print("Wrote JSON and CSV to",args.out)
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        p.exit(1,f"Benchmark failed ({exc}). Check runtime availability and model names.\n")

