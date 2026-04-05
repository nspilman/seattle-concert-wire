FROM ubuntu:22.04

ENV DEBIAN_FRONTEND=noninteractive

# Install base tools
RUN apt-get update && apt-get install -y \
    wget \
    curl \
    gnupg \
    supervisor \
    apt-transport-https \
    software-properties-common \
    && rm -rf /var/lib/apt/lists/*

# Install Grafana OSS
RUN wget -q -O /usr/share/keyrings/grafana.key https://apt.grafana.com/gpg.key \
    && echo "deb [signed-by=/usr/share/keyrings/grafana.key] https://apt.grafana.com stable main" \
       > /etc/apt/sources.list.d/grafana.list \
    && apt-get update \
    && apt-get install -y grafana \
    && rm -rf /var/lib/apt/lists/*

# Install Prometheus
ARG PROMETHEUS_VERSION=2.51.2
RUN wget -q https://github.com/prometheus/prometheus/releases/download/v${PROMETHEUS_VERSION}/prometheus-${PROMETHEUS_VERSION}.linux-amd64.tar.gz \
    && tar xzf prometheus-${PROMETHEUS_VERSION}.linux-amd64.tar.gz \
    && mv prometheus-${PROMETHEUS_VERSION}.linux-amd64/prometheus /usr/local/bin/ \
    && mv prometheus-${PROMETHEUS_VERSION}.linux-amd64/promtool /usr/local/bin/ \
    && rm -rf prometheus-${PROMETHEUS_VERSION}.linux-amd64*

# Install Tempo
ARG TEMPO_VERSION=2.4.1
RUN wget -q https://github.com/grafana/tempo/releases/download/v${TEMPO_VERSION}/tempo_${TEMPO_VERSION}_linux_amd64.deb \
    && dpkg -i tempo_${TEMPO_VERSION}_linux_amd64.deb \
    && rm tempo_${TEMPO_VERSION}_linux_amd64.deb

# Install OTel Collector Contrib
ARG OTEL_VERSION=0.97.0
RUN wget -q https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v${OTEL_VERSION}/otelcol-contrib_${OTEL_VERSION}_linux_amd64.deb \
    && dpkg -i otelcol-contrib_${OTEL_VERSION}_linux_amd64.deb \
    && rm otelcol-contrib_${OTEL_VERSION}_linux_amd64.deb

# Create data directories
RUN mkdir -p /data/prometheus /data/tempo /data/grafana \
    && chown -R grafana:grafana /data/grafana

# Copy configuration files
COPY supervisord.conf /etc/supervisor/conf.d/supervisord.conf
COPY otel-collector.yml /etc/otelcol-contrib/config.yaml
COPY prometheus.yml /etc/prometheus/prometheus.yml
COPY tempo.yml /etc/tempo/tempo.yaml

# Copy Grafana provisioning
COPY grafana/provisioning/datasources/ /etc/grafana/provisioning/datasources/
COPY grafana/provisioning/dashboards/ /etc/grafana/provisioning/dashboards/

# Grafana config overrides
RUN sed -i 's|;data = /var/lib/grafana|data = /data/grafana|' /etc/grafana/grafana.ini \
    && sed -i 's|;http_port = 3000|http_port = 3000|' /etc/grafana/grafana.ini

# Expose ports: Grafana (3000), OTel Collector OTLP HTTP (4318)
EXPOSE 3000 4318

CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/conf.d/supervisord.conf"]
