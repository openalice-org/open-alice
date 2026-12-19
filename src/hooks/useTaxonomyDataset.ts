import { useEffect, useState } from "react";
import type { TaxonomyDataset } from "../types";

interface UseTaxonomyDatasetResult {
  data: TaxonomyDataset | null;
  loading: boolean;
  error: string | null;
}

const TAXONOMY_URL = "data/people_taxonomy.json";
let cached: TaxonomyDataset | null = null;
let pending: Promise<TaxonomyDataset> | null = null;
function loadTaxonomy() {
  if (cached) return Promise.resolve(cached);
  if (!pending) pending = fetch(TAXONOMY_URL).then(async response => {
    if (!response.ok) throw new Error(`Failed to load ${TAXONOMY_URL}: ${response.status}`);
    cached = await response.json() as TaxonomyDataset;
    return cached;
  }).finally(() => { pending = null; });
  return pending;
}

/**
 * Loads the taxonomy dataset (people_taxonomy.json, ~21MB) lazily — this
 * hook is only ever called from TaxonomyView, which only mounts once the
 * user actually reaches the Disciplines view, so the fetch never happens at
 * app boot. Mirrors useDataset.ts's loading/error shape.
 */
export function useTaxonomyDataset(override?: TaxonomyDataset): UseTaxonomyDatasetResult {
  const [data, setData] = useState<TaxonomyDataset | null>(cached);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (override) return;
    let cancelled = false;

    async function boot() {
      try {
        const json = await loadTaxonomy();
        if (cancelled) return;
        setData(json);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load taxonomy dataset");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    boot();
    return () => {
      cancelled = true;
    };
  }, [override]);

  return override ? {data:override,loading:false,error:null} : { data, loading, error };
}
