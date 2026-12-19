import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight, Bot, CalendarDays, Copy, Lock, MessageSquare, RefreshCw, Send,
  ShieldCheck, Sparkles, Trash2, Users, Wallet, Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, timeFmt, titleCase } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, InfoBanner, PageHeader, PageLoader, SectionHeader,
} from '../components/ui';

const rolePrompts = {
  resident: [
    { icon: Wallet, text: 'What is my maintenance due?' },
    { icon: Users, text: 'How do I pre-approve a visitor?' },
    { icon: CalendarDays, text: 'Show me available amenities' },
    { icon: ShieldCheck, text: 'What are the society rules?' },
  ],
  tenant: [
    { icon: Wallet, text: 'What is my maintenance due?' },
    { icon: Users, text: 'How do I pre-approve a visitor?' },
    { icon: CalendarDays, text: 'Show me available amenities' },
    { icon: ShieldCheck, text: 'Show emergency contacts' },
  ],
  guard: [
    { icon: Users, text: 'How is gate traffic today?' },
    { icon: ShieldCheck, text: 'What are the gate rules?' },
    { icon: Zap, text: 'Show emergency contacts' },
    { icon: MessageSquare, text: 'What are the society rules?' },
  ],
  admin: [
    { icon: Wallet, text: 'What is the outstanding maintenance?' },
    { icon: ShieldCheck, text: 'How is gate traffic today?' },
    { icon: Users, text: 'How do I pre-approve a visitor?' },
    { icon: CalendarDays, text: 'Show me available amenities' },
  ],
  committee: [
    { icon: Wallet, text: 'What is the outstanding maintenance?' },
    { icon: ShieldCheck, text: 'How is gate traffic today?' },
    { icon: MessageSquare, text: 'What are the society rules?' },
    { icon: Users, text: 'Show emergency contacts' },
  ],
  superadmin: [
    { icon: ShieldCheck, text: 'What are the society rules?' },
    { icon: Wallet, text: 'What is the outstanding maintenance?' },
    { icon: Users, text: 'How do I pre-approve a visitor?' },
    { icon: CalendarDays, text: 'Show me available amenities' },
  ],
};

function FormattedText({ text }) {
  const lines = String(text || '').split('\n');
  return (
    <div className="space-y-1">
      {lines.map((line, index) => {
        if (!line.trim()) return <div key={index} className="h-1" />;
        const bullet = line.trimStart().startsWith('•') || line.trimStart().startsWith('- ');
        const content = line.trimStart().replace(/^[-•]\s?/, '');
        const parts = content.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
        return (
          <p key={index} className={cn('text-[12px] leading-relaxed', bullet ? 'flex gap-1.5' : '')}>
            {bullet ? <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-brand-500" /> : null}
            <span>
              {parts.map((part, partIndex) => (
                part.startsWith('**') && part.endsWith('**')
                  ? <strong key={partIndex} className="font-extrabold text-slate-900">{part.slice(2, -2)}</strong>
                  : <span key={partIndex}>{part}</span>
              ))}
            </span>
          </p>
        );
      })}
    </div>
  );
}

function TypingDots() {
  return (
    <div className="flex items-center gap-1 py-1">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-500"
          style={{ animationDelay: `${i * 120}ms` }}
        />
      ))}
      <span className="ml-1 text-[9.5px] font-medium text-slate-400">Niva is thinking…</span>
    </div>
  );
}

