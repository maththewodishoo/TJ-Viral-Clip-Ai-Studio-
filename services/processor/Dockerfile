FROM python:3.11-slim

# FFmpeg + ffprobe are required by the pipeline. No GPU: Whisper runs on CPU.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py .

ENV WORK_DIR=/tmp/tjv \
    WHISPER_MODEL=base \
    MAX_DOWNLOAD_MB=512

EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
