<p align="center">
  <a href="https://fiscalbase.io/api-facturacion-electronica-sri-ecuador?utm_source=sdk-typescript&amp;utm_medium=readme"><img src="https://assets.fiscalbase.io/packages/sdk-typescript/banner.svg" alt="Fiscalbase para TypeScript: del pedido a la factura autorizada" width="100%"></a>
</p>

# Fiscalbase para TypeScript

Emite facturas electrónicas de Ecuador desde tu servidor. Previsualiza una venta sin numerarla, emítela con una clave de idempotencia y descarga el XML y el PDF cuando el SRI la autorice.

[API de Fiscalbase](https://fiscalbase.io/api-facturacion-electronica-sri-ecuador) · [Probar en Sandbox](https://fiscalbase.io/sandbox-sri#simular) · [Referencia](https://docs.fiscalbase.io/reference) · [In English](#in-english)

## Instalación

Este SDK es un prototipo público para Node.js 22.14 o posterior. Todavía no está publicado en npm. Para probarlo, crea un paquete local:

```bash
git clone https://github.com/fiscalbase/sdk-typescript.git
cd sdk-typescript
npm ci
npm run build
npm pack
```

Desde tu proyecto, ejecuta `npm install /ruta/al/fiscalbase-0.0.0.tgz`. El módulo se importa como `fiscalbase`. Guarda tu clave en la variable de entorno `FISCALBASE_API_KEY` del servidor. Para este ejemplo, usa una clave de Sandbox: la factura de prueba no llega al SRI.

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

La primera emisión responde `201`. Si pierdes la respuesta, repite **el mismo cuerpo con la misma clave**: recibirás el mismo estado HTTP y la misma factura, sin emitir otra. El SDK no reintenta por su cuenta. Cada pedido distinto necesita su propia clave. [Cómo funciona la idempotencia](https://docs.fiscalbase.io/reference/idempotency).

## Sigue la autorización y recupera los archivos

| Acción | Método |
| --- | --- |
| Comprobar a qué negocio y ambiente pertenece la clave | `account.me()` |
| Revisar la factura antes de emitir | `invoices.preview(venta)` |
| Emitirla una vez por pedido | `invoices.create(venta, opciones)` |
| Consultar el comprobante por ID | `documents.get(id)` |
| Descargar el XML como texto o el PDF como `ArrayBuffer` | `documents.xml(id)` / `documents.pdf(id)` |

Antes de entregar la factura al comprador, [verifica la firma del webhook](https://docs.fiscalbase.io/reference/webhooks) y espera `invoice.authorized`. Si el PDF todavía responde `409 file_not_ready`, vuelve a pedir **el archivo** con el mismo ID; no emitas de nuevo.

Los errores HTTP llegan en `error`; `response` conserva el estado y las cabeceras. Un fallo de red o una cancelación rechaza la promesa. Para las demás operaciones, `fiscalbase.api.GET`, `.POST` y los otros verbos aceptan las rutas y parámetros tipados de la [API pública](https://api.fiscalbase.io/openapi.json).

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

Fiscalbase’s TypeScript SDK lets a server preview and issue Ecuadorian electronic invoices. Start with a Sandbox key. Keep one idempotency key per order: an identical retry returns the original invoice. Creation is not tax authorization; wait for a verified `invoice.authorized` event before delivering the files. The prototype is available from this repository as a local tarball, not yet on npm.
