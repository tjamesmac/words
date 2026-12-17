import "./App.css";
import { useState, useRef, useEffect } from "react";
import { useUserMedia } from "./hooks/useUserMedia";

import type { Grade } from "./grades";
import { getNextRewardImage, WORDS_PER_REWARD } from "./rewards";
import { clearGradeSession, loadGradeSession, saveClip, saveSessionMeta } from "./sessionStorage";
const AUDIO_CONSTRAINTS = { video: false, audio: true } as const;
const SKIP_TO_END_THRESHOLD = 3;

interface WordsProps {
  grade: Grade;
  onRecordingChange?: (isRecording: boolean) => void;
}

interface RecordedClip {
  word: string;
  blob: Blob;
  url: string;
}

function createEmptyClips(words: readonly string[]): (RecordedClip | null)[] {
  return words.map(() => null);
}

function findNextUnrecordedIndex(clips: (RecordedClip | null)[], fromIndex: number): number {
  for (let offset = 1; offset <= clips.length; offset++) {
    const idx = (fromIndex + offset) % clips.length;
    if (clips[idx] === null) {
      return idx;
    }
  }
  return -1;
}

function findNextRecordedIndex(clips: (RecordedClip | null)[], fromIndex: number): number {
  for (let idx = fromIndex; idx < clips.length; idx++) {
    if (clips[idx] !== null) {
      return idx;
    }
  }
  return -1;
}

