"""Train the optional offline lab's single-head causal decoder on original toy data.
Run from this directory with Python 3.11+ and NumPy 2.x. No model downloads.
"""
import base64
import json
import os
from pathlib import Path

os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["MKL_NUM_THREADS"] = "1"
import numpy as np

CASES = [
    ("wifi", "check the wireless adapter and confirm the correct network is selected before testing connectivity again"),
    ("dns", "compare a domain lookup with direct address connectivity and check the configured name server"),
    ("memory", "sort running applications by memory use and check whether usage grows during a repeatable task"),
    ("printer", "check the printer status and inspect queued documents before sending a new test page"),
    ("storage", "check free disk space and review large files with the user before removing any data"),
    ("audio", "test sound through the default device and check the application volume before trying headphones"),
    ("keyboard", "check the keyboard layout and test input in a second application to isolate the issue"),
    ("display", "check the selected video input and reconnect the display cable before testing another port"),
    ("login", "verify the account name and keyboard layout then follow the approved identity verification procedure"),
    ("browser", "test the page in a private window and check whether an extension changes the result"),
    ("battery", "check the charging cable and inspect battery health before comparing power use across applications"),
    ("updates", "record the update error code and check available storage before reviewing the installation log"),
]
D = 48
rng = np.random.default_rng(941)
prompts = ["suggest a first diagnostic step for " + issue for issue, _ in CASES]
texts = [f"{p} {a} ." for p, (_, a) in zip(prompts, CASES)]
vocab = sorted(set(" ".join(texts).split()))
N = len(vocab)
T = max(len(s.split()) for s in texts) - 1
ids = np.array([[vocab.index(w) for w in s.split()] + [0] * (T+1-len(s.split())) for s in texts])
x, y = ids[:, :-1], ids[:, 1:]
mask = np.array([[(6 <= j < len(s.split())-1) for j in range(T)] for s in texts])
B = len(texts)
shapes = dict(emb=(N,D), pos=(T,D), q=(D,D), k=(D,D), v=(D,D), up=(D,D*2), down=(D*2,D), head=(D,N))
weights = {k: rng.normal(0, .2 if k in ("pos","emb") else .11, s).astype("f") for k,s in shapes.items()}

def softmax(a):
    z = np.exp(a - a.max(-1, keepdims=True))
    return z/z.sum(-1, keepdims=True)

def transpose(a):
    return a.swapaxes(-1,-2)

def grad(a,b):
    return a.reshape(-1,a.shape[-1]).T @ b.reshape(-1,b.shape[-1])

def step(w):
    e = w["emb"][x] + w["pos"]
    q,k,v = (e @ w[name] for name in ("q","k","v"))
    scores = (q @ transpose(k)) / (D**.5)
    scores[:,np.triu_indices(T,1)[0],np.triu_indices(T,1)[1]] = -1e9
    att = softmax(scores)
    z = e + att @ v
    hidden = np.maximum(z @ w["up"], 0)
    h = z + hidden @ w["down"]
    probs = softmax(h @ w["head"])
    ix = (np.arange(B)[:,None],np.arange(T),y)
    loss = -np.log(probs[ix][mask]+1e-20).mean()
    probs[ix] -= 1
    dl = probs * (mask[:,:,None]/mask.sum()).astype("f")
    g = {"head":grad(h,dl)}
    dh = dl @ w["head"].T
    g["down"] = grad(hidden,dh)
    du = (dh @ w["down"].T)*(hidden > 0)
    g["up"] = grad(z,du)
    dz = dh + du @ w["up"].T
    da = dz @ transpose(v)
    ds = att*(da-(da*att).sum(-1,keepdims=True))/(D**.5)
    de = dz.copy()
    for name,d in zip(("q","k","v"), (ds@k,transpose(ds)@q,transpose(att)@dz)):
        g[name] = grad(e,d)
        de += d @ w[name].T
    g["pos"] = de.sum(0)
    g["emb"] = np.zeros_like(w["emb"])
    np.add.at(g["emb"],x,de)
    return loss,g

if __name__ == "__main__":
    m = {k:0 for k in weights}
    v = m.copy()
    for i in range(1,701):
        loss,g = step(weights)
        for k in weights:
            m[k] = .9*m[k] + .1*g[k]
            v[k] = .999*v[k] + .001*g[k]**2
            weights[k] -= .005 * (m[k]/(1-.9**i))/(np.sqrt(v[k]/(1-.999**i))+1e-8)
    print(f"{sum(w.size for w in weights.values())} parameters. Training loss {loss:.6f}")
    model = dict(d=D, words=vocab, prompts=prompts, targets=[a+" ." for _,a in CASES],
                 arrays={k: [*a.shape,base64.b64encode(a.astype("<f4").tobytes()).decode()] for k,a in weights.items()})
    Path("web/weights.js").write_text("globalThis.checkpoint="+json.dumps(model)+";\n",encoding="utf-8")

