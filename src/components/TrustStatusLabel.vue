<template>
  <span class="trust-status-label" :class="{'meta-tag status-tag':!compact}" :data-trust-tier="resolved" data-testid="trust-status-label" :style="{borderColor:`var(${metadata.color})`,color:'var(--text-main)',backgroundColor:'var(--bg-color)'}"><span class="trust-icon" aria-hidden="true" :style="{color:`var(${metadata.color})`}">{{ metadata.icon }}</span> {{ label || metadata.label }}</span>
</template>
<script setup lang="ts">
import {computed} from 'vue';
import {TRUST_METADATA,resolveTrustTier,type TrustTier} from '../utils/trustStatus';
const props=defineProps<{tier:TrustTier;label?:string;compact?:boolean}>();
const resolved=computed(()=>resolveTrustTier(props.tier));
const metadata=computed(()=>TRUST_METADATA[resolved.value]);
</script>
<style scoped>
.trust-status-label {display:inline-flex;align-items:center;gap:.3em;padding:2px 8px;border:1px solid;border-radius:999px;color:var(--text-main);font-size:.82rem;white-space:nowrap;}
.trust-icon {font-weight:700;}
</style>
