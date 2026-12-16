/* Words used in more than one place (the guided steps, the teacher card, the quick-start guide's checks). */
import { S } from "./store.js";

export const QUIZ_Q = "Type the exit password from the certificate at the end of the escape room.";
export const ROOM_KIND = {
  quiz: "Quiz questions",
  matching: "Match clues to cards",
  ordering: "Put in order (timeline)",
  sorting: "Sort into groups",
  reflection: "Reflection (no wrong answers)",
  cipher: "Secret message (cipher wheel)",
  pairs: "Match the pairs",
  passage: "Fill-in-the-blanks manuscript"
};
export const LMS = { moodle: "Moodle", canvas: "Canvas" };

/* Plain-English teacher labels, descriptions and examples for the 6 quiz question kinds. */
export const Q_KIND_INFO = {
  short: {
    label: "Short answer",
    shortLabel: "Short",
    desc: "Students type a word or short phrase. Separate accepted answers with |.",
    example: "Who wrote Democracy and Education? → John Dewey | Dewey"
  },
  choice: {
    label: "Multiple choice",
    shortLabel: "Choice",
    desc: "Students choose one correct answer from a list of options.",
    example: "Which philosophy centers on Great Books? → Perennialism"
  },
  truefalse: {
    label: "True or False",
    shortLabel: "True / False",
    desc: "Students decide whether a statement is true or false.",
    example: "John Dewey opened the Laboratory School in Chicago. → True"
  },
  multi: {
    label: "Select all that apply",
    shortLabel: "Select all",
    desc: "Students mark every choice that is right. All correct choices must be picked.",
    example: "Which thinkers are linked with Progressivism? → John Dewey, Francis Parker"
  },
  number: {
    label: "Number (with tolerance)",
    shortLabel: "Number",
    desc: "Students enter a number. Optionally allow a plus-or-minus range and add a unit.",
    example: "What is the boiling point of water in °C? → 100 (± 0.5 °C)"
  },
  blank: {
    label: "Fill in the blank",
    shortLabel: "Blank",
    desc: "Write a sentence with [[missing word]] around each blank. Separate accepted answers inside brackets with |.",
    example: "Horace Mann led the [[common school|Common School]] movement."
  }
};
export const Q_KIND_LABEL = Object.fromEntries(Object.entries(Q_KIND_INFO).map(([k, v]) => [k, v.label]));
export const Q_KIND_HINT = Object.fromEntries(Object.entries(Q_KIND_INFO).map(([k, v]) => [k, v.desc]));

export const LOOK_LABEL = {
  cards: "Plain cards",
  books: "Books on a shelf",
  portraits: "Framed portraits",
  specimens: "Specimen cases"
};

export const ORDER_AXIS_PRESETS = [
  ["Earliest", "Latest"],
  ["First step", "Last step"],
  ["Smallest", "Largest"],
  ["Cause", "Effect"],
  ["Least", "Most"]
];
export function deliveryWords(){
  const d = S.meta.delivery || {};
  const where = { link: "A class link", moodle: "Moodle", canvas: "Canvas", other: "Another course system", file: "A file you share" }[d.where];
  if (!where) return null;
  const how = d.where === "moodle" || d.where === "canvas" ? (d.how === "scorm" ? ", grade file" : d.how === "quiz" ? ", file and exit-password quiz" : "") : "";
  return where + how;
}
