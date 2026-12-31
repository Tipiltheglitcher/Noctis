/** Lecture et réponses (informations, sondages, discussions), partagées par PC, Web et Android. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DiscussionSummaryDTO,
  DiscussionThreadDTO,
  NewsItemDTO,
  NewsQuestionDTO,
} from '@shared/types';

export interface MessagesApi {
  getNewsDetail: (id: string) => Promise<NewsItemDTO | null>;
  acknowledgeNews: (id: string) => Promise<boolean>;
  answerSurvey: (
    id: string,
    answers: Array<{ questionId: string; selectedAnswers?: number[]; textInputAnswer?: string }>
  ) => Promise<boolean>;
  getDiscussionMessages: (id: string) => Promise<DiscussionThreadDTO>;
  sendDiscussionMessage: (id: string, content: string) => Promise<boolean>;
}

interface Options {
  api: MessagesApi;
  /** Information affichée à l'écran, ou `null`. */
  openNews: NewsItemDTO | null;
  /** Discussion affichée à l'écran, ou `null`. */
  openDiscussion: DiscussionSummaryDTO | null;
  onMarkNewsRead: (id: string) => void;
  onNewsUpdated: (item: NewsItemDTO) => void;
  onDiscussionRead: (id: string) => void;
  onRefreshMessages: () => Promise<void>;
}

interface SurveyDraft {
  selectedAnswers: number[];
  textInputAnswer: string;
}

/** Suivi séparément pour chaque élément : passer vite de l'un à l'autre ne mélange rien. */
interface LoadState {
  loading: boolean;
  error?: string;
}

export const QUESTION = { text: 1, singleChoice: 2, multipleChoice: 3 } as const;

const messageOf = (err: unknown) =>
  err instanceof Error && err.message ? err.message : 'Une erreur est survenue. Réessaie.';

export const hasNewsBody = (item: NewsItemDTO): boolean =>
  item.is === 'information'
    ? Boolean(item.content?.trim()) || item.attachments.length > 0
    : (item.questions ?? []).some((q) => q.content?.trim() || q.choices.length > 0);

export const isQuestion = (q: NewsQuestionDTO): boolean =>
  (Object.values(QUESTION) as number[]).includes(q.kind);

const initialDraft = (q: NewsQuestionDTO): SurveyDraft => ({
  selectedAnswers: q.selectedAnswers ?? [],
  textInputAnswer: q.textInputAnswer ?? '',
});

const isAnswered = (q: NewsQuestionDTO, draft: SurveyDraft) =>
  q.kind === QUESTION.text ? draft.textInputAnswer.trim() !== '' : draft.selectedAnswers.length > 0;

