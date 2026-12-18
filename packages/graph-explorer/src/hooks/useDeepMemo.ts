// Gracefully copied from
// https://github.com/apollographql/react-apollo/blob/4aff75b4a073ff7c816738af867ad7b5f2e96407/packages/hooks/src/utils/useDeepMemo.ts

import isEqual from "lodash/isEqual";
import { useRef } from "react";

/**
 * Memoize a result using deep equality. This hook has two advantages over
 * React.useMemo: it uses deep equality to compare memo keys, and it guarantees
 * that the memo function will only be called if the keys are unequal.
 * React.useMemo cannot be relied on to do this, since it is only a performance
 * optimization (see https://reactjs.org/docs/hooks-reference.html#usememo).
 */
export const useDeepMemo = <TKey, TValue>(
  memoFn: () => TValue,
  key: TKey,
): TValue => {
  const ref = useRef<{ key: TKey; value: TValue } | null>(null);

  // oxlint-disable-next-line react-compiler/refs -- the hook memoizes by deep key equality, so it reads and writes the ref during render
  if (!ref.current || !isEqual(key, ref.current.key)) {
    ref.current = { key, value: memoFn() };
  }

  // oxlint-disable-next-line react-compiler/refs -- returns the value the check above cached in the ref
  return ref.current.value;
};

export default useDeepMemo;
