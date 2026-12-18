import csv
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

import app
import bench
import offline


def runtime(request):
    path=request.url.path
    if path=="/api/tags":
        return httpx.Response(200,json={"models":[{"name":"test:local","details":{"quantization_level":"Q4_K_M"}},
                                                  {"name":"test:cloud"}]})
    if path=="/api/ps":
        return httpx.Response(200,json={"models":[{"name":"test:local","size_vram":1024}]})
    if path=="/v1/models":
        return httpx.Response(200,json={"data":[{"id":"model.gguf"}]})
    body=json.loads(request.content)
    assert body["stream"] and body["temperature" if path=="/completion" else "options"] is not None
    if path=="/api/generate":
        return httpx.Response(200,text='{"response":"two "}\n{"response":"words"}\n'
            '{"done":true,"eval_count":2,"eval_duration":500000000}\n')
    if path=="/completion":
        assert body["cache_prompt"] is False
        return httpx.Response(200,text='data: {"content":"hello","stop":false}\n\n'
            'data: {"stop":true,"timings":{"predicted_n":1,"predicted_ms":25}}\n\n')
    raise AssertionError(path)


def stub(_):
    return httpx.Client(transport=httpx.MockTransport(runtime),base_url="http://test")


class Runner(unittest.TestCase):
    @patch("bench.client",stub)
    def test_ollama_sweep(self):
        data=bench.benchmark("ollama",["test:local"],1,16,[1,2])
        self.assertEqual([len(c["runs"]) for c in data["configs"]],[6,6])
        row=data["configs"][0]["runs"][0]
        self.assertEqual((row["tps"],row["vram_bytes"],row["output"]),(4,1024,"two words"))
        self.assertGreaterEqual(row["total_ms"],row["ttft_ms"])
        self.assertGreater(row["memory_bytes"],0)
        self.assertEqual(data["configs"][0]["settings"]["quantization"],"Q4_K_M")

    @patch("bench.client",stub)
    def test_llama_cpp_stream(self):
        data=bench.benchmark("llama.cpp",["model.gguf"],1)
        self.assertEqual(data["configs"][0]["runs"][0]["tps"],40)

    def test_truncated_response(self):
        with httpx.Client(transport=httpx.MockTransport(lambda r:httpx.Response(200,text='{"response":"a"}')),
                          base_url="http://test") as conn:
            with self.assertRaisesRegex(ValueError,"Incomplete"):
                bench.generate(conn,"ollama","model","input",16)

    @patch("bench.client",stub)
    def test_invalid_configurations(self):
        for case in (dict(models=["test:cloud"]),dict(models=["test:local"],tokens=0),
                     dict(models=["test:local"],threads=[1,1]),dict(models=[])):
            with self.assertRaises(ValueError):
                bench.benchmark("ollama",**case)

    def test_csv_and_offline(self):
        with tempfile.TemporaryDirectory() as root:
            target=Path(root)/"example"
            data=json.loads(Path("examples/cpu.json").read_text(encoding="utf-8"))
            data["configs"][0]["runs"][0]["output"]="=1+1</script>"
            bench.save(data,target)
            with target.with_suffix(".csv").open(encoding="utf-8") as f:
                rows=list(csv.DictReader(f))
            self.assertEqual(len(rows),240)
            self.assertTrue(rows[0]["output"].startswith("'="))
            offline.build(target.with_suffix(".json"),target.with_suffix(".html"))
            page=target.with_suffix(".html").read_text(encoding="utf-8")
            self.assertNotIn("=1+1</script>",page)
            self.assertNotIn("<script src=",page)
            self.assertIn("new Worker(URL.createObjectURL",page)

    def test_api_guards(self):
        with TestClient(app.app) as api:
            self.assertEqual(api.get("/api/status").status_code,403)
            self.assertEqual(api.get("/",headers={"host":"untrusted.invalid"}).status_code,400)
            self.assertIn('data-local="true"',api.get("/").text)
            self.assertEqual(api.get("/health").json(),{"ok":True})
            self.assertEqual(api.get("/worker.js").status_code,200)
            self.assertEqual(api.post("/api/run",headers={"x-runbench":"1"},json={}).status_code,422)

    @patch("bench.client",stub)
    def test_job(self):
        with tempfile.TemporaryDirectory() as root, patch.dict(os.environ,RESULTS_DIR=root), TestClient(app.app) as api:
            api.headers["x-runbench"]="1"
            self.assertEqual(api.get("/api/models/ollama").json(),["test:local"])
            res=api.post("/api/run",json=dict(engine="ollama",models=["test:local"],repeats=1))
            self.assertEqual(res.status_code,202)
            for _ in range(150):
                state=api.get("/api/status").json()
                if state["status"]!="running":
                    break
                time.sleep(.02)
            self.assertEqual(state["status"],"complete",state.get("error"))
            self.assertEqual(state["done"],6)
            self.assertEqual(len(list(Path(root).glob("*.json"))),1)
            self.assertEqual(len(list(Path(root).glob("*.csv"))),1)


if __name__=="__main__":
    unittest.main()