export function Words({ grade, onRecordingChange }: WordsProps) {
  const words = grade.words;
  const [clips, setClips] = useState<(RecordedClip | null)[]>(() => createEmptyClips(words));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [showWordList, setShowWordList] = useState(false);
  const [skipCount, setSkipCount] = useState(0);
  const [isSessionEndedEarly, setIsSessionEndedEarly] = useState(false);
  const [rewardImage, setRewardImage] = useState<string | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const clipsRef = useRef<(RecordedClip | null)[]>(clips);
  const audioRefs = useRef<(HTMLAudioElement | null)[]>([]);
  const isPlayingAllRef = useRef(false);
  const playingIndexRef = useRef<number | null>(null);

  const { stream, error, isLoading, isSupported, startCapture, stopCapture } =
    useUserMedia(AUDIO_CONSTRAINTS);

  const isMediaRecorderSupported = typeof MediaRecorder !== "undefined";
  const recordedCount = clips.filter((clip) => clip !== null).length;
  const isSessionComplete = words.length > 0 && recordedCount === words.length;
  const isReviewing = isSessionComplete || isSessionEndedEarly;
  const currentWord = words[currentIndex];
  const displayError = error ?? recorderError;

  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);

  useEffect(() => {
    onRecordingChange?.(isRecording);
    return () => {
      onRecordingChange?.(false);
    };
  }, [isRecording, onRecordingChange]);

  useEffect(() => {
    let cancelled = false;

    void loadGradeSession(grade.id).then(({ clipsByWord, meta }) => {
      if (cancelled) return;

      const hydratedClips: (RecordedClip | null)[] = words.map((word) => {
        const blob = clipsByWord.get(word);
        if (!blob) return null;
        return { word, blob, url: URL.createObjectURL(blob) };
      });

      clipsRef.current = hydratedClips;
      setClips(hydratedClips);

      const firstUnrecorded = findNextUnrecordedIndex(hydratedClips, -1);
      const validSavedIndex =
        meta.currentIndex !== null && meta.currentIndex >= 0 && meta.currentIndex < words.length
          ? meta.currentIndex
          : null;
      setCurrentIndex(validSavedIndex ?? (firstUnrecorded !== -1 ? firstUnrecorded : 0));
      setSkipCount(meta.skipCount);
      setIsSessionEndedEarly(meta.isSessionEndedEarly);
      setIsHydrating(false);
    });

    return () => {
      cancelled = true;
    };
  }, [grade.id, words]);

  useEffect(() => {
    return () => {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.stop();
      }
      for (const clip of clipsRef.current) {
        if (clip) {
          URL.revokeObjectURL(clip.url);
        }
      }
    };
  }, []);

  async function handleStartRecording() {
    if (isRecording || isReviewing) return;

    setRecorderError(null);
    const hasLiveTrack = stream?.getAudioTracks().some((track) => track.readyState === "live");
    const activeStream = hasLiveTrack ? stream : await startCapture(AUDIO_CONSTRAINTS);
    if (!activeStream) return;

    const wordIndex = currentIndex;
    const word = words[wordIndex];

    try {
      const recorder = new MediaRecorder(activeStream);
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        setRecorderError("Recording failed. Please try again.");
        setIsRecording(false);
        mediaRecorderRef.current = null;
        chunksRef.current = [];
      };

      recorder.onstop = () => {
        const chunks = chunksRef.current;
        chunksRef.current = [];
        mediaRecorderRef.current = null;
        setIsRecording(false);

        const blob = new Blob(chunks, {
          type: recorder.mimeType || "audio/webm",
        });

        if (blob.size === 0) {
          setRecorderError("No audio was captured. Please try again.");
          return;
        }

        const url = URL.createObjectURL(blob);
        const prevClips = clipsRef.current;
        const previousClip = prevClips[wordIndex];
        const wasAlreadyRecorded = previousClip !== null;
        if (previousClip) {
          URL.revokeObjectURL(previousClip.url);
        }

        const nextClips = [...prevClips];
        nextClips[wordIndex] = { word, blob, url };
        clipsRef.current = nextClips;
        setClips(nextClips);
        void saveClip(grade.id, word, blob);

        const nextRecordedCount = nextClips.filter((clip) => clip !== null).length;
        if (!wasAlreadyRecorded && nextRecordedCount % WORDS_PER_REWARD === 0) {
          const nextReward = getNextRewardImage();
          if (nextReward) {
            setShowWordList(false);
            setRewardImage(nextReward);
          }
        }

        const nextUnrecorded = findNextUnrecordedIndex(nextClips, wordIndex);
        if (nextUnrecorded === -1) {
          stopCapture();
          void saveSessionMeta(grade.id, {
            currentIndex: wordIndex,
            isSessionEndedEarly: false,
            skipCount,
          });
        } else {
          setCurrentIndex(nextUnrecorded);
          void saveSessionMeta(grade.id, {
            currentIndex: nextUnrecorded,
            isSessionEndedEarly: false,
            skipCount,
          });
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err) {
      setRecorderError(err instanceof Error ? err.message : "Could not start recording.");
      setIsRecording(false);
    }
  }

  function handleStopRecording() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
  }

  function handleSkipWord() {
    if (isRecording) return;
    const nextUnrecorded = findNextUnrecordedIndex(clips, currentIndex);
    if (nextUnrecorded !== -1) {
      const nextSkipCount = skipCount + 1;
      setCurrentIndex(nextUnrecorded);
      setSkipCount(nextSkipCount);
      void saveSessionMeta(grade.id, {
        currentIndex: nextUnrecorded,
        isSessionEndedEarly,
        skipCount: nextSkipCount,
      });
    }
  }

  function handleSelectWord(index: number) {
    setCurrentIndex(index);
    void saveSessionMeta(grade.id, {
      currentIndex: index,
      isSessionEndedEarly,
      skipCount,
    });
  }

  function handleEndSession() {
    if (isRecording) return;
    stopCapture();
    setShowWordList(false);
    setIsSessionEndedEarly(true);
    void saveSessionMeta(grade.id, {
      currentIndex,
      isSessionEndedEarly: true,
      skipCount,
    });
  }

  function handleResumeSession() {
    stopAllAudio();
    setIsSessionEndedEarly(false);
    void saveSessionMeta(grade.id, {
      currentIndex,
      isSessionEndedEarly: false,
      skipCount,
    });
  }

  function stopAllAudio() {
    isPlayingAllRef.current = false;
    playingIndexRef.current = null;
    setPlayingIndex(null);
    for (const audio of audioRefs.current) {
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
    }
  }

  function playClipAt(index: number) {
    const audio = audioRefs.current[index];
    if (!audio) {
      isPlayingAllRef.current = false;
      playingIndexRef.current = null;
      setPlayingIndex(null);
      return;
    }

    playingIndexRef.current = index;
    setPlayingIndex(index);
    audio.currentTime = 0;
    void audio.play().catch(() => {
      isPlayingAllRef.current = false;
      playingIndexRef.current = null;
      setPlayingIndex(null);
    });
  }

  function handlePlayAll() {
    if (playingIndex !== null) {
      stopAllAudio();
      return;
    }

    const firstRecorded = findNextRecordedIndex(clips, 0);
    if (firstRecorded === -1) return;

    stopAllAudio();
    isPlayingAllRef.current = true;
    playClipAt(firstRecorded);
  }

  function handleAudioEnded(index: number) {
    if (isPlayingAllRef.current && playingIndexRef.current === index) {
      const nextIndex = findNextRecordedIndex(clipsRef.current, index + 1);
      if (nextIndex !== -1) {
        playClipAt(nextIndex);
      } else {
        isPlayingAllRef.current = false;
        playingIndexRef.current = null;
        setPlayingIndex(null);
      }
    }
  }

  function handleAudioPlay(index: number) {
    audioRefs.current.forEach((audio, i) => {
      if (audio && i !== index && !audio.paused) {
        audio.pause();
      }
    });

    if (isPlayingAllRef.current && playingIndexRef.current !== index) {
      isPlayingAllRef.current = false;
      playingIndexRef.current = null;
      setPlayingIndex(null);
    }
  }

  function handleAudioPause(index: number) {
    const audio = audioRefs.current[index];
    if (isPlayingAllRef.current && playingIndexRef.current === index && audio && !audio.ended) {
      isPlayingAllRef.current = false;
      playingIndexRef.current = null;
      setPlayingIndex(null);
    }
  }

  function handleNewSession() {
    stopAllAudio();
    stopCapture();
    void clearGradeSession(grade.id);
    for (const clip of clipsRef.current) {
      if (clip) {
        URL.revokeObjectURL(clip.url);
      }
    }
    const empty = createEmptyClips(words);
    clipsRef.current = empty;
    setClips(empty);
    setCurrentIndex(0);
    setShowWordList(false);
    setSkipCount(0);
    setIsSessionEndedEarly(false);
    setRewardImage(null);
    setRecorderError(null);
  }

  if (!isSupported || !isMediaRecorderSupported) {
    return (
      <main
        className="session"
        role="tabpanel"
        id={`grade-panel-${grade.id}`}
        aria-labelledby={`grade-tab-${grade.id}`}
      >
        <p className="error">Audio recording is not supported in this browser.</p>
      </main>
    );
  }

  if (isHydrating) {
    return (
      <main
        className="session"
        role="tabpanel"
        id={`grade-panel-${grade.id}`}
        aria-labelledby={`grade-tab-${grade.id}`}
      />
    );
  }

  const totalWords = words.length;
  const progressPercent = totalWords > 0 ? Math.round((recordedCount / totalWords) * 100) : 0;
  const progressWidth = totalWords > 0 ? (recordedCount / totalWords) * 100 : 0;

  if (rewardImage) {
    return (
      <main
        className="session"
        role="tabpanel"
        id={`grade-panel-${grade.id}`}
        aria-labelledby={`grade-tab-${grade.id}`}
      >
        <header className="session-header">
          <div className="progress-row">
            <p className="progress">
              Recorded {recordedCount} of {totalWords}
            </p>
            <span className="progress-percent">{progressPercent}%</span>
          </div>

          <div
            className="progress-track"
            role="progressbar"
            aria-label="Recording progress"
            aria-valuemin={0}
            aria-valuemax={totalWords}
            aria-valuenow={recordedCount}
          >
            <div className="progress-fill" style={{ width: `${progressWidth}%` }} />
          </div>
        </header>

        <div className="reward-card">
          <p className="reward-title">Great job! {recordedCount} words recorded!</p>
          <img className="reward-image" src={rewardImage} alt="Reward picture" />
        </div>

        <div className="controls">
          <button type="button" className="btn btn-primary" onClick={() => setRewardImage(null)}>
            {isSessionComplete ? "Review Words" : "Next Word"}
          </button>
        </div>
      </main>
    );
  }

  if (isReviewing) {
    return (
      <main
        className="session"
        role="tabpanel"
        id={`grade-panel-${grade.id}`}
        aria-labelledby={`grade-tab-${grade.id}`}
      >
        <header className="session-header">
          <p className="progress">
            {isSessionComplete
              ? "Session complete"
              : `Session ended · ${recordedCount} of ${words.length} recorded`}
          </p>
          <h1>Review {grade.label} Words</h1>
        </header>

        <div className="controls">
          {recordedCount > 0 && (
            <button type="button" className="btn btn-primary" onClick={handlePlayAll}>
              {playingIndex !== null ? "Stop Playback" : "Play All"}
            </button>
          )}
          {!isSessionComplete && (
            <button type="button" className="btn" onClick={handleResumeSession}>
              Continue Recording
            </button>
          )}
          <button type="button" className="btn" onClick={handleNewSession}>
            New Session
          </button>
        </div>

        {recordedCount === 0 ? (
          <p className="empty-state">No recordings completed in this session.</p>
        ) : (
          <ul className="clip-list">
            {clips.map((clip, index) => {
              if (!clip) return null;
              const isPlaying = playingIndex === index;
              return (
                <li
                  key={`${clip.word}-${index}`}
                  className={`clip-item${isPlaying ? " is-playing" : ""}`}
                >
                  <span className="clip-word">{clip.word}</span>
                  <audio
                    ref={(el) => {
                      audioRefs.current[index] = el;
                    }}
                    controls
                    src={clip.url}
                    onEnded={() => handleAudioEnded(index)}
                    onPlay={() => handleAudioPlay(index)}
                    onPause={() => handleAudioPause(index)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </main>
    );
  }

  const isCurrentRecorded = clips[currentIndex] !== null;
  const hasOtherUnrecorded = clips.some((clip, index) => clip === null && index !== currentIndex);

  return (
    <main
      className="session"
      role="tabpanel"
      id={`grade-panel-${grade.id}`}
      aria-labelledby={`grade-tab-${grade.id}`}
    >
      <header className="session-header">
        <div className="progress-row">
          <p className="progress">
            Recorded {recordedCount} of {totalWords}
          </p>
          <div className="progress-actions">
            <span className="progress-percent">{progressPercent}%</span>
            <button
              type="button"
              className="progress-toggle"
              onClick={() => setShowWordList((open) => !open)}
              aria-expanded={showWordList}
              aria-controls="word-list-panel"
            >
              {showWordList ? "Hide words" : "All words"}
            </button>
            {recordedCount > 0 && (
              <button
                type="button"
                className="progress-toggle"
                onClick={handleEndSession}
                disabled={isRecording}
              >
                Review
              </button>
            )}
          </div>
        </div>

        <div
          className="progress-track"
          role="progressbar"
          aria-label="Recording progress"
          aria-valuemin={0}
          aria-valuemax={totalWords}
          aria-valuenow={recordedCount}
        >
          <div className="progress-fill" style={{ width: `${progressWidth}%` }} />
        </div>

        {showWordList && (
          <div id="word-list-panel" className="word-grid" aria-label={`All ${grade.label} words`}>
            {words.map((word, index) => {
              const isDone = clips[index] !== null;
              const isCurrent = index === currentIndex;
              return (
                <button
                  key={`${word}-${index}`}
                  type="button"
                  className={`word-chip${isDone ? " is-done" : ""}${isCurrent ? " is-current" : ""}`}
                  onClick={() => handleSelectWord(index)}
                  disabled={isRecording}
                  aria-current={isCurrent ? "step" : undefined}
                >
                  {isDone && (
                    <span className="word-chip-check" aria-hidden="true">
                      ✓
                    </span>
                  )}
                  {word}
                </button>
              );
            })}
          </div>
        )}
      </header>

      <div className="word-card">
        <div className="sight-word">{currentWord}</div>
        {isRecording && (
          <p className="recording-status" role="status">
            <span className="recording-dot" aria-hidden="true" />
            Recording…
          </p>
        )}
      </div>

      {displayError && (
        <p className="error" role="alert">
          {displayError}
        </p>
      )}

      <div className="controls">
        {!isRecording ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleStartRecording()}
            disabled={isLoading}
          >
            {isLoading ? "Starting Mic..." : isCurrentRecorded ? "Re-record" : "Start Recording"}
          </button>
        ) : (
          <button type="button" className="btn btn-danger" onClick={handleStopRecording}>
            Stop Recording
          </button>
        )}

        {hasOtherUnrecorded && (
          <button type="button" className="btn" onClick={handleSkipWord} disabled={isRecording}>
            Skip
          </button>
        )}
      </div>

      {skipCount >= SKIP_TO_END_THRESHOLD && (
        <button
          type="button"
          className="btn-link"
          onClick={handleEndSession}
          disabled={isRecording}
        >
          Skip to end
        </button>
      )}
    </main>
  );
}
