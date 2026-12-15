export function formatCitationTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60).toString().padStart(2, '0');
  const s = (safe % 60).toString().padStart(2, '0');
  return h ? `${h}:${m}:${s}` : `${Number(m)}:${s}`;
}

export function stripCitationAnnotations(text: string): string {
  return text.replace(/\s*\[(?:疑|存疑|待定|旁註|註)[：:][^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
}

export function buildCitationText(input: { course: string; session: string; title?: string; speaker?: string; time: number; text: string; url: string }): string {
  const lines = [`${input.course}｜${input.session}${input.title ? ` ${input.title}` : ''}`];
  if (input.speaker) lines.push(`講者：${input.speaker}`);
  lines.push(`時間：${formatCitationTime(input.time)}`, `「${stripCitationAnnotations(input.text)}」`, `連結：${input.url}`);
  return lines.join('\n');
}
