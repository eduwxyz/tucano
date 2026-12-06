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

{{- define "tucano.serviceAccountName" -}}
{{- default (include "tucano.fullname" .) .Values.serviceAccount.name -}}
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

{{- /* OTEL_EXPORTER_OTLP_HEADERS ("k=v,k2=v2") as a JSON object, for the collector. */ -}}
{{- define "tucano.otelHeaders" -}}
{{- $out := dict -}}
{{- range splitList "," .Values.otel.headers -}}
{{- $kv := splitList "=" (trim .) -}}
{{- if eq (len $kv) 2 -}}
{{- $_ := set $out (index $kv 0) (index $kv 1) -}}
{{- end -}}
{{- end -}}
{{- toJson $out -}}
{{- end -}}
