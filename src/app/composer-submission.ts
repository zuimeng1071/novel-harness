import type { AttachmentInput } from '../core/attachments.js';

/** One immutable snapshot of what the author submitted from the composer. */
export interface ComposerSubmission {
  readonly text: string;
  readonly attachments: readonly AttachmentInput[];
}

/**
 * Send one composer submission. The send invokes `onAccepted` exactly when the
 * message is taken in (the turn starts or a command is applied); its resolved
 * boolean only reports the send's eventual completion.
 */
export type ComposerSend = (
  submission: ComposerSubmission,
  onAccepted: () => void,
) => Promise<boolean>;

/** State write-backs for one mounted composer instance. */
export interface ComposerSubmitterPorts {
  /** False once this composer detached from its session (unmounted or switched). */
  readonly isCurrent: () => boolean;
  /** True only while waiting for admission; false after acceptance or failure. */
  readonly onSendingChange: (sending: boolean) => void;
  /** The submitted snapshot was admitted: clear this submission's draft and attachments now. */
  readonly onAccepted: () => void;
  /** The send rejected, failed or threw; the draft stays for correction. */
  readonly onError: (message: string) => void;
}

export interface ComposerSubmitter {
  /** True from submit until the send's completion settles; no newer submission is admitted meanwhile. */
  isBusy(): boolean;
  /** Submit one snapshot; resolves true when it was accepted. Concurrent calls are ignored. */
  submit(submission: ComposerSubmission, send: ComposerSend): Promise<boolean>;
}

/**
 * Drive one composer's send lifecycle. Clearing belongs to acceptance alone:
 * completion, failure and stop settle the in-flight slot without touching the
 * draft again, so text typed while the turn runs survives.
 */
export function createComposerSubmitter(ports: ComposerSubmitterPorts): ComposerSubmitter {
  let inFlight: object | null = null;
  return {
    isBusy: () => inFlight !== null,
    async submit(submission, send) {
      if (inFlight !== null) return false;
      const flight = {};
      inFlight = flight;
      let accepted = false;
      ports.onSendingChange(true);
      try {
        await send(submission, () => {
          if (accepted || inFlight !== flight || !ports.isCurrent()) return;
          accepted = true;
          ports.onSendingChange(false);
          ports.onAccepted();
        });
        return accepted;
      } catch (error) {
        if (inFlight === flight && ports.isCurrent()) {
          ports.onError(error instanceof Error ? error.message : String(error));
        }
        return accepted;
      } finally {
        if (inFlight === flight) {
          inFlight = null;
          if (ports.isCurrent()) ports.onSendingChange(false);
        }
      }
    },
  };
}
