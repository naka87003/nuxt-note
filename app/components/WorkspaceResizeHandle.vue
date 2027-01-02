<script setup lang="ts">
const props = defineProps<{
  modelValue: number;
  label: string;
  controls: string;
  min: number;
  max: number;
}>();

const emit = defineEmits<{ "update:modelValue": [width: number] }>();

let drag: { pointerId: number; startX: number; startWidth: number } | undefined;

function setWidth(value: number) {
  emit(
    "update:modelValue",
    Math.min(props.max, Math.max(props.min, Math.round(value))),
  );
}

function startResize(event: PointerEvent) {
  const handle = event.currentTarget;

  if (event.button !== 0 || drag || !(handle instanceof HTMLElement)) return;

  event.preventDefault();
  handle.setPointerCapture(event.pointerId);
  drag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startWidth: props.modelValue,
  };
}

function resize(event: PointerEvent) {
  if (drag?.pointerId !== event.pointerId) return;
  setWidth(drag.startWidth + event.clientX - drag.startX);
}

function finishResize(event: PointerEvent) {
  if (drag?.pointerId !== event.pointerId) return;
  drag = undefined;
}
</script>

<template>
  <div
    class="workspace-resize-handle"
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="label"
    :aria-controls="controls"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="modelValue"
    @pointerdown="startResize"
    @pointermove="resize"
    @lostpointercapture="finishResize"
    @keydown.left.prevent="setWidth(modelValue - 16)"
    @keydown.right.prevent="setWidth(modelValue + 16)"
    @keydown.home.prevent="setWidth(min)"
    @keydown.end.prevent="setWidth(max)"
  />
</template>

<style scoped>
.workspace-resize-handle {
  position: absolute;
  inset-block: 0;
  inset-inline-end: -4px;
  z-index: 1;
  width: 10px;
  cursor: col-resize;
  touch-action: none;
}
.workspace-resize-handle::after {
  position: absolute;
  inset-block: 0;
  inset-inline-end: 4px;
  width: 2px;
  content: "";
}
.workspace-resize-handle:focus-visible::after {
  background: var(--ui-primary);
}
@media (width < 1280px) {
  .workspace-resize-handle {
    display: none;
  }
}
</style>
