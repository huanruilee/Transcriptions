export interface JsonFetcher {
  (url: string): Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>;
}

export function createJsonResourceCache(fetcher: JsonFetcher = async (url) => fetch(url)) {
  const entries = new Map<string, Promise<unknown>>();

  return {
    get<T>(url: string): Promise<T> {
      const cached = entries.get(url);
      if (cached) return cached as Promise<T>;
      const request = Promise.resolve(fetcher(url)).then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status ?? 'unknown'}`);
        return response.json();
      }).catch((error) => {
        entries.delete(url);
        throw error;
      });
      entries.set(url, request);
      return request as Promise<T>;
    },
    clear() {
      entries.clear();
    },
  };
}

export const jsonResourceCache = createJsonResourceCache();
