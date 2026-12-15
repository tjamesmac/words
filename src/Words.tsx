import "./App.css";
import { useState, useRef, useEffect } from "react";
import { useUserMedia } from "./hooks/useUserMedia";

const WORDS_TO_RECORD = ["I", "Up", "Look", "In"] as const;
const AUDIO_CONSTRAINTS = { video: false, audio: true } as const;

interface RecordedClip {
  word: string;
  blob: Blob;
  url: string;
}

function createEmptyClips(): (RecordedClip | null)[] {
  return WORDS_TO_RECORD.map(() => null);
}

function findNextUnrecordedIndex(
  clips: (RecordedClip | null)[],
  fromIndex: number,
): number {
  for (let offset = 1; offset <= clips.length; offset++) {
    const idx = (fromIndex + offset) % clips.length;
    if (clips[idx] === null) {
      return idx;
    }
  }
  return -1;
}

export function Words() {
  const [clips, setClips] = useState<(RecordedClip | null)[]>(createEmptyClips);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);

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
  const isSessionComplete = recordedCount === WORDS_TO_RECORD.length;
  const currentWord = WORDS_TO_RECORD[currentIndex];
  const displayError = error ?? recorderError;

  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);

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
    if (isRecording || isSessionComplete) return;

    setRecorderError(null);
    const hasLiveTrack = stream
      ?.getAudioTracks()
      .some((track) => track.readyState === "live");
    const activeStream = hasLiveTrack
      ? stream
      : await startCapture(AUDIO_CONSTRAINTS);
    if (!activeStream) return;

    const wordIndex = currentIndex;
    const word = WORDS_TO_RECORD[wordIndex];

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
        if (previousClip) {
          URL.revokeObjectURL(previousClip.url);
        }

        const nextClips = [...prevClips];
        nextClips[wordIndex] = { word, blob, url };
        clipsRef.current = nextClips;
        setClips(nextClips);

        const nextUnrecorded = findNextUnrecordedIndex(nextClips, wordIndex);
        if (nextUnrecorded === -1) {
          stopCapture();
        } else {
          setCurrentIndex(nextUnrecorded);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err) {
      setRecorderError(
        err instanceof Error ? err.message : "Could not start recording.",
      );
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
      setCurrentIndex(nextUnrecorded);
    }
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

    stopAllAudio();
    isPlayingAllRef.current = true;
    playClipAt(0);
  }

  function handleAudioEnded(index: number) {
    if (isPlayingAllRef.current && playingIndexRef.current === index) {
      const nextIndex = index + 1;
      if (nextIndex < WORDS_TO_RECORD.length) {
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
    if (
      isPlayingAllRef.current &&
      playingIndexRef.current === index &&
      audio &&
      !audio.ended
    ) {
      isPlayingAllRef.current = false;
      playingIndexRef.current = null;
      setPlayingIndex(null);
    }
  }

  function handleNewSession() {
    stopAllAudio();
    stopCapture();
    for (const clip of clipsRef.current) {
      if (clip) {
        URL.revokeObjectURL(clip.url);
      }
    }
    const empty = createEmptyClips();
    clipsRef.current = empty;
    setClips(empty);
    setCurrentIndex(0);
    setRecorderError(null);
  }

  if (!isSupported || !isMediaRecorderSupported) {
    return (
      <main className="session">
        <p className="error">
          Audio recording is not supported in this browser.
        </p>
      </main>
    );
  }

  if (isSessionComplete) {
    return (
      <main className="session">
        <header className="session-header">
          <p className="progress">Session complete</p>
          <h1>Review Words</h1>
        </header>

        <div className="controls">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handlePlayAll}
          >
            {playingIndex !== null ? "Stop Playback" : "Play All"}
          </button>
          <button
            type="button"
            className="btn"
            onClick={handleNewSession}
          >
            New Session
          </button>
        </div>

        <ul className="clip-list">
          {clips.map((clip, index) => {
            if (!clip) return null;
            const isPlaying = playingIndex === index;
            return (
              <li
                key={clip.word}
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
      </main>
    );
  }

  const hasMultipleUnrecorded =
    WORDS_TO_RECORD.length - recordedCount > 1;

  return (
    <main className="session">
      <header className="session-header">
        <p className="progress">
          Recorded {recordedCount} of {WORDS_TO_RECORD.length}
        </p>
        <div className="word-dots" aria-label="Word progress">
          {WORDS_TO_RECORD.map((word, index) => {
            const isDone = clips[index] !== null;
            const isCurrent = index === currentIndex;
            return (
              <span
                key={word}
                className={`word-dot${isDone ? " is-done" : ""}${isCurrent ? " is-current" : ""}`}
                title={word}
              />
            );
          })}
        </div>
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
            {isLoading ? "Starting Mic..." : "Start Recording"}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-danger"
            onClick={handleStopRecording}
          >
            Stop Recording
          </button>
        )}

        {hasMultipleUnrecorded && (
          <button
            type="button"
            className="btn"
            onClick={handleSkipWord}
            disabled={isRecording}
          >
            Skip
          </button>
        )}
      </div>
    </main>
  );
}
