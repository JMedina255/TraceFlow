import { createContext } from 'react';
export const PendingEditContext = createContext<{
  hasPending: () => boolean;
  setPending: (pending: boolean) => void;
} | null>(null);

export function confirmPendingEditExit(message = 'Hay cambios en la copia temporal del cronograma. ¿Salir y descartarlos?') {
  return window.confirm(message);
}
