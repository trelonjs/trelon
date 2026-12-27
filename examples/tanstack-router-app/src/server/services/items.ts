export interface Item {
  id: string;
  title: string;
  createdAt: string;
}

const items: Item[] = [
  { id: "1", title: "Try Trelon with TanStack Router", createdAt: "2026-01-01T00:00:00.000Z" },
];

export function listItems(): Item[] {
  return [...items];
}

export function createItem(title: string): Item {
  const item: Item = {
    id: crypto.randomUUID(),
    title,
    createdAt: new Date().toISOString(),
  };

  items.push(item);

  return item;
}
