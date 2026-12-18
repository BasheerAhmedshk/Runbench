"""Single-user, loopback dashboard with an optional local model runner."""
import os
import threading
from pathlib import Path
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

import bench

WEB = Path(__file__).resolve().parent/"web"
app = FastAPI(title="Runbench")
app.add_middleware(TrustedHostMiddleware,allowed_hosts=["localhost","127.0.0.1","[::1]","testserver"])
lock = threading.Lock()
state = {"status":"idle"}


class Job(BaseModel):
    engine: Literal["ollama","llama.cpp"]
    models: list[str] = Field(min_length=1,max_length=8)
    repeats: int = Field(ge=1,le=10,default=1)
    tokens: int = Field(ge=8,le=512,default=64)
    threads: list[int] = Field(default_factory=list,max_length=8)
    context: int = Field(ge=256,le=32768,default=2048)


@app.middleware("http")
async def guard(request: Request, call_next):
    if request.url.path.startswith("/api/") and request.headers.get("x-runbench")!="1":
        return JSONResponse({"detail":"Use the same-origin Runbench UI."},status_code=403)
    response=await call_next(request)
    response.headers["X-Frame-Options"]="DENY"
    response.headers["X-Content-Type-Options"]="nosniff"
    return response


@app.get("/")
def dashboard():
    src=(WEB/"index.html").read_text(encoding="utf-8")
    return HTMLResponse(src.replace('data-local="false"','data-local="true"'))


@app.get("/health")
def health():
    return {"ok":True}


@app.get("/api/models/{engine}")
def models(engine: Literal["ollama","llama.cpp"]):
    try:
        with bench.client(engine) as http:
            return list(bench.inventory(http,engine))
    except (httpx.HTTPError,ValueError,KeyError) as exc:
        raise HTTPException(503,"Cannot list models. Check the local runtime and refresh.") from exc


def work(job):
    def progress(done,total,label):
        with lock:
            state.update(done=done,total=total,label=label)
    try:
        report=bench.benchmark(job.engine,job.models,job.repeats,job.tokens,job.threads or (None,),
                               job.context,progress)
        folder=Path(os.environ.get("RESULTS_DIR","results"))
        bench.save(report,folder/("run-"+report["created"].split(".")[0].replace(":","")))
        with lock:
            state.update(status="complete",report=report)
    except Exception as exc:
        with lock:
            state.update(status="failed",error=str(exc)[:250] if isinstance(exc,ValueError)
                         else f"{type(exc).__name__}. Check runtime availability, model and output folder.")


@app.post("/api/run",status_code=202)
def start(job:Job):
    with lock:
        if state["status"]=="running":
            raise HTTPException(409,"A benchmark is already running.")
        state.clear()
        state.update(status="running",done=0,total=1,label="Starting")
    threading.Thread(target=work,args=(job,),daemon=True).start()
    return {"status":"running"}


@app.get("/api/status")
def status():
    with lock:
        return state.copy()


app.mount("/",StaticFiles(directory=WEB),name="static")

