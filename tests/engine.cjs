const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
require("../web/weights.js");
const {unpack, decode, runSuite} = require("../web/engine.js");
const example = require("../examples/cpu.json");
test("cached and uncached greedy decoding agree",()=>{
  const fp=unpack(32);
  for(const prompt of checkpoint.prompts){
    assert.equal(decode(fp,true,prompt).text,decode(fp,false,prompt).text);
  }
});
test("packed INT4 and INT8 projections retain the training answers",()=>{
  for(const bits of [4,8]){
    const m=unpack(bits);
    assert.ok(m.bytes<unpack(32).bytes);
    checkpoint.prompts.forEach((p,i)=>assert.equal(decode(m,true,p).text,checkpoint.targets[i]));
  }
});
test("real timings and report shape",()=>{
  const r=runSuite(1,"test");
  assert.equal(r.configs.length,4);
  for(const c of r.configs){
    assert.equal(c.runs.length,12);
    for(const s of c.runs)assert.ok(s.total_ms>=s.ttft_ms && s.tps>0 && s.tokens>1);
  }
});
test("embedded report matches the downloadable results",()=>{
  const context={window:{}};
  vm.runInNewContext(fs.readFileSync("web/sample.js","utf8"),context);
  assert.equal(JSON.stringify(context.window.exampleReport),JSON.stringify(example));
  assert.equal(example.configs.flatMap(c=>c.runs).length,240);
});
test("summary and chart use finite escaped data",()=>{
  const nodes={};
  const context={
    window:{exampleReport:example,addEventListener(){}},location:{hash:""},
    document:{documentElement:{dataset:{}},querySelectorAll:()=>[],addEventListener(){},
      getElementById:id=>nodes[id]??={clientWidth:650,clientHeight:249}},
    ResizeObserver:class{observe(){} disconnect(){}}
  };
  const check=code=>vm.runInNewContext(code,context);
  check(fs.readFileSync("web/ui.js","utf8"));
  check("plot()");
  assert.match(nodes.view.innerHTML,/19,808/);
  assert.ok(!/NaN|Infinity/.test(nodes.graph.innerHTML));
  assert.equal(check("median([1,4,2,3])"),2.5);
  assert.equal(check('esc("<script>")'),"&lt;script&gt;");
  assert.throws(()=>check("validate({schema:2})"));
  assert.equal(check("csv().split('\\r\\n').length"),241);
});
