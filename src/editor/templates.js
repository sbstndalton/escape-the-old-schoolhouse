/* Pure, zero-dependency cross-discipline structural starter gallery for teachers.
   Every template builds a clean, blank room structure aligned with src/shared.js (ER.cleanConfig),
   with zero fabricated academic facts and verified: false on every gradable item. */

const clone = o => JSON.parse(JSON.stringify(o));

function blankQuestionSlot(kind = "short"){
  return {
    prompt: "",
    kind,
    answers: "",
    choices: ["", "", "", ""],
    correct: 0,
    tfCorrect: true,
    correctSet: [],
    numAnswer: "",
    tolerance: 0,
    unit: "",
    explain: "",
    source: "",
    verified: false
  };
}

function blankOrderSlot(){
  return { text: "", label: "", source: "", verified: false };
}

function blankSortSlot(category = 0){
  return { text: "", category, source: "", verified: false };
}

function blankCardSlot(decoy = false){
  return { term: "", detail: "", icon: "", clue: "", code: "", decoy, source: "", verified: false };
}

function blankPairSlot(){
  return { left: "", right: "", source: "", verified: false };
}

export const DISCIPLINE_TAGS = [
  "Humanities",
  "STEM/Math",
  "Science Lab",
  "Languages",
  "History",
  "Exit Tickets"
];

