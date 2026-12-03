'use client';

import { useActionState, useEffect, useRef, useState } from 'react';

import type { SourceActionState } from '@/app/admin/(shell)/tiendas/actions';

import { ActionButton } from './ActionButton';
import { ConfirmPanel } from './ConfirmPanel';
import { DemoMark } from './DemoMark';
import { ErrorBlock } from './ErrorBlock';
import { PendingButton } from './PendingButton';
import { initialFeedbackMemo, nextFeedbackMemo, shownFeedback } from './source-row-feedback';
import { StatusTag } from './StatusTag';
import { TextLink } from './TextLink';
import { ValueLine } from './ValueLine';
import styles from './SourceRow.module.css';

/** What a row adds to the approval controls (S3.1): the Demo mark, one value line and the links to its forms. */
export type SourceRowExtras = {
  /** Draws the Demo mark beside the title. */
  demo: boolean;
  demoLabel: string;
  /** "Identificador: tienda-demo-uno" or "Dominio: ofertas.example.com". The value is never a feed address. */
  valueLine: { label: string; value: string };
  /** Text links under the meta, in order. Their names begin with the visible text. */
  links: { href: string; label: string; ariaLabel: string }[];
};

/** Every string one row shows, already translated by the page, for both of its states. */
export type SourceRowLabels = {
  tagApproved: string;
  tagNotApproved: string;
  /** Feed only: approved while its shop is not. */
  tagPaused: string | null;
  approve: string;
  approving: string;
  approveName: string;
  disable: string;
  disableName: string;
  confirmTitle: string;
  confirmBody: string;
  confirmYes: string;
  confirmYesPending: string;
  cancel: string;
  doneApproved: string;
  doneDisabled: string;
  /** Feed only: the result line when the feed was approved but its shop is not. */
  doneApprovedPaused: string | null;
  errorTitle: string;
  errorBody: string;
};

/**
 * A feed row's delete situation, decided by the page from the stored flags (S3.9): the control on a feed that is
 * neither demo nor approved, else the note that says why there is none. Every string is already translated.
 */
export type FeedDeleteView =
  | { kind: 'note'; note: string }
  | {
      kind: 'control';
      /** "Eliminar feed". */
      label: string;
      /** "Eliminar feed 12 de Tienda Uno": begins with the visible text. */
      ariaLabel: string;
      confirmTitle: string;
      /** Names the feed by its host or file name only, and says how many offer rows go with it. */
      confirmBody: string;
      confirmYes: string;
      confirmYesPending: string;
      cancel: string;
    };

/** Feed only: its delete control, bound by the shop box, which holds the delete state (S3.9). */
export type SourceRowDelete = {
  view: FeedDeleteView;
  formAction: (form: FormData) => void;
  /** The shop's delete state, as an identity: a delete confirm is open only for the state it was opened in. */
  version: unknown;
  /** This row's last delete answer (a refusal or a failure) with its finished text; `key` is the answer's identity. */
  answer: { key: unknown; title: string; message: string } | null;
  /** The shop's delete action is submitting. */
  pending: boolean;
};

export type SourceRowProps = {
  kind: 'shop' | 'feed';
  id: number;
  /** "Tienda Demo" or "Feed 3". */
  title: string;
  /** The meta line, already joined. */
  meta: string;
  /** A group note or the paused line; at most one. */
  note: string | null;
  /** The stored flag, as last rendered by the server. */
  approved: boolean;
  /** Feed only: approved while its shop is not. */
  paused: boolean;
  labels: SourceRowLabels;
  extras: SourceRowExtras;
  /** The row's action, bound by `useSourceRowAction` in the component that renders it. */
  control: SourceRowControl;
  /**
   * Feed only: its shop's current action state. A newer stored shop result ends
   * this row's own result line and error block (#384). The shop row omits it.
   */
  shopResult?: SourceActionState;
  /** Feed only: the delete control or its note (S3.9). The shop row omits it. */
  deletion?: SourceRowDelete;
};

/** The server action for one kind, passed down by the page. */
export type SourceRowAction = (previous: SourceActionState, form: FormData) => Promise<SourceActionState>;

/** One row's bound action: its current state, the form action and whether it is pending. */
export type SourceRowControl = {
  state: SourceActionState;
  formAction: (form: FormData) => void;
  pending: boolean;
};

const IDLE: SourceActionState = { status: 'idle' };

/** The two confirms of a row: disabling (shop or feed) and deleting (feed only, S3.9). */
type ConfirmKind = 'disable' | 'delete';

/** The test id of the delete button, so closing its confirm returns focus there and not to "Aprobar feed". */
const DELETE_OPENER_TEST_ID = 'source-delete';

/**
 * Which of a row's answers came last: its own approval answer, a stored result of its shop, or its delete answer.
 * Kept by identity and replaced during render, as the #384 memo is, so the newest answer is the one shown.
 */
