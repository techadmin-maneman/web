// A person's name as it is stored: empty for someone who wrote to us and has given none.

export const hasName = (stored: string): boolean => stored.trim() !== "";
