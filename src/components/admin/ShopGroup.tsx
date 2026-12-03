'use client';

import { useActionState, useEffect, useRef } from 'react';

import type { FeedDeleteState, SourceActionState } from '@/app/admin/(shell)/tiendas/actions';

import { FeedDeleteResultLine, type FeedDeleteShown } from './FeedDeleteResultLine';
import {
  isNextRedirect,
  SourceRow,
  useSourceRowAction,
  type FeedDeleteView,
  type SourceRowAction,
  type SourceRowDelete,
  type SourceRowExtras,
  type SourceRowLabels,
} from './SourceRow';
import styles from './ShopGroup.module.css';

/** One feed, with every string already translated. */
export type FeedRowView = {
  id: number;
  title: string;
  meta: string;
  /** The "En pausa" line, or null. */
  note: string | null;
  approved: boolean;
  /** Approved while its shop is not. */
  paused: boolean;
  labels: SourceRowLabels;
  extras: SourceRowExtras;
  /** The delete control, or the note that says why there is none (S3.9). */
  deletion: FeedDeleteView;
};

/** The words of a delete answer, the same for every feed of the shop (S3.9). */
export type FeedDeleteText = {
  /** The shop box line when the feed no longer existed. */
  gone: string;
  refusedTitle: string;
  refusedApproved: string;
  refusedDemo: string;
  refusedClicks: string;
  failedTitle: string;
  failedBody: string;
};

/** One shop and its feeds, with every string already translated. */
export type ShopGroupView = {
  id: number;
  title: string;
  meta: string;
  /** The group note, or null. */
  note: string | null;
  approved: boolean;
  labels: SourceRowLabels;
  extras: SourceRowExtras;
  /** "Esta tienda aún no tiene feeds.", shown in the feed position when the shop has none. */
  noFeeds: string;
  deleteText: FeedDeleteText;
  feeds: FeedRowView[];
};

/** The feed delete server action (S3.9), passed down by the page. */
export type FeedDeleteAction = (previous: FeedDeleteState, form: FormData) => Promise<FeedDeleteState>;

export type ShopGroupProps = {
  shop: ShopGroupView;
  shopAction: SourceRowAction;
  feedAction: SourceRowAction;
  deleteAction: FeedDeleteAction;
};

type FeedRowProps = {
  feed: FeedRowView;
  feedAction: SourceRowAction;
  /** The shop's current action state: a newer stored result ends this feed's own feedback (#384). */
  shopResult: SourceActionState;
  deletion: SourceRowDelete;
};

const DELETE_IDLE: FeedDeleteState = { status: 'idle' };

/**
 * Binds the shop's one delete action. A failure that names no feed (a malformed request, a refused origin) or a
 * transport failure (a 500, a dropped connection) is attributed to the row whose form was submitted, read from its
 * `id` field, and never reaches the error boundary. Next's own redirect (a session that has ended) is rethrown so
 * it still navigates to sign-in.
 */
function useFeedDeleteAction(action: FeedDeleteAction) {
  const guardedAction = async (previous: FeedDeleteState, form: FormData): Promise<FeedDeleteState> => {
    const submitted = Number(form.get('id'));
    const feedId = Number.isSafeInteger(submitted) && submitted > 0 ? submitted : null;
    try {
      const result = await action(previous, form);
      if (!result || typeof result !== 'object') return previous;
      return result.status === 'failed' && result.feedId === null ? { status: 'failed', feedId } : result;
    } catch (error) {
      if (isNextRedirect(error)) throw error;
      return { status: 'failed', feedId };
    }
  };
  return useActionState(guardedAction, DELETE_IDLE);
}

/** What the shop box line shows for a delete state: a done delete or a feed that no longer existed. */
function shownInBox(state: FeedDeleteState, text: FeedDeleteText): FeedDeleteShown | null {
  if (state.status === 'deleted') return state;
  if (state.status === 'refused' && state.reason === 'gone') return { status: 'gone', text: text.gone };
  return null;
}

/** The refusal or failure a delete state says about one feed row, with its finished words, else null. */
function rowAnswer(state: FeedDeleteState, feedId: number, text: FeedDeleteText): SourceRowDelete['answer'] {
  if (state.status === 'failed' && state.feedId === feedId) {
    return { key: state, title: text.failedTitle, message: text.failedBody };
  }
  if (state.status === 'refused' && state.feedId === feedId && state.reason !== 'gone') {
    const message =
      state.reason === 'approved' ? text.refusedApproved : state.reason === 'demo' ? text.refusedDemo : text.refusedClicks;
    return { key: state, title: text.refusedTitle, message };
  }
  return null;
}

/** One feed row, bound to its own action and told its shop's current state. */
function FeedRow({ feed, feedAction, shopResult, deletion }: FeedRowProps) {
  const control = useSourceRowAction('feed', feed.id, feedAction);
  return (
    <SourceRow
      kind="feed"
      id={feed.id}
      title={feed.title}
      meta={feed.meta}
      note={feed.note}
      approved={feed.approved}
      paused={feed.paused}
      labels={feed.labels}
      extras={feed.extras}
      control={control}
      shopResult={shopResult}
      deletion={deletion}
    />
  );
}

/**
 * A shop in an outlined box, with its feeds as rows inside the same box. It holds
 * the shop row's action state, so the shop's stored result reaches its feed rows
 * in the same render (#384). It also holds the delete state of its feeds (S3.9):
 * a deleted feed's row unmounts, so its result is told here, in one line above
 * the feeds, which takes focus.
 */
export function ShopGroup({ shop, shopAction, feedAction, deleteAction }: ShopGroupProps) {
  const shopControl = useSourceRowAction('shop', shop.id, shopAction);
  const [deleteState, deleteFormAction, deletePending] = useFeedDeleteAction(deleteAction);
  const boxResult = shownInBox(deleteState, shop.deleteText);
  const lineRef = useRef<HTMLDivElement>(null);

  // A done delete or a feed that no longer existed moves focus to the line, so it is read once. Runs after the
  // rows' own focus effects (a parent's effect runs last), so the line wins.
  useEffect(() => {
    if (deleteState.status === 'deleted' || (deleteState.status === 'refused' && deleteState.reason === 'gone')) {
      lineRef.current?.focus();
    }
  }, [deleteState]);
  return (
    <li className={styles.box}>
      <div className={styles.shop}>
        <SourceRow
          kind="shop"
          id={shop.id}
          title={shop.title}
          meta={shop.meta}
          note={shop.note}
          approved={shop.approved}
          paused={false}
          labels={shop.labels}
          extras={shop.extras}
          control={shopControl}
        />
      </div>
      {boxResult ? (
        <div className={styles.feed}>
          <FeedDeleteResultLine result={boxResult} ref={lineRef} />
        </div>
      ) : null}
      {shop.feeds.length > 0 ? (
        <ul className={styles.feeds}>
          {shop.feeds.map((feed) => (
            <li key={feed.id} className={styles.feed}>
              <FeedRow
                feed={feed}
                feedAction={feedAction}
                shopResult={shopControl.state}
                deletion={{
                  view: feed.deletion,
                  formAction: deleteFormAction,
                  version: deleteState,
                  answer: rowAnswer(deleteState, feed.id, shop.deleteText),
                  pending: deletePending,
                }}
              />
            </li>
          ))}
        </ul>
      ) : (
        <div className={styles.feed} data-testid="shop-no-feeds">
          <p className={styles.none}>{shop.noFeeds}</p>
        </div>
      )}
    </li>
  );
}
