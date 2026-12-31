/** Returns `wanted`, or `wanted-2`, `wanted-3`... when it is taken (ignoring case), and marks the result as taken. */
export function claimName(taken: Set<string>, wanted: string): string {
  let name = wanted;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${wanted}-${n}`;
  taken.add(name.toLowerCase());
  return name;
}
