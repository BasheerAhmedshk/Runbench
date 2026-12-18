const fs=require("node:fs");
const os=require("node:os");
require("./web/weights.js");
const {runSuite}=require("./web/engine.js");
const output=process.argv[2]||"results.json";
const repeats=Number(process.argv[3]||3);
if(!Number.isInteger(repeats)||repeats<1||repeats>20) throw Error("Repeats must be 1 to 20");
const median=a=>{a.sort((a,b)=>a-b); return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2};
const report=runSuite(repeats,"CPU benchmark");
report.hardware+=" · "+os.cpus().length+" logical CPUs";
fs.writeFileSync(output,JSON.stringify(report,null,2)+"\n");
console.table(report.configs.map(c=>({config:c.name,match:c.runs.filter(r=>r.match).length+"/"+c.runs.length,
  median_tps:median(c.runs.map(r=>r.tps)),bytes:c.settings.weight_bytes})));

