import { useEffect, useState, useCallback } from 'react';
import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  increment,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { Check, Copy, Share2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from './firebase';

type CandidateId = 'obi' | 'tinubu';

interface PollCounts {
  obi: number;
  tinubu: number;
}

interface FeedbackState {
  message: string;
  variant: 'success' | 'info' | 'error';
}

const CANDIDATES: {
  id: CandidateId;
  name: string;
  party: string;
  initials: string;
  photoUrl: string;
  photoPosition: string;
  color: string;
  hoverColor: string;
}[] = [
  {
    id: 'obi',
    name: 'Peter Obi',
    party: 'Labour Party',
    initials: 'PO',
    photoUrl: '/assets/aistudio/IMG-20261212-WA9358_9bc0f7b8.jpg',
    photoPosition: 'object-[50%_20%]',
    color: '#006400',
    hoverColor: '#004d00',
  },
  {
    id: 'tinubu',
    name: 'Bola Ahmed Tinubu',
    party: 'APC',
    initials: 'BT',
    photoUrl: '/assets/aistudio/IMG-20261212-WA0699_434ef190.jpg',
    photoPosition: 'object-[50%_18%]',
    color: '#1a56db',
    hoverColor: '#1444b0',
  },
];

const CANDIDATE_LABELS: Record<CandidateId, string> = {
  obi: 'Peter Obi',
  tinubu: 'Bola Ahmed Tinubu',
};

const DISCLAIMER_TEXT =
  'UNOFFICIAL POLL - FOR FUN / OPINION ONLY - NOT AN OFFICIAL ELECTION - NOT AFFILIATED WITH INEC';

function getOrCreateDeviceId(): string {
  const storageKey = 'ng_poll_device_id';
  let id = localStorage.getItem(storageKey);
  if (!id || id.length < 8) {
    if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
      id = `dev_${window.crypto.randomUUID()}`;
    } else {
      id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 11)}`;
    }
    localStorage.setItem(storageKey, id);
  }
  return id;
}

export default function App() {
  const [counts, setCounts] = useState<PollCounts>({ obi: 0, tinubu: 0 });
  const [votedChoice, setVotedChoice] = useState<CandidateId | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [copied, setCopied] = useState(false);
  const [failedImages, setFailedImages] = useState<Partial<Record<CandidateId, boolean>>>({});
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());

  if (fatalError) {
    throw fatalError;
  }

  useEffect(() => {
    const pollRef = doc(db, 'poll', 'main');
    const votedRef = doc(db, 'voted', deviceId);
    let active = true;

    async function initialize() {
      try {
        const pollSnap = await getDoc(pollRef);
        if (!pollSnap.exists()) {
          await setDoc(pollRef, { obi: 0, tinubu: 0 });
        }
      } catch (err) {
        if (!active) return;
        try {
          handleFirestoreError(err, OperationType.WRITE, 'poll/main');
        } catch (wrapped) {
          setFatalError(wrapped as Error);
        }
        return;
      }

      try {
        const voteSnap = await getDoc(votedRef);
        if (!active) return;
        if (voteSnap.exists()) {
          const prevChoice = voteSnap.data()?.choice;
          if (prevChoice === 'obi' || prevChoice === 'tinubu') {
            const candidateId: CandidateId = prevChoice;
            setVotedChoice(candidateId);
            setFeedback({
              message: `You voted for ${CANDIDATE_LABELS[candidateId]}. Thanks for voting!`,
              variant: 'info',
            });
          }
        }
      } catch (err) {
        if (!active) return;
        try {
          handleFirestoreError(err, OperationType.GET, `voted/${deviceId}`);
        } catch (wrapped) {
          setFatalError(wrapped as Error);
        }
        return;
      } finally {
        if (active) setIsLoading(false);
      }
    }

    initialize();

    const unsubscribe = onSnapshot(
      pollRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setCounts({
            obi: Math.max(0, Number(data.obi) || 0),
            tinubu: Math.max(0, Number(data.tinubu) || 0),
          });
        }
        setIsLoading(false);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, 'poll/main');
        } catch (wrapped) {
          setFatalError(wrapped as Error);
        }
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [deviceId]);

  const handleVote = useCallback(
    async (choice: CandidateId) => {
      if (isSubmitting || votedChoice) return;
      setIsSubmitting(true);

      const pollRef = doc(db, 'poll', 'main');
      const votedRef = doc(db, 'voted', deviceId);

      try {
        const existingVote = await getDoc(votedRef);
        if (existingVote.exists()) {
          const prevChoice = existingVote.data().choice;
          if (prevChoice === 'obi' || prevChoice === 'tinubu') {
            setVotedChoice(prevChoice);
          }
          setFeedback({ message: 'You don vote already', variant: 'info' });
          return;
        }

        const batch = writeBatch(db);
        batch.update(pollRef, { [choice]: increment(1) });
        batch.set(votedRef, {
          choice,
          time: serverTimestamp(),
        });
        await batch.commit();

        setVotedChoice(choice);
        setFeedback({
          message: `Vote counted! Thanks — You voted for ${CANDIDATE_LABELS[choice]}.`,
          variant: 'success',
        });
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, 'poll/main');
        } catch (wrapped) {
          const errMsg = (wrapped as Error).message;
          if (errMsg.includes('Missing or insufficient permissions')) {
            setFatalError(wrapped as Error);
          } else {
            setFeedback({
              message: 'Could not submit vote. Please check your connection and try again.',
              variant: 'error',
            });
          }
        }
      } finally {
        setIsSubmitting(false);
      }
    },
    [deviceId, isSubmitting, votedChoice],
  );

  const totalVotes = counts.obi + counts.tinubu;
  const obiPct = totalVotes > 0 ? Math.round((counts.obi / totalVotes) * 1000) / 10 : 0;
  const tinubuPct = totalVotes > 0 ? Math.round((100 - obiPct) * 10) / 10 : 0;

  const pctMap: Record<CandidateId, number> = {
    obi: obiPct,
    tinubu: tinubuPct,
  };

  const pageUrl = typeof window !== 'undefined' ? window.location.href : '';
  const shareText = 'Who Wins? 🗳️ Vote in this live Nigeria opinion poll:';
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${pageUrl}`)}`;
  const xUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(pageUrl)}`;

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(pageUrl);
      } else {
        const input = document.createElement('input');
        input.value = pageUrl;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setFeedback({
        message: 'Copy link from your browser address bar to share.',
        variant: 'info',
      });
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f5f5] text-gray-900 flex flex-col">
      {/* Top Visible Disclaimer */}
      <div
        role="note"
        className="bg-white border-b border-black/8 px-4 py-2.5 text-center text-[11px] font-bold tracking-wide text-gray-600 leading-snug"
      >
        {DISCLAIMER_TEXT}
      </div>

      <main className="w-full max-w-[880px] mx-auto px-4 sm:px-6 pt-7 sm:pt-10 pb-10 flex-1">
        {/* iPhone-style Minimal Header */}
        <header className="text-center mb-6 sm:mb-8">
          <h1 className="text-[1.75rem] sm:text-[2.35rem] font-extrabold tracking-tight leading-tight text-gray-900 text-balance mb-2">
            🗳️ Who Do You Prefer?
          </h1>
          <p className="text-[15px] font-medium text-gray-600 tabular-nums" aria-live="polite">
            <span className="font-bold text-gray-900">
              {totalVotes.toLocaleString('en-NG')}
            </span>{' '}
            total votes
          </p>
        </header>

        {/* Feedback Banner */}
        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={`mx-auto mb-5 max-w-xl rounded-xl px-4 py-3.5 text-center border shadow-xs space-y-1 ${
              feedback.variant === 'success'
                ? 'bg-[#f6fbf6] border-[#006400]/20 text-[#064e06]'
                : feedback.variant === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-[#f5f8ff] border-[#1a56db]/20 text-[#163f9e]'
            }`}
          >
            <p className="text-sm font-semibold">{feedback.message}</p>
            {votedChoice && feedback.variant !== 'error' && (
              <p className="text-xs sm:text-[13px] font-bold tracking-tight">
                Go get your Permanent Voter&apos;s Card (PVC) so your real vote counts!
              </p>
            )}
          </div>
        )}

        {/* Candidate Cards */}
        <section
          aria-label="Poll Candidates"
          className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5"
        >
          {CANDIDATES.map((candidate) => {
            const candidateVotes = counts[candidate.id];
            const pct = pctMap[candidate.id];
            const isSelected = votedChoice === candidate.id;
            const buttonsDisabled = isLoading || isSubmitting || votedChoice !== null;

            return (
              <article
                key={candidate.id}
                style={{
                  borderColor: isSelected ? candidate.color : 'transparent',
                }}
                className="bg-white rounded-[15px] p-5 sm:p-6 shadow-[0_2px_12px_rgba(0,0,0,0.05),0_1px_3px_rgba(0,0,0,0.04)] border-[1.5px] flex flex-col gap-[18px] transition-colors duration-200"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {failedImages[candidate.id] ? (
                      <div
                        aria-hidden="true"
                        style={{ backgroundColor: candidate.color }}
                        className="w-16 h-16 rounded-full flex items-center justify-center shrink-0 text-white font-extrabold text-lg tracking-tight select-none"
                      >
                        {candidate.initials}
                      </div>
                    ) : (
                      <div
                        style={{ borderColor: candidate.color }}
                        className="w-16 h-16 rounded-full overflow-hidden shrink-0 border-2 bg-gray-100"
                      >
                        <img
                          src={candidate.photoUrl}
                          alt={candidate.name}
                          width={64}
                          height={64}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [candidate.id]: true }))
                          }
                          className={`w-full h-full object-cover ${candidate.photoPosition}`}
                        />
                      </div>
                    )}
                    <div className="min-w-0">
                      <h2 className="text-[19px] font-bold tracking-tight text-gray-900 leading-tight truncate">
                        {candidate.name}
                      </h2>
                      <p className="text-sm font-medium text-gray-500 mt-0.5 truncate">
                        {candidate.party}
                      </p>
                    </div>
                  </div>
                  <div
                    style={{ color: candidate.color }}
                    className="text-[26px] font-extrabold tracking-tight tabular-nums shrink-0 leading-none"
                  >
                    {pct}%
                  </div>
                </div>

                {/* Progress Bar & Vote Count */}
                <div className="flex flex-col gap-2">
                  <div
                    role="progressbar"
                    aria-label={`${candidate.name} vote percentage`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                    className="w-full h-3 bg-[#ededf0] rounded-full overflow-hidden"
                  >
                    <div
                      className="progress-bar-fill h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: candidate.color,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[13px] font-medium text-gray-600 tabular-nums">
                    <span>
                      <strong className="font-bold text-gray-900">
                        {candidateVotes.toLocaleString('en-NG')}
                      </strong>{' '}
                      {candidateVotes === 1 ? 'vote' : 'votes'}
                    </span>
                    {isSelected && (
                      <span className="font-bold text-gray-900">Your vote</span>
                    )}
                  </div>
                </div>

                {/* Big Vote Button */}
                <button
                  type="button"
                  disabled={buttonsDisabled}
                  onClick={() => handleVote(candidate.id)}
                  aria-label={`Vote for ${candidate.name}`}
                  style={{ backgroundColor: candidate.color }}
                  className={`w-full min-h-[52px] px-5 py-3.5 rounded-[12px] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-all duration-150 focus-visible:outline-3 focus-visible:outline-gray-900 focus-visible:outline-offset-2 touch-manipulation ${
                    buttonsDisabled
                      ? isSelected
                        ? 'opacity-90 cursor-not-allowed'
                        : 'opacity-45 cursor-not-allowed'
                      : 'cursor-pointer hover:brightness-90 active:scale-[0.98]'
                  }`}
                >
                  {isSelected ? (
                    <>
                      <Check className="w-5 h-5" aria-hidden="true" />
                      <span>Voted for {candidate.name}</span>
                    </>
                  ) : (
                    <span>Vote for {candidate.name}</span>
                  )}
                </button>
              </article>
            );
          })}
        </section>

        {/* Footer Share & Disclaimer */}
        <footer className="mt-7 pt-6 border-t border-black/8 flex flex-col items-center gap-4 text-center">
          <p className="text-sm font-semibold text-gray-600">
            Share this poll with friends
          </p>
          <div className="flex flex-wrap justify-center gap-2.5 w-full">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-black/8 text-[#075e54] text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-2xs hover:bg-gray-50 active:scale-[0.98] transition-all whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
            <a
              href={xUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-black/8 text-gray-900 text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-2xs hover:bg-gray-50 active:scale-[0.98] transition-all whitespace-nowrap"
            >
              <span>Share on X</span>
            </a>
            <button
              type="button"
              onClick={handleCopyLink}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-black/8 text-gray-900 text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-2xs hover:bg-gray-50 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-[#006400]" aria-hidden="true" />
                  <span>Link copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" aria-hidden="true" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
          </div>
          <p className="max-w-xl text-[11px] font-semibold tracking-wide text-gray-500 leading-relaxed mt-1">
            {DISCLAIMER_TEXT}
          </p>
        </footer>
      </main>
    </div>
  );
}
