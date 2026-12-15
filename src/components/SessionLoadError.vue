<template>
  <section class="session-load-error" role="alert" data-testid="session-load-error">
    <p class="session-load-error-message">{{ message }}</p>
    <button type="button" class="session-load-error-retry" data-testid="session-load-retry" @click="$emit('retry')">
      重試
    </button>
  </section>
</template>

<script setup lang="ts">
defineProps<{ message: string }>();
defineEmits<{ (e: 'retry'): void }>();
</script>

<style scoped>
.session-load-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 16px 0;
  padding: 14px 16px;
  border: 1px solid #dc2626;
  border-radius: 8px;
  background: #fef2f2;
  color: #991b1b;
}
.session-load-error-message { margin: 0; font-size: 0.95rem; }
.session-load-error-retry {
  flex-shrink: 0;
  padding: 7px 16px;
  border: 0;
  border-radius: 6px;
  background: #b91c1c;
  color: #fff;
  cursor: pointer;
  font-size: 0.9rem;
}
</style>
