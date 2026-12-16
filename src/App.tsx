import "./App.css";
import { useState } from "react";
import { DEFAULT_GRADE_ID, GRADES, getGradeById, type GradeId } from "./grades";
import { Words } from "./Words";

function App() {
  const [selectedGradeId, setSelectedGradeId] = useState<GradeId>(DEFAULT_GRADE_ID);
  const [isRecording, setIsRecording] = useState(false);

  const selectedGrade = getGradeById(selectedGradeId);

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
