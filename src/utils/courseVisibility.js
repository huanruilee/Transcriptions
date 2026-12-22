// Reader discovery policy only: retain all course/session data and direct routes.
// Keep this separate from course SSOT so ongoing transcript repairs do not conflict.
export const UNLISTED_COURSE_IDS = Object.freeze([
  'chao-sheng-qian-xing-2026',
  '20261129-chaosheng-zhengxing',
]);
export function isUnlistedCourse(courseId) {
  return UNLISTED_COURSE_IDS.includes(courseId);
}
export function updateCourseRobots(courseId) {
  let meta = document.getElementById('course-robots');
  if (!isUnlistedCourse(courseId)) {
    meta?.remove();
    return;
  }
  if (!meta) {
    meta = document.createElement('meta');
    meta.id = 'course-robots';
    meta.setAttribute('name', 'robots');
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', 'noindex, follow');
}