type AnswerOrder = {
  own: SourceActionState;
  shop: SourceActionState | null;
  del: unknown;
  latest: 'own' | 'shop' | 'del' | null;
};

function nextAnswerOrder(memo: AnswerOrder, own: SourceActionState, shop: SourceActionState | null, del: unknown): AnswerOrder {
  if (memo.own === own && memo.shop === shop && memo.del === del) return memo;
  let latest = memo.latest;
  if (shop !== memo.shop && shop?.status === 'done') latest = 'shop';
  if (own !== memo.own && own.status !== 'idle') latest = 'own';
  if (del !== memo.del && del !== null) latest = 'del';
  return { own, shop, del, latest };
}

/** Next throws a redirect as an error carrying a NEXT_REDIRECT digest; it is navigation, not a failure. */
export function isNextRedirect(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT');
}

/** The result line for a stored result, chosen from what the server stored and never from the request. */
function doneLine(state: Extract<SourceActionState, { status: 'done' }>, labels: SourceRowLabels): string {
  if (!state.approved) return labels.doneDisabled;
  if (state.kind === 'feed' && !state.shopApproved && labels.doneApprovedPaused) return labels.doneApprovedPaused;
  return labels.doneApproved;
}

/**
 * Binds one row's server action. Lives in the component that renders the row, so
 * a parent can read a row's state and pass it to its siblings (ShopGroup, #384).
 */
export function useSourceRowAction(kind: 'shop' | 'feed', id: number, action: SourceRowAction): SourceRowControl {
  // A transport failure (a 500, a dropped connection) rejects the action's promise,
  // which would reach the error boundary and replace the page. It becomes a failed
  // result for this row instead. Next's own redirect (a session that has ended) is
  // rethrown so it still navigates to sign-in.
  const guardedAction = async (previous: SourceActionState, form: FormData): Promise<SourceActionState> => {
    try {
      const result = await action(previous, form);
      return result && typeof result === 'object' ? result : previous;
    } catch (error) {
      if (isNextRedirect(error)) throw error;
      return { status: 'failed', kind, id };
    }
  };
  const [state, formAction, pending] = useActionState(guardedAction, IDLE);
  return { state, formAction, pending };
}

/**
 * One shop or feed: its name, meta line, optional note, a state tag and one
 * action. Approving acts at once; disabling opens an inline confirmation first.
 * The tag and button always follow the stored flag the server last rendered, so
 * the row never claims a state the server has not stored. A feed that is
 * neither demo nor approved also has "Eliminar feed", which opens its own
 * inline confirmation; the delete answer of a refused or failed delete shows
 * under the row, and a done delete is shown by the shop box (S3.9).
 */
