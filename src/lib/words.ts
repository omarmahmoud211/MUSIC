// Small helpers for wording.

// "1 track", "3 tracks".
export const plural = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`)
