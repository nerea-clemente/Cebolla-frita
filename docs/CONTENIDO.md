# Formato del contenido

Todo se edita desde el panel → **Contenido** (JSON) y se guarda en la tabla `content` de Supabase. Nada de esto está en GitHub.

## Quiz · The WhatsApp Archives (`quiz`)
Lista ordenada (es el orden en el que se juega). Solo se juegan las de `"status": "verificada"`.

```json
{
  "id": "q03",
  "type": "history",            // who | history | finish | context
  "prompt": "En 2024 creamos un grupo paralelo. ¿Quién fue la encargada de crearlo?",
  "options": ["Laura", "Anita", "Fátima", "Cristina"],
  "answer": 2,                   // índice desde 0 → "Fátima"
  "context": "",                 // opcional: se enseña al revelar
  "date": "2024",                // opcional
  "status": "verificada"         // o "pendiente"
}
```
El banco actual tiene 10 preguntas (1 punto cada una, máximo 10, sin bonus por velocidad). En el reveal se muestran `context` (cita original y autora) y `date`.

**CSV** (separado por `;` o `,`): `id;tipo;pregunta;opcion_a;opcion_b;opcion_c;opcion_d;correcta;contexto;fecha;estado`
- `tipo`: quien | historia | frase | contexto
- `correcta`: A, B, C o D
- `estado`: verificada | pendiente

La respuesta correcta nunca llega a los móviles ni a la pantalla hasta que pulsas «Revelar respuesta».

## Friendship Wrapped (`wrapped`)
```json
{
  "verified": false,
  "period": "1 de enero – 5 de diciembre de 2026",
  "days": 339,
  "total_messages": 19112, "avg_per_day": 56,
  "audios": 440, "images": 882, "stickers": 806, "videos": 78,
  "messages_by_person": { "Laura": 5911, "...": 0 },
  "audios_by_person":   { "Nerea": 169, "...": 0 },
  "monthly": [1433, 2006, 2728, 2073, 1907, 1645, 1999, 1404, 1257, 1155, 1290, 215],
  "monthly_note": "Diciembre solo incluye los cinco primeros días.",
  "top_month": "Marzo",
  "top_day":  { "label": "6 de julio", "value": 253 },
  "top_hour": { "label": "17:00", "value": 1734 },
  "stickers_top": { "name": "Fátima", "value": 398 },
  "images_top":   { "name": "Laura", "value": 246 },
  "night":   { "name": "Nerea", "value": 43,  "label": "entre medianoche y las 05:00" },
  "morning": { "name": "Laura", "value": 515, "label": "entre las 05:00 y las 09:00" },
  "emojis": [ { "e": "😂", "n": 446 } ],
  "highlights": { "Andrea": ["Texto verificado opcional"] }
}
```
Las diapositivas se generan solas a partir de estos datos: si falta un dato, su diapositiva no aparece. Los destacados individuales usan solo estas cifras (y `highlights`, si añades frases verificadas). Solo datos del grupo principal; nada del grupo paralelo.

## Awards (`awards`) y Forecast (`forecast`)
`[{ "id": "a01", "title": "The Plot Twist Award", "description": "…" }]` · `[{ "id": "f01", "title": "¿Quién…?" }]`
El premio con id `a08` (o con «Lifetime» en el título) se revela siempre el último.

## Cápsula (`capsule`)
`[{ "id": "c1", "q": "¿Dónde crees que estarás dentro de un año?" }, { "id": "c5", "q": "Una predicción para cada una de tus amigas.", "per_friend": true }]`

## Notas (`notes`)
`{ "awards": "texto para presentar", "forecast": "…", "quiz": "…", "wrapped": "…", "capsule": "…", "finale": "…", "lobby": "…" }`
