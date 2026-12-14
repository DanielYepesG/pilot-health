# Brief de producto: Pilot Health
Versión 1.0 · 9 de diciembre de 2026 · Autor: Daniel Yepes

## Problema
Un equipo de implementación en campo (3 ciudades, 2 países) está migrando de Excel y WhatsApp a Jira con un piloto de dos semanas. El líder necesita saber, dos veces por semana, si la herramienta se está adoptando y si el flujo mejora. Hoy eso exige cruzar a mano exportaciones de Jira, conteos de WhatsApp, encuestas y horas reportadas: toma horas y nadie lo hace con constancia.

## Usuario
**Líder del equipo** que conduce el piloto. Secundario: la persona de soporte de implementación, que prepara los datos para cada seguimiento.

## Resultado esperado
En menos de 5 minutos por seguimiento, el líder sube los archivos y ve el estado del piloto por métrica, por ciudad y por rol, con alertas cuando algo cruza un umbral y la tendencia entre seguimientos.

## Historias de usuario

**HU1. Cargar los datos del seguimiento**
Como líder del piloto, quiero subir el CSV que exporta Jira y los archivos complementarios, para no tener que cruzarlos a mano.
- Dado un CSV exportado de Jira (fechas en formato `10/Dec/26 8:30 AM`, columnas repetidas como `Labels`), cuando lo subo, entonces la app lo lee sin errores y muestra cuántas sesiones e informes encontró.
- Dado un archivo con filas problemáticas (sin hora, duplicadas), cuando lo subo, entonces la app las lista aparte con el motivo, sin romperse.

**HU2. Ver el cumplimiento de la tabulación en 24 horas**
Como líder, quiero ver qué porcentaje de sesiones se tabuló dentro de las 24 horas siguientes a la Hora realizada, para saber si el flujo mejora frente a la línea base del 84%.
- Dado que una sesión tiene Hora realizada y Hora tabulación, cuando la diferencia es de 24 horas o menos, entonces cuenta como cumplida.
- Dado que una sesión tiene la etiqueta `excepcion-conectividad`, entonces se muestra aparte y no cuenta como incumplimiento.
- Las sesiones canceladas y las duplicadas no entran en el cálculo.

**HU3. Ver devoluciones, reprogramaciones y cancelaciones**
Como líder, quiero ver cuántas sesiones pasaron por En corrección, Reprogramada o Cancelada y sus motivos, para entender si los cambios de agenda vuelven insostenible el mantenimiento.
- Dado un seguimiento, cuando abro la vista, entonces veo los conteos por ciudad y la lista de motivos más frecuentes.

**HU4. Ver la adopción por rol**
Como líder, quiero ver la encuesta SUS por rol, las horas de mantenimiento por rol y los mensajes de seguimiento por WhatsApp, para decidir si extiendo el piloto.
- Dado el archivo de respuestas SUS, cuando lo subo, entonces la app calcula el puntaje SUS (0 a 100) por persona y el promedio por rol, y marca en rojo los roles por debajo de 70.
- Dado el conteo de mensajes por semana, entonces la app muestra la tendencia frente a la línea base de 14 y la meta de 5 o 6.

**HU5. Comparar seguimientos y ver alertas**
Como líder, quiero comparar el seguimiento actual con el anterior y ver alertas, para llegar a la reunión de lunes o jueves con las decisiones claras.
- Dado que cargué al menos dos exportaciones de fechas distintas, cuando abro la comparación, entonces veo la variación de cada métrica.
- Dado que una métrica cruza su umbral (tabulación por debajo de 84%, SUS por debajo de 70, mensajes por encima de 6), entonces aparece una alerta en la parte superior.

## Métricas y fuentes
| Métrica | Fuente | Cálculo |
| --- | --- | --- |
| Tabulación en 24 h | Export de Jira | Sesiones con (Hora tabulación − Hora realizada) ≤ 24 h ÷ sesiones con ambas horas, sin canceladas, duplicadas ni excepciones |
| Sesiones registradas | Export de Jira | Sesiones por ciudad y estado; las etiquetadas `no-programada` se cuentan aparte |
| Devoluciones | Export de Jira | Sesiones en En corrección o con motivo de devolución, y tiempo de corrección cuando exista |
| Reprogramaciones y cancelaciones | Export de Jira | Conteo por ciudad y motivo |
| Tiempo de validación | Export de Jira | Hora validación − Hora tabulación, en horas (mediana) |
| Mensajes de seguimiento | whatsapp_seguimiento.csv | Mensajes por semana frente a línea base 14 y meta 5–6 |
| Usabilidad (SUS) | sus_respuestas.csv | Fórmula estándar SUS por persona; promedio por rol, día 7 y día 14 |
| Horas de mantenimiento | horas_mantenimiento.csv | Horas por rol y semana |

