// deployed phase（線上 GitHub Pages）vs artifact phase（本機 4173）的慢線計時預算。
//
// 為什麼需要：worker 取 shard 走公開網路（GitHub Pages edge），線上實測每批 12–26s，
// 同 build 本機 artifact server 0.5s。artifact phase 維持 playwright.reader.config.ts
// 的全域 15s expect timeout；只有 deployed phase 的「慢線等待」（submit 恢復 enabled、
// 覆蓋 status 文字收斂）才用 inline timeout，且仍受 DoD 上限約束：
//   首批（一次 submit 的第一批，最多 2 片）≤ 30s；續搜／整輪收斂 ≤ 90s。
// 既有斷言與 50ms longTask 契約不放寬；非 deployed phase 回傳空物件＝沿用設定預設值。
export const DEPLOYED_PHASE=process.env.READER_SMOKE_PHASE==='deployed';
export const FIRST_BATCH_TIMEOUT_MS=30000;
export const CONVERGE_TIMEOUT_MS=90000;
export function slowWait(budgetMs:number){
 return DEPLOYED_PHASE?{timeout:budgetMs}:{};
}
