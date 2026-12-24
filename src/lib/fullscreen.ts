/**
 * Full screen for the whole page. iPhone Safari has none (only video goes full screen there): document.fullscreenEnabled
 * is missing and requestFullscreen is undefined, so a "full screen" button would do nothing. Screens show the button
 * only where it works (computers, Android, iPad with Safari 16.4 and later).
 */
export function canFullScreen(doc: Pick<Document, 'fullscreenEnabled' | 'documentElement'> | undefined = typeof document === 'undefined' ? undefined : document): boolean {
  return !!doc && doc.fullscreenEnabled === true && typeof doc.documentElement?.requestFullscreen === 'function'
}
