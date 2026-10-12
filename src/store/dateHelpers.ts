/** Sort comparator — newest first — on `.createdAt` (a Date, or absent). */
export function sortByCreatedAtDesc(a: { createdAt?: Date }, b: { createdAt?: Date }): number {
  return (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0);
}
