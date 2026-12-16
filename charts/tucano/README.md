# tucano

Tucano on Kubernetes: the same container as the Tucano Pro servers, one per person
(`docs/server.md` in the app repository).

```bash
helm upgrade --install tucano charts/tucano -n tucano --create-namespace
helm test tucano -n tucano
```

## Why a StatefulSet and a single replica

The app is one Node process writing to one SQLite database on the volume, with sessions,
SSE streams and the harness processes alive in that pod's memory. Two replicas over the
same volume corrupt the database; two replicas over different volumes are two independent
Tucanos with no shared session. The StatefulSet gives a stable name
(`tucano-tucano-0`, used by `kubectl exec ... link`) and one PVC per pod.

So the chart has no HorizontalPodAutoscaler, and `replicaCount` above 1 fails the render
(whatever the volume's access mode: each replica would get a PVC of its own). `0` stops
the pod and keeps the volume; `helm test` then has nothing to test and renders no test pods.

## Ingress

Gateway API (`gateway.enabled`), which needs `gateway.parentRefs` (the Gateway to attach
to). Remember `config.TUCANO_URL` and `config.TUCANO_TRUST_PROXY: "1"`.

## Configuration

`serviceAccount.create: false` with no `serviceAccount.name` runs the pod as the
namespace's `default` ServiceAccount; either way the pod gets no API token unless
`serviceAccount.automount` is true.

`config` is the environment the server reads (`src/server/index.ts`). Theme, agent names,
harnesses, router and connections live in the database inside the volume, under Settings
in the app.

## Observability

The app does not serve `/metrics`: it **emits** traces over OTLP/HTTP (`docs/server.md`,
"Traces with OpenTelemetry"). This chart has no ServiceMonitor and no PodMonitor, because
there would be nothing to scrape.

```yaml
otel:
  endpoint: http://tempo.monitoring:4318   # OTLP backend; empty = no traces
  serviceName: tucano
```

With `otel.sidecar.enabled: true`, an OpenTelemetry Collector runs in the pod. The app then
sends to `http://127.0.0.1:4318` — the chart fills that env var for you — and the collector:

- forwards the traces to `otel.endpoint`, when set, with `otel.headers`. The headers then
  go only to the collector, from a Secret (`<release>-otel`), never to the app's container
  nor to the ConfigMap. `otel.headers` is percent-encoded, as `OTEL_EXPORTER_OTLP_HEADERS`
  (`authorization=Bearer%20key`): the chart decodes it for the collector, which takes
  headers as written. A value must decode to printable ASCII, or the render fails;
- derives RED metrics (`traces_span_metrics_*`) and serves them from the pod itself on
  `:8889/metrics`.

The connector delays publication by `metrics_flush_interval` (60 s by default), so the
endpoint answers empty right after boot. Without `otel.endpoint` the sidecar exports no
traces — it only produces the local metrics. The port is not on the Service (this chart
ships no monitor): read it with
`kubectl -n <ns> port-forward pod/<release>-0 8889:8889`, or point a scrape at the pod with
`podAnnotations` (`prometheus.io/scrape: "true"`, `prometheus.io/port: "8889"`).

## Tests

`helm test` runs two pods: `test-connection` (401 without the token, 302 with it) and
`test-objects` (StatefulSet ready, endpoints, ConfigMap, Secret, ServiceAccount, PVC Bound,
HTTPRoute accepted, otel ConfigMap and sidecar when `otel.sidecar.enabled`, and the
`-otel` Secret when the sidecar forwards with headers). `test-objects` uses a
namespace-scoped ServiceAccount/Role/RoleBinding created as test hooks; the Role can `get`
only the release's own objects, by name.

Helm 4 deletes the test pods but leaves those three RBAC objects behind (and recreates them
on every run, without conflict). To clean up: `kubectl -n <ns> delete
sa,role,rolebinding tucano-tucano-test`.

A failing test leaves its pod behind: read it with `kubectl -n <ns> logs <pod>` and delete
it before running again. The hooks use `hook-delete-policy: hook-succeeded` (not
`before-hook-creation`) because Helm 4 hangs waiting for the deletion of a hook that never
existed.
