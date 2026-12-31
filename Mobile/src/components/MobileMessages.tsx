import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  Send,
  X,
} from 'lucide-react';
import { hasNewsBody, isQuestion, QUESTION, useMessages } from '../../../PC/src/hooks/useMessages';
import type { AttachmentDTO, DiscussionSummaryDTO, HolidayDTO, NewsItemDTO } from '@/types';
import { mobilePronote } from '@/services/pronote';
import { openExternalUrl } from '@/services/updater';
import { useBackHandler } from '@/utils/backButton';
import { formatDateFull, formatDateRelative, formatTime, sanitizeHtml } from '@/utils/format';
import { MobileRightToDisconnectNote } from './MobileViews';

interface MobileMessagesProps {
  news: NewsItemDTO[];
  discussions: DiscussionSummaryDTO[];
  loading: boolean;
  holidays?: HolidayDTO[];
  onMarkNewsRead: (id: string) => void;
  onNewsUpdated: (item: NewsItemDTO) => void;
  onDiscussionRead: (id: string) => void;
  onRefreshMessages: () => Promise<void>;
}

const messagesApi = {
  getNewsDetail: (id: string) => mobilePronote.getNewsDetail(id),
  acknowledgeNews: (id: string) => mobilePronote.acknowledgeNews(id),
  answerSurvey: (id: string, answers: Parameters<typeof mobilePronote.answerSurvey>[1]) =>
    mobilePronote.answerSurvey(id, answers),
  getDiscussionMessages: (id: string) => mobilePronote.getDiscussionMessages(id),
  sendDiscussionMessage: (id: string, content: string) =>
    mobilePronote.sendDiscussionReply(id, content),
};

const ErrorNote: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div
    role="alert"
    className="px-3 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200 flex items-start gap-2"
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

const Attachments: React.FC<{ files: AttachmentDTO[] }> = ({ files }) =>
  files.length === 0 ? null : (
    <div className="flex flex-wrap gap-2 pt-1">
      {files.map((file) => {
        const Icon = file.kind === 'link' ? ExternalLink : Paperclip;
        return (
          <button
            key={file.id}
            type="button"
            onClick={() => openExternalUrl(file.url)}
            className="max-w-full px-3 py-1.5 rounded-xl bg-white/[0.06] text-xs text-zinc-200 inline-flex items-center gap-1.5"
          >
            <Icon className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="truncate">{file.name}</span>
          </button>
        );
      })}
    </div>
  );

