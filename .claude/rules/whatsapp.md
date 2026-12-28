---
paths:
  - "src/app/*/whatsapp/**"
  - "src/app/*/settings/whatsapp/**"
  - "src/app/api/whatsapp/**"
  - "src/app/api/webhooks/**"
  - "src/components/whatsapp/**"
  - "src/components/whatsapp-bot/**"
  - "src/lib/whatsapp/**"
  - "src/lib/booking-links/**"
  - "src/lib/rental-quotes.ts"
  - "src/app/*/calendar/quote-*"
---

# WhatsApp y bot

- **Etiquetas de WhatsApp** (v175): el estado del chat lo mueven solo `applyAutoStatus` (reglas, siempre hacia adelante y sin pisar lo puesto a mano, salvo Confirmado por la reserva) y `setChatStatus` (a mano; con `null` recalcula desde los hechos, v179), en `src/lib/whatsapp/conversations.ts`. Tema y fuente son listas cerradas (`categories.ts`): la IA nunca crea etiquetas. Un lugar nuevo que mande un precio al cliente llama a `markQuotedIfPrice` (`send.ts`).
- **Métricas de WhatsApp:** solo salen de `getWhatsAppMetrics` (`src/lib/whatsapp/metrics-queries.ts`), con las definiciones de `METRIC_DEFINITIONS`. Una pantalla nueva no las vuelve a calcular por su cuenta (v153).
- **Precios y condiciones en textos para el cliente** (plantillas rápidas, políticas y ejemplos del bot): salen de `src/lib/whatsapp/template-values.ts` (variables `{{…}}`); no se escriben montos fijos ni se recalcula la tarifa por otro lado (v154). Al prompt del bot nunca le llega un `{{…}}` sin valor (`fillForModel`, v194).
