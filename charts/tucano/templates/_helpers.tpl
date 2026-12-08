{{- define "tucano.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "tucano.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name (include "tucano.name" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "tucano.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
app.kubernetes.io/name: {{ include "tucano.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "tucano.selectorLabels" -}}
app.kubernetes.io/name: {{ include "tucano.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "tucano.secretName" -}}
{{- default (include "tucano.fullname" .) .Values.auth.existingSecret -}}
{{- end -}}

{{- /* The chart's own ServiceAccount when it makes one; otherwise the one named, or the
namespace's "default". */ -}}
{{- define "tucano.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "tucano.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{- define "tucano.image" -}}
{{- printf "%s:%s" .Values.image.repository (.Values.image.tag | default .Chart.AppVersion) -}}
{{- end -}}

{{- /* Stable DNS for the StatefulSet; the ClusterIP service carries the traffic. */ -}}
{{- define "tucano.headlessName" -}}
{{- printf "%s-headless" (include "tucano.fullname" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "tucano.dataVolumeName" -}}
{{- dig "metadata" "name" "data" .Values.persistence -}}
{{- end -}}

{{- /* The image's HEALTHCHECK, port taken from the env so TUCANO_PORT stays the only source. */ -}}
{{- define "tucano.healthcheck" -}}
["node", "-e", "fetch('http://127.0.0.1:'+(process.env.TUCANO_PORT||7337)+'/').then(r=>process.exit(r.status===401?0:1),()=>process.exit(1))"]
{{- end -}}

{{- /* otel.headers ("k=v,k2=v2") as a JSON object. Each entry splits on its first "=" only,
so a value such as "Basic abc==" stays whole. */ -}}
{{- define "tucano.otelHeaders" -}}
{{- $out := dict -}}
{{- range splitList "," .Values.otel.headers -}}
{{- $kv := splitn "=" 2 (trim .) -}}
{{- $k := trim $kv._0 -}}
{{- if and $k (index $kv "_1") -}}
{{- $_ := set $out $k (trim $kv._1) -}}
{{- end -}}
{{- end -}}
{{- toJson $out -}}
{{- end -}}

{{- /* Whether the sidecar forwards with headers: they only go with a backend to send to. */ -}}
{{- define "tucano.otelSidecarHeaders" -}}
{{- if and .Values.otel.sidecar.enabled .Values.otel.endpoint (ne (include "tucano.otelHeaders" .) "{}") -}}
true
{{- end -}}
{{- end -}}

{{- /* What the pod restarts on for its token. A generated token is never hashed: it changes on
every render (randAlphaNum) and lookup sees nothing at install, so hashing it would roll the
pod on the first upgrade. The generated token is kept across upgrades by secret.yaml. */ -}}
{{- define "tucano.secretChecksum" -}}
{{- if .Values.auth.existingSecret -}}
{{- printf "existing:%s" .Values.auth.existingSecret | sha256sum -}}
{{- else if .Values.auth.token -}}
{{- printf "token:%s" .Values.auth.token | sha256sum -}}
{{- else -}}
{{- printf "generated:%s" (include "tucano.fullname" .) | sha256sum -}}
{{- end -}}
{{- end -}}
