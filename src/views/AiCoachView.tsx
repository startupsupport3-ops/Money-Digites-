import React, { useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { computeAiCoachMetrics, generateProactiveAiInsights } from '../utils/aiCoachEngine';
import { formatINR } from '../utils/finance';
import {
  Sparkles,
  ThumbsUp,
  XCircle,
  Send,
  Volume2,
  VolumeX,
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'coach';
  text: string;
  source?: 'gemini' | 'deterministic';
}

export const AiCoachView: React.FC = () => {
  const { db, language, askAiCoach, saveAiCoachFeedback } = useFinance();
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  if (!db) return null;

  const isKn = language === 'kn';
  const metrics = useMemo(() => computeAiCoachMetrics(db), [db]);
  const insights = useMemo(() => generateProactiveAiInsights(db), [db]);

  const feedbackMap = useMemo(() => {
    const map: Record<string, 'helpful' | 'dismissed'> = {};
    (db.settings.aiCoachFeedback || []).forEach((f) => {
      map[f.insightId] = f.status;
    });
    return map;
  }, [db.settings.aiCoachFeedback]);

  const speakText = (text: string) => {
    if (!readAloud || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = isKn ? 'kn-IN' : 'en-IN';
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore browser speech synthesis failures
    }
  };

  const handleAsk = async (promptText: string) => {
    const q = promptText.trim();
    if (!q || asking) return;
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: q }]);
    setQuestion('');
    setAsking(true);
    const res = await askAiCoach(q);
    setAsking(false);
    setMessages((prev) => [
      ...prev,
      { id: `c-${Date.now()}`, role: 'coach', text: res.answer, source: res.source },
    ]);
    speakText(res.answer);
  };

  const suggestedQuestions = isKn
    ? [
        'ಈ ತಿಂಗಳು ನಾನು ಎಷ್ಟು ಸುರಕ್ಷಿತವಾಗಿ ಖರ್ಚು ಮಾಡಬಹುದು?',
        'ನನ್ನ ಪ್ರಮುಖ ಖರ್ಚಿನ ವರ್ಗಗಳು ಯಾವುವು?',
        'ಬಾಕಿ ಇರುವ ಬಿಲ್‌ಗಳು ಮತ್ತು ಕಾರ್ಡ್ ಪಾವತಿ ಎಷ್ಟು?',
        'ವ್ಯಾಪಾರದ ನಿವ್ವಳ ಲಾಭ ಎಷ್ಟು?',
      ]
    : [
        'How much is safe to spend right now?',
        'What are my top expense categories this month?',
        'Do I have any budget alerts or upcoming dues?',
        'Summarize my business profit and card bills',
      ];

  return (
    <div className="space-y-6">
      <div className="luxury-hero-emerald rounded-3xl p-5 sm:p-6 text-white shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
            Personal Insights
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold font-display text-white flex items-center gap-2 mt-0.5">
            <Sparkles className="w-6 h-6 text-[#D4AF37]" />
            <span>{isKn ? 'ಸ್ಮಾರ್ಟ್ ಹಣಕಾಸು ಸಲಹೆಗಾರ (AI Coach)' : 'Smart AI Financial Coach'}</span>
          </h2>
          <p className="text-xs sm:text-sm text-emerald-100/90 mt-1">
            {isKn
              ? 'ನಿಮ್ಮ ನಿಜವಾದ ಬ್ಯಾಲೆನ್ಸ್, ಬಜೆಟ್, ಚಿಟ್ಟಿ ಮತ್ತು ವ್ಯಾಪಾರ ಡೇಟಾವನ್ನು ಆಧರಿಸಿದ ಸುರಕ್ಷಿತ ವಿಶ್ಲೇಷಣೆ.'
              : 'Live safe-to-spend insights, budget warnings & Q&A grounded strictly in your real TM Cashbook ledger.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (readAloud && typeof window !== 'undefined' && 'speechSynthesis' in window) {
              window.speechSynthesis.cancel();
            }
            setReadAloud((prev) => !prev);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition whitespace-nowrap ${
            readAloud
              ? 'border-[#D4AF37] bg-[#D4AF37] text-[#064E3B]'
              : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
          }`}
        >
          {readAloud ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          <span>{readAloud ? 'Voice Readout On' : 'Read Replies Aloud'}</span>
        </button>
      </div>

      {/* Health Snapshot KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Safe-to-Spend</p>
          <p className="text-xl font-black text-[#047857] tabular-nums mt-1">{formatINR(metrics.safeToSpend)}</p>
        </div>
        <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Liquid Cash + Bank</p>
          <p className="text-xl font-black text-[#064E3B] tabular-nums mt-1">{formatINR(metrics.totalLiquidBalance)}</p>
        </div>
        <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Upcoming Fixed Dues</p>
          <p className="text-xl font-black text-amber-700 tabular-nums mt-1">{formatINR(metrics.upcomingFixedDues)}</p>
        </div>
        <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Business Net ({metrics.monthKey})</p>
          <p className="text-xl font-black text-[#047857] tabular-nums mt-1">{formatINR(metrics.businessNetMonth)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Proactive Insights */}
        <div className="rounded-2xl aurora-glass-card p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900">
            {isKn ? 'ಪ್ರಮುಖ ಹಣಕಾಸು ಸಲಹೆಗಳು' : 'Proactive Financial Insights'}
          </h3>
          {insights.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              All insights have been reviewed. Ask any custom question on the right.
            </p>
          ) : (
            <div className="space-y-3">
              {insights.map((item) => {
                const status = feedbackMap[item.id];
                const Icon =
                  item.severity === 'critical' || item.severity === 'warning'
                    ? AlertTriangle
                    : item.severity === 'positive'
                      ? CheckCircle2
                      : Info;
                const toneClass =
                  item.severity === 'critical'
                    ? 'border-red-200 bg-red-50/70 text-red-950'
                    : item.severity === 'warning'
                      ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                      : item.severity === 'positive'
                        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                        : 'border-slate-200 bg-slate-50/80 text-slate-900';
                return (
                  <div key={item.id} className={`rounded-xl border p-3.5 space-y-2 ${toneClass}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-extrabold">{isKn ? item.titleKn : item.titleEn}</p>
                          <p className="text-xs opacity-90 mt-1 leading-relaxed">
                            {isKn ? item.bodyKn : item.bodyEn}
                          </p>
                        </div>
                      </div>
                      {item.metricValue && (
                        <span className="text-xs font-black tabular-nums shrink-0">{item.metricValue}</span>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          void saveAiCoachFeedback({
                            insightId: item.id,
                            status: 'helpful',
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold border transition ${
                          status === 'helpful'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white/80 text-slate-700 border-slate-200 hover:bg-white'
                        }`}
                      >
                        <ThumbsUp className="w-3 h-3" />
                        <span>{status === 'helpful' ? 'Helpful ✓' : 'Helpful'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void saveAiCoachFeedback({
                            insightId: item.id,
                            status: 'dismissed',
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-white/80 border border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-white"
                      >
                        <XCircle className="w-3 h-3" />
                        <span>Dismiss</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Interactive Coach Q&A */}
        <div className="rounded-2xl aurora-glass-card p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              {isKn ? 'ನಿಮ್ಮ ಹಣಕಾಸಿನ ಬಗ್ಗೆ ಪ್ರಶ್ನೆ ಕೇಳಿ' : 'Ask About Your Finances'}
            </h3>

            <div className="flex flex-wrap gap-1.5">
              {suggestedQuestions.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void handleAsk(q)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 transition text-left"
                >
                  {q}
                </button>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 min-h-[220px] max-h-80 overflow-y-auto space-y-2.5">
              {messages.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-12">
                  Pick a quick question above or type your own financial question below.
                </p>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#047857] text-white ml-8 font-medium'
                        : 'bg-white border border-[#E5E7EB] text-slate-800 mr-6'
                    }`}
                  >
                    <p>{msg.text}</p>
                  </div>
                ))
              )}
              {asking && (
                <div className="text-xs text-slate-500 italic">Analyzing your current balances and ledgers...</div>
              )}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk(question);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={isKn ? 'ಪ್ರಶ್ನೆ ಟೈಪ್ ಮಾಡಿ...' : 'Ask about spending, budgets, EMI, or savings...'}
              className="flex-1 rounded-xl border border-[#E5E7EB] px-3.5 py-2.5 text-xs sm:text-sm focus:border-[#047857] focus:outline-none"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#047857] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Ask</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
