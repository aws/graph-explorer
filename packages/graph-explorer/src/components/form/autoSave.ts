import { useDebouncer } from "@tanstack/react-pacer";

type AutoSaveFormApi = {
  state: { isValid: boolean };
  handleSubmit: () => Promise<void>;
};

function submitIfValid(formApi: AutoSaveFormApi) {
  if (formApi.state.isValid) {
    void formApi.handleSubmit();
  }
}

/**
 * Form listeners that submit the form once changes pause, while it is valid.
 * A change still waiting on the debounce is submitted when the form unmounts,
 * so leaving the page doesn't drop it. The debounce must be above 0: TanStack
 * Form runs change listeners before change validation, so without one the
 * check reads the previous change.
 */
export function useAutoSaveListeners(debounceMs: number) {
  const debouncer = useDebouncer(submitIfValid, {
    wait: debounceMs,
    onUnmount: pending => pending.flush(),
  });

  return {
    onChange({ formApi }: { formApi: AutoSaveFormApi }) {
      debouncer.maybeExecute(formApi);
    },
  };
}
