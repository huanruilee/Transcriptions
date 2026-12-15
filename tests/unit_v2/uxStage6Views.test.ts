import {it,expect,beforeEach} from 'vitest';
import {createPinia,setActivePinia} from 'pinia';
import {loadReaderPreferences,saveReaderPreferences,READER_PERSISTENCE_KEY} from '../../src/utils/readerPersistence';
import {useUIStore} from '../../src/stores/ui';
beforeEach(()=>{localStorage.clear();setActivePinia(createPinia());});
it('migrates old preferences and corrupt values with honest defaults',()=>{
 localStorage.setItem(READER_PERSISTENCE_KEY,JSON.stringify({version:1,preferences:{theme:'zen-dark'}}));
 expect(loadReaderPreferences()).toMatchObject({theme:'zen-dark',showReviewMarks:true,showTransitionNotes:true});
 localStorage.setItem(READER_PERSISTENCE_KEY,'null');expect(loadReaderPreferences().showReviewMarks).toBe(true);
 localStorage.setItem(READER_PERSISTENCE_KEY,JSON.stringify({preferences:{showReviewMarks:'no',showTransitionNotes:0}}));expect(loadReaderPreferences().showTransitionNotes).toBe(true);
});
it('migrates legacy hidden key once and new store values take precedence',()=>{
 localStorage.setItem('transcriptions-reader:v1:transition-notes-hidden','true');
 const ui=useUIStore();expect(ui.showTransitionNotes).toBe(false);
 ui.setShowTransitionNotes(true);ui.setShowReviewMarks(false);ui.setTheme('sepia');ui.setFontSizeRatio(1.2);
 setActivePinia(createPinia());const restored=useUIStore();
 expect(restored.showTransitionNotes).toBe(true);expect(restored.showReviewMarks).toBe(false);expect(restored.theme).toBe('sepia');expect(restored.fontSizeRatio).toBe(1.2);
});
it('does not destroy playback positions when persisting view toggles',()=>{
 localStorage.setItem(READER_PERSISTENCE_KEY,JSON.stringify({version:1,positions:{'c::01':42}}));
 saveReaderPreferences({showReviewMarks:false});expect(loadReaderPreferences().showReviewMarks).toBe(false);
 expect(JSON.parse(localStorage.getItem(READER_PERSISTENCE_KEY)!).positions['c::01']).toBe(42);
});
