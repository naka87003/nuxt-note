import type { CategoriesResponse } from "#shared/types/workspace";
import {
  categoryIdToOptionValue,
  UNCATEGORIZED_OPTION_VALUE,
} from "#shared/utils/categories";

export function useCategorySelection(
  categoryId: string | null,
  categories?: Ref<CategoriesResponse | undefined>,
) {
  const initialCategory = ref(categoryIdToOptionValue(categoryId));
  const category = ref(initialCategory.value);

  watch(
    () => categories?.value?.items,
    (items, previous) => {
      if (!items || !previous) return;

      const wasRemoved = (value: string) =>
        previous.some((item) => item.id === value) &&
        !items.some((item) => item.id === value);

      if (wasRemoved(category.value)) {
        category.value = UNCATEGORIZED_OPTION_VALUE;
      }

      // Stored items also become uncategorized when their category is deleted.
      if (wasRemoved(initialCategory.value)) {
        initialCategory.value = UNCATEGORIZED_OPTION_VALUE;
      }
    },
  );

  return { category, initialCategory };
}
