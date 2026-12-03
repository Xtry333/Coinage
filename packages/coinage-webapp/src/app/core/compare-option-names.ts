export function compareOptionNames(a: { name: string }, b: { name: string }): number {
    return a.name.localeCompare(b.name);
}
