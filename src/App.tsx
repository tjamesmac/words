import "./App.css";
import { useEffect, useState } from "react";
import { DEFAULT_GRADE_ID, GRADES, getGradeById, isGradeId, type GradeId } from "./grades";
import { Words } from "./Words";

const GRADE_STORAGE_KEY = "words:selectedGrade";

function getInitialGradeId(): GradeId {
  if (typeof window === "undefined") return DEFAULT_GRADE_ID;

  const urlGrade = new URLSearchParams(window.location.search).get("grade");
  if (isGradeId(urlGrade)) {
    return urlGrade;
  }

  try {
    const storedGrade = window.localStorage.getItem(GRADE_STORAGE_KEY);
    if (isGradeId(storedGrade)) {
      return storedGrade;
    }
  } catch {
    // Ignore storage access errors.
  }

  return DEFAULT_GRADE_ID;
}

function App() {
  const [selectedGradeId, setSelectedGradeId] = useState<GradeId>(getInitialGradeId);
  const [isRecording, setIsRecording] = useState(false);

  const selectedGrade = getGradeById(selectedGradeId);

  useEffect(() => {
    try {
      window.localStorage.setItem(GRADE_STORAGE_KEY, selectedGradeId);
    } catch {
      // Ignore storage access errors.
    }

    const url = new URL(window.location.href);
    if (url.searchParams.get("grade") !== selectedGradeId) {
      url.searchParams.set("grade", selectedGradeId);
      window.history.replaceState(null, "", url);
    }
  }, [selectedGradeId]);

  function handleSelectGrade(gradeId: GradeId) {
    if (isRecording || gradeId === selectedGradeId) return;
    setSelectedGradeId(gradeId);
  }

  return (
    <>
      <nav className="grade-nav" aria-label="Grade">
        <div className="grade-tabs" role="tablist" aria-label="Select grade words">
          {GRADES.map((grade) => {
            const isSelected = grade.id === selectedGrade.id;
            return (
              <button
                key={grade.id}
                type="button"
                role="tab"
                id={`grade-tab-${grade.id}`}
                aria-selected={isSelected}
                aria-controls={`grade-panel-${grade.id}`}
                className={`grade-tab${isSelected ? " is-active" : ""}`}
                onClick={() => handleSelectGrade(grade.id)}
                disabled={isRecording && !isSelected}
              >
                {grade.label}
              </button>
            );
          })}
        </div>
      </nav>
      <Words key={selectedGrade.id} grade={selectedGrade} onRecordingChange={setIsRecording} />
    </>
  );
}

export default App;
