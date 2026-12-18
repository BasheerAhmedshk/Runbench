# Runbench · Local LLM inference and performance optimization

Run a small transformer in your browser, compare inference settings, and inspect every generated response. The Python runner connects to Ollama or a single-model llama.cpp server on a laptop or a private VM. The two paths share a JSON report format.

![Measured DeskMini CPU benchmark](examples/summary.svg)

**What changed in this run?** On the same CPU, enabling the key/value cache raised median FP32 throughput from 5,350 to 19,808 tokens/s (3.70×). Packed INT4 used 39,400 bytes of weights and scales versus 114,048 for FP32 (65.5% less). Cached FP32 was the fastest observed configuration. The small differences among the three cached medians may be timing noise.

These measurements come from a 28,512-parameter teaching model running in Node.js. They describe this workload only. They cannot predict the performance of Qwen, Llama or a GPU deployment. The prompts also appear in training, so exact agreement is a regression check.

[Raw CSV](examples/cpu.csv) · [Importable JSON](examples/cpu.json) · [AWS template](infra/runbench.yaml)

## Start in a browser

Run these commands from the repository root with Python 3.11 or newer. DeskMini includes its weights and needs no additional packages.

If you are starting from GitHub, get a copy first.

```sh
git clone --branch main https://github.com/BasheerAhmedshk/Runbench.git
cd Runbench
```

Start the dashboard with this command.

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory web
```

Open [localhost](http://127.0.0.1:8000). Choose **Run benchmark**, select **DeskMini**, and start a trial. Explore **Compare** for a relative speed comparison, **Samples** for the original prompts and responses, and **Environment** for runtime settings. Use **Export** before leaving the page. Imported data stays in the current tab.

For a single file that works offline, run the following command and open the new HTML file.

```sh
python offline.py examples/cpu.json Runbench.html
```

## Benchmark an installed LLM

Choose one setup below. Only run one service on port 8000 at a time.

### Docker Compose

With Docker and Compose installed, the following commands build the Python app and start an Ollama container. The model download needs internet access and local storage. The example uses a small Qwen model so it can run on CPU.

```sh
docker compose up -d --build
docker compose exec ollama ollama pull qwen2.5:0.5b
```

Open [the local dashboard](http://127.0.0.1:8000) and choose **Run benchmark**, then **Ollama**. Select a model and try CPU thread counts of `1,2,4` if the host has enough cores. The benchmark uses a fixed set of six IT support prompts. Adjust context size and output length to fit your machine. Download CSV or JSON in the browser, or copy completed reports from the private volume.

```sh
docker compose cp dashboard:/results ./results
docker compose down
```

The Compose profile uses CPU inference. Use a native GPU-enabled Ollama or llama-server process with the Python setup below to benchmark acceleration. Pin the Ollama image to a reviewed digest for a controlled deployment.

### Native Python

Use an isolated environment. Activate it using the command for your shell.

```sh
python -m venv .venv
# macOS or Linux
source .venv/bin/activate
# Windows PowerShell instead
# .\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