const Badge: React.FC<{ count: number; inverted?: boolean }> = ({ count, inverted }) =>
  count === 0 ? null : (
    <span
      className={`min-w-[17px] h-[17px] px-1 rounded-full text-[10px] font-extrabold flex items-center justify-center tabular-nums ${
        inverted ? 'bg-black/20 text-black' : 'bg-accent text-black'
      }`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );

/** Écran plein par-dessus l'app, fermé aussi par le bouton Retour d'Android. */
const FullScreen: React.FC<{
  title: string;
  onClose: () => void;
  footer?: React.ReactNode;
  scrollRef?: React.Ref<HTMLDivElement>;
  children: React.ReactNode;
}> = ({ title, onClose, footer, scrollRef, children }) => {
  useBackHandler(true, onClose);
  return createPortal(
    <div className="fixed inset-0 z-[60] bg-[#060608] flex flex-col safe-top safe-bottom">
      <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0">
        <h2 className="text-sm font-bold text-white truncate">{title}</h2>
        <button onClick={onClose} aria-label="Fermer" className="p-1.5 text-zinc-400">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {children}
      </div>
      {footer}
    </div>,
    document.body
  );
};

export const MobileMessages: React.FC<MobileMessagesProps> = ({
  news,
  discussions,
  loading,
  holidays,
  onMarkNewsRead,
  onNewsUpdated,
  onDiscussionRead,
  onRefreshMessages,
}) => {
  const [section, setSection] = useState<'news' | 'discussions'>('news');
  // Seuls les identifiants sont gardés : le contenu affiché suit toujours les données à jour
  const [openNewsId, setOpenNewsId] = useState<string | null>(null);
  const [openDiscussionId, setOpenDiscussionId] = useState<string | null>(null);
  const openNews = news.find((n) => n.id === openNewsId) ?? null;
  const openDiscussion = discussions.find((d) => d.id === openDiscussionId) ?? null;
  const threadRef = useRef<HTMLDivElement | null>(null);

  const messages = useMessages({
    api: messagesApi,
    openNews,
    openDiscussion,
    onMarkNewsRead,
    onNewsUpdated,
    onDiscussionRead,
    onRefreshMessages,
  });
  const { submitting, actionError, newsState, thread, threadState } = messages;

  useEffect(() => {
    if (thread && threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight;
  }, [thread]);

  const unreadNews = news.filter((n) => !n.read).length;
  const unreadDiscussions = discussions.reduce((sum, d) => sum + d.numberOfMessagesUnread, 0);

  const sections = [
    { id: 'news', label: 'Infos', icon: Bell, unread: unreadNews },
    { id: 'discussions', label: 'Messages', icon: MessageSquare, unread: unreadDiscussions },
  ] as const;

  return (
    <div className="p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-white">Infos & Messages</h1>
        <div className="p-1 rounded-xl bg-[#0D0D13] border border-white/[0.06] flex gap-1 text-xs shrink-0">
          {sections.map(({ id, label, icon: Icon, unread }) => (
            <button
              key={id}
              onClick={() => setSection(id)}
              className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1.5 ${
                section === id ? 'bg-accent text-black' : 'text-zinc-400'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
              <Badge count={unread} inverted={section === id} />
            </button>
          ))}
        </div>
      </div>

      <MobileRightToDisconnectNote holidays={holidays} />

      {section === 'news' ? (
        news.length === 0 ? (
          <div className="py-14 text-center text-xs text-zinc-500">
            {loading ? 'Chargement…' : 'Aucune info ou sondage.'}
          </div>
        ) : (
          <div className="space-y-2.5">
            {news.map((item) => (
              <button
                key={item.id}
                onClick={() => setOpenNewsId(item.id)}
                className="w-full p-3.5 rounded-2xl bg-[#0F0F17] border border-white/[0.06] text-left space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {!item.read && <span className="w-2 h-2 rounded-full bg-accent shrink-0" />}
                    <span className="text-sm font-bold text-white truncate">{item.title}</span>
                  </div>
                  <span className="text-[10.5px] text-zinc-500 shrink-0">
                    {formatDateRelative(item.creationDate)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                  <span className="truncate">{item.author}</span>
                  <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] shrink-0">
                    {item.is === 'survey' ? 'Sondage' : item.category}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )
      ) : discussions.length === 0 ? (
        <div className="py-14 text-center text-xs text-zinc-500">
          {loading ? 'Chargement…' : 'Aucune discussion.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {discussions.map((d) => (
            <button
              key={d.id}
              onClick={() => setOpenDiscussionId(d.id)}
              className="w-full p-3.5 rounded-2xl bg-[#0F0F17] border border-white/[0.06] text-left space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Badge count={d.numberOfMessagesUnread} />
                  <span className="text-sm font-bold text-white truncate">{d.subject}</span>
                </div>
                <span className="text-[10.5px] text-zinc-500 shrink-0">
                  {formatDateRelative(d.date)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                <span className="truncate">{d.creator}</span>
                {d.closed && <Lock className="w-3 h-3 text-zinc-500 shrink-0" />}
              </div>
            </button>
          ))}
        </div>
      )}

      {openNews && (
        <FullScreen title={openNews.title} onClose={() => setOpenNewsId(null)}>
          <div className="text-xs text-zinc-400">
            {openNews.author} · {formatDateFull(openNews.creationDate)}
            {openNews.isAnonymous && ' · Réponse anonyme'}
          </div>

          {newsState?.error && <ErrorNote message={newsState.error} onRetry={messages.retryNews} />}
          {newsState?.loading && !hasNewsBody(openNews) && (
            <div className="flex items-center gap-2 text-xs text-zinc-400 py-4">
              <Loader2 className="w-4 h-4 text-accent animate-spin" />
              Chargement du message…
            </div>
          )}

          {openNews.is === 'information' ? (
            <>
              {openNews.content.trim() ? (
                <div
                  className="pronote-html"
                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(openNews.content) }}
                />
              ) : openNews.attachments.length === 0 && !openNews.needsDetail ? (
                <p className="text-xs text-zinc-500 italic">
                  Aucun texte supplémentaire pour cette information.
                </p>
              ) : null}
              <Attachments files={openNews.attachments} />
              {actionError && <ErrorNote message={actionError} />}
              {openNews.needToAcknowledge &&
                (openNews.acknowledged ? (
                  <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/25 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Tu as pris connaissance de cette information
                  </div>
                ) : (
                  <button
                    onClick={messages.acknowledge}
                    disabled={submitting}
                    className="w-full py-2.5 rounded-xl bg-accent text-black text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    J'ai pris connaissance
                  </button>
                ))}
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void messages.submitSurvey();
              }}
              className="space-y-3"
            >
              {(openNews.questions ?? []).map((q) => {
                const draft = messages.draftOf(q);
                const withText = q.kind === QUESTION.text || q.choices.some((c) => c.isTextInput);
                return (
                  <div
                    key={q.id}
                    className="p-3.5 rounded-xl bg-[#101018] border border-white/[0.06] space-y-2.5"
                  >
                    {(q.fullTitle || q.title) && (
                      <div className="text-xs font-bold text-white">{q.fullTitle || q.title}</div>
                    )}
                    {q.content && (
                      <div
                        className="pronote-html"
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.content) }}
                      />
                    )}
                    {q.kind === QUESTION.multipleChoice &&
                      q.shouldRespectMaximumChoices &&
                      q.maximumChoices > 0 && (
                        <div className="text-[10.5px] text-zinc-500">
                          {q.maximumChoices} choix maximum
                        </div>
                      )}
                    {q.choices.map((c) => {
                      const selected = draft.selectedAnswers.includes(c.position);
                      return (
                        <button
                          key={c.position}
                          type="button"
                          onClick={() => messages.toggleChoice(q, c.position)}
                          className={`w-full p-2.5 rounded-xl border text-left text-xs flex items-center gap-2 ${
                            selected
                              ? 'bg-accent/15 border-accent text-white'
                              : 'bg-[#09090E] border-white/[0.06] text-zinc-300'
                          }`}
                        >
                          <Check
                            className={`w-3.5 h-3.5 shrink-0 ${selected ? 'text-accent' : 'opacity-20'}`}
                          />
                          {c.value}
                        </button>
                      );
                    })}
                    {withText && (
                      <textarea
                        rows={3}
                        maxLength={q.maximumLength > 0 ? q.maximumLength : undefined}
                        value={draft.textInputAnswer}
                        onChange={(e) => messages.updateDraft(q, { textInputAnswer: e.target.value })}
                        placeholder="Ta réponse…"
                        className="w-full px-3 py-2 rounded-xl bg-[#09090E] border border-white/[0.08] focus:border-accent/60 focus:outline-none text-xs text-white placeholder:text-zinc-500"
                      />
                    )}
                    <Attachments files={q.attachments} />
                  </div>
                );
              })}
              {actionError && <ErrorNote message={actionError} />}
              {(openNews.questions ?? []).some((q) => isQuestion(q) && q.shouldAnswer) && (
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 rounded-xl bg-accent text-black text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {(openNews.questions ?? []).some((q) => q.answered)
                    ? 'Mettre à jour mes réponses'
                    : 'Valider mes réponses'}
                </button>
              )}
            </form>
          )}
        </FullScreen>
      )}

      {openDiscussion && (
        <FullScreen
          title={openDiscussion.subject}
          onClose={() => setOpenDiscussionId(null)}
          scrollRef={threadRef}
          footer={
            <div className="shrink-0 border-t border-white/[0.06] p-3 space-y-2">
              {actionError && <ErrorNote message={actionError} />}
              {thread?.canReply ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void messages.sendReply();
                  }}
                  className="flex items-end gap-2"
                >
                  <textarea
                    rows={Math.min(5, messages.replyText.split('\n').length)}
                    value={messages.replyText}
                    onChange={(e) => messages.setReplyText(e.target.value)}
                    placeholder="Répondre…"
                    className="flex-1 px-3 py-2.5 rounded-xl bg-[#13131C] border border-white/[0.08] focus:border-accent/60 focus:outline-none text-sm text-white placeholder:text-zinc-500 resize-none"
                  />
                  <button
                    type="submit"
                    aria-label="Envoyer"
                    disabled={submitting || !messages.replyText.trim()}
                    className="h-[42px] px-3.5 rounded-xl bg-accent text-black disabled:opacity-40"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </button>
                </form>
              ) : (
                thread && (
                  <p className="text-center text-[11px] text-zinc-500">
                    {openDiscussion.closed
                      ? 'Cette discussion est fermée.'
                      : 'Tu ne peux pas répondre dans cette discussion.'}
                  </p>
                )
              )}
            </div>
          }
        >
          {threadState?.error && (
            <ErrorNote message={threadState.error} onRetry={messages.retryThread} />
          )}
          {!thread && threadState?.loading && (
            <div className="py-14 flex justify-center">
              <Loader2 className="w-5 h-5 text-accent animate-spin" />
            </div>
          )}
          {thread?.messages.length === 0 && (
            <p className="py-14 text-center text-xs text-zinc-500">Aucun message.</p>
          )}
          {thread?.messages.map((m) => (
            <div
              key={m.id}
              className={`p-3 rounded-2xl border max-w-[88%] space-y-1 ${
                m.isSelf
                  ? 'ml-auto bg-accent/15 border-accent/25'
                  : 'bg-[#12121B] border-white/[0.06]'
              }`}
            >
              <div className="flex justify-between gap-3 text-[10.5px]">
                <span className="font-semibold text-zinc-300 truncate">{m.authorName}</span>
                <span className="text-zinc-500 shrink-0">
                  {formatDateRelative(m.creationDate)} · {formatTime(m.creationDate)}
                </span>
              </div>
              <div
                className="pronote-html"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(m.content) }}
              />
              <Attachments files={m.files} />
            </div>
          ))}
        </FullScreen>
      )}
    </div>
  );
};
