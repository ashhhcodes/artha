import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Declarative async query hook with automatic AbortController cancellation
 * and stale-response protection.
 */
export function useApiQuery(queryFn, deps = [], { enabled = true } = {}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [error, setError] = useState(null);
  const requestSeqRef = useRef(0);
  const abortRef = useRef(null);

  const execute = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      return null;
    }

    if (abortRef.current) {
      abortRef.current.abort();
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setError(null);

    try {
      const result = await queryFn({ signal: controller.signal });
      if (seq === requestSeqRef.current) {
        setData(result);
        setLoading(false);
      }
      return result;
    } catch (err) {
      if (err?.name === 'AbortError') {
        return null;
      }
      if (seq === requestSeqRef.current) {
        setError(err);
        setLoading(false);
      }
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);

  useEffect(() => {
    execute();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [execute]);

  return { data, loading, error, refetch: execute };
}