Start [Ollama](https://ollama.com/) separately with a local model installed. For a command-line run, open a second terminal in this directory with the same environment active.

```sh
ollama pull qwen2.5:0.5b
python bench.py --list
python bench.py --model qwen2.5:0.5b --threads 1 --threads 2 --repeats 3 --tokens 64 --context 2048 --out results/qwen
python offline.py results/qwen.json results/qwen.html
```

To compare GGUF quantizations, install local builds of the same model with different quantizations and pass multiple `--model` arguments using their exact installed names. Review each model's digest and quantization in the configuration details. Keep the parameters, prompt set, and hardware constant. Thread counts are requests to the runtime. GPU scheduling or runtime defaults can affect them.

For [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/master/tools/server), start a single-model server with a local GGUF file and use the ID returned by `--list`. The example assigns an alias.

```sh
llama-server -m /path/to/model.gguf --alias test-model -c 2048 -t 4 --host 127.0.0.1 --port 8080
# In a second terminal
python bench.py --engine llama.cpp --list
python bench.py --engine llama.cpp --model test-model --repeats 3 --out results/gguf
```

Set context size, thread count, batch size and GPU offload on llama-server itself. Restart it for each variant and keep separate reports. The native completion endpoint receives raw text. Ollama can apply its own template. Use matching engines and tokenizers for fair comparisons. The dashboard compares configurations within a report.

## Measurement design

- **DeskMini** uses a single causal self-attention head, 48-dimensional learned embeddings, a residual feed-forward block and greedy next-token prediction. The cache stores previous keys and values. The uncached path recomputes those projections for the prefix. INT8 and INT4 store projection weights as packed integers with one scale per output column. Embeddings, positions and activations stay in floating point.
- **Workload** uses 16 warm-up generations per configuration followed by five trials of 12 prompts for the included report. Each timed sample aggregates eight generations to reduce timer noise. Configuration order rotates. The 240 samples represent 1,920 timed generations. The LLM runner warms each configuration once, then measures one request per sample in sequential order. Ollama may reuse prior prompt prefixes. The llama.cpp path disables prompt reuse.
- **Throughput** for DeskMini divides tokens after the first by their decoding time. Ollama uses `eval_count × 1e9 / eval_duration`. llama.cpp uses `predicted_n × 1000 / predicted_ms`. First-token time measures elapsed wall time until a token or first nonempty streamed fragment, including reasoning. Total response time ends when generation finishes. Cards and configuration rows show medians. The rates in the browser are sensitive to background tabs and timer resolution.
- **Memory** for DeskMini counts model weights, packed row padding and scales only. It excludes the KV cache, worker and temporary buffers. Python samples runner-host memory (total minus available) about every 50 ms and at the end of each request. This includes other processes and can miss short spikes. CPU percentage also reflects the host. For Ollama the JSON includes model and VRAM allocation when the runtime exposes them. These values are snapshots. They are not peak GPU utilization.
- **Output quality** is intentionally separate. Compare matched samples by prompt and trial, then review response content before adopting a faster setup. Different tokenizers, context templates and generated sequence lengths can affect comparisons.

The local dashboard serves one operator and tracks one active job. The CLI and API write reports to disk. If you close the dialog during a local job, it continues and saves the files. Closing the browser-only benchmark stops it. Keep the unauthenticated application and inference ports private. Only use trusted endpoints through the optional `OLLAMA_URL` and `LLAMA_URL` environment variables. A remote endpoint changes what the host counters represent. Reports include prompts, outputs and system metadata. Review them before sharing.

## Optional AWS deployment

[CloudFormation template](infra/runbench.yaml) provisions one CPU instance in an existing private subnet with a security group that accepts no inbound connections, an encrypted 40 GiB root disk and a Systems Manager role. It builds the app from a specified Git commit and runs the dashboard and Ollama in separate containers. The model download and installation happen at first boot.

AWS charges apply for compute, storage and networking. Review the IAM role and deployment before launching. You need an existing VPC and private subnet with DNS and outbound internet through NAT, AWS CLI access and the Session Manager plugin. From a reviewed commit with Runbench at the repository root, supply the VPC and subnet IDs in your shell environment.

```sh
aws cloudformation deploy --stack-name runbench-lab \
  --template-file infra/runbench.yaml --capabilities CAPABILITY_IAM \
  --parameter-overrides Network="$VPC_ID" PrivateSubnet="$SUBNET_ID" SourceCommit="$(git rev-parse HEAD)"
aws cloudformation describe-stacks --stack-name runbench-lab --query 'Stacks[0].Outputs'
```

Run the returned **Connect** command after boot. Keep it running and visit [localhost](http://127.0.0.1:8000). The stack can finish before the model is ready. If setup fails, inspect the instance's cloud-init output and container logs through Session Manager. Export reports before removing the stack. Deletion removes the instance and its local data.

```sh
aws cloudformation delete-stack --stack-name runbench-lab
aws cloudformation wait stack-delete-complete --stack-name runbench-lab
```

## Reproduce and test

The JavaScript engine has no package dependencies. Use Node.js 22+ for tests and measurement. Rebuilding the checkpoint is optional and requires NumPy 2.x. Training initializes from seed 941 and uses the original support examples in `train.py`. Numerical results can vary with the CPU and math libraries.

```sh
node measure.cjs results.json 5
node --test tests/engine.cjs
python -m unittest discover -s tests -v
# Optional retraining, replaces web/weights.js
python -m pip install numpy==2.3.5
python train.py
```

The included report was measured on Linux x64 with Node 24.24.0. Tests cover real DeskMini inference and quantization, the report format, rendering calculations, CSV handling, the FastAPI job lifecycle and simulated Ollama and llama.cpp streams. A live external LLM, Docker and AWS were not available for end-to-end testing during development.

### Runtime references

- [Ollama generation counters](https://docs.ollama.com/api/generate) and [loaded model metadata](https://docs.ollama.com/api/ps)
- [llama.cpp server completion and timing fields](https://github.com/ggml-org/llama.cpp/tree/master/tools/server)
- [AWS Session Manager port forwarding](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-sessions-start.html)

