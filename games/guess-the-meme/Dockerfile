FROM python:3.12-slim

WORKDIR /app
COPY packages/tabletop-server/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY games/guess-the-meme/server ./server
COPY games/guess-the-meme/static ./static

EXPOSE 8099
ENV HOST=0.0.0.0 PORT=8099
CMD ["python3", "server/main.py"]