export const DISCIPLINE_TEMPLATES = [
  {
    id: "mixed-review",
    name: "Mixed-format strongbox (all 6 question kinds)",
    roomType: "quiz",
    newRoomType: false,
    disciplines: ["Exit Tickets", "Humanities", "STEM/Math"],
    slotSummary: "6 blank questions (all 6 formats)",
    desc: "One short answer, one multiple choice, one True or False, one select-all-that-apply, one number with tolerance, and one fill-in-the-blank.",
    build: () => ({
      type: "quiz",
      title: "Mixed-format strongbox",
      story: "",
      reference: "",
      debrief: "",
      lockLabel: "Question lock",
      successMessage: "Every answer is right. The lock opens!",
      hintsEnabled: false,
      hints: [],
      questions: [
        blankQuestionSlot("short"),
        blankQuestionSlot("choice"),
        blankQuestionSlot("truefalse"),
        blankQuestionSlot("multi"),
        blankQuestionSlot("number"),
        blankQuestionSlot("blank")
      ]
    })
  },
  {
    id: "stem-check",
    name: "STEM & Math problem check",
    roomType: "quiz",
    newRoomType: false,
    disciplines: ["STEM/Math", "Science Lab"],
    slotSummary: "4 blank questions (2 number, 1 select-all, 1 blank)",
    desc: "Two numeric questions with optional tolerance and unit, one select-all-that-apply check, and one fill-in-the-blank definition or formula.",
    build: () => ({
      type: "quiz",
      title: "STEM & Math problem check",
      story: "",
      reference: "",
      debrief: "",
      lockLabel: "Problem lock",
      successMessage: "Every calculation and concept checks out. The lock opens!",
      hintsEnabled: false,
      hints: [],
      questions: [
        blankQuestionSlot("number"),
        blankQuestionSlot("number"),
        blankQuestionSlot("multi"),
        blankQuestionSlot("blank")
      ]
    })
  },
  {
    id: "reading-check",
    name: "Quick reading check (True/False + MCQ)",
    roomType: "quiz",
    newRoomType: false,
    disciplines: ["Humanities", "History", "Exit Tickets"],
    slotSummary: "5 blank questions (2 True/False, 2 choice, 1 short)",
    desc: "Two True or False statements, two multiple-choice questions, and one short-answer prompt for a fast reading check.",
    build: () => ({
      type: "quiz",
      title: "Quick reading check",
      story: "",
      reference: "",
      debrief: "",
      lockLabel: "Reading lock",
      successMessage: "Every answer is right. The lock opens!",
      hintsEnabled: false,
      hints: [],
      questions: [
        blankQuestionSlot("truefalse"),
        blankQuestionSlot("truefalse"),
        blankQuestionSlot("choice"),
        blankQuestionSlot("choice"),
        blankQuestionSlot("short")
      ]
    })
  },
  {
    id: "process-order",
    name: "Step-by-step process or lab sequence",
    roomType: "ordering",
    newRoomType: false,
    disciplines: ["Science Lab", "History", "STEM/Math"],
    slotSummary: "5 blank steps (First step to Last step)",
    desc: "Five blank steps ordered from First step to Last step, ready for a lab procedure, algorithm, or historical sequence.",
    build: () => ({
      type: "ordering",
      title: "Step-by-step sequence",
      story: "",
      reference: "",
      debrief: "",
      startLabel: "First step",
      endLabel: "Last step",
      lockLabel: "Order lock",
      successMessage: "Every step is in order. The lock opens!",
      hintsEnabled: false,
      hints: [],
      items: [0, 1, 2, 3, 4].map(() => blankOrderSlot())
    })
  },
  {
    id: "compare-sort",
    name: "Compare & classify (3 categories)",
    roomType: "sorting",
    newRoomType: false,
    disciplines: ["Humanities", "History", "Science Lab"],
    slotSummary: "3 blank categories + 6 blank slips",
    desc: "Three blank category stamps with six blank slips ready to classify across theories, eras, or lab observations.",
    build: () => ({
      type: "sorting",
      title: "Compare & classify",
      story: "",
      reference: "",
      debrief: "",
      categories: ["", "", ""],
      lockLabel: "Sorting lock",
      successMessage: "Every slip is sorted into its correct group. The lock opens!",
      hintsEnabled: false,
      hints: [],
      items: [0, 1, 2, 0, 1, 2].map(cat => blankSortSlot(cat))
    })
  },
  {
    id: "five-way-sort",
    name: "Multi-group classifier (4 categories)",
    roomType: "sorting",
    newRoomType: false,
    disciplines: ["Science Lab", "Humanities", "History", "STEM/Math"],
    slotSummary: "4 blank categories + 8 blank slips",
    desc: "Four blank category stamps with eight blank slips for taxonomy, literary genres, historical eras, or equation families.",
    build: () => ({
      type: "sorting",
      title: "Multi-group classifier",
      story: "",
      reference: "",
      debrief: "",
      categories: ["", "", "", ""],
      lockLabel: "Sorting lock",
      successMessage: "Every slip is sorted into its correct group. The lock opens!",
      hintsEnabled: false,
      hints: [],
      items: [0, 1, 2, 3, 0, 1, 2, 3].map(cat => blankSortSlot(cat))
    })
  },
  {
    id: "vocab-match",
    name: "Vocabulary match + decoys (Books)",
    roomType: "matching",
    newRoomType: false,
    disciplines: ["Languages", "Humanities"],
    slotSummary: "6 blank books (4 clues + 2 decoys)",
    desc: "Six book spines on the library shelf: four clue slots plus two decoy slots to build a 4-letter lock combination.",
    build: () => ({
      type: "matching",
      title: "Vocabulary match",
      story: "",
      reference: "",
      debrief: "",
      look: "books",
      codeStyle: "letters",
      codeWord: "",
      cluesHeading: "Clues",
      lockLabel: "Library lock",
      successMessage: "Every term matches its clue. The lock opens!",
      failMessage: "The lock won't budge. Check each clue against the books.",
      hintsEnabled: false,
      hints: [],
      cards: [
        blankCardSlot(false),
        blankCardSlot(false),
        blankCardSlot(false),
        blankCardSlot(false),
        blankCardSlot(true),
        blankCardSlot(true)
      ]
    })
  },
  {
    id: "specimen-cases",
    name: "Natural history specimen cases (6 specimens)",
    roomType: "matching",
    newRoomType: false,
    disciplines: ["Science Lab", "Humanities", "History"],
    slotSummary: "6 blank specimens (4 clues + 2 decoys)",
    desc: "Six glass-topped specimen cases: four clue slots plus two decoy slots for biology, geology, art history, or primary sources.",
    build: () => ({
      type: "matching",
      title: "Natural history specimen cases",
      story: "",
      reference: "",
      debrief: "",
      look: "specimens",
      codeStyle: "letters",
      codeWord: "",
      cluesHeading: "Field notes",
      lockLabel: "Cabinet lock",
      successMessage: "Every specimen matches its field note. The lock opens!",
      failMessage: "The cabinet lock won't budge. Check each field note against the specimen cases.",
      hintsEnabled: false,
      hints: [],
      cards: [
        blankCardSlot(false),
        blankCardSlot(false),
        blankCardSlot(false),
        blankCardSlot(false),
        blankCardSlot(true),
        blankCardSlot(true)
      ]
    })
  },
  {
    id: "pairs-board",
    name: "Match the pairs switchboard (5 pairs)",
    roomType: "pairs",
    newRoomType: true,
    disciplines: ["Languages", "History", "STEM/Math"],
    slotSummary: "5 blank pairs (Term and Match)",
    desc: "Five blank term-and-match pairs on a switchboard, ready for vocabulary, formulas, or cause-and-effect connections.",
    build: () => ({
      type: "pairs",
      title: "Match the pairs switchboard",
      story: "",
      reference: "",
      debrief: "",
      leftHeading: "Term",
      rightHeading: "Match",
      lockLabel: "Switchboard lock",
      successMessage: "Every pair is connected. The lock opens!",
      failMessage: "Some pairs do not match yet. Check each connection and try again.",
      hintsEnabled: false,
      hints: [],
      pairs: [0, 1, 2, 3, 4].map(() => blankPairSlot())
    })
  },
  {
    id: "cloze-manuscript",
    name: "Fill-in-the-blanks manuscript (Word Bank)",
    roomType: "passage",
    newRoomType: true,
    disciplines: ["Languages", "Humanities", "Exit Tickets"],
    slotSummary: "Blank manuscript (Word Bank on)",
    desc: "A blank manuscript with Word Bank turned on and optional decoy chips, ready for primary sources, summaries, or language practice.",
    build: () => ({
      type: "passage",
      title: "Fill-in-the-blanks manuscript",
      story: "",
      reference: "",
      debrief: "",
      passage: "",
      wordBank: true,
      decoys: [],
      source: "",
      verified: false,
      lockLabel: "Manuscript lock",
      successMessage: "Every blank is restored. The lock opens!",
      failMessage: "Some blanks are not correct yet. Read the passage again.",
      hintsEnabled: false,
      hints: []
    })
  }
];

export function getTemplate(templateId){
  return DISCIPLINE_TEMPLATES.find(t => t.id === templateId) || null;
}

export function listTemplates({ includeNewRoomTypes = true, discipline = null, roomType = null } = {}){
  const wantDisc = discipline ? String(discipline).trim().toLowerCase() : null;
  const wantType = roomType ? String(roomType).trim().toLowerCase() : null;
  return DISCIPLINE_TEMPLATES
    .filter(t => includeNewRoomTypes || !t.newRoomType)
    .filter(t => !wantDisc || t.disciplines.some(d => d.toLowerCase() === wantDisc))
    .filter(t => !wantType || t.roomType.toLowerCase() === wantType)
    .map(({ id, name, roomType: type, newRoomType, disciplines, slotSummary, desc }) => ({
      id,
      name,
      roomType: type,
      newRoomType,
      disciplines: [...disciplines],
      slotSummary,
      desc
    }));
}

export function buildTemplateRoom(templateId){
  const tpl = getTemplate(templateId);
  if (!tpl) return null;
  return clone(tpl.build());
}
