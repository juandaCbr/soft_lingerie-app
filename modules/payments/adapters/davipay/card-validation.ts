// Fase 14.4. Validación local sin SDK. No conservar datos ni incluirlos en los errores.
function passesLuhn(number: string) {
  if (!/^\d{12,19}$/.test(number) || /^(\d)\1+$/.test(number)) return false;
  let sum = 0;
  let double = false;
  for (let i = number.length - 1; i >= 0; i--) {
    const digit = Number(number[i]) * (double ? 2 : 1);
    sum += digit > 9 ? digit - 9 : digit;
    double = !double;
  }
  return sum % 10 === 0;
}

export function cardIssue(number: string, month: string, year: string, cvc: string, now = new Date()) {
  if (!passesLuhn(number)) return { field: 'number', message: 'Revisa el número de tarjeta.' };
  if (!/^(0[1-9]|1[0-2])$/.test(month)) return { field: 'exp_month', message: 'Ingresa un mes entre 01 y 12.' };
  if (!/^\d{4}$/.test(year)) return { field: 'exp_year', message: 'Ingresa el año con cuatro dígitos.' };
  // La tarjeta sigue vigente hasta que termina el mes indicado.
  if (+year < now.getFullYear() || (+year === now.getFullYear() && +month <= now.getMonth())) {
    return { field: 'exp_month', message: 'La tarjeta está vencida. Revisa la fecha o usa otra tarjeta.' };
  }
  if (!/^\d{3,4}$/.test(cvc)) return { field: 'cvc', message: 'Ingresa los 3 o 4 dígitos del código de seguridad.' };
}
