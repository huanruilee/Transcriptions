// CORE_MATCH 白名單硬寫這支檔名（playwright.reader.config.ts 本輪不得改，需 Lee 核准）。
// 內容已改為呼叫資料驅動共用實作（tests/browser/fixtures/ruzhongReleaseCases.ts），
// 與 tests/browser/ruzhongRelease.spec.ts 的 ruzhong60a case 同一份程式；未刪檔。
import {defineRuzhongReleaseCases, selectRuzhongReleaseLectures} from './fixtures/ruzhongReleaseCases';

defineRuzhongReleaseCases(selectRuzhongReleaseLectures(['ruzhong60a']));
