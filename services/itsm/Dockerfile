FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY pyproject.toml ./
RUN pip install --no-cache-dir .
COPY itsm ./itsm
COPY migrations ./migrations
RUN useradd --system --uid 10001 itsm
USER itsm
EXPOSE 8080
CMD ["sh", "-c", "uvicorn itsm.main:app --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers"]
