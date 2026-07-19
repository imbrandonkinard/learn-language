export function makeId(prefix: string = 'id'): string {
  // Simple, dependency-free ID good enough for local-first storage.
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

