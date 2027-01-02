// 入中論善顯密意疏 46 講 release 驗收（資料驅動；原 46 支 ruzhong*Release.spec.ts 的合併版）。
// 清單＝tests/browser/fixtures/ruzhongReleaseManifest.json（46 講，含舊 CI 白名單漏掉的 ruzhong59b）。
// 等價矩陣（每支原 spec → 新 spec 具名 case）見 tests/REPORT-ruzhong-release-equivalence.md。
import {defineRuzhongReleaseCases, selectRuzhongReleaseLectures} from './fixtures/ruzhongReleaseCases';

defineRuzhongReleaseCases(selectRuzhongReleaseLectures());
