import { Fiscalbase } from '../src/index.js';
import type { CreateInvoice } from '../src/index.js';

const key = 'fb_sandbox_doc' as string | undefined;
if (!key?.startsWith('fb_sandbox_')) {
  throw new Error('Usa una clave de Sandbox');
}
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
if (previa.error) {
  throw new Error(previa.error.title);
}

const { data, error, response } = await fiscalbase.invoices.create(venta, {
  idempotencyKey: 'pedido-1041', // Conserva esta clave con el pedido.
  previewId: previa.data.preview_id,
});
if (error) {
  console.error(response.status, error);
} else {
  console.log(data.id, data.status); // pending: aún no está autorizada.
}
