FROM python:3.12-slim
WORKDIR /opt/runbench
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && \
    useradd --uid 10001 --create-home runner && mkdir /results && chown runner /results
COPY bench.py app.py ./
COPY web/ ./web/
ENV RESULTS_DIR=/results PYTHONUNBUFFERED=1
USER runner
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=4s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health',timeout=2)"
CMD ["python","-m","uvicorn","app:app","--host","0.0.0.0","--port","8000"]
