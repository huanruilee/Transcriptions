import {computed,onMounted,onUnmounted,ref,watch,type Ref} from 'vue';
import {
  buildAdjudicationExport,
  decisionKey,
  groupSuggestions,
  parseDecisions,
  parseSuggestionSidecar,
  serializeDecisions,
  visibleSuggestions,
  type AdjudicationDecision,
  type Suggestion,
  type SuggestionType,
} from '../utils/suggestionSidecar';

export type SuggestionFilter = 'all' | 'undecided' | 'high' | SuggestionType;

export function useSuggestions(input: {
  courseId: () => string;
  sessionId: Ref<string>;
  sentences: () => {id: string; text?: string; start_time?: number}[];
  decidedBy: () => string;
  enabled?: () => boolean;
}) {
  const all = ref<Suggestion[]>([]);
  const error = ref('');
  const generatedAt = ref('');
  const decisions = ref<Record<string, AdjudicationDecision>>({});
  const cursor = ref(0);
  const filter = ref<SuggestionFilter>('all');
  let generation = 0;
  let currentKey = '';

  function loadDecisions() {
    currentKey = decisionKey(input.courseId(), input.sessionId.value);
    try {
      decisions.value = parseDecisions(localStorage.getItem(currentKey));
    } catch {
      decisions.value = {};
    }
  }
  function persist() {
    try {
      localStorage.setItem(currentKey, serializeDecisions(decisions.value));
    } catch {
      /* localStorage 不可用時僅保留記憶體狀態 */
    }
  }
  async function loadSidecar() {
    const token = ++generation;
    const courseId = input.courseId();
    const sessionId = input.sessionId.value;
    all.value = [];
    error.value = '';
    generatedAt.value = '';
    if (input.enabled && !input.enabled()) return;
    if (!courseId || !sessionId) return;
    try {
      const url = `${import.meta.env.BASE_URL}suggestions/${encodeURIComponent(courseId)}/session_${encodeURIComponent(sessionId)}.json`;
      const response = await fetch(url, {cache: 'no-store'});
      if (!response.ok) return; // 沒有 sidecar 是正常狀態（此講未產生建議）
      const data = await response.json();
      if (token !== generation) return;
      if (data?.courseId && data.courseId !== courseId) return;
      if (data?.sessionId && String(data.sessionId) !== String(sessionId)) return;
      all.value = parseSuggestionSidecar(data);
      generatedAt.value = typeof data?.generatedAt === 'string' ? data.generatedAt : '';
    } catch {
      if (token === generation) error.value = 'AI 建議清單無法載入，請稍後重試。';
    }
  }

  watch(
    () => [input.courseId(), input.sessionId.value, input.enabled ? input.enabled() : true],
    () => {
      cursor.value = 0;
      filter.value = 'all';
      loadDecisions();
      void loadSidecar();
    },
    {immediate: true},
  );

  const textById = computed(() => new Map(input.sentences().map((s) => [s.id, s.text || ''])));
  const visible = computed(() => visibleSuggestions(all.value, textById.value));
  const sentenceMap = computed(() => {
    const map = new Map<string, Suggestion[]>();
    for (const s of visible.value) {
      const rows = map.get(s.sentenceId) || [];
      rows.push(s);
      map.set(s.sentenceId, rows);
    }
    return map;
  });
  const counts = computed(() => {
    let accepted = 0;
    let rejected = 0;
    for (const s of visible.value) {
      const d = decisions.value[s.id]?.decision;
      if (d === 'accept') accepted += 1;
      else if (d === 'reject') rejected += 1;
    }
    return {
      total: visible.value.length,
      accepted,
      rejected,
      undecided: visible.value.length - accepted - rejected,
      decided: accepted + rejected,
    };
  });
  const filtered = computed(() => {
    const f = filter.value;
    return visible.value.filter((s) => {
      if (f === 'all') return true;
      if (f === 'undecided') return !decisions.value[s.id];
      if (f === 'high') return s.confidence === 'unambiguous';
      return s.type === f;
    });
  });
  const groups = computed(() => groupSuggestions(visible.value));
  const cursorSuggestion = computed<Suggestion | null>(() => filtered.value[cursor.value] || null);

  watch(filtered, (rows) => {
    if (cursor.value >= rows.length) cursor.value = Math.max(0, rows.length - 1);
  });

  function decide(suggestion: Suggestion, decision: 'accept' | 'reject') {
    decisions.value = {
      ...decisions.value,
      [suggestion.id]: {
        suggestionId: suggestion.id,
        sentenceId: suggestion.sentenceId,
        decision,
        decidedAt: new Date().toISOString(),
        decidedBy: input.decidedBy() || 'lee',
        expectedTextHash: suggestion.expectedTextHash,
      },
    };
    persist();
  }
  function undo(suggestion: Suggestion) {
    if (!decisions.value[suggestion.id]) return;
    const next = {...decisions.value};
    delete next[suggestion.id];
    decisions.value = next;
    persist();
  }
  function decideGroup(group: {rows: Suggestion[]}, decision: 'accept' | 'reject') {
    for (const s of group.rows) decide(s, decision);
  }
  function move(delta: number) {
    const max = filtered.value.length - 1;
    cursor.value = Math.min(Math.max(0, cursor.value + delta), Math.max(0, max));
    return cursorSuggestion.value;
  }
  function exportJson() {
    return buildAdjudicationExport({
      courseId: input.courseId(),
      sessionId: input.sessionId.value,
      decidedBy: input.decidedBy() || 'lee',
      sidecarGeneratedAt: generatedAt.value,
      suggestions: visible.value,
      decisions: decisions.value,
    });
  }

  function onStorage(event: StorageEvent) {
    if (event.key === currentKey) loadDecisions();
  }
  onMounted(() => window.addEventListener('storage', onStorage));
  onUnmounted(() => {
    generation += 1;
    window.removeEventListener('storage', onStorage);
  });

  return {
    all,
    visible,
    sentenceMap,
    decisions,
    counts,
    groups,
    filter,
    filtered,
    cursor,
    cursorSuggestion,
    error,
    generatedAt,
    decide,
    undo,
    decideGroup,
    move,
    exportJson,
  };
}
