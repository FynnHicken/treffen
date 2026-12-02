FROM python:3.11-slim

WORKDIR /app

COPY games/skribbol/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY games/skribbol/ ./

EXPOSE 8099
ENV PORT=8099

CMD ["uvicorn", "server.main:app", "--host", "0.0.0.0", "--port", "8099"]