export function useMessages({
  api,
  openNews,
  openDiscussion,
  onMarkNewsRead,
  onNewsUpdated,
  onDiscussionRead,
  onRefreshMessages,
}: Options) {
  const [newsStates, setNewsStates] = useState<Record<string, LoadState>>({});
  const [threads, setThreads] = useState<Record<string, DiscussionThreadDTO>>({});
  const [threadStates, setThreadStates] = useState<Record<string, LoadState>>({});
  const [surveyDrafts, setSurveyDrafts] = useState<Record<string, SurveyDraft>>({});
  /** Un brouillon par discussion : un texte commencé ne peut pas partir chez quelqu'un d'autre. */
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const busy = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const newsId = openNews?.id;
  const discussionId = openDiscussion?.id;
  useEffect(() => setActionError(null), [newsId, discussionId]);

  /** Exécute une action vers PRONOTE ; en cas d'échec, l'élève le voit (avant, rien ne s'affichait). */
  const run = async (action: () => Promise<boolean>) => {
    // Une référence et non l'état : deux appuis très rapprochés passent avant le réaffichage du bouton
    if (busy.current) return;
    busy.current = true;
    setSubmitting(true);
    setActionError(null);
    try {
      if (!(await action())) {
        setActionError("PRONOTE n'a pas accepté la demande. Actualise et réessaie.");
      }
    } catch (err) {
      setActionError(messageOf(err));
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  };

  /* ---------------- Informations et sondages ---------------- */

  const needsDetail = Boolean(openNews?.needsDetail);

  const loadNewsDetail = useCallback(
    async (id: string) => {
      setNewsStates((s) => ({ ...s, [id]: { loading: true } }));
      try {
        const full = await api.getNewsDetail(id);
        if (full) onNewsUpdated(full);
        setNewsStates((s) => ({ ...s, [id]: { loading: false } }));
      } catch (err) {
        setNewsStates((s) => ({ ...s, [id]: { loading: false, error: messageOf(err) } }));
      }
    },
    [api, onNewsUpdated]
  );

  useEffect(() => {
    if (newsId && needsDetail) void loadNewsDetail(newsId);
  }, [newsId, needsDetail, loadNewsDetail]);

  // Marqué comme lu une fois le contenu réellement affiché
  const canMarkRead = openNews !== null && !openNews.read && !needsDetail;
  useEffect(() => {
    if (canMarkRead && newsId) onMarkNewsRead(newsId);
  }, [canMarkRead, newsId, onMarkNewsRead]);

  const draftOf = (q: NewsQuestionDTO) => surveyDrafts[q.id] ?? initialDraft(q);

  const updateDraft = (q: NewsQuestionDTO, patch: Partial<SurveyDraft>) =>
    setSurveyDrafts((prev) => ({
      ...prev,
      [q.id]: { ...(prev[q.id] ?? initialDraft(q)), ...patch },
    }));

  const toggleChoice = (q: NewsQuestionDTO, position: number) => {
    const current = draftOf(q).selectedAnswers;
    if (q.kind === QUESTION.singleChoice) {
      updateDraft(q, { selectedAnswers: [position] });
      return;
    }
    let next = current.includes(position)
      ? current.filter((x) => x !== position)
      : [...current, position];
    if (q.shouldRespectMaximumChoices && q.maximumChoices > 0) next = next.slice(-q.maximumChoices);
    updateDraft(q, { selectedAnswers: next });
  };

  const acknowledge = () =>
    run(async () => {
      if (!newsId) return false;
      const ok = await api.acknowledgeNews(newsId);
      if (ok) await onRefreshMessages();
      return ok;
    });

  const submitSurvey = async () => {
    const questions = (openNews?.questions ?? []).filter(isQuestion);
    if (!newsId || !questions.some((q) => isAnswered(q, draftOf(q)))) {
      setActionError('Choisis ou écris au moins une réponse avant de valider.');
      return;
    }
    await run(async () => {
      const ok = await api.answerSurvey(
        newsId,
        questions.map((q) => ({ questionId: q.id, ...draftOf(q) }))
      );
      if (ok) await onRefreshMessages();
      return ok;
    });
  };

  /* ---------------- Discussions ---------------- */

  const loadThread = useCallback(
    async (id: string) => {
      setThreadStates((s) => ({ ...s, [id]: { loading: true } }));
      try {
        const loaded = await api.getDiscussionMessages(id);
        setThreads((t) => ({ ...t, [id]: loaded }));
        setThreadStates((s) => ({ ...s, [id]: { loading: false } }));
        onDiscussionRead(id);
      } catch (err) {
        setThreadStates((s) => ({ ...s, [id]: { loading: false, error: messageOf(err) } }));
      }
    },
    [api, onDiscussionRead]
  );

  // `messageCount` : recharge le fil ouvert quand un nouveau message arrive
  const messageCount = openDiscussion?.numberOfMessages;
  useEffect(() => {
    if (discussionId) void loadThread(discussionId);
  }, [discussionId, messageCount, loadThread]);

  const replyText = (discussionId && replyDrafts[discussionId]) || '';
  const setReplyText = (text: string) => {
    if (discussionId) setReplyDrafts((prev) => ({ ...prev, [discussionId]: text }));
  };

  const sendReply = async () => {
    const text = replyText.trim();
    if (!discussionId || !text) return;
    await run(async () => {
      const ok = await api.sendDiscussionMessage(discussionId, text);
      if (ok) {
        setReplyDrafts((prev) => ({ ...prev, [discussionId]: '' }));
        await loadThread(discussionId);
        await onRefreshMessages();
      }
      return ok;
    });
  };

  return {
    submitting,
    actionError,

    newsState: newsId ? newsStates[newsId] : undefined,
    retryNews: () => newsId && loadNewsDetail(newsId),
    draftOf,
    updateDraft,
    toggleChoice,
    acknowledge,
    submitSurvey,

    thread: discussionId ? threads[discussionId] : undefined,
    threadState: discussionId ? threadStates[discussionId] : undefined,
    retryThread: () => discussionId && loadThread(discussionId),
    replyText,
    setReplyText,
    sendReply,
  };
}
