// Local, case-insensitive search over workspace names, tags, tab titles, hostnames and URLs.
const MAX_QUERY = 200;

export function searchWorkspaces(workspaces, query = '', { tag = '', favoritesOnly = false } = {}) {
  const terms = String(query).slice(0, MAX_QUERY).toLowerCase().split(/\s+/).filter(Boolean);
  const tagKey = tag.toLowerCase();
  const results = [];
  for (const workspace of workspaces) {
    if (favoritesOnly && !workspace.isFavorite) continue;
    if (tagKey && !workspace.tags.some((t) => t.toLowerCase() === tagKey)) continue;
    if (terms.length === 0) {
      results.push({ workspace, matchedTabIds: [] });
      continue;
    }
    const tabText = workspace.tabs.map((t) => `${t.title} ${t.hostname} ${t.url}`.toLowerCase());
    const wsText = `${workspace.name} ${workspace.description} ${workspace.tags.join(' ')}`.toLowerCase();
    const everything = `${wsText} ${tabText.join(' ')}`;
    if (!terms.every((term) => everything.includes(term))) continue;
    const matchedTabIds = workspace.tabs
      .filter((_, i) => terms.some((term) => tabText[i].includes(term)))
      .map((t) => t.id);
    results.push({ workspace, matchedTabIds });
  }
  return results;
}

export function collectTags(workspaces) {
  const map = new Map();
  for (const ws of workspaces) for (const t of ws.tags) if (!map.has(t.toLowerCase())) map.set(t.toLowerCase(), t);
  return [...map.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}
