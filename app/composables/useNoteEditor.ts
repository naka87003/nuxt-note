import { getErrorStatusCode } from "~/utils/http-error";
import { INPUT_LIMITS } from "#shared/utils/input-limits";
import type { NoteDraft, SavedNote } from "#shared/types/note";
import type { CategoriesResponse } from "#shared/types/workspace";
import { categoryOptionValueToId } from "#shared/utils/categories";

type NoteSaveResult = Pick<SavedNote, "id" | "updatedAt">;

interface NoteEditorOptions {
  note?: SavedNote;
  initialDraft?: NoteDraft;
  categoryId: string | null;
  categories?: Ref<CategoriesResponse | undefined>;
  onSaved: (note: SavedNote) => void;
}

export function useNoteEditor(options: NoteEditorOptions) {
  // Snapshot once: background refreshes must never replace a local draft.
  const supplied = options.note ?? options.initialDraft;

  const initial: NoteDraft = {
    title: supplied?.title ?? "",
    markdown: supplied?.markdown ?? "",
    categoryId: supplied ? supplied.categoryId : options.categoryId,
  };

  const noteId = options.note?.id;
  const version = options.note?.updatedAt;
  const conflicted = ref(false);
  const unavailable = ref(false);
  const overwriteDialogOpen = ref(false);
  const overwriteVersion = ref<string>();
  const title = ref(initial.title);
  const markdown = ref(initial.markdown);

  const { category, initialCategory } = useCategorySelection(
    initial.categoryId,
    options.categories,
  );

  const saving = ref(false);
  const editingFinished = ref(false);
  const failure = ref("");

  const overLimit = computed(
    () =>
      title.value.length > INPUT_LIMITS.noteTitle ||
      markdown.value.length > INPUT_LIMITS.noteBody,
  );

  const saveBlocked = computed(
    () =>
      saving.value ||
      editingFinished.value ||
      overLimit.value ||
      unavailable.value,
  );

  const dirty = computed(
    () =>
      !editingFinished.value &&
      (!!options.initialDraft ||
        title.value !== initial.title ||
        markdown.value !== initial.markdown ||
        category.value !== initialCategory.value),
  );

  const draft = computed<NoteDraft>(() => ({
    title: title.value,
    markdown: markdown.value,
    categoryId: categoryOptionValueToId(category.value),
  }));

  async function prepareOverwrite() {
    if (saving.value || !noteId || unavailable.value || editingFinished.value) {
      return;
    }

    saving.value = true;
    overwriteVersion.value = undefined;

    try {
      const latest = await $fetch<SavedNote>(`/api/notes/${noteId}`, {
        retry: 0,
      });

      overwriteVersion.value = latest.updatedAt;
      failure.value = "";
      overwriteDialogOpen.value = true;
    } catch (error) {
      unavailable.value = getErrorStatusCode(error) === 404;
      failure.value = unavailable.value
        ? "This note was deleted or is no longer available. Your changes are still here."
        : "Could not prepare overwrite. Your changes are still here. Save again to try.";
    } finally {
      saving.value = false;
    }
  }

  async function save() {
    if (saveBlocked.value || overwriteDialogOpen.value) return;
    if (conflicted.value) return prepareOverwrite();

    return submitDraft(version);
  }

  async function overwrite() {
    const expectedVersion = overwriteVersion.value;

    if (saveBlocked.value || !overwriteDialogOpen.value || !expectedVersion) {
      return;
    }

    return submitDraft(expectedVersion);
  }

  async function submitDraft(expectedVersion: string | undefined) {
    saving.value = true;
    failure.value = "";
    const body = draft.value;
    let needsConfirmation = false;
    let result: NoteSaveResult | undefined;

    try {
      result = noteId
        ? await $fetch<NoteSaveResult>(`/api/notes/${noteId}`, {
            method: "PATCH",
            body: { ...body, updatedAt: expectedVersion },
            retry: 0,
          })
        : await $fetch<NoteSaveResult>("/api/notes", {
            method: "POST",
            body,
            retry: 0,
          });
    } catch (error) {
      const code = getErrorStatusCode(error);

      if (code === 409) {
        conflicted.value = true;
        overwriteDialogOpen.value = false;
        needsConfirmation = true;
      } else if (code === 404) {
        // A removed category can also cause 404, including while creating a new Note.
        overwriteDialogOpen.value = false;
        failure.value = noteId
          ? "This note or its category is no longer available. Your changes are still here. Choose another category or reopen the note."
          : "The selected category is no longer available. Your changes are still here. Choose another category and try again.";
      } else {
        failure.value =
          "Could not save your note. Your changes are still here. Please try again.";
      }
    } finally {
      saving.value = false;
    }

    if (result) {
      editingFinished.value = true;
      overwriteDialogOpen.value = false;
      options.onSaved({
        ...body,
        title: body.title.trim() || "Untitled note",
        id: result.id,
        updatedAt: result.updatedAt,
      });
    } else if (needsConfirmation) {
      await prepareOverwrite();
    }
  }

  return {
    title,
    markdown,
    category,
    dirty,
    overLimit,
    saving,
    editingFinished,
    failure,
    unavailable,
    conflicted,
    overwriteDialogOpen,
    save,
    overwrite,
  };
}
