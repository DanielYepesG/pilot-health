# Día 2: primer prompt en plan mode

## Cómo hacerlo
1. Abre una terminal en la carpeta del proyecto y escribe `claude`.
2. Activa plan mode con **Shift + Tab** (hasta que diga "plan mode"). En ese modo Claude Code solo lee y propone: no escribe ni ejecuta nada.
3. Pega el prompt de abajo.
4. Revisa el plan con la lista de revisión. Pide cambios hasta que te convenza. Solo entonces sal de plan mode y dile que empiece por el paso 1.

## Prompt
```
Lee CLAUDE.md, 01_Brief_Pilot_Health.md y los archivos de datos_ficticios/. Quiero que propongas un plan de construcción para la versión 1 de Pilot Health, sin escribir código todavía.

El plan debe incluir:
1. Lo que entendiste del problema y del usuario, en 3 frases.
2. Los problemas que encontraste en los datos ficticios (formatos de fecha, columnas repetidas, filas sin hora, duplicadas, estados) y cómo los vas a manejar.
3. La arquitectura: archivos, qué hace cada uno y cómo fluyen los datos desde la carga hasta la pantalla.
4. Los pasos de construcción en orden, cada uno pequeño y verificable, empezando por leer el CSV y calcular la tabulación en 24 h. Para cada paso: qué historia de usuario cubre, cómo verifico que funciona y cuánto estimas que toma.
5. Qué recortarías primero si el appetite de 8 a 10 horas no alcanza.
6. Las preguntas que necesitas que te responda antes de empezar.

No escribas código ni crees archivos hasta que apruebe el plan.
```

## Lista de revisión del plan (antes de aprobar)
- ¿Entendió que el usuario es el líder del piloto y que los datos reales nunca salen del navegador?
- ¿Encontró los casos raros de los datos (fechas `10/Dec/26 8:30 AM`, filas sin hora, `Labels` repetido, duplicadas, canceladas, `excepcion-conectividad`)?
- ¿Los cálculos van separados de la interfaz y con pruebas?
- ¿El primer paso produce algo verificable en menos de una hora?
- ¿Respeta el appetite y propone qué recortar?
- ¿Agregó dependencias o funciones que no pedí? Si sí, pide que las quite.
- ¿Sus preguntas son razonables? Respóndelas por escrito: quedan como registro de tus decisiones de producto.

## Qué guardar para el portafolio
- Una captura del plan inicial y del plan aprobado, con lo que cambiaste y por qué.
- Ese contraste (lo que propuso la IA frente a lo que decidiste tú) es la mejor evidencia de tu proceso.
