import { RECEPTION_WORDS } from "./reception_words";
import { YEAR_ONE_TWO_WORDS } from "./year_one_two_words";

export type GradeId = "reception" | "year-1-2";

export interface Grade {
  id: GradeId;
  label: string;
  words: readonly string[];
}

export const GRADES: readonly Grade[] = [
  {
    id: "reception",
    label: "Reception",
    words: RECEPTION_WORDS,
  },
  {
    id: "year-1-2",
    label: "Year 1 & 2",
    words: YEAR_ONE_TWO_WORDS,
  },
];

export const DEFAULT_GRADE_ID: GradeId = "reception";

export function isGradeId(value: string | null | undefined): value is GradeId {
  return GRADES.some((grade) => grade.id === value);
}

export function getGradeById(id: GradeId): Grade {
  return GRADES.find((grade) => grade.id === id) ?? GRADES[0];
}
