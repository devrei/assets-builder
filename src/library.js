export function selectImages(images, query, favoritesOnly, sort) {
  const search = query.trim().toLocaleLowerCase();
  return images.filter((image) =>
    (!favoritesOnly || image.favorite) &&
    [image.name, ...image.tags].some((value) => value.toLocaleLowerCase().includes(search))
  ).sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name);
    if (a.created === null && b.created !== null) return 1;
    if (b.created === null && a.created !== null) return -1;
    return (sort === "newest" ? (b.created ?? 0) - (a.created ?? 0) : (a.created ?? 0) - (b.created ?? 0)) || a.name.localeCompare(b.name);
  });
}
