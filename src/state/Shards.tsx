import type { Person } from "../types";
import { domains, shardNames } from "../fields/mockShards";
import { useAppState } from "./AppState";
import { useShards } from "./ShardContext";

export function SharedLink({ person }: { person: Person }) {
  const {membership,switchShard} = useShards();
  const {state} = useAppState();
  const others = membership.get(person.id)?.filter(id=>id!==state.shard);
  if (!others?.length) return null;
  return <div className="shard-links">{others.map(id=><button type="button" className="shared-link" key={id}
    onClick={e=>{ e.stopPropagation(); switchShard(id, person.id); }}>View in {shardNames[id]}{id === "quantum" ? "" : " (demo)"} →</button>)}</div>;
}

export function DomainBreakdown({person}:{person:Person}) {
  const profile = person.shardProfile!;
  const purposes = domains[profile.shard];
  return <div className="shard-breakdown">
    <div className="shard-bar">{purposes.map((d,i)=><span key={d.id}
      style={{width:profile.shares[i]*100+"%",background:d.colour}}/>)}</div>
    {purposes.map((d,i)=><div className="shard-row" key={d.id}>
      <i style={{background:d.colour}}/>{d.label}<span>{Math.round(profile.shares[i]*100)}%</span>
    </div>)}
  </div>;
}
