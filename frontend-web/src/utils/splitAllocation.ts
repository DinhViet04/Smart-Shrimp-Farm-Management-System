export const MAX_SPLIT_DENSITY = 250;

export function splitPondCapacity(area: number): number {
  return Math.floor(area * MAX_SPLIT_DENSITY);
}

export function allocateShrimpByArea(total: number, areas: number[]): number[] | null {
  if (!Number.isSafeInteger(total) || total < areas.length || !areas.length) return null;
  if (areas.some((area) => !Number.isFinite(area) || area <= 0)) return null;

  const capacities = areas.map(splitPondCapacity);
  if (capacities.some((capacity) => capacity < 1)) return null;
  if (total > capacities.reduce((sum, capacity) => sum + capacity, 0)) return null;

  const totalArea = areas.reduce((sum, area) => sum + area, 0);
  let shares = areas.map((area) => (area / totalArea) * total);

  if (shares.some((share, index) => share < 1 || share > capacities[index])) {
    // Find a common density for the ponds that are not at an allocation limit.
    const sharesAtDensity = (density: number) =>
      areas.map((area, index) => Math.min(capacities[index], Math.max(1, area * density)));

    let low = 0;
    let high = MAX_SPLIT_DENSITY;
    for (let step = 0; step < 55; step++) {
      const density = (low + high) / 2;
      const sum = sharesAtDensity(density).reduce((acc, share) => acc + share, 0);
      if (sum <= total) low = density;
      else high = density;
    }
    shares = sharesAtDensity(low);
  }

  const counts = shares.map(Math.floor);
  let remaining = total - counts.reduce((sum, count) => sum + count, 0);
  const byRemainder = shares
    .map((share, index) => ({ index, remainder: share - counts[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);

  for (const { index } of byRemainder) {
    if (remaining <= 0) break;
    if (counts[index] >= capacities[index]) continue;
    counts[index]++;
    remaining--;
  }

  return remaining === 0 ? counts : null;
}
