export function uniqueDesignSizeBreakdown(groups) {
  const codes = new Map();
  for (const group of groups) {
    for (const design of group.designs) {
      const sizes = codes.get(design.designCode) || new Set();
      sizes.add(group.tileSize);
      codes.set(design.designCode, sizes);
    }
  }
  const counts = new Map(groups.map(group => [group.tileSize, 0]));
  let multipleSizes = 0;
  for (const sizes of codes.values()) {
    if (sizes.size > 1) multipleSizes++;
    else { const size = [...sizes][0]; counts.set(size, counts.get(size) + 1); }
  }
  return { sizes: [...counts].map(([tileSize, count]) => ({ tileSize, count })), multipleSizes };
}

export function filterDesignSizes(groups, text, exact = false) {
  const query = text.trim().toLowerCase();
  if (!query) return groups;
  return groups.map(group => ({ ...group, designs: group.designs.filter(design => {
    const code = design.designCode.toLowerCase();
    return exact ? code === query : code.includes(query);
  }) })).filter(group => group.designs.length > 0);
}
