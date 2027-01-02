import type { CategoriesResponse } from "#shared/types/workspace";

export const UNCATEGORIZED_OPTION_VALUE = "uncategorized";

export function categoryIdToOptionValue(categoryId: string | null | undefined) {
  return categoryId ?? UNCATEGORIZED_OPTION_VALUE;
}

export function categoryOptionValueToId(value: string) {
  return value === UNCATEGORIZED_OPTION_VALUE ? null : value;
}

export function sortCategoriesByCount(
  categories: readonly CategoriesResponse["items"][number][],
) {
  // Preserve the source order for ties and leave the shared cache untouched.
  return [...categories].sort(
    (a, b) =>
      b._count.notes + b._count.chats - (a._count.notes + a._count.chats),
  );
}