export function SourceRow({
  kind,
  id,
  title,
  meta,
  note,
  approved,
  paused,
  labels,
  extras,
  control,
  shopResult,
  deletion,
}: SourceRowProps) {
  const { state, formAction, pending } = control;
  // A stored shop result newer than this row's answer ends it, in the same render
  // that shows the shop's line: the memo is replaced during render, never in an effect.
  const [memo, setMemo] = useState(() => initialFeedbackMemo(shopResult ?? null));
  const nextMemo = nextFeedbackMemo(memo, shopResult ?? null, state);
  if (nextMemo !== memo) setMemo(nextMemo);
  // The row's delete answer and its approval answer share the space under the row: the newer one is shown,
  // and a newer stored shop result ends the delete answer too (S3.9, #384).
  const deleteKey = deletion?.answer?.key ?? null;
  const [order, setOrder] = useState<AnswerOrder>(() => ({
    own: state,
    shop: shopResult ?? null,
    del: deleteKey,
    latest: deleteKey !== null ? 'del' : null,
  }));
  const nextOrder = nextAnswerOrder(order, state, shopResult ?? null, deleteKey);
  if (nextOrder !== order) setOrder(nextOrder);
  const deleteLatest = nextOrder.latest === 'del';
  const shown = deleteLatest ? null : shownFeedback(state, pending, nextMemo);
  const deleteError = deletion?.answer && deleteLatest && !deletion.pending ? deletion.answer : null;
  // A panel is open only for the state it was opened in: any new result closes it. A delete confirm also
  // closes on any new delete answer of the shop.
  const deleteVersion = deletion?.version ?? null;
  const [opened, setOpened] = useState<{ kind: ConfirmKind; own: SourceActionState; del: unknown } | null>(null);
  const confirming =
    opened !== null && opened.own === state && (opened.kind === 'disable' || opened.del === deleteVersion) ? opened.kind : null;
  const slotRef = useRef<HTMLDivElement>(null);
  const wasConfirming = useRef<ConfirmKind | null>(null);

  // Focus is never lost: into the panel on "Cancelar" when it opens, and back to
  // the row's button when it closes. The first button of the slot is the one,
  // except after a delete confirm: "Eliminar feed" when the row still has it.
  useEffect(() => {
    // Not on the first render: a page load moves no focus.
    const slot = slotRef.current;
    if (confirming) {
      slot?.querySelector('button')?.focus();
    } else if (wasConfirming.current === 'delete') {
      (slot?.querySelector<HTMLElement>(`[data-testid="${DELETE_OPENER_TEST_ID}"]`) ?? slot?.querySelector('button'))?.focus();
    } else if (wasConfirming.current) {
      slot?.querySelector('button')?.focus();
    }
    wasConfirming.current = confirming;
  }, [confirming]);

  // After a result the button that was pressed may be gone (approve swaps to
  // disable), so focus goes to the row's current button.
  useEffect(() => {
    if (state.status !== 'idle') slotRef.current?.querySelector('button')?.focus();
  }, [state]);

  const Heading = kind === 'shop' ? 'h2' : 'h3';
  const tagLabel = approved ? (paused && labels.tagPaused ? labels.tagPaused : labels.tagApproved) : labels.tagNotApproved;
  const tagVariant = approved ? (paused ? 'paused' : 'approved') : 'notApproved';
  const close = () => setOpened(null);
  const deleteView = deletion?.view ?? null;

  return (
    <div data-testid={`source-${kind}-${id}`}>
      <div className={styles.grid}>
        <div className={styles.info}>
          <div className={styles.titleRow}>
            <Heading className={kind === 'shop' ? styles.shopTitle : styles.feedTitle}>{title}</Heading>
            {extras.demo ? <DemoMark label={extras.demoLabel} /> : null}
          </div>
          <ValueLine label={extras.valueLine.label} value={extras.valueLine.value} testId="source-value" />
          <span className={styles.meta}>{meta}</span>
          {note ? (
            <span className={styles.note} data-testid="source-note">
              {note}
            </span>
          ) : null}
          {deleteView?.kind === 'note' ? (
            <span className={styles.note} data-testid="source-delete-note">
              {deleteView.note}
            </span>
          ) : null}
          <div className={styles.links}>
            {extras.links.map((link) => (
              <TextLink key={link.href} href={link.href} label={link.label} ariaLabel={link.ariaLabel} />
            ))}
          </div>
        </div>
        {confirming === 'delete' && deletion && deleteView?.kind === 'control' ? (
          <div className={`${styles.panel} ${styles.deletePanel}`} ref={slotRef}>
            <form action={deletion.formAction}>
              <input type="hidden" name="id" value={id} />
              <ConfirmPanel
                title={deleteView.confirmTitle}
                body={deleteView.confirmBody}
                cancelLabel={deleteView.cancel}
                confirmLabel={deleteView.confirmYes}
                confirmPendingLabel={deleteView.confirmYesPending}
                onCancel={close}
                testId="source-delete-confirm"
                holdWhilePending
              />
            </form>
          </div>
        ) : confirming ? (
          <div className={styles.panel} ref={slotRef}>
            <form action={formAction}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="target" value="disable" />
              <ConfirmPanel
                title={labels.confirmTitle}
                body={labels.confirmBody}
                cancelLabel={labels.cancel}
                confirmLabel={labels.confirmYes}
                confirmPendingLabel={labels.confirmYesPending}
                onCancel={close}
                testId="source-confirm"
              />
            </form>
          </div>
        ) : (
          <div className={styles.controls} ref={slotRef}>
            <StatusTag variant={tagVariant} label={tagLabel} testId="source-tag" />
            {approved ? (
              <ActionButton
                label={labels.disable}
                ariaLabel={labels.disableName}
                onClick={() => setOpened({ kind: 'disable', own: state, del: deleteVersion })}
                testId="source-disable"
              />
            ) : (
              <>
                <form action={formAction}>
                  <input type="hidden" name="id" value={id} />
                  <input type="hidden" name="target" value="approve" />
                  <PendingButton
                    variant="filled"
                    label={labels.approve}
                    pendingLabel={labels.approving}
                    ariaLabel={labels.approveName}
                    testId="source-approve"
                  />
                </form>
                {deleteView?.kind === 'control' ? (
                  <ActionButton
                    label={deleteView.label}
                    ariaLabel={deleteView.ariaLabel}
                    onClick={() => setOpened({ kind: 'delete', own: state, del: deleteVersion })}
                    testId={DELETE_OPENER_TEST_ID}
                  />
                ) : null}
              </>
            )}
          </div>
        )}
      </div>
      <div role="status" className={styles.feedback}>
        {shown?.status === 'done' ? (
          <span className={styles.done} data-testid="source-done">
            {doneLine(shown, labels)}
          </span>
        ) : null}
      </div>
      {shown?.status === 'failed' ? (
        <div className={styles.error}>
          <ErrorBlock title={labels.errorTitle} message={labels.errorBody} />
        </div>
      ) : null}
      {deleteError ? (
        <div className={styles.error} data-testid="source-delete-error">
          <ErrorBlock title={deleteError.title} message={deleteError.message} />
        </div>
      ) : null}
    </div>
  );
}
