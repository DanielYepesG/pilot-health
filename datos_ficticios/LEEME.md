# Datos ficticios

Todo en esta carpeta es inventado: personas, sedes, enlaces y respuestas. Sirve para construir y probar Pilot Health antes de tener las exportaciones reales del piloto.

| Archivo | Qué simula |
| --- | --- |
| jira_export_2026-12-14.csv a jira_export_2026-12-24.csv | Exportaciones de Jira en cada seguimiento (lunes y jueves). Cada una muestra el estado de las tarjetas en ese momento. |
| whatsapp_seguimiento.csv | Mensajes de seguimiento por semana (línea base: 14) |
| sus_respuestas.csv | Encuesta SUS de 10 ítems, días 7 y 14, por persona y rol |
| horas_mantenimiento.csv | Horas semanales de mantenimiento de Jira por rol |

## Casos raros incluidos a propósito
- Fechas en el formato de Jira: `10/Dec/26 8:30 AM`.
- Dos sesiones con fecha sin hora (IMP-107 e IMP-118).
- La columna `Labels` aparece dos veces.
- Dos tarjetas duplicadas (etiqueta `duplicada`, estado Cancelada).
- Sesiones canceladas y reprogramadas, con su motivo.
- Sesiones devueltas a En corrección y vueltas a tabular.
- Sesiones con la etiqueta `excepcion-conectividad`.
- Sesiones creadas después de realizarse (etiqueta `no-programada`).
- Tabulaciones dentro y fuera de las 24 horas.
- Una sesión realizada que sigue sin tabular más de 24 horas en el export del 24 (IMP-150).
- Informes en distintos estados.

Los datos se generaron con `gen.py` (semilla fija), así que se pueden regenerar idénticos.
