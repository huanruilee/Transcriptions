// Reader discovery policy only: retain all course/session data and direct routes.
// Keep this separate from course SSOT so ongoing transcript repairs do not conflict.
export const UNLISTED_COURSE_IDS = Object.freeze([
  'cs-31a390d2b7f08ec2edb01da1b97e4b314d997111',
  'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770',
]);
// Tombstones only: suppress stale cached discovery entries; never resolve or redirect.
export const RETIRED_COURSE_IDS = Object.freeze([
  'chao-sheng-qian-xing-2026',
  '20261129-chaosheng-zhengxing',
]);
export function isUnlistedCourse(courseId) {
  return UNLISTED_COURSE_IDS.includes(courseId) || RETIRED_COURSE_IDS.includes(courseId);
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
