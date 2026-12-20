import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { ChatSidebar } from './components/ChatSidebar';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { Timeline } from './components/Timeline';
import { TopBar } from './components/TopBar';
import { VideoStage } from './components/VideoStage';
import { useEditorStore } from './store/useEditorStore';

function NoticeToast() {
  const notice = useEditorStore((s) => s.notice);
  const clearNotice = useEditorStore((s) => s.clearNotice);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(clearNotice, 4500);
    return () => window.clearTimeout(timer);
  }, [notice, clearNotice]);

  if (!notice) return null;

  const icon =
    notice.type === 'success' ? (
      <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
    ) : notice.type === 'error' ? (
      <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0" />
    ) : (
      <Info className="w-4 h-4 text-[#F59E0B] shrink-0" />
    );

  return (
    <div
      role="status"
      className="fixed bottom-[284px] left-1/2 -translate-x-1/2 z-50 max-w-md px-3.5 py-2 rounded-md bg-[#161B24] border border-[#2E3646] shadow-lg flex items-center gap-2.5 text-xs text-[#F1F5F9]"
    >
      {icon}
      <span className="leading-snug">{notice.message}</span>
      <button
        type="button"
        onClick={clearNotice}
        aria-label="Tutup notifikasi"
        className="text-[#64748B] hover:text-white cursor-pointer ml-1"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export default function App() {
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isEditingField) return;

      const store = useEditorStore.getState();

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        store.togglePlay();
        return;
      }

      if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        store.splitAtPlayhead();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (store.selectedItem) {
          e.preventDefault();
          store.deleteSelectedItem(true);
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        store.setCurrentTime(store.currentTimeSec - (e.shiftKey ? 1 : 0.1));
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        store.setCurrentTime(store.currentTimeSec + (e.shiftKey ? 1 : 0.1));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0B0D10] text-[#F1F5F9]">
      <TopBar
        isChatOpen={isChatOpen}
        onToggleChat={() => setIsChatOpen((prev) => !prev)}
        onOpenExport={() => setIsExportOpen(true)}
      />

      <main className="flex-1 min-h-0 flex overflow-hidden">
        <VideoStage />
        {isChatOpen ? (
          <ChatSidebar onClose={() => setIsChatOpen(false)} />
        ) : (
          <InspectorPanel />
        )}
      </main>

      <Timeline />
      {isExportOpen && <ExportModal onClose={() => setIsExportOpen(false)} />}
      <NoticeToast />
    </div>
  );
}
