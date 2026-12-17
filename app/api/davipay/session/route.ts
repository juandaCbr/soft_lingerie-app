// SC1. Ruta session de Smart Checkout. Delegar en el servidor y no registrar datos del pago.
import { smartRequest } from '@/modules/payments/server/smart-checkout';
export function POST(req:Request) { return smartRequest(req,true); }
