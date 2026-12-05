export interface AuthorTopic {
  display_name: string;
  count: number;
}

interface TopicSnapshot {
  authors: Record<string, { topics: AuthorTopic[] }>;
}

// Local design fixture only. Replace with sourced OpenAlex JSON before shipping;
// see docs/researcher-studies.md. Never fall back to corpus-only topic labels.
let snapshot: Promise<TopicSnapshot> | null = null;
export async function fetchAuthorTopics(personId: string): Promise<AuthorTopic[]> {
  if (!snapshot) {
    snapshot = fetch("data/author_topics.mock.json").then(response => {
      if (!response.ok) throw new Error("Could not load topic snapshot");
      return response.json() as Promise<TopicSnapshot>;
    });
    snapshot.catch(() => { snapshot = null; });
  }
  const data = await snapshot;
  return (data.authors[personId]?.topics ?? []).slice(0, 5);
}