## Decisiones de diseño
1. **Las horas de cada cambio de estado se estampan con automatizaciones de Jira** en campos propios (Hora realizada, Hora tabulación, Hora validación), porque la exportación CSV de Jira no trae el historial de cambios de estado.
2. **La app corre solo en el navegador, sin servidor.** Los datos reales del piloto nunca salen del computador del líder; la demo pública usa solo datos ficticios.
3. **Zona horaria:** Jira exporta las fechas en la zona horaria del perfil de quien exporta. La app asume hora de Colombia y lo indica en pantalla (Chile va 2 horas adelante en diciembre).

## Decisiones v1.1
9 de diciembre de 2026 · Tomadas al revisar el plan de construcción.
1. **Ciudad:** se deduce del campo Parent con una tabla de configuración. `parse.js` trae solo las claves ficticias (IMP-7 Chile; IMP-1 e IMP-5 Medellín; IMP-4 Bogotá). Las claves reales van en `config.local.js`, que git ignora y que reemplaza la tabla ficticia; nunca se escriben en `parse.js`, porque el repositorio es público (actualizado el 13 de diciembre de 2026). Se ajustan el 14 de diciembre.
2. **Motivos:** "Motivo del cambio" es una lista desplegable fija con el catálogo de los datos ficticios. Con ese catálogo se clasifica devolución, reprogramación y cancelación; lo que no esté en el catálogo se muestra como "sin clasificar".
3. **Base de las 24 h:** Hora tabulación − Hora realizada (HU2 corregida).
4. **Realizadas sin tabular:** si llevan más de 24 h a la fecha del export, cuentan como incumplidas; si llevan menos, quedan fuera del cálculo como "pendientes en plazo". Dejarlas fuera inflaría el porcentaje.
5. **Sesiones devueltas** (En corrección o con motivo de devolución): se excluyen del porcentaje de 24 h y se muestran aparte, porque su Hora tabulación refleja la corrección y no la primera entrega. El tiempo de corrección queda fuera de la v1; para la v2 se agregarán en Jira "Hora primera tabulación" (solo se llena si está vacía) y "Hora corrección".
6. **Duplicadas:** se identifican solo por la etiqueta `duplicada`. Un aviso por coincidencia de Parent, sede y fecha-hora se agrega solo como advertencia, sin excluir nada, y es lo primero que se recorta.
7. **SUS:** la alerta usa el día más reciente cargado; la tabla muestra los dos días si existen.
8. **Hora de referencia del export:** la app propone una hora (ver la decisión 12; antes, el `Updated` más reciente del archivo), pero la muestra en un campo visible y editable. Si el export está desactualizado o se exportó tarde, el líder la corrige y las pendientes en plazo o vencidas se recalculan. No puede ser anterior al último Updated del archivo: si lo es, la app avisa y no recalcula.
9. **Mediana del tiempo de validación** (10 de diciembre de 2026): excluye las sesiones devueltas (estado En corrección o motivo de devolución), que se muestran aparte con su conteo, porque su Hora tabulación es la re-tabulación y acortaría el tiempo. Las excepciones de conectividad sí entran: retrasan la tabulación en campo, no la validación.
10. **Sesión devuelta con excepción de conectividad** (10 de diciembre de 2026): cuenta como devuelta en el flujo y como excepción en la tabulación en 24 h; la pantalla lo explica.
11. **Alertas de adopción** (11 de diciembre de 2026): la alerta de SUS va por rol con el día más reciente y, si el rol tiene una sola respuesta, dice "n = 1" junto al puntaje. La tabla muestra n por rol y el promedio general solo como contexto, sin alerta. En WhatsApp, las semanas que empiezan antes del inicio del piloto (10 de diciembre de 2026) se muestran como "Línea base" y no se comparan con la meta; la alerta usa la semana más reciente del piloto.
12. **Comparación entre exports** (11 de diciembre de 2026): la métrica principal compara acumulados del export actual (el más reciente) y el anterior. Una fila secundaria muestra las sesiones con Hora realizada entre las dos referencias ("X de Y en 24 h", con n), sin porcentaje si n < 15, sin alerta ni color. La hora de referencia propuesta es la fecha del nombre del archivo a las 9:00 a. m. (la hora de los seguimientos); si el nombre no trae fecha, o si hay un `Updated` posterior a las 9:00, se usa el último `Updated` y la app lo avisa. El campo editable cambia solo el export actual. Una nota aclara que las categorías pueden solaparse (una sesión puede ser devolución y excepción).

## Fuera del alcance (versión 1)
- Conexión directa con la API de Jira.
- Usuarios, inicio de sesión o almacenamiento en la nube.
- Predicción de carga (queda para el proyecto del planificador de capacidad).
- Cualquier dato real de clientes o participantes.

## Appetite
Una semana, de 8 a 10 horas en total. Si no cabe, se recorta alcance, no se alarga el tiempo. Orden de recorte: primero HU5 (comparación), después los gráficos de HU4.

## Cómo sabré que funcionó
- Con los datos ficticios, la app reproduce los cálculos que hago a mano en una hoja de cálculo.
- El lunes 14 de diciembre, con la primera exportación real, preparo el seguimiento en menos de 5 minutos.
- Puedo mostrarla en vivo en 2 minutos con datos ficticios.
