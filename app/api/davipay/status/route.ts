// SC1. Ruta status de Smart Checkout. Delegar en el servidor y no registrar datos del pago.
import { smartRequest } from '@/modules/payments/server/smart-checkout';
export function POST(req:Request) { return smartRequest(req,false); }
