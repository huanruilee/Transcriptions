<template>
  <span class="trust-status-label meta-tag status-tag" :data-trust-tier="tier" data-testid="trust-status-label">{{ label }}</span>
</template>

<script setup lang="ts">
import type { TrustTier } from '../utils/trustStatus';

defineProps<{ tier: TrustTier; label: string }>();
</script>

<style scoped>
.trust-status-label {
  display: inline-block;
  padding: 2px 10px;
  border: 1px solid var(--border-color);
  border-radius: 999px;
  color: var(--text-muted);
  font-size: 0.82rem;
  white-space: nowrap;
}
</style>
