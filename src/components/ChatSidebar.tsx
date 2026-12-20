import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Loader2,
  Send,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  sendAiChatMessage,
  type AiChatHistoryItem,
  type ExecutedActionLog,
} from '../ai/geminiController';
import { useEditorStore } from '../store/useEditorStore';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  actions?: ExecutedActionLog[];
}

const QUICK_ACTIONS = [
  'Pasang gaya Viral + Jump-Cut + Auto-SFX',
  'Tambahkan pop-up notif di detik ke-3',
  'Ubah caption ke neon-glow hijau',
  'Sarankan 3 slot B-roll dari transkrip',
];

export function ChatSidebar({ onClose }: { onClose: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Mau ubah apa di timeline? Aku bisa ganti gaya caption, aktifkan Jump-Cut Zoom, tambah B-Roll/Motion, atau pasang Auto-SFX.',
    },
  ]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const undo = useEditorStore((s) => s.undo);
  const canUndo = useEditorStore((s) => s.past.length > 0);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  const handleSend = async (rawPrompt?: string) => {
    const prompt = (rawPrompt ?? input).trim();
    if (!prompt || isSending) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: prompt,
    };

    const history: AiChatHistoryItem[] = messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-8)
      .map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        text: m.text,
      }));

    setMessages((prev) => [...prev, userMsg]);
    if (!rawPrompt) setInput('');
    setIsSending(true);

    try {
      const result = await sendAiChatMessage(prompt, history);
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: result.replyText,
          actions: result.executedActions,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'error',
          text: err instanceof Error ? err.message : 'Gagal menghubungi Chat AI.',
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleClear = () => {
    setMessages([
      {
        id: 'welcome_reset',
        role: 'assistant',
        text: 'Percakapan dibersihkan. Kirim perintah baru kapan saja.',
      },
    ]);
  };

  return (
    <aside className="w-[320px] lg:w-[340px] shrink-0 bg-[#101318] border-l border-[#222732] flex flex-col min-h-0">
      {/* Header */}
      <div className="h-10 shrink-0 px-3.5 border-b border-[#222732] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Bot className="w-4 h-4 text-[#F59E0B] shrink-0" />
          <h2 className="text-xs font-semibold text-[#F1F5F9] truncate">Chat AI Editor</h2>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleClear}
            title="Bersihkan riwayat chat"
            aria-label="Bersihkan riwayat chat"
            className="w-7 h-7 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-[#1E232D] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Tutup Chat AI"
            aria-label="Tutup Chat AI"
            className="w-7 h-7 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-[#1E232D] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Quick-action chips */}
      <div className="px-3 py-2.5 border-b border-[#1D222C] space-y-1.5 shrink-0">
        <p className="text-[10px] font-medium text-[#64748B]">Aksi Cepat</p>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_ACTIONS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={isSending}
              onClick={() => void handleSend(chip)}
              className="px-2 py-1 rounded bg-[#181C24] hover:bg-[#232936] border border-[#2A3140] text-[11px] text-[#CBD5E1] hover:text-white text-left cursor-pointer disabled:opacity-45 transition-colors"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {/* Message stream */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {messages.map((msg) => {
          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[88%] px-3 py-2 rounded-lg bg-[#222834] text-xs text-[#F8FAFC] leading-relaxed">
                  {msg.text}
                </div>
              </div>
            );
          }

          if (msg.role === 'error') {
            return (
              <div key={msg.id} className="px-3 py-2 rounded-lg bg-[#2A1619] border border-[#7F1D1D] text-xs text-[#FCA5A5] leading-relaxed">
                {msg.text}
              </div>
            );
          }

          return (
            <div key={msg.id} className="space-y-1.5">
              <div className="px-3 py-2 rounded-lg bg-[#141820] border border-[#222732] text-xs text-[#E2E8F0] leading-relaxed">
                {msg.text}
              </div>

              {msg.actions && msg.actions.length > 0 && (
                <div className="pl-1 space-y-1">
                  {msg.actions.map((act, idx) => (
                    <div
                      key={`${msg.id}_${idx}`}
                      className="text-[10px] font-mono text-[#F59E0B] leading-tight"
                    >
                      · {act.summary}
                    </div>
                  ))}
                  {canUndo && (
                    <button
                      type="button"
                      onClick={undo}
                      className="inline-flex items-center gap-1 text-[10px] text-[#94A3B8] hover:text-white pt-0.5 cursor-pointer"
                    >
                      <Undo2 className="w-3 h-3" />
                      Undo perubahan
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {isSending && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#141820] border border-[#222732] text-xs text-[#94A3B8]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F59E0B]" />
            AI sedang memproses perintah timeline...
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend();
        }}
        className="p-3 border-t border-[#222732] shrink-0 flex items-end gap-2 bg-[#0D1015]"
      >
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder="Contoh: Ubah caption ke neon-glow hijau dan tambah KeywordCallout di detik 5"
          className="flex-1 px-2.5 py-2 rounded-md bg-[#161A22] border border-[#2A3140] focus:border-[#F59E0B] text-xs text-[#F8FAFC] placeholder-[#64748B] outline-none resize-none leading-snug"
        />
        <button
          type="submit"
          disabled={!input.trim() || isSending}
          aria-label="Kirim perintah ke AI"
          className="w-9 h-9 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0D10] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </aside>
  );
}
