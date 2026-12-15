<template>
  <p class="copyright-notice" data-testid="copyright-notice">版權屬原作者，此處僅自學參考用，禁止轉載。</p>
</template>

<style scoped>
.copyright-notice {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--player-height, 80px);
  z-index: 99;
  margin: 0;
  padding: 4px 12px;
  text-align: center;
  background: var(--card-bg);
  border-top: 1px solid var(--border-color);
  color: var(--text-muted);
  font-size: 0.75rem;
  line-height: 1.5;
}
</style>
