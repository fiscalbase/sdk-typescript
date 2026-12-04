<p align="center">
  <a href="https://fiscalbase.io/api-facturacion-electronica-sri-ecuador?utm_source=sdk-typescript&amp;utm_medium=readme"><img src="https://assets.fiscalbase.io/packages/sdk-typescript/banner.svg" alt="Fiscalbase para TypeScript: del pedido a la factura autorizada" width="100%"></a>
</p>

# Fiscalbase para TypeScript

Consulta a un contribuyente por RUC o cédula desde tu servidor. Con el mismo SDK puedes emitir la factura del pedido, seguir la autorización del SRI y descargar el XML y el PDF.

[Consultar un contribuyente](#consulta-un-contribuyente-por-ruc-o-cédula) · [Emitir una factura](#emite-tu-primera-factura-en-sandbox) · [Referencia](https://docs.fiscalbase.io/reference) · [In English](#in-english)

## Instalación

Necesita Node.js 22.14 o posterior. Instálalo en el proyecto que hace las peticiones al servidor:

```bash
npm install fiscalbase
```

Guarda tu clave en la variable de entorno `FISCALBASE_API_KEY` del servidor. Los ejemplos usan [Sandbox](https://sandbox.fiscalbase.io/sign-up).

## Consulta un contribuyente por RUC o cédula

Completa la ficha del comprador antes de facturar. La consulta es de solo lectura: no crea un contacto ni emite un comprobante. Pruébala con el RUC ficticio de Sandbox:

```typescript
import { Fiscalbase } from 'fiscalbase';

const key = process.env.FISCALBASE_API_KEY;
if (!key?.startsWith('fb_sandbox_')) throw new Error('Usa una clave de Sandbox');
const fiscalbase = new Fiscalbase(key);

const { data, error } = await fiscalbase.taxpayers.lookup('1790012345001');
if (error) throw new Error(error.title);
console.log(data.name);                 // CLIENTE FISCALBASE S.A.
console.log(data.registration?.status); // ACTIVO
```

Con un **RUC**, `name` es la razón social y `registration` incluye régimen, estado y establecimientos. Con una **cédula**, `name` es el nombre del titular y `registration` puede ser `null` si no tiene RUC. Si el SRI no conoce la identificación, la API devuelve `404`. Las consultas al registro se guardan durante 24 horas; `stale: true` indica que el SRI no respondió y se devolvió una consulta anterior. [Campos y respuestas del endpoint](https://docs.fiscalbase.io/reference/catalog-and-contacts#consultar-un-ruc-o-una-cédula).

## Emite tu primera factura en Sandbox

```typescript
import { Fiscalbase, type CreateInvoice } from 'fiscalbase';

const key = process.env.FISCALBASE_API_KEY;
if (!key?.startsWith('fb_sandbox_')) throw new Error('Usa una clave de Sandbox');
const fiscalbase = new Fiscalbase(key);

const venta: CreateInvoice = {
  buyer: { identification_type: 'consumidor_final' },
  lines: [{
    description: 'Café', quantity: '1', unit_price: '1.00',
    taxes: [{ type: 'iva', rate: 'iva_15' }],
  }],
  payments: [{ method: 'sin_sistema_financiero' }],
};

const previa = await fiscalbase.invoices.preview(venta);
if (previa.error) throw new Error(previa.error.title);

const { data, error, response } = await fiscalbase.invoices.create(venta, {
  idempotencyKey: 'pedido-1041', // Conserva esta clave con el pedido.
  previewId: previa.data.preview_id,
});
if (error) console.error(response.status, error);
else console.log(data.id, data.status); // pending: aún no está autorizada.
```

La primera emisión responde `201`. Si pierdes la respuesta, repite **la misma solicitud**: conserva el cuerpo, la clave y las opciones originales (incluidos `previewId` y el punto de emisión, si los usaste): recibirás el mismo estado HTTP y la misma factura, sin emitir otra. Cancelar la espera no anula la emisión. Cada pedido distinto necesita su propia clave. [Cómo funciona la idempotencia](https://docs.fiscalbase.io/reference/idempotency).

## Sigue la autorización y recupera los archivos

| Acción | Método |
| --- | --- |
| Buscar a un contribuyente por RUC o cédula | `taxpayers.lookup(identificacion)` |
| Comprobar a qué negocio y ambiente pertenece la clave | `account.me()` |
| Revisar la factura antes de emitir | `invoices.preview(venta)` |
| Emitirla una vez por pedido | `invoices.create(venta, opciones)` |
| Consultar el comprobante por ID | `documents.get(id)` |
| Descargar el XML como texto o el PDF como `ArrayBuffer` | `documents.xml(id)` / `documents.pdf(id)` |

Antes de entregar la factura al comprador, [verifica la firma del webhook](https://docs.fiscalbase.io/reference/webhooks) y espera `invoice.authorized`. Si el PDF todavía responde `409 file_not_ready`, vuelve a pedir **el archivo** con el mismo ID; no emitas de nuevo.

Los métodos de recursos devuelven `{data, error, response, requestId}`. Incluso si un intermediario devuelve texto o un error HTTP sin cuerpo, `error` identifica el fallo; conserva `requestId` para soporte. Un fallo de red o una cancelación rechaza la promesa. Para las demás operaciones, `fiscalbase.api.GET`, `.POST` y los otros verbos aceptan las rutas y parámetros tipados de la [API pública](https://api.fiscalbase.io/openapi.json).

## Devuelve parte de una venta

Lee `invoices.returnable(id)` sobre la factura **autorizada** para consultar las cantidades restantes por línea y, cuando aplique, `credit_balance`. Si la factura se emitió en Fiscalbase, puedes referenciarla por ID y acreditar una cantidad sin copiar los impuestos ni el precio original:

```typescript
const nota = {
  modified_document: { document_id: facturaId },
  reason: 'Devolución parcial',
  lines: [{ code: 'CAFE', quantity: '1' }],
};
const previa = await fiscalbase.creditNotes.preview(nota);
if (previa.error) throw new Error(previa.error.title);
const credito = await fiscalbase.creditNotes.create(nota, {
  previewId: previa.data.preview_id,
  idempotencyKey: 'devolucion-1041-1',
});
```

Con una factura externa, proporciona la referencia completa, el comprador y las líneas completas. Una nota de crédito no devuelve dinero en la pasarela de pago. Para corregir un documento devuelto usa `resubmit` en la familia correspondiente. Las seis familias ofrecen `preview`, `create` y `resubmit`: `invoices`, `creditNotes`, `debitNotes`, `withholdings`, `purchaseSettlements` y `deliveryNotes`.

## Convierte una proforma en factura

`quotes.create({document, valid_until})` crea la proforma; `quotes.send(id, {})` la envía y `quotes.accept(id)` registra la aceptación del comprador. Ninguna de esas acciones emite una factura. `quotes.convert` sí la emite:

```typescript
const factura = await fiscalbase.quotes.convert(proformaId, {}, {
  idempotencyKey: `convertir-${proformaId}`,
});
if (factura.error) throw new Error(factura.error.title);
console.log(factura.data.id, factura.data.quote_id);
```

Para recuperar la respuesta tras un corte usa la clave de conversión original. `quotes.get(id)` permite consultar `invoice` más tarde. `quotes.pdf(id)` devuelve los bytes del PDF de la proforma, no un comprobante autorizado.

## Reintentos, límites y conciliación

Por defecto el cliente espera hasta 30 segundos por operación, incluidos como máximo dos reintentos. Reintenta lecturas y peticiones `POST` con cuerpo JSON y clave de idempotencia ante errores de conexión, `429`, `500`, `502`, `503`, `504` o `409 idempotency_key_in_progress`. No reintenta `idempotency_key_reused`, una cancelación ni un envío sin clave. Respeta `Retry-After` dentro del plazo disponible. Configura `new Fiscalbase(key, {timeoutMs: 10_000, maxRetries: 0})` o pasa un `AbortSignal` al método.

`documents.list(filtros)` devuelve una página y `next_cursor`. Para leer únicamente las páginas que necesites:

```typescript
for await (const documento of fiscalbase.documents.iterate({ status: 'authorized', limit: 25 })) {
  console.log(documento.id);
  // break detiene la lectura sin pedir otra página.
}
```

## Verifica un webhook sin una API key

```typescript
import { verifyWebhook } from 'fiscalbase/webhooks';

const entrega = verifyWebhook(await request.text(), request.headers, webhookSecret);
if (entrega.known && entrega.event.type === 'quote.converted') {
  console.log(entrega.event.id, entrega.event.data.invoice?.id);
}
```

Verifica el cuerpo original antes de parsearlo. El ayudante comprueba la firma, el tiempo de entrega, la forma del sobre y el ID firmado; **no es un validador de todos los campos del recurso**. Usa `event.id` para deduplicar entregas y responde `2xx` después de guardar el evento de forma fiable. Un tipo o una versión nuevos y auténticos llegan con `known: false`. `quote.converted` trae la proforma; `invoice.authorized` trae la factura.

## Elige el ambiente con la clave

| Prefijo | Ambiente | Servidor |
| --- | --- | --- |
| `fb_sandbox_` | Simulador sin validez tributaria | `api-sandbox.fiscalbase.io` |
| `fb_live_` | Producción | `api.fiscalbase.io` |
| `fb_test_` | Pruebas del SRI, con habilitación previa | `api.fiscalbase.io` |

## Contribuir

`npm ci && npm test` compila y prueba el cliente con un transporte simulado, sin credenciales. `npm run check:example` comprueba los tipos del ejemplo de este README. Para actualizar el contrato, revisa los cambios de `spec/openapi.json`, ejecuta `npm run generate` y confirma los tipos regenerados junto con los cambios del cliente. La fuente es la [especificación publicada de Fiscalbase](https://api.fiscalbase.io/openapi.json).

[Licencia Apache 2.0](./LICENSE).

## In English

Use `taxpayers.lookup(id)` on your server to look up an Ecuadorian taxpayer by RUC or cédula without issuing an invoice. To try it in Sandbox, use the fictional RUC `1790012345001`. When you are ready to invoice an order, preview it and issue it with one stable idempotency key. Creation is not tax authorization; wait for a verified `invoice.authorized` event before delivering the files. Install the SDK with `npm install fiscalbase`.
