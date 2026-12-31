import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  MessageSquare,
  Paperclip,
  ExternalLink,
  Send,
  Loader2,
  Inbox,
  Lock,
  CheckCircle2,
  ClipboardList,
  Check,
  AlertCircle,
} from 'lucide-react';
import type { DiscussionSummaryDTO, HolidayDTO, NewsItemDTO } from '@shared/types';
import { hasNewsBody, QUESTION, useMessages, type MessagesApi } from '../hooks/useMessages';
import { formatDateFull, formatDateRelative, formatTime, sanitizeHtml } from '@/utils/format';
import { RightToDisconnectNote } from '../components/RightToDisconnectNote';

interface MessagesViewProps {
  news: NewsItemDTO[];
  discussions: DiscussionSummaryDTO[];
  loading: boolean;
  holidays?: HolidayDTO[];
  onMarkNewsRead: (id: string) => void;
  onNewsUpdated: (item: NewsItemDTO) => void;
  onDiscussionRead: (id: string) => void;
  onRefreshMessages: () => Promise<void>;
}

const messagesApi: MessagesApi = {
  getNewsDetail: (id) => window.pronoteAPI.data.getNewsDetail(id),
  acknowledgeNews: (id) => window.pronoteAPI.data.acknowledgeNews(id),
  answerSurvey: (id, answers) => window.pronoteAPI.data.answerSurvey(id, answers),
  getDiscussionMessages: (id) => window.pronoteAPI.data.getDiscussionMessages(id),
  sendDiscussionMessage: (id, content) => window.pronoteAPI.data.sendDiscussionMessage(id, content),
};

const InlineError: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div
    role="alert"
    className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200 flex items-start gap-2"
  >
    <AlertCircle className="w-4 h-4 shrink-0 text-rose-300" />
    <span className="flex-1 leading-relaxed">{message}</span>
    {onRetry && (
      <button type="button" onClick={onRetry} className="font-semibold underline underline-offset-2">
        Réessayer
      </button>
    )}
  </div>
);