export default function Assistant() {
  const { user, toast, systemPulse } = useApp();
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState('');
  const bottomRef = useRef(null);
  const inputRef = useRef(null);

  const greeting = useCallback(() => {
    const first = user?.name?.split(' ')[0] || 'there';
    const role = titleCase(user?.role || 'resident');
    return `Hi ${first} 👋 I'm **Niva**, your society's local AI assistant. I can see verified data for ${user?.society_name || 'your society'} as a **${role}**.\n\nAsk me about maintenance dues, visitor approvals, amenities, complaints, parking, notices, rules or emergency contacts.`;
  }, [user]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const data = await api.get('/ai/meta');
        if (!mounted) return;
        setMeta(data);
      } catch {
        /* meta is optional */
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    setMessages((prev) => {
      if (prev.length) return prev;
      return [{ id: 'welcome', role: 'assistant', text: greeting(), time: new Date().toISOString() }];
    });
  }, [greeting]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  const suggestions = meta?.suggestions || [
    'What is my maintenance due?',
    'How do I pre-approve a visitor?',
    'Show me available amenities',
    'Show emergency contacts',
  ];

  const prompts = rolePrompts[user?.role] || rolePrompts.resident;

  const send = async (raw) => {
    const text = String(raw ?? input).trim();
    if (!text || sending) return;
    const userMessage = { id: `u-${Date.now()}`, role: 'user', text, time: new Date().toISOString() };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setSending(true);
    try {
      const result = await api.post('/ai/chat', { message: text });
      setMessages((prev) => [...prev, {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: result.reply,
        suggestions: result.suggestions || [],
        intent: result.intent,
        confidence: result.confidence,
        poweredBy: result.poweredBy,
        time: new Date().toISOString(),
      }]);
    } catch (err) {
      setMessages((prev) => [...prev, {
        id: `e-${Date.now()}`,
        role: 'assistant',
        text: `I couldn't reach the society engine just now. ${err.message || 'Please try again.'}`,
        time: new Date().toISOString(),
        error: true,
      }]);
      toast(err.message, 'error');
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const copy = async (message) => {
    try {
      await navigator.clipboard?.writeText(message.text);
      setCopied(message.id);
      toast('Answer copied', 'info');
      setTimeout(() => setCopied(''), 1800);
    } catch {
      toast('Could not copy this answer', 'error');
    }
  };

  const clearChat = () => {
    setMessages([{ id: 'welcome', role: 'assistant', text: greeting(), time: new Date().toISOString() }]);
    setInput('');
    toast('Conversation cleared', 'info');
  };

  if (loading) return <PageLoader rows={2} />;

  const latestAssistant = [...messages].reverse().find((m) => m.role === 'assistant' && !m.error);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Niva AI"
        title="Your Society Assistant"
        description="Ask in plain language. Niva answers from live society data using a local AI engine — no external API keys and no data leaves your server."
        actions={
          <>
            <Button variant="secondary" icon={Trash2} onClick={clearChat}>New chat</Button>
            <Button variant="secondary" icon={RefreshCw} onClick={() => setMessages([{ id: `welcome-${Date.now()}`, role: 'assistant', text: greeting(), time: new Date().toISOString() }])}>Reset</Button>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Card className="flex min-h-[560px] flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-brand-50/70 to-white px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-ink-900 text-brand-300">
                <Bot className="h-5 w-5" />
                <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" />
              </span>
              <div>
                <p className="text-[13px] font-extrabold text-slate-900">Niva <span className="ml-1 rounded bg-brand-50 px-1 py-0.5 text-[8px] font-bold uppercase tracking-wider text-brand-700">online</span></p>
                <p className="text-[9.5px] text-slate-500">Local AI · society-scoped · answers in seconds</p>
              </div>
            </div>
            <Badge variant="brand"><Sparkles className="h-3 w-3" /> {user?.society_code || 'Society'} verified</Badge>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto bg-[#fbfdfc] px-4 py-4 sm:px-5" style={{ maxHeight: 'calc(100vh - 330px)', minHeight: 360 }}>
            {messages.map((message) => {
              const isUser = message.role === 'user';
              return (
                <div key={message.id} className={cn('flex items-start gap-2.5', isUser && 'flex-row-reverse')}>
                  {isUser ? (
                    <Avatar name={user?.name} src={user?.avatar} size="sm" />
                  ) : (
                    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', message.error ? 'bg-rose-50 text-rose-600' : 'bg-ink-900 text-brand-300')}>
                      <Bot className="h-4 w-4" />
                    </span>
                  )}
                  <div className={cn('max-w-[85%] sm:max-w-[78%]', isUser && 'text-right')}>
                    <div className={cn(
                      'inline-block rounded-2xl px-3.5 py-2.5 text-left shadow-sm',
                      isUser ? 'rounded-tr-sm bg-brand-600 text-white' : message.error ? 'rounded-tl-sm border border-rose-100 bg-rose-50/70' : 'rounded-tl-sm border border-slate-100 bg-white'
                    )}>
                      {isUser ? (
                        <p className="whitespace-pre-wrap text-[12px] leading-relaxed">{message.text}</p>
                      ) : (
                        <FormattedText text={message.text} />
                      )}
                    </div>
                    <div className={cn('mt-1 flex items-center gap-2 text-[8px] font-medium text-slate-400', isUser && 'justify-end')}>
                      <span>{timeFmt(message.time)}</span>
                      {!isUser && !message.error ? (
                        <>
                          {message.intent && message.intent !== 'fallback' ? <span className="capitalize">· {message.intent.replace(/_/g, ' ')}</span> : null}
                          {message.confidence ? <span>· {Math.round(message.confidence * 100)}% confidence</span> : null}
                          <button onClick={() => copy(message)} className="flex items-center gap-0.5 font-bold text-brand-700 hover:underline">
                            {copied === message.id ? 'Copied' : <><Copy className="h-2.5 w-2.5" /> Copy</>}
                          </button>
                        </>
                      ) : null}
                    </div>

                    {!isUser && message.suggestions?.length ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {message.suggestions.slice(0, 4).map((suggestion) => (
                          <button
                            key={suggestion}
                            onClick={() => send(suggestion)}
                            className="rounded-full border border-brand-100 bg-brand-50/60 px-2.5 py-1 text-[9px] font-semibold text-brand-800 transition hover:border-brand-300 hover:bg-brand-50"
                          >
                            {suggestion}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
            {sending ? (
              <div className="flex items-start gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink-900 text-brand-300"><Bot className="h-4 w-4" /></span>
                <div className="rounded-2xl rounded-tl-sm border border-slate-100 bg-white px-3.5 py-2.5 shadow-sm"><TypingDots /></div>
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>

          <div className="border-t border-slate-100 bg-white p-3 sm:p-4">
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                maxLength={500}
                placeholder="Ask Niva anything about your society…"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                className="textarea min-h-[44px] max-h-28 flex-1 resize-none py-3 text-[12px]"
              />
              <Button className="h-11 shrink-0" icon={Send} loading={sending} disabled={!input.trim()} onClick={() => send()}>
                Send
              </Button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
              <p className="text-[8.5px] text-slate-400">Enter to send · Shift + Enter for a new line · answers use live society data</p>
              <span className="flex items-center gap-1 text-[8.5px] font-semibold text-slate-400"><Lock className="h-2.5 w-2.5" /> Private to your society</span>
            </div>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="card-pad">
            <SectionHeader title="Try asking" subtitle="Personalised for your role" />
            <div className="space-y-1.5">
              {prompts.map((prompt) => (
                <button
                  key={prompt.text}
                  onClick={() => send(prompt.text)}
                  className="group flex w-full items-center gap-2 rounded-xl border border-slate-100 px-2.5 py-2 text-left transition hover:border-brand-200 hover:bg-brand-50/40"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><prompt.icon className="h-3.5 w-3.5" /></span>
                  <span className="min-w-0 flex-1 text-[10px] font-semibold leading-snug text-slate-600 group-hover:text-slate-900">{prompt.text}</span>
                  <ArrowRight className="h-3 w-3 shrink-0 text-slate-300 group-hover:text-brand-600" />
                </button>
              ))}
            </div>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="What Niva can do" subtitle={meta?.tagline || 'Society intelligence, on demand'} />
            <div className="space-y-2.5">
              {(meta?.capabilities || []).map((capability) => (
                <div key={capability} className="flex items-start gap-2">
                  <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-brand-600" />
                  <p className="text-[10px] leading-relaxed text-slate-500">{capability}</p>
                </div>
              ))}
            </div>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Popular questions" subtitle="Tap to ask instantly" />
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  onClick={() => send(suggestion)}
                  className="rounded-full border border-slate-200 px-2.5 py-1 text-[9px] font-semibold text-slate-600 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </Card>

          {latestAssistant?.poweredBy ? (
            <div className="rounded-2xl border border-brand-100 bg-gradient-to-br from-brand-50/80 to-white p-3.5">
              <p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-brand-700"><Zap className="h-3 w-3" /> Powered locally</p>
              <p className="mt-1 text-[9.5px] leading-relaxed text-slate-500">
                {latestAssistant.poweredBy}. Intent detection, risk scoring and forecasting run on the same Node.js server — no third-party AI service, no API key.
              </p>
            </div>
          ) : null}
        </div>
      </div>

      <InfoBanner tone="info" icon={ShieldCheck} title="Answers are advisory">
        Niva can read bills, complaints, visitor history and society settings for your role. It never exposes another resident&apos;s private data. For an emergency, use the SOS screen and call 112.
      </InfoBanner>
    </div>
  );
}
