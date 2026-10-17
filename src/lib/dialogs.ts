import type { AlertButton, AlertOptions } from 'react-native';

export type AppDialog = { id: number; title: string; message?: string; buttons: AlertButton[]; options?: AlertOptions };
let sequence = 0;
let queue: AppDialog[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
export const subscribeDialogs = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getDialog = () => queue[0] ?? null;
export function dismissDialog(id: number) {
  if (queue[0]?.id !== id) return false;
  queue = queue.slice(1); emit(); return true;
}
/** App-owned notices and confirmations share one accessible, styled presentation. */
export const AppAlert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    queue = [...queue, { id: ++sequence, title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }], options }];
    emit();
  },
};
