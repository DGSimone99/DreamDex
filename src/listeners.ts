/** Chi vuole sapere quando qualcosa cambia: si iscrive (e riceve come smettere), e chi cambia avvisa tutti. */
export function createListeners(): { subscribe: (listener: () => void) => () => void; notify: () => void } {
  const listeners = new Set<() => void>();
  return {
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    notify: () => listeners.forEach(listener => listener()),
  };
}
