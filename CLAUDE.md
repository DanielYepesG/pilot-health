# Pilot Health – instrucciones para Claude Code

## Qué es este proyecto
Una app web que lee exportaciones CSV de Jira y archivos complementarios de un piloto de implementación, y muestra métricas de adopción y flujo con alertas. El brief completo está en `01_Brief_Pilot_Health.md`: léelo antes de proponer cualquier cosa.

## Reglas
- La app corre 100% en el navegador: HTML, CSS y JavaScript sin servidor ni base de datos. Los archivos se procesan en memoria y nunca se envían a ningún lado.
- Sin dependencias pesadas. Se permiten, cargadas desde un CDN: una librería para leer CSV (por ejemplo, PapaParse) y una para gráficos (por ejemplo, Chart.js). Pregunta antes de agregar cualquier otra.
- Interfaz y textos en español. Código, nombres de variables y comentarios en inglés.
- Solo datos ficticios en el repositorio: los de `datos_ficticios/`. Nunca agregues datos reales ni rutas a archivos reales.
- Las fechas de Jira vienen como `10/Dec/26 8:30 AM`. Algunas filas traen solo la fecha, sin hora. Las columnas pueden repetirse (`Labels`). Maneja esos casos sin romper la app y repórtalos en pantalla.
- Los cálculos de métricas van en funciones puras, separadas de la interfaz, con pruebas simples que se puedan correr en el navegador o con Node.
- Trabaja en pasos pequeños: un cambio que funcione, un commit con un mensaje claro en español.
- Si algo del brief es ambiguo, pregunta antes de decidir.

## Definiciones de las métricas
Usa exactamente las del brief (sección "Métricas y fuentes"). En particular:
- Tabulación en 24 h: excluye canceladas, duplicadas (etiqueta `duplicada`) y excepciones (etiqueta `excepcion-conectividad`, que se muestran aparte).
- SUS: fórmula estándar. Ítems impares: respuesta − 1. Ítems pares: 5 − respuesta. Suma × 2,5.

## Estructura esperada
- `index.html`, `styles.css`, `app.js` (interfaz), `metrics.js` (cálculos), `parse.js` (lectura de archivos), `tests/` (pruebas), `datos_ficticios/`.
