import { createContext, useContext } from "react";
import type { Person, TaxonomyDataset } from "../types";
import type { Shard } from "../fields/mockShards";

interface ShardState {
  layer: import("../fields/layers").LayerSelection | null;
  shared: Set<string>;
  domainPeople: Person[];
  distinctPapers: boolean;
  membership: Map<string, Shard[]>;
  taxonomy?: TaxonomyDataset;
  switchShard: (shard: Shard, id?: string) => void;
}

// Keep the context independent of hot updates to components and styles.
export const Shards = createContext<ShardState | null>(null);

export function useShards() {
  const value = useContext(Shards);
  if (!value) throw new Error("Missing shard provider");
  return value;
}