export const MessagesView: React.FC<MessagesViewProps> = ({
  news,
  discussions,
  loading,
  holidays,
  onMarkNewsRead,
  onNewsUpdated,
  onDiscussionRead,
  onRefreshMessages,
}) => {
  const [subTab, setSubTab] = useState<'news' | 'discussions'>('news');
  const [newsFilter, setNewsFilter] = useState<'all' | 'information' | 'survey'>('all');
  const [selectedNewsId, setSelectedNewsId] = useState<string | null>(null);
  const [selectedDiscussionId, setSelectedDiscussionId] = useState<string | null>(null);

  const threadRef = useRef<HTMLDivElement | null>(null);

  const filteredNews = useMemo(
    () => (newsFilter === 'all' ? news : news.filter((n) => n.is === newsFilter)),
    [news, newsFilter]
  );
  const selectedNews = filteredNews.find((n) => n.id === selectedNewsId) ?? null;
  const selectedDiscussion = discussions.find((d) => d.id === selectedDiscussionId) ?? null;

  // Sélection figée : l'arrivée d'un nouveau message ne change pas ce que l'élève est en train de lire
  useEffect(() => {
    if (!selectedNews && filteredNews.length > 0) setSelectedNewsId(filteredNews[0].id);
  }, [selectedNews, filteredNews]);
  useEffect(() => {
    if (!selectedDiscussion && discussions.length > 0) setSelectedDiscussionId(discussions[0].id);
  }, [selectedDiscussion, discussions]);

  const {
    submitting, actionError, newsState, retryNews, draftOf, updateDraft, toggleChoice, acknowledge,
    submitSurvey, thread, threadState, retryThread, replyText, setReplyText, sendReply,
  } = useMessages({
    api: messagesApi,
    openNews: subTab === 'news' ? selectedNews : null,
    openDiscussion: subTab === 'discussions' ? selectedDiscussion : null,
    onMarkNewsRead,
    onNewsUpdated,
    onDiscussionRead,
    onRefreshMessages,
  });

  useEffect(() => {
    // Ouvrir le fil sur le dernier message
    if (thread && threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight;
  }, [thread]);

  const unreadNews = news.filter((n) => !n.read).length;
  const unreadDiscussions = discussions.reduce((s, d) => s + d.numberOfMessagesUnread, 0);
  const surveyCount = news.filter((n) => n.is === 'survey').length;

  return (
    <div className="lg:h-full flex flex-col p-4 sm:p-5 lg:p-6 gap-4 animate-fade-in">
      {/* Header + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold text-white tracking-tight">
            Informations, Sondages & Messages
          </h1>
          {loading && <Loader2 className="w-4 h-4 text-accent animate-spin" />}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === 'news' && (
            <div className="p-1 rounded-xl bg-[#0D0D12] border border-white/[0.06] flex items-center gap-1 text-[11.5px]">
              {(
                [
                  { id: 'all', label: `Tout (${news.length})` },
                  { id: 'information', label: `Infos (${news.length - surveyCount})` },
                  { id: 'survey', label: `Sondages (${surveyCount})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setNewsFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-all ${
                    newsFilter === f.id
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          <div className="p-1 rounded-xl bg-[#0D0D12] border border-white/[0.06] flex items-center gap-1 text-xs">
            <button
              onClick={() => setSubTab('news')}
              className={`px-3.5 py-1.5 rounded-lg font-medium flex items-center gap-2 transition-all ${
                subTab === 'news'
                  ? 'bg-accent text-black font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Infos & Sondages</span>
              {unreadNews > 0 && (
                <span
                  className={`min-w-[18px] h-[18px] px-1.5 rounded-full text-[10.5px] font-bold flex items-center justify-center tabular-nums ${
                    subTab === 'news' ? 'bg-black/20 text-black' : 'bg-accent text-black'
                  }`}
                >
                  {unreadNews > 99 ? '99+' : unreadNews}
                </span>
              )}
            </button>

            <button
              onClick={() => setSubTab('discussions')}
              className={`px-3.5 py-1.5 rounded-lg font-medium flex items-center gap-2 transition-all ${
                subTab === 'discussions'
                  ? 'bg-accent text-black font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Discussions</span>
              {unreadDiscussions > 0 && (
                <span
                  className={`min-w-[18px] h-[18px] px-1.5 rounded-full text-[10.5px] font-bold flex items-center justify-center tabular-nums ${
                    subTab === 'discussions' ? 'bg-black/20 text-black' : 'bg-accent text-black'
                  }`}
                >
                  {unreadDiscussions > 99 ? '99+' : unreadDiscussions}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Droit à la déconnexion info */}
      <RightToDisconnectNote holidays={holidays} className="shrink-0" />

      {/* Split Pane */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left List */}
        <div className="lg:col-span-4 max-h-[38vh] lg:max-h-none rounded-2xl bg-[#0C0C11] border border-white/[0.06] overflow-y-auto divide-y divide-white/[0.05]">
          {subTab === 'news' ? (
            filteredNews.length === 0 ? (
              <div className="py-16 text-center text-xs text-zinc-500">
                <Inbox className="w-8 h-8 text-zinc-700 mx-auto mb-2" />
                {loading ? 'Chargement…' : 'Aucune information ou sondage publié.'}
              </div>
            ) : (
              filteredNews.map((item) => {
                const active = selectedNews?.id === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setSelectedNewsId(item.id)}
                    className={`w-full p-4 text-left transition-colors ${
                      active ? 'bg-accent/12' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {!item.read && (
                          <span className="w-2 h-2 rounded-full bg-accent shrink-0" />
                        )}
                        <span className="text-[13.5px] font-semibold text-white truncate">
                          {item.title}
                        </span>
                      </div>
                      <span className="text-[11px] text-zinc-500 shrink-0">
                        {formatDateRelative(item.creationDate)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between mt-1.5 text-[11.5px] text-zinc-400">
                      <span className="truncate">{item.author}</span>
                      <div className="flex items-center gap-1.5 shrink-0 ml-2">
                        {item.is === 'survey' && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                            Sondage
                          </span>
                        )}
                        <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-[10px] text-zinc-400">
                          {item.category}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )
          ) : discussions.length === 0 ? (
            <div className="py-16 text-center text-xs text-zinc-500">
              <Inbox className="w-8 h-8 text-zinc-700 mx-auto mb-2" />
              {loading ? 'Chargement…' : 'Aucune discussion.'}
            </div>
          ) : (
            discussions.map((d) => {
              const active = selectedDiscussion?.id === d.id;
              return (
                <button
                  key={d.id}
                  onClick={() => setSelectedDiscussionId(d.id)}
                  className={`w-full p-4 text-left transition-colors ${
                    active ? 'bg-accent/12' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {d.numberOfMessagesUnread > 0 && (
                        <span className="w-2 h-2 rounded-full bg-accent shrink-0" />
                      )}
                      <span className="text-[13.5px] font-semibold text-white truncate">
                        {d.subject}
                      </span>
                    </div>
                    <span className="text-[11px] text-zinc-500 shrink-0">
                      {formatDateRelative(d.date)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-1.5 text-[11.5px] text-zinc-400">
                    <span className="truncate">{d.creator}</span>
                    <span className="text-[11px] text-zinc-500 shrink-0 ml-2">
                      {d.numberOfMessages} msg
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Detail Pane */}
        <div className="lg:col-span-8 rounded-2xl bg-[#0D0D13] border border-white/[0.06] flex flex-col overflow-hidden">
          {subTab === 'news' ? (
            selectedNews ? (
              <div className="flex-1 overflow-y-auto p-6 space-y-5">
                <div className="pb-4 border-b border-white/[0.06]">
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    {selectedNews.is === 'survey' ? (
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1">
                        <ClipboardList className="w-3 h-3" /> Sondage
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-accent/15 text-accent text-[11px] font-semibold">
                        Information
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-md bg-white/[0.06] text-zinc-300 text-[11px]">
                      {selectedNews.category}
                    </span>
                    <span className="text-xs text-zinc-500">
                      {formatDateFull(selectedNews.creationDate)}
                    </span>
                    {selectedNews.isAnonymous && (
                      <span className="text-[11px] text-zinc-400">· Réponse anonyme</span>
                    )}
                  </div>
                  <h2 className="text-lg font-bold text-white">{selectedNews.title}</h2>
                  <p className="text-xs text-zinc-400 mt-1">De : {selectedNews.author}</p>
                </div>

                {newsState?.error && (
                  <InlineError message={newsState.error} onRetry={retryNews} />
                )}

                {/* Texte déjà connu : affiché tout de suite pendant la mise à jour */}
                {newsState?.loading && !hasNewsBody(selectedNews) && (
                  <div className="space-y-2.5 py-2">
                    <div className="flex items-center gap-2 text-xs text-zinc-400">
                      <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
                      <span>Chargement du message…</span>
                    </div>
                    <div className="h-4 w-5/6 rounded bg-white/[0.04] animate-pulse" />
                    <div className="h-4 w-3/4 rounded bg-white/[0.04] animate-pulse" />
                    <div className="h-4 w-2/3 rounded bg-white/[0.04] animate-pulse" />
                  </div>
                )}

                {/* Information Body */}
                {selectedNews.is === 'information' && (
                  <>
                    {selectedNews.content?.trim() ? (
                      <div
                        className="pronote-html"
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(selectedNews.content) }}
                      />
                    ) : selectedNews.attachments.length === 0 && !selectedNews.needsDetail ? (
                      <p className="text-xs text-zinc-500 italic">
                        Aucun texte supplémentaire pour cette information.
                      </p>
                    ) : null}

                    {selectedNews.needToAcknowledge && (
                      <div className="pt-2">
                        {selectedNews.acknowledged ? (
                          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/25 text-xs font-semibold text-emerald-300">
                            <CheckCircle2 className="w-4 h-4" />
                            Tu as pris connaissance de cette information
                          </div>
                        ) : (
                          <button
                            onClick={acknowledge}
                            disabled={submitting}
                            className="px-4 py-2 rounded-xl bg-accent text-black text-xs font-semibold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
                          >
                            {submitting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            J'ai pris connaissance
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* Survey Interactive Body */}
                {selectedNews.is === 'survey' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitSurvey();
                    }}
                    className="space-y-4"
                  >
                    {(selectedNews.questions ?? []).map((q, idx) => {
                      const draft = draftOf(q);
                      const isUnique = q.kind === QUESTION.singleChoice;
                      const isMultiple = q.kind === QUESTION.multipleChoice;
                      const isText = q.kind === QUESTION.text;

                      return (
                        <div
                          key={q.id || idx}
                          className="p-4 rounded-xl bg-[#13131C] border border-white/[0.06] space-y-3"
                        >
                          {(q.fullTitle || q.title) && (
                            <div className="text-sm font-semibold text-white">
                              {q.fullTitle || q.title}
                            </div>
                          )}
                          {q.content && (
                            <div
                              className="pronote-html text-[13px]"
                              dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.content) }}
                            />
                          )}

                          {(isUnique || isMultiple) && q.choices.length > 0 && (
                            <div className="space-y-2 pt-1">
                              {q.choices.map((c) => {
                                const selected = draft.selectedAnswers.includes(c.position);
                                return (
                                  <button
                                    key={c.position}
                                    type="button"
                                    onClick={() => toggleChoice(q, c.position)}
                                    className={`w-full px-3.5 py-2.5 rounded-xl border text-left text-xs flex items-center gap-3 transition-all ${
                                      selected
                                        ? 'bg-accent/15 border-accent/45 text-white font-medium'
                                        : 'bg-[#0C0C12] border-white/[0.06] text-zinc-300 hover:border-white/[0.14]'
                                    }`}
                                  >
                                    <span
                                      className={`w-4 h-4 ${
                                        isUnique ? 'rounded-full' : 'rounded'
                                      } border flex items-center justify-center shrink-0 ${
                                        selected
                                          ? 'bg-accent border-accent text-black'
                                          : 'border-zinc-600'
                                      }`}
                                    >
                                      {selected && <Check className="w-3 h-3" />}
                                    </span>
                                    <span>{c.value}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {(isText || q.choices.some((c) => c.isTextInput)) && (
                            <textarea
                              rows={3}
                              maxLength={q.maximumLength > 0 ? q.maximumLength : undefined}
                              value={draft.textInputAnswer}
                              onChange={(e) => updateDraft(q, { textInputAnswer: e.target.value })}
                              placeholder="Ta réponse…"
                              className="w-full px-3 py-2 rounded-xl bg-[#0C0C12] border border-white/[0.08] focus:border-accent/60 focus:outline-none text-xs text-white placeholder:text-zinc-500"
                            />
                          )}
                        </div>
                      );
                    })}

                    {(selectedNews.questions ?? []).some((q) => q.shouldAnswer) && (
                      <button
                        type="submit"
                        disabled={submitting}
                        className="px-4 py-2 rounded-xl bg-accent text-black text-xs font-semibold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
                      >
                        {submitting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        {(selectedNews.questions ?? []).some((q) => q.answered)
                          ? 'Mettre à jour mes réponses'
                          : 'Valider mes réponses'}
                      </button>
                    )}
                  </form>
                )}

                {actionError && <InlineError message={actionError} />}

                {selectedNews.attachments.length > 0 && (
                  <div className="pt-4 border-t border-white/[0.06] space-y-2">
                    <div className="text-xs font-semibold text-zinc-400">Pièces jointes</div>
                    <div className="flex flex-wrap gap-2">
                      {selectedNews.attachments.map((att) => (
                        <button
                          key={att.id}
                          onClick={() => window.pronoteAPI.system.openExternal(att.url)}
                          className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-zinc-200 inline-flex items-center gap-1.5"
                        >
                          {att.kind === 'link' ? (
                            <ExternalLink className="w-3.5 h-3.5 text-accent" />
                          ) : (
                            <Paperclip className="w-3.5 h-3.5 text-accent" />
                          )}
                          <span>{att.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
                Sélectionne une information ou un sondage à gauche.
              </div>
            )
          ) : selectedDiscussion ? (
            <>
              <div className="px-6 py-4 border-b border-white/[0.06] shrink-0 flex items-center justify-between">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-white truncate">
                    {selectedDiscussion.subject}
                  </h2>
                  <p className="text-xs text-zinc-400 truncate">{selectedDiscussion.creator}</p>
                </div>
                {selectedDiscussion.closed && (
                  <span className="px-2.5 py-1 rounded-lg bg-white/[0.05] text-xs text-zinc-400 flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Fermée
                  </span>
                )}
              </div>

              <div ref={threadRef} className="flex-1 overflow-y-auto p-5 space-y-3">
                {threadState?.error && (
                  <InlineError
                    message={threadState.error}
                    onRetry={retryThread}
                  />
                )}
                {!thread ? (
                  threadState?.loading && (
                    <div className="flex items-center justify-center py-12">
                      <Loader2 className="w-5 h-5 text-accent animate-spin" />
                    </div>
                  )
                ) : thread.messages.length === 0 ? (
                  <div className="text-center text-xs text-zinc-500 py-12">
                    Aucun message dans cette conversation.
                  </div>
                ) : (
                  thread.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-4 rounded-2xl border max-w-[85%] ${
                        m.isSelf
                          ? 'ml-auto bg-accent/15 border-accent/25'
                          : 'bg-[#14141C] border-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-4 mb-1.5 text-[11px]">
                        <span className="font-semibold text-zinc-200">{m.authorName}</span>
                        <span className="text-zinc-500">
                          {formatDateRelative(m.creationDate)} · {formatTime(m.creationDate)}
                        </span>
                      </div>
                      <div
                        className="pronote-html"
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(m.content) }}
                      />
                      {m.files.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {m.files.map((f) => (
                            <button
                              key={f.id}
                              onClick={() => window.pronoteAPI.system.openExternal(f.url)}
                              className="px-2.5 py-1 rounded-lg bg-black/30 hover:bg-black/50 text-[11px] text-zinc-200 inline-flex items-center gap-1"
                            >
                              <Paperclip className="w-3 h-3 text-accent" />
                              {f.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              {actionError && (
                <div className="px-3.5 pb-2 shrink-0">
                  <InlineError message={actionError} />
                </div>
              )}
              {thread?.canReply && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendReply();
                  }}
                  className="p-3.5 border-t border-white/[0.06] bg-[#0A0A0F] flex items-center gap-2.5 shrink-0"
                >
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Écrire une réponse…"
                    className="flex-1 px-4 py-2.5 rounded-xl bg-[#14141C] border border-white/[0.07] focus:border-accent/60 focus:outline-none text-sm text-white placeholder:text-zinc-500"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !replyText.trim()}
                    className="px-4 py-2.5 rounded-xl bg-accent text-black font-semibold text-xs flex items-center gap-1.5 disabled:opacity-40"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Envoyer</span>
                  </button>
                </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
              Sélectionne une discussion à gauche.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
