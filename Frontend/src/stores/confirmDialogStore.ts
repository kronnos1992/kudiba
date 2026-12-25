import { create } from 'zustand';

export type ConfirmDialogVariant = 'info' | 'warning' | 'danger' | 'audit';
export type ConfirmDialogMode = 'confirm' | 'prompt' | 'alert';

export interface ConfirmDialogOptions {
  title: string;
  description: string;
  details?: string[];
  auditNote?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmDialogVariant;
  inputLabel?: string;
  inputPlaceholder?: string;
  inputRequired?: boolean;
  defaultValue?: string;
}

interface ActiveDialog extends ConfirmDialogOptions {
  mode: ConfirmDialogMode;
  resolve: (value: any) => void;
}

interface ConfirmDialogState {
  current: ActiveDialog | null;
  queue: ActiveDialog[];
  open: (dialog: ActiveDialog) => void;
  close: (result: unknown) => void;
}

export const useConfirmDialogStore = create<ConfirmDialogState>((set, get) => ({
  current: null,
  queue: [],
  open: (dialog) => {
    const { current, queue } = get();
    if (!current) {
      set({ current: dialog });
    } else {
      set({ queue: [...queue, dialog] });
    }
  },
  close: (result) => {
    const { current, queue } = get();
    if (current) {
      current.resolve(result);
    }
    const [next, ...rest] = queue;
    set({ current: next ?? null, queue: rest });
  },
}));

export const confirmDialog = {
  confirm: (options: ConfirmDialogOptions): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      useConfirmDialogStore.getState().open({
        ...options,
        mode: 'confirm',
        resolve,
      });
    }),

  prompt: (options: ConfirmDialogOptions): Promise<string | null> =>
    new Promise<string | null>((resolve) => {
      useConfirmDialogStore.getState().open({
        ...options,
        mode: 'prompt',
        resolve,
      });
    }),

  alert: (options: ConfirmDialogOptions): Promise<void> =>
    new Promise<void>((resolve) => {
      useConfirmDialogStore.getState().open({
        ...options,
        mode: 'alert',
        resolve,
      });
    }),
};
