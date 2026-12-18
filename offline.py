"""Bundle the dashboard and in-browser inference into an offline HTML file."""
import argparse
import json
from pathlib import Path

WEB = Path(__file__).resolve().parent / "web"


def build(report_path, output_path):
    report = json.loads(Path(report_path).read_text(encoding="utf-8"))
    sample = json.dumps(report,separators=(",",":")).replace("<","\\u003c")
    src = (WEB/"index.html").read_text(encoding="utf-8")
    css = (WEB/"style.css").read_text(encoding="utf-8")
    src = src.replace('<link rel="stylesheet" href="style.css">',"<style>"+css+"</style>")
    worker = (WEB/"worker.js").read_text(encoding="utf-8").split("\n",1)[1]
    js = (WEB/"ui.js").read_text(encoding="utf-8")
    code = "\n".join((WEB/f).read_text(encoding="utf-8") for f in ["weights.js","engine.js"])+worker
    factory = "new Worker(URL.createObjectURL(new Blob(["+json.dumps(code)+"],{type:'text/javascript'})))"
    js = js.replace('new Worker("worker.js")',factory)
    src = src.replace('<script src="sample.js"></script>',"<script>window.exampleReport="+sample+";</script>")
    src = src.replace('<script src="ui.js"></script>',"<script>"+js+"</script>")
    Path(output_path).write_text(src,encoding="utf-8")


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("report")
    p.add_argument("output")
    args=p.parse_args()
    build(args.report,args.output)

